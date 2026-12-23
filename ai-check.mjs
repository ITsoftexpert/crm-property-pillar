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
  p.setDefaultTimeout(16000);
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
  await p.screenshot({ path: ".private/ai-overview.png" });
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
  await fill("layout", "2 BHK");
  await fill("price", "5500000");
  await save();
  await click("AI Sales");
  const pdf = await ctx.newPage();
  await pdf.setContent(
    "<h2>Skyline Heights</h2><p>A rooftop pool and fitness club are included.</p>",
  );
  const buffer = await pdf.pdf();
  await pdf.close();
  await click("+ PDF");
  await p.locator("input[name=pdf]").setInputFiles({
    name: "Amenities.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await click("Extract to draft");
  await p.getByRole("button", { name: /Amenities.pdf/ }).click();
  await p.getByLabel("Publish approved content").check();
  await click("Save review");
  await p.getByText(/Skyline Heights · Published/).waitFor();
  await click("+ Test chat");
  await fill("name", "Asha Verma");
  await fill("phone", "9000012345");
  await click("Open chat");
  const message = async (text) => {
    const before = await p.locator(".bubble.Assistant").count();
    if (text) await fill("text", text);
    await click("Send →");
    await p.locator(".bubble.Assistant").nth(before).waitFor();
    const msg = await p.locator(".bubble.Assistant").last().innerText();
    console.log(msg.slice(0, 180));
    return msg;
  };
  const search = await message("2 BHK chahiye 65 lakh tak");
  assert.match(search, /A-1102/);
  assert.doesNotMatch(search, /lower-priced|pause sales reminders/);
  assert.match(await message("Bahut mehenga hai"), /lower-priced/);
  assert.match(await message("Is there a pool?"), /rooftop pool/);
  await p.locator("#audio-note").setInputFiles(".private/testvoice.aiff");
  await p.waitForFunction(
    () =>
      document.querySelector("input[name=text]")?.value.includes("site visit"),
    null,
    { timeout: 65000 },
  );
  assert.match(await message(), /CONFIRM/);
  assert.match(await message("CONFIRM"), /confirm/i);
  assert.ok((await p.locator(".messages").innerText()).includes("Ollama"));
  await p.setViewportSize({ width: 1360, height: 980 });
  await p.evaluate(() => scrollTo(0, 0));
  await p.screenshot({ path: ".private/ai-inbox.png" });
  await click("Take over");
  await click("Resume AI");
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await click("Site visits");
  await p.getByText(/Asha Verma · Skyline Heights/).waitFor();
  assert.deepEqual(errors, []);
  console.log("AI browser pilot passed");
} finally {
  await browser.close();
  server.close();
}
