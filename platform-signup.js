import { existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { randomBytes, randomUUID, hkdfSync, createCipheriv, createDecipheriv } from "node:crypto";
import { platformDelivery } from "./verification.js";
import { gmailSignup } from "./gmail-signup.js";

// Separate from tenant workflow senders. Only encrypted platform credentials are
// persisted; the MFA master key remains in its existing private key file.
export function platformSignupSettings({ path, key, legacy, transport }) {
  const ready = !!path && Buffer.isBuffer(key) && key.length === 32;
  let saved = null;
  const vaultKey = () => hkdfSync("sha256", key, "pillar-platform-signup", "platform", 32);
  function readStored(file) {
    if (!file || !existsSync(file)) return null;
    if (!ready) throw Error("Existing platform signup settings require their MFA key");
    const bytes = Buffer.from(JSON.parse(readFileSync(file, "utf8")).sealed, "base64");
    const cipher = createDecipheriv("aes-256-gcm", vaultKey(), bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString("utf8"));
  }
  saved = readStored(path);
  let startupTests = readStored(path && path + ".tests") || {};
  const effective = () => saved ? saved.config || {} : legacy || {};
  const source = () => saved ? "dashboard" : legacy ? "startup" : "none";
  const fail = (message, field = "action") => { throw Object.assign(Error(message), { status: 400, signupField: field }); };
  const deliveryFor = config => platformDelivery(config, transport, config.provider === "gmail" ? gmailSignup(config.gmail) : null);
  function writeStored(file, next) {
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", vaultKey(), iv);
    const sealed = Buffer.concat([iv, cipher.update(JSON.stringify(next), "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
    const temporary = file + "." + randomUUID() + ".tmp";
    try { writeFileSync(temporary, JSON.stringify({ sealed }), { flag: "wx", mode: 0o600 }); renameSync(temporary, file); }
    finally { if (existsSync(temporary)) unlinkSync(temporary); }
  }
  function persist(next) { writeStored(path, next); saved = next; }
  function persistTest(metadata) {
    if (saved) persist({ ...saved, ...metadata });
    else { writeStored(path + ".tests", metadata); startupTests = metadata; }
  }
  function state() {
    const c = effective(), w = c.whatsapp || {}, metadata = saved || startupTests;
    return { ready, revision: saved?.revision || null, saved: !!saved, enabled: saved ? saved.enabled === true : !!legacy?.whatsapp,
      provider: c.provider || "resend", gmailAddress: c.gmail?.address || "", hasAppPassword: !!c.gmail?.appPassword,
      source: source(), dashboardDisabled: !!saved && saved.enabled !== true,
      canTestGmail: ready && c.provider === "gmail" && !!c.gmail?.address && !!c.gmail?.appPassword,
      emailTest: metadata.test ? { at: metadata.test.at,
        status: metadata.test.status === "Sending" && Date.now() - metadata.test.at > 60000 ? "Delivery uncertain" : metadata.test.status,
        ...(metadata.test.message ? { message: metadata.test.message } : {}) } : null,
      from: c.from || "", hasKey: !!c.key, numberId: w.numberId || "", hasToken: !!w.token,
      version: w.version || "", template: w.template || "", language: w.language || "",
      testOnly: w.testOnly === true, allowedPhones: w.allowedPhones || [] };
  }
  function save(b, emailOnly = false) {
    if (!ready) fail("Platform credential storage is unavailable. Check the server's MFA key.");
    if (b.revision !== (saved?.revision || null)) fail("Settings changed. Refresh this page before saving.");
    const old = effective();
    const text = (name, pattern, message) => {
      if (typeof b[name] !== "string" || b[name].length > 512 || !pattern.test(b[name].trim())) fail(message, name);
      return b[name].trim();
    };
    const provider = b.provider || "resend";
    if (!["resend", "gmail"].includes(provider)) fail("Choose Gmail SMTP or Resend.", "provider");
    let config;
    if (provider === "gmail") {
      const address = text("gmailAddress", /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i, "Enter your Gmail address.").toLowerCase();
      let password = b.appPassword === "" ? old.gmail?.appPassword : typeof b.appPassword === "string" ? b.appPassword.replace(/\s/g, "") : "";
      if (!/^[a-z0-9]{16}$/i.test(password || "")) fail("Enter the 16-character Google App Password, not your Google account password.", "appPassword");
      config = { provider, gmail: { address, appPassword: password } };
      gmailSignup(config.gmail); // Construct only: no SMTP verification or connection.
    } else {
      const from = text("from", /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/, "Enter a verified Resend sender email.");
      const apiKey = b.apiKey === "" && old.key ? old.key : text("apiKey", /^re_[A-Za-z0-9_-]{8,500}$/, "Paste your Resend sending API key.");
      config = { provider, key: apiKey, from };
    }
    const hasWhatsApp = [b.numberId, b.token, b.version, b.template, b.language].some(v => typeof v === "string" && v.trim());
    let w;
    if (!emailOnly && hasWhatsApp) {
      const token = b.token === "" && old.whatsapp?.token ? old.whatsapp.token : text("token", /^[A-Za-z0-9_.|\-]{10,512}$/, "Paste the Meta WhatsApp messaging access token.");
      w = {
      numberId: text("numberId", /^\d{1,32}$/, "Enter the Phone Number ID from Meta WhatsApp API Setup."), token,
      version: text("version", /^v\d+\.\d+$/, "Enter your supported Meta Graph API version, such as vNN.0."),
      template: text("template", /^[a-z0-9_]{1,128}$/, "Enter the approved authentication template name."),
      language: text("language", /^[a-z]{2,3}(_[A-Z]{2})?$/, "Enter the template language code, such as en_US."),
      };
    }
    if (emailOnly) w = old.whatsapp;
    if (!emailOnly && w && b.testOnly === true) {
      if (typeof b.allowedPhones !== "string" || b.allowedPhones.length > 4000) fail("Enter approved test numbers.", "allowedPhones");
      const phones = [...new Set(b.allowedPhones.split(/[\s,;]+/).filter(Boolean))];
      if (!phones.length || phones.length > 50 || phones.some(p => !/^\+[1-9]\d{7,14}$/.test(p))) fail("Use test numbers with + and country code, separated by commas.", "allowedPhones");
      w.testOnly = true; w.allowedPhones = phones;
    }
    const enabled = emailOnly ? saved ? saved.enabled === true : !!legacy?.whatsapp : b.enabled === true;
    if (w) { config.whatsapp = w; if (!emailOnly || enabled) deliveryFor(config); }
    if (enabled && !w) fail("Complete WhatsApp OTP settings before enabling signup delivery.");
    const next = { config, enabled, revision: randomUUID(), tests: ((saved || startupTests).tests || []).filter(t => t > Date.now() - 3600000) };
    persist(next);
    return state();
  }
  function test(b, authorize) {
    const config = effective(), metadata = saved || startupTests;
    if (!ready || config.provider !== "gmail" || !config.gmail?.address || !config.gmail?.appPassword) fail("No effective Gmail sender is configured. Save Gmail email settings first.");
    if (b.revision !== (saved?.revision || null)) fail("Settings changed. Refresh before testing.");
    if (typeof b.testInbox !== "string" || b.testInbox.length > 200 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(b.testInbox)) fail("Enter the inbox where you will receive the test email.", "testInbox");
    const recent = metadata.tests || [];
    const now = Date.now(), times = recent.filter(t => t > now - 3600000);
    if (times.length >= 5 || times.some(t => t > now - 60000)) fail("Wait one minute between tests; maximum five per hour.");
    if (metadata.test && ["Sending", "Delivery uncertain"].includes(metadata.test.status) && b.confirmUncertain !== true) fail("Check the previous test's inbox before sending another email.");
    const revision = saved?.revision || null, origin = source(), attempt = randomUUID();
    persistTest({ tests: [...times, now], test: { attempt, at: now, status: "Sending" } });
    return async () => {
      authorize();
      if (source() !== origin || (saved?.revision || null) !== revision) fail("Settings changed. Refresh before testing.");
      let test;
      try { await gmailSignup(config.gmail).test(b.testInbox, attempt); test = { attempt, at: now, status: "Accepted by Gmail" }; }
      catch (error) { test = { attempt, at: now, status: error.deliveryUncertain ? "Delivery uncertain" : "Failed", message: error.message }; }
      if (source() === origin && (saved?.revision || null) === revision && (saved || startupTests).test?.attempt === attempt) persistTest({ tests: [...times, now], test });
      authorize(); return state();
    };
  }
  return { state, save, test, hasSaved: () => !!saved,
    delivery: () => saved?.enabled ? deliveryFor(saved.config) : null };
}
