import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { permits } from "./monetization.js";
import { workspaceSecretStore } from "./workspace-email.js";

export function localVoiceTest({ options, ops, firm, one, all, run, now, check }) {
  const runtime = options.localVoiceTestRuntime === true && !options.origin && !options.staging &&
    process.env.NODE_ENV !== "production" && !["production", "staging"].includes(process.env.CRM_ENV);
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-local-twilio-voice");
  const ctx = id => ops.context(firm(id), { id: null }, true, null);
  const record = id => ctx(id).rec("localVoiceTest", "twilio");
  const save = (id, r) => ctx(id).save("localVoiceTest", "twilio", null, null, r, true);
  let gateway = { ready: false, port: null, error: "Voice callback listener is starting." };
  const fail = (message, field = "action", status = 400) => { throw Object.assign(Error(message), { status, localVoiceField: field }); };
  function entitled(id) {
    const f = firm(id);
    if (!f || f.paused) return "This workspace is paused. Calling remains unavailable.";
    if (f.plan === "Free" || (f.expires && f.expires <= now())) return "Real calls require an active paid plan or trial, plus Call log & director digest (call_digest). No plan has been changed.";
    if (!permits(f, "call_digest")) return "This workspace needs the Call log & director digest entitlement (call_digest). Review Plans; no plan has been changed.";
    return "";
  }
  const owner = (id, actor) => !!one("SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'", id, actor);
  function token(id, r) {
    try { return vault.open(id, r.sealed); }
    catch { fail("The saved Twilio token could not be read. Replace it in local Voice setup.", "authToken", 503); }
  }
  function reason(id, r = record(id)) {
    if (!runtime) return "Local Twilio test mode is unavailable in hosted, staging or production runtimes. Existing hosted Voice configuration is unchanged.";
    if (!vault.ready) return "Private local credential storage is unavailable.";
    if (!r?.callbackOrigin) return "Voice callback setup required";
    if (!r?.sid || !r.sealed || !r.from || !r.recipient) return "Save the Twilio account, From number and one verified test recipient first.";
    if (!gateway.ready) return gateway.error || "Voice callback listener unavailable.";
    const plan = entitled(id);
    if (plan) return plan;
    if (!owner(id, r.actor)) return "The saving workspace owner no longer has access. Save the settings as the current owner.";
    try { token(id, r); } catch { return "The saved Auth Token could not be read. Replace it before enabling test mode."; }
    if (!r.enabled) return "Local Twilio test mode is disabled. Enable it explicitly after configuring the Voice-only HTTPS callback.";
    return "";
  }
  function state(id) {
    const r = record(id);
    const setupReason = reason(id, r);
    return { runtime, ready: vault.ready, managed: !!r, revision: r?.revision || null,
      accountSid: r?.sid || "", hasToken: !!r?.sealed, from: r?.from || "", recipient: r?.recipient || "", callbackOrigin: r?.callbackOrigin || "",
      enabled: r?.enabled === true, available: !setupReason, reason: setupReason,
      entitlement: entitled(id), status: !runtime ? "Unavailable in this runtime" : !r?.callbackOrigin ? "Voice callback setup required" : !r?.sealed ? "Setup required" : r.enabled && !setupReason ? "Local Twilio test enabled" : r.enabled ? "Enabled · setup needs attention" : r?.mode === "Disabled" ? "Disabled" : "Saved · disabled",
      gateway: { ...gateway, target: gateway.port ? "http://127.0.0.1:" + gateway.port : "" },
      paths: ["POST /voice/{call-reference}/answer", "POST /voice/{call-reference}/status", "POST /voice/{call-reference}/{interaction-number}"],
    };
  }
  function suppressScheduled(id) {
    for (const call of ctx(id).many("voice")) {
      if (call.localVoiceRevision && call.status === "Scheduled") {
        ctx(id).update("voice", call, { status: "Suppressed", ended: now(), setupReason: "Local test settings changed or were disabled; no call placed." });
        ctx(id).note(call.lead, "Local Twilio call suppressed after a setup change");
      }
    }
  }
  function act(id, u, b) {
    if (b.op === "state" || b.op === "check") return state(id); // Local readiness only, no Twilio/proxy request.
    if (!runtime) fail("Local Twilio test setup is allowed only in the loopback SQLite test runtime.", "action", 403);
    if (!owner(id, u.id)) fail("Only the current workspace owner can configure this test connection.", "action", 403);
    if (!vault.ready) fail("Private credential storage is unavailable.", "action", 503);
    const r = record(id);
    if (b.revision !== (r?.revision || null)) fail("Voice settings changed. Refresh local Voice setup before continuing.", "action", 409);
    if (b.op === "disable") {
      suppressScheduled(id);
      save(id, { ...r, enabled: false, activeRevision: null, mode: "Disabled", revision: randomUUID(), actor: u.id });
      ctx(id).note(null, "Disabled local Twilio Voice test; no call placed");
      return state(id);
    }
    if (b.op === "save") {
      const str = name => typeof b[name] === "string" ? b[name].trim() : "";
      const sid = str("accountSid"), from = str("from").replace(/[\s()-]/g, ""), recipient = str("recipient").replace(/[\s()-]/g, "");
      if (!/^AC[a-fA-F0-9]{32}$/.test(sid)) fail("Enter the Twilio Account SID beginning with AC.", "accountSid");
      const authToken = str("authToken") || (r?.sealed ? token(id, r) : "");
      if (!/^[\x21-\x7e]{16,256}$/.test(authToken)) fail("Enter the Twilio Auth Token. Leave blank only to retain the saved token.", "authToken");
      if (!/^\+1\d{10}$/.test(from)) fail("Enter your purchased Twilio +1 Voice number in E.164 format, for example +12025550123.", "from");
      if (!/^\+91[1-9]\d{9}$/.test(recipient)) fail("Enter the one verified +91 test recipient in E.164 format.", "recipient");
      const callbackOrigin = str("callbackOrigin");
      if (callbackOrigin) {
        try {
          const url = new URL(callbackOrigin);
          check(url.protocol === "https:" && url.origin === callbackOrigin && !url.username && !url.password && !url.search && !url.hash && !url.port && !isIP(url.hostname) && url.hostname.includes(".") && !/\.(local|localhost|internal|test)$/i.test(url.hostname));
        } catch { fail("Enter the trusted public HTTPS callback origin only, without a path, query, credentials or trailing slash.", "callbackOrigin"); }
      }
      suppressScheduled(id);
      save(id, { sid, from, recipient, callbackOrigin, sealed: vault.seal(id, authToken), actor: u.id,
        enabled: false, activeRevision: null, mode: "Saved", revision: randomUUID() });
      ctx(id).note(null, "Saved local Twilio Voice test settings; disabled, no call placed");
      return state(id);
    }
    if (b.op !== "enable") fail("Unknown local Voice setup action.");
    const pending = reason(id, { ...r, enabled: true });
    if (pending) fail(pending, r?.callbackOrigin ? "action" : "callbackOrigin", 409);
    const other = all("SELECT firm,body FROM op_records WHERE kind='localVoiceTest' AND ref='twilio' AND firm<>?", id).some(row => JSON.parse(row.body).enabled === true);
    if (other) fail("Another workspace already has local Twilio test mode enabled. Disable it there first.", "action", 409);
    suppressScheduled(id);
    const revision = randomUUID();
    ctx(id).save("localVoiceVersion", revision, null, null, { ...r, actor: u.id, version: revision });
    save(id, { ...r, enabled: true, activeRevision: revision, mode: "Enabled", revision: randomUUID(), actor: u.id });
    ctx(id).note(null, "Enabled local Twilio Voice test; waiting for explicit CALL authorization");
    return state(id);
  }
  function version(id, revision) {
    if (!runtime || !vault.ready) return null;
    const r = ctx(id).rec("localVoiceVersion", revision);
    if (!r) return null;
    try {
      return { provider: "twilio", firm: id, sid: r.sid, token: token(id, r), from: r.from,
        allow: [r.recipient], callbackOrigin: r.callbackOrigin, localVoiceRevision: revision, live: true };
    } catch { return null; }
  }
  function config(id) {
    const r = record(id);
    if (!runtime || !r?.enabled || !r.activeRevision) return null;
    return version(id, r.activeRevision);
  }
  function current(id, revision, phone) {
    const r = record(id);
    return !reason(id, r) && r.activeRevision === revision && r.recipient === "+" + phone;
  }
  const active = () => runtime ? all("SELECT firm FROM op_records WHERE kind='localVoiceTest' AND ref='twilio'").map(row => config(row.firm)).filter(Boolean) : [];
  return { runtime, act, state, config, version, current, active,
    gateway: value => { gateway = { ...gateway, ...value }; } };
}
