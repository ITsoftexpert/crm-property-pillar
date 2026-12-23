import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { hasIndic, indicVoice } from "./indic.js";
const dir = fileURLToPath(new URL(".", import.meta.url));
const root = process.env.PILLAR_INDIC_ROOT || dir;
const profiles = { "indic:female": "Divya", "indic:male": "Rohit" };
const phrases = new Map();
export function prompt(id, key) {
  if (!indicVoice(id) || !/^[a-z]+$/.test(key)) throw Error("Invalid prompt");
  const name = profiles[id] + "-" + key;
  if (!phrases.has(name))
    phrases.set(name, readFileSync(dir + "call-prompts/" + name + ".wav"));
  return phrases.get(name);
}
export const liveInstalled = () =>
  process.platform === "darwin" &&
  process.arch === "arm64" &&
  hasIndic() &&
  existsSync(root + "/.private/indic/.live-mlx-ready") &&
  Object.values(profiles).every((v) =>
    "hello ask keys record team stop options visit rooms budget none hold"
      .split(" ")
      .every((k) => existsSync(dir + "call-prompts/" + v + "-" + k + ".wav")),
  );
function join(parts) {
  if (!parts.length) throw Error("Empty audio");
  const out = Buffer.concat(parts.map((p, i) => (i ? p.subarray(44) : p)));
  out.writeUInt32LE(out.length - 8, 4);
  out.writeUInt32LE(out.length - 44, 40);
  return out;
}
export function welcome(speaker, record = false) {
  return join(
    ["hello", ...(record ? ["record"] : []), "ask", "keys"].map((k) =>
      prompt(speaker, k),
    ),
  );
}
// Single GPU worker. Live turns take priority over speculative inventory jobs.
let child, job, idle;
const queue = [];
function pump() {
  if (job || !queue.length) return;
  clearTimeout(idle);
  if (!child) {
    const p = (child = spawn(
      root + "/.private/indic-env/bin/python",
      ["-I", "-B", dir + "live_indic.py"],
      { stdio: ["pipe", "pipe", "ignore"] },
    ));
    const fail = () => {
      if (child !== p) return;
      child = null;
      p.kill();
      finish(null);
    };
    p.once("error", fail);
    p.once("exit", fail);
    p.stdin.on("error", fail);
    createInterface({ input: p.stdout }).on("line", (line) => {
      if (child === p) finish(Buffer.from(line, "base64"));
    });
  }
  job = queue.shift();
  child.ref();
  child.stdin.ref();
  child.stdout.ref();
  job.timeout = setTimeout(
    () => {
      child.kill("SIGKILL");
    },
    job.background ? 45000 : 12000,
  );
  child.stdin.write(JSON.stringify(job.data) + "\n");
}
function finish(buf) {
  if (!job) return;
  clearTimeout(job.timeout);
  if (
    buf?.toString("ascii", 0, 4) === "RIFF" &&
    buf.length > 44 &&
    buf.readUInt32LE(24) === 8000
  )
    job.resolve(buf);
  else job.reject(Error("Local speech unavailable"));
  job = null;
  if (child) {
    const p = child;
    p.unref();
    p.stdin.unref();
    p.stdout.unref();
    idle = setTimeout(() => {
      if (child === p && !job) {
        child = null;
        p.kill();
      }
    }, 300000);
    idle.unref();
  }
  pump();
}
const numbers =
  "शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सतासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे".split(
    " ",
  );
const units = ["", "हज़ार", "लाख", "करोड़"];
function money(_, n) {
  const [whole, decimal] = n.replaceAll(",", "").split(".");
  let value = Number(whole);
  const parts = [];
  for (let i = 3; i >= 0; i--) {
    const size = [1, 1000, 100000, 10000000][i];
    const count = Math.floor(value / size);
    value %= size;
    if (count) parts.push(((numbers[count] || count) + " " + units[i]).trim());
  }
  return (
    (parts.join(" ") || "शून्य") +
    " रुपये" +
    (decimal ? " " + decimal.padEnd(2, "0") + " पैसे" : "")
  );
}
export function spoken(line) {
  return line
    .replace(/₹([0-9][0-9,]*(?:\.\d{1,2})?)/g, money)
    .replace(/ · /g, ", ")
    .replace(
      /(\d+)\s*BHK\b/gi,
      (_, n) => (["", "एक", "दो", "तीन", "चार", "पाँच"][n] || n) + " बी एच के",
    )
    .replace(
      /\b([a-z])-([0-9]+)\b/gi,
      (_, a, n) =>
        a +
        " " +
        [...n]
          .map(
            (d) => "ज़ीरो वन टू थ्री फोर फाइव सिक्स सेवन एट नाइन".split(" ")[d],
          )
          .join(" "),
    )
    .trim();
}
function render(id, line, background) {
  const text = spoken(line);
  return new Promise((resolve, reject) => {
    if (!indicVoice(id) || !text || text.length > 160 || queue.length >= 6)
      return reject(Error("Speech capacity"));
    const item = {
      resolve,
      reject,
      background,
      data: { voice: profiles[id], text },
    };
    if (background) queue.push(item);
    else queue.unshift(item);
    pump();
  });
}
const cache = new Map();
const key = (r, line) => JSON.stringify([r.ref, r.speaker, line]);
// Only split a formatted CRM inventory row. The price must never be part
// of the description key, so a changed amount can render during playback.
function fragments(line) {
  const match = line.match(/^(.+ · .+ · .+) · (₹[\d,]+(?:\.\d{1,2})?)$/u);
  return match ? [match[1] + "।", "कीमत " + match[2] + "।"] : [line];
}
function remember(r, line, wav) {
  const k = key(r, line);
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  cache.set(k, wav);
  setTimeout(() => {
    if (cache.get(k) === wav) cache.delete(k);
  }, 600000).unref();
}
export async function prime(r, rows) {
  if (!liveInstalled()) throw Error("Local phone model missing");
  if (!rows.length && !child) await render(r.speaker, "नमस्ते।", true);
  for (const a of rows) {
    const line = [
      a.name,
      a.label,
      a.layout,
      "₹" + (a.price / 100).toLocaleString("en-IN"),
    ].join(" · ");
    for (const part of fragments(line)) {
      if (!cache.has(key(r, part)))
        remember(r, part, await render(r.speaker, part, true));
    }
  }
}
const fixed = new Map([
  ["Abhi available options", "options"],
  ["Aapka budget kya hai?", "budget"],
  ["Kitne BHK chahiye?", "rooms"],
  ["साइट देखने का टाइम जानने के लिए, साइट विज़िट बोलिए।", "visit"],
  [
    "Matching unit nahi hai. Kaunsa project, BHK ya budget check karun?",
    "none",
  ],
  [
    "Matching unit available nahi hai. Dusra project, budget ya BHK batayein.",
    "none",
  ],
]);
export function phoneReply(r, message, onPrefix) {
  if (r.status === "Stopped" || r.status === "Handoff")
    return prompt(r.speaker, r.status === "Stopped" ? "stop" : "team");
  const parts = message
    .split("\n")
    .filter(Boolean)
    .flatMap(fragments)
    .map((line) =>
      fixed.has(line)
        ? prompt(r.speaker, fixed.get(line))
        : cache.get(key(r, line)) || line,
    );
  if (parts.every(Buffer.isBuffer)) return join(parts);
  const first = parts.findIndex((x) => typeof x === "string");
  if (first > 0 && onPrefix) onPrefix(join(parts.splice(0, first)));
  return (async () => {
    const deadline = Date.now() + 8000;
    for (let i = 0; i < parts.length; i++) {
      if (typeof parts[i] !== "string") continue;
      if (r.ref && Date.now() > deadline) throw Error("Turn expired");
      const line = parts[i];
      parts[i] = await render(r.speaker, line, false);
      if (r.ref) remember(r, line, parts[i]);
    }
    return join(parts);
  })();
}
