import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { randomBytes, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { app } from "./server.js";
import { workspaceSecretStore } from "./workspace-email.js";

const OLD = "111111111111111", NEXT = "222222222222222", THIRD = "333333333333333";
const ACCOUNT = "444444444444444", OLD_ACCOUNT = "555555555555555";
const PHONE = "919000001234", PASSWORD = "offline-sender-change-password";
const OLD_TOKEN = "offline-old-access-token", NEXT_TOKEN = "offline-next-access-token";
const SECRET = "offline-app-secret", VERIFY = "offline-verify-token";
const deferred = () => { let resolve; const promise = new Promise(done => resolve = done); return { promise, resolve }; };

async function fixture(t, extra = {}) {
  const db = new DatabaseSync(":memory:"), key = randomBytes(32), calls = [];
  let provider = null;
  const options = { db, mfaKey: key, manualLeadSources: true, manualBridge: true, manualSocial: true,
    manualFactory: true, manualRevenue: true, manualConversion: true, classify: async () => ({}), ...extra,
    transport: async (url, request = {}) => {
      const u = new URL(url); assert.equal(u.origin, "https://graph.facebook.com");
      calls.push({ path: u.pathname, method: request.method || "GET", suppliedNextToken: request.headers?.Authorization === "Bearer " + NEXT_TOKEN });
      if (provider) { const value = await provider(u, request); if (value) return value; }
      if (u.pathname.endsWith("/phone_numbers")) return Response.json({ data: (u.pathname.includes("/" + OLD_ACCOUNT + "/") ? [OLD] : [NEXT, THIRD]).map(id => ({ id })) });
      if (u.pathname.endsWith("/message_templates")) {
        const name = u.searchParams.get("name");
        return Response.json({ data: !name ? [] : [{ name, language: "en_US", status: "APPROVED",
          category: name === "buyer_code" ? "AUTHENTICATION" : "MARKETING",
          components: name === "buyer_code" ? [{ type: "BODY", text: "Code {{1}}" }, { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE" }] }]
            : [{ type: "HEADER", format: "DOCUMENT" }, { type: "BODY", text: "{{1}} {{2}}" }] }] });
      }
      // Only synthetic, injected provider requests can reach this branch.
      if (u.pathname.endsWith("/messages")) return Response.json({ messages: [{ id: "offline-message-id" }] });
      assert.fail("Unexpected mock Meta endpoint");
    } };
  const runtime = app(":memory:", Date.now, options);
  runtime.server.listen(0, "127.0.0.1"); await once(runtime.server, "listening");
  t.after(() => new Promise(resolve => runtime.server.close(resolve)));
  const origin = "http://127.0.0.1:" + runtime.server.address().port;
  const requestOrigin = extra.origin || origin;
  function client() {
    let cookie = "";
    return async (action, data = {}, expected = 200) => {
      const response = await new Promise((resolve, reject) => {
        const req = request({ host: "127.0.0.1", port: runtime.server.address().port, path: "/api/" + action, method: "POST", headers: {
          origin: requestOrigin, host: new URL(requestOrigin).host, cookie, "content-type": "application/json",
        } }, resolve);
        req.on("error", reject); req.end(JSON.stringify(data));
      });
      if (response.headers["set-cookie"]) cookie = response.headers["set-cookie"][0].split(";")[0];
      let raw = ""; for await (const chunk of response) raw += chunk;
      const value = JSON.parse(raw);
      assert.equal(response.statusCode, expected, action + ": " + (value.error || "unexpected status"));
      return value;
    };
  }
  async function account(name, invite) {
    const api = client(); await api("signup", { email: name + "@example.test", password: PASSWORD, company: name, trial: true, ...(invite ? { invite } : {}) });
    return { api, workspace: (await api("state")).f.id };
  }
  const owner = await account("sender-owner");
  const state = (who = owner) => who.api("workspacewa", { workspace: who.workspace, op: "state" });
  const values = (number = OLD, token = OLD_TOKEN) => ({ number, waba: number === OLD ? OLD_ACCOUNT : ACCOUNT, version: "v24.0", language: "en_US",
    otpTemplate: "buyer_code", brochureTemplate: "pillar_project_brochure", allowedPhones: "+" + PHONE, token, secret: SECRET, verify: VERIFY });
  async function save(who = owner, number = OLD, expected = 200, patch = {}) {
    const current = await state(who);
    return who.api("workspacewa", { ...values(number), ...patch, workspace: who.workspace, revision: current.revision, op: "save" }, expected);
  }
  async function change(who = owner, number = NEXT, expected = 200, patch = {}) {
    const current = await state(who);
    return who.api("workspacewa", { ...values(number, number === OLD ? OLD_TOKEN : NEXT_TOKEN), workspace: who.workspace,
      revision: current.revision, currentNumber: current.number, confirm: "CHANGE", op: "change-sender", ...patch }, expected);
  }
  const row = () => db.prepare("SELECT body FROM op_records WHERE firm=? AND kind='workspaceWA' AND ref='meta'").get(owner.workspace)?.body;
  const data = () => JSON.parse(row());
  const decrypt = () => JSON.parse(workspaceSecretStore(key, "pillar-workspace-whatsapp").open(owner.workspace, data().sealed));
  async function enable(flow) {
    let current = await state();
    await owner.api("workspacewa", { workspace: owner.workspace, op: "check", revision: current.revision });
    current = await state();
    return owner.api("workspacewa", { workspace: owner.workspace, op: "enable", flow, revision: current.revision });
  }
  return { ...runtime, db, options, owner, client, account, state, save, change, row, data, decrypt, enable, calls,
    provider: next => provider = next, values };
}

function queued(x, status = "Pending") {
  const f = x.owner.workspace, at = Date.now();
  const lead = Number(x.db.prepare("INSERT INTO items(firm,kind,name,created) VALUES(?,'leads','Offline buyer',?)").run(f, at).lastInsertRowid);
  x.db.prepare("INSERT INTO prospects(id,firm,phone,source,stage,agent) VALUES(?,?,?,'Manual','New',NULL)").run(lead, f, PHONE);
  const thread = Number(x.db.prepare("INSERT INTO threads(firm,lead,channel,mode,received,due,consent) VALUES(?,?,'WhatsApp','Human',?,?,0)").run(f, lead, at, at + 86400000).lastInsertRowid);
  x.db.prepare("INSERT INTO wa_contact VALUES(?,?,?)").run(thread, PHONE, OLD);
  const turn = Number(x.db.prepare("INSERT INTO turns(firm,thread,role,body,at,delivery) VALUES(?,?,'Staff','Offline reply',?,?)").run(f, thread, at, status).lastInsertRowid);
  const add = (ref, state) => x.db.prepare("INSERT INTO op_records(firm,kind,ref,lead,body,at) VALUES(?,'waBrochure',?,?,?,?)").run(f, ref, lead, JSON.stringify({ status: state, number: OLD, revision: x.data().revision, attempted: state !== "Queued" }), at);
  add("queued-fixture", "Queued"); add("history-fixture", "Accepted");
  return { thread, turn };
}

test("manual switch checks metadata, encrypts credentials, disables flows and can switch back", async t => {
  const x = await fixture(t); await x.save();
  const signupBefore = (await x.owner.api("features")).signupVerification;
  assert.equal((await x.state()).canChangeSender, true);
  const next = await x.change();
  assert.equal(next.number, NEXT); assert.equal(next.waba, ACCOUNT);
  assert.deepEqual(next.checked, {}); assert.deepEqual(next.enabled, { otp: false, brochure: false, ai: false });
  assert.equal(next.senderChecked, true); assert.equal(x.decrypt().token, NEXT_TOKEN);
  for (const secret of [OLD_TOKEN, NEXT_TOKEN, SECRET, VERIFY]) {
    assert(!JSON.stringify(next).includes(secret));
    assert(!JSON.stringify(x.db.prepare('SELECT msg FROM events').all()).includes(secret));
    assert(!x.row().includes(secret));
  }
  assert(x.calls.every(c => c.method === "GET" && c.suppliedNextToken));
  assert.equal((await x.owner.api("features")).signupVerification, signupBefore);
  assert.equal((await x.change(x.owner, OLD)).number, OLD);
  assert.equal(x.decrypt().token, OLD_TOKEN);
  const other = await x.account("second-owner");
  assert.equal((await x.save(other, NEXT)).number, NEXT); // New sender reservation was released on rollback switch.
  assert.equal((await x.state()).number, OLD);
});

test("ordinary Save keeps its existing sender rules and preserves blank saved credentials", async t => {
  const x = await fixture(t); await x.save();
  const next = await x.save(x.owner, OLD, 200, { token: "", secret: "", verify: "" });
  assert.equal(next.number, OLD); assert.equal(x.decrypt().token, OLD_TOKEN);
  const before = x.row(); await x.save(x.owner, NEXT, 409); assert.equal(x.row(), before);
  assert.equal(x.calls.length, 0);
});

test("only the current workspace owner can change sender; hosted MFA remains required", async t => {
  const x = await fixture(t); await x.save();
  const { invite } = await x.owner.api("invite", { workspace: x.owner.workspace, email: "member@example.test" });
  const member = await x.account("member", invite), other = await x.account("other-owner");
  const before = x.row();
  for (const who of [member, other]) await who.api("workspacewa", { ...x.values(NEXT), workspace: x.owner.workspace, revision: x.data().revision,
    op: "change-sender", currentNumber: OLD, confirm: "CHANGE" }, 403);
  assert.equal(x.row(), before); assert.equal(x.calls.length, 0);
  const hosted = await fixture(t, { origin: "https://crm.example.test", requireAdminMFA: true });
  await hosted.change(hosted.owner, NEXT, 403);
});

test("another active inbox and Embedded/server connections cannot be replaced", async t => {
  const x = await fixture(t); await x.save(); const other = await x.account("other-inbox"); await x.save(other, NEXT);
  const before = x.row(); await x.change(x.owner, NEXT, 409); assert.equal(x.row(), before);
  x.db.prepare("INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,'wa33','inbox',?,?)").run(x.owner.workspace, JSON.stringify({ active: true, number: OLD }), Date.now());
  assert.equal((await x.state()).canChangeSender, false);
  await x.change(x.owner, THIRD, 409); assert.equal(x.row(), before);
  assert.equal(x.calls.length, 0);
});

for (const problem of ["ownership", "permission", "timeout"]) test("failed " + problem + " validation keeps the previous sender and credentials", async t => {
  const x = await fixture(t); await x.save(); const before = x.row();
  x.provider(async u => {
    if (problem === "timeout") throw Error("private provider details must not escape");
    if (problem === "ownership" && u.pathname.endsWith("/phone_numbers")) return Response.json({ data: [{ id: OLD }] });
    if (problem === "permission" && u.pathname.endsWith("/message_templates")) return new Response("private provider body", { status: 403 });
  });
  const result = await x.change(x.owner, NEXT, problem === "timeout" ? 503 : 400);
  assert(!result.error.includes("private provider")); assert.equal(x.row(), before); assert.equal(x.decrypt().token, OLD_TOKEN);
  assert.equal((await x.state()).canChangeSender, true);
});

test("the explicit action requires confirmation, a different sender and a supplied token", async t => {
  const x = await fixture(t); await x.save(); const before = x.row();
  await x.change(x.owner, NEXT, 409, { confirm: "" });
  await x.change(x.owner, NEXT, 409, { currentNumber: THIRD });
  await x.change(x.owner, OLD, 400);
  await x.change(x.owner, NEXT, 400, { token: "" });
  assert.equal(x.row(), before); assert.equal(x.calls.length, 0);
});

test("a switch preserves history and suppresses old queued work instead of moving it", async t => {
  const x = await fixture(t); await x.save(); const { thread, turn } = queued(x);
  const beforeTurns = x.db.prepare('SELECT COUNT(*) n FROM turns').get().n;
  await x.change();
  assert.equal(x.db.prepare('SELECT delivery FROM turns WHERE id=?').get(turn).delivery, "Suppressed");
  assert.equal(x.db.prepare('SELECT COUNT(*) n FROM turns').get().n, beforeTurns);
  assert.equal(x.db.prepare('SELECT number FROM wa_contact WHERE thread=?').get(thread).number, OLD);
  assert.equal(JSON.parse(x.db.prepare("SELECT body FROM op_records WHERE kind='waBrochure' AND ref='queued-fixture'").get().body).status, "Skipped");
  assert.equal(JSON.parse(x.db.prepare("SELECT body FROM op_records WHERE kind='waBrochure' AND ref='history-fixture'").get().body).status, "Accepted");
  await x.waTick(); assert(x.calls.every(c => c.method === "GET"));
});

test("failed SQL COMMIT restores both the inbox registry and persistent queues", async t => {
  const x = await fixture(t); await x.save(); const { turn } = queued(x); const before = x.row();
  const exec = x.db.exec.bind(x.db); let fail = true;
  x.db.exec = sql => { if (sql === "COMMIT" && fail && x.data().number === NEXT) { fail = false; throw Error("offline commit failure"); } return exec(sql); };
  await x.change(x.owner, NEXT, 500);
  assert.equal(x.row(), before); assert.equal(x.db.prepare('SELECT delivery FROM turns WHERE id=?').get(turn).delivery, "Pending");
  assert.equal((await x.state()).canChangeSender, true);
  const other = await x.account("after-storage-failure"); await x.save(other, NEXT); // No leaked number reservation.
  assert.equal((await x.state()).number, OLD);
});

test("ownership and revision are rechecked after the async Meta reads", async t => {
  const x = await fixture(t); await x.save(); const other = await x.account("racing-owner");
  const started = deferred(), release = deferred(); let hold = true;
  x.provider(async u => { if (hold && u.pathname.endsWith("/message_templates")) { hold = false; started.resolve(); await release.promise; } });
  const request = x.change(x.owner, NEXT, 409); await started.promise;
  await x.save(other, NEXT); const before = x.row(); release.resolve(); await request;
  assert.equal(x.row(), before); assert.equal((await x.state(other)).number, NEXT);
});

test("a concurrent successful switch wins without being rolled back by a stale request", async t => {
  const x = await fixture(t); await x.save(); const started = deferred(), release = deferred(); let hold = true;
  x.provider(async u => { if (hold && u.pathname.endsWith("/message_templates")) { hold = false; started.resolve(); await release.promise; } });
  const stale = x.change(x.owner, NEXT, 409); await started.promise;
  await x.change(x.owner, THIRD); const winning = x.row(); release.resolve(); await stale;
  assert.equal(x.row(), winning); assert.equal((await x.state()).number, THIRD);
});

test("a sending reply or brochure blocks replacement without changing settings", async t => {
  const x = await fixture(t); await x.save(); queued(x, "Sending"); const before = x.row();
  await x.change(x.owner, NEXT, 409); assert.equal(x.row(), before);
  x.db.prepare("UPDATE turns SET delivery='Accepted'").run();
  x.db.prepare("UPDATE op_records SET body=json_set(body,'$.status','Sending') WHERE kind='waBrochure' AND ref='queued-fixture'").run();
  await x.change(x.owner, NEXT, 409); assert.equal(x.row(), before);
});

test("an active mocked inbox send blocks a switch until the old send finishes", async t => {
  const x = await fixture(t); await x.save(); queued(x); await x.enable("ai");
  const started = deferred(), release = deferred();
  x.provider(async (u, request) => { if (request.method === "POST") { started.resolve(); await release.promise; return Response.json({ messages: [{ id: "old-offline-acceptance" }] }); } });
  const sending = x.waTick(); await started.promise; const before = x.row();
  await x.change(x.owner, NEXT, 409); assert.equal(x.row(), before);
  release.resolve(); await sending;
  await x.change(); assert(!x.calls.some(c => c.method === "POST" && c.path.endsWith("/" + NEXT + "/messages")));
});

test("in-flight buyer OTPs block a switch and old OTP bindings expire after a switch", async t => {
  const x = await fixture(t); await x.save(); await x.enable("otp");
  const binding = x.options.workspaceWA.prepareOTP(x.owner.workspace, PHONE), started = deferred(), release = deferred();
  x.provider(async (_, request) => { if (request.method === "POST") { started.resolve(); await release.promise; return Response.json({ messages: [{ id: "old-offline-otp" }] }); } });
  const sending = x.options.workspaceWA.sendOTP(x.owner.workspace, PHONE, "123456", binding);
  await started.promise; const before = x.row(); await x.change(x.owner, NEXT, 409); assert.equal(x.row(), before);
  release.resolve(); await sending; await x.change();
  assert.equal(x.options.workspaceWA.validOTP(x.owner.workspace, PHONE, binding), false);
});


test("unrelated legacy inboxes remain usable and cannot be switched through the manual action", async t => {
  const x = await fixture(t, { wa: { firm: 2, number: THIRD, token: "offline-legacy-token", secret: SECRET, verify: VERIFY, version: "v24.0", send: false } });
  await x.save(); const other = await x.account("legacy-owner");
  const before = await x.state(other); assert.equal(before.number, THIRD);
  await x.change(x.owner, THIRD, 409);
  await x.change(); assert.equal((await x.state(other)).number, THIRD);
  await x.save(other, THIRD); assert.equal((await x.state(other)).canChangeSender, false);
  await x.change(other, OLD, 409); assert.equal((await x.state(other)).number, THIRD);
});

test("logout during Meta validation keeps the previous connection", async t => {
  const x = await fixture(t); await x.save(); const started = deferred(), release = deferred(); let hold = true;
  x.provider(async u => { if (hold && u.pathname.endsWith("/message_templates")) { hold = false; started.resolve(); await release.promise; } });
  const before = x.row(), changing = x.change(x.owner, NEXT, 401); await started.promise;
  await x.owner.api("logout"); release.resolve(); await changing;
  assert.equal(x.row(), before);
  await x.owner.api("login", { email: "sender-owner@example.test", password: PASSWORD });
  assert.equal((await x.state()).canChangeSender, true);
});

test("only verified inbound on the new number can rebind existing conversation history", async t => {
  const x = await fixture(t); await x.save(); const { thread } = queued(x); await x.change();
  const lateTurn = Number(x.db.prepare("INSERT INTO turns(firm,thread,role,body,at,delivery) VALUES(?,?,'Staff','Earlier queued reply',?,'Pending')").run(x.owner.workspace, thread, Date.now()).lastInsertRowid);
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: NEXT }, messages: [{ id: "offline-inbound-after-switch", from: PHONE, timestamp: String(Math.floor(Date.now()/1000)), type: "text", text: { body: "Hello" } }] } }] }] });
  const origin = "http://127.0.0.1:" + x.server.address().port;
  const response = await fetch(origin + "/whatsapp/" + x.owner.workspace, { method: "POST", headers: { "x-hub-signature-256": "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex") }, body });
  assert.equal(response.status, 200); await response.text();
  assert.equal(x.db.prepare('SELECT COUNT(*) n FROM threads').get().n, 1);
  assert.equal(x.db.prepare('SELECT number FROM wa_contact WHERE thread=?').get(thread).number, NEXT);
  assert.equal(x.db.prepare('SELECT delivery FROM turns WHERE id=?').get(lateTurn).delivery, "Suppressed");
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM turns WHERE thread=? AND external='offline-inbound-after-switch'").get(thread).n, 1);
});

test("the owner UI confirms both IDs, keeps secrets off rendered HTML, and clears fields on success", async () => {
  const inputs = Object.fromEntries(Object.entries({ number: NEXT, waba: ACCOUNT, token: NEXT_TOKEN, secret: "", verify: "", version: "v24.0", language: "en_US", otpTemplate: "buyer_code", brochureTemplate: "pillar_project_brochure", allowedPhones: "+" + PHONE }).map(([name,value]) => [name, { value, disabled: false, setAttribute() {}, removeAttribute() {}, focus() {} }]));
  const state = { ready: true, revision: "offline-revision", canChangeSender: true, number: OLD, waba: OLD_ACCOUNT, language: "en_US", projects: [], deliveries: [], enabled: { otp: false, brochure: false, ai: false }, readiness: {}, checked: {}, hasToken: true };
  const areas = Object.fromEntries(["number", "token", "action"].map(name=>[name,{dataset:{wwError:name},textContent:""}])), feedback={textContent:""};
  const form = { elements: inputs, reportValidity: () => true, closest: () => panel };
  const panel = { dataset: { workspace: "1" }, isConnected: true, setAttribute() {}, removeAttribute() {},
    querySelector: selector => selector.includes("data-ww-feedback") ? feedback : selector.includes("data-ww-error") ? areas[selector.match(/data-ww-error="([^"]+)/)?.[1] || "action"] : selector === '[aria-invalid="true"]' ? null : form,
    querySelectorAll: selector => selector === '[data-ww-error]' ? Object.values(areas) : selector === '[aria-invalid]' ? [] : selector === 'input[type="password"]' ? [inputs.token,inputs.secret,inputs.verify] : Object.values(inputs),
  };
  const confirmations=[], requests=[]; let approved=false, refreshed=0;
  const context={ s:{u:{firm:1},workspaceWA:state}, esc:value=>String(value ?? "").replaceAll('<','&lt;'),
    FormData:class { constructor() { return Object.entries(inputs).map(([name,input])=>[name,input.value]); } },
    AbortSignal,window:{confirm:message=>{confirmations.push(message);return approved;}},
    fetch:async (_,request)=>{requests.push(JSON.parse(request.body));return {ok:true,json:async()=>({...state,number:NEXT,waba:ACCOUNT})};},refresh:async()=>refreshed++,msg:()=>{},
  };
  vm.runInNewContext(readFileSync('public/workspace-whatsapp.js','utf8')+'\nglobalThis.ownerUI = WorkspaceWA;',context);
  const html=context.ownerUI.view(state);assert(html.includes('Change sender'));assert(!html.includes(NEXT_TOKEN));
  await context.ownerUI.submit(form,'change-sender');assert.equal(requests.length,0);
  assert(confirmations[0].includes(OLD)&&confirmations[0].includes(NEXT)&&confirmations[0].includes(ACCOUNT));assert(!confirmations[0].includes(NEXT_TOKEN));
  approved=true;await context.ownerUI.submit(form,'change-sender');
  assert.equal(requests.length,1);assert.equal(requests[0].number,NEXT);assert.equal(requests[0].currentNumber,OLD);assert.equal(requests[0].confirm,'CHANGE');
  assert.equal(requests[0].token,NEXT_TOKEN);assert.equal(inputs.token.value,'');assert.equal(refreshed,1);
});


test("a retired worker rechecks the sender after concurrent Save and Change", async t => {
  const x = await fixture(t); await x.save(); const { thread } = queued(x); await x.enable("ai");
  const started=deferred(), release=deferred(), dispatch=x.options.workspaceWA.dispatch; let hold=true;
  x.options.workspaceWA.dispatch=async id=>{if(hold){hold=false;started.resolve();await release.promise;}return dispatch(id);};
  const oldWorker=x.waTick(); await started.promise;
  await x.save(); // Ordinary same-sender Save replaces the registered client.
  await x.change(); await x.enable("ai");
  x.db.prepare("INSERT INTO turns(firm,thread,role,body,at,delivery) VALUES(?,?,'Staff','Do not transfer this reply',?,'Pending')").run(x.owner.workspace,thread,Date.now());
  release.resolve(); await oldWorker;
  assert(x.calls.every(c=>c.method==='GET'));
  assert.equal((await x.state()).number,NEXT);
});


test("checked brochure stays enabled across status refresh with Buyer OTP unconfigured", async t => {
  const x=await fixture(t);await x.save(x.owner,OLD,200,{otpTemplate:""});
  let current=await x.state();
  current=await x.owner.api("workspacewa",{workspace:x.owner.workspace,op:"check",revision:current.revision});
  assert.equal(current.otpTemplate,"");assert.equal(current.checked.otp,undefined);assert.equal(current.enabled.otp,false);
  assert.equal(current.checked.brochure,true);assert.equal(current.senderChecked,true);
  const metadataCalls=x.calls.length;
  const enabled=await x.owner.api("workspacewa",{workspace:x.owner.workspace,op:"enable",flow:"brochure",revision:current.revision});
  assert.equal(enabled.enabled.brochure,true);assert.equal(enabled.readiness.brochure,true);assert.equal(x.data().enabled.brochure,true);
  await x.owner.api("state");
  const refreshed=await x.state();
  assert.equal(refreshed.enabled.brochure,true);assert.equal(refreshed.readiness.brochure,true);assert.equal(refreshed.enabled.otp,false);
  assert.equal(x.calls.length,metadataCalls);
  const context={s:{u:{firm:x.owner.workspace}},esc:value=>String(value??'')};
  vm.runInNewContext(readFileSync('public/workspace-whatsapp.js','utf8')+'\nglobalThis.ui=WorkspaceWA;',context);
  const html=context.ui.view(refreshed),brochure=html.split('<h4>Brochure + Maps</h4>')[1].split('</section>')[0];
  assert(brochure.includes('Enabled and ready'));assert(brochure.includes('Disable Brochure + Maps'));
});


test("real card clicks send enable/brochure then state and keep brochure enabled without OTP", async t => {
  const x=await fixture(t);await x.save(x.owner,OLD,200,{otpTemplate:""});
  let current=await x.state();current=await x.owner.api("workspacewa",{workspace:x.owner.workspace,op:"check",revision:current.revision});
  const sent=[],metadata=x.calls.length;let panel,form,inputs,apiFailure;
  const context={s:{u:{firm:x.owner.workspace},workspaceWA:current},esc:value=>String(value??''),AbortSignal,
    FormData:class {constructor(){return Object.entries(inputs).map(([name,input])=>[name,input.value]);}},
    fetch:async (url,request)=>{assert.equal(url,'/api/workspacewa');const payload=JSON.parse(request.body);sent.push(payload);try{const result=await x.owner.api('workspacewa',payload);return {ok:true,json:async()=>result};}catch(error){apiFailure=error;throw error;}},
    refresh:async()=>{await x.owner.api('state');context.s.workspaceWA=await x.state();panel.isConnected=false;buildPanel();},msg:()=>{},
  };
  function buildPanel(){
    const state=context.s.workspaceWA;
    inputs=Object.fromEntries(['number','waba','version','otpTemplate','brochureTemplate','language','allowedPhones','token','secret','verify'].map(name=>[name,{value:state[name]||'',disabled:false,removeAttribute(){},setAttribute(){},focus(){}}]));
    const errors=Object.fromEntries(['action','number','token'].map(name=>[name,{dataset:{wwError:name},textContent:''}])),feedback={textContent:''};
    form={dataset:{workspaceWa:'save'},elements:inputs,closest:()=>panel};
    panel={dataset:{workspace:String(x.owner.workspace)},isConnected:true,setAttribute(){},removeAttribute(){},
      querySelector:selector=>selector.includes('data-ww-feedback')?feedback:selector.includes('data-ww-error')?errors[selector.match(/data-ww-error="([^"]+)/)?.[1]||'action']:selector==='[aria-invalid="true"]'?null:form,
      querySelectorAll:selector=>selector==='[data-ww-error]'?Object.values(errors):selector==='[aria-invalid]'?[]:selector==='input[type="password"]'?[inputs.token,inputs.secret,inputs.verify]:Object.values(inputs),
    };
  }
  vm.runInNewContext(readFileSync('public/workspace-whatsapp.js','utf8')+'\nglobalThis.ui=WorkspaceWA;',context);buildPanel();
  const html=context.ui.view(current),section=html.split('<h4>Brochure + Maps</h4>')[1].split('</section>')[0];
  const action=section.match(/data-ww-action="([^"]+)"\s+data-flow="([^"]+)"/);
  assert.equal(action[1],'enable');assert.equal(action[2],'brochure');
  await context.ui.click({dataset:{wwAction:action[1],flow:action[2]},closest:()=>panel});
  assert.equal(apiFailure,undefined);assert.equal(context.s.workspaceWA.enabled.brochure,true);
  await context.ui.click({dataset:{wwAction:'state'},closest:()=>panel});
  assert.equal(apiFailure,undefined);assert.deepEqual(sent.map(p=>p.op),['enable','state']);
  assert.equal(sent[0].flow,'brochure');assert.equal(sent[1].flow,undefined);
  assert.equal(context.s.workspaceWA.enabled.brochure,true);assert.equal(x.data().enabled.brochure,true);
  assert.equal(context.s.workspaceWA.enabled.otp,false);assert.equal(x.calls.length,metadata);
  assert(context.ui.view(context.s.workspaceWA).includes('Disable Brochure + Maps'));
});

test("brochure enable still requires its own checked template", async t => {
  const x=await fixture(t);await x.save(x.owner,OLD,200,{otpTemplate:''});const current=await x.state();
  await x.owner.api('workspacewa',{workspace:x.owner.workspace,op:'enable',flow:'brochure',revision:current.revision},400);
  assert.equal(x.data().enabled.brochure,false);assert.equal(x.calls.length,0);
});
