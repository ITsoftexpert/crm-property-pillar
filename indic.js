import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const root = process.env.PILLAR_INDIC_ROOT || dir;
const location = root + "/.private/indic/";
const python = root + "/.private/indic-env/bin/python";
const assets = [
  "tokenizer.json",
  "description.json",
  "dac.onnx",
  ...["text_encoder", "decoder_model", "decoder_with_past_model"].flatMap(
    (x) => [x + "_fp16.onnx", x + "_fp16.onnx.data"],
  ),
];
export const hasIndic = () =>
  existsSync(python) && assets.every((x) => existsSync(location + x));
const profiles = {
  "indic:female": { hi: "Divya", hindi: "Divya", en: "Mary" },
  "indic:male": { hi: "Rohit", hindi: "Rohit", en: "Thoma" },
};
export const indicVoice = (id) =>
  typeof id === "string" && Object.hasOwn(profiles, id);
const samples = {
  hi: "आपको फ्लैट पसंद आया? चलिए, साइट विज़िट प्लान करते हैं।",
  hindi: "नमस्ते। क्या आप कल घर देखने आना चाहेंगे?",
  en: "Hello! Would you like to visit the property tomorrow?",
};
const fail = (message, status = 503) =>
  Object.assign(new Error(message), { status });
let running = false;
export async function studioSpeech(
  id,
  lang,
  text,
  { sample = false, signal } = {},
) {
  if (!indicVoice(id) || !Object.hasOwn(samples, lang) || !hasIndic())
    throw fail("Indic Parler is unavailable. Select a Kokoro speaker.");
  if (sample) {
    const path =
      location + "examples/" + lang + "-" + id.slice(6) + "-Indic.wav";
    if (existsSync(path)) return readFileSync(path);
    text = samples[lang];
  }
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 240 ||
    !/[\p{L}\p{N}]/u.test(text)
  )
    throw fail("Select a shorter narration.", 400);
  if (running)
    throw fail(
      "Indic Parler is busy. Try again or select Kokoro for faster playback.",
      429,
    );
  running = true;
  try {
    const wav = await new Promise((resolve, reject) => {
      const child = execFile(
        python,
        ["-I", dir + "indic_worker.py"],
        {
          cwd: dir,
          signal,
          timeout: 180000,
          maxBuffer: 2400000,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            PILLAR_INDIC_ROOT: root,
            PYTHONUTF8: "1",
            OMP_NUM_THREADS: "3",
          },
        },
        (err, out) => {
          if (err || !out.startsWith("UklG"))
            return reject(
              fail(
                "Speech could not be completed. Try a shorter script or Kokoro.",
              ),
            );
          resolve(Buffer.from(out.trim(), "base64"));
        },
      );
      child.stdin.on("error", () => {});
      child.stdin.end(
        JSON.stringify({ voice: profiles[id][lang], text }) + "\n",
      );
    });
    return wav;
  } finally {
    running = false;
  }
}
