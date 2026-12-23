import { app } from "./server.js";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const audio = process.env.HELP_TEST_WAV;
const args = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  "--mute-audio",
];
if (audio)
  args.push("--use-file-for-fake-audio-capture=" + resolve(audio) + "%noloop");
const { server } = app(":memory:", Date.now, {
  transcribe: audio
    ? undefined
    : async (kind, buf) => {
        assert.equal(kind, "helpvoice");
        assert(buf.length > 50);
        return "How do I schedule a site visit?";
      },
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({ args });
const url = "http://127.0.0.1:" + server.address().port;
const email = "tour-sync@example.test",
  password = randomUUID();
const errors = [];
try {
  const phone = await browser.newPage({
      viewport: { width: 375, height: 812 },
    }),
    desktop = await browser.newPage({ viewport: { width: 1280, height: 790 } });
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  const login = async (p, signup = false) => {
    p.setDefaultTimeout(7500);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    if (signup) {
      await click(p, "Register");
      await p.locator("input[name=company]").fill("Fixture");
      await p.getByRole("checkbox").check();
    }
    await p.locator("input[name=email]").fill(email);
    await p.locator("input[name=password]").fill(password);
    await click(p, signup ? "Create workspace →" : "Sign in →");
    await p.locator("aside nav").waitFor();
  };
  await login(phone, true);
  // The remaining playback assertions instrument the browser speech API.
  await click(phone, "Configure tour voice");
  await phone.locator(".pv-sheet [name=speaker]").selectOption("");
  await click(phone, "Save voice settings");
  await phone.locator(".pv-sheet").waitFor({ state: "detached" });
  await phone.evaluate(() =>
    localStorage.setItem(
      "pillar.tour.1." + s.u.id + "." + s.u.firm,
      JSON.stringify(["Overview", null]),
    ),
  );
  await phone.reload();
  await phone.waitForFunction(
    () =>
      document.querySelector("aside nav") &&
      !localStorage.getItem("pillar.tour.1." + s.u.id + "." + s.u.firm),
  );
  await login(desktop);
  assert.equal(
    await desktop.evaluate(() => s.u.tour.step),
    JSON.stringify(["Overview", null]),
  );
  await click(phone, "Help Centre");
  await click(phone, "Resume tour");
  await click(phone, "Next");
  await phone
    .locator(".hc-tour .hc-title")
    .getByText("Team", { exact: true })
    .waitFor();
  await phone.getByText("Saved to account", { exact: true }).waitFor();
  await click(phone, "Pause");
  await click(desktop, "Help Centre");
  await click(desktop, "Resume tour");
  await desktop
    .locator(".hc-tour .hc-title")
    .getByText("Team", { exact: true })
    .waitFor();
  await click(desktop, "Next");
  await desktop
    .locator(".hc-tour .hc-title")
    .getByText("Inventory", { exact: true })
    .waitFor();
  await desktop.getByText("Saved to account", { exact: true }).waitFor();
  await click(desktop, "Pause");
  await phone.evaluate(() => localStorage.clear());
  await phone.reload();
  await click(phone, "Help Centre");
  await click(phone, "Resume tour");
  await phone
    .locator(".hc-tour .hc-title")
    .getByText("Inventory", { exact: true })
    .waitFor();
  await click(phone, "Skip tour");
  await phone.getByText("Saved to account", { exact: true }).waitFor();
  await click(desktop, "Help Centre");
  await desktop.getByRole("button", { name: "Replay tour" }).waitFor();
  await click(phone, "Help Centre");
  await click(phone, "AI Help Assistant");
  await phone.evaluate(() => {
    window.playback = [];
    const synth = window.speechSynthesis;
    const voices = synth.getVoices();
    if (!voices.some((x) => x.lang.startsWith("en") && x.localService)) {
      class Utter {
        constructor(text) {
          this.text = text;
        }
      }
      window.SpeechSynthesisUtterance = Utter;
      synth.getVoices = () => [{ lang: "en-IN", localService: true }];
    }
    synth.speak = (u) => window.playback.push(u.text);
    synth.cancel = () => window.playback.push("stop");
  });
  await click(phone, "Record question");
  await phone.getByRole("button", { name: "Stop recording" }).waitFor();
  await phone.waitForTimeout(audio ? 3800 : 1100);
  if (await phone.getByRole("button", { name: "Stop recording" }).count())
    await click(phone, "Stop recording");
  const draft = phone.locator(".hc-question");
  await phone.waitForFunction(
    () =>
      document.querySelector(".hc-question").value.length ||
      !document.querySelector(".hc-question").readOnly,
    null,
    { timeout: 65000 },
  );
  const result = await draft.inputValue();
  console.log(
    "Transcript",
    result,
    await phone.locator(".hc-voiceStatus").innerText(),
  );
  assert.match(result, /visit/i);
  assert.equal(await phone.locator(".hc-questionBubble").count(), 0);
  await draft.fill("How can I schedule a site visit?");
  await click(phone, "Ask AI");
  await phone
    .locator(".hc-reply")
    .getByText("Site visits", { exact: true })
    .waitFor();
  if (process.env.HELP_SHOTS)
    await phone.screenshot({ path: ".private/help-voice.png" });
  await click(phone, "Listen");
  await click(phone, "Stop");
  const spoken = await phone.evaluate(() => window.playback);
  assert.match(spoken[0], /visit/i);
  assert.equal(spoken[1], "stop");
  await click(phone, "Record question");
  await phone.getByRole("button", { name: "Stop recording" }).waitFor();
  await click(phone, "Cancel recording");
  await phone.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new Error("Denied");
    };
  });
  await click(phone, "Record question");
  await phone.getByText(/Mic unavailable/).waitFor();
  assert(await draft.isEditable());
  assert(
    await phone.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Cross-device resume, replay, voice review, playback controls, cancellation and denied permission passed",
  );
} finally {
  await browser.close();
  server.close();
}
