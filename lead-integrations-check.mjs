// Isolated browser check. All provider responses and identities below are fixtures.
import { app } from "./server.js";
import { leadAdapters } from "./lead-adapters.js";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const adapters = leadAdapters(async () => Response.json({ values: [
  ["Enquiry", "Buyer", "Mobile"], ["sheet-1", "Sheet UI Buyer", "9876543211"], ["invalid-1", "Bad Phone", "bad"],
] }), async () => "fixture-access");
const { server, leadSourcesTick } = app(":memory:", Date.now, { integrationKey: randomBytes(32),
  leadAdapters: adapters, manualLeadSources: true, manualBridge: true,
  manualFactory: true, manualSocial: true, manualRevenue: true, manualConversion: true });
server.listen(0, "127.0.0.1"); await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : {});
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } }), page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  const call = async (action, body = {}) => {
    const response = await context.request.post(origin + "/api/" + action, { headers: { origin }, data: body });
    assert(response.ok(), await response.text()); return response.json();
  };
  await call("signup", { email: "ui-owner@example.test", password: "ui-only-test-12345", company: "Intake UI", trial: true });
  const workspace = (await call("state")).f.id;
  const { id: project } = await call("crm", { workspace, op: "project", name: "UI Project" });
  await page.goto(origin + "/integrations");
  await page.getByRole("heading", { name: "Lead intake connections", exact: true }).waitFor();
  await page.getByText("Connect a provider", { exact: true }).click();
  await page.getByText("Connect Google Ads lead forms", { exact: true }).click();
  const googleForm = page.locator('form[data-a="leadsources"]').filter({ has: page.locator('input[name="provider"][value="google"]') });
  await googleForm.locator('[name="account"]').fill("1234567890");
  await googleForm.locator('[name="googleKey"]').fill("ui-google-webhook-key-12345");
  await googleForm.getByRole("button", { name: "Save connection", exact: true }).click();
  const googleCard = () => page.locator("article").filter({ has: page.getByRole("heading", { name: "Google · 1234567890", exact: true }) });
  await googleCard().getByText("Setup required", { exact: true }).waitFor();
  await googleCard().getByRole("button", { name: "Test connection", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Use Send test data" }).waitFor();
  await googleCard().getByText("Configure mapping", { exact: true }).click();
  await googleCard().locator('select[name="kind"]').selectOption("form");
  await googleCard().locator('input[name="external"]').fill("555");
  await googleCard().locator('select[name="project"]').selectOption(String(project));
  await googleCard().getByRole("button", { name: "Save mapping", exact: true }).click();
  const state = await call("leadsources", { workspace, op: "state" }), connection = state.connections[0];
  const payload = { google_key: "ui-google-webhook-key-12345", lead_id: "ui-lead-1", form_id: "555", campaign_id: "777",
    user_column_data: [{ column_id: "FULL_NAME", string_value: "Google UI Buyer" }, { column_id: "PHONE_NUMBER", string_value: "9876543210" }] };
  assert((await context.request.post(origin + connection.webhook, { data: payload })).ok());
  await leadSourcesTick();
  await context.request.post(origin + connection.webhook, { data: { ...payload, lead_id: "ui-lead-2" } });
  await leadSourcesTick();
  await page.getByRole("button", { name: "Refresh status", exact: true }).click();
  await googleCard().getByText("Connected", { exact: true }).waitFor();
  await page.getByText("Connect a provider", { exact: true }).click();
  await page.getByText("Connect Google Sheets", { exact: true }).click();
  const sheetsForm = page.locator('form[data-a="leadsources"]').filter({ has: page.locator('input[name="provider"][value="sheets"]') });
  await sheetsForm.locator('[name="account"]').fill("spreadsheet_ui_001");
  await sheetsForm.locator('[name="column_id"]').fill("Enquiry");
  await sheetsForm.locator('[name="column_name"]').fill("Buyer");
  await sheetsForm.locator('[name="column_phone"]').fill("Mobile");
  await sheetsForm.locator('[name="googleCredentials"]').fill(JSON.stringify({ clientId: "fixture", clientSecret: "fixture", refreshToken: "fixture" }));
  await sheetsForm.getByRole("button", { name: "Save connection", exact: true }).click();
  const sheetsCard = () => page.locator("article").filter({ has: page.getByRole("heading", { name: "Sheets · spreadsheet_ui_001", exact: true }) });
  await sheetsCard().getByText("Configure mapping", { exact: true }).click();
  await sheetsCard().getByRole("button", { name: "Save mapping", exact: true }).click();
  await sheetsCard().getByRole("button", { name: "Preview latest sheet", exact: true }).click();
  await leadSourcesTick();
  await page.getByRole("button", { name: "Refresh status", exact: true }).click();
  await sheetsCard().getByText("Recent jobs and import summaries", { exact: true }).click();
  await sheetsCard().getByText(/2 rows · 1 new leads/).waitFor();
  await sheetsCard().getByRole("button", { name: "Sync now — import reviewed rows", exact: true }).click();
  await leadSourcesTick();
  await page.getByRole("button", { name: "Refresh status", exact: true }).click();
  await sheetsCard().getByText("Recent jobs and import summaries", { exact: true }).click();
  await sheetsCard().getByText(/Intake results: 1 processed/).waitFor();
  mkdirSync(".private/lead-intake-check", { recursive: true });
  await page.screenshot({ path: ".private/lead-intake-check/desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Mobile page overflow");
  await page.screenshot({ path: ".private/lead-intake-check/mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Pipeline", exact: true }).click();
  await page.getByRole("button", { name: "Google UI Buyer", exact: true }).waitFor();
  const googleLead = page.locator("article[data-lead]").filter({ hasText: "Google UI Buyer" });
  await googleLead.getByRole("button", { name: "Notes & history", exact: true }).click();
  await page.locator(".history p").filter({ hasText: "Repeat enquiry via Google · project #" + project + " · campaign 777" }).waitFor();
  await page.getByText("Project: UI Project", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Lead intake browser checks passed: connection, mapping, Google lead/re-enquiry, Sheets preview/import, history and mobile layout.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
