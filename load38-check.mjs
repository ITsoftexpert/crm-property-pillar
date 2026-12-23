import { app } from "./server.js";
import { migrate } from "./migrate.js";
import { pgSettings } from "./database.js";
import { fork } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import pg from "pg";
const cfg = pgSettings();
assert(
  cfg?.host.startsWith("/") &&
    cfg.database === "pillar_19" &&
    process.env.PILLAR_PG_TEST === "yes",
);
if (process.send) {
  const schema = process.argv[2];
  assert(/^load38_[0-9a-f]{32}$/.test(schema));
  const { server } = app(":memory:", Date.now, {
    postgres: { ...cfg, schema, waitForPrimary: true },
    transport: async () => {
      throw Error("Offline");
    },
  });
  server.listen(0, "127.0.0.1", () => process.send(server.address().port));
  process.on("disconnect", () => process.exit());
} else {
  const schema = "load38_" + randomUUID().replaceAll("-", "");
  const db = new pg.Client(cfg);
  await db.connect();
  const workers = [];
  function start() {
    const runner = fork(new URL(import.meta.url), [schema]);
    workers.push(runner);
    return once(runner, "message", {
      signal: AbortSignal.timeout(180000),
    }).then(([port]) => "http://127.0.0.1:" + port);
  }
  try {
    await migrate({ ...cfg, schema });
    let origin = await start();
    const clients = [];
    async function api(c, action, data = {}) {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: {
          origin,
          cookie: c.cookie || "",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ workspace: c.id, ...data }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await r.json();
      assert.equal(r.status, 200, action + ": " + result.error);
      if (r.headers.has("set-cookie"))
        c.cookie = r.headers.get("set-cookie").split(";")[0];
      return result;
    }
    for (let id = 1; id <= 3; id++) {
      const c = { id };
      await api(c, "signup", {
        company: "Test " + id,
        email: "load" + id + "@example.test",
        password: randomUUID(),
        trial: true,
      });
      const { id: lead } = await api(c, "crm", {
        op: "lead",
        name: "Tenant " + id,
        phone: "9876543210",
      });
      c.lead = lead;
      clients.push(c);
    }
    await db.query("SET search_path TO " + schema);
    for (const c of clients)
      await db.query(
        `WITH fixtures AS (INSERT INTO items(firm,kind,name,created) SELECT $1,'leads','Tenant '||$1::text,(extract(epoch from now())*1000)::bigint FROM generate_series(1,99) RETURNING id)
 INSERT INTO prospects(id,firm,phone,agent,stage,budget,source) SELECT id,$1,'9100'||id::text,$1,'New',5000000,'Web' FROM fixtures`.replace(
          "$1::text",
          "($1::bigint)::text",
        ),
        [c.id],
      );
    const check = async (c) => {
      const { crm, f } = await api(c, "state");
      assert.equal(f.id, c.id);
      assert.equal(crm.leads.length, 100);
      assert(crm.leads.every((x) => x.name === "Tenant " + c.id));
    };
    for (const c of clients) await check(c);
    let writes = 0;
    for (const concurrency of [1, 5, 15]) {
      const n = 120,
        times = [],
        t0 = performance.now();
      let errors = 0;
      await Promise.all(
        Array.from({ length: concurrency }, async (_, i) => {
          for (let j = i; j < n; j += concurrency) {
            const c = clients[j % 3],
              at = performance.now();
            try {
              if (j % 10 === 0) {
                await api(c, "crm", {
                  op: "note",
                  lead: c.lead,
                  note: "Load receipt " + concurrency + "-" + j,
                });
                writes++;
              } else await check(c);
            } catch (e) {
              if (!errors++) console.error(e.message);
            }
            times.push(performance.now() - at);
          }
        }),
      );
      times.sort((a, b) => a - b);
      const pct = (q) => Math.ceil(times[Math.ceil(q * n) - 1]);
      console.log(
        JSON.stringify({
          concurrency,
          n,
          errors,
          rps: +((1000 * n) / (performance.now() - t0)).toFixed(2),
          p50ms: pct(0.5),
          p95ms: pct(0.95),
          p99ms: pct(0.99),
        }),
      );
      assert.equal(errors, 0);
    }
    const standby = start();
    let ready = false;
    standby.then(() => (ready = true));
    await sleep(2300);
    assert(!ready);
    await check(clients[0]);
    const at = performance.now();
    workers[0].kill("SIGKILL");
    origin = await standby;
    for (const c of clients) await check(c);
    const count = (
      await db.query(
        "SELECT count(*) FROM history WHERE detail LIKE '%Load receipt%'",
      )
    ).rows[0].count;
    assert.equal(Number(count), writes);
    console.log(
      "PASS standby takeover including session checks",
      Math.round(performance.now() - at),
      "ms. Verified",
      writes,
      "committed notes and 300 isolated leads.",
    );
  } finally {
    for (const child of workers)
      if (child.exitCode === null && !child.signalCode) {
        const done = once(child, "exit");
        child.kill("SIGKILL");
        await done;
      }
    await db.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await db.end();
  }
}
