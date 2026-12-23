import { app } from "./server.js";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
let emailCode;
const { server, createAdmin } = app(":memory:", Date.now, {
  product: "Estate QA",
  trialDays: 9,
  sendCode: async (email, code) => {
    emailCode = code;
  },
});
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
  const verify = async () => {
    await p.locator("input[name=code]").waitFor();
    await fill("code", emailCode);
    await click("Verify email");
  };
  const login = async (email) => {
    await fill("email", email);
    await fill("password", password);
    await click("Sign in →");
    await verify();
  };
  await p.goto(url);
  await click("Register");
  assert.equal(await p.title(), "Estate QA · Workspace");
  await p.getByText("Try Growth free for 9 days").waitFor();
  assert.equal(
    (await (await ctx.request.get(url + "/app.webmanifest")).json()).short_name,
    "Estate QA",
  );
  await fill("company", "Skyline Realty");
  await fill("email", "owner@example.test");
  await fill("password", password);
  await p.getByRole("checkbox").check();
  await click("Create workspace →");
  await verify();
  await p.getByText("Plan usage").waitFor();
  await p.screenshot({ path: ".private/desktop.png" });
  await click("Inventory");
  await click("+ Project");
  await fill("name", "Skyline Heights");
  await click("Save");
  await p.getByText(/Skyline Heights/).waitFor();
  const save = async () => {
    await click("Save");
    await p.locator("dialog").waitFor({ state: "hidden" });
    await p.waitForLoadState("networkidle");
  };
  await click("+ Unit");
  await fill("label", "A-1102");
  await fill("layout", "3 BHK");
  await fill("price", "5500000");
  await save();
  await click("Brokers");
  await click("+ Broker");
  await fill("name", "Horizon Realty");
  await fill("phone", "9876543210");
  await save();
  await click("Pipeline");
  await click("+ Lead");
  await fill("name", "Asha Sharma");
  await fill("phone", "9123456789");
  await fill("budget", "6000000");
  await p.locator("select[name=broker]").selectOption({ index: 1 });
  await save();
  await p.locator("[data-lead]").dragTo(p.locator("[data-stage=Qualified]"));
  await p.locator("[data-stage=Qualified] [data-lead]").waitFor();
  await click("Site visits");
  await click("+ Schedule visit");
  await fill("at", new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  await save();
  const download = p.waitForEvent("download");
  await click("Save calendar file");
  const file = await download;
  assert.match(file.suggestedFilename(), /^visit-[0-9]+[.]ics$/);
  const content = await (
    await import("node:fs/promises")
  ).readFile(await file.path(), "utf8");
  assert.match(content, /BEGIN:VEVENT/);
  assert.doesNotMatch(content, /Asha|9123456789/);
  await click("Inventory");
  const second = await p.context().newPage();
  await second.goto(url);
  await second.getByRole("button", { name: "Inventory", exact: true }).click();
  await second.locator(".stock.Available").waitFor();
  await click("Hold");
  await click("Hold for 15 minutes");
  await p.locator(".stock.Held").waitFor();
  await second.locator(".stock.Held").waitFor({ timeout: 12000 });
  await second.close();
  await click("Book");
  await click("Confirm booking");
  await p.locator(".stock.Booked").waitFor();
  await click("Bookings");
  await click("Receipt");
  await fill("amount", "500000");
  await fill("reference", "ADV-101");
  await click("Record receipt");
  await p.getByText(/Collected ₹5,00,000/).waitFor();
  await click("Payments");
  await click("View slip");
  await p
    .locator("dialog")
    .getByText(/ADV-101/)
    .waitFor();
  await click("Close");
  await click("Pipeline");
  await p.getByText("Confirmed", { exact: true }).waitFor();
  for (const [n, name, src, k] of [
    [0, "Reena Mehta", "Website", "New"],
    [1, "Kabir Singh", "Referral", "Contacted"],
    [2, "Anita Patel", "Walk-in", "Qualified"],
    [3, "Neel Verma", "Meta Ads", "Visit"],
  ]) {
    await click("+ Lead");
    await fill("name", name);
    await fill("phone", "980001000" + n);
    await fill("source", src);
    await fill("budget", String(4500000 + n * 1000000));
    await save();
    if (n) {
      await p
        .locator("[data-stage=New] article")
        .first()
        .locator("select")
        .selectOption(k);
      await p
        .locator("[data-stage=" + k + "] article")
        .getByText(name)
        .waitFor();
    }
  }
  await p.getByText("Import leads from CSV").click();
  await p.getByLabel("Lead CSV").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "name,phone,last_contact\nCSV Buyer,9000000019,2025-01-01",
    ),
  });
  await click("Preview import");
  await p.getByRole("button", { name: "CSV Buyer", exact: true }).waitFor();
  assert.equal(await p.locator('a[href="tel:+919000000019"]').count(), 1);
  await p.screenshot({ path: ".private/pipeline.png" });
  await click("Plans");
  await p
    .locator("#estimate select[name=preset]")
    .selectOption({ label: "Builder" });
  await p
    .locator("#estimate select[name=currency]")
    .selectOption({ label: "AED" });
  await p
    .locator("#estimate select[name=cycle]")
    .selectOption({ label: "Annual" });
  await p.locator("input[value=service_ads]").check();
  await click("Save estimate");
  await p.getByText(/Saved estimate/).waitFor();
  await click("Request Pro");
  await p.getByText(/Pending admin review/).waitFor();
  await click("Sign out");
  await login("admin@example.test");
  await p.getByText("Workspace controls").waitFor();
  await click("Assign");
  await p.getByText(/Pro · 1 seats/).waitFor();
  await click("Sign out");
  await p.setViewportSize({ width: 390, height: 844 });
  await login("owner@example.test");
  await p.getByText(/Pro plan/).waitFor();
  await p.screenshot({ path: ".private/mobile.png", fullPage: true });
  for (const name of [
    "Overview",
    "Pipeline",
    "Inventory",
    "Site visits",
    "Bookings",
    "Payments",
    "Brokers",
    "Plans",
    "Team",
    "Integrations",
    "Activity",
  ]) {
    await click(name);
    await p.getByRole("heading", { name, exact: true }).waitFor();
    if (name === "Integrations") {
      await p.getByText("Integration center", { exact: true }).waitFor();
      for (const label of [
        "WhatsApp Embedded Signup",
        "GST billing",
        "TallyPrime",
        "Zoho Books",
        "Payment sandbox",
      ])
        await p.getByRole("heading", { name: label, exact: true }).waitFor();
      await p.getByText("Lead sources", { exact: true }).waitFor();
      await p.screenshot({ path: ".private/center33.png", fullPage: true });
    }
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name,
    );
  }
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await ctx.setOffline(true);
  await p.reload();
  await p.getByText("Pillar is offline").waitFor();
  assert.equal(await p.evaluate(async () => (await caches.keys()).length), 0);
  await ctx.setOffline(false);
  await p.getByText("Try again").click();
  await p.getByText("Plan usage").waitFor();
  assert.deepEqual(errors, []);
  console.log("Desktop and mobile Chromium journeys passed");
} finally {
  await browser.close();
  server.close();
}
