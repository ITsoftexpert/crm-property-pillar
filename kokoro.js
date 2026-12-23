import { liveInstalled, welcome, phoneReply } from "./live-indic.js";
import { indicVoice, studioSpeech } from "./indic.js";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";

const dir = fileURLToPath(new URL(".", import.meta.url));
const root = process.env.PILLAR_KOKORO_ROOT
  ? process.env.PILLAR_KOKORO_ROOT + "/"
  : dir;
const python = root + ".private/kokoro-env/bin/python";
export const installed = () =>
  [
    python,
    root + ".private/kokoro/kokoro-v1.0.onnx",
    root + ".private/kokoro/voices-v1.0.bin",
  ].every((f) => existsSync(f));
const voices = {
  en: ["af_heart", "af_bella", "am_michael", "am_echo"],
  hindi: ["hf_alpha", "hf_beta", "hm_omega", "hm_psi"],
};
const failure = (message, status = 503) =>
  Object.assign(new Error(message), { status });
const unavailable = () =>
  failure("AI voice unavailable. Select a device voice in Voice settings.");
let child, job, idle;
const queue = [];
function pump() {
  if (job) return;
  clearTimeout(idle);
  if (!queue.length) {
    child?.unref();
    child?.stdout.unref?.();
    child?.stdin.unref?.();
    idle = setTimeout(() => {
      child?.stdin.end();
      child = null;
    }, 90000);
    idle.unref();
    return;
  }
  job = queue.shift();
  child?.ref();
  child?.stdout.ref?.();
  child?.stdin.ref?.();
  if (!child) {
    const proc = (child = spawn(python, ["-I", dir + "kokoro_worker.py"], {
      cwd: dir,
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PILLAR_KOKORO_ROOT: root,
        OMP_NUM_THREADS: "2",
        PYTHONUTF8: "1",
      },
    }));
    const crash = () => {
      if (child !== proc) return;
      child = null;
      proc.kill();
      finish();
    };
    proc.once("error", crash);
    proc.once("exit", crash);
    proc.stdin.on("error", crash);
    createInterface({ input: proc.stdout }).on("line", (line) => {
      if (proc === child) finish(line);
    });
    job.timer = setTimeout(crash, 45000);
  } else {
    const proc = child;
    job.timer = setTimeout(() => proc.kill(), 30000);
  }
  child.stdin.write(job.input + "\n");
}
function finish(wav) {
  if (!job) return;
  clearTimeout(job.timer);
  if (wav?.startsWith("UklG")) job.resolve({ wav });
  else job.reject(unavailable());
  job = null;
  pump();
}
const rates = new Map();
export function narrate(uid, { lang, voice, text, sample, phone }, signal) {
  if (
    !["en", "hi", "hindi"].includes(lang) ||
    !(
      indicVoice(voice) ||
      voices[lang === "en" ? "en" : "hindi"].includes(voice) ||
      (lang === "en" && voices.hindi.includes(voice))
    ) ||
    typeof text !== "string" ||
    text.length > 240 ||
    !/[\p{L}\p{N}]/u.test(text)
  )
    throw failure("Check the speech language, voice and text.", 400);
  if (!indicVoice(voice) && !installed()) throw unavailable();
  const now = Date.now();
  for (const [id, r] of rates) if (r.until <= now) rates.delete(id);
  const r = rates.get(uid) || { until: now + 60000, count: 0 };
  if (
    queue.length >= 5 ||
    rates.size >= 2000 ||
    ++r.count > 45 ||
    queue.some((x) => x.uid === uid)
  )
    throw failure("Voice service busy. Please retry shortly.", 429);
  rates.set(uid, r);
  if (phone === true && indicVoice(voice) && lang !== "en" && liveInstalled()) {
    if (sample === true)
      return Promise.resolve({ wav: welcome(voice).toString("base64") });
    if (r.count > 8)
      throw failure("Voice service busy. Please retry shortly.", 429);
    return Promise.resolve(phoneReply({ speaker: voice }, text))
      .then((buf) => ({ wav: buf.toString("base64") }))
      .catch(() => {
        throw unavailable();
      });
  }
  if (indicVoice(voice))
    return studioSpeech(voice, lang, text, {
      sample: sample === true,
      signal,
    }).then((buf) => ({ wav: buf.toString("base64") }));
  return new Promise((resolve, reject) => {
    queue.push({
      uid,
      resolve,
      reject,
      input: JSON.stringify({ lang, voice, text }),
    });
    pump();
  });
}

// Only trusted CRM jobs can request telephony audio or bypass preview quotas.
export function validSpeaker(id) {
  return voices.hindi.includes(id) && installed();
}
export async function produceSpeech(voice, lang, text, phone = false) {
  if (
    !validSpeaker(voice) ||
    !["hi", "hindi", "en"].includes(lang) ||
    !text.trim() ||
    text.length > 1400
  )
    throw unavailable();
  const parts = [];
  let rest = text.trim();
  while (rest) {
    let n = rest.length;
    if (n > 218) {
      const part = rest.slice(0, 218);
      n =
        Math.max(...[". ", "। ", "! ", "? "].map((c) => part.lastIndexOf(c))) +
        1;
      if (n < 70) n = part.lastIndexOf(" ");
      if (n < 1) n = 218;
    }
    const chunk = rest.slice(0, n);
    rest = rest.slice(n).trim();
    if (!/[\p{L}\p{N}]/u.test(chunk)) continue;
    if (queue.length >= 8) throw unavailable();
    const { wav } = await new Promise((resolve, reject) => {
      queue[phone ? "unshift" : "push"]({
        resolve,
        reject,
        input: JSON.stringify({ lang, voice, text: chunk, phone }),
      });
      pump();
    });
    parts.push(Buffer.from(wav, "base64"));
  }
  if (!parts.length) throw unavailable();
  const clip = Buffer.concat(parts.map((p, i) => (i ? p.subarray(44) : p)));
  clip.writeUInt32LE(clip.length - 8, 4);
  clip.writeUInt32LE(clip.length - 44, 40);
  return clip;
}
