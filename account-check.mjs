import { app } from "./server.js";
import { once } from "node:events";
import { randomBytes, randomUUID } from "node:crypto";
import { Secret, TOTP } from "otpauth";
import assert from "node:assert/strict";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const { server } = app(":memory:", Date.now, {
  mfaKey: randomBytes(32),
  gateways: {
    providers: ["stripe", "razorpay"],
    create: async () => {
      throw Error("no provider calls");
    },
  },
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const fill = (name, value) =>
    p.locator('input[name="' + name + '"]').fill(value);
  const password = randomUUID();
  await p.goto("http://127.0.0.1:" + server.address().port);
  await click("Register");
  await fill("company", "Newco");
  await fill("email", "new@example.test");
  await fill("password", password);
  await click("Create workspace →");
  await click("Security");
  await fill("password", password);
  await click("Set up authenticator");
  const secret = await p.locator("#factor code").textContent();
  const otp = new TOTP({ secret: Secret.fromBase32(secret) });
  await fill("code", otp.generate());
  await click("Verify and enable");
  await p.getByText("Save your recovery codes").waitFor();
  const recovery = await p.locator("code").first().textContent();
  await click("I saved my codes");
  await click("Sign out");
  await fill("email", "new@example.test");
  await fill("password", password);
  await click("Sign in →");
  await fill("otp", recovery);
  await click("Verify authenticator");
  await click("Plans");
  await p.getByText("AI WALLET", { exact: true }).waitFor();
  assert.equal(
    await p.getByRole("button", { name: "Stripe", exact: true }).count(),
    4,
  );
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({ path: ".private/wallet19.png" });
  assert.deepEqual(errors, []);
  console.log("Mobile MFA enrolment, recovery login and wallet UI passed");
} finally {
  await browser.close();
  server.close();
}
