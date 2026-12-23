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
const context=await browser.newContext(); const p = await context.newPage(),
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
  await p.goto(origin);
  await button("Real Estate ERP").click();
  await p.locator("summary").filter({ hasText: "Blue Park" }).first().click();
  const site = p.locator("form[data-erp=site]");
  for (const [key, value] of Object.entries({
    rera: "TEST",
    summary: "Park homes",
    terms: "Sample",
    schedule: "As agreed",
    lat: "30",
    lng: "76",
  }))
    await site.locator("[name=" + key + "]").fill(value);
  await site.locator("[name=published]").check();
  await button("Save project page").click();
  await p.locator("summary").filter({ hasText: "Published" }).first().waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < 10; i++) {
    await p
      .locator('[data-tab="' + i + '"]')
      .first()
      .click();
    await p.waitForSelector('button[data-tab="' + i + '"]:not(.ghost)');
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "overflow tab " + i,
    );
  }
  await p.goto(origin + "/p/project-" + workspace + "-" + project);
  const login = p.locator("form[data-erp=login]");
  await login.locator("[name=name]").fill("Sample Buyer");
  await login.locator("[name=phone]").fill("9444433333");
  await button("Send code").click();
  await p.getByText("Check your phone for the code.").waitFor();
  await login.locator("[name=code]").fill(String(otp));
  await button("Verify phone").click();
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    button("Get cost sheet PDF").click(),
  ]);
  assert.match(download.suggestedFilename(), /pdf$/i);
  const admin = await p.context().newPage();
  admin.on("pageerror", (e) => errors.push(e.message));
  admin.setDefaultTimeout(5000);
  const control = (name) => admin.getByRole("button", { name, exact: true });
  await admin.setViewportSize({ width: 390, height: 844 });
  await admin.goto(origin + "/conversion");
  await control("Start preview").click();
  await control("Stop recovery").waitFor();
  await admin
    .locator("summary")
    .filter({ hasText: "Prepare booking offer" })
    .first()
    .click();
  await admin.locator("form[data-a=conversion] [name=confirm]").fill("OFFER");
  await control("Hold unit for 15 minutes").click();
  await control("Revoke offer").waitFor();
  assert(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "conversion overflow",
  );
  await button("Refresh stock").click();
  await p.locator("[name=confirm]").fill("BOOK");
  p.once("dialog", (dialog) => dialog.accept());
  await button("Confirm unit booking").click();
  await p
    .getByText(/Booking confirmed/)
    .first()
    .waitFor();
  assert.equal((await call("state", {})).crm.deals.length, 1);
  assert.deepEqual(errors, []);
  console.log(
    "ERP mobile navigation, project publication, buyer OTP and PDF passed",
  );
} catch (e) {
  console.error(errors, (await p.locator("body").innerText()).slice(-390));
  throw e;
} finally {
  await browser.close();
  server.close();
}
