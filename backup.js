import { DatabaseSync, backup } from "node:sqlite";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  linkSync,
  rmSync,
  statSync,
  existsSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const magic = Buffer.from("PILLAR18");
function keyFrom(file) {
  const key = readFileSync(file);
  if (key.length !== 32) throw Error("Expected a binary 32-byte backup key");
  return key;
}
function readBounded(file) {
  if (
    statSync(file).size >
    128 * 1024 ** 2 + (file.endsWith(".sqlite") ? 0 : 36)
  )
    throw Error("Pilot backup limit exceeded");
  return readFileSync(file);
}
function checkDB(file, restore = false) {
  const db = new DatabaseSync(file, { readOnly: !restore });
  try {
    if (
      db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw Error("Invalid CRM database");
    db.prepare("SELECT id FROM firms LIMIT 1").get();
    if (restore)
      db.exec(
        "BEGIN IMMEDIATE;\n" +
          readFileSync(new URL("./recovery31.sql", import.meta.url), "utf8") +
          "\nCOMMIT;",
      );
  } finally {
    db.close();
  }
}
export async function archive(source, target, keyFile) {
  const key = keyFrom(keyFile);
  const dir = mkdtempSync(join(dirname(target), ".snapshot-"));
  const snap = join(dir, "snapshot.sqlite");
  try {
    const db = new DatabaseSync(source, { readOnly: true });
    try {
      await backup(db, snap);
    } finally {
      db.close();
    }
    checkDB(snap);
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(magic);
    const data = cipher.update(readBounded(snap)),
      end = cipher.final();
    writeFileSync(
      join(dir, "sealed"),
      Buffer.concat([magic, iv, cipher.getAuthTag(), data, end]),
      { mode: 0o600 },
    );
    linkSync(join(dir, "sealed"), target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function restore(source, target, keyFile) {
  const blob = readBounded(source);
  if (!blob.subarray(0, 8).equals(magic)) throw Error("Unsupported archive");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyFrom(keyFile),
    blob.subarray(8, 20),
  );
  decipher.setAAD(magic);
  decipher.setAuthTag(blob.subarray(20, 36));
  const data = Buffer.concat([
    decipher.update(blob.subarray(36)),
    decipher.final(),
  ]);
  const dir = mkdtempSync(join(dirname(target), ".restore-"));
  try {
    const snap = join(dir, "restored.sqlite");
    writeFileSync(snap, data, { mode: 0o600 });
    checkDB(snap, true);
    linkSync(snap, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function daily(source, dir, keyFile) {
  keyFrom(keyFile);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let busy = false;
  async function tick() {
    const target = join(
      dir,
      "pillar-" + new Date().toISOString().slice(0, 10) + ".enc",
    );
    if (busy || existsSync(target)) return;
    busy = true;
    try {
      await archive(source, target, keyFile);
    } catch (e) {
      console.error("Backup failed", e.code || e.message);
    } finally {
      busy = false;
    }
  }
  tick();
  return setInterval(tick, 3600000).unref();
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const [, , cmd, source, target] = process.argv;
  if (cmd === "keygen")
    writeFileSync(source, randomBytes(32), { flag: "wx", mode: 0o600 });
  else if (cmd === "save")
    await archive(source, target, process.env.CRM_BACKUP_KEY_FILE);
  else if (cmd === "restore")
    restore(source, target, process.env.CRM_BACKUP_KEY_FILE);
  else throw Error("Use keygen KEY or save/restore INPUT OUTPUT");
}
