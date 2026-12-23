import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { app } from "./server.js";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
let otp;
const { server } = app(":memory:", Date.now, {
  mfaKey: randomBytes(32),
  portalOTP: async (_, code) => {
    otp = code;
  },
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const p = await browser.newPage(),
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(5000);
async function call(route, data) {
  const r = await p.request.post(origin + "/api/" + route, {
    data,
    headers: { origin },
  });
  const val = await r.json();
  assert(r.ok(), val.error);
  return val;
}
const button = (name) => p.getByRole("button", { name, exact: true });
try {
  await call("signup", {
    email: "owner@example.test",
    company: "Blue Park",
    password: "synthetic-20-pass",
    trial: true,
  });
  const workspace = (await call("state", {})).f.id;
  const project = (
    await call("crm", { workspace, op: "project", name: "Blue Park" })
  ).id;
  await call("crm", {
    workspace,
    op: "unit",
    project,
    label: "A-101",
    layout: "2 BHK",
    price: 5500000,
  });
  p.setDefaultTimeout(9000);
  p.on("dialog", (x) => x.accept());
  await p.goto(origin);
  await button("Growth Hub").click();
  const create = p.locator("[data-growth=create]");
  await create.locator("[name=name]").fill("Park launch");
  await create.locator("[name=external]").fill("park-001");
  await button("Create campaign").click();
  await button("Create review link").click();
  const link = await p.locator("#reviewLink a").getAttribute("href");
  await button("Studio").click();
  await button("Generate copy").click();
  await p
    .locator("#ghEngine")
    .filter({ hasText: "Review before saving" })
    .waitFor({ timeout: 28000 });
  console.log(await p.locator("#ghEngine").innerText());
  await button("Save draft").click();
  await button("Send for approval").click();
  await p
    .locator(".ghTiles em")
    .filter({ hasText: "Awaiting approval" })
    .waitFor();
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  guest.setDefaultTimeout(6000);
  guest.on("pageerror", (e) => errors.push(e.message));
  guest.on("dialog", (x) => x.accept());
  await guest.goto(link);
  await guest.getByRole("button", { name: "Preview media" }).click();
  await guest.waitForFunction(
    () => document.querySelector(".ghMedia img")?.naturalWidth === 1080,
  );
  assert(
    await guest.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "client width",
  );
  await guest.getByRole("button", { name: "Approve & schedule" }).click();
  await guest.locator(".ghTiles em").filter({ hasText: "Scheduled" }).waitFor();
  await button("Refresh").click();
  await p.locator(".ghTiles em").filter({ hasText: "Scheduled" }).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  for (const name of [
    "Calendar",
    "Studio",
    "SEO",
    "Brief & assets",
    "New campaign",
    "Performance",
  ]) {
    await button(name).click();
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "overflow " + name,
    );
  }
  await guest.close();
  assert.deepEqual(errors, []);
  console.log(
    "Growth Studio, 1080px export, mobile client portal, approval and calendar passed",
  );
} catch (err) {
  console.error(errors, (await p.locator("body").innerText()).slice(-380));
  throw err;
} finally {
  await browser.close();
  server.close();
}
