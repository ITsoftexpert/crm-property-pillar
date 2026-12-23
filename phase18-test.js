import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { app } from "./server.js";
import { archive, restore } from "./backup.js";
import { catalog, estimate } from "./public/estimate.js";

const user = (n) => ({
  email: n + "@example.test",
  password: "testing-phase-18",
  company: n,
  trial: true,
});
async function fixture(t, path = ":memory:", options = {}) {
  const { server } = app(path, Date.now, options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.listening && server.close());
  const port = server.address().port;
  const origin = options.origin || "http://127.0.0.1:" + port;
  return {
    server,
    client: () => {
      let cookie = "";
      const post = async (action, body = {}, status = 200) => {
        const response = await new Promise((resolve, reject) => {
          const req = request(
            {
              hostname: "127.0.0.1",
              port,
              path: "/api/" + action,
              method: "POST",
              headers: {
                host: new URL(origin).host,
                origin,
                cookie,
                "content-type": "application/json",
              },
            },
            resolve,
          );
          req.on("error", reject);
          req.end(JSON.stringify(body));
        });
        let raw = "";
        for await (const chunk of response) raw += chunk;
        const result = JSON.parse(raw);
        assert.equal(
          response.statusCode,
          status,
          action + " " + (result.error || ""),
        );
        post.headers = response.headers;
        if (response.headers["set-cookie"])
          cookie = response.headers["set-cookie"][0].split(";")[0];
        return result;
      };
      return post;
    },
  };
}
test("HTTPS proxy origin and account scoped limits", async (t) => {
  assert.throws(() =>
    app(":memory:", Date.now, { origin: "http://crm.example.test" }),
  );
  const { client } = await fixture(t, ":memory:", {
    origin: "https://crm.example.test",
  });
  const a = client();
  await a("signup", user("workspace"));
  assert.match(
    a.headers["set-cookie"][0],
    /HttpOnly; SameSite=Strict;.*Secure/,
  );
  assert.equal(a.headers["cache-control"], "no-store");
  assert.ok(a.headers["strict-transport-security"]);
  for (let i = 0; i < 8; i++)
    await a("login", { ...user("unused"), password: "short" }, 400);
  await a("login", user("unused"), 429);
  await client()("signup", user("unrelated"));
});
test("same phone in two workspaces, stale writes, estimates and revocation", async (t) => {
  const { client } = await fixture(t);
  const a = client(),
    b = client();
  for (const [c, name] of [
    [a, "North"],
    [b, "South"],
  ]) {
    await c("signup", user(name));
    const { f } = await c("state");
    await c("crm", { workspace: f.id, op: "lead", phone: "9811111111", name });
  }
  const north = (await a("state")).f.id,
    south = (await b("state")).f.id;
  const { invite } = await b("invite", {
    workspace: south,
    email: user("North").email,
  });
  await a("join", { invite });
  assert.deepEqual((await a("state")).crm.leads, []);
  assert.deepEqual(
    (await b("state")).crm.leads.map((l) => l.name),
    ["South"],
  );
  await a("switch", { id: north });
  for (const op of [
    "free",
    "trial",
    "request",
    "remove",
    "invite",
    "add",
    "quote",
  ])
    await a(op, { workspace: south }, 409);
  await a("free", {}, 409);
  const q = {
    workspace: north,
    keys: ["service_ads", "lead_aggregator"],
    cycle: "Annual",
    currency: "INR",
    mode: "External",
    total: 0,
  };
  const saved = await a("quote", q);
  assert.equal(
    saved.total,
    Math.round((4999 + 24999) * 1200 * 0.85 * 0.9 * 1.18),
  );
  assert.equal((await b("state")).quote, null);
  assert.equal((await a("state")).f.plan, "Growth");
  await a("switch", { id: south });
  await a("quote", { ...q, workspace: south }, 403);
  await b("remove", { workspace: south, user: (await a("state")).u.id });
  assert.deepEqual(
    (await a("state")).crm.leads.map((l) => l.name),
    ["North"],
  );
  await a("switch", { id: south }, 403);
});
test("roadmap catalog pricing, dependencies and invalid selections", () => {
  assert.equal(catalog.length, 17);
  const input = { cycle: "Monthly", currency: "AED", mode: "Native" };
  assert.equal(estimate({ ...input, keys: ["service_social"] }).total, 94395);
  for (const keys of [
    [],
    ["missing"],
    ["lead_aggregator", "cp_marketing_kit"],
    ["service_ads", "service_ads"],
    ["inventory_clp"],
  ])
    assert.throws(() => estimate({ ...input, keys }));
});
test("encrypted recovery into fresh DB clears access and quarantines delivery", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pillar18-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [src, key, snap, out, bad] = [
    "db.sqlite",
    "key",
    "snapshot.enc",
    "restore.sqlite",
    "bad.enc",
  ].map((n) => join(dir, n));
  writeFileSync(key, randomBytes(32));
  const { client, server } = await fixture(t, src);
  const a = client();
  await a("signup", user("SnapshotOnly"));
  const { f } = await a("state");
  await a("invite", { workspace: f.id, email: "staff@example.test" });
  const db = new DatabaseSync(src);
  db.exec(
    "INSERT INTO turns(firm,delivery) VALUES(1,'Sending'); INSERT INTO deliveries(firm,status) VALUES(1,'Pending');",
  );
  db.close();
  await archive(src, snap, key);
  await new Promise((r) => server.close(r));
  const sealed = readFileSync(snap);
  assert.equal(sealed.includes("SnapshotOnly"), false);
  sealed[sealed.length - 1] ^= 1;
  writeFileSync(bad, sealed);
  assert.throws(() => restore(bad, out, key));
  assert(!existsSync(out));
  restore(snap, out, key);
  assert.throws(() => restore(snap, out, key));
  const restored = new DatabaseSync(out, { readOnly: true });
  for (const table of ["sessions", "invites"])
    assert.equal(
      restored.prepare("SELECT count(*) n FROM " + table).get().n,
      0,
    );
  assert.equal(
    restored.prepare("SELECT delivery FROM turns").get().delivery,
    "Review",
  );
  assert.equal(
    restored.prepare("SELECT status FROM deliveries").get().status,
    "Review",
  );
  restored.close();
  const fresh = await fixture(t, out);
  const c = fresh.client();
  await c("login", user("SnapshotOnly"));
  assert.equal((await c("state")).locked, true);
  assert.equal((await c("state")).companies[0].name, "SnapshotOnly");
  await new Promise((r) => fresh.server.close(r));
});
test("local concurrent workspace read smoke", async (t) => {
  const { client } = await fixture(t);
  const a = client();
  await a("signup", user("Smoke"));
  const { f } = await a("state");
  for (let i = 0; i < 25; i++)
    await a("crm", {
      workspace: f.id,
      op: "lead",
      phone: String(9811122000 + i),
      name: "Smoke" + i,
    });
  const times = [];
  for (let i = 0; i < 10; i++)
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        const start = performance.now();
        const s = await a("state");
        times.push(performance.now() - start);
        assert.equal(s.crm.leads.length, 25);
      }),
    );
  times.sort((a, b) => a - b);
  t.diagnostic("100 reads, 10 concurrent, p95 " + Math.ceil(times[94]) + " ms");
});
test("email challenge before signup and login, expiry, replay and sender failure", async (t) => {
  let code;
  const { client } = await fixture(t, ":memory:", {
    sendCode: async (e, c) => {
      if (e.startsWith("fail")) throw Error();
      code = c;
    },
  });
  const a = client(),
    body = user("verified");
  const { challenge } = await a("signup", body);
  assert(!a.headers["set-cookie"]);
  await a("state", {}, 401);
  await a(
    "signup",
    { ...body, challenge, code: code === "00000000" ? "11111111" : "00000000" },
    400,
  );
  await a("signup", { ...body, challenge, code });
  await a("logout");
  const login = await a("login", body);
  await a("login", { ...body, challenge: login.challenge, code });
  await a("login", { ...body, challenge: login.challenge, code }, 400);
  await a("signup", user("fail"), 503);
  const { verification } = await import("./verification.js");
  let now = 0;
  const verify = verification(
    async (e, c) => {
      code = c;
    },
    () => now,
    (ok) => assert(ok),
  );
  const pending = await verify("login", body.email, {});
  now = 300000;
  await assert.rejects(verify("login", body.email, { ...pending, code }));
});
test("assigned-only sales records and conversation actions", async (t) => {
  const { client } = await fixture(t);
  const a = client(),
    m = client();
  await a("signup", user("Owner"));
  const workspace = (await a("state")).f.id;
  const { id: thread } = await a("ai", {
    workspace,
    op: "new",
    name: "Private buyer",
    phone: "9777788888",
  });
  const lead = (await a("state")).crm.leads[0].id;
  const { invite } = await a("invite", { workspace, email: user("rep").email });
  await m("signup", { ...user("rep"), invite });
  const state = await m("state");
  assert.equal(
    state.crm.leads.length +
      state.sales.threads.length +
      state.items.length +
      state.events.length,
    0,
  );
  await m("ai", { workspace, op: "mode", thread, mode: "Human" }, 403);
  await m("crm", { workspace, op: "note", lead, note: "Unassigned" }, 403);
  await m("crm", {
    workspace,
    op: "lead",
    name: "Assigned",
    phone: "9888899999",
  });
  assert.deepEqual(
    (await m("state")).crm.leads.map((x) => x.name),
    ["Assigned"],
  );
});
test("STOP cancels queued work and START does not restore marketing consent", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pillar-consent-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "db.sqlite");
  const { client, server } = await fixture(t, path, {
    classify: async () => ({}),
  });
  const c = client();
  await c("signup", user("Consent"));
  const workspace = (await c("state")).f.id;
  const { id: thread } = await c("ai", {
    workspace,
    op: "new",
    name: "Test",
    phone: "9988888888",
  });
  const lead = (await c("state")).crm.leads[0].id;
  await c("flow", {
    workspace,
    op: "consent",
    lead,
    WhatsApp: true,
    SMS: true,
    Email: true,
    email: "person@example.test",
    evidence: "Synthetic opt-in",
  });
  const db = new DatabaseSync(path);
  try {
    const journey = db
      .prepare(
        "INSERT INTO journeys(firm,lead,status,due,started) VALUES(?,?,'Waiting',?,?)",
      )
      .run(workspace, lead, Date.now() + 900000, Date.now()).lastInsertRowid;
    db.prepare(
      "INSERT INTO deliveries(firm,journey,status) VALUES(?,?,'Pending')",
    ).run(workspace, journey);
    for (const text of ["STOP", "START"])
      await c("ai", { workspace, op: "message", thread, text });
    assert.equal(
      db.prepare("SELECT WhatsApp+SMS+EmailOK n FROM audience").get().n,
      0,
    );
    assert.equal(
      db.prepare("SELECT status FROM journeys WHERE id=?").get(journey).status,
      "Cancelled",
    );
    assert.equal(
      db.prepare("SELECT status FROM deliveries WHERE journey=?").get(journey)
        .status,
      "Suppressed",
    );
  } finally {
    db.close();
    await new Promise((r) => server.close(r));
  }
});
