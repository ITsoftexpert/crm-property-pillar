import { app } from "./server.js";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const live = process.env.HELP_LOCAL_MODEL === "yes";
const { server } = app(
  ":memory:",
  Date.now,
  live
    ? {}
    : {
        helpInference: async () =>
          Response.json({
            message: {
              content: JSON.stringify({
                answer: "Verify the workspace and open Inventory.",
              }),
            },
          }),
      },
);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ args: ["--mute-audio"] });
const email = "voice-settings@example.test",
  password = randomUUID();
const errors = [];
try {
  const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    const synth = speechSynthesis;
    window.spoken = [];
    synth.speak = (u) =>
      window.spoken.push({ voice: u.voice.name, rate: u.rate, text: u.text });
    synth.cancel = () => {};
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const choose = (field, value) =>
    p.locator(".pv-sheet select[name=" + field + "]").selectOption(value);
  const last = () => p.evaluate(() => window.spoken.at(-1));
  await p.goto(url);
  await click("Register");
  for (const [key, val] of Object.entries({
    company: "Voice Lab",
    email,
    password,
  }))
    await p.locator("input[name=" + key + "]").fill(val);
  await p.getByRole("checkbox").check();
  await click("Create workspace →");
  await click("Configure tour voice");
  if (process.env.TEST_KOKORO === "yes") {
    assert.equal(
      await p.locator(".pv-sheet [name=speaker]").inputValue(),
      "kokoro:hf_beta",
    );
    await choose("speaker", "kokoro:hm_omega");
    await click("Use this voice for all three languages");
    await choose("listen", "hi");
    assert.equal(
      await p.locator(".pv-sheet [name=speaker]").inputValue(),
      "kokoro:hm_omega",
    );
  }
  // Exercise the device playback path explicitly before real AI playback checks.
  for (const lang of ["en", "hi"]) {
    await choose("listen", lang);
    await choose("speaker", "");
  }
  await choose("listen", "hindi");
  await choose("mic", "hi");
  await choose("rate", "1.15");
  await p.waitForFunction(
    () => document.querySelector('[name="speaker"]').options.length > 1,
  );
  await p.waitForFunction(() =>
    document.querySelector(
      ".pv-sheet select[name=speaker] > option:nth-of-type(2)",
    ),
  );
  await choose(
    "speaker",
    await p
      .locator(".pv-sheet select[name=speaker] > option")
      .nth(1)
      .getAttribute("value"),
  );
  if (process.env.HELP_SHOTS)
    await p.screenshot({ path: ".private/tour-settings.png" });
  await click("Preview voice");
  assert.match((await last()).text, /स्वागत/);
  await click("Save voice settings");
  await click("Start tour");
  await p.locator("#workspace.hc-highlight").waitFor();
  const hindi = await last();
  assert.match(hindi.text, /कंपनी/);
  assert(Math.abs(hindi.rate - 1.15) < 0.01);
  await click("Stop audio");
  await click("Replay");
  assert.equal((await last()).text, hindi.text);
  await click("Tour voice settings");
  await choose("listen", "hi");
  await click("Save voice settings");
  await p.locator(".pv-sheet").waitFor({ state: "detached" });
  assert.match((await last()).text, /वर्कस्पेस/);
  await click("Next");
  await p
    .locator(".hc-tour .hc-title")
    .getByText("Team", { exact: true })
    .waitFor();
  assert.match((await last()).text, /मेंबर्स/);
  await click("Tour voice settings");
  await choose("listen", "en");
  await p.locator(".pv-sheet input[name=automatic]").uncheck();
  await click("Save voice settings");
  await p.locator(".pv-sheet").waitFor({ state: "detached" });
  const before = await p.evaluate(() => spoken.length);
  await click("Next");
  await p.locator('[data-v="project-"].hc-highlight').waitFor();
  assert.equal(await p.evaluate(() => spoken.length), before);
  await click("Replay");
  assert.match((await last()).text, /Inventory/);
  await click("AI explain");
  await p
    .locator(".hc-tourAudio")
    .getByText("Overview", { exact: true })
    .waitFor({ timeout: 30000 });
  assert.equal(
    (await last()).text,
    await p.locator(".hc-tour .hc-copy").innerText(),
  );
  assert.equal(await p.locator(".hc-highlight").count(), 1);
  console.log("AI detail", (await last()).text.slice(0, 160));
  await click("Pause");
  await click("Help Centre");
  await click("AI Help Assistant");
  assert.equal(await p.locator(".hc-language").inputValue(), "en");
  await click("Assistant voice settings");
  await choose("listen", "hindi");
  await click("Save voice settings");
  await p.locator(".pv-sheet").waitFor({ state: "detached" });
  assert.equal(await p.locator(".hc-language").inputValue(), "hindi");
  const q = await browser.newPage();
  await q.goto(url);
  await q.locator("input[name=email]").fill(email);
  await q.locator("input[name=password]").fill(password);
  await q.getByRole("button", { name: "Sign in →" }).click();
  await q.getByRole("button", { name: "Voice settings", exact: true }).click();
  assert.equal(
    await q.locator(".pv-sheet [name=listen]").inputValue(),
    "hindi",
  );
  assert.equal(await q.locator(".pv-sheet [name=mic]").inputValue(), "hi");
  assert.equal(
    await q.locator(".pv-sheet [name=speaker]").inputValue(),
    hindi.voice,
  );
  assert.equal(
    await q.locator(".pv-sheet [name=automatic]").isChecked(),
    false,
  );
  if (process.env.TEST_KOKORO === "yes") {
    let count = 0;
    q.on("request", (r) => {
      if (r.url().endsWith("/api/speak")) count++;
    });
    await q.evaluate(() => {
      window.started = 0;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = async function () {
        await play.call(this);
        if (this.src.startsWith("data:audio/wav")) window.started++;
      };
    });
    const speaker = q.locator(".pv-sheet [name=speaker]");
    const mute = q.locator(".pv-sheet [name=muted]");
    for (const [lang, id] of [
      ["en", "af_heart"],
      ["hindi", "hm_omega"],
      ["hi", "hf_alpha"],
    ]) {
      await q.locator(".pv-sheet [name=listen]").selectOption(lang);
      await speaker.selectOption("kokoro:" + id);
      const before = await q.evaluate(() => started);
      await q.getByText("Preview voice", { exact: true }).click();
      await q.waitForFunction((n) => started > n, before, { timeout: 45000 });
      await q.getByText("Stop preview", { exact: true }).click();
    }
    if (process.env.TEST_INDIC === "yes") {
      for (const lang of ["en", "hi", "hindi"]) {
        await q.locator(".pv-sheet [name=listen]").selectOption(lang);
        for (const id of ["indic:male", "indic:female"]) {
          await speaker.selectOption(id);
          const before = await q.evaluate(() => started);
          await q.getByText("Preview voice", { exact: true }).click();
          await q.waitForFunction((n) => started > n, before, {
            timeout: 10000,
          });
          await q.getByText("Stop preview", { exact: true }).click();
        }
      }
      await q
        .getByText("Use this voice for all three languages", { exact: true })
        .click();
      console.log("Six Indic Parler sample playbacks verified");
    }
    await mute.check();
    assert.ok(await q.getByText("Preview voice", { exact: true }).isDisabled());
    await q.getByText("Save voice settings", { exact: true }).click();
    await q.locator(".pv-sheet").waitFor({ state: "detached" });
    await q.reload();
    await q
      .getByRole("button", { name: "Voice settings", exact: true })
      .click();
    assert.equal(
      await speaker.inputValue(),
      process.env.TEST_INDIC === "yes" ? "indic:female" : "kokoro:hf_alpha",
    );
    assert.ok(await mute.isChecked());
    assert.match(
      await q.evaluate(
        () => new Promise((done) => PillarVoice.speak("Muted", "hi", done)),
      ),
      /muted/,
    );
    assert.equal(count, process.env.TEST_INDIC === "yes" ? 9 : 3);
    console.log(
      "Three real AI audio previews played. Mute persisted and prevented generation.",
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Hindi, Hinglish, English, preview, speaker choice, replay, mute and cross-device preferences passed",
  );
} finally {
  await browser.close();
  server.close();
}
