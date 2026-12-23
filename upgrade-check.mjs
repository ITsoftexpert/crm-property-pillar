import pg from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { upgrade20 } from "./upgrade20.js";
import { pgSettings } from "./database.js";
import assert from "node:assert/strict";
const cfg = pgSettings();
if (!cfg?.host.startsWith("/")) throw Error("Local PostgreSQL required");
const schema = "upgrade_" + randomUUID().replaceAll("-", "");
const db = new pg.Client(cfg);
await db.connect();
try {
  await db.query("CREATE SCHEMA " + schema);
  await db.query("SET search_path TO " + schema);
  await db.query(readFileSync("schema19.sql", "utf8"));
  await db.query("INSERT INTO users(email) VALUES ('old@example.test')");
  for (let i = 0; i < 2; i++) await upgrade20({ ...cfg, schema });
  assert.equal(
    (await db.query("SELECT version FROM pillar_schema")).rows[0].version,
    20,
  );
  assert.equal(
    (await db.query("SELECT email FROM users")).rows[0].email,
    "old@example.test",
  );
} finally {
  await db.query("DROP SCHEMA " + schema + " CASCADE");
  await db.end();
}
