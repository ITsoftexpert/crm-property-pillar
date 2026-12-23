import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { app } from "./server.js";
const strategy = {
  Sales: "Hot first",
  Marketing: "Preference check",
  Recovery: "Largest first",
  Support: "Escalations first",
  Inventory: "Value first",
  focus: "Recovery",
};
async function fixture(t, planner = async () => strategy) {
  let now = Date.now();
  const { server, createAdmin, workforceTick } = app(":memory:", () => now, {
    crewPlanner: planner,
    classify: async () => ({}),
    routeQuestion: async () => ({}),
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
      assert.equal(r.status, status, action + " " + (j.error || ""));
      return j;
    };
  }
  const a = client(),
    b = client(),
    member = client(),
    admin = client();
  const user = (n) => ({
    email: n + "@test.invalid",
    company: n,
    password: "crew-testing-12345",
    trial: true,
  });
  await createAdmin(user("admin").email, user("admin").password);
  await admin("login", user("admin"));
  await a("signup", user("a"));
  await b("signup", user("b"));
  const { invite } = await a("invite", {
    ...user("member"),
    workspace: (await a("state")).f.id,
  });
  await member("signup", { ...user("member"), invite });
  const workspace = (await a("state")).f.id;
  const crew = (op = "state", body = {}, status = 200, who = a) =>
    who("crew", { op, workspace, ...body }, status);
  const crm = (op, body) => a("crm", { op, workspace, ...body });
  const ai = (op, body) => a("ai", { op, workspace, ...body });
  const lead = (n, budget) =>
    crm("lead", { name: "Buyer " + n, phone: String(9811111100 + n), budget });
  return {
    a,
    b,
    member,
    admin,
    crew,
    crm,
    ai,
    lead,
    workspace,
    workforceTick,
    clock: () => now,
    advance: (n) => (now += n),
  };
}
test("Five agents, handoffs, workflow drafts, stale ledger, suppression and access", async (t) => {
  const {
    a,
    b,
    member,
    admin,
    crew,
    crm,
    ai,
    lead,
    workspace,
    workforceTick,
    clock,
    advance,
  } = await fixture(t);
  for (const who of [b, member, admin]) await crew("state", {}, 403, who);
  const { id: project } = await crm("project", { name: "Sunrise" });
  for (const [label, price] of [
    ["A", 5000000],
    ["B", 6000000],
    ["C", 9000000],
  ])
    await crm("unit", { project, label, price, layout: "2 BHK" });
  const { id: sale } = await lead(1, 6500000),
    { id: debtor } = await lead(2),
    { id: hold } = await lead(3);
  await crm("hold", { unit: 1, lead: hold });
  const target = (await a("state")).crm.leads.find((x) => x.id === sale);
  await crm("stage", { lead: sale, stage: "Qualified", rev: target.rev });
  const { id: deal } = await crm("book", {
    unit: 3,
    lead: debtor,
    price: 9000000,
    due: clock() + 60000,
  });
  const { id: thread } = await ai("new", {
    phone: "9876543210",
    name: "Buyer X",
  });
  await ai("message", { thread, text: "human agent, payment dispute" });
  const consent = () =>
    a("flow", {
      op: "consent",
      workspace,
      lead: sale,
      email: "demo@example.test",
      Email: true,
      evidence: "synthetic",
    });
  await consent();
  advance(120000);
  assert.equal((await crew()).enabled, false);
  await workforceTick();
  assert.equal((await crew()).jobs.length, 0);
  await crew("power", { enabled: true });
  let view = await crew();
  assert.equal(view.engine, "Local AI + CRM");
  assert.equal(view.runs.length, 5);
  assert.equal(new Set(view.jobs.map((j) => j.source)).size, 5);
  assert.ok(
    view.jobs.find((x) => x.source === "Support" && x.role === "Recovery"),
  );
  assert.ok(
    view.jobs.find(
      (x) =>
        x.source === "Inventory" &&
        x.role === "Sales" &&
        JSON.parse(x.context).unit === 2,
    ),
  );
  const follow = (await a("state")).crm.leads.find((x) => x.id === sale).follow;
  assert.equal(follow, clock() + 3600000);
  await crew("run");
  assert.equal((await crew()).jobs.length, view.jobs.length);
  const decide = (j, status = 200, op = "approve") =>
    crew(op, { job: j.id, revision: j.revision }, status);
  const old = view.jobs.find((x) => x.source === "Recovery");
  await crm("payment", {
    deal,
    amount: 1000000,
    reference: "TEST",
    method: "Bank",
  });
  await decide(old);
  assert.equal(
    (await crew()).jobs.find((x) => x.id === old.id).status,
    "Obsolete",
  );
  await crew("run", { role: "Recovery" });
  const updated = (await crew()).jobs.find(
    (j) => j.source === "Recovery" && j.status === "Review",
  );
  assert.equal(JSON.parse(updated.context).balance, 800000000);
  await decide(updated);
  await decide(updated, 409);
  assert.equal((await a("state")).crm.receipts.length, 1);
  const marketing = view.jobs.find((x) => x.role === "Marketing");
  await a("flow", { workspace, op: "consent", lead: sale });
  await decide(marketing);
  assert.equal((await a("state")).automation.flows.length, 0);
  advance(1000);
  await consent();
  await crew("run", { role: "Marketing" });
  const newDraft = (await crew()).jobs.find(
    (j) => j.role === "Marketing" && j.status === "Review",
  );
  await decide(newDraft);
  const automation = (await a("state")).automation;
  assert.equal(automation.flows[0].status, "Draft");
  assert.equal(automation.deliveries.length, 0);
  await ai("message", { thread, text: "STOP" });
  await decide(view.jobs.find((j) => j.source === "Support"));
  assert.equal(
    (await crew()).jobs.find((x) => x.source === "Support").status,
    "Obsolete",
  );
  const settings = await crew("configure", {
    role: "Recovery",
    enabled: false,
    minutes: 5,
  });
  await crew("run", { role: "Recovery" }, 409);
  await crew("configure", { role: "Recovery", enabled: true, minutes: 1 }, 400);
  await crew("focus", { version: settings.version, focus: "Inventory" });
  await crew("focus", { version: settings.version, focus: "Sales" }, 409);
  const prev = await crew();
  advance(125000);
  await workforceTick();
  const newView = await crew();
  assert.equal(newView.runs.length, prev.runs.length + 1);
  assert.equal(newView.runs[0].role, "Support");
  await crew("power", { enabled: false });
  advance(500000);
  await workforceTick();
  assert.equal((await crew()).runs.length, newView.runs.length);
  assert.equal(
    (await b("crew", { workspace: (await b("state")).f.id, op: "state" })).jobs
      .length,
    0,
  );
  await crew("run", {}, 409);
  assert.match(
    (await a("bi", { workspace, op: "ask", text: "workforce status" })).result,
    /paused/,
  );
});
test("Emergency pause during planning rejects late work and offline CRM fallback recovers", async (t) => {
  let resolve;
  const pending = new Promise((r) => (resolve = r));
  let enabled = true;
  const { a, crew, lead, crm } = await fixture(t, () => {
    if (enabled) return pending;
    throw Error("local model offline");
  });
  const { id } = await lead(1, 5000000);
  const x = (await a("state")).crm.leads[0];
  await crm("stage", { lead: id, stage: "Qualified", rev: x.rev });
  await crew("power", { enabled: true });
  assert.equal((await crew()).running, true);
  await crew("power", { enabled: false });
  resolve(strategy);
  assert.equal((await crew()).jobs.length, 0);
  assert.equal((await a("state")).crm.leads[0].follow, null);
  enabled = false;
  await crew("power", { enabled: true });
  assert.equal((await crew()).engine, "CRM rules");
  assert.ok((await a("state")).crm.leads[0].follow);
});
test("CEO escalation, dismiss, reopen, and staff resolution", async (t) => {
  const { crew, ai, advance, workforceTick } = await fixture(t);
  const { id: thread } = await ai("new", {
    phone: "9911102233",
    name: "Test buyer",
  });
  await ai("message", { thread, text: "Please call me" });
  await crew("power", { enabled: true });
  advance(31 * 60000);
  await workforceTick();
  let d = await crew();
  assert.equal(d.escalated, 1);
  let task = d.jobs[0];
  assert.equal(task.priority, 4);
  await crew("dismiss", { job: task.id, revision: task.revision });
  d = await crew("reopen", { job: task.id, revision: task.revision + 1 });
  assert.equal(d.jobs[0].status, "Review");
  await ai("staff", { thread, text: "Internal test acknowledgement" });
  advance(3 * 60000);
  await workforceTick();
  d = await crew();
  assert.equal(d.jobs[0].status, "Obsolete");
  assert.equal(d.escalated, 0);
});
