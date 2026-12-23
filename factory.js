import { indicVoice, studioSpeech, hasIndic } from "./indic.js";
import { validSpeaker, produceSpeech } from "./kokoro.js";
import { narration } from "./narration.js";
import { randomUUID, randomInt } from "node:crypto";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { inspect } from "./fulfilment.js";

const day = 86400000;
const ist = 19800000;
const month = (t) => new Date(t + ist).toISOString().slice(0, 7);
const dir = fileURLToPath(new URL(".", import.meta.url));
const python =
  process.env.PILLAR_FACTORY_PYTHON || dir + ".private/media18/bin/python";
const topics = [
  [
    "The first visit",
    "Walk the approach to the property before you tour the interiors.",
  ],
  [
    "Room layout",
    "Compare your furniture measurements with the room dimensions on the plan.",
  ],
  [
    "Morning light",
    "Visit at different times to see how daylight reaches the living space.",
  ],
  [
    "The commute",
    "Try your everyday route during peak hours before choosing a home.",
  ],
  [
    "Cost sheet",
    "Request an itemised cost sheet and confirm which charges are optional.",
  ],
  ["Storage", "Look for everyday storage space near the kitchen and entrance."],
  [
    "Project details",
    "Check the project registration reference with the team before you decide.",
  ],
  [
    "The neighbourhood",
    "Walk the surrounding streets and check access to your daily essentials.",
  ],
  [
    "Quiet spaces",
    "Listen for street noise from the rooms where you plan to work or sleep.",
  ],
  [
    "The handover",
    "Ask for the proposed handover schedule and specifications in writing.",
  ],
  [
    "Parking",
    "Check how the parking layout connects to the entrance and lifts.",
  ],
  [
    "Comparing homes",
    "Use the same checklist on every tour so you can compare options fairly.",
  ],
  [
    "Outdoor areas",
    "Check the usable dimensions and orientation of any outdoor space.",
  ],
  [
    "Payment milestones",
    "Ask how each payment milestone will be communicated to you.",
  ],
  [
    "Your shortlist",
    "Bring your top questions to the next visit and record the answers.",
  ],
];
export function calendar(start) {
  const result = [],
    counts = { Post: 0, Reel: 0 };
  for (let i = 0; i < 30; i++) {
    if (i % 10 === 9) continue;
    const kind = (i % 10) % 2 ? "Reel" : "Post";
    const n = counts[kind]++,
      paired = n < 12;
    const index = paired ? Math.floor(n / 2) * 2 + Number(kind === "Reel") : n;
    const prev = result.find((x) => x.index === index);
    const arm = paired
      ? prev
        ? prev.arm === "A"
          ? "B"
          : "A"
        : randomInt(2)
          ? "A"
          : "B"
      : null;
    result.push({
      index,
      kind,
      arm,
      day: i + 1,
      due: start + i * day,
      status: "Queued",
    });
  }
  return result;
}
// Newcombe interval for the difference of two independent proportions.
export function leadLift(a, b) {
  if (!a.views || !b.views) return null;
  function band(x) {
    const p = x.leads / x.views,
      n = x.views,
      z = 1.96,
      k = 1 + (z * z) / n;
    const center = (p + (z * z) / (2 * n)) / k;
    const span = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / k;
    return { p, lo: center - span, hi: center + span };
  }
  const A = band(a),
    B = band(b),
    gap = A.p - B.p;
  const low = gap - Math.hypot(A.p - A.lo, B.hi - B.p),
    high = gap + Math.hypot(A.hi - A.p, B.p - B.lo);
  return { gap, low, high, direction: low > 0 ? "A" : high < 0 ? "B" : null };
}
export function allocation(batch, booked) {
  const total = {
    A: { views: 0, clicks: 0, leads: 0, spend: 0 },
    B: { views: 0, clicks: 0, leads: 0, spend: 0 },
  };
  let pairs = 0,
    spent = 0;
  for (const x of batch.slots) {
    if (!x.stats) continue;
    spent += x.stats.spend;
    if (
      !x.arm ||
      !batch.slots.some(
        (y) => y.index === x.index && y.arm !== x.arm && y.stats,
      )
    )
      continue;
    if (x.arm === "A") pairs++;
    for (const k of Object.keys(total.A)) total[x.arm][k] += x.stats[k];
  }
  const { A, B } = total;
  const left = Math.max(0, batch.cap - Math.max(spent, booked));
  let share = 50,
    reason = "Collect results from both versions of each pair.";
  if (!left) reason = "No unspent budget. Hold further allocation.";
  else if (
    pairs >= 2 &&
    [A, B].every((x) => x.views >= 500 && x.leads >= 5 && x.spend > 0)
  ) {
    const ratio = A.spend / A.leads / (B.spend / B.leads);
    if (ratio <= 0.85 || ratio >= 1 / 0.85) {
      share = ratio < 1 ? 60 : 40;
      reason =
        "Lower observed cost per lead for " +
        (share === 60 ? "A" : "B") +
        ". Limit the shift to ten percentage points.";
    } else reason = "The cost gap is below 15%. Keep an even split.";
  } else if (pairs)
    reason =
      "Need two matched pairs, 500 impressions, five leads and spend in each arm.";
  const a = Math.floor((left * share) / 100);
  return {
    lift: leadLift(A, B),
    pairs,
    total,
    left,
    a,
    b: left - a,
    share,
    reason,
    spent,
    booked,
  };
}
export async function renderMedia(input) {
  if (input.kind === "Reel" && input.speaker) {
    const text = input.script || input.body + " " + input.cta;
    const lang = { English: "en", Hindi: "hindi", Hinglish: "hi" }[input.voice];
    const wav = indicVoice(input.speaker)
      ? await studioSpeech(input.speaker, lang, text)
      : await produceSpeech(input.speaker, lang, text);
    input = { ...input, voiceWav: wav.toString("base64") };
  }
  return new Promise((resolve, reject) => {
    const p = execFile(
      python,
      [dir + "factory_media.py"],
      {
        timeout: 90000,
        maxBuffer: 8388608,
        encoding: "buffer",
        env: {
          PATH: "/usr/bin:/bin",
          LANG: "en_US.UTF-8",
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
        },
      },
      (e, out) => (e ? reject(e) : resolve(out.toString("base64"))),
    );
    p.stdin.on("error", () => {});
    p.stdin.end(JSON.stringify(input));
  });
}
export function buildCopy(job, raw) {
  const [topic, defaultBody] = topics[job.slot.index];
  const caption = String(raw?.caption || "").trim();
  const vocabulary = new Set(
    (
      defaultBody +
      " " +
      topic +
      " the for on at a an this these your you and in with before when to from of during can is are how what which as any each visit tour ask check review look compare plan see try confirm take note request verify make sure consider find out by about all understand"
    )
      .toLowerCase()
      .match(/[a-z]+/g),
  );
  const words = caption.toLowerCase().match(/[a-z]+/g) || [];
  const valid =
    /^[A-Za-z][A-Za-z ,'-]+[.?]$/.test(caption) &&
    words.every((w) => vocabulary.has(w)) &&
    new Set(
      words.filter(
        (w) => w.length > 4 && defaultBody.toLowerCase().includes(w),
      ),
    ).size >= 2 &&
    raw?.engine === "Local AI" &&
    caption.length >= 30 &&
    caption.length <= 125 &&
    caption.split(/\s+/).length <= 22 &&
    !inspect({ headline: topic, caption, cta: "Visit" }).length;
  return {
    topic,
    headline: topic,
    body: valid ? caption : defaultBody,
    theme: ["Clay", "Jade", "Midnight"][job.slot.index % 3],
    engine: valid ? "Local AI" : "Editorial template",
  };
}
export function factory({
  one,
  all,
  firm,
  tx,
  ops,
  hub,
  now,
  check,
  audit,
  charge,
  options,
  generate,
}) {
  let busy = false,
    closed = false;
  const render = options.factoryRender || renderMedia;
  const ready = !!options.factoryRender || existsSync(python);
  const context = (f, u) => {
    const db = ops.context(f, u, true, null),
      g = hub.scope(f, u, true);
    return { db, g };
  };
  const valid = (v, msg) => check(v, msg, 400);
  const clash = (v, msg) => check(v, msg, 409);
  const active = (f, c, g) =>
    !f.paused &&
    c &&
    c.active &&
    g.entitled(c) &&
    (!f.expires || f.expires > now());
  const budget = (v) => {
    valid(/^\d{1,8}(\.\d{1,2})?$/.test(String(v)), "Enter an INR limit.");
    return Math.round(+v * 100);
  };
  function view(db, g, c, batch) {
    const slots = batch.slots.map((x) => {
      const r = x.creative && db.rec("creative", x.creative);
      return {
        ...x,
        topic: topics[x.index][0],
        headline: r?.headline,
        rev: r?.rev,
        live: r?.live,
        stage: r?.status || x.status,
        changed: r && r.rev !== 1,
      };
    });
    return {
      source: batch.source,
      ads: c.services.includes("ads"),
      ref: batch.ref,
      campaign: c.ref,
      name: c.name,
      channel: batch.channel,
      voice: batch.voice || "English",
      speaker: batch.speaker || "",
      start: batch.start,
      status: batch.status,
      cap: batch.cap,
      slots,
      version: batch.version,
      plan: allocation(
        { ...batch, cap: Math.min(batch.cap, c.budget) },
        g.metrics(c).spend,
      ),
      bridge: g.bridge,
    };
  }
  function act(f, u, b) {
    const { db, g } = context(f, u);
    const campaigns = db
      .many("campaign")
      .filter(
        (c) =>
          g.entitled(c) &&
          (c.services.includes("social") || c.services.includes("video")),
      );
    const batches = db.many("factory");
    if (b.op === "state")
      return {
        ready,
        today: new Date(now() + ist).toISOString().slice(0, 10),
        campaigns: campaigns.map((c) => ({
          ref: c.ref,
          name: c.name,
          project: g.project(c),
          posts: c.posts,
          reels: c.reels,
          services: c.services,
          ready: !!(c.brief && c.active),
          budget: c.budget,
        })),
        batches: batches.reverse().flatMap((x) => {
          const c = campaigns.find((c) => c.ref === x.campaign);
          return c ? [view(db, g, c, x)] : [];
        }),
      };
    if (b.op === "create") {
      const c = campaigns.find((c) => c.ref === b.campaign);
      check(active(f, c, g));
      clash(
        ready && (options.factoryRender || options.mfaKey || options.erpKey),
        "Configure the media runtime and file key.",
      );
      valid(
        b.speaker === undefined ||
          b.speaker === "" ||
          (indicVoice(b.speaker) && hasIndic()) ||
          validSpeaker(b.speaker),
        "Select an installed AI speaker.",
      );
      clash(c.brief, "Save a Growth Hub brief first.");
      valid(
        ["Instagram", "Facebook", "YouTube"].includes(b.channel) &&
          (b.channel !== "YouTube" || b.format === "Reel") &&
          ["English", "Hindi", "Hinglish"].includes(b.voice ?? "English") &&
          ["Both", "Post", "Reel"].includes(b.format),
        "Choose format and channel.",
      );
      valid(
        typeof b.start === "string" && /^\d{4}-\d\d-\d\d$/.test(b.start),
        "Select a date.",
      );
      const start = Date.parse(b.start + "T18:00:00+05:30");
      valid(
        start > now() + 3600000 &&
          start < now() + 330 * day &&
          new Date(start + ist).toISOString().slice(0, 10) === b.start,
        "Start at least one hour from now and within 330 days.",
      );
      const slots = calendar(start).filter(
        (x) => b.format === "Both" || b.format === x.kind,
      );
      const cap = budget(b.cap);
      check(
        !cap || c.services.includes("ads"),
        "Budget controls require ads access.",
      );
      clash(
        !cap || cap <= c.budget,
        "Set a campaign budget at least as large as the test cap.",
      );
      clash(
        !batches.some(
          (x) =>
            x.campaign === c.ref &&
            x.status !== "Stopped" &&
            Math.abs(start - x.start) < 30 * day,
        ),
        "This campaign already has an overlapping calendar.",
      );
      const creatives = db
        .many("creative")
        .filter((r) => r.campaign === c.ref && r.status !== "Cancelled");
      for (const kind of new Set(slots.map((x) => x.kind))) {
        check(c.services.includes(kind === "Post" ? "social" : "video"));
        for (const m of new Set(slots.map((x) => month(x.due)))) {
          const used = [
            ...slots,
            ...creatives,
            ...batches
              .filter((x) => x.campaign === c.ref && x.status !== "Stopped")
              .flatMap((x) => x.slots.filter((y) => !y.creative)),
          ].filter((x) => x.kind === kind && month(x.due) === m).length;
          clash(
            used <= (kind === "Post" ? c.posts : c.reels),
            "Insufficient " +
              kind +
              " quota in " +
              m +
              ". Check the campaign and existing calendar.",
          );
        }
      }
      const ref = randomUUID();
      db.save("factory", ref, null, c.project, {
        campaign: c.ref,
        actor: u.id,
        brief: c.brief.submitted,
        start,
        slots,
        channel: b.channel,
        voice: b.voice ?? "English",
        speaker: b.format === "Post" ? "" : (b.speaker ?? ""),
        status: "Running",
        cap,
        version: 1,
      });
      audit(f.id, u.id, "Content calendar created · " + ref);
      return { ref };
    }
    const batch = db.rec("factory", String(b.ref));
    check(batch);
    const c = campaigns.find((c) => c.ref === batch.campaign);
    check(c);
    const slots = batch.slots;
    const x = slots.find((s) => s.day === Number(b.day));
    const save = (patch) => {
      db.update("factory", batch, {
        slots,
        ...patch,
        version: batch.version + 1,
      });
      audit(f.id, u.id, "Factory " + b.op + " · " + batch.ref);
      return {};
    };
    if (b.op === "pause" || b.op === "stop") {
      clash(
        ["Running", "Paused"].includes(batch.status),
        "Production already finished.",
      );
      return save({ status: b.op === "stop" ? "Stopped" : "Paused" });
    }
    check(active(f, c, g));
    if (b.op === "resume") {
      clash(
        batch.status === "Paused" && c.brief?.submitted === batch.brief,
        "Brief changed or batch is not paused.",
      );
      for (const slot of slots)
        if (["Failed", "Working"].includes(slot.status)) {
          slot.status = "Queued";
          delete slot.token;
          delete slot.error;
        }
      return save({ status: "Running" });
    }
    if (b.op === "review" || b.op === "arm") {
      clash(
        c.brief?.submitted === batch.brief,
        "Brief changed. Review assets separately in Growth Hub.",
      );
      clash(
        b.version === batch.version && batch.status === "Ready",
        "Refresh the finished batch first.",
      );
      const live = b.op === "arm";
      if (live) check(b.confirm === "PUBLISH" && g.bridge);
      let n = 0;
      for (const slot of slots) {
        const r = db.rec("creative", slot.creative);
        if (
          !r ||
          r.rev !== 1 ||
          r.status !== (live ? "Scheduled" : "Draft") ||
          r.due <= now() ||
          r.live
        )
          continue;
        g.act({
          campaign: c.ref,
          ref: r.ref,
          rev: r.rev,
          op: live ? "enable" : "submit",
          confirm: b.confirm,
        });
        n++;
      }
      clash(n, "No eligible items. Review current revisions in Growth Hub.");
      return save({});
    }
    if (b.op === "metrics") {
      check(x?.arm && x.creative && c.services.includes("ads"));
      const r = db.rec("creative", x.creative);
      clash(
        r?.rev === 1 && ["Published", "Previewed"].includes(r.status),
        "Only original previewed or published variants qualify.",
      );
      const source = r.status === "Published" ? "Live" : "Simulation";
      clash(
        !batch.source || batch.source === source,
        "Keep simulation and live results separate.",
      );
      const stats = { spend: budget(b.spend) };
      for (const k of ["views", "clicks", "leads"]) {
        valid(/^\d{1,9}$/.test(String(b[k])), "Use whole numbers.");
        stats[k] = +b[k];
      }
      valid(
        stats.views > 0 &&
          stats.views >= stats.clicks &&
          stats.clicks >= stats.leads,
        "Check impressions, clicks and leads.",
      );
      clash(
        !x.stats || Object.keys(stats).every((k) => stats[k] >= x.stats[k]),
        "Cumulative totals cannot decrease.",
      );
      x.stats = stats;
      return save({ source });
    }
    check(false);
  }
  function claim() {
    for (const r of all(
      "SELECT firm,ref,body FROM op_records WHERE kind='factory' ORDER BY id",
    )) {
      const snapshot = JSON.parse(r.body);
      if (snapshot.status !== "Running") continue;
      const f = firm(r.firm),
        u = { id: snapshot.actor };
      const { db, g } = context(f, u),
        batch = db.rec("factory", r.ref),
        c = db.rec("campaign", batch.campaign);
      const pause = () =>
        db.update("factory", batch, {
          status: "Paused",
          slots: batch.slots,
          version: batch.version + 1,
        });
      if (
        !active(f, c, g) ||
        c.brief?.submitted !== batch.brief ||
        !one(
          "SELECT firm FROM members WHERE firm=? AND user=? AND role='Owner'",
          f.id,
          u.id,
        )
      ) {
        pause();
        continue;
      }
      const working = batch.slots.find((x) => x.status === "Working");
      if (working) {
        if (
          now() - working.at >
          (indicVoice(batch.speaker) ? 300000 : 180000)
        ) {
          working.status = "Failed";
          working.error = "Interrupted";
          pause();
        }
        continue;
      }
      const slot = batch.slots.find((x) => x.status === "Queued");
      if (!slot) continue;
      if (slot.due <= now()) {
        slot.error = "Schedule elapsed";
        slot.status = "Failed";
        pause();
        continue;
      }
      const copy = batch.slots.find(
        (x) => x.index === slot.index && x.copy,
      )?.copy;
      if (!copy && !slot.charged && !charge(f.id, f.credits)) {
        slot.error = "AI allowance exhausted";
        slot.status = "Failed";
        pause();
        continue;
      }
      Object.assign(slot, {
        status: "Working",
        at: now(),
        token: randomUUID(),
        charged: true,
      });
      db.update("factory", batch, { slots: batch.slots });
      return {
        id: f.id,
        actor: u.id,
        voice: batch.voice || "English",
        speaker: batch.speaker || "",
        ref: r.ref,
        slot,
        copy,
        project: g.project(c),
        facts: {
          tip: topics[slot.index][1],
          audience: c.brief.audience,
          project: g.project(c),
          summary: g.site(c)?.summary?.slice(0, 450) || "",
          language: "English",
          kind: slot.kind,
          channel: batch.channel,
          brief: [
            topics[slot.index][0],
            "One informative sentence under 18 words without a CTA.",
            c.brief.goal,
            c.brief.audience,
          ]
            .join(" ")
            .slice(0, 600),
        },
      };
    }
  }
  function finish(j, copy, bytes) {
    const f = firm(j.id),
      u = { id: j.actor };
    const { db, g } = context(f, u),
      batch = db.rec("factory", j.ref);
    if (batch?.status !== "Running") return;
    const c = db.rec("campaign", batch.campaign),
      slot = batch.slots.find((x) => x.token === j.slot.token);
    if (!slot || slot.status !== "Working") return;
    let status = "Running";
    if (
      !bytes ||
      !active(f, c, g) ||
      c.brief?.submitted !== batch.brief ||
      slot.due <= now() ||
      !one(
        "SELECT firm FROM members WHERE firm=? AND user=? AND role='Owner'",
        f.id,
        u.id,
      )
    ) {
      slot.status = "Failed";
      slot.error = "Check media, brief, access and date";
      status = "Paused";
    } else {
      const { ref } = g.act({
        op: "draft",
        campaign: c.ref,
        kind: slot.kind,
        channel: batch.channel,
        headline: copy.headline,
        caption: copy.body,
        cta: copy.cta,
        theme: copy.theme,
        due: slot.due,
        bytes,
      });
      Object.assign(slot, { status: "Rendered", creative: ref, copy });
      if (batch.slots.every((x) => x.creative)) status = "Ready";
    }
    db.update("factory", batch, {
      slots: batch.slots,
      status,
      version: batch.version + 1,
    });
  }
  async function tick() {
    if (closed || busy) return;
    busy = true;
    try {
      const j = tx(claim);
      if (!j) return;
      let copy, bytes;
      try {
        copy = {
          ...(j.copy || buildCopy(j, await generate(j.facts))),
          cta: j.slot.arm === "B" ? "Ask for a call back" : "Plan a site visit",
        };
        const script =
          j.slot.kind === "Reel"
            ? narration(j.voice, j.slot.index, j.slot.arm)
            : "";
        bytes = await render({
          ...copy,
          voice: j.voice,
          speaker: j.speaker,
          script,
          project: j.project,
          index: j.slot.index,
          kind: j.slot.kind,
        });
      } catch {}
      if (!closed) {
        try {
          tx(() => finish(j, copy, bytes));
        } catch {
          tx(() => finish(j, null, null));
        }
      }
    } finally {
      busy = false;
    }
  }
  return {
    act,
    tick,
    close: () => {
      closed = true;
    },
  };
}
