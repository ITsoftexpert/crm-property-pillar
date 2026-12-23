import { app } from "./server.js";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const { server } = app(":memory:", Date.now, { trialDays: 14 });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const errors = [];
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 840 } });
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const hc = p.locator(".hc-shell");
  const search = hc.getByRole("searchbox");
  const shot = async (name) => {
    if (process.env.HELP_SHOTS) {
      mkdirSync(".private", { recursive: true });
      await hc.screenshot({ path: ".private/help-" + name + ".png" });
    }
  };
  await p.goto(base + "/#help");
  await search.waitFor();
  assert.equal(await hc.locator(".hc-card").count(), 3);
  await p.keyboard.press("Escape");
  await click("Register");
  await click("Help Centre");
  assert.match(await hc.locator(".hc-card").first().innerText(), /Register/);
  await click("Close help");
  for (const [key, value] of Object.entries({
    company: "Fixture Homes",
    email: "owner@example.test",
    password: randomUUID(),
  }))
    await p.locator("input[name=" + key + "]").fill(value);
  await p.getByRole("checkbox").check();
  await click("Create workspace →");
  await p.locator("aside nav").waitFor();
  await click("Help Centre");
  await shot("home");
  const guides = await p.evaluate(() => window.PillarGuides);
  for (const g of guides) {
    assert.equal(g.en.length, g.hi.length);
    assert(g.en.length >= 3);
  }
  const menus = await p
    .locator("aside nav [data-a=nav]")
    .evaluateAll((nodes) => nodes.map((x) => x.dataset.v));
  const topics = await hc.locator("select option").allTextContents();
  for (const m of menus) assert(topics.includes(m), m);
  await search.fill("zzz123");
  await click("Reset search");
  await search.fill("लीड");
  await hc.locator(".hc-card").first().click();
  await click("Hinglish");
  await click("Saath mein steps dekhein");
  await click("Aage");
  await click("Minimize guide");
  await click("Expand guide");
  await click("Close guide");
  await click("Inventory");
  await click("+ Project");
  const input = p.locator("dialog input[name=name]");
  await input.fill("Unsubmitted");
  await input.press("Shift+?");
  assert.equal(await hc.count(), 0);
  await p.locator("dialog .hc-trigger").click();
  await hc.locator(".hc-card").first().click();
  assert.match(await hc.innerText(), /Add a project/);
  await click("Saath mein steps dekhein");
  await p.locator(".hc-inline").waitFor();
  await click("Close guide");
  assert.equal(await input.inputValue(), "Unsubmitted?");
  await click("Close");
  await p.setViewportSize({ width: 375, height: 720 });
  await click("Pipeline");
  await click("Help Centre");
  await shot("mobile");
  await search.fill("lead kaise");
  await hc.locator(".hc-card").first().click();
  await shot("steps");
  assert(await hc.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await click("English");
  await click("Close help");
  await p.keyboard.press("Shift+?");
  await search.waitFor();
  await p.keyboard.press("Escape");
  await click("Real Estate ERP");
  await p.locator(".opnav button").first().waitFor();
  assert.equal(await p.locator(".opnav button").count(), 10);
  for (const tab of await p.locator(".opnav button").allTextContents()) {
    await p.locator(".opnav").getByText(tab, { exact: true }).click();
    await p.locator(".opbar h2").getByText(tab, { exact: true }).waitFor();
    await click("Help Centre");
    assert(
      (await hc.locator(".hc-card").first().innerText()).includes(tab),
      tab,
    );
    await click("Close help");
  }
  // Simulate a restricted navigation snapshot without changing any server record.
  await p.evaluate(() => {
    s.owner = false;
    s.access = "Read only";
    render();
  });
  await click("Help Centre");
  assert.deepEqual(
    (await hc.locator("select option").allTextContents()).slice(1),
    ["Integrations", "Inventory", "Overview", "Security", "Team"],
  );
  await search.fill("booking");
  assert.doesNotMatch(
    await hc.innerText(),
    /Confirm a booking|Record a refund/,
  );
  await click("Close help");
  for (const [name, expected] of [
    ["portal", "Project portal"],
    ["review", "Client review"],
    ["embedded", "WhatsApp setup"],
  ]) {
    await p.route("**/fixture-" + name, (r) =>
      r.fulfill({
        contentType: "text/html",
        body: readFileSync(
          new URL("./public/" + name + ".html", import.meta.url),
          "utf8",
        ).replace(/<script defer src="\/(?!help)[^"]+"><\/script>/g, ""),
      }),
    );
    await p.goto(base + "/fixture-" + name);
    await click("Help Centre");
    assert((await hc.innerText()).includes(expected), name);
    assert.equal(await hc.locator("select").count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log(
    guides.length +
      " bilingual guides, " +
      menus.length +
      " workspace menus, contextual forms, mobile, ERP, role filter and guest shells OK",
  );
} finally {
  await browser.close();
  server.close();
}
