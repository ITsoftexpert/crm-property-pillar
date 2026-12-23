import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  readFileSync,
  writeFileSync,
  appendFileSync,
  statSync,
  linkSync,
  mkdtempSync,
  rmSync,
  mkdirSync,
  existsSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { pgSettings } from "./database.js";
const magic = Buffer.from("PILLARPG19");
function key(file) {
  const k = readFileSync(file);
  if (k.length !== 32) throw Error("Invalid archive key");
  return k;
}
export async function dump(config, target, file) {
  const tmp = mkdtempSync(join(dirname(target), ".pgbackup-")),
    dest = join(tmp, "snapshot");
  try {
    const env = {
      PATH: process.env.PATH,
      PGDATABASE: config.database,
      PGUSER: config.user,
      PGHOST: config.host,
      PGPORT: String(config.port || 5432),
      PGCONNECT_TIMEOUT: "10",
      PGSSLMODE: config.host.startsWith("/") ? "disable" : "verify-full",
    };
    if (config.ssl?.ca) {
      env.PGSSLROOTCERT = join(tmp, "ca.pem");
      writeFileSync(env.PGSSLROOTCERT, config.ssl.ca, { mode: 0o600 });
    }
    if (config.password) env.PGPASSWORD = config.password;
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key(file), iv);
    cipher.setAAD(magic);
    writeFileSync(dest, Buffer.concat([magic, iv]), { mode: 0o600 });
    const proc = spawn(
      process.env.CRM_PG_DUMP || "pg_dump",
      [
        "--no-password",
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--schema=" + (config.schema || "pillar"),
      ],
      { env, stdio: ["ignore", "pipe", "inherit"], timeout: 900000 },
    );
    const [[status]] = await Promise.all([
      once(proc, "close"),
      pipeline(proc.stdout, cipher, createWriteStream(dest, { flags: "a" })),
    ]);
    if (status !== 0) throw Error("pg_dump failed");
    appendFileSync(dest, cipher.getAuthTag());
    linkSync(dest, target);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
export async function unseal(source, target, file) {
  const size = statSync(source).size,
    head = Buffer.alloc(magic.length + 12),
    tag = Buffer.alloc(16);
  const fd = openSync(source, "r");
  try {
    readSync(fd, head, 0, head.length, 0);
    readSync(fd, tag, 0, 16, size - 16);
  } finally {
    closeSync(fd);
  }
  if (!head.subarray(0, magic.length).equals(magic))
    throw Error("Invalid PostgreSQL archive");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    key(file),
    head.subarray(magic.length),
  );
  cipher.setAAD(magic);
  cipher.setAuthTag(tag);
  const tmp = mkdtempSync(join(dirname(target), ".pgrestore-")),
    dest = join(tmp, "snapshot");
  try {
    await pipeline(
      createReadStream(source, { start: head.length, end: size - 17 }),
      cipher,
      createWriteStream(dest, { mode: 0o600 }),
    );
    linkSync(dest, target);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
export function schedulePG(config, dir, file) {
  key(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let running = false;
  async function tick() {
    const target = join(
      dir,
      "postgres-" + new Date().toISOString().slice(0, 10) + ".enc",
    );
    if (running || existsSync(target)) return;
    running = true;
    try {
      await dump(config, target, file);
    } catch (e) {
      console.error("PostgreSQL backup failed", e.code || e.name);
    } finally {
      running = false;
    }
  }
  tick();
  setInterval(tick, 3600000).unref();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const [cmd, src, out] = process.argv.slice(2);
  if (cmd === "save")
    await dump(pgSettings(), src, process.env.CRM_BACKUP_KEY_FILE);
  else if (cmd === "unseal")
    await unseal(src, out, process.env.CRM_BACKUP_KEY_FILE);
  else throw Error("Use save ARCHIVE or unseal ARCHIVE NEW_DUMP");
}
