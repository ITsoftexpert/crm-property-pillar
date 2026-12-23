import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "./server.js";
import { once } from "node:events";
test("local SaaS lifecycle", async (t) => {
  let now = Date.now();
  const { server, createAdmin } = app(":memory:", () => now);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (action, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const j = await r.json();
      assert.equal(r.status, status, action + " " + JSON.stringify(j));
      return j;
    };
  }
  const password = "local-test-only-456",
    user = (n) => ({ email: n + "@test.invalid", password, company: n });
  const a = client(),
    b = client(),
    m = client(),
    admin = client();
  await createAdmin(user("admin").email, password);
  await admin("login", user("admin"));
  await a("signup", {
    ...user("a"),
    trial: true,
    admin: true,
    source: "thepropertypillar",
    plan: "Pro",
  });
  await b("signup", user("b"));
  const f = (await a("state")).f;
  assert.equal(f.source, "direct");
  assert.equal(f.expires, now + 14 * 86400000);
  await a("trial", { workspace: f.id }, 409);
  await b("switch", { id: f.id }, 403);
  await b("assign", { id: f.id, plan: "Pro" }, 403);
  await a("add", { workspace: f.id, kind: "projects", name: "Private" });
  assert.equal((await b("state")).items.length, 0);
  const { invite } = await a("invite", { ...user("m"), workspace: f.id });
  await b("join", { invite }, 403);
  await m("signup", { ...user("m"), invite });
  await m("join", { invite }, 403);
  await m("free", { workspace: f.id }, 403);
  assert.equal((await m("state")).items[0].name, "Private");
  await admin("pause", { id: f.id, paused: true });
  await m("add", { workspace: f.id, name: "x", kind: "projects" }, 403);
  await admin("pause", { id: f.id, paused: false });
  const scope = { workspace: (await b("state")).f.id };
  await b("trial", scope);
  await b("free", scope);
  await b("trial", scope, 409);
  now = f.expires;
  await a("state", {}, 401);
  for (const [c, n] of [
    [a, "a"],
    [m, "m"],
    [admin, "admin"],
  ])
    await c("login", user(n));
  assert.equal((await a("state")).f.plan, "Free");
  assert.equal((await m("state")).locked, true);
  await a("trial", { workspace: f.id }, 409);
  await a("add", { workspace: f.id, kind: "projects", name: "Second" });
  await a("add", { workspace: f.id, kind: "projects", name: "Third" }, 409);
  await a("request", { workspace: f.id, plan: "Pro" });
  assert.equal(
    (await admin("state")).firms.find((x) => x.id === f.id).requested,
    "Pro",
  );
  await admin("assign", { id: f.id, plan: "Pro" });
  await admin("edit", { ...(await admin("state")).plans[3], projects: 3 });
  await m("add", { workspace: f.id, kind: "projects", name: "Third" });
  await a("add", { workspace: f.id, kind: "projects", name: "Fourth" }, 409);
  await a("remove", { workspace: f.id, user: (await m("state")).u.id });
  await m("add", { workspace: f.id, kind: "leads", name: "Denied" }, 403);
  now += 30 * 86400000;
  await a("login", user("a"));
  const after = await a("state");
  assert.equal(after.f.plan, "Free");
  assert.equal(after.items.length, 3);
  await a("logout");
  await a("state", {}, 401);
});

test("CRM and ERP lifecycle", async (t) => {
  let now = Date.now();
  const { server, createAdmin } = app(":memory:", () => now);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (action, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const j = await r.json();
      assert.equal(r.status, status, action + " " + JSON.stringify(j));
      return j;
    };
  }
  const password = "local-test-only-456",
    user = (n) => ({ email: n + "@test.invalid", password, company: n });
  const a = client(),
    b = client(),
    m = client(),
    admin = client();
  await createAdmin(user("admin").email, password);
  await admin("login", user("admin"));
  await a("signup", {
    ...user("a"),
    trial: true,
    admin: true,
    source: "thepropertypillar",
    plan: "Pro",
  });
  await b("signup", user("b"));
  const f = (await a("state")).f;
  assert.equal(f.source, "direct");
  assert.equal(f.expires, now + 14 * 86400000);
  const { invite } = await a("invite", { ...user("m"), workspace: f.id });
  await m("signup", { ...user("m"), invite });
  const cmd = (op, data = {}, status = 200, who = a) =>
    who("crm", { op, workspace: f.id, ...data }, status);
  const view = async () => (await a("state")).crm;
  const project = (await cmd("project", { name: "Sunset" })).id;
  await cmd("unit", {
    project,
    label: "A12",
    layout: "3BHK",
    price: "1000.50",
  });
  const unit = (await view()).units[0].id;
  await cmd("broker", { name: "Broker", phone: "9876543210", rate: 2 });
  const broker = (await view()).brokers[0].id;
  const lead = (
    await cmd("lead", { name: "Buyer", phone: "9000000000", broker })
  ).id;
  const other = (await cmd("lead", { name: "Buyer B", phone: "9000000001" }))
    .id;
  await cmd("lead", { name: "Repeat", phone: "+91 9000000000" }, 409);
  const [y, x] = (await view()).leads;
  assert.notEqual(x.agent, y.agent);
  await cmd("stage", { lead, rev: x.rev, stage: "Contacted" });
  await cmd("stage", { lead, rev: x.rev, stage: "Lost" }, 409);
  await cmd("stage", { lead, rev: x.rev + 1, stage: "Booked" }, 400);
  const host = x.agent,
    at = now + 600000;
  await cmd("visit", { project, lead, host, at });
  await cmd("visit", { project, lead: other, host, at: at + 59999 }, 409);
  const tour = (await view()).tours[0].id;
  await cmd("visit", { project, lead, host, at: at + 5000, tour });
  await cmd("visitstatus", { tour, status: "Completed" }, 400);
  now += 700000;
  await cmd("visitstatus", {
    tour,
    status: "Completed",
    feedback: "Interested",
  });
  assert.equal((await view()).leads[1].stage, "Negotiation");
  await cmd("hold", { unit, lead });
  const booking = { unit, lead: other, price: "1000.50", due: now + 90000000 };
  await cmd("book", booking, 409);
  await cmd("book", { ...booking, lead }, 403, m);
  const bf = (await b("state")).f.id;
  await cmd("stock", {}, 409, b);
  await cmd("hold", { unit, lead, workspace: bf }, 404, b);
  assert.equal((await b("state")).crm.units.length, 0);
  now += 900001;
  assert.equal((await cmd("stock")).units[0].held, null);
  assert.equal((await view()).leads.find((z) => z.id === other).agent, x.agent);
  assert.equal(
    (await view()).history.filter((z) => z.detail.includes("untouched")).length,
    1,
  );
  await cmd("note", { lead, note: "tenant-only-note" });
  assert.ok(
    !(await admin("state")).events.some((e) =>
      e.msg.includes("tenant-only-note"),
    ),
  );
  const races = await Promise.allSettled([
    cmd("book", { ...booking, lead }),
    cmd("book", booking),
  ]);
  assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    races.find((r) => r.status === "rejected").reason.message,
    /Unit already booked/,
  );
  const first = (await view()).deals[0];
  assert.equal((await view()).deals.length, 1);
  await cmd("cancel", { deal: first.id });
  const deal = (await cmd("book", { ...booking, lead })).id;
  assert.equal((await view()).deals[0].commission, 2001);
  const entry = { deal, reference: "Test", method: "Bank", amount: "10.50" };
  await cmd("payment", entry, 403, m);
  await cmd("payment", entry);
  const limited = (await m("state")).crm;
  assert.deepEqual(limited.receipts, []);
  assert.deepEqual(limited.deals, []);
  assert.equal(limited.brokers[0].phone, undefined);
  await cmd("payment", entry, 409);
  await cmd("payment", { ...entry, reference: "over", amount: 1000 }, 409);
  await cmd("cancel", { deal }, 409);
  await cmd("refund", { ...entry, reference: "back" });
  await cmd("payment", { ...entry, reference: "full", amount: "1000.50" });
  await cmd("payout", { deal, reference: "fee" });
  await cmd("payout", { deal, reference: "fee2" }, 409);
  assert.equal((await view()).deals[0].collected, 100050);
  await a("remove", { workspace: f.id, user: (await m("state")).u.id });
  assert.ok((await view()).leads.every((l) => l.agent === host));
});

import { createHmac } from "node:crypto";
test("AI sales, isolation, WhatsApp and follow-up", async (t) => {
  let now = Date.now();
  let sent = [];
  const { server, createAdmin } = app(":memory:", () => now, {
    classify: async () => ({}),
    wa: {
      firm: 1,
      number: "54321",
      secret: "test-app",
      verify: "token",
      version: "v99.0",
      token: "demo",
      send: true,
    },
    transport: async (url, opt) => {
      sent.push(JSON.parse(opt.body));
      return Response.json({ messages: [{ id: "msg1" }] });
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (action, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const j = await r.json();
      assert.equal(r.status, status, action + " " + JSON.stringify(j));
      return j;
    };
  }
  const password = "local-test-only-456",
    user = (n) => ({ email: n + "@test.invalid", password, company: n });
  const a = client(),
    b = client(),
    m = client(),
    admin = client();
  await createAdmin(user("admin").email, password);
  await admin("login", user("admin"));
  await a("signup", {
    ...user("a"),
    trial: true,
    admin: true,
    source: "thepropertypillar",
    plan: "Pro",
  });
  await b("signup", user("b"));
  const f = (await a("state")).f;
  assert.equal(f.source, "direct");
  assert.equal(f.expires, now + 14 * 86400000);
  const ai = (op, d = {}, status = 200) =>
    a("ai", { workspace: f.id, op, ...d }, status);
  const crm = (op, d) => a("crm", { workspace: f.id, op, ...d });
  const { id: project } = await crm("project", { name: "SkyPark" });
  await crm("unit", { project, label: "A12", layout: "2 BHK", price: 6600000 });
  await crm("unit", { project, label: "A13", layout: "2 BHK", price: 9000000 });
  const body = "[Page 1]\nRooftop pool and private gym.\nPrice ₹10";
  const { id: doc } = await ai("document", {
    project,
    body,
    name: "Facts.pdf",
  });
  const { id: thread } = await ai("new", { name: "Mira", phone: "9876543210" });
  const say = (text, x = {}) => ai("message", { thread, text, ...x });
  const state = async () => (await a("state")).sales;
  assert.doesNotMatch((await say("pool?")).answer, /Rooftop/);
  await ai("publish", { doc, body, approved: true });
  assert.match((await say("pool?")).answer, /Rooftop/);
  const bf = (await b("state")).f.id;
  await b("ai", { workspace: bf, op: "read", doc }, 403);
  await b("ai", { workspace: bf, op: "message", thread, text: "hello" }, 403);
  const result = await say("Mujhe 2 BHK 70 lakh mein chahiye");
  assert.match(result.answer, /A12/);
  assert.doesNotMatch(result.answer, /A13/);
  assert.ok(result.score >= 50);
  await say("START");
  assert.ok((await state()).threads[0].due);
  now += 6 * 3600000;
  assert.equal(
    (await state()).turns.filter((x) => x.role === "Follow-up").length,
    1,
  );
  await say("STOP");
  await say("tell me price");
  assert.equal((await state()).threads[0].mode, "Stopped");
  await say("START");
  await ai("mode", { thread, mode: "Human" });
  await say("visit");
  assert.equal((await state()).threads[0].due, null);
  await ai("staff", { thread, text: "Checking" });
  await ai("mode", { thread, mode: "Auto" });
  assert.match((await say("kal visit 2 pm")).answer, /CONFIRM/);
  await say("confirm", { voice: true });
  assert.equal((await a("state")).crm.tours.length, 0);
  assert.match((await say("confirm")).answer, /confirm ho gayi/);
  await say("confirm");
  assert.equal((await a("state")).crm.tours.length, 1);
  await say("reschedule tomorrow 3 pm");
  await say("confirm");
  assert.equal((await a("state")).crm.tours.length, 1);
  await say("cancel visit");
  assert.equal((await a("state")).crm.tours[0].status, "Cancelled");
  const stock = (await a("state")).crm;
  await crm("hold", {
    lead: stock.leads[0].id,
    unit: stock.units.find((x) => x.label === "A12").id,
  });
  assert.doesNotMatch((await say("price")).answer, /A12/);
  const payload = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "54321" },
              messages: [
                {
                  id: "evt123",
                  from: "919876541111",
                  timestamp: String(Math.floor(now / 1000)),
                  type: "text",
                  text: { body: "hello" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const hook = (signature) =>
    fetch(origin + "/whatsapp", {
      method: "POST",
      headers: { "x-hub-signature-256": signature },
      body: payload,
    });
  assert.equal((await hook("invalid")).status, 403);
  const sig =
    "sha256=" + createHmac("sha256", "test-app").update(payload).digest("hex");
  assert.equal((await hook(sig)).status, 200);
  assert.equal((await hook(sig)).status, 200);
  assert.equal(
    (await state()).turns.filter((x) => x.external === "evt123").length,
    1,
  );
  await new Promise((resolve) => setTimeout(resolve, 3200));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "919876541111");
});

test("marketing events, workflow execution and permission checks", async (t) => {
  let now = Date.now();
  const calls = [];
  const channels = {
    live: true,
    googleForm: "123",
    googleKey: "sample",
    page: "654",
    pageToken: "page",
    version: "v00.0",
    verify: "local",
    appSecret: "secret",
    waNumber: "123",
    waToken: "demo",
    templates: { welcome: { body: "Hi {{name}}", language: "en" } },
    smsFrom: "+919999999999",
    smsSid: "AC",
    smsToken: "demo",
    emailFrom: "test@example.test",
    emailKey: "test",
  };
  const { server, createAdmin } = app(":memory:", () => now, {
    marketing: { 1: channels },
    transport: async (url, opts) => {
      if (url.includes("field_data"))
        return Response.json({
          id: "111",
          form_id: "75",
          field_data: [{ name: "phone_number", values: ["+91 9900012345"] }],
        });
      calls.push({ url, body: String(opts.body) });
      return Response.json({
        id: "email",
        sid: "sms",
        messages: [{ id: "whatsapp" }],
      });
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (action, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const j = await r.json();
      assert.equal(r.status, status, action + " " + JSON.stringify(j));
      return j;
    };
  }
  const password = "local-test-only-456",
    user = (n) => ({ email: n + "@test.invalid", password, company: n });
  const a = client(),
    b = client(),
    m = client(),
    admin = client();
  await createAdmin(user("admin").email, password);
  await admin("login", user("admin"));
  await a("signup", {
    ...user("a"),
    trial: true,
    admin: true,
    source: "thepropertypillar",
    plan: "Pro",
  });
  await b("signup", user("b"));
  const f = (await a("state")).f;
  assert.equal(f.source, "direct");
  assert.equal(f.expires, now + 14 * 86400000);
  const flow = (op, d = {}, status = 200, who = a) =>
    who("flow", { workspace: f.id, op, ...d }, status);
  const state = async () => (await a("state")).automation;
  const { id: lead } = await a("crm", {
    workspace: f.id,
    op: "lead",
    name: "Asha",
    phone: "9900012345",
    budget: 6500000,
  });
  const graph = (event = "Manual") =>
    [
      { id: 1, type: "Trigger", event, next: 2 },
      { id: 2, type: "Branch", rule: "Budget", value: 5000000, next: 3, no: 6 },
      {
        id: 3,
        type: "WhatsApp",
        template: "welcome",
        text: "Hi {{name}}",
        next: 4,
      },
      { id: 4, type: "Delay", minutes: 10, next: 5 },
      { id: 5, type: "SMS", text: "Your budget is {{budget}}", next: 6 },
      { id: 6, type: "Email", subject: "Thanks", text: "Welcome {{name}}" },
    ].map((n) => ({ ...n, x: 20, y: 20 * n.id }));
  const nodes = graph(),
    invalid = graph();
  invalid[4].next = 2;
  await flow("save", { name: "cycle", nodes: invalid }, 400);
  const { id } = await flow("save", { name: "Sales", nodes });
  await flow("publish", { id, rev: 1 }, 403, b);
  const { invite } = await a("invite", { ...user("m"), workspace: f.id });
  await m("signup", { ...user("m"), invite });
  await flow("publish", { id, rev: 1 }, 403, m);
  await flow("publish", { id, rev: 1 });
  const preferences = {
    lead,
    email: "asha@example.test",
    WhatsApp: true,
    SMS: true,
    Email: true,
    evidence: "test-only",
  };
  await flow("consent", preferences);
  const preview = await flow("test", { lead, nodes });
  assert.equal(preview.log[1].detail, "Yes");
  assert.equal(preview.log[2].detail, "Hi Asha");
  const low = graph();
  low[1].value = 9900000;
  assert.equal((await flow("test", { lead, nodes: low })).log[1].detail, "No");
  assert.equal((await state()).runs.length, 0);
  const launch = {
    id,
    rev: 1,
    leads: [lead, lead],
    batch: "test1",
    live: false,
  };
  await flow("launch", launch);
  await flow("launch", launch, 409);
  assert.equal((await state()).runs.length, 1);
  assert.equal((await state()).runs[0].status, "Waiting");
  await flow("pause", { id, rev: 1 });
  now += 601000;
  assert.equal((await state()).deliveries.length, 1);
  await flow("consent", { lead });
  await flow("publish", { id, rev: 1 });
  assert.deepEqual(
    (await state()).deliveries.map((x) => x.status),
    ["Suppressed", "Suppressed", "Preview"],
  );
  assert.equal(calls.length, 0);
  const hook = async (k, body, sig = "") =>
    fetch(origin + "/ads/" + k, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-hub-signature-256": sig,
      },
      body: JSON.stringify(body),
    });
  for (const event of ["Google", "Meta", "Lead"]) {
    const { id } = await flow("save", { name: event, nodes: graph(event) });
    await flow("publish", { id, rev: 1 });
  }
  const google = {
    google_key: "sample",
    form_id: 123,
    lead_id: "g1",
    user_column_data: [
      { column_id: "PHONE_NUMBER", string_value: "9900012346" },
    ],
  };
  assert.equal(
    (await hook("google", { ...google, google_key: "wrong" })).status,
    403,
  );
  assert.equal((await hook("google", google)).status, 200);
  assert.equal((await hook("google", google)).status, 200);
  const meta = {
    object: "page",
    entry: [
      {
        id: "654",
        changes: [
          {
            field: "leadgen",
            value: { page_id: "654", leadgen_id: "111", form_id: "75" },
          },
        ],
      },
    ],
  };
  assert.equal((await hook("meta", meta)).status, 403);
  const sig =
    "sha256=" +
    createHmac("sha256", "secret").update(JSON.stringify(meta)).digest("hex");
  assert.equal((await hook("meta", meta, sig)).status, 200);
  assert.equal((await state()).ads.length, 2);
  assert.deepEqual((await state()).runs.map((x) => x.event).sort(), [
    "Google",
    "Lead",
    "Manual",
    "Meta",
  ]);
  assert.equal((await b("state")).automation.runs.length, 0);
  await flow("launch", { ...launch, batch: "later", at: now + 600000 });
  const later = (await state()).runs[0];
  assert.equal(later.due, now + 600000);
  assert.equal(later.status, "Waiting");
  await flow("cancel", { id, rev: 1, run: later.id });
  assert.equal((await state()).runs[0].status, "Cancelled");
  await flow("consent", preferences);
  await flow("pause", { id, rev: 1 });
  await flow("publish", { id, rev: 1, live: true });
  await flow("launch", { ...launch, batch: "test2", live: true });
  await state();
  now += 601000;
  await state();
  for (let i = 0; i < 19 && calls.length < 3; i++)
    await new Promise((r) => setTimeout(r, 500));
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /facebook/);
  assert.match(calls[1].url, /twilio/);
  assert.match(calls[2].url, /resend/);
  assert.equal(
    (await state()).deliveries.filter((x) => x.status === "Accepted").length,
    3,
  );
  await a("free", { workspace: f.id });
  assert.equal(
    (await state()).flows.filter((x) => x.status === "Published").length,
    1,
  );
});

test("Owner reports, attribution, cash, cancellations and daily rollover", async (t) => {
  let now = Date.parse("2026-12-21T23:45:00+05:30");
  const { server, createAdmin } = app(":memory:", () => now, {
    routeQuestion: async () => ({ topic: "daily" }),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (action, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const j = await r.json();
      assert.equal(r.status, status, action + " " + JSON.stringify(j));
      return j;
    };
  }
  const password = "local-test-only-456",
    user = (n) => ({ email: n + "@test.invalid", password, company: n });
  const a = client(),
    b = client(),
    m = client(),
    admin = client();
  await createAdmin(user("admin").email, password);
  await admin("login", user("admin"));
  await a("signup", {
    ...user("a"),
    trial: true,
    admin: true,
    source: "thepropertypillar",
    plan: "Pro",
  });
  await b("signup", user("b"));
  const f = (await a("state")).f;
  assert.equal(f.source, "direct");
  assert.equal(f.expires, now + 14 * 86400000);
  const { invite } = await a("invite", { ...user("m"), workspace: f.id });
  await m("signup", { ...user("m"), invite });
  const bi = (op, data = {}, status = 200, who = a) =>
    who("bi", { op, workspace: f.id, ...data }, status);
  const crm = (op, data = {}) => a("crm", { op, workspace: f.id, ...data });
  const state = async () => (await a("state")).crm;
  await bi("report", {}, 403, m);
  await bi("ask", { text: "profit?" }, 403, b);
  await bi("report", {}, 403, admin);
  const report = () => bi("report");
  assert.equal((await report()).totals.balance, 0);
  const project = (await crm("project", { name: "Orchid" })).id;
  await crm("unit", { project, label: "101", layout: "2BHK", price: 10000000 });
  const unit = (await state()).units[0].id;
  await crm("unit", { project, label: "102", layout: "2BHK", price: 8000000 });
  await crm("broker", { name: "Branch", phone: "9800007777", rate: 2 });
  const broker = (await state()).brokers[0].id;
  const lead = (
    await crm("lead", {
      name: "Reena",
      phone: "9800009999",
      source: "Meta Ads",
      broker,
    })
  ).id;
  const other = (
    await crm("lead", {
      name: "Punit",
      phone: "9800008888",
      source: "Google",
      budget: 5000000,
    })
  ).id;
  const [buyer, sale] = (await state()).leads;
  await crm("stage", { lead: other, rev: buyer.rev, stage: "Negotiation" });
  const deal = (
    await crm("book", { unit, lead, price: 10000000, due: now + 20 * 60000 })
  ).id;
  const payment = {
    deal,
    method: "Bank",
    reference: "A1",
    amount: "1000000.75",
  };
  await crm("payment", payment);
  let r = await report();
  assert.equal(r.days.at(-1).date, "2026-12-21");
  assert.equal(r.totals.cash, 100000075);
  assert.equal(r.forecast.due, 899999925);
  assert.equal(r.forecast.base, 300000000);
  assert.equal(r.projects[0].profit, null);
  assert.equal(r.marketing[0].roi, null);
  await bi("cost", {
    project,
    kind: "Marketing",
    channel: "Meta",
    amount: "200000",
    reference: "AD1",
  });
  assert.equal((await report()).marketing[0].roi, null);
  await bi("cost", {
    project,
    kind: "Overhead",
    reference: "Office",
    amount: 100000,
  });
  const basis = {
    project,
    kind: "Unit",
    unit,
    amount: 7000000,
    reference: "Purchase",
  };
  await bi("cost", basis);
  await bi("cost", basis, 409);
  await bi("cost", { ...basis, reference: "DUP" }, 409);
  await bi("cost", { ...basis, workspace: (await b("state")).f.id }, 403, b);
  await bi("weights", { weights: { ...r.weights, New: -5 } }, 400);
  await bi("weights", { weights: { ...r.weights, Negotiation: 50 } });
  r = await report();
  assert.equal(r.forecast.base, 250000000);
  assert.equal(r.projects[0].profit, 250000000);
  assert.equal(r.projects[0].margin, 25);
  assert.equal(r.marketing[0].roi, 1300);
  assert.equal(r.marketing[0].roas, 50);
  assert.match(
    (await bi("ask", { text: "Orchid profit?" })).result,
    /25,00,000/,
  );
  assert.match((await bi("ask", { text: "Meta ROI?" })).result, /1300%/);
  const current = (await state()).leads.find((x) => x.id === lead);
  await crm("update", {
    lead,
    name: current.name,
    phone: current.phone,
    broker,
    source: "Referral",
    agent: buyer.agent,
    rev: current.rev,
  });
  r = await report();
  assert.equal(r.team[0].user, sale.agent);
  assert.equal(r.marketing[0].sales, 1);
  now += 25 * 60000;
  await crm("refund", { ...payment, reference: "refund" });
  r = await report();
  assert.equal(r.briefs[0].date, "2026-12-21");
  assert.equal(r.briefs[0].cash, 100000075);
  assert.equal(r.totals.overdue, 1000000000);
  assert.equal(r.totals.cash, 0);
  assert.equal(r.days.at(-1).cash, -100000075);
  assert.equal(r.forecast.due, 0);
  await crm("cancel", { deal });
  r = await report();
  assert.equal(r.days.at(-1).net, -1000000000);
  assert.equal(r.totals.booked, 0);
  assert.equal(r.projects[0].profit, -30000000);
  assert.equal(r.marketing[0].roi, -100);
  await bi("void", { id: r.costs.find((x) => x.kind === "Marketing").id });
  assert.equal((await report()).projects[0].profit, -10000000);
  assert.equal(
    (await b("bi", { workspace: (await b("state")).f.id, op: "report" }))
      .projects.length,
    0,
  );
});
