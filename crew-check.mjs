import { app } from "./server.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const day = 86400000;
let now = Date.parse("2026-12-22T10:00:00+05:30");
const { server } = app(":memory:", () => now);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
const errors = [];
p.on("pageerror", (x) => errors.push(x.message));
p.setDefaultTimeout(5500);
const user = {
  email: "owner@example.test",
  password: randomUUID(),
  company: "Skyline Realty",
};
async function request(action, payload) {
  const res = await p.request.post(origin + "/api/" + action, {
    headers: { origin },
    data: payload,
  });
  const data = await res.json();
  assert(res.ok(), JSON.stringify(data));
  return data;
}
const cmd = (op, b) => request("crm", { workspace: 1, op, ...b });
const click = (name) => p.getByRole("button", { name, exact: true }).click();
const fill = (name, value) => p.locator("input[name=" + name + "]").fill(value);
try {
  await request("signup", user);
  const { id: project } = await cmd("project", { name: "Skyline Heights" });
  for (const [i, price] of [5200000, 6500000, 7700000].entries())
    await cmd("unit", {
      project,
      label: "B-" + (302 + i),
      layout: "2 BHK",
      price,
    });
  const lead = async (name, i, budget) =>
    (await cmd("lead", { name, phone: String(9876500000 + i), budget })).id;
  const buyer = await lead("Asha Sharma", 1, 6900000);
  const buyer2 = await lead("Neel Verma", 2, 5500000);
  const debtor = await lead("Rohan Mehta", 3);
  const state = await request("state", {});
  for (const x of state.crm.leads.filter((l) => l.id !== debtor)) {
    await cmd("stage", { lead: x.id, stage: "Qualified", rev: x.rev });
    await request("flow", {
      workspace: 1,
      op: "consent",
      lead: x.id,
      email: "lead" + x.id + "@example.test",
      Email: true,
      evidence: "Synthetic example",
    });
  }
  await cmd("book", {
    unit: 3,
    lead: debtor,
    due: now + 60000,
    price: 7700000,
  });
  const { id: thread } = await request("ai", {
    workspace: 1,
    op: "new",
    name: "Priya Kapoor",
    phone: "9090909010",
  });
  await request("ai", {
    workspace: 1,
    thread,
    op: "message",
    text: "Human agent please. I have a complaint about a visit.",
  });
  now += 120000;
  await p.goto(origin);
  await click("Workforce");
  await click("Enable workforce");
  await click("Start internal operations");
  await p
    .locator(".crewModel")
    .filter({ hasText: "Local AI + CRM" })
    .waitFor({ timeout: 25000 });
  const d = await request("crew", { workspace: 1, op: "state" });
  assert.equal(d.runs.length, 5);
  assert.equal(d.engine, "Local AI + CRM");
  assert.equal(new Set(d.jobs.map((x) => x.source)).size, 5);
  await p.screenshot({ path: ".private/workforce.png" });
  await click("Handoffs");
  await p.getByText("Priya Kapoor · Visit request").waitFor();
  await click("Queue");
  await p
    .locator(".crewRow")
    .filter({ hasText: "eligible leads" })
    .getByRole("button", { name: "View" })
    .click();
  await click("Create workflow draft");
  await p.locator("dialog").waitFor({ state: "hidden" });
  assert.equal(
    (await request("state", {})).automation.flows[0].status,
    "Draft",
  );
  await click("CEO priorities");
  await p.locator("#crewFocus").selectOption("Sales");
  await click("Apply priority");
  await p.getByText(/Owner priority · Sales/).waitFor();
  await click("Command Center");
  await fill("query", "pause marketing agent");
  await click("Ask →");
  await p.getByText("CEO action preview").waitFor();
  assert.equal(
    (await request("crew", { workspace: 1, op: "state" })).bots.find(
      (b) => b.role === "Marketing",
    ).enabled,
    1,
  );
  await click("Confirm action");
  await p
    .locator(".crewCard")
    .filter({ hasText: "Marketing" })
    .getByText("Paused")
    .waitFor();
  await click("Pause workforce");
  await p.getByText("Enable workforce", { exact: true }).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  for (const tab of ["Handoffs", "Runs", "History", "Queue"]) {
    await click(tab);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      tab,
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Workforce desktop, mobile, Ollama, CEO confirmations and approval draft passed",
  );
} finally {
  await browser.close();
  server.close();
}
