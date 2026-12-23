import { app } from "./server.js";
import { migrate } from "./migrate.js";
import { pgSettings } from "./database.js";
import { dump, unseal } from "./pg-backup.js";
import { once } from "node:events";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const base = pgSettings();
if (!base?.host.startsWith("/") || base.database !== "pillar_19")
  throw Error("Only run against a private pillar_19 test cluster");
const schema = "drill_" + randomUUID().replaceAll("-", "");
const config = { ...base, schema };
const tmp = mkdtempSync(join(tmpdir(), "pillar19-"));
const [src, key, archive, out] = [
  "fixture.sqlite",
  "key",
  "backup.enc",
  "test.dump",
].map((x) => join(tmp, x));
writeFileSync(key, randomBytes(32));
const client = new pg.Client(config);
await client.connect();
try {
  const pilot = app(src);
  pilot.server.listen(0, "127.0.0.1");
  await once(pilot.server, "listening");
  const password = randomUUID();
  const credentials = {
    company: "Demo",
    trial: true,
    email: "demo@example.test",
    password,
  };
  async function use(server) {
    const origin = "http://127.0.0.1:" + server.address().port;
    let cookie = "";
    return async (action, body = {}) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 200, action);
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      return r.json();
    };
  }
  try {
    const call = await use(pilot.server);
    await call("signup", credentials);
    await call("crm", {
      op: "lead",
      workspace: 1,
      name: "First",
      phone: "9876543210",
    });
    await call("invite", { workspace: 1, email: "tester@example.test" });
  } finally {
    await new Promise((r) => pilot.server.close(r));
  }
  const counts = await migrate(config, src);
  assert(counts.copied > 5);
  await assert.rejects(migrate(config, src));
  const app19 = app(":memory:", Date.now, { postgres: config });
  app19.server.listen(0, "127.0.0.1");
  await once(app19.server, "listening");
  try {
    assert.throws(
      () => app(":memory:", Date.now, { postgres: config }),
      /Another CRM/,
    );
    const call = await use(app19.server);
    await call("login", credentials);
    const state = await call("state");
    assert.equal(state.f.plan, "Growth");
    assert.equal(state.crm.leads[0].name, "First");
    const { id } = await call("crm", {
      op: "lead",
      workspace: 1,
      name: "Second",
      phone: "9876543211",
    });
    assert(id > state.crm.leads[0].id);
    await dump(config, archive, key);
    await unseal(archive, out, key);
    await assert.rejects(unseal(archive, out, key));
  } finally {
    await new Promise((r) => app19.server.close(r));
  }
  const env = {
    ...process.env,
    PGHOST: base.host,
    PGPORT: String(base.port),
    PGUSER: base.user,
    PGDATABASE: base.database,
  };
  // Local pg_restore 18 emits a SET for PostgreSQL 17+. Strip only that
  // prologue statement when testing our own generated fixture on PostgreSQL 16.
  const sql = execFileSync(
    "pg_restore",
    ["--no-owner", "--no-privileges", "--file=-", out],
    { env, encoding: "utf8" },
  ).replace(/^SET transaction_timeout = 0;$/m, "");
  await client.query(
    "ALTER SCHEMA " + schema + " RENAME TO " + schema + "_old",
  );
  execFileSync(
    "psql",
    ["-X", "-v", "ON_ERROR_STOP=1", "--single-transaction", "-f", "-"],
    { env, input: sql },
  );
  assert.equal(
    (await client.query("SELECT id FROM " + schema + ".prospects")).rowCount,
    2,
  );
  assert.equal(
    (await client.query("SELECT id FROM " + schema + ".users")).rowCount,
    1,
  );
  assert.equal(
    (await client.query("SELECT * FROM " + schema + ".invites")).rowCount,
    0,
  );
  await client.query("BEGIN");
  await client.query("SET LOCAL search_path TO " + schema);
  assert.ok((await client.query("SELECT * FROM sessions")).rowCount);
  for (const k of [
    "finance37",
    "feedback37",
    "delete37",
    "job37",
    "portalSession38",
    "sso37",
  ])
    await client.query(
      "INSERT INTO op_records(firm,kind,ref,body,at) SELECT id,$1,'restore38','{}',0 FROM firms LIMIT 1",
      [k],
    );
  await client.query(
    readFileSync(new URL("./recovery31.sql", import.meta.url), "utf8"),
  );
  assert.equal((await client.query("SELECT * FROM sessions")).rowCount, 0);
  assert.equal(
    (
      await client.query(
        "SELECT id FROM op_records WHERE ref='restore38' AND kind LIKE 'restore38-%'",
      )
    ).rowCount,
    4,
  );
  assert.equal(
    (
      await client.query(
        "SELECT id FROM op_records WHERE kind IN ('portalSession38','sso37','job37','finance37','feedback37','delete37')",
      )
    ).rowCount,
    0,
  );
  console.log(
    "PASS restored portal grants cleared and automation records quarantined",
  );
  assert.equal(
    (await client.query("SELECT * FROM firms WHERE paused=1")).rowCount,
    1,
  );
  await client.query("COMMIT");
  console.log(
    "SQLite to PostgreSQL, isolation lock, ID sequence, encrypted backup and full restore passed",
    counts.tables,
    "tables",
  );
} finally {
  for (const suffix of ["", "_old"])
    await client.query("DROP SCHEMA IF EXISTS " + schema + suffix + " CASCADE");
  await client.end();
  rmSync(tmp, { recursive: true, force: true });
}
