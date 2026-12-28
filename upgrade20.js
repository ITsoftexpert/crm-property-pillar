import pg from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pgSettings } from "./database.js";
import { leadIntegrationPostgresDDL } from "./lead-integration-schema.js";
import { financePostgresDDL } from "./finance-schema.js";
export async function upgrade20(cfg) {
  const schema = cfg.schema || "pillar";
  if (!/^[a-z][a-z0-9_]{0,55}$/.test(schema)) throw Error("Check schema");
  const db = new pg.Client(cfg);
  try {
    await db.connect();
    await db.query("BEGIN");
    await db.query("SET LOCAL search_path TO " + schema);
    if (
      !(
        await db.query(
          "SELECT pg_try_advisory_xact_lock(hashtext(current_database()),hashtext(current_schema())) AS locked",
        )
      ).rows[0].locked
    )
      throw Error("Stop CRM before upgrading.");
    const { rows } = await db.query(
      "SELECT version FROM pillar_schema FOR UPDATE",
    );
    if (rows.length !== 1 || ![19, 20].includes(rows[0].version))
      throw Error("Expected Phase 19 or 20");
    if (rows[0].version === 19) {
      const ddl = readFileSync(new URL("schema20.sql", import.meta.url), "utf8")
        .split("\n")
        .filter((s) => /^CREATE (TABLE|INDEX) op_/.test(s));
      if (ddl.length !== 6) throw Error("Missing Phase 20 definitions");
      await db.query(ddl.join("\n"));
      await db.query("UPDATE pillar_schema SET version=20");
    }
    await db.query(
      "CREATE TABLE IF NOT EXISTS signup_contacts(uid BIGINT PRIMARY KEY REFERENCES users,phone TEXT UNIQUE NOT NULL,verified BIGINT NOT NULL,mode TEXT NOT NULL,ref TEXT UNIQUE NOT NULL,tries BIGINT NOT NULL,due BIGINT NOT NULL,status TEXT NOT NULL);",
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS tour_progress(uid BIGINT REFERENCES users,workspace BIGINT NOT NULL,step TEXT NOT NULL,revision BIGINT NOT NULL,updated BIGINT NOT NULL,PRIMARY KEY(uid,workspace));",
    );
    await db.query(
      "CREATE TABLE IF NOT EXISTS voice_preferences(uid BIGINT PRIMARY KEY REFERENCES users,preferences TEXT NOT NULL);",
    );
    await db.query(leadIntegrationPostgresDDL);
    await db.query(financePostgresDDL);
    await db.query("CREATE TABLE IF NOT EXISTS platform_passkeys(id TEXT PRIMARY KEY,uid BIGINT NOT NULL REFERENCES users,public_key TEXT NOT NULL,counter BIGINT NOT NULL,transports TEXT NOT NULL,created BIGINT NOT NULL)");
    await db.query("SELECT id FROM op_records LIMIT 1");
    await db.query("COMMIT");
    console.log("Phase 20 schema verified");
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await upgrade20(pgSettings());
