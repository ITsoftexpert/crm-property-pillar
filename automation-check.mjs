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
  await click("+ New workflow");
  await p.locator("select[data-field=event]").selectOption("Manual");
  await click("Owner approval");
  await click("Assign rep");
  await click("Follow-up");
  await click("Publish");
  await p.locator("input[name=internal]").check();
  await click("Confirm publish");
  await click("Launch");
  await p.getByLabel(/Disha Kapoor/).check();
  await click("Create previews");
  await click("Overview");
  await click("1 approvals · 0 delivery checks");
  await click("Approve");
  await p.getByText("No pending approvals.").waitFor();
  await click("Pipeline");
  await p
    .getByText(/Follow up ·/)
    .first()
    .waitFor();
  await click("Command Center");
  await fill("query", "show leads by source");
  await click("Ask →");
  await p.getByText(/Workspace · leads by source/).waitFor();
  await fill("query", "लीड १ का २० मिनट बाद याद दिलाओ");
  await click("Ask →");
  await click("Confirm change");
  await p.locator("dialog").waitFor({ state: "hidden" });
  const res = await p.request.post(url + "/api/state", {
    headers: { origin: url },
    data: {},
  });
  const row = (await res.json()).crm.leads[0];
  assert(Math.abs(row.follow - Date.now() - 1200000) < 12000);
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText(/Explore CRM data/).click();
  await p.locator("#fields39 [name=group]").selectOption("source");
  await click("Run report");
  await p
    .locator(".biAnswer")
    .first()
    .getByText(/Direct · 1/)
    .waitFor();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await click("Integrations");
  await click("Queue snapshot");
  await p
    .getByText(/· (Pending|Done)/)
    .first()
    .waitFor();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Internal workflow publishing, review queue, owner command and mobile width passed",
  );
} catch (e) {
  console.error(
    errors,
    (await browser.contexts()[0].pages()[0].locator("body").innerText()).slice(
      -450,
    ),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
}
