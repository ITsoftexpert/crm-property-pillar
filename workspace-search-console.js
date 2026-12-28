import { OAuth2Client } from "google-auth-library";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { workspaceSecretStore } from "./workspace-email.js";
import { permits } from "./monetization.js";

export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const endpoint = "https://www.googleapis.com/webmasters/v3/sites";
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const isoDate = time => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(time);
  const get = type => parts.find(p => p.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day");
};
export function workspaceSearchConsole({ options, ops, firm, one, now, tx, check }) {
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-workspace-search-console");
  const pending = new Map(), busy = new Map();
  const ctx = id => ops.context(firm(id), { id: null }, true, null);
  const record = id => ctx(id).rec("workspaceSearchConsole", "google");
  const store = (id, value) => ctx(id).save("workspaceSearchConsole", "google", null, null, value, true);
  const secrets = (id, r) => r?.sealed ? JSON.parse(vault.open(id, r.sealed)) : {};
  const callbackURL = origin => new URL("/oauth/search-console", origin).href;
  const eligible = f => !!f && !f.paused && f.plan !== "Free" && (!f.expires || f.expires > now()) && permits(f, "service_seo", "lead_aggregator");
  const fail = (message, field = "action", status = 400) => { throw Object.assign(Error(message), { status, searchConsoleField: field }); };
  function authorize(session, id, uid, needsPlan = true) {
    check(one("SELECT s.user FROM sessions s JOIN members m ON m.firm=s.firm AND m.user=s.user WHERE s.hash=? AND s.firm=? AND s.user=? AND s.expires>? AND m.role='Owner'", session, id, uid, now()), "Sign in again as this workspace owner.", 403);
    check(!needsPlan || eligible(firm(id)), "An active workspace plan with SEO or lead aggregation is required.", 403);
    check(!options.requireAdminMFA || one("SELECT uid FROM factors WHERE uid=?", uid), "Enable the authenticator in Security first.", 403);
  }
  function current(session, id, uid, revision) {
    authorize(session, id, uid);
    check(record(id)?.revision === revision, "Search Console settings changed. Refresh and try again.", 409);
  }
  function state(id, origin) {
    const r = record(id), raw = r?.lastReport ? ctx(id).rec("searchConsoleReport", r.lastReport) : null;
    const report = raw && raw.property === r?.property ? { property: raw.property, type: raw.type, startDate: raw.startDate, endDate: raw.endDate, synced: raw.synced, status: raw.status, metrics: raw.metrics } : null;
    const interrupted = ["Syncing", "Checking"].includes(r?.status) && !busy.has(id);
    return { ready: vault.ready, eligible: eligible(firm(id)), managed: !!r, revision: r?.revision || null,
      clientId: r?.clientId || "", hasSecret: !!r?.sealed, connected: !!(r?.hasRefresh && r.sealed),
      callbackURL: origin ? callbackURL(origin) : "", property: r?.property || "", properties: r?.properties || [],
      startDate: r?.request?.startDate || isoDate(now() - 9 * 86400000), endDate: r?.request?.endDate || isoDate(now() - 3 * 86400000),
      status: interrupted ? "Failed" : r?.status || "Setup required",
      message: interrupted ? "The previous request was interrupted. Check connection or sync again; the last successful report is retained." : r?.message || "", report,
      attempt: r?.attempt ? { ...r.attempt } : null, running: busy.has(id),
    };
  }
  function client(id, r, origin) {
    const { clientSecret } = secrets(id, r);
    return options.searchConsoleOAuth ? options.searchConsoleOAuth(r.clientId, clientSecret, callbackURL(origin)) : new OAuth2Client({ clientId: r.clientId, clientSecret, redirectUri: callbackURL(origin), transporterOptions: { timeout: 15000, retry: false } });
  }
  async function access(id, r, origin) {
    const c = client(id, r, origin);
    c.setCredentials({ refresh_token: secrets(id, r).refreshToken });
    const token = (await c.getAccessToken()).token;
    check(typeof token === "string" && token);
    return token;
  }
  async function json(url, token, body) {
    const response = await (options.searchConsoleFetch || options.transport || fetch)(url, {
      method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error", signal: AbortSignal.timeout(15000),
    });
    check(response.ok);
    // Bound the provider payload before decoding; never surface provider error bodies.
    const chunks = []; let size = 0;
    for await (const chunk of response.body) { size += chunk.length; check(size <= 2097152); chunks.push(chunk); }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8")); check(value && typeof value === "object" && !value.error);
    return value;
  }
  async function properties(token) {
    const data = await json(endpoint, token);
    check(data.siteEntry == null || Array.isArray(data.siteEntry));
    const entries = data.siteEntry || [];
    check(entries.length <= 10000);
    const seen = new Set();
    return entries.filter(p => p && typeof p.siteUrl === "string" && p.siteUrl.length <= 2048 && !/[\x00-\x1f]/.test(p.siteUrl) &&
      ["siteOwner", "siteFullUser", "siteRestrictedUser"].includes(p.permissionLevel) && !seen.has(p.siteUrl) && seen.add(p.siteUrl))
      .map(p => ({ siteUrl: p.siteUrl, permissionLevel: p.permissionLevel }));
  }
  function dates(b) {
    for (const field of ["startDate", "endDate"]) {
      const value = b[field];
      if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)
        fail("Choose a valid calendar date.", field);
    }
    if (b.startDate > b.endDate) fail("Start date must be on or before End date.", "startDate");
    if (b.endDate > isoDate(now())) fail("End date cannot be in the future. Search Console uses Pacific Time.", "endDate");
    if (b.type != null && b.type !== "web") fail("Only Web search reporting is supported.");
    return { startDate: b.startDate, endDate: b.endDate, type: "web" };
  }
  function result(data) {
    check(data.rows == null || Array.isArray(data.rows));
    const rows = data.rows || [];
    check(rows.length <= 1 && (!data.responseAggregationType || data.responseAggregationType === "byProperty"));
    if (!rows.length) return { status: "No data", metrics: { clicks: 0, impressions: 0, ctr: 0, position: null } };
    const { clicks, impressions, ctr, position } = rows[0];
    check([clicks, impressions].every(x => Number.isSafeInteger(x) && x >= 0) && clicks <= impressions &&
      Number.isFinite(ctr) && ctr >= 0 && ctr <= 1 && Number.isFinite(position) && position >= 0);
    return { status: impressions ? "Synced" : "No data", metrics: { clicks, impressions, ctr, position: impressions ? position : null } };
  }
  function act(id, u, b, session, origin) {
    if (b.op === "state") return state(id, origin);
    authorize(session, id, u.id, b.op !== "disconnect");
    if (!origin) fail("A trusted local listener or hosted HTTPS origin is required.", "action", 503);
    if (!vault.ready) fail("Private credential storage is unavailable. Ask the operator to restore the existing workspace key.", "action", 503);
    const r = record(id), revision = r?.revision || null;
    if (b.revision !== revision) fail("Search Console settings changed. Refresh this card first.", "action", 409);
    const finish = () => state(id, origin);
    if (b.op === "save") {
      const clientId = typeof b.clientId === "string" ? b.clientId.trim() : "";
      if (!/^[a-z0-9_.-]{10,250}\.apps\.googleusercontent\.com$/i.test(clientId)) fail("Paste your dedicated Google Web application Client ID.", "clientId");
      const old = secrets(id, r);
      const clientSecret = typeof b.clientSecret === "string" && b.clientSecret.trim() ? b.clientSecret.trim() : r?.clientId === clientId ? old.clientSecret : "";
      if (typeof clientSecret !== "string" || !/^[\x21-\x7e]{8,500}$/.test(clientSecret)) fail("Paste the Client Secret. Leave blank only to keep the saved secret for this Client ID.", "clientSecret");
      if (r?.clientId === clientId && old.clientSecret === clientSecret) return finish();
      store(id, { clientId, sealed: vault.seal(id, JSON.stringify({ clientSecret })), revision: randomUUID(), hasRefresh: false, properties: [], property: "", status: "Setup required", message: "Settings saved. Connect Google next." });
      for (const [key, p] of pending) if (p.id === id) pending.delete(key);
      ctx(id).note(null, "Saved workspace Search Console OAuth settings; reconnect required");
      return finish();
    }
    if (b.op === "disconnect") {
      store(id, { revision: randomUUID(), hasRefresh: false, properties: [], property: "", status: "Setup required", message: "Disconnected. Saved Search Console credentials were removed." });
      for (const [key, p] of pending) if (p.id === id) pending.delete(key);
      ctx(id).note(null, "Disconnected workspace Search Console; historical snapshots retained");
      return finish();
    }
    if (!r?.sealed || !r.clientId) fail("Save the dedicated Search Console Client ID and Client Secret first.");
    if (b.op === "connect") {
      for (const [key, p] of pending) if (p.until <= now() || p.id === id) pending.delete(key);
      check(pending.size < 500, "Try connecting again later.", 429);
      const oauthCookie = randomBytes(32).toString("hex"), stateToken = randomBytes(32).toString("hex"), verifier = randomBytes(32).toString("base64url"), next = randomUUID();
      const c = client(id, r, origin);
      const url = c.generateAuthUrl({ scope: [SEARCH_CONSOLE_SCOPE], access_type: "offline", prompt: "consent select_account", state: stateToken,
        include_granted_scopes: false, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") });
      store(id, { ...r, revision: next, message: "Complete Google authorization to load your properties." });
      pending.set(oauthCookie, { state: stateToken, verifier, id, uid: u.id, session, origin, revision: next, until: now() + 300000 });
      return { ...finish(), url, oauthCookie };
    }
    if (!r.hasRefresh) fail("Connect Google before choosing a property or syncing.");
    if (b.op === "select") {
      if (!r.properties?.some(p => p.siteUrl === b.property)) fail("Select a property returned by Google for this connection.", "property");
      if (b.property !== r.property) store(id, { ...r, property: b.property, revision: randomUUID(), lastReport: null, request: null, attempt: null, status: "Connected", message: "Property selected. Choose dates and Sync." });
      return finish();
    }
    if (!["check", "sync"].includes(b.op)) fail("Unknown Search Console action.");
    const range = b.op === "sync" ? dates(b) : null;
    if (range && (!r.property || b.property !== r.property || !r.properties?.some(p => p.siteUrl === r.property))) fail("Select and save an authorized property first.", "property");
    return async () => {
      current(session, id, u.id, r.revision);
      if (busy.has(id)) fail("A Search Console request is running. Wait and refresh status.", "action", 409);
      const job = randomUUID(); busy.set(id, job);
      try {
        tx(() => store(id, { ...record(id), status: range ? "Syncing" : "Checking", message: range ? "Syncing the selected property and date range." : "Checking Google property access.",
          ...(range ? { request: range } : {}), attempt: { operation: b.op, property: r.property, ...(range || {}), started: now(), status: "Running" } }));
        const token = await access(id, r, origin);
        current(session, id, u.id, r.revision);
        const available = await properties(token);
        current(session, id, u.id, r.revision);
        if (r.property && !available.some(p => p.siteUrl === r.property)) {
          tx(() => store(id, { ...record(id), properties: available }));
          fail("This property is no longer available to the connected Google account. Check access and select an authorized property.", "property");
        }
        let report = null;
        if (range) {
          const data = await json(endpoint + "/" + encodeURIComponent(r.property) + "/searchAnalytics/query", token,
            { startDate: range.startDate, endDate: range.endDate, type: "web", aggregationType: "byProperty", dataState: "final" });
          current(session, id, u.id, r.revision);
          report = { property: r.property, ...range, ...result(data), synced: now() };
        }
        current(session, id, u.id, r.revision);
        tx(() => {
          const saved = record(id), ref = report && hash([report.property, report.type, report.startDate, report.endDate]);
          if (report) ctx(id).save("searchConsoleReport", ref, null, null, report, true);
          store(id, { ...saved, properties: available, ...(report ? { lastReport: ref } : {}), status: report ? report.status : "Connected",
            message: report ? report.status === "No data" ? "No data returned by Google for this property, Web search and date range." : "Search Console report synced." : available.length ? "Google access checked. Select a property and Sync." : "Connected, but Google returned no verified properties. Check this Google account's Search Console access.",
            attempt: { ...saved.attempt, finished: now(), status: "Succeeded" } });
        });
      } catch (error) {
        current(session, id, u.id, r.revision);
        tx(() => { const saved = record(id); store(id, { ...saved, status: "Failed", message: error.searchConsoleField === "property" ? error.message : "Google did not confirm this request. Check API access, property permissions and dates, then Check connection or reconnect. The last successful report is retained.",
          attempt: { ...saved.attempt, finished: now(), status: "Failed" } }); });
      } finally { if (busy.get(id) === job) busy.delete(id); }
      return finish();
    };
  }
  async function callback(cookie, params, origin) {
    const p = pending.get(cookie); pending.delete(cookie);
    check(p && p.until > now() && p.origin === origin && p.state === params.get("state"), "Invalid or expired Search Console authorization.", 400);
    current(p.session, p.id, p.uid, p.revision);
    try {
      check(!params.get("error") && params.get("code"));
      const r = record(p.id), old = secrets(p.id, r), c = client(p.id, r, origin);
      const { tokens } = await c.getToken({ code: params.get("code"), codeVerifier: p.verifier });
      check(tokens?.refresh_token && (!tokens.scope || tokens.scope.trim() === SEARCH_CONSOLE_SCOPE));
      current(p.session, p.id, p.uid, p.revision);
      c.setCredentials({ refresh_token: tokens.refresh_token });
      const token = tokens.access_token || (await c.getAccessToken()).token;
      check(typeof token === "string" && token);
      const available = await properties(token);
      current(p.session, p.id, p.uid, p.revision);
      tx(() => {
        store(p.id, { clientId: r.clientId, revision: randomUUID(), sealed: vault.seal(p.id, JSON.stringify({ clientSecret: old.clientSecret, refreshToken: tokens.refresh_token })),
          hasRefresh: true, properties: available, property: "", status: "Connected", message: available.length ? "Google connected. Select an authorized property." : "Google connected but returned no verified properties. Check account access, then Check connection." });
        ctx(p.id).note(null, "Connected workspace Search Console with read-only access");
      });
    } catch {
      try { current(p.session, p.id, p.uid, p.revision); tx(() => store(p.id, { ...record(p.id), status: "Failed", message: "Google authorization was not completed. Check the Search Console API, consent screen, exact redirect URI and offline read-only permission, then Connect Google again." })); } catch {}
      throw Object.assign(Error("Search Console authorization failed."), { status: 400 });
    }
  }
  return { act, callback };
}
