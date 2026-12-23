import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./server.js";
import { once } from "node:events";
import { modelURL } from "./model36.js";

test("Phase 36 private model URL validated and default retained", () => {
  assert.equal(modelURL("http://model:11434"), "http://model:11434/api/chat");
  assert.equal(
    modelURL("https://llm.example.test/"),
    "https://llm.example.test/api/chat",
  );
  for (const url of [
    "ftp://bad",
    "http://llm.example.test",
    "http://a:b@localhost",
    "http://localhost/?key=1",
    "http://localhost/admin",
  ])
    assert.throws(() => modelURL(url));
});

test("Phase 36 owner approval, consent branches, rep assignment, reminder, rejection, expiry and isolation", async (t) => {
  let now = Date.now();
  const { server } = app(":memory:", () => now);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const newClient = () => {
    let cookie = "";
    return async (action, data = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
      const j = await r.json();
      assert.equal(r.status, status, action + " " + (j.error || ""));
      return j;
    };
  };
  const a = newClient(),
    member = newClient(),
    other = newClient();
  const user = (n) => ({
    email: n + "@example.test",
    company: n,
    trial: true,
    password: "private-fixture-36",
  });
  await a("signup", user("a"));
  await other("signup", user("b"));
  const workspace = (await a("state")).f.id;
  const { invite } = await a("invite", { workspace, email: user("m").email });
  await member("signup", { ...user("m"), invite });
  const agent = (await member("state")).u.id;
  const { id: lead } = await a("crm", {
    workspace,
    op: "lead",
    name: "Test",
    phone: "9900055555",
  });
  const flow = (op, b = {}, status, who = a) =>
    who("flow", { op, workspace, ...b }, status);
  const state = async () => (await a("state")).automation;
  const nodes = [
    { type: "Trigger", event: "Manual", next: 2 },
    { type: "Branch", rule: "Consent", value: "Email", next: 3, no: 6 },
    { type: "Approval", text: "Review {{name}}", minutes: 5, next: 4 },
    { type: "Assign", agent, next: 5 },
    { type: "FollowUp", minutes: 10 },
    { type: "Task", text: "No consent" },
  ].map((n, i) => ({ ...n, id: i + 1, x: 0, y: i * 100 }));
  assert.equal(
    (await flow("test", { lead, nodes })).log.at(-1).detail,
    "No consent",
  );
  await flow("consent", {
    lead,
    email: "buyer@example.test",
    Email: true,
    evidence: "written",
  });
  assert.equal((await flow("test", { lead, nodes })).log.length, 5);
  assert.equal((await state()).approvals.length, 0);
  const { id } = await flow("save", { name: "Review", nodes });
  const pub = { id, rev: 1 };
  await flow("publish", pub, 409);
  await flow("publish", { ...pub, internal: true });
  const launch = async (batch) => {
    await flow("launch", { ...pub, batch, leads: [lead], live: false });
    const job = (await state()).approvals[0];
    assert(job);
    return { run: job.id, node: job.node, approve: true };
  };
  const first = await launch("first");
  await flow("decision", first, 403, member);
  await flow("decision", first, 403, other);
  await flow("decision", first);
  await flow("decision", first, 409);
  const rec = (await a("state")).crm.leads[0];
  assert.equal(rec.agent, agent);
  assert.equal(rec.follow, now + 600000);
  const second = await launch("second");
  await flow("decision", { ...second, approve: false });
  assert.equal((await state()).runs[0].status, "Rejected");
  const third = await launch("third");
  now += 301000;
  await flow("decision", third, 409);
  assert.equal((await state()).runs[0].status, "Expired");
  const fourth = await launch("fourth");
  await flow("archive", pub);
  await flow("decision", fourth, 409);
  assert.equal((await state()).runs[0].status, "Cancelled");
  const dueNodes = [
    { type: "Trigger", id: 1, x: 0, y: 0, event: "ReminderDue", next: 2 },
    { type: "Delay", id: 2, x: 0, y: 100, minutes: 1, next: 3 },
    { type: "Task", id: 3, x: 0, y: 200, text: "Reminder escalated" },
  ];
  const due = await flow("save", { name: "Due", nodes: dueNodes });
  await flow("publish", { id: due.id, rev: 1 });
  now += 300000;
  assert.equal((await state()).runs[0].event, "ReminderDue");
  assert.equal((await state()).runs.filter((x) => x.flow === due.id).length, 1);
  await a("crm", { workspace, op: "reminder", lead, rev: rec.rev, minutes: 5 });
  now += 61000;
  assert.equal((await state()).runs[0].status, "Cancelled");
  now += 240000;
  assert.equal((await state()).runs.filter((x) => x.flow === due.id).length, 2);
  now += 61000;
  assert.equal((await state()).runs[0].status, "Complete");
});
import { leadLift } from "./factory.js";
test("Phase 36 lead lift separates inconclusive data from large differences", () => {
  const a = { views: 1000, leads: 100 },
    b = { views: 1000, leads: 10 };
  assert.equal(leadLift(a, a).direction, null);
  assert.equal(leadLift(a, b).direction, "A");
  assert.equal(leadLift(b, a).direction, "B");
  assert.equal(leadLift({ views: 0 }, b), null);
});
