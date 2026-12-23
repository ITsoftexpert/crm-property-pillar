import pg from "pg";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { pgSettings } from "./database.js";
import { fileURLToPath } from "node:url";
const ident = (name) => '"' + name.replaceAll('"', '""') + '"';
export async function migrate(config, path) {
  if (!config) throw Error("Set CRM_PG_FILE before migrating");
  const schema = config.schema || "pillar";
  if (!/^[a-z][a-z0-9_]{0,55}$/.test(schema)) throw Error("Invalid schema");
  const db = new pg.Client({ ...config, connectionTimeoutMillis: 5000 });
  const source = path && new DatabaseSync(path, { readOnly: true });
  const [ddl, triggers] = readFileSync(
    new URL("./schema20.sql", import.meta.url),
    "utf8",
  ).split("-- AFTER IMPORT");
  let copied = 0,
    tables = 0;
  try {
    await db.connect();
    await db.query("BEGIN");
    await db.query("CREATE SCHEMA " + schema);
    await db.query("SET LOCAL search_path TO " + schema);
    await db.query(ddl);
    if (source) {
      source.exec("BEGIN");
      if (
        source.prepare("PRAGMA integrity_check").get().integrity_check !==
          "ok" ||
        source.prepare("PRAGMA foreign_key_check").get()
      )
        throw Error("Source integrity failed");
      const names = source
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
        )
        .all()
        .map((x) => x.name);
      const targets = new Set(
        [...ddl.matchAll(/CREATE TABLE (\w+)\(/g)].map((x) => x[1]),
      );
      if (
        !["users", "plans", "firms", "crew_control"].every((n) =>
          names.includes(n),
        ) ||
        names.some((n) => !targets.has(n) || n === "pillar_schema")
      )
        throw Error("Expected Phase 18, 19 or 20 CRM source");
      await db.query("DELETE FROM plans");
      for (const name of names) {
        if (["sessions", "invites"].includes(name)) continue;
        const table = ident(name);
        const cols = source
          .prepare("PRAGMA table_info(" + table + ")")
          .all()
          .map((c) => ident(c.name));
        const query =
          "INSERT INTO " +
          table +
          " (" +
          cols.join(",") +
          ") VALUES (" +
          cols.map((c, i) => "$" + (i + 1)).join(",") +
          ")";
        let count = 0;
        for (const row of source.prepare("SELECT * FROM " + table).iterate()) {
          await db.query(
            query,
            Object.values(row).map((v) =>
              v instanceof Uint8Array ? Buffer.from(v) : v,
            ),
          );
          count++;
        }
        if (
          Number(
            (await db.query("SELECT count(*) n FROM " + table)).rows[0].n,
          ) !== count
        )
          throw Error("Row verification failed for " + name);
        if (
          count &&
          ddl.includes("CREATE TABLE " + name + "(id BIGINT GENERATED")
        )
          await db.query(
            "SELECT setval(pg_get_serial_sequence($1,'id'),max(id)) FROM " +
              table,
            [name],
          );
        copied += count;
        tables++;
      }
      await db.query(
        "UPDATE turns SET delivery='Review' WHERE delivery='Sending';UPDATE deliveries SET status='Review' WHERE status='Sending'",
      );
      source.exec("COMMIT");
    }
    await db.query(triggers);
    await db.query("COMMIT");
    return { schema, tables, copied };
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    source?.close();
    await db.end();
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) throw Error("Supply a stopped pilot SQLite file or --empty");
  try {
    console.log(await migrate(pgSettings(), path === "--empty" ? null : path));
  } catch (e) {
    console.error("Migration failed", e.code || e.message);
    process.exitCode = 1;
  }
}
