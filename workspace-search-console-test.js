import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { once } from "node:events";
import { randomBytes, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { OAuth2Client } from "google-auth-library";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { app } from "./server.js";
import { SEARCH_CONSOLE_SCOPE } from "./workspace-search-console.js";
import { workspaceSecretStore } from "./workspace-email.js";
const SITE = "https://search-fixture.example.test/", DOMAIN = "sc-domain:fixture-two.example.test";
const CLIENT = "123456-offline-search.apps.googleusercontent.com", SECRET = "offline-client-secret", REFRESH = "offline-refresh-token", ACCESS = "offline-access-token";
const PASSWORD = "offline-gsc-password";
const metrics = { clicks: 13, impressions: 1234, ctr: 13 / 1234, position: 21.7 };
async function fixture(t, extra = {}) {
  const db = new DatabaseSync(":memory:"), key = randomBytes(32), calls = [], oauth = [];
  let clock = Date.UTC(2026, 11, 28, 12), mode = "success", sites = [{ siteUrl: SITE, permissionLevel: "siteOwner" }, { siteUrl: DOMAIN, permissionLevel: "siteFullUser" }, { siteUrl: "https://unverified.example.test/", permissionLevel: "siteUnverifiedUser" }];
  let hold = null, exchangeError = false, tokenScope = SEARCH_CONSOLE_SCOPE;
  const options = { db, mfaKey: key, manualSocial: true, manualBridge: true, manualFactory: true, manualRevenue: true, manualConversion: true, manualLeadSources: true, ...extra,
    searchConsoleOAuth: (id, secret, redirect) => {
      assert.equal(id, CLIENT); assert.equal(secret, SECRET);
      const native = new OAuth2Client(id, secret, redirect);
      return { generateAuthUrl: config => { oauth.push({ config, redirect }); return native.generateAuthUrl(config); },
        getToken: async ({ code, codeVerifier }) => { assert.equal(code, "offline-code"); assert.equal(createHash("sha256").update(codeVerifier).digest("base64url"), oauth.at(-1).config.code_challenge); if (exchangeError) throw Error("Provider error containing " + SECRET); return { tokens: { refresh_token: REFRESH, access_token: ACCESS, scope: tokenScope } }; },
        setCredentials: credentials => assert.equal(credentials.refresh_token, REFRESH),
        getAccessToken: async () => ({ token: ACCESS }),
      };
    },
    searchConsoleFetch: async (url, init) => {
      assert.equal(new URL(url).origin, "https://www.googleapis.com"); assert.equal(init.headers.Authorization, "Bearer " + ACCESS);
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (hold) await hold;
      if (mode === "http-error") return Response.json({ error: { message: SECRET + REFRESH + ACCESS } }, { status: 403 });
      if (url.endsWith("/sites")) return Response.json({ siteEntry: sites });
      assert(url.includes("/searchAnalytics/query"));
      if (mode === "empty") return Response.json({ responseAggregationType: "byProperty" });
      if (mode === "malformed") return Response.json({ rows: [{ ...metrics, position: "bad" }] });
      return Response.json({ responseAggregationType: "byProperty", rows: [{ ...metrics }] });
    },
    transport: async () => { throw Error("Unexpected external transport in offline test"); },
  };
  const runtime = app(":memory:", () => clock, options);
  runtime.server.listen(0, "127.0.0.1"); await once(runtime.server, "listening");
  t.after(() => new Promise(resolve => runtime.server.close(resolve)));
  const origin = extra.origin || "http://127.0.0.1:" + runtime.server.address().port;
  function client() {
    const cookies = new Map();
    async function send(path, body = {}, expected = 200, headers = {}) {
      const response = await new Promise((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port: runtime.server.address().port,
          path: path.startsWith("/") ? path : "/api/" + path, method: body === null ? "GET" : "POST",
          headers: { host: new URL(origin).host, origin, cookie: [...cookies].map(([k,v]) => k + "=" + v).join("; "), "content-type": "application/json", ...headers } }, resolve);
        req.on("error", reject); req.end(body == null ? undefined : JSON.stringify(body));
      });
      for (const cookie of response.headers["set-cookie"] || []) { const [name, value] = cookie.split(";")[0].split("="); if (value) cookies.set(name, value); else cookies.delete(name); }
      let raw = ""; for await (const chunk of response) raw += chunk;
      assert.equal(response.statusCode, expected, path + ": " + raw.slice(0, 160));
      return { value: raw ? JSON.parse(raw) : null, headers: response.headers };
    }
    return { send, api: async (...args) => (await send(...args)).value, cookies };
  }
  const a = client(), b = client(), guest = client();
  await a.api("signup", { email: "gsc-owner-a@example.test", company: "Search workspace A", password: PASSWORD, trial: true });
  await b.api("signup", { email: "gsc-owner-b@example.test", company: "Search workspace B", password: PASSWORD, trial: true });
  const workspace = (await a.api("state")).u.firm, other = (await b.api("state")).u.firm;
  const act = async (op, body = {}, expected = 200) => { const r = await a.api("workspacesearchconsole", { workspace, op: "state" }); return a.api("workspacesearchconsole", { workspace, revision: r.revision, op, ...body }, expected); };
  const save = () => act("save", { clientId: CLIENT, clientSecret: SECRET });
  const begin = async () => { await save(); return a.send("workspacesearchconsole", { workspace, revision: (await act("state")).revision, op: "connect" }); };
  const callback = async (url, state) => a.send("/oauth/search-console?code=offline-code&state=" + encodeURIComponent(state ?? new URL(url).searchParams.get("state")), null, 303);
  const connect = async () => { const r = await begin(); const done = await callback(r.value.url); assert.equal(done.headers.location, "/integrations#google-search-console"); return act("state"); };
  const sync = (body = {}) => act("sync", { property: SITE, startDate: "2026-12-01", endDate: "2026-12-07", type: "web", ...body });
  return { ...runtime, db, key, origin, workspace, other, a, b, guest, act, save, begin, callback, connect, sync, calls, oauth,
    mode: value => { mode = value; }, sites: value => { sites = value; }, advance: value => { clock += value; }, hold: value => { hold = value; }, exchangeError: value => { exchangeError = value; }, tokenScope: value => { tokenScope = value; } };
}
test("owner-only configuration, workspace isolation and hosted MFA remain enforced", async t => {
  const x = await fixture(t);
  await x.guest.api("workspacesearchconsole", { workspace: x.workspace, op: "state" }, 401);
  await x.b.api("workspacesearchconsole", { workspace: x.workspace, op: "state" }, 403);
  x.db.prepare("UPDATE members SET role='Member' WHERE firm=?").run(x.other);
  await x.b.api("workspacesearchconsole", { workspace: x.other, op: "state" }, 403);
  const r = await x.save(); assert.equal(r.hasSecret, true); assert.equal(r.connected, false);
  assert.equal(x.calls.length, 0); assert.equal(x.oauth.length, 0);
  const stored = JSON.parse(x.db.prepare("SELECT body FROM op_records WHERE firm=? AND kind='workspaceSearchConsole'").get(x.workspace).body);
  for (const value of [SECRET, REFRESH, ACCESS]) { assert(!JSON.stringify(r).includes(value)); assert(!JSON.stringify(stored).includes(value)); }
  assert.equal(JSON.parse(workspaceSecretStore(x.key, "pillar-workspace-search-console").open(x.workspace, stored.sealed)).clientSecret, SECRET);
  assert.throws(() => workspaceSecretStore(x.key, "pillar-workspace-search-console").open(x.other, stored.sealed));
});
test("hosted setup retains canonical HTTPS callback and MFA gate", async t => {
  const x = await fixture(t, { origin: "https://search-crm.example.test", requireAdminMFA: true });
  const r = await x.act("state"); assert.equal(r.callbackURL, x.origin + "/oauth/search-console"); assert.equal(r.requiresMFA, true);
  await x.act("save", { clientId: CLIENT, clientSecret: SECRET }, 403); assert.equal(x.calls.length, 0);
});
test("dedicated read-only OAuth uses listener origin, PKCE, protected cookie and exact property values", async t => {
  const x = await fixture(t), r = await x.begin();
  const url = new URL(r.value.url);
  assert.equal(url.searchParams.get("scope"), SEARCH_CONSOLE_SCOPE);
  assert.equal(url.searchParams.get("redirect_uri"), x.origin + "/oauth/search-console");
  assert.equal(url.searchParams.get("access_type"), "offline"); assert.equal(url.searchParams.get("include_granted_scopes"), "false");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256"); assert(!JSON.stringify(r.value).includes("oauthCookie"));
  assert(r.headers["set-cookie"].some(c => c.includes("Path=/oauth/search-console; HttpOnly; SameSite=Lax")));
  const done = await x.callback(r.value.url); assert.equal(done.headers.location, "/integrations#google-search-console");
  const state = await x.act("state"); assert.equal(state.connected, true); assert.deepEqual(state.properties.map(p => p.siteUrl), [SITE, DOMAIN]);
  assert.equal(state.property, ""); await x.act("select", { property: SITE });
  await x.act("select", { property: SITE.slice(0, -1) }, 400); await x.act("select", { property: "https://forged.example.test/" }, 400);
  assert.equal((await x.act("state")).property, SITE);
  await x.a.send("workspacesearchconsole", { workspace: x.workspace, op: "state" }, 403, { host: "untrusted.example.test", origin: "http://untrusted.example.test" });
});
test("range sync persists Google property aggregate metrics, repeated sync upserts and check/refresh retain report", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE });
  const first = await x.sync(); assert.equal(first.status, "Synced"); assert.deepEqual(first.report.metrics, metrics); assert.equal(first.report.property, SITE);
  assert.deepEqual(x.calls.at(-1).body, { startDate: "2026-12-01", endDate: "2026-12-07", type: "web", aggregationType: "byProperty", dataState: "final" });
  assert.equal(x.calls.at(-1).url, "https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent(SITE) + "/searchAnalytics/query");
  x.advance(1000); const repeated = await x.sync(); assert(repeated.report.synced > first.report.synced);
  assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='searchConsoleReport'").get().n, 1);
  assert.deepEqual((await x.act("state")).report, repeated.report);
  await x.act("check"); assert.deepEqual((await x.act("state")).report, repeated.report);
  assert.equal((await x.b.api("workspacesearchconsole", { workspace: x.other, op: "state" })).report, null);
});
test("properties and ranges have separate snapshots and selecting a property never shows another property's report", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE }); await x.sync();
  await x.sync({ startDate: "2026-12-08", endDate: "2026-12-14" });
  const selected = await x.act("select", { property: DOMAIN }); assert.equal(selected.report, null);
  const r = await x.sync({ property: DOMAIN }); assert.equal(r.report.property, DOMAIN);
  assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='searchConsoleReport'").get().n, 3);
});
test("empty results save No data while provider and malformed responses preserve the last successful report", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE });
  x.mode("empty"); const empty = await x.sync(); assert.equal(empty.status, "No data"); assert.equal(empty.report.metrics.position, null); assert.equal(empty.report.metrics.impressions, 0);
  x.mode("success"); const success = await x.sync();
  for (const mode of ["http-error", "malformed"]) { x.mode(mode); const failed = await x.sync({ startDate: "2026-12-08", endDate: "2026-12-14" }); assert.equal(failed.status, "Failed"); assert.deepEqual(failed.report, success.report); assert.equal(failed.attempt.status, "Failed"); for(const value of [SECRET,REFRESH,ACCESS]) assert(!JSON.stringify(failed).includes(value)); }
  assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='searchConsoleReport'").get().n, 1);
});
test("dates, search type, stale revision and revoked property access are checked server-side", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE });
  const before = x.calls.length;
  const bad = [ { startDate: "2026-02-30" }, { startDate: "2026-12-08", endDate: "2026-12-01" }, { endDate: "2099-01-01" }, { type: "image" } ];
  for (const body of bad) await x.act("sync", { property: SITE, startDate: "2026-12-01", endDate: "2026-12-07", ...body }, 400);
  assert.equal(x.calls.length, before);
  await x.a.api("workspacesearchconsole", { workspace: x.workspace, op: "check", revision: "stale" }, 409);
  x.sites([{ siteUrl: DOMAIN, permissionLevel: "siteFullUser" }]); const r = await x.sync(); assert.equal(r.status, "Failed"); assert.match(r.message, /no longer available/); assert.equal(x.calls.at(-1).method, "GET");
});
test("OAuth state is single-use, expires, cannot outlive a session and never exposes provider errors", async t => {
  const x = await fixture(t); let r = await x.begin();
  assert.equal((await x.callback(r.value.url, "wrong-state")).headers.location, "/integrations#search-console-error");
  assert.equal((await x.callback(r.value.url)).headers.location, "/integrations#search-console-error"); assert.equal(x.calls.length, 0);
  r = await x.begin(); x.advance(300001); assert.equal((await x.callback(r.value.url)).headers.location, "/integrations#search-console-error");
  r = await x.begin(); x.exchangeError(true); assert.equal((await x.callback(r.value.url)).headers.location, "/integrations#search-console-error"); assert(!JSON.stringify(await x.act("state")).includes(SECRET));
  r = await x.begin(); await x.a.api("logout"); assert.equal((await x.callback(r.value.url)).headers.location, "/integrations#search-console-error"); assert.equal(x.calls.length, 0);
});
test("credential retention, replacement and Disconnect affect only native Search Console", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE }); await x.sync();
  const r = await x.act("state"); const same = await x.act("save", { clientId: CLIENT, clientSecret: "" }); assert.equal(same.revision, r.revision); assert.equal(same.connected, true);
  x.db.prepare("INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,?,?,?,?)").run(x.workspace, "reach37", "searchconsole-2026-12-01", JSON.stringify({ source: "searchconsole", date: "2026-12-01", views: 90, actions: 5 }), 1);
  const disconnected = await x.act("disconnect"); assert.equal(disconnected.hasSecret, false); assert.equal(disconnected.connected, false); assert.deepEqual(disconnected.properties, []);
  assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='searchConsoleReport'").get().n, 1); assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='reach37'").get().n, 1);
  await x.act("check", {}, 400);
});
test("simultaneous syncs and changes during in-flight requests cannot commit stale data", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE });
  let release; const held = new Promise(resolve => { release = resolve; }); x.hold(held);
  const run = x.sync();
  for (let i=0; i<30 && !(await x.act("state")).running; i++) await new Promise(resolve => setTimeout(resolve, 5));
  await x.act("sync", { property: SITE, startDate: "2026-12-01", endDate: "2026-12-07" }, 409);
  const disconnected = await x.act("disconnect"); assert.equal(disconnected.connected, false); release();
  await assert.rejects(run, /409/); assert.equal(x.db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='searchConsoleReport'").get().n, 0);
});
test("card renders labelled private credentials, exact property and four metrics without secret values", () => {
  const context = vm.createContext({ s: {}, root: {}, location: { hash: "" }, fmt: value => value.toLocaleString("en-IN"), esc: value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;') });
  vm.runInContext(readFileSync(new URL("./public/workspace-search-console.js", import.meta.url), "utf8") + ";globalThis.card=WorkspaceSearchConsole;", context);
  const html = context.card.view({ ready:true, eligible:true, managed:true, clientId:CLIENT, hasSecret:true, connected:true, callbackURL:"http://127.0.0.1:57120/oauth/search-console", properties:[{siteUrl:SITE}], property:SITE, startDate:"2026-12-01", endDate:"2026-12-07", status:"Synced", report:{ property:SITE,type:'web',startDate:'2026-12-01',endDate:'2026-12-07',synced:Date.UTC(2026,11,28),status:'Synced',metrics } });
  for (const label of ['Google Search Console','Connect Google','Check connection','Disconnect','View SEO report','Client Secret saved']) assert(html.includes(label));
  assert(!html.includes('name="startDate"')); assert(!html.includes('gsc-metrics')); assert(html.includes('/growth-hub#seo'));
  assert(html.includes('type="password"')); assert(html.includes('name="clientSecret" value=""')); assert(!html.includes(SECRET)); assert(!html.includes(REFRESH)); assert(!html.includes(ACCESS));
});

test("replacing the secret invalidates authorization without returning old or new credentials", async t => {
  const x = await fixture(t); await x.connect(); await x.act("select", { property: SITE }); await x.sync();
  const nextSecret = "offline-replacement-secret";
  const r = await x.act("save", { clientId: CLIENT, clientSecret: nextSecret });
  assert.equal(r.connected, false); assert.equal(r.report, null); assert.deepEqual(r.properties, []);
  assert.equal(r.hasSecret, true); assert(!JSON.stringify(r).includes(nextSecret)); assert(!JSON.stringify(r).includes(SECRET));
  const record=JSON.parse(x.db.prepare("SELECT body FROM op_records WHERE firm=? AND kind='workspaceSearchConsole'").get(x.workspace).body);
  const value=JSON.parse(workspaceSecretStore(x.key,"pillar-workspace-search-console").open(x.workspace,record.sealed));
  assert.equal(value.clientSecret,nextSecret); assert.equal(value.refreshToken,undefined);
});
test("broader OAuth scopes are rejected and a disconnected pending callback cannot install credentials", async t => {
  const x=await fixture(t);
  let r=await x.begin(); x.tokenScope(SEARCH_CONSOLE_SCOPE+" https://www.googleapis.com/auth/calendar");
  assert.equal((await x.callback(r.value.url)).headers.location,"/integrations#search-console-error");
  assert.equal((await x.act("state")).connected,false); assert.equal(x.calls.length,0);
  x.tokenScope(SEARCH_CONSOLE_SCOPE); r=await x.begin(); await x.act("disconnect");
  assert.equal((await x.callback(r.value.url)).headers.location,"/integrations#search-console-error");
  assert.equal((await x.act("state")).hasSecret,false); assert.equal(x.calls.length,0);
});
test("refreshing access replaces a revoked property's options and reports an actionable failure", async t => {
  const x=await fixture(t); await x.connect(); await x.act("select",{property:SITE});
  const available="https://newly-authorized.example.test/";
  x.sites([{siteUrl:available,permissionLevel:"siteRestrictedUser"}]);
  const r=await x.act("check"); assert.equal(r.status,"Failed"); assert.deepEqual(r.properties.map(p=>p.siteUrl),[available]);
  const selected=await x.act("select",{property:available}); assert.equal(selected.status,"Connected"); assert.equal(selected.property,available);
});

test("workspace report renderer hides other tenants and members and keeps saved dates distinct from filter drafts", () => {
  const s={owner:true,u:{firm:7},searchConsoleWorkspace:7};
  const context=vm.createContext({s,root:{},location:{hash:''},fmt:n=>n.toLocaleString('en-IN'),esc:x=>String(x).replaceAll('<','&lt;').replaceAll('"','&quot;')});
  vm.runInContext(readFileSync(new URL('./public/workspace-search-console.js',import.meta.url),'utf8')+';globalThis.card=WorkspaceSearchConsole;',context);
  const x={ready:true,eligible:true,connected:true,property:SITE,startDate:'2026-12-08',endDate:'2026-12-14',status:'Failed',report:{property:SITE,type:'web',startDate:'2026-12-01',endDate:'2026-12-07',synced:1,status:'Synced',metrics}};
  const html=context.card.reportView(x);
  for(const label of ['Clicks','Impressions','CTR','Average position','Last successful Google report (retained)','2026-12-01 to 2026-12-07','value="2026-12-08"','not been synced']) assert(html.includes(label));
  assert(!html.includes('clientSecret')); assert(!html.includes('Connect Google'));
  s.searchConsoleWorkspace=8; assert(!context.card.reportView(x).includes('gsc-metrics'));
  s.searchConsoleWorkspace=7;s.owner=false; assert(!context.card.reportView(x).includes('gsc-metrics')); assert(context.card.reportView(x).includes('Only this workspace owner'));
  s.owner=true; const missing=context.card.reportView({...x,connected:false,property:'',report:null}); assert(missing.includes('/integrations#google-search-console')); assert(missing.includes('Set up Search Console'));
});
