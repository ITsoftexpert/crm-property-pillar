import { app } from "./server.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const day = 86400000;
let now = Date.parse("2026-12-08T10:00:00+05:30");
const { server } = app(":memory:", () => now);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
const errors = [];
p.on("pageerror", (x) => errors.push(x.message));
p.setDefaultTimeout(5500);
const user = {
  email: "owner@example.test",
  password: randomUUID(),
  company: "Skyline Realty",
};
async function request(action, payload) {
  const res = await p.request.post(origin + "/api/" + action, {
    headers: { origin },
    data: payload,
  });
  const data = await res.json();
  assert(res.ok(), JSON.stringify(data));
  return data;
}
const cmd = (op, b) => request("crm", { workspace: 1, op, ...b });
const click = (name) => p.getByRole("button", { name, exact: true }).click();
const fill = (name, value) => p.locator("input[name=" + name + "]").fill(value);
try {
  await request("signup", user);
  const { id: project } = await cmd("project", { name: "Skyline Heights" });
  const { id: other } = await cmd("project", { name: "Lake Gardens" });
  for (let i = 0; i < 15; i++) {
    if (i) {
      now += day;
      await request("login", user);
    }
    const target = i % 3 ? project : other,
      price = 6000000 + i * 100000;
    await cmd("unit", {
      project: target,
      label: "A-" + (101 + i),
      layout: "2 BHK",
      price,
    });
    const { id: lead } = await cmd("lead", {
      name: "Test buyer " + i,
      source: i % 2 ? "Google" : "Meta",
      phone: String(9888800000 + i),
      budget: price,
      follow: now - 1,
    });
    if (i % 3 !== 1) {
      const { id: deal } = await cmd("book", {
        unit: i + 1,
        lead,
        price,
        due: now + 9 * day,
      });
      await cmd("payment", {
        deal,
        amount: (2 + (i % 4)) * 200000,
        reference: "ADV-" + i,
        method: "Bank",
      });
      if (i !== 14)
        await request("bi", {
          op: "cost",
          workspace: 1,
          kind: "Unit",
          project: target,
          unit: i + 1,
          amount: price - 1200000,
          reference: "basis" + i,
        });
    } else {
      const r = (await request("state", {})).crm.leads[0];
      await cmd("stage", {
        lead,
        rev: r.rev,
        stage: i % 2 ? "Qualified" : "Negotiation",
      });
    }
  }
  await p.goto(origin);
  await click("Command Center");
  await click("+ Add cost");
  await p.locator("#unitCost select").selectOption("15");
  await fill("amount", "6200000");
  await fill("reference", "final-unit");
  await click("Save cost");
  await p.locator("dialog").waitFor({ state: "hidden" });
  await click("Marketing");
  await click("+ Add spend");
  await fill("channel", "Meta");
  await fill("amount", "800000");
  await fill("reference", "Meta-December");
  await click("Save cost");
  await p.getByText("₹8,00,000", { exact: true }).waitFor();
  await click("Projects");
  await p.getByText("Project profitability", { exact: true }).waitFor();
  await click("Forecast");
  await click("Edit weights");
  await fill("Negotiation", "55");
  await click("Update forecast");
  await p.getByText("55%", { exact: true }).waitFor();
  await click("Briefing");
  const dl = p.waitForEvent("download");
  await click("Export 30 days ↓");
  const file = await dl;
  assert(file.suggestedFilename().endsWith(".csv"));
  await p.locator("#biTrend").selectOption("net");
  await p.locator("#biDay").selectOption("28");
  await p.locator("#biDay").selectOption("29");
  await p.locator("#biTrend").selectOption("cash");
  await p.locator("[role=status]").waitFor({ state: "hidden" });
  await p.evaluate(() => scrollTo(0, 0));
  await p.screenshot({ path: ".private/owner.png", fullPage: true });
  await fill("query", "Meta ka ROI kitna hai?");
  await click("Ask →");
  await p.locator(".biAnswer").waitFor({ timeout: 18000 });
  const answer = await p.locator(".biAnswer").innerText();
  console.log(answer);
  assert.match(answer, /Contribution ROI 800%/);
  assert.match(answer, /Local AI/);
  const results = await request("bi", { workspace: 1, op: "report" });
  const meta = results.marketing.find((x) => x.name === "Meta");
  assert.equal(meta.sales, 6);
  assert.equal(meta.roi, ((6 * 1200000 - 800000) / 800000) * 100);
  await p.setViewportSize({ width: 390, height: 844 });
  for (const label of [
    "Forecast",
    "Projects",
    "Marketing",
    "Sales team",
    "Costs",
    "Briefing",
  ]) {
    await click(label);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      label,
    );
  }
  await p.goto(origin+"/revenue")
  await p.getByText("Revenue outlook",{exact:true}).waitFor()
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"mobile sales dashboard overflow")
  await p.getByText("Set a team target",{exact:true}).click()
  await fill("amount","45000000")
  await click("Divide equally")
  await p.getByText("OWNER SET",{exact:true}).waitFor()
  await p.getByRole("button",{name:"Review tomorrow"}).first().click()
  await p.waitForFunction(()=>document.querySelectorAll(".sales30 form input[value=review]").length===4)
  await click("Coach this rep · 1 AI credit")
  await p.getByText(/· practice/).first().waitFor({timeout:22000})
  console.log("Coaching engine",await p.locator(".tip30 strong").last().textContent())
  await p.setViewportSize({width:1420,height:980})
  await p.evaluate(()=>scrollTo(0,0))
  await p.screenshot({path:".private/revenue30.png",fullPage:true})
  assert.deepEqual(errors, []);
  console.log("Owner dashboard desktop, mobile, local AI and CSV passed");
} finally {
  await browser.close();
  server.close();
}
