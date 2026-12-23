import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
let busy = false;
export async function cut38({ bytes, start, duration }, check) {
  start = Number(start);
  duration = Number(duration);
  check(
    typeof bytes === "string" &&
      bytes.length <= 11184812 &&
      Number.isFinite(start) &&
      start >= 0 &&
      start <= 600 &&
      Number.isInteger(duration) &&
      duration >= 3 &&
      duration <= 60,
    "Check the MP4, start and length.",
    400,
  );
  const data = Buffer.from(bytes, "base64");
  check(
    data.length <= 8388608 && data.toString("ascii", 4, 8) === "ftyp",
    "Upload MP4 up to 8 MiB.",
    400,
  );
  check(!busy, "Media editor busy. Try again shortly.", 429);
  busy = true;
  const root = fileURLToPath(new URL(".", import.meta.url));
  try {
    return await new Promise((resolve, reject) => {
      const child = execFile(
        process.env.PILLAR_FACTORY_PYTHON ||
          root + ".private/media18/bin/python",
        [
          "-I",
          "-B",
          root + "media37.py",
          "--stream",
          String(start),
          String(duration),
        ],
        {
          timeout: 60000,
          maxBuffer: 8388608,
          encoding: "buffer",
          env: { PATH: "/usr/bin:/bin", TMPDIR: process.env.TMPDIR },
        },
        (err, out) => {
          if (err || !out?.length)
            reject(
              Object.assign(Error("Check footage length and media runtime."), {
                status: 422,
              }),
            );
          else resolve(out.toString("base64"));
        },
      );
      child.stdin.on("error", () => {});
      child.stdin.end(data);
    });
  } finally {
    busy = false;
  }
}
export function joined(question, crm, now) {
  const q = question
    .toLowerCase()
    .trim()
    .replace(
      /(?:kitn[aei]|dikhao|बताओ|कितनी|कितना|show me|please|what is|what are|give me|show)\s*/gu,
      "",
    )
    .replace(/(?:परियोजना|प्रोजेक्ट)/gu, "project")
    .replace(/वसूली|collection[s]?|revenue collected/gu, "payments")
    .replace(/बुकिंग/gu, "bookings")
    .replace(/स्रोत/gu, "source")
    .replace(/एजेंट/gu, "agent")
    .replace(/(?:के अनुसार|वार|wise|ke hisaab se)/gu, "by")
    .replace(/[?!.]+$/, "")
    .trim();
  const m = q.match(
    /^(?:(?:total|sum|average|avg|count)\s+)?(?:(project|agent|broker|source)[ -]+by\s+(payments?|bookings?|visits?|outstanding|receipts?)|(payments?|bookings?|visits?|outstanding|receipts?)\s+(?:grouped )?(?:by|per|for each)\s+(project|agent|broker|source))(?:\s+last\s+(\d{1,4})\s+days?)?$/,
  );
  if (!m) return;
  const group = m[1] || m[4],
    measure = m[2] || m[3],
    days = Number(m[5]);
  const visit = measure.startsWith("visit"),
    payment = /^(payment|receipt)/.test(measure);
  if (
    !crm.leads ||
    (!visit && (!crm.deals || !crm.units || !crm.receipts)) ||
    (visit && !crm.tours) ||
    (m[5] && (!days || days > 3650))
  )
    return {
      result: "Check report permissions and date range.",
      engine: "Workspace",
      at: now,
    };
  const index = (rows) => new Map((rows || []).map((x) => [x.id, x]));
  const projects = index(crm.projects),
    units = index(crm.units),
    leads = index(crm.leads),
    deals = index(crm.deals),
    brokers = index(crm.brokers),
    groups = new Map();
  for (const row of visit ? crm.tours : payment ? crm.receipts : crm.deals) {
    const deal = visit ? null : payment ? deals.get(row.deal) : row;
    if (!visit && (!deal || (!payment && deal.closed))) continue;
    const date = visit ? row.at : row.created;
    if (days && (date > now || date < now - days * 86400000)) continue;
    const lead = leads.get(visit ? row.lead : deal.lead),
      project = visit ? row.project : units.get(deal.unit)?.project;
    const broker = deal ? deal.broker : lead?.broker;
    const label =
      group === "project"
        ? projects.get(project)?.name + " #" + project
        : group === "broker" && broker
          ? brokers.get(broker)?.name + " #" + broker
          : (lead?.[group] ?? "Unassigned");
    const v = groups.get(label) || { n: 0, total: 0 };
    v.n++;
    v.total += visit
      ? 1
      : payment
        ? row.amount
        : measure === "outstanding"
          ? deal.price - deal.collected
          : deal.price;
    groups.set(label, v);
  }
  const value = (v) =>
    visit || q.startsWith("count ")
      ? v.n
      : v.total / 100 / (/^(average|avg) /.test(q) ? v.n : 1);
  const rows = [...groups].sort((a, b) => value(b[1]) - value(a[1]));
  return {
    at: now,
    engine: "Workspace · " + measure + " by " + group,
    result:
      rows
        .slice(0, 30)
        .map(
          ([k, v]) =>
            k +
            " · " +
            (visit || q.startsWith("count ") ? "" : "₹") +
            value(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }),
        )
        .join(" | ") + (rows.length > 30 ? " (top 30)" : "") ||
      "No matching records",
  };
}
