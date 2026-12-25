import { app } from "./server.js";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { previewDelivery } from "./verification.js";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const dir = mkdtempSync(join(tmpdir(), "signup-"));
const file = join(dir, "preview.txt");
const { server } = app(":memory:", Date.now, {
  signupDelivery: previewDelivery(file),
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch();
try {
  const errors = [];
  for (const width of [375, 1360]) {
    const p = await browser.newPage({ viewport: { width, height: 800 } });
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(5000);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const fill = (name, value) =>
      p.locator("input[name=" + name + "]").fill(value);
    await p.goto("http://127.0.0.1:" + server.address().port);
    await click("Register");
    await fill("company", "Test Homes");
    await fill("email", width + "@example.test");
    await fill("phone", width === 375 ? "+919876543210" : "+919876543211");
    await fill("password", randomUUID());
    await p.getByRole("checkbox").check();
    await click("Create workspace →");
    for (const channel of ["Email", "WhatsApp"]) {
      await p.getByLabel(channel + " code", { exact: true }).waitFor();
      assert.equal(
        (await p.context().cookies()).some((c) => c.name === "sid"),
        false,
      );
      assert(await p.locator("[data-repeat]").isDisabled());
      const message = readFileSync(file, "utf8");
      assert(message.includes(channel + " test code"));
      const code = message.match(/\b\d{8}\b/)[0];
      assert(!(await p.content()).includes(code));
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
      await fill("code", code);
      await click(
        channel === "Email" ? "Verify email" : "Verify WhatsApp & continue",
      );
    }
    await p.locator("aside nav").waitFor();
    await p.locator(".hc-intro").waitFor();
    await click("Skip");
    assert.match(readFileSync(file, "utf8"), /Welcome to/);
    await click("Security");
    await p.getByText(/Account registered/).waitFor();
    await p.getByText(/Welcome message · accepted/).waitFor();
    await p.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Mobile and desktop signup, two OTPs, session gate, private preview, welcome and Security passed",
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
