import { platformDelivery, emailSender } from "./verification.js";
import { platformEmailPath, readPlatformEmailFile } from "./platform-email-file.js";
import { paymentMode } from "./providers.js";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pgSettings } from "./database.js";

// Validate host-managed configuration without opening network connections or logging credentials.
export function preflight(env = process.env, dir = ".private/") {
  const requireSetting = (ok, name) => {
    if (!ok) throw Error("Check hosted setting " + name);
  };
  const origin = new URL(env.CRM_ORIGIN);
  requireSetting(
    origin.protocol === "https:" && origin.origin === env.CRM_ORIGIN,
    "CRM_ORIGIN",
  );
  requireSetting(
    pgSettings(env.CRM_PG_FILE || dir + "postgres.json"),
    "CRM_PG_FILE",
  );
  const mfa = readFileSync(env.CRM_MFA_FILE || dir + "mfa.key");
  const backup = readFileSync(env.CRM_BACKUP_KEY_FILE);
  requireSetting(
    mfa.length === 32 && backup.length === 32 && !mfa.equals(backup),
    "separate MFA and backup keys",
  );
  if (env.CRM_INTEGRATION_KEY_FILE) {
    const integration = readFileSync(env.CRM_INTEGRATION_KEY_FILE);
    requireSetting(integration.length === 32 && !integration.equals(mfa) && !integration.equals(backup),
      "separate integration encryption key");
  }
  const json = (file) => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw Error("Invalid or unreadable server JSON configuration");
    }
  };
  const staging = env.CRM_ENV === "staging";
  requireSetting(
    !env.CRM_ENV || staging || env.CRM_ENV === "production",
    "environment",
  );
  const billing = env.CRM_BILLING_FILE ? json(env.CRM_BILLING_FILE) || {} : {};
  const mode = paymentMode(billing);
  if (staging) {
    requireSetting(
      mode === "sandbox" &&
        !billing.allowLivePackages &&
        !billing.allowLiveRenewals,
      "staging sandbox only",
    );
    requireSetting(
      env.WA_SEND !== "enabled" &&
        !env.CRM_SOCIAL_FILE &&
        !env.CRM_GROWTH_FILE &&
        !env.CRM_VOICE_FILE,
      "staging outbound disabled",
    );
    requireSetting(
      pgSettings(env.CRM_PG_FILE || dir + "postgres.json").schema ===
        "pillar_staging",
      "dedicated staging schema",
    );
  }
  if (mode === "live" && billing.razorpay)
    requireSetting(billing.razorpay.account, "live Razorpay account binding");
  if (env.CRM_VENDORS_FILE) {
    const v = json(env.CRM_VENDORS_FILE);
    requireSetting(
      v && typeof v === "object" && !Array.isArray(v),
      "vendor configuration",
    );
    const m = v.meta;
    if (staging) requireSetting(!m?.send, "staging WhatsApp send disabled");
    if (m)
      requireSetting(
        /^\d+$/.test(m.appId) &&
          /^\d+$/.test(m.configId) &&
          m.verify &&
          m.secret &&
          /^v\d+\.\d+$/.test(m.version),
        "embedded signup",
      );
    for (const [id, c] of Object.entries(v.workspaces || {})) {
      requireSetting(/^[1-9]\d*$/.test(id) && c, "vendor workspace");
      if (staging)
        requireSetting(
          !c.tally?.post && !c.zoho?.post,
          "staging ledger posting disabled",
        );
      if (c.tally?.post === true) {
        let url;
        try {
          url = new URL(c.tally.url);
        } catch {}
        requireSetting(
          url &&
            (url.protocol === "https:" ||
              url.origin === "http://127.0.0.1:9000") &&
            !url.username &&
            !url.password &&
            !url.search &&
            !url.hash &&
            c.tally.company &&
            c.tally.accounts &&
            c.tally.parties,
          "Tally bridge",
        );
      }
      const z = c.zoho;
      if (z?.post === true)
        requireSetting(
          ["in", "com", "eu"].includes(z.region) &&
            z.clientId &&
            z.clientSecret &&
            z.refreshToken &&
            z.deals &&
            /^\d+$/.test(z.organization),
          "Zoho Books",
        );
    }
  }
  const emailFile = platformEmailPath(dir, env.CRM_EMAIL_FILE);
  let email;
  try { email = emailFile && readPlatformEmailFile(emailFile); emailSender(email); }
  catch { requireSetting(false, "CRM_EMAIL_FILE platform email provider"); }
  requireSetting(email, "CRM_EMAIL_FILE");
  if (email.whatsapp) {
    try {
      platformDelivery(email);
    } catch {
      requireSetting(false, "CRM_EMAIL_FILE whatsapp authentication");
    }
    requireSetting(
      !staging || email.whatsapp.testOnly === true,
      "staging WhatsApp authentication testOnly",
    );
  }
  const numbers = new Map();
  const recordNumber = (n, id) => {
    requireSetting(
      typeof n === "string" &&
        /^\d+$/.test(n) &&
        (!numbers.has(n) || numbers.get(n) === id),
      "unique WhatsApp number assignment",
    );
    numbers.set(n, id);
  };
  if (env.WA_NUMBER_ID) recordNumber(env.WA_NUMBER_ID, env.WA_FIRM);
  const channels = existsSync(dir + "channels.json")
    ? json(dir + "channels.json")
    : {};
  for (const [id, c] of Object.entries(channels)) {
    requireSetting(
      /^[1-9]\d*$/.test(id) && c && typeof c === "object",
      "channel workspace ID",
    );
    if (staging)
      requireSetting(!c.live && !c.inbox?.send, "staging channel disabled");
    if (c.waNumber) recordNumber(c.waNumber, id);
    if (c.inbox)
      requireSetting(
        c.waNumber &&
          c.waToken &&
          c.inbox.secret &&
          c.inbox.verify &&
          /^v\d+\.\d+$/.test(c.version) &&
          id !== env.WA_FIRM,
        "workspace inbox",
      );
  }
  const routes = env.CRM_INTEGRATIONS_FILE
    ? json(env.CRM_INTEGRATIONS_FILE)
    : {};
  const keys = new Set();
  for (const [id, row] of Object.entries(routes)) {
    requireSetting(
      /^[1-9]\d*$/.test(id) && row && typeof row === "object",
      "connector workspace ID",
    );
    if (staging)
      requireSetting(!Object.keys(row).length, "staging relays disabled");
    for (const [k, c] of Object.entries(row)) {
      if (k === "calendar") {
        requireSetting(
          c.calendarId &&
            (c.token || (c.refreshToken && c.clientId && c.clientSecret)),
          "calendar credentials",
        );
        continue;
      }
      requireSetting(
        typeof c.secret === "string" &&
          c.secret.length >= 32 &&
          !keys.has(c.secret),
        "distinct connector secret",
      );
      keys.add(c.secret);
      if (
        [
          "books",
          "billingmail",
          "financeops",
          "erasure",
          "conversions",
          "custom",
          "zoho",
          "leadsquared",
          "sell-do",
          "salesforce",
          "sheets",
        ].includes(k)
      ) {
        let u;
        try {
          u = new URL(c.url);
        } catch {}
        requireSetting(
          u &&
            u.protocol === "https:" &&
            u.hostname.includes(".") &&
            !u.username &&
            !u.password &&
            !u.hash &&
            !u.search &&
            !u.port,
          "HTTPS relay destination",
        );
      }
    }
  }
  return {
    workspaces: Object.keys(routes).length,
    messagingNumbers: numbers.size,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log("Local configuration validated", preflight());
  } catch (e) {
    console.error(
      e.message.startsWith("Check hosted")
        ? e.message
        : "Hosted configuration missing or invalid",
    );
    process.exitCode = 1;
  }
}
