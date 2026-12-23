import { once } from "node:events";
import { randomBytes, createHmac } from "node:crypto";
import { app } from "./server.js";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
let documentBytes;
const { server } = app(":memory:", Date.now, {
  mfaKey: randomBytes(32),
  wa: {
    firm: 1,
    number: "12345",
    secret: "testing",
    token: "fixture",
    verify: "test",
    version: "v99.0",
  },
  transport: async (url) =>
    String(url).includes("graph.facebook.com")
      ? Response.json({
          url: "https://lookaside.fbsbx.com/test",
          file_size: documentBytes.length,
        })
      : new Response(documentBytes),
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
  await call("crm", {
    workspace,
    op: "lead",
    name: "Demo buyer",
    phone: "9000012345",
  });
  p.setDefaultTimeout(25000);
  p.on("dialog", (d) => d.accept());
  await p.goto(origin);
  await button("Communication").click();
  if (process.env.TEST_LIVE_INDIC === "yes") {
    const lang = p.locator("[name=lang]"),
      speaker = p.locator(".pv-out select");
    for (const [language, id] of [
      ["hi-IN", "indic:male"],
      ["hinglish", "indic:female"],
    ]) {
      await lang.selectOption(language);
      await speaker.selectOption(id);
      const res = p.waitForResponse((r) => r.url().endsWith("/api/speak"));
      await button("Preview AI voice").click();
      const response = await res;
      assert.ok(response.ok());
      assert.equal(
        Buffer.from((await response.json()).wav, "base64").readUInt32LE(24),
        8000,
      );
      await button("Stop preview").click();
      await lang.selectOption("en-IN");
      assert.ok(!(await speaker.inputValue()).startsWith("indic:"));
    }
  }
  if (process.env.TEST_KOKORO === "yes") {
    await p.locator("[name=lang]").selectOption("hinglish");
    await p.locator(".pv-out select").selectOption("hf_beta");
    const preview = p.waitForResponse((r) => r.url().endsWith("/api/speak"));
    await button("Preview AI voice").click();
    assert.ok((await preview).ok());
    await button("Stop preview").click();
  }
  await button("Start local session").click();
  await p.locator("[name=text]").fill("2 BHK, budget 70 lakh");
  await button("Send reply").click();
  await p.locator(".vc-turn").filter({ hasText: "A-101" }).waitFor();
  await button("End session").click();
  await p.getByText("Completed", { exact: true }).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  for (const name of [
    "Calls",
    "WhatsApp files",
    "Journeys",
    "Recording analysis",
  ]) {
    await button(name).click();
    await p.locator(".vc h2").filter({ hasText: name }).waitFor();
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "overflow " + name,
    );
    if (name === "Journeys") {
      await button("Set up preview journeys").click();
      await p
        .locator(".vc-event em")
        .filter({ hasText: "Preview" })
        .first()
        .waitFor();
    }
  }
  await p.locator("[name=audio]").setInputFiles(".private/testvoice.aiff");
  await p.locator("[name=consent]").check();
  await button("Analyze recording").click();
  await p.locator(".vc summary").first().click();
  const text = await p.locator(".vc-transcript").innerText();
  assert(text.length > 5);
  console.log(text.slice(0, 140));
  const sheet = await browser.newPage();
  await sheet.setContent("<h1>Salary slip</h1><p>Sample income statement</p>");
  documentBytes = await sheet.pdf();
  await sheet.close();
  const data = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "12345" },
              messages: [
                {
                  from: "919000012345",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "document",
                  id: "doc-21",
                  document: { id: "678" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const res = await p.request.post(origin + "/whatsapp", {
    data,
    headers: {
      "x-hub-signature-256":
        "sha256=" + createHmac("sha256", "testing").update(data).digest("hex"),
    },
  });
  assert.equal(res.status(), 200);
  await button("WhatsApp files").click();
  await button("Refresh").click();
  await p
    .locator(".vc summary")
    .filter({ hasText: "Income proof" })
    .first()
    .click();
  await p.getByText(/1 text pages/).waitFor();
  console.log("PDF extraction from signed WhatsApp fixture passed");
  assert.deepEqual(errors, []);
  console.log(
    "Voice conversation, mobile journey setup and local Whisper recording passed",
  );
} catch (e) {
  console.error(errors, (await p.locator("body").innerText()).slice(-380));
  throw e;
} finally {
  await browser.close();
  server.close();
}
