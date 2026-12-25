import { randomBytes } from "node:crypto";
import { mkdirSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
const file = resolve(process.argv[2] || ".private/lead-integrations.key");
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
if (existsSync(file)) {
  if (readFileSync(file).length !== 32) throw Error("Existing integration key must contain exactly 32 binary bytes.");
  console.log("Existing key preserved: " + file);
} else {
  writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
  console.log("Integration key created: " + file);
}
console.log("Set CRM_INTEGRATION_KEY_FILE to this path before starting CRM. Back up this key separately; keep it private.");
