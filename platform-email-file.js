import { existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { randomBytes, randomUUID, hkdfSync, createCipheriv, createDecipheriv } from "node:crypto";

export function platformEmailPath(dir, explicit) {
  if (explicit) return explicit;
  const current = dir + "startup-email/email.json";
  if (existsSync(current)) return current;
  const legacy = dir + "email.json";
  return existsSync(legacy) ? legacy : undefined;
}
const derived = master => hkdfSync("sha256", master, "pillar-startup-email", "private-file", 32);
export function readPlatformEmailFile(file) {
  try {
    const stored = JSON.parse(readFileSync(file, "utf8"));
    if (stored?.format !== "pillar-email-v1") return stored; // Existing CRM_EMAIL_FILE JSON remains supported.
    const master = readFileSync(file + ".key");
    if (master.length !== 32) throw Error();
    const bytes = Buffer.from(stored.sealed, "base64");
    const cipher = createDecipheriv("aes-256-gcm", derived(master), bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(-16));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString("utf8"));
  } catch { throw Error("Private platform email settings could not be read. Restore the settings file and its original key."); }
}
export function writePlatformEmailFile(file, config) {
  // Refuse to replace a lost key for an existing encrypted configuration.
  if (existsSync(file)) readPlatformEmailFile(file);
  const keyFile = file + ".key";
  if (!existsSync(keyFile)) {
    try { writeFileSync(keyFile, randomBytes(32), { flag: "wx", mode: 0o600 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  const master = readFileSync(keyFile);
  if (master.length !== 32) throw Error("Invalid private platform email key; existing key was preserved.");
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", derived(master), iv);
  const sealed = Buffer.concat([iv, cipher.update(JSON.stringify(config), "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temporary, JSON.stringify({ format: "pillar-email-v1", sealed }), { flag: "wx", mode: 0o600 });
    renameSync(temporary, file);
  } finally { if (existsSync(temporary)) unlinkSync(temporary); }
}
