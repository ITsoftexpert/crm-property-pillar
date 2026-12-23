import { stat } from "node:fs/promises";
import { app } from "./server.js";
import { gateways } from "./providers.js";
import Stripe from "stripe";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const stripe = new Stripe("sk_test_fixture");
const config = { stripe: { key: "sk_test_fixture", webhook: "whsec_test" } };
const gateway = gateways(config, "https://crm.example.test", (x) => assert(x));
let order;
const { server, createAdmin, managerTick } = app(":memory:", Date.now, {
  mfaKey: randomBytes(32),
  billing: {
    modulePricing: {
      annualPercent: 12,
      prices: { service_video: { AED: 1299 } },
    },
  },
  writeCreative: async () => ({
    headline: "A closer look",
    caption: "Explore the project with a guided visit from our team.",
    cta: "Plan a visit",
    theme: "Jade",
    engine: "Fixture",
  }),
  gateways: {
    ...gateway,
    create: async (o) => {
      order = o;
      return { remote: "cs_fixture", url: "https://checkout.stripe.com/test" };
    },
  },
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 390, height: 844 } }),
  emp = await browser.newPage({ viewport: { width: 390, height: 844 } }),
  admin = await browser.newPage(),
  errors = [];
for (const page of [p, admin, emp]) {
  page.setDefaultTimeout(5500);
  page.on("pageerror", (e) => errors.push(e.message));
}
const call = async (page, name, data = {}) => {
  const r = await page.request.post(origin + "/api/" + name, {
    headers: { origin },
    data,
  });
  assert(r.ok(), await r.text());
  return r.json();
};
const button = (page, name) => page.getByRole("button", { name, exact: true });
try {
  const password = "phase23-fixture-owner";
  await createAdmin("admin@example.test", password);
  await call(admin, "login", { email: "admin@example.test", password });
  await call(p, "signup", {
    email: "owner@example.test",
    company: "Acme",
    password,
  });
  const email = "team@example.test";
  await call(emp, "signup", { email, password, company: "Studio" });
  const uid = (await call(emp, "state")).u.id;
  admin.on("dialog", (d) => d.accept());
  p.on("dialog", (d) => d.accept());
  await admin.goto(origin);
  await button(admin, "Agency tasks").click();
  await admin.locator("[name=uid]").fill(String(uid));
  await admin.locator("[name=email]").fill(email);
  await admin.locator("[name=skill]").selectOption("service_video");
  await button(admin, "Save employee").click();
  await button(admin, "Remove access").waitFor();
  await p.goto(origin);
  await button(p, "Packages").click();
  await p.locator('[value="service_social"]').check();
  await p.locator('[value="service_seo"]').check();
  await p.locator('[value="service_video"]').check();
  await p.locator("[name=currency]").selectOption("AED");
  await p.locator("[name=cycle]").selectOption("Annual");
  await button(p, "Save estimate").click();
  await button(p, "Continue with Stripe").waitFor();
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "mobile overflow",
  );
  const { f, quote } = await call(p, "state");
  assert.equal(quote.currency, "AED");
  assert.equal(quote.keys.length, 3);
  assert.equal(quote.base, (1299 + 899 + 1199) * 12 * 100);
  assert.equal(quote.annual, Math.round(quote.base * 0.12));
  await call(p, "checkout", {
    workspace: f.id,
    op: "package",
    provider: "stripe",
    amount: quote.total,
    quote,
  });
  const payload = JSON.stringify({
    id: "test1",
    livemode: false,
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_fixture",
        mode: "payment",
        payment_status: "paid",
        amount_total: quote.total,
        currency: "aed",
        payment_intent: "payment",
        metadata: { order: order.ref },
      },
    },
  });
  const paid = await p.request.post(origin + "/billing/stripe", {
    data: payload,
    headers: {
      "stripe-signature": stripe.webhooks.generateTestHeaderString({
        payload,
        secret: config.stripe.webhook,
      }),
    },
  });
  assert(paid.ok());
  await p.goto(origin + "/configure");
  await button(p, "Receipt PDF").waitFor();
  const [dl] = await Promise.all([
    p.waitForEvent("download"),
    button(p, "Receipt PDF").click(),
  ]);
  assert.match(dl.suggestedFilename(), /pdf$/i);
  assert.equal(await button(p, "AI Sales").count(), 0);
  await button(p, "Open Growth Hub").click();
  await button(p, "Brief & assets").click();
  await p.locator("[name=goal]").fill("More visits");
  await p.locator("[name=audience]").fill("Local buyers");
  await p.locator("[name=access]").fill("Pending");
  await button(p, "Save brief").click();
  await p
    .getByText(/Updated /)
    .first()
    .waitFor();
  await button(p, "AI Agency Manager").click();
  await button(p, "Enable automation").click();
  await button(p, "Pause automation").waitFor();
  for (let i = 0; i < 3; i++) await managerTick();
  await button(p, "Refresh production").click();
  await p.getByText("Checks passed", { exact: true }).first().waitFor();
  const [report] = await Promise.all([
    p.waitForEvent("download"),
    button(p, "Download report PDF").click(),
  ]);
  assert((await stat(await report.path())).size > 500);
  await admin.goto(origin);
  await button(admin, "Agency tasks").click();
  const [poster] = await Promise.all([
    admin.waitForEvent("download", { timeout: 25000 }),
    button(admin, "Save poster PNG").click(),
  ]);
  assert((await stat(await poster.path())).size > 5000);
  await admin
    .getByText(/More visits/)
    .first()
    .waitFor({ state: "attached" });
  await emp.goto(origin);
  await button(emp, "My assignments").click();
  const [reel] = await Promise.all([
    emp.waitForEvent("download", { timeout: 25000 }),
    button(emp, "Render video").click(),
  ]);
  const bytes = (await stat(await reel.path())).size;
  assert(bytes > 20000);
  const decoder = await browser.newPage();
  await decoder.setContent('<input type="file">');
  await decoder.locator("input").setInputFiles(await reel.path());
  const media = await decoder.evaluate(async () => {
    const v = document.createElement("video");
    v.muted = true;
    v.src = URL.createObjectURL(document.querySelector("input").files[0]);
    await v.play();
    await new Promise((r) => setTimeout(r, 450));
    return [
      v.videoWidth,
      v.videoHeight,
      v.currentTime,
      Number.isFinite(v.duration) ? v.duration : null,
    ];
  });
  assert.equal(media[0], 1080);
  assert.equal(media[1], 1920);
  assert(media[2] > 0);
  if (media[3] !== null) assert(media[3] > 10 && media[3] < 15);
  console.log("Playback", media);
  await decoder.close();
  console.log(
    "Report, poster and reel passed",
    reel.suggestedFilename(),
    bytes,
  );
  await button(emp, "Start task").click();
  await emp.locator("[name=note]").fill("First cut");
  await button(emp, "Submit for approval").click();
  await emp
    .locator(".work24")
    .getByText("Client review", { exact: true })
    .waitFor();
  await button(p, "Deliveries").click();
  await p.locator("[name=note]").fill("Add subtitles");
  await button(p, "Request changes").click();
  await p.getByText(/Changes requested/).waitFor();
  await button(emp, "Refresh queue").click();
  await emp.locator("[name=note]").fill("Added subtitles");
  await button(emp, "Submit for approval").click();
  await emp
    .locator(".work24")
    .getByText("Client review", { exact: true })
    .waitFor();
  await button(p, "Refresh deliveries").click();
  await button(p, "Approve delivery").click();
  await p.locator(".work24").getByText("Done", { exact: true }).waitFor();
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "client overflow",
  );
  await button(p, "Packages").click();
  await p.locator(".pkg23").getByText(/Done/).first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Mobile package, signed checkout fixture, PDF, activated modules, agency brief and delivery status passed",
  );
} catch (e) {
  console.error(
    errors,
    (await emp.locator("body").innerText()).slice(-240),
    (await p.locator("body").innerText()).slice(-320),
    (await admin.locator("body").innerText()).slice(-200),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
}
