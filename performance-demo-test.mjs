import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { request } from "node:http";
import { once } from "node:events";
import { startPerformanceDemo } from "./performance-demo.mjs";
import { assertDemoDatabase, seedPerformanceDemo, DEMO_EMAIL, DEMO_PASSWORD } from "./performance-demo-seed.mjs";
async function setup(t) {
  const savedFetch = globalThis.fetch;
  const runtime = startPerformanceDemo({ port: 0, database: ":memory:" });
  await once(runtime.server, "listening");
  t.after(async () => { await new Promise(resolve => runtime.server.close(resolve)); globalThis.fetch = savedFetch; });
  let cookie = "";
  async function post(action, body = {}, expected = 200) {
    const response = await new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: runtime.server.address().port, path: "/api/" + action,
        method: "POST", headers: { "content-type": "application/json", origin: "http://127.0.0.1:" + runtime.server.address().port, cookie } }, resolve);
      req.on("error", reject); req.end(JSON.stringify(body));
    });
    let raw = ""; for await (const chunk of response) raw += chunk;
    cookie = response.headers["set-cookie"]?.map(x => x.split(";")[0]).join("; ") || cookie;
    assert.equal(response.statusCode, expected, action + ": " + raw.slice(0, 180));
    return JSON.parse(raw);
  }
  await post("login", { email: DEMO_EMAIL, password: DEMO_PASSWORD });
  const state = await post("state");
  return { ...runtime, post, workspace: state.u.firm };
}
test("demo seed is idempotent and refresh uses the existing reporting snapshots", async t => {
  const { db, post, workspace } = await setup(t);
  const counts = () => ["users", "firms", "members", "items", "op_records"].map(table => db.prepare("SELECT COUNT(*) AS n FROM " + table).get().n);
  const before = counts();
  const hash = Buffer.from(db.prepare("SELECT hash FROM users WHERE email=?").get(DEMO_EMAIL).hash);
  seedPerformanceDemo(db); seedPerformanceDemo(db);
  assert.deepEqual(counts(), before);
  assert.deepEqual(Buffer.from(db.prepare("SELECT hash FROM users WHERE email=?").get(DEMO_EMAIL).hash), hash);
  const read = () => post("performance", { op: "state", workspace });
  const first = await read(), refreshed = await read();
  assert.equal(first.rows.length, 1); assert.equal(refreshed.rows.length, 1);
  const row = refreshed.rows[0];
  assert.equal(row.demo, true); assert.equal(row.fresh, true); assert.equal(row.matched, true);
  assert.equal(row.views, 73500); assert.equal(row.clicks, 953); assert.equal(row.spend, 735000);
  assert.equal(row.daily.length, 7); assert.equal(new Set(row.daily.map(x => x.date)).size, 7);
  assert.equal(row.daily.reduce((n, x) => n + x.spend, 0), row.spend);
  assert.equal(row.leads, 0); assert.equal(row.bookings, 0); assert.equal(row.collected, 0);
  assert.match(refreshed.summary, /1\/1 synced with activity/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='adPlan'").get().n, 0);
});
test("demo seed refuses an existing unmarked database and preserves its data", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE client_data(name TEXT); INSERT INTO client_data VALUES('untouched')");
    assert.throws(() => assertDemoDatabase(db), /not an empty or marked/);
    assert.throws(() => seedPerformanceDemo(db), /not an empty or marked/);
    assert.equal(db.prepare("SELECT name FROM client_data").get().name, "untouched");
    assert.equal(db.prepare("PRAGMA application_id").get().application_id, 0);
  } finally { db.close(); }
});
test("demo keeps owner and tenant checks and blocks integration setup", async t => {
  const { post, workspace } = await setup(t);
  await post("performance", { op: "state", workspace: workspace + 1 }, 403);
  for (const action of ["workspacewa", "social", "bridge", "comm", "signup", "crm"])
    await post(action, { op: "save", workspace }, 403);
  await post("logout");
  await post("performance", { op: "state", workspace }, 401);
});
test("synthetic seed rolls seven IST dates forward without new records or provider calls", async t => {
  const runtime = await setup(t);
  const { db } = runtime;
  let external = 0;
  globalThis.fetch = async () => { external++; throw Error("No external requests allowed"); };
  const now = Date.now() + 3 * 86400000;
  seedPerformanceDemo(db, now);
  const row = JSON.parse(db.prepare("SELECT body FROM op_records WHERE kind='socialInsights'").get().body);
  assert.equal(row.until, new Date(now + 19800000).toISOString().slice(0, 10));
  assert.equal(row.synced, now); assert.equal(row.daily.length, 7);
  await runtime.socialTick(); await runtime.performanceTick(); await runtime.bridgeTick(); await runtime.growthTick();
  assert.equal(external, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM firms").get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='campaign'").get().n, 1);
});
