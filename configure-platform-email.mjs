// Local operator entry point. Secrets arrive only on redirected stdin, never argv.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { gmailSignup } from "./gmail-signup.js";
import { platformEmailPath, readPlatformEmailFile, writePlatformEmailFile } from "./platform-email-file.js";

try {
  const root = fileURLToPath(new URL("./", import.meta.url));
  if (resolve(process.cwd()) !== resolve(root) || process.env.CRM_ORIGIN || process.env.NODE_ENV === "production" || process.env.CRM_EMAIL_FILE)
    throw Error("Local operator setup is unavailable in this startup context.");
  let body = "";
  for await (const part of process.stdin) { body += part; if (Buffer.byteLength(body) > 4096) throw Error(); }
  const input = JSON.parse(body);
  const address = typeof input.address === "string" ? input.address.trim().toLowerCase() : "";
  const appPassword = typeof input.appPassword === "string" ? input.appPassword.replace(/\s/g, "") : "";
  gmailSignup({ address, appPassword }); // Validation/construction only: no verify(), sendMail(), or connection.
  const previous = platformEmailPath(root + ".private/");
  const config = (previous ? readPlatformEmailFile(previous) : {}) || {};
  if (typeof config !== "object" || Array.isArray(config)) throw Error("Invalid existing private email configuration");
  const file = root + ".private/startup-email/email.json";
  writePlatformEmailFile(file, { ...config, provider: "gmail", gmail: { address, appPassword } });
  console.log(JSON.stringify({ ok: true, file, hasWhatsApp: !!config.whatsapp,
    dashboardOverrides: existsSync(root + ".private/platform-signup.json") }));
} catch {
  console.error("Gmail settings were not saved. Check the Gmail address, App Password, private file permissions and startup context. No secret was printed.");
  process.exitCode = 1;
}
