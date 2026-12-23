import { app } from "./server.js";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const { server, createAdmin } = app(":memory:");
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch();
const url = "http://127.0.0.1:" + server.address().port;
const password = randomUUID();
const errors = [];
try {
  await createAdmin("admin@example.test", password);
  const ctx = await browser.newContext({
    viewport: { width: 1360, height: 860 },
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(4000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const fill = (name, v) => p.locator("input[name=" + name + "]").fill(v);
  const login = async (email) => {
    await fill("email", email);
    await fill("password", password);
    await click("Sign in →");
  };
  await p.goto(url);
  await click("Register");
  await fill("company", "Skyline Realty");
  await fill("email", "owner@example.test");
  await fill("password", password);
  await p.getByRole("checkbox").check();
  await click("Create workspace →");
  await p.getByText("Plan usage").waitFor();
  await click("Pipeline");
  await click("+ Lead");
  await fill("name", "Disha Kapoor");
  await fill("phone", "9900054321");
  await fill("budget", "6600000");
  await click("Save");
  await p.getByText("Disha Kapoor").waitFor();
  await click("Automations");
  await click("Audience");
  await click("Preferences");
  await fill("email", "disha@example.test");
  await fill("evidence", "Demo opt-in");
  for (const n of ["WhatsApp", "Email", "SMS"])
    await p.locator("input[name=" + n + "]").check();
  await click("Save preferences");
  await click("Workflows");
  await p.getByText("Meta lead nurture").click();
  await p.locator('[data-node="2"]').click();
  await p.setViewportSize({ width: 1440, height: 1000 });
  await p.locator("select[data-field=next]").selectOption("0");
  const connector = p.locator('[data-node="2"] [data-port=next]');
  await connector.dragTo(p.locator('[data-node="3"]'));
  assert.equal(await p.locator("select[data-field=next]").inputValue(), "3");
  await p.locator("[role=status]").waitFor({ state: "hidden", timeout: 6000 });
  await p.screenshot({ path: ".private/workflow.png" });
  await click("Test path");
  await click("Run test");
  await p.getByText("Test results").waitFor();
  await p
    .getByText(/Hi Disha Kapoor/)
    .first()
    .waitFor();
  await click("×");
  await click("Save draft");
  await p.getByText("Draft", { exact: true }).waitFor();
  await click("Publish");
  await click("Confirm publish");
  await click("Pause");
  await p.getByText(/Paused · Preview/).waitFor();
  await click("+ New workflow");
  await p
    .locator("[data-wf=add][data-key=Email]")
    .dragTo(p.locator("#wfcanvas"), { targetPosition: { x: 260, y: 250 } });
  const node = p.locator('[data-node="2"]');
  await node.waitFor();
  const start = await node.boundingBox();
  await p.mouse.move(start.x + 55, start.y + 30);
  await p.mouse.down();
  await p.mouse.move(start.x + 125, start.y + 70, { steps: 8 });
  await p.mouse.up();
  assert((await node.boundingBox()).x > start.x + 45);
  await p.locator('[data-node="1"]').click();
  await p.locator("select[data-field=event]").selectOption("Manual");
  await click("Publish");
  await click("Confirm publish");
  await click("Launch");
  await p.getByLabel(/Disha Kapoor/).check();
  await click("Create previews");
  await click("View steps");
  await p.getByText("Email · Preview").waitFor();
  await click("×");
  await click("Workflows");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByText("Google Ads welcome").click();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.deepEqual(errors, []);
  console.log("Workflow builder desktop and mobile passed");
} finally {
  await browser.close();
  server.close();
}
