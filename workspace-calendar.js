import { OAuth2Client } from "google-auth-library";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { workspaceSecretStore } from "./workspace-email.js";

const scope = "https://www.googleapis.com/auth/calendar.events.owned";
const hash = value => createHash("sha256").update(value).digest("hex");
export function workspaceCalendar({ options, ops, firm, one, all, now, tx, check, eligible, active, toggle, jobFor, retry }) {
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-workspace-calendar");
  const pending = new Map();
  const d = id => ops.context(firm(id), { id: null }, true, null);
  const record = id => d(id).rec("workspaceCalendar", "google");
  const store = (id, r) => d(id).save("workspaceCalendar", "google", null, null, r, true);
  const secrets = (id, r) => r?.sealed ? JSON.parse(vault.open(id, r.sealed)) : {};
  const fail = (message, field = "action", status = 400) => {
    throw Object.assign(Error(message), { status, calendarField: field });
  };
  const callbackURL = origin => new URL("/oauth/calendar", origin).href;
  function config(id) {
    const r = record(id);
    if (!r) return undefined; // Only unmanaged workspaces may use legacy settings.
    if (!vault.ready || !r.hasRefresh || !r.sealed) return null;
    try {
      return { ...secrets(id, r), clientId: r.clientId, calendarId: r.calendarId,
        managed: true, revision: r.revision, pull: false };
    } catch { return null; }
  }
  function included(id, visit) {
    const r = record(id);
    return !!r && ((Number.isSafeInteger(r.baseline) && visit.id > r.baseline) ||
      d(id).rec("calendarVisit", visit.id)?.pilot === r.pilot);
  }
  function state(id, origin) {
    const r = record(id), f = firm(id), connected = !!config(id), on = active(id);
    return { ready: vault.ready, managed: !!r, eligible: eligible(f),
      legacy: !r && !!options.integrations?.[id]?.calendar, enabled: on,
      revision: r?.revision || null, clientId: r?.clientId || "", calendarId: r?.calendarId || "",
      hasSecret: !!r?.sealed, connected, checked: r?.checked === true && connected,
      status: !r && options.integrations?.[id]?.calendar ? on ? "Legacy server connection enabled" : "Legacy server connection paused" : on ? "Sync enabled" : r?.checkStatus === "Failed" ? "Connection check failed" : r?.checked && connected ? "Connection checked" : connected ? "Connected" : r?.clientId ? "Saved · Connect Google Calendar next" : "Setup required",
      message: r?.message || "", callbackURL: callbackURL(origin),
      visits: all("SELECT t.id,t.project,t.at,t.status,i.name AS projectName FROM tours t JOIN items i ON i.id=t.project AND i.firm=t.firm WHERE t.firm=? ORDER BY t.id DESC", id).map(visit => {
        const selected = included(id, visit), job = r && jobFor(id, visit.id);
        const current = hash(JSON.stringify({ id: visit.id, project: visit.project, at: visit.at, status: visit.status }));
        const status = !r ? "Legacy connection" : !selected ? "Not selected" : !on ? "Paused" : !job || (job.version !== current && !["Review", "Sending"].includes(job.status)) ? "Waiting" : job.status === "Accepted" ? visit.status === "Scheduled" ? "Synced" : "Removed" : job.status;
        return { ...visit, selected, sync: status, error: job?.status === "Review" ? job.error || "Sync uncertain. Retry safely to reconcile this visit." : "" };
      }),
    };
  }
  function authorize(session, id, uid) {
    const user = one("SELECT s.user FROM sessions s JOIN members m ON m.firm=s.firm AND m.user=s.user WHERE s.hash=? AND s.firm=? AND s.user=? AND s.expires>? AND m.role='Owner'", session, id, uid, now());
    const f = firm(id);
    check(user && f && !f.paused && eligible(f) && (!options.requireAdminMFA || one("SELECT uid FROM factors WHERE uid=?", uid)), "Sign in again as the active workspace owner.", 403);
  }
  function current(session, id, uid, revision) {
    authorize(session, id, uid);
    check(record(id)?.revision === revision, "Calendar settings changed. Start again.", 409);
  }
  function act(id, u, b, session, origin) {
    if (b.op === "state") return state(id, origin);
    authorize(session, id, u.id);
    if (!vault.ready) fail("Private credential storage is unavailable.", "action", 503);
    const r = record(id);
    if (b.revision !== (r?.revision || null)) fail("Calendar settings changed. Refresh this screen first.", "action", 409);
    const finish = () => state(id, origin);
    if (b.op === "save") {
      const clientId = typeof b.clientId === "string" ? b.clientId.trim() : "";
      const calendarId = typeof b.calendarId === "string" ? b.calendarId.trim() : "";
      if (!/^[a-z0-9_.-]{10,250}\.apps\.googleusercontent\.com$/i.test(clientId)) fail("Paste the Google OAuth Web application Client ID.", "clientId");
      if (!/^[a-z0-9_.@-]{3,200}$/i.test(calendarId) || calendarId.toLowerCase() === "primary") fail("Paste the Calendar ID of your dedicated test calendar, rather than primary.", "calendarId");
      if (b.dedicated !== true) fail("Confirm that this is a dedicated test calendar you own.", "calendarId");
      const old = secrets(id, r);
      const clientSecret = typeof b.clientSecret === "string" && b.clientSecret.trim() ? b.clientSecret.trim() : r?.clientId === clientId ? old.clientSecret : "";
      if (typeof clientSecret !== "string" || !/^[\x21-\x7e]{8,500}$/.test(clientSecret)) fail("Paste the Google OAuth Client Secret. Leave it blank only to keep the saved secret for this Client ID.", "clientSecret");
      const same = r?.clientId === clientId && r?.calendarId === calendarId && clientSecret === old.clientSecret;
      if (same) return finish();
      toggle(id, u, false);
      const sameCalendar = r?.calendarId === calendarId;
      store(id, { clientId, calendarId, sealed: vault.seal(id, JSON.stringify({ clientSecret })),
        revision: randomUUID(), hasRefresh: false, checked: false,
        pilot: sameCalendar ? r.pilot : randomUUID(), baseline: sameCalendar ? r.baseline ?? null : null });
      d(id).note(null, "Saved workspace Google Calendar setup; sync paused pending authorization and check");
      return finish();
    }
    if (b.op === "disconnect") {
      toggle(id, u, false);
      // Keep a tombstone to prevent an implicit fallback to legacy credentials.
      store(id, { revision: randomUUID(), hasRefresh: false, checked: false, pilot: randomUUID(), baseline: null });
      d(id).note(null, "Disconnected workspace Google Calendar; remote events retained");
      return finish();
    }
    if (!r?.clientId || !r.sealed) fail("Save your Google Client ID, secret and Calendar ID first.");
    if (b.op === "connect") {
      for (const [key, value] of pending) if (value.until <= now() || value.session === session) pending.delete(key);
      check(pending.size < 500, "Try connecting again later.", 429);
      const cookie = randomBytes(32).toString("hex"), stateToken = randomBytes(32).toString("hex"), verifier = randomBytes(32).toString("base64url");
      const revision = randomUUID();
      const client = new OAuth2Client(r.clientId, secrets(id, r).clientSecret, callbackURL(origin));
      toggle(id, u, false);
      store(id, { ...r, revision, checked: false, checkStatus: null, message: "Complete Google authorization, then Check connection." });
      pending.set(cookie, { state: stateToken, verifier, origin, session, id, uid: u.id, revision, until: now() + 300000 });
      return { ...finish(), oauthCookie: cookie, url: client.generateAuthUrl({ scope: [scope], access_type: "offline", prompt: "consent select_account", state: stateToken,
        include_granted_scopes: false, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") }) };
    }
    if (b.op === "pause") { toggle(id, u, false); return finish(); }
    if (b.op === "select") {
      const visit = one("SELECT id,status FROM tours WHERE firm=? AND id=?", id, Number(b.visit));
      if (!visit || visit.status !== "Scheduled") fail("Select a scheduled visit in this workspace.");
      d(id).save("calendarVisit", visit.id, null, null, { pilot: r.pilot }, true);
      d(id).note(null, "Selected site visit #" + visit.id + " for Google Calendar sync");
      return finish();
    }
    if (b.op === "retry") { retry(id, u, Number(b.visit)); return finish(); }
    if (!config(id)) fail("Connect Google Calendar first.");
    if (b.op === "enable") {
      if (!r.checked) fail("Choose Check connection successfully before enabling sync.");
      if (r.baseline == null) store(id, { ...r, baseline: one("SELECT COALESCE(MAX(id),0) AS n FROM tours WHERE firm=?", id).n });
      toggle(id, u, true);
      d(id).note(null, "Enabled one-way Google Calendar sync for new and explicitly selected visits");
      return finish();
    }
    if (b.op !== "check") fail("Unknown calendar action.");
    return async () => {
      let message = "", ok = false;
      try {
        current(session, id, u.id, r.revision);
        const c = config(id), client = new OAuth2Client(c.clientId, c.clientSecret);
        client.setCredentials({ refresh_token: c.refreshToken });
        const token = (await client.getAccessToken()).token;
        current(session, id, u.id, r.revision);
        const response = await (options.transport || fetch)("https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(c.calendarId) + "/events?maxResults=1&fields=accessRole", {
          headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(8000),
        });
        check(response.ok);
        check((await response.json()).accessRole === "owner");
        ok = true;
        message = "Connected to your owned test calendar. Enable sync when ready.";
      } catch { message = "Could not check the calendar. Confirm its Calendar ID, Calendar API access and ownership; reconnect Google if access expired."; }
      current(session, id, u.id, r.revision);
      return tx(() => {
        const saved = record(id);
        if (!ok) toggle(id, u, false);
        store(id, { ...saved, checked: ok, checkStatus: ok ? "Accepted" : "Failed", message });
        return finish();
      });
    };
  }
  async function callback(cookie, params, origin) {
    const p = pending.get(cookie);
    pending.delete(cookie); // Consume even failed/denied callbacks.
    check(p && p.until > now() && p.origin === origin && p.state === params.get("state"), "Invalid or expired calendar authorization.", 400);
    current(p.session, p.id, p.uid, p.revision);
    try {
      check(!params.get("error") && params.get("code"));
      const r = record(p.id), old = secrets(p.id, r);
      const client = new OAuth2Client(r.clientId, old.clientSecret, callbackURL(origin));
      const { tokens } = await client.getToken({ code: params.get("code"), codeVerifier: p.verifier });
      check(tokens.refresh_token && (!tokens.scope || tokens.scope.split(" ").includes(scope)));
      current(p.session, p.id, p.uid, p.revision);
      tx(() => {
        store(p.id, { ...record(p.id), sealed: vault.seal(p.id, JSON.stringify({ clientSecret: old.clientSecret, refreshToken: tokens.refresh_token })),
          hasRefresh: true, checked: false, message: "Google access saved. Choose Check connection next." });
        d(p.id).note(null, "Authorized workspace Google Calendar; sync remains paused");
      });
    } catch {
      try {
        current(p.session, p.id, p.uid, p.revision);
        tx(() => store(p.id, { ...record(p.id), checked: false, message: "Google authorization was not completed. Connect again and allow offline Calendar event access." }));
      } catch {} // A revoked session or changed connection must not mutate settings.
      throw Object.assign(Error("Google Calendar authorization failed."), { status: 400 });
    }
  }
  return { act, callback, config, included, managed: id => !!record(id) };
}
