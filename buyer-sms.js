import { randomUUID } from "node:crypto";
import { workspaceSecretStore } from "./workspace-email.js";
import { twilioSMS } from "./channels.js";

export function buyerPortalSMS({ options, context, firm, one, normalize, audit, tx }) {
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-buyer-portal-sms");
  const ctx = id => context(firm(id), { id: null }, true, null);
  const record = id => ctx(id).rec("buyerPortalSMS", "twilio");
  const save = (id, data) => ctx(id).save("buyerPortalSMS", "twilio", null, null, data, true);
  const fail = (message, field = "action", status = 400) => {
    throw Object.assign(Error(message), { status, buyerSMSField: field });
  };
  function secret(id, r) {
    try { return vault.open(id, r.sealed); }
    catch { fail("The saved Auth Token could not be read. Replace it and save settings again.", "authToken", 503); }
  }
  function usable(id, r = record(id)) {
    const f = firm(id);
    if (!r?.enabled || !r.sealed || !r.accountSid || !r.sender || !r.allowed?.length || !vault.ready || !f || f.paused) return false;
    if (!one("SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'", id, r.actor)) return false;
    if (options.requireAdminMFA && !one("SELECT uid FROM factors WHERE uid=?", r.actor)) return false;
    try { secret(id, r); return true; } catch { return false; }
  }
  function publicStatus(id) {
    const r = record(id), available = usable(id, r);
    return { managed: !!r, available,
      message: available ? "SMS codes are available for authorized test phones." : r?.enabled ? "Buyer SMS delivery is unavailable. Contact the project team to check its setup." : "Buyer SMS codes are not enabled for this project. Contact the project team for a code." };
  }
  function state(id) {
    const r = record(id), enabled = usable(id, r);
    return { ready: vault.ready, managed: !!r, revision: r?.revision || null,
      accountSid: r?.accountSid || "", sender: r?.sender || "", hasToken: !!r?.sealed,
      allowedPhones: (r?.allowed || []).map(phone => "+" + phone).join("\n"), enabled,
      status: enabled ? "Enabled" : r?.mode === "Disabled" || r?.enabled ? "Disabled" : r?.sealed ? "Saved" : "Setup required",
      message: r?.enabled && !enabled ? "Buyer SMS is unavailable. Check private storage and the saving owner's workspace access and authenticator setup." : "",
      lastDelivery: r?.lastDelivery || null,
      legacy: !r && !!(options.portalOTP || (options.marketing?.[id]?.portalOTP && options.marketing[id].live && options.marketing[id].smsSid && options.marketing[id].smsToken && options.marketing[id].smsFrom)),
    };
  }
  function act(id, u, b) {
    if (b.op === "state") return state(id);
    if (!vault.ready) fail("Private SMS credential storage is unavailable.", "action", 503);
    const r = record(id);
    if (b.revision !== (r?.revision || null)) fail("Buyer SMS settings changed. Refresh this screen before continuing.", "action", 409);
    if (b.op === "disable") {
      // A persisted disabled record also blocks all legacy buyer SMS fallbacks.
      save(id, { ...r, enabled: false, mode: "Disabled", revision: randomUUID(), actor: u.id });
      audit(id, u.id, "Disabled Buyer Portal SMS; other messaging settings unchanged");
      return state(id);
    }
    if (b.op === "save") {
      const accountSid = typeof b.accountSid === "string" ? b.accountSid.trim() : "";
      if (!/^AC[a-fA-F0-9]{32}$/.test(accountSid)) fail("Enter the Twilio Account SID beginning with AC from your Twilio Console.", "accountSid");
      let token = typeof b.authToken === "string" ? b.authToken.trim() : "";
      if (!token && r?.sealed) token = secret(id, r);
      if (!/^[\x21-\x7e]{16,256}$/.test(token)) fail("Paste your Twilio Auth Token. Leave blank only to keep the saved token.", "authToken");
      let sender = typeof b.sender === "string" ? b.sender.trim() : "";
      if (sender.startsWith("+")) sender = sender.replace(/[\s()-]/g, "");
      if (!/^\+[1-9]\d{7,14}$/.test(sender) && !/^(?=.*[a-z])[a-z0-9 ]{1,11}$/i.test(sender)) fail("Use an SMS-capable Twilio number with +country code, or an approved alphanumeric Sender ID.", "sender");
      if (typeof b.allowedPhones !== "string" || b.allowedPhones.length > 1500) fail("Enter 1–20 authorized test phones, one per line with country code.", "allowedPhones");
      const rows = b.allowedPhones.split(/[\r\n,;]+/).map(value => value.trim()).filter(Boolean);
      if (!rows.length || rows.length > 20) fail("Enter 1–20 authorized test phones, one per line with country code.", "allowedPhones");
      let allowed;
      try {
        allowed = [...new Set(rows.map(value => {
          if (value.length > 40) throw Error();
          const phone = normalize(value);
          if (!/^[1-9]\d{7,14}$/.test(phone)) throw Error();
          return phone;
        }))];
      } catch { fail("Check each test phone. Use country code, for example +91 98765 43210, with one number per line.", "allowedPhones"); }
      save(id, { accountSid, sender, sealed: vault.seal(id, token), allowed,
        enabled: false, mode: "Saved", revision: randomUUID(), actor: u.id });
      audit(id, u.id, "Saved Buyer Portal SMS settings; explicit enable required");
      return state(id);
    }
    if (b.op !== "enable") fail("Unknown Buyer Portal SMS action.");
    if (!r?.sealed || !r.allowed?.length) fail("Save the Twilio sender, Auth Token and allowed test phones first.");
    secret(id, r);
    save(id, { ...r, enabled: true, mode: "Enabled", actor: u.id, revision: randomUUID() });
    audit(id, u.id, "Enabled Buyer Portal SMS for allowed test phones only");
    return state(id);
  }
  function valid(id, phone, revision) {
    const r = record(id);
    return usable(id, r) && r.revision === revision && r.allowed.includes(phone);
  }
  function prepare(id, phone) {
    const r = record(id);
    if (!usable(id, r)) throw Object.assign(Error("Buyer SMS codes are unavailable. Ask the project team to enable Buyer Portal SMS in Integrations."), { status: 409, portalField: "action" });
    if (!r.allowed.includes(phone)) throw Object.assign(Error("This phone is outside the authorized SMS test setup. Ask the project team to add your test number before requesting a code."), { status: 403, portalField: "phone" });
    return r.revision;
  }
  async function send(id, phone, text, revision) {
    if (!valid(id, phone, revision)) return { status: "Suppressed", message: "Buyer SMS setup changed. Ask the project team to check it before requesting another code." };
    const r = record(id);
    const result = await twilioSMS(options.transport || fetch, { smsSid: r.accountSid, smsToken: secret(id, r), smsFrom: r.sender }, {
      phone, text, canSend: () => valid(id, phone, revision),
    });
    tx(() => {
      if (record(id)?.revision !== revision) return;
      save(id, { ...record(id), lastDelivery: { status: result.status, message: result.status === "Accepted" ? "Twilio accepted a buyer code for delivery; phone receipt is separate." : result.message } });
      audit(id, null, "Buyer Portal SMS delivery: " + result.status);
    });
    return result;
  }
  return { act, publicStatus, prepare, send, valid };
}
