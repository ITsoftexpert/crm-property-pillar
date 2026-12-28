import { randomBytes, randomUUID, hkdfSync, createCipheriv, createDecipheriv } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resendEmail } from "./channels.js";
import { workspaceGmail } from "./workspace-gmail.js";

// Reuse the existing MFA vault key when available. Local installs get a persistent
// private key on first startup; no owner terminal/configuration step is required.
export function loadWorkspaceEmailKey(dir, preferred) {
  const path = dir + "workspace-email.key";
  if (existsSync(path)) return readFileSync(path);
  if (preferred) return preferred;
  try { writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  return readFileSync(path);
}

export function workspaceSecretStore(secret, namespace = "pillar-workspace-email") {
  const ready = Buffer.isBuffer(secret) && secret.length === 32;
  const key = (id) => hkdfSync("sha256", secret, namespace, String(id), 32);
  function seal(id, token) {
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(id), iv);
    return Buffer.concat([iv, cipher.update(token, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
  }
  function open(id, sealed) {
    const bytes = Buffer.from(sealed, "base64");
    const cipher = createDecipheriv("aes-256-gcm", key(id), bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString("utf8");
  }
  return { ready, seal, open };
}

export function workspaceEmail({ options, ops, firm, all, run, tx, now, audit }) {
  const { ready, seal, open } = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey);
  const error = (message, field = "action", status = 400) => {
    throw Object.assign(Error(message), { status, emailField: field });
  };
  const ctx = (id) => ops.context(firm(id), { id: null }, true, null);
  const record = (id) => ctx(id).rec("workspaceEmail", "resend");
  const store = (id, data) => ctx(id).save("workspaceEmail", "resend", null, null, data, true);
  function email(value, field) {
    if (typeof value !== "string" || value.trim().length > 200 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value.trim()))
      error(field === "sender" ? "Enter a valid sender email, for example hello@yourcompany.com." : "Enter the inbox where you want to receive the test email.", field);
    return value.trim();
  }
  function state(id) {
    const r = record(id);
    const test = r?.test && { ...r.test };
    if (test?.status === "Sending" && now() - test.at > 60000) {
      test.status = "Review";
      test.message = "Delivery uncertain. Check your email provider and inbox before sending another test.";
    }
    return {
      ready, managed: !!r, connected: !!r?.sealed,
      version: r?.revision || null,
      sender: r?.sender || "", hasKey: !!r?.sealed,
      provider: r?.provider || "resend",
      verified: !!r?.verified, enabled: !!r?.enabled,
      test: test || null,
      legacy: !r && !!(options.marketing?.[id]?.emailFrom && options.marketing?.[id]?.emailKey),
    };
  }
  function stopQueued(id) {
    run("UPDATE deliveries SET status='Suppressed' WHERE firm=? AND channel='Email' AND status='Pending' AND CAST(id AS TEXT) IN (SELECT ref FROM op_records WHERE firm=? AND kind='workspaceEmailDelivery')", id, id);
  }
  function bindDelivery(id, delivery) {
    const r = record(id);
    if (r) ctx(id).save("workspaceEmailDelivery", delivery, null, null, {
      revision: r.revision, enabled: r.enabled === true && r.verified === true,
      generation: r.generation || null,
    });
  }
  function config(id, delivery) {
    const r = record(id);
    if (!r) return undefined; // Preserve legacy configuration only for unmanaged workspaces.
    if (!ready || !r.sealed || !r.enabled || !r.verified) return {};
    if (delivery != null) {
      const binding = ctx(id).rec("workspaceEmailDelivery", delivery);
      if (binding?.revision !== r.revision || binding.enabled !== true ||
          (binding.generation || null) !== (r.generation || null)) return {};
    }
    try { return { emailFrom: r.sender, emailKey: open(id, r.sealed), emailProvider: r.provider || "resend", live: true }; }
    catch { return {}; } // Missing/wrong vault key must fail closed, never fall back.
  }
  function act(id, user, b, authorize) {
    if (b.op === "state" || b.op === "authorize") return state(id);
    if (!ready) error("Email storage is unavailable. Ask your administrator to check the server's private storage.", "action", 503);
    const r = record(id);
    // The browser never displays this token. It prevents stale tabs from testing,
    // enabling, replacing or removing a connection the owner has since changed.
    if (b.version !== (r?.revision || null))
      error("Email settings changed in another tab. Refresh test status before continuing.", "action", 409);
    if (b.op === "save") {
      const sender = email(b.sender, "sender");
      const provider = b.provider || r?.provider || "resend";
      if (!["gmail", "resend"].includes(provider)) error("Choose Gmail SMTP or Resend.");
      if (provider === "gmail" && !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i.test(sender)) error("Enter your Gmail address. Gmail uses this address as the sender.", "sender");
      const secretField = provider === "gmail" ? "appPassword" : "apiKey";
      const value = b[secretField];
      let token;
      if (value === "" && r?.sealed && (r.provider || "resend") === provider) token = open(id, r.sealed);
      else {
        token = typeof value === "string" ? provider === "gmail" ? value.replace(/\s/g, "") : value.trim() : "";
        if (provider === "gmail" ? !/^[a-z0-9]{16}$/i.test(token) : !/^re_[A-Za-z0-9_-]{8,500}$/.test(token))
          error(provider === "gmail" ? "Enter the 16-character Google App Password, not your Google account password." : "Paste your Resend API key. It starts with re_.", secretField);
      }
      stopQueued(id);
      store(id, { provider, sender: provider === "gmail" ? sender.toLowerCase() : sender, sealed: seal(id, token), revision: randomUUID(), verified: false, enabled: false, test: null });
      audit(id, user.id, "Saved workspace email sender; workflow sending disabled pending test");
      return state(id);
    }
    if (b.op === "disable" || b.op === "remove") {
      if (!r) error("Connect your sender first.");
      if (b.op === "remove" && b.confirm !== true) error("Confirm removal of this email connection.");
      stopQueued(id);
      // Keep a tombstone so old jobs can never fall back to legacy credentials.
      store(id, b.op === "remove" ? { revision: randomUUID(), sealed: null, enabled: false, verified: false } : {
        ...r, enabled: false, generation: randomUUID(),
      });
      audit(id, user.id, b.op === "remove" ? "Removed workspace email connection" : "Disabled workspace workflow emails");
      return state(id);
    }
    if (!r?.sealed) error("Save your sender and email credentials first.");
    if (b.op === "enable") {
      if (!r.verified) error("Send a test email and wait for your provider to accept it before enabling workflow emails.");
      store(id, { ...r, enabled: true });
      audit(id, user.id, "Enabled workspace workflow emails");
      return state(id);
    }
    if (b.op !== "test") error("Unknown email action.");
    const inbox = email(b.testInbox, "testInbox");
    if (r.test && now() - r.test.at < 60000) error("Wait one minute before sending another test.", "testInbox", 429);
    const since = now() - 3600000;
    if (all("SELECT body FROM op_records WHERE firm=? AND kind='workspaceEmailTest' AND at>?", id, since).length >= 5)
      error("Five tests have been requested this hour. Try again later.", "testInbox", 429);
    if ((r.test?.status === "Review" || (r.test?.status === "Sending" && now() - r.test.at > 60000)) && b.confirmUncertain !== true)
      error("Check your provider and inbox for the previous test before sending another one.", "testInbox", 409);
    const attempt = randomUUID();
    const test = { attempt, inbox, status: "Sending", at: now() };
    ctx(id).save("workspaceEmailTest", attempt, null, null, { revision: r.revision, status: "Sending" });
    store(id, { ...r, test });
    return async () => {
      authorize();
      const current = record(id);
      if (current?.revision !== r.revision || current.test?.attempt !== attempt) return state(id);
      let result;
      let token;
      try {
        token = open(id, r.sealed);
      } catch {
        result = { status: "Failed", field: r.provider === "gmail" ? "appPassword" : "apiKey", message: "The saved credential could not be read. Replace it and send a new test." };
      }
      if (token) {
        const message = {
          from: r.sender, key: token, to: inbox,
          subject: "Your Pillar workspace email test",
          text: "Your workspace email connection is ready for testing. If you received this email, return to Pillar to enable approved workflow emails.",
          idempotencyKey: "pillar-workspace-test-" + id + "-" + attempt,
        };
        result = r.provider === "gmail" ? await workspaceGmail(message) : await resendEmail(options.transport || fetch, message);
      }
      tx(() => {
        const d = ctx(id), saved = record(id);
        d.update("workspaceEmailTest", d.rec("workspaceEmailTest", attempt), { status: result.status });
        if (saved?.revision === r.revision && saved.test?.attempt === attempt) {
          store(id, { ...saved, verified: saved.verified || result.status === "Accepted", test: { ...test, ...result } });
        }
        audit(id, user.id, "Workspace email test: " + result.status);
      });
      return state(id);
    };
  }
  function senderSnapshot(id) {
    const r = record(id);
    if (!r?.sealed || !r.verified || !ready) return null;
    return { provider: r.provider || "resend", emailFrom: r.sender, emailKey: open(id, r.sealed) };
  }
  return { act, config, bindDelivery, senderSnapshot };
}
