import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { app } from "./server.js";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
let otp;
const { server, factoryTick } = app(":memory:", Date.now, {
  mfaKey: randomBytes(32),
  manualFactory: true,
  writeCreative: async () => ({ engine: "Template" }),
  factoryRender: async (x) =>
    Buffer.from(
      x.kind === "Post" ? "89504e470d0a1a0a" : "000000186674797069736f6d",
      "hex",
    ).toString("base64"),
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
  const { ref: campaign } = await call("growth", {
    workspace,
    op: "create",
    network: "Organic",
    name: "Studio launch",
    external: "factory26",
    project,
    editor: (await call("state", {})).u.id,
    budget: 5000,
    posts: 15,
    reels: 12,
    social: true,
    video: true,
    ads: true,
  });
  await call("growth", {
    workspace,
    op: "brief",
    campaign,
    audience: "Homebuyers",
    goal: "Visits",
    access: "None",
  });
  p.on("dialog", (d) => d.accept());
  await p.goto(origin + "/performance");
  await p.getByText("Campaign manager", { exact: true }).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator("[name=network]").selectOption("Google");
  await p.locator("[name=city]").waitFor();
  await p.locator("[name=network]").selectOption("Meta");
  for (const [name, value] of Object.entries({
    name: "Housing pilot",
    creative: "777",
    daily: "1000",
    floor: "500",
    cpl: "200",
  }))
    await p.locator("form[data-a=performance] [name=" + name + "]").fill(value);
  await button("Build campaign draft").click();
  await button("Cancel draft").waitFor();
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "ads mobile overflow",
  );
  await button("Cancel draft").click();
  await p.getByText("Meta / Cancelled", { exact: true }).waitFor();
  await p.goto(origin + "/social#connection-error");
  await p.getByText(/Connection failed/).waitFor();
  await p.getByText("YouTube Shorts", { exact: true }).waitFor();
  assert.equal(await p.locator(".links27 small").count(), 3);
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await p.goto(origin + "/factory");
  await p.locator("[name=channel]").selectOption("YouTube");
  assert.equal(await p.locator("[name=format]").inputValue(), "Reel");
  await p.locator("[name=channel]").selectOption("Instagram");
  await p.locator("[name=format]").selectOption("Both");
  await p.locator("[name=voice]").selectOption("Hinglish");
  if (process.env.TEST_KOKORO === "yes") {
    await p
      .locator(".pv-out select")
      .selectOption(
        process.env.TEST_INDIC === "yes" ? "indic:male" : "hm_omega",
      );
    const preview = p.waitForResponse((r) => r.url().endsWith("/api/speak"), {
      timeout: 35000,
    });
    await button("Preview AI voice").click();
    assert.ok((await preview).ok());
    await button("Stop preview").click();
  }
  await p.locator("[name=cap]").fill("1500");
  await button("Build calendar").click();
  await button("Pause production").waitFor();
  if (process.env.TEST_KOKORO === "yes")
    await p
      .locator(".batch26")
      .filter({ hasText: process.env.TEST_INDIC === "yes" ? "Rohit" : "Omega" })
      .last()
      .waitFor();
  assert.equal(await p.locator(".calendar26>*").count(), 30);
  assert.equal(await p.locator(".day26.Post").count(), 15);
  assert.equal(await p.locator(".day26.Reel").count(), 12);
  await button("Pause production").click();
  await button("Retry remaining").click();
  await button("Pause production").waitFor();
  for (let i = 0; i < 27; i++) await factoryTick();
  await button("Refresh queue").click();
  await button("Send drafts to review").waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".day26 details summary").first().click();
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "mobile overflow",
  );
  await button("Preview").first().click();
  await button("Close preview").click();
  const [csv] = await Promise.all([
    p.waitForEvent("download"),
    button("Export calendar").click(),
  ]);
  assert(csv.suggestedFilename().endsWith(".csv"));
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    button("Download").first().click(),
  ]);
  assert.match(file.suggestedFilename(), /png$/i);
  await button("Send drafts to review").click();
  await p.getByText("Awaiting approval", { exact: true }).first().waitFor();
  const state = await call("growth", { workspace, op: "state" });
  assert.equal(
    state.campaigns[0].cards.filter((x) => x.status === "Awaiting approval")
      .length,
    27,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Factory 30 days, pause, resume, mobile downloads and 27 approvals queued",
  );
} catch (e) {
  console.error(errors, (await p.locator("body").innerText()).slice(-320));
  throw e;
} finally {
  await browser.close();
  server.close();
}
