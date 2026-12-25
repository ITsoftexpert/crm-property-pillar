import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Only the actual listener supplies a local redirect origin. Request Host and
// forwarded headers deliberately have no part in this decision.
export function googleSignInOrigin(hosted, address) {
  if (hosted) return hosted;
  if (address && typeof address !== "string" &&
      address.address === "127.0.0.1" && Number.isInteger(address.port) &&
      address.port > 0 && address.port <= 65535)
    return "http://127.0.0.1:" + address.port;
  return undefined;
}

export function readGoogleSettings(file) {
  if (!file) return undefined;
  let value;
  try {
    const info = statSync(file);
    if (!info.isFile() || info.size > 16384) throw Error();
    // Windows editors can write a UTF-8 BOM. Never include parser errors or
    // configuration contents in a startup error.
    value = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw Error("Google Sign-In settings could not be read. Check the private CRM_GOOGLE_FILE JSON file; its contents have not been logged.");
  }
  if (value === null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.clientId !== "string" ||
      !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(value.clientId) ||
      value.clientId.length > 300 ||
      typeof value.clientSecret !== "string" ||
      !/^[\x21-\x7e]{8,512}$/.test(value.clientSecret) ||
      /PLACEHOLDER|YOUR[_ -]|PASTE[_ -]/i.test(value.clientId + " " + value.clientSecret))
    throw Error("Google Sign-In settings are incomplete. Enter clientId and clientSecret from a Google Web application client in the private settings file, or use null to disable Google Sign-In.");
  return { clientId: value.clientId, clientSecret: value.clientSecret };
}

// The Windows launcher validates settings without starting the app, touching
// its database, or making a provider request. Output contains no credentials.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] !== "--check" || !process.argv[3]) throw Error("Choose a private Google settings file.");
    console.log(readGoogleSettings(process.argv[3]) ? "Google Sign-In settings ready." : "Google Sign-In disabled.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
