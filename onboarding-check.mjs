import { app } from "./server.js";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const live = process.env.HELP_LOCAL_MODEL === "yes";
let called = 0,
  offline = false;
const helpInference = async (req) => {
  const { messages } = JSON.parse(req.body);
  called++;
  if (offline) throw Error("offline");
  assert(!messages[1].content.includes("@"));
  return Response.json({
    message: {
      content: JSON.stringify({ answer: "Pipeline में + Lead चुनें।" }),
    },
  });
};
const { server } = app(":memory:", Date.now, live ? {} : { helpInference });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
  p.setDefaultTimeout(5500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.dismiss());
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const ask = async (q) => {
    await p.locator(".hc-question").fill(q);
    await p.locator(".hc-composer button.hc-primary").click();
    await p
      .locator(".hc-composer button.hc-primary:enabled")
      .waitFor({ timeout: 30000 });
  };
  const shot = async (n) => {
    if (process.env.HELP_SHOTS)
      await p.screenshot({ path: ".private/tour-" + n + ".png" });
  };
  const guest = await p.request.post(url + "/api/helpdesk", {
    headers: { origin: url },
    data: { question: "hi", ids: [0] },
  });
  assert.equal(guest.status(), 401);
  await p.goto(url);
  await click("Register");
  for (const [k, v] of Object.entries({
    company: "Test Workspace",
    email: "tour@example.test",
    password: randomUUID(),
  }))
    await p.locator("input[name=" + k + "]").fill(v);
  await p.getByRole("checkbox").check();
  await click("Create workspace →");
  await p.locator(".hc-intro").waitFor();
  await shot("welcome");
  await click("Start tour");
  await p.locator("#workspace.hc-highlight").waitFor();
  await click("Hinglish");
  await p.locator(".hc-tour").getByText("Aage", { exact: true }).waitFor();
  await click("English");
  await click("Next");
  await p
    .locator(".hc-tour .hc-title")
    .getByText("Team", { exact: true })
    .waitFor();
  await click("Pause");
  await p.reload();
  await p.locator("aside nav").waitFor();
  assert.equal(await p.locator(".hc-intro").count(), 0);
  await click("Help Centre");
  await click("Resume tour");
  await p
    .locator(".hc-tour .hc-title")
    .getByText("Team", { exact: true })
    .waitFor();
  await click("Next");
  await p.locator('[data-v="project-"].hc-highlight').waitFor();
  await shot("stock");
  await click("Pause");
  await click("Help Centre");
  await click("AI Help Assistant");
  await ask("नई लीड कैसे जोड़ें?");
  const reply = await p.locator(".hc-reply").last().innerText();
  console.log("Assistant", reply.slice(0, 230));
  assert.match(reply, /Pipeline/);
  assert.match(reply, /AI ·/);
  assert.match(reply, /[\u0900-\u097f]/);
  await shot("ai");
  await click("Show me");
  await p.locator('[data-v="lead-"].hc-highlight').waitFor();
  await click("+ Lead");
  await p.locator("dialog input.hc-highlight").waitFor();
  await click("Close guide");
  await click("Close");
  assert.equal(await p.locator(".hc-highlight").count(), 0);
  if (!live) {
    assert.equal(called, 1);
    offline = true;
    await click("Help Centre");
    await click("AI Help Assistant");
    await ask("site visit kaise schedule karu");
    assert.match(
      await p.locator(".hc-reply").last().innerText(),
      /Guide match · Schedule/,
    );
    await click("Close help");
    await p.setViewportSize({ width: 1360, height: 850 });
    await click("Help Centre");
    await click("Resume tour");
    for (let n = 0; n < 45; n++) {
      const panel = p.locator(".hc-tour");
      await panel.waitFor();
      assert.equal(await p.locator(".hc-highlight").count(), 1);
      const topic = await panel.locator(".hc-title").innerText();
      console.log(topic);
      if (await panel.getByText("Finish", { exact: true }).count()) {
        await click("Finish");
        break;
      }
      await panel.getByText("Next", { exact: true }).click();
      await p.waitForFunction(
        (t) =>
          document.querySelector(".hc-tour .hc-title")?.innerText &&
          document.querySelector(".hc-tour .hc-title").innerText !== t,
        topic,
        { timeout: 5000 },
      );
    }
    assert.equal(await p.locator(".hc-tour").count(), 0);
    await click("Help Centre");
    await click("Replay tour");
    await click("Skip tour");
    await p.evaluate(() => {
      s.owner = false;
      s.access = "Read only";
      render();
    });
    await click("Help Centre");
    await click("AI Help Assistant");
    await ask("lead kaise add karu");
    assert.equal(
      await p
        .locator(".hc-reply")
        .last()
        .getByText("Pipeline", { exact: true })
        .count(),
      0,
    );
  }
  assert.deepEqual(errors, []);
  console.log("Onboarding and assistant checks passed");
} finally {
  await browser.close();
  server.close();
}
