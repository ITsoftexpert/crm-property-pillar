import { proof40 } from "./proof40.js";
import { TOTP, Secret } from "otpauth";
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHmac } from "node:crypto";
import { app } from "./server.js";
const secret = "sample-test-key-for-local-bridge-32";
const creds = (name) => ({
  company: name,
  email: name + "@example.test",
  password: "local-bridge-test-32",
  trial: true,
});
const sign = (s, v) => createHmac("sha256", s).update(v).digest("hex");
async function setup(t, trial = true, trialDays) {
  let now = Date.now(),
    calls = [];
  let fail = false;
  let remote;
  const inbox = (id) => ({
    live: true,
    waNumber: "500" + id,
    waToken: "private-" + id,
    version: "v27.0",
    inbox: { secret: "key" + id, verify: "test" + id, send: true },
  });
  const { server, bridgeTick, waTick } = app(":memory:", () => now, {
    mfaKey: Buffer.alloc(32, 7),
    manualBridge: true,
    trialDays,
    classify: async () => ({}),
    marketing: { 1: inbox(1), 2: inbox(2) },
    integrations: {
      1: {
        housing: { secret },
        ...Object.fromEntries(
          ["propertyfinder", "99acres", "bayut", "magicbricks", "website"].map(
            (k) => [
              k,
              {
                secret,
                fields: { name: "enquiry.name", phone: "enquiry.mobile" },
              },
            ],
          ),
        ),
        books: { secret, url: "https://ledger.example.test/records" },
        custom: { secret, url: "https://custom.example.test/events" },
        pillar: { secret, sso: true },
        searchconsole: { secret },
        exotel: { secret },
        erasure: { secret, url: "https://erase.example.test/remove" },
        conversions: { secret, url: "https://measurement.example.test/record" },
        zoho: { secret, url: "https://crm.example.test/sync" },
        calendar: { calendarId: "primary", token: "fixture", pull: true },
      },
    },
    transport: async (url, o) => {
      const body = JSON.parse(o.body || "{}");
      calls.push({ url, o, body });
      if (url.includes("erase.example"))
        return Response.json({
          event: body.event,
          status: body.data.caseId && !fail ? "purged" : "erased",
          proof: body.data.caseId
            ? proof40(
                secret,
                body.workspace,
                body.event,
                body.data,
                "delete-ack",
              )
            : undefined,
          receipt: "delete-ack",
        });
      if (url.includes("measurement.example"))
        return Response.json({
          event: body.event,
          status: "accepted",
          receipt: "book-ack",
        });
      if (fail) throw Error("Offline");
      if (o.method === "GET") return Response.json(remote);
      return Response.json({
        messages: [{ id: "sent" }],
        id: body.id,
        etag: "one",
      });
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  async function client(name, invite) {
    let cookie = "";
    const api = async (action, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: 1, ...b }),
      });
      if (r.headers.get("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const v = await r.json();
      assert.equal(
        r.status,
        status,
        action + " " + JSON.stringify(b.op) + " " + v.error,
      );
      return v;
    };
    await api("signup", { ...creds(name), trial, invite });
    return api;
  }
  const a = await client("First"),
    second = await client("Second");
  const member = !trial
    ? null
    : await client(
        "Sales",
        (await a("invite", { email: creds("Sales").email })).invite,
      );
  const action = (op, b = {}, status) => a("bridge", { op, ...b }, status);
  async function enable(key) {
    const { connectors } = await action("state");
    await action("toggle", {
      key,
      binding: connectors.find((x) => x.key === key).binding,
      confirm: "ENABLE",
    });
  }
  async function hook(key, b, status = 200, id = 1) {
    const path = "/bridge/" + id + "/" + key,
      body = JSON.stringify(b);
    const r = await fetch(origin + path, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-pillar-time": String(now),
        "x-pillar-signature": sign(secret, now + "\n" + path + "\n" + body),
      },
    });
    const v = await r.json();
    assert.equal(r.status, status, JSON.stringify(v));
    return v;
  }
  return {
    a,
    second,
    member,
    client,
    advance: (n) => (now += n),
    action,
    enable,
    hook,
    origin,
    now,
    bridgeTick,
    updateCalendar: (event) => {
      now += 301000;
      remote = event;
    },
    waTick,
    calls,
    offline: (x) => (fail = x),
  };
}
test("Phase 32 labelled leads, two-way revision sync, duplicate control, review and retry", async (t) => {
  const { action, a, member, enable, hook, calls, bridgeTick, offline } =
    await setup(t);
  const b = {
    event: "source-100",
    text: "Name: Maya\nMobile: 9876543210\nBudget: 500000",
  };
  await member("bridge", { op: "state" }, 403);
  await hook("housing", b, 403);
  await enable("housing");
  await hook("housing", b, 403, 2);
  const { lead } = await hook("housing", b);
  assert.equal((await hook("housing", b)).duplicate, true);
  await hook("housing", { ...b, text: "changed" }, 409);
  await hook("housing", { ...b, event: "second" });
  const state = await a("state");
  assert.equal(state.crm.leads.length, 1);
  assert.equal(state.crm.leads[0].budget, 50000000);
  assert(!JSON.stringify(await action("state")).includes(secret));
  await enable("zoho");
  offline(true);
  await bridgeTick();
  await bridgeTick();
  assert.equal(calls.length, 1);
  const job = (await action("state")).jobs[0];
  assert.equal(job.status, "Review");
  offline(false);
  await action("retry", { ref: job.ref, confirm: "RETRY" });
  await bridgeTick();
  assert.equal(calls[0].body.event, calls[1].body.event);
  const event = {
    id: lead,
    rev: calls[1].body.data.rev,
    op: "stage",
    stage: "Qualified",
    event: "q1",
  };
  await hook("zoho", event);
  await hook("zoho", { ...event, event: "q2" }, 409);
  await bridgeTick();
  assert.equal(calls[2].body.data.stage, "Qualified");
  await action("toggle", { key: "zoho", confirm: "STOP" });
  await hook("zoho", event, 403);
});
test("Phase 32 permissions and privacy review", async (t) => {
  const { a, action, member } = await setup(t);
  const user = (await member("state")).u.id;
  const set = (role) => action("access", { user, role });
  await set("Read only");
  await member("crm", { op: "project", name: "Example" }, 403);
  const { id } = await a("crm", {
    op: "lead",
    phone: "9876543210",
    name: "Maya",
  });
  await set("Sales manager");
  const p = (await member("state")).crm.leads[0];
  assert.equal(p.id, id);
  await member("crm", { op: "stage", stage: "Lost", lead: id, rev: p.rev });
  await set("Finance");
  assert.deepEqual((await member("state")).crm.leads, []);
  await member(
    "crm",
    { op: "stage", stage: "New", lead: id, rev: p.rev + 1 },
    403,
  );
  const out = await action("export", { lead: id });
  assert.equal(
    JSON.parse(Buffer.from(out.download, "base64")).profile.name,
    "Maya",
  );
  await action("erase", { lead: id, confirm: "ERASE " + id, rev: p.rev }, 409);
  await action("erase", { lead: id, confirm: "ERASE " + id, rev: p.rev + 1 });
  assert.equal((await a("state")).crm.leads[0].phone, null);
  await a("crm", { op: "lead", phone: "9876543210", name: "Restricted" }, 409);
});
test("Phase 32 partner approval, account unlink and scoped visit calendar", async (t) => {
  const { a, action, enable, hook, calls, bridgeTick, now, updateCalendar } =
    await setup(t);
  await enable("pillar");
  const { linkCode } = await action("partner", { confirm: "LINK" });
  const data = {
    event: "link",
    subject: "user101",
    code: linkCode,
    verified: true,
  };
  await hook("pillar", data);
  assert((await action("state")).linked);
  await hook("pillar", { ...data, event: "again" }, 403);
  await action("unlink", { confirm: "UNLINK" });
  assert(!(await action("state")).linked);
  const project = (await a("crm", { op: "project", name: "Lake" })).id;
  const lead = (
    await a("crm", { op: "lead", phone: "9876543210", name: "Maya" })
  ).id;
  const visit = { op: "visit", project, lead, host: 1, at: now + 86400000 };
  await a("crm", visit);
  await enable("calendar");
  await bridgeTick();
  await bridgeTick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].o.method, "POST");
  assert(!calls[0].o.body.includes("Maya"));
  await a("crm", {
    ...visit,
    tour: (await a("state")).crm.tours[0].id,
    at: visit.at + 3600000,
  });
  await bridgeTick();
  assert.equal(calls[1].o.method, "PUT");
  assert.equal(calls[1].o.headers["If-Match"], "one");
  const at = visit.at + 7200000;
  updateCalendar({
    ...calls[1].body,
    etag: "two",
    status: "confirmed",
    start: { dateTime: new Date(at).toISOString() },
    end: { dateTime: new Date(at + 3600000).toISOString() },
  });
  await bridgeTick();
  assert.equal((await a("state")).crm.tours[0].at, at);
  await bridgeTick();
  assert.equal(calls.length, 3);
});
test("Phase 32 isolated WhatsApp numbers, verification and outbound sender selection", async (t) => {
  const { a, second, origin, now, waTick, calls } = await setup(t);
  for (const n of [1, 2]) {
    const path = origin + "/whatsapp/" + n;
    assert.equal(
      await (
        await fetch(
          path +
            "?hub.mode=subscribe&hub.verify_token=test" +
            n +
            "&hub.challenge=ready",
        )
      ).text(),
      "ready",
    );
    const body = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "500" + n },
                messages: [
                  {
                    id: "example",
                    from: "919111111111",
                    timestamp: Math.floor(now / 1000),
                    text: { body: "2 BHK" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const r = await fetch(path, {
      method: "POST",
      body,
      headers: { "x-hub-signature-256": "sha256=" + sign("key" + n, body) },
    });
    assert.equal(r.status, 200);
  }
  await waTick();
  for (const status of ["delivered", "read", "sent"]) {
    const body = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "5001" },
                statuses: [
                  { id: "sent", recipient_id: "919111111111", status },
                ],
              },
            },
          ],
        },
      ],
    });
    assert.equal(
      (
        await fetch(origin + "/whatsapp/1", {
          method: "POST",
          body,
          headers: { "x-hub-signature-256": "sha256=" + sign("key1", body) },
        })
      ).status,
      200,
    );
  }
  assert((await a("state")).sales.turns.some((x) => x.delivery === "Read"));
  assert(
    (await second("state")).sales.turns.some((x) => x.delivery === "Accepted"),
  );
  for (const client of [a, second])
    assert.equal((await client("state")).crm.leads.length, 1);
  assert.equal(calls.length, 2);
  for (const n of [1, 2])
    assert.equal(
      calls.find((c) => c.url.includes("/500" + n + "/")).o.headers
        .Authorization,
      "Bearer private-" + n,
    );
});
test("Phase 32 partner trial is optional and cannot be redeemed twice", async (t) => {
  const { a, hook, enable, action } = await setup(t, false, 9);
  await enable("pillar");
  for (const event of ["first", "second"]) {
    const { linkCode } = await action("partner", {
      confirm: "LINK",
      trial: "yes",
    });
    await hook("pillar", {
      event,
      code: linkCode,
      verified: true,
      subject: "unique-partner",
    });
    const { f, trial } = await a("state");
    if (event === "first")
      assert.equal(trial.ends - trial.activated, 9 * 86400000);
    assert.equal(f.plan, event === "first" ? "Growth" : "Free");
    await action("unlink", { confirm: "UNLINK" });
    if (event === "first") await a("free");
  }
});
test("Phase 32 portal field maps and minimized custom events", async (t) => {
  const { enable, hook, calls, bridgeTick, a } = await setup(t);
  for (const key of [
    "propertyfinder",
    "99acres",
    "bayut",
    "magicbricks",
    "website",
  ]) {
    await enable(key);
    await hook(key, {
      event: "one",
      enquiry: { name: "Private Buyer", mobile: 9876500000 },
    });
  }
  assert.equal((await a("state")).crm.leads.length, 1);
  await enable("custom");
  await bridgeTick();
  assert.equal(calls.length, 1);
  assert.deepEqual(Object.keys(calls[0].body.data).sort(), [
    "id",
    "rev",
    "stage",
  ]);
  assert(!calls[0].o.body.includes("Private Buyer"));
});
test("Phase 32 finance can post receipts, not refunds or cancellations, with accounting handoff", async (t) => {
  const { a, member, action, calls, bridgeTick, enable, now } = await setup(t);
  const user = (await member("state")).u.id;
  await action("access", { user, role: "Finance" });
  const crm = (op, data) => a("crm", { op, ...data });
  const project = (await crm("project", { name: "Park" })).id;
  await crm("unit", { project, label: "A", layout: "2 BHK", price: 100000 });
  const lead = (await crm("lead", { name: "Example", phone: "919111111112" }))
    .id;
  const unit = (await a("state")).crm.units[0].id;
  const deal = (
    await crm("book", { lead, unit, price: 100000, due: now + 86400000 })
  ).id;
  const payment = { deal, amount: 25000, method: "Bank", reference: "Test" };
  await member("crm", { op: "payment", ...payment });
  await member("crm", { op: "refund", ...payment, reference: "Return" }, 403);
  await member("crm", { op: "cancel", deal }, 403);
  await enable("books");
  await bridgeTick();
  await bridgeTick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.data.amount, 2500000);
  assert.equal(calls[0].body.data.deal, deal);
});
import { preflight } from "./preflight32.js";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("Phase 32 hosted preflight checks key separation, messaging assignments and route isolation", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "config32-")) + "/";
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name, v) => {
    writeFileSync(dir + name, Buffer.isBuffer(v) ? v : JSON.stringify(v));
    return dir + name;
  };
  const env = {
    CRM_ORIGIN: "https://crm.example.test",
    CRM_PG_FILE: put("db", {
      host: "/private/test",
      database: "sample",
      user: "app",
    }),
    CRM_EMAIL_FILE: put("email", {
      key: "example",
      from: "sender@example.test",
    }),
    CRM_MFA_FILE: put("mfa", Buffer.alloc(32, 1)),
    CRM_BACKUP_KEY_FILE: put("backup", Buffer.alloc(32, 2)),
    CRM_INTEGRATIONS_FILE: put("bridge", { 1: { housing: { secret } } }),
  };
  assert.equal(preflight(env, dir).workspaces, 1);
  assert.throws(
    () => preflight({ ...env, CRM_BACKUP_KEY_FILE: env.CRM_MFA_FILE }, dir),
    /separate/,
  );
  put("channels.json", { 1: { waNumber: "123" }, 2: { waNumber: "123" } });
  assert.throws(() => preflight(env, dir), /unique/);
  put("channels.json", {});
  put("bridge", { 1: { housing: { secret } }, 2: { website: { secret } } });
  assert.throws(() => preflight(env, dir), /distinct/);
  for (const key of ["financeops", "conversions", "erasure"]) {
    put("bridge", {
      1: { [key]: { secret, url: "http://example.test/path" } },
    });
    assert.throws(() => preflight(env, dir), /HTTPS/);
  }
});
test("Phase 37 scoped teams, access enforcement, analytics and snapshot", async (t) => {
  const { a, member, action, client } = await setup(t);
  const child = await client(
    "report",
    (await a("invite", { email: creds("report").email })).invite,
  );
  const uid = (await member("state")).u.id,
    rep = (await child("state")).u.id;
  for (const user of [uid, rep])
    await action("access", { user, role: "Sales manager" });
  const desk = (op, b, status) => a("opsdesk", { op, ...b }, status);
  await desk("report", { child: rep, parent: uid, confirm: "SCOPE" });
  await desk("report", { child: uid, parent: rep, confirm: "SCOPE" }, 409);
  await member("opsdesk", { op: "state" }, 403);
  const { id } = await a("crm", {
    op: "lead",
    name: "Private",
    phone: "9999999991",
    agent: 1,
    budget: 5000,
  });
  await a("crm", { op: "lead", name: "Team", phone: "9999999992", agent: rep });
  assert.deepEqual(
    (await member("state")).crm.leads.map((x) => x.name),
    ["Team"],
  );
  await member("crm", { op: "note", lead: id, text: "no" }, 403);
  assert.match(
    (await a("bi", { op: "ask", text: "show leads by stage" })).result,
    /New · 2 · budget ₹5,000/,
  );
  await desk("snapshot");
  await desk("snapshot", {}, 409);
  await action("access", { user: uid, role: "Member" });
  assert.equal((await desk("state")).teams.length, 0);
});
test("Phase 38 erasure suppresses further CRM data sync", async (t) => {
  const { a, enable, bridgeTick, calls } = await setup(t);
  await enable("zoho");
  const { id } = await a("crm", {
    op: "lead",
    phone: "9876543210",
    name: "Test",
  });
  await bridgeTick();
  assert.equal(calls.length, 1);
  const recipients = (await a("bridge", { op: "state" })).recipients;
  assert.deepEqual(recipients, [{ lead: id, keys: ["zoho"] }]);
  await a("crm", {
    op: "stage",
    lead: id,
    stage: "Lost",
    rev: (await a("state")).crm.leads[0].rev,
  });
  await a("opsdesk", {
    op: "deletion",
    lead: id,
    provider: "zoho",
    confirm: "DELETE " + id,
  });
  await bridgeTick();
  assert.equal(calls.length, 1);
});
test("Phase 37 signed calls, daily metrics and erasure receipt", async (t) => {
  const { a, enable, hook, bridgeTick } = await setup(t);
  for (const k of ["exotel", "searchconsole", "erasure"]) await enable(k);
  const { lead } = await hook("exotel", {
    event: "c1",
    From: "9876543210",
    CallerName: "Caller",
  });
  const b = {
    event: "r",
    date: "2026-01-01",
    rows: [{ clicks: 3, impressions: 10 }],
  };
  await hook("searchconsole", b);
  assert((await hook("searchconsole", b)).duplicate);
  await hook(
    "searchconsole",
    { ...b, event: "bad", rows: [{ clicks: -1, impressions: 8 }] },
    400,
  );
  await a("crm", {
    op: "stage",
    stage: "Lost",
    lead,
    rev: (await a("state")).crm.leads[0].rev,
  });
  await a("opsdesk", {
    op: "deletion",
    lead,
    provider: "exotel",
    confirm: "DELETE " + lead,
  });
  await bridgeTick();
  const state = await a("opsdesk", { op: "state" });
  assert.equal(state.metrics[0].actions, 3);
  assert.equal(state.privacy[0].receipt, "delete-ack");
});
test("Phase 37 booking feedback requires distinct consent and stops on withdrawal", async (t) => {
  const { a, enable, bridgeTick, now, calls } = await setup(t);
  await enable("conversions");
  const crm = (op, b) => a("crm", { op, ...b });
  const project = (await crm("project", { name: "Example" })).id;
  for (let i = 0; i < 2; i++) {
    await crm("unit", {
      project,
      label: "A" + i,
      layout: "2 BHK",
      price: 100000,
    });
    const lead = (await crm("lead", { name: "Test", phone: "999999999" + i }))
      .id;
    const consent = (confirm) =>
      a("opsdesk", { op: "feedback", lead, evidence: "Fixture", confirm });
    await consent("ALLOW");
    await crm("book", {
      lead,
      unit: (await a("state")).crm.units[0].id,
      price: 100000,
      due: now + 86400000,
    });
    if (i === 0) await consent("STOP");
    await bridgeTick();
  }
  await bridgeTick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.data.event, "booked");
  assert(!calls[0].body.data.phone);
});
test("Phase 37 signed partner sign-in, MFA, replay, expiry and unlink", async (t) => {
  const { a, second, enable, hook, now, advance, action } = await setup(t);
  await enable("pillar");
  const { email, password } = creds("First");
  const { secret } = await a("security", { op: "begin", password });
  const factor = new TOTP({ secret: Secret.fromBase32(secret) });
  const { codes } = await a("security", {
    op: "confirm",
    code: factor.generate({ timestamp: now }),
  });
  const { linkCode } = await action("partner", { sso: "yes", confirm: "LINK" });
  const data = { subject: "test37", verified: true };
  await hook("pillar", { ...data, event: "l1", code: linkCode });
  const issue = async (event) =>
    (await hook("pillar", { ...data, event, op: "sso" })).grant;
  const invite = (await second("invite", { workspace: 2, email })).invite;
  await a("join", { invite });
  await a("switch", { id: 1 });
  const grant = await issue("a");
  await a("logout");
  await a("partnerlogin", { email, grant, otp: codes[0] });
  assert.deepEqual(
    (await a("state")).companies.map((c) => c.id),
    [1],
  );
  await a("switch", { id: 2 }, 403);
  await a("partnerlogin", { email, grant, otp: codes[1] }, 401);
  const old = await issue("b");
  advance(61000);
  await a("partnerlogin", { email, grant: old, otp: codes[1] }, 401);
  const revoked = await issue("c");
  await action("unlink", { confirm: "UNLINK" });
  await a("state", {}, 401);
  await a("partnerlogin", { email, grant: revoked, otp: codes[1] }, 401);
});
import { adapter, ingest37 } from "./desk37.js";
import { channels } from "./channels.js";
test("Phase 37 approved field maps and Business Profile daily replacement", () => {
  for (const [key, phone, name] of [
    ["myoperator", "caller_number", "caller_name"],
    ["knowlarity", "customer_number", "customer_name"],
    ["zoho", "Mobile", "Last_Name"],
    ["salesforce", "Phone", "Name"],
    ["leadsquared", "Phone", "FirstName"],
    ["sell-do", "mobile", "full_name"],
    ["99acres", "MOBILE", "NAME"],
    ["magicbricks", "sender_mobile", "sender_name"],
    ["housing", "phone_number", "full_name"],
    ["propertyfinder", "phone", "name"],
    ["bayut", "mobile", "name"],
    ["sheets", "Phone", "Name"],
  ]) {
    const data = adapter(key, {
      data: [{ [phone]: "9876543210", [name]: "Sky" }],
    });
    assert.equal(data.name, "Sky");
    assert.equal(data.phone, "9876543210");
  }
  const rows = new Map();
  for (const actions of [2, 3])
    ingest37(
      "businessprofile",
      { date: "2026-01-01", rows: [{ actions, views: 8 }] },
      { save: (k, r, l, p, b) => rows.set(r, b) },
      assert,
      (v) => v,
      Date.now,
    );
  assert.equal(rows.size, 1);
  assert.equal([...rows.values()][0].actions, 3);
});
test("Phase 37 withdrawal while uploading suppresses WhatsApp document send", async () => {
  let consent = true,
    calls = 0;
  const provider = channels({
    configs: {
      1: {
        live: true,
        waToken: "fixture",
        version: "v26.0",
        waNumber: "123",
        templates: { estimate: { document: true, body: "Quote" } },
      },
    },
    transport: async () => {
      calls++;
      consent = false;
      return Response.json({ id: "331" });
    },
  });
  const step = { type: "WhatsApp", template: "estimate", text: "Quote" };
  assert(!provider.allowed(1, step));
  assert.equal(
    await provider.deliver(
      1,
      { ...step, attachment: "quote" },
      {
        attachment: { name: "quote.pdf", download: "JVBERg==" },
        canSend: () => consent,
      },
    ),
    "Suppressed",
  );
  assert.equal(calls, 1);
});
test("Phase 39 reviewed case, cooling, holds, acknowledgement and re-import suppression", async (t) => {
  const { a, enable, action, advance, hook, bridgeTick, calls, member } =
    await setup(t);
  await enable("zoho");
  await enable("erasure");
  const data = { op: "lead", name: "Synthetic", phone: "9876543210" };
  const { id: lead } = await a("crm", data);
  await bridgeTick();
  await a("crm", {
    op: "stage",
    lead,
    stage: "Lost",
    rev: (await a("state")).crm.leads[0].rev,
  });
  await member("bridge", { op: "inspect39", lead }, 403);
  const view = await action("inspect39", { lead });
  assert.deepEqual(view.targets, ["zoho"]);
  const b = { lead, rev: view.rev, targets: "zoho", confirm: "PURGE " + lead };
  await action("case39", { ...b, targets: "" }, 409);
  await action("hold39", { lead, confirm: "HOLD " + lead });
  await action("case39", b, 409);
  await action("hold39", { lead, confirm: "RELEASE " + lead });
  await action("case39", b);
  await a(
    "crm",
    { op: "update", lead, rev: view.rev, phone: "9876543222", name: "Changed" },
    409,
  );
  await bridgeTick();
  assert.equal(calls.length, 1);
  advance(86400001);
  await a("login", creds("First"));
  await bridgeTick();
  assert.equal(calls[1].body.data.operation, "erase");
  await bridgeTick();
  assert.equal((await a("state")).crm.leads.length, 0);
  assert.equal((await action("state")).cases[0].status, "CRM purged");
  assert((await hook("zoho", { ...data, event: "reimport" })).suppressed);
  await a("crm", data, 409);
});
test("Phase 39 scoped aggregate, member denial and query validation", async (t) => {
  const { a, member, second } = await setup(t);
  await a("crm", {
    op: "lead",
    name: "User",
    phone: "9911111122",
    budget: 1234,
  });
  const b = {
    op: "aggregate",
    text: "custom",
    plan: {
      metric: "budget",
      group: "stage",
      period: "today",
      split: "source",
    },
  };
  assert.match((await a("bi", b)).result, /1,234/);
  await member("bi", b, 403);
  await second("bi", b, 403);
  assert.match(
    (await a("bi", { ...b, plan: { ...b.plan, invalid: true } })).engine,
    /validation/,
  );
});
test("Phase 40 recoverable response cannot clear CRM, owner hold interrupts a pending case", async (t) => {
  const { a, enable, action, advance, bridgeTick, offline, origin } =
    await setup(t);
  const response = await fetch(origin + "/readyz");
  assert.equal(
    response.headers.get("x-permitted-cross-domain-policies"),
    "none",
  );
  assert.equal(
    response.headers.get("cross-origin-resource-policy"),
    "same-origin",
  );
  await enable("zoho");
  await enable("erasure");
  const { id: lead } = await a("crm", {
    op: "lead",
    name: "Fixture",
    phone: "9876543266",
  });
  await bridgeTick();
  await a("crm", {
    op: "stage",
    lead,
    stage: "Lost",
    rev: (await a("state")).crm.leads[0].rev,
  });
  const { rev } = await action("inspect39", { lead });
  await action("case39", {
    lead,
    rev,
    confirm: "PURGE " + lead,
    targets: "zoho",
  });
  advance(86400001);
  await a("login", creds("First"));
  offline(true);
  await bridgeTick();
  await bridgeTick();
  assert.equal((await action("state")).cases[0].status, "Remote");
  assert((await a("state")).crm.leads[0].phone);
  await action("hold39", { lead, confirm: "HOLD " + lead });
  await bridgeTick();
  assert.equal((await action("state")).cases[0].status, "Review");
});
