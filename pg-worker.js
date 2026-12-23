import { workerData } from "node:worker_threads";
import { readFileSync } from "node:fs";
import pg from "pg";
const { port, config, schema, test, flag } = workerData;
const asNumber = (s) => {
  const n = Number(s);
  if (!Number.isSafeInteger(n)) throw Error("Unsafe integer in PostgreSQL");
  return n;
};
for (const oid of [20, 1700]) pg.types.setTypeParser(oid, asNumber);
const db = new pg.Client({
  ...config,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  idle_in_transaction_session_timeout: 20000,
});
let dead = false;
db.on("error", () => {
  dead = true;
});
port.on("message", async ({ query, args }) => {
  try {
    if (query === "ready") {
      await db.connect();
      if (test) {
        await db.query("CREATE SCHEMA " + schema);
        await db.query("SET search_path TO " + schema);
        await db.query(
          readFileSync(new URL("schema20.sql", import.meta.url), "utf8"),
        );
      } else {
        await db.query("SET search_path TO " + schema);
        while (
          !config.adminCommand &&
          !(
            await db.query(
              "SELECT pg_try_advisory_lock(hashtext(current_database()),hashtext(current_schema())) AS locked",
            )
          ).rows[0].locked
        ) {
          if (!config.waitForPrimary)
            throw Error("Another CRM instance holds this database");
          Atomics.add(flag, 1, 1);
          await new Promise((ok) => setTimeout(ok, 1000));
        }
        await db
          .query("SELECT version FROM pillar_schema WHERE version=20")
          .then((x) => {
            if (!x.rowCount) throw Error("Run Phase 20 migration first");
          });
      }
      port.postMessage({});
    } else if (query === "shutdown") {
      if (test && !dead) await db.query("DROP SCHEMA " + schema + " CASCADE");
      await db.end();
      port.postMessage({});
    } else {
      if (dead) throw Error("PostgreSQL connection lost");
      const result = await db.query(query, args);
      port.postMessage({ rows: result.rows || [], count: result.rowCount });
    }
  } catch (e) {
    port.postMessage({ error: e.message, code: e.code || "PG_ERROR" });
  } finally {
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
  }
});
