import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { app } from "./server.js";
import { allocate, scoreSales } from "./revenue.js";
const day = 86400000;
const user = (name) => ({
  email: name + "@example.test",
  password: "sample-test-30-pass",
  company: name,
  trial: true,
});
async function setup(t, opts = {}) {
  let at = Date.parse("2026-12-31T09:30:00+05:30");
  const { server, revenueTick } = app(":memory:", () => at, {
    manualRevenue: true,
    ...opts,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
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
      const data = await r.json();
      assert.equal(
        r.status,
        status,
        action + " " + b.op + " " + (data.error || ""),
      );
      return data;
    };
  }
  const a = client(),
    m = client(),
    other = client();
  await a("signup", user("alpha"));
  await other("signup", user("beta"));
  const workspace = (await a("state")).f.id;
  const { invite } = await a("invite", { workspace, ...user("sales") });
  await m("signup", { ...user("sales"), invite });
  const rep = (await m("state")).u.id;
  const crm = (op, b = {}, status) => a("crm", { workspace, op, ...b }, status);
  const desk = (op = "state", b = {}, status = 200, who = a) =>
    who("revenue", { workspace, op, ...b }, status);
  const project = (await crm("project", { name: "Lake Park" })).id;
  await crm("unit", { project, label: "A", layout: "2 BHK", price: 100000 });
  await crm("unit", { project, label: "B", layout: "3 BHK", price: 200000 });
  const unit = (await a("state")).crm.units.find((x) => x.label === "A").id;
  const lead = (
    await crm("lead", {
      name: "Buyer",
      agent: rep,
      phone: "9200011111",
      budget: 100000,
      follow: at - 1000,
    })
  ).id;
  return {
    desk,
    crm,
    a,
    m,
    other,
    workspace,
    rep,
    project,
    lead,
    unit,
    revenueTick,
    now: () => at,
    advance: async (n) => {
      at += n;
      await a("login", user("alpha"));
    },
  };
}
test("Phase 30 exact allocations and no score without evidence", () => {
  assert.deepEqual(allocate(100, [4, 5, 6]), { 4: 34, 5: 33, 6: 33 });
  assert.equal(scoreSales({}).score, null);
  assert.equal(
    scoreSales({ open: 2, risks: 1, completed: 2, missed: 0 }).score,
    67,
  );
});
test("Phase 30 leakage, internal reviews, scoped coaching, stable targets and tenant isolation", async (t) => {
  let sent;
  const { desk, crm, rep, m, other, lead, now } = await setup(t, {
    revenueCoach: async (facts) => {
      sent = facts;
      return {
        topic: "follow",
        exercise:
          "Practice agreeing on the next step before ending the conversation.",
      };
    },
  });
  await desk("state", {}, 403, other);
  const data = await desk();
  assert.equal(data.leaks.length, 1);
  assert.equal(data.riskBudget, 10000000);
  assert.equal(data.forecast.base, 500000);
  assert.equal(data.plan.total, data.suggested);
  const req = {
    period: data.period,
    version: data.plan.version,
    mode: "manual",
    amount: "70000",
  };
  await desk("target", req, 403, m);
  await desk("target", req);
  await desk("target", req, 409);
  const v = await desk();
  assert.equal(v.plan.targets[rep], 3500000);
  assert.equal(v.plan.total, 7000000);
  const coach = { period: data.period, user: rep };
  await desk("coach", coach, 403, m);
  await desk("coach", coach);
  assert(!JSON.stringify(sent).includes("Buyer"));
  const own = await desk("state", {}, 200, m);
  assert.equal(own.team.length, 1);
  assert.equal(own.team[0].engine, "Local AI");
  assert(!own.reports && !own.forecast && !own.plan);
  const otherLead = (
    await crm("lead", {
      name: "Other",
      agent: 1,
      phone: "9211111112",
      follow: now() - 3000,
    })
  ).id;
  assert.equal((await desk("state", {}, 200, m)).leaks.length, 1);
  await desk("review", { lead: otherLead, rev: 1 }, 403, m);
  const action = { lead, rev: v.leaks[0].rev };
  await desk("review", action, 200, m);
  await desk("review", action, 409, m);
  assert.equal((await desk()).leaks.length, 1);
});
test("Phase 30 confirmed bookings auto-lock prospective ERP incentives, net refunds and cancellation reversals", async (t) => {
  const { desk, crm, a, m, rep, workspace, lead, unit, now } = await setup(t);
  const policy = { confirm: "LOCK", rate: 2, share: 25 };
  await desk("bonus", policy, 403, m);
  await desk("bonus", { ...policy, rate: 40 }, 400);
  await desk("bonus", policy);
  const book = () =>
    crm("book", { lead, unit, price: 100000, due: now() + day });
  const deal = (await book()).id;
  const pay = { deal, amount: 50000, method: "Bank", reference: "Payment" };
  await crm("payment", pay);
  await crm("refund", { ...pay, amount: 10000, reference: "Partial" });
  let info = await desk();
  const r = info.team.find((x) => x.user === rep);
  assert.equal(r.locked, 50000);
  assert.equal(r.cash, 4000000);
  assert.equal(r.booked, 10000000);
  assert.equal(info.forecast.due, 6000000);
  assert.equal(info.leaks.length, 0);
  await crm("refund", { ...pay, amount: 40000, reference: "Rest" });
  await crm("cancel", { deal });
  info = await desk();
  assert.equal(info.booked, 0);
  assert.equal(info.cash, 0);
  assert.equal(info.team.find((x) => x.user === rep).locked, 0);
  const second = (await book()).id;
  await a("erp", { workspace, op: "release", deal: second, reference: "UTR" });
  assert.equal((await desk()).team.find((x) => x.user === rep).eligible, 50000);
  await a("erp", {
    workspace,
    op: "payroll",
    deal: second,
    reference: "Payout",
  });
  assert.equal((await desk()).team.find((x) => x.user === rep).paid, 50000);
  await desk("bonus", { confirm: "STOP" });
  assert.equal((await desk()).rate.enabled, false);
});
test("Phase 30 daily archive, opt-in template, no duplicate sends, failed receipt review and IST rollover", async (t) => {
  const sent = [];
  const { desk, revenueTick, advance, rep, m } = await setup(t, {
    marketing: {
      1: {
        live: true,
        waNumber: "123",
        waToken: "secret",
        version: "v27.0",
        revenueReport: {
          owner: 1,
          consent: true,
          phone: "919111111111",
          template: "revenue",
          language: "en_US",
        },
      },
    },
    transport: async (url, o) => {
      sent.push(JSON.parse(o.body));
      if (sent.length > 1) throw Error("Unknown");
      return Response.json({ messages: [{ id: "ok" }] });
    },
  });
  const start = await desk();
  await desk("report", { confirm: "REPORT", hour: 9 }, 403, m);
  await desk("report", { confirm: "REPORT", hour: 9 });
  await Promise.all([revenueTick(), revenueTick()]);
  await revenueTick();
  assert.equal(sent.length, 1);
  assert(!JSON.stringify(sent).includes("Buyer"));
  assert.equal((await desk()).reports[0].status, "Accepted");
  await advance(day);
  await revenueTick();
  await revenueTick();
  const v = await desk();
  assert.equal(sent.length, 2);
  assert.equal(v.period, "2027-01");
  assert.notEqual(start.period, v.period);
  assert.equal(v.reports[0].status, "Review");
  assert(v.plan.targets[rep] > 0);
  await desk("report", { confirm: "STOP" });
  await advance(day);
  await revenueTick();
  assert.equal(sent.length, 2);
  assert.equal((await desk()).reports[0].status, "Dashboard");
});
test("Phase 31 CSV is scoped, deduplicated, atomic and preserves consent boundaries", async (t) => {
  const { a, m, other, workspace, crm } = await setup(t);
  const csv =
    'name,phone,last_contact,budget\r\n"Test, Buyer",9876543201,2026-01-01,1500000\r\nCopy,+91 9876543201,,\r\nExisting,9200011111,,';
  const b = { workspace, csv, op: "preview" };
  await m("intake", b, 403);
  await other("intake", b, 403);
  assert.deepEqual(await a("intake", b), {
    ready: 1,
    duplicates: 2,
    historical: 1,
  });
  await a(
    "intake",
    { ...b, csv: csv + "\nBad,abcd,,", op: "import", expected: 1 },
    400,
  );
  assert.equal((await a("state")).crm.leads.length, 1);
  await a("intake", { ...b, op: "import", expected: 1 });
  await a("intake", { ...b, op: "import", expected: 1 }, 409);
  const conv = async () =>
    (await a("conversion", { workspace, op: "state" })).rows.find(
      (x) => x.name === "Test, Buyer",
    );
  const row = await conv();
  assert.equal(row.kind, "Cold");
  assert.match(row.block, /consent/);
  await a("flow", {
    workspace,
    lead: row.id,
    op: "consent",
    WhatsApp: true,
    evidence: "Synthetic",
  });
  assert.equal((await conv()).block, null);
  await crm("note", { lead: row.id, note: "Spoke to buyer" });
  assert.equal((await conv()).kind, null);
});
test("Phase 31 sign out other sessions keeps the current browser and separate accounts", async (t) => {
  const { a, m, other } = await setup(t);
  await other("login", user("alpha"));
  await a("security", { op: "revoke", password: "incorrect" }, 403);
  await other("state");
  await a("security", { op: "revoke", password: user("alpha").password });
  await other("state", {}, 401);
  await a("state");
  await m("state");
});
test("Phase 31 director digest is IST scoped, private and once daily", async (t) => {
  const {
    desk,
    crm,
    rep,
    m,
    advance,
    revenueTick,
    project,
    now,
    lead,
    a,
    workspace,
  } = await setup(t);
  await desk();
  await crm("visit", { lead, project, host: rep, at: now() + day });
  await advance(10 * 3600000);
  await revenueTick();
  assert.deepEqual((await desk()).evenings, []);
  await advance(1800000);
  await revenueTick();
  await revenueTick();
  const v = await desk();
  assert.equal(v.evenings.length, 1);
  assert.deepEqual(
    (await a("comm", { workspace, op: "state" })).evenings,
    v.evenings,
  );
  assert.match(v.evenings[0].text, /Direct × 1/);
  assert.match(v.evenings[0].text, /Visit bookings 1/);
  assert.equal((await desk("state", {}, 200, m)).evenings, undefined);
});
test("Phase 31 communication-only archive does not turn on revenue reports", async (t) => {
  const { a, workspace, advance, revenueTick, desk } = await setup(t);
  const calls = () => a("comm", { op: "state", workspace });
  assert.deepEqual((await calls()).evenings, []);
  await advance(11 * 3600000);
  await revenueTick();
  assert.equal((await calls()).evenings.length, 1);
  assert.equal((await desk()).reports.length, 0);
  await revenueTick();
  assert.equal((await desk()).reports[0].status, "Dashboard");
});
