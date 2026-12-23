import { modelChat } from "./model36.js";
import { permits } from "./monetization.js";
import { reportMessage } from "./ad-providers.js";

const day = 86400000,
  ist = 19800000;
const stamp = (t) => new Date(t + ist).toISOString().slice(0, 10);
const month = (t) => stamp(t).slice(0, 7);
const money = (v) => "INR " + (v / 100).toFixed(2);
const total = (rows, key) => rows.reduce((sum, x) => sum + x[key], 0);
const active = (f, t) =>
  f &&
  !f.paused &&
  (!f.expires || f.expires > t) &&
  permits(f, "native_lite_crm");
const paid = (f, t) => active(f, t) && f.plan !== "Free";
const sortByRisk = (a, b) =>
  b.severity - a.severity || b.budget - a.budget || a.id - b.id;
const lessons = {
  follow:
    "Review overdue follow-ups first. Agree a next date with each buyer and record the outcome.",
  visit:
    "Check the last visit outcome. Offer a fresh slot after a no-show and record feedback after a completed tour.",
  response:
    "Check missed first responses and unanswered enquiries. Confirm the preferred layout and budget before sending a shortlist.",
  pipeline:
    "Review stalled opportunities. Confirm one next step and move deals only after the buyer responds.",
  collection:
    "Reconcile overdue balances against receipts. Check the payment schedule with the accounts team before contacting the buyer.",
  target:
    "Compare the remaining target with qualified pipeline. Review the most advanced opportunities with your manager.",
  steady:
    "Review one successful conversation with the team and record the buyer need that made the shortlist useful.",
};
export function scoreSales(r) {
  const parts = [];
  function add(label, weight, n, d) {
    if (d > 0)
      parts.push({
        label,
        weight,
        percent: Math.max(0, Math.min(100, Math.round((100 * n) / d))),
      });
  }
  if (r.bookings || r.open || r.completed || r.missed || r.cancelled)
    add("Target", 40, r.booked, r.target);
  add("Lead coverage", 30, r.open - r.risks, r.open);
  add("Visit attendance", 15, r.completed, r.completed + r.missed);
  add("Collection health", 15, r.due - r.overdue, r.due);
  const score = parts.length
    ? Math.round(
        parts.reduce((n, p) => n + p.percent * p.weight, 0) /
          total(parts, "weight"),
      )
    : null;
  return { parts, score };
}
export function allocate(amount, roster) {
  if (!roster.length) return {};
  const each = Math.floor(amount / roster.length);
  return Object.fromEntries(
    roster.map((user, i) => [user, each + Number(i < amount % roster.length)]),
  );
}
export async function localCoach(facts) {
  if (process.env.PILLAR_AI === "off") return {};
  const fields = {
    topic: { type: "string", enum: facts.topics },
    exercise: { type: "string" },
  };
  try {
    const res = await modelChat({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        model: process.env.PILLAR_MODEL || "qwen2.5:1.5b",
        stream: false,
        options: { temperature: 0, num_predict: 140 },
        format: {
          type: "object",
          properties: fields,
          required: ["topic", "exercise"],
        },
        messages: [
          {
            role: "system",
            content:
              "Coach a real-estate salesperson. Choose an allowed topic and write one concise internal practice exercise in English for the supplied metrics. No numbers, names, financial promises, HR decisions or direct messages. Use only the given issues.",
          },
          { role: "user", content: JSON.stringify(facts) },
        ],
      }),
    });
    return JSON.parse((await res.json()).message.content);
  } catch {
    return {};
  }
}
export function revenueEngine({
  firm,
  one,
  all,
  run,
  tx,
  ops,
  bi,
  now,
  check,
  options,
  charge,
}) {
  const context = (f, u = { id: null }) => ops.context(f, u, true, null);
  const isOwner = (id, user) =>
    !!one(
      "SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'",
      id,
      user,
    );
  function team(f) {
    const nonSales = new Set(
      all(
        "SELECT ref,body FROM op_records WHERE firm=? AND kind='workspaceAccess'",
        f.id,
      )
        .filter((x) =>
          ["Finance", "Read only"].includes(JSON.parse(x.body).role),
        )
        .map((x) => Number(x.ref)),
    );
    return all(
      "SELECT m.user,u.email FROM members m JOIN users u ON u.id=m.user WHERE m.firm=? ORDER BY m.role DESC,m.user LIMIT ?",
      f.id,
      f.seats,
    ).filter((x) => !nonSales.has(x.user));
  }
  function destination(f, u) {
    const cfg = options.marketing?.[f.id],
      r = cfg?.revenueReport;
    if (
      (options.origin || options.transport) &&
      paid(f, now()) &&
      permits(f, "whatsapp_ai") &&
      cfg?.live === true &&
      cfg.waToken &&
      /^\d+$/.test(cfg.waNumber) &&
      /^v\d+\.\d+$/.test(cfg.version) &&
      r?.owner === u &&
      r.consent === true &&
      /^\d{8,15}$/.test(r.phone) &&
      /^[a-z0-9_]+$/.test(r.template) &&
      /^[a-z]{2}(_[A-Z]{2})?$/.test(r.language)
    )
      return { ...cfg, performanceReport: r };
  }
  // Called inside the existing booking transaction after sale_credit has been captured.
  function booked(id, deal) {
    const f = firm(id);
    if (!paid(f, now()) || !permits(f, "incentive_split")) return;
    const d = context(f),
      rule = d.rec("revenueConfig", "bonus");
    if (!rule?.enabled || !isOwner(id, rule.actor) || d.rec("split", deal))
      return;
    const sale = one(
      "SELECT d.price,s.agent FROM deals d JOIN sale_credit s ON s.firm=d.firm AND s.deal=d.id WHERE d.firm=? AND d.id=? AND d.closed IS NULL",
      id,
      deal,
    );
    if (
      !sale ||
      !team(f).some((x) => x.user === sale.agent) ||
      sale.price * rule.bps < 5000
    ) {
      d.note(null, "Review incentive eligibility for deal #" + deal);
      return;
    }
    context(f, { id: rule.actor }).perform({
      op: "split",
      deal,
      rate: rule.bps / 100,
      house: 100 - rule.share,
      closer: rule.share,
      caller: 0,
      leader: 0,
      closerId: sale.agent,
      callerId: sale.agent,
      leaderId: sale.agent,
    });
  }
  function build(f, u) {
    const id = f.id,
      t = now(),
      period = month(t),
      d = context(f, u),
      people = team(f);
    const start = Date.parse(period + "-01T00:00:00+05:30");
    const end =
      new Date(Date.UTC(+period.slice(0, 4), +period.slice(5), 1)).getTime() -
      ist;
    const q = (sql, ...args) => all(sql, id, ...args);
    const report = bi.workspace(id, u).act({ op: "report" });
    const forecast = report.forecast;
    const sales = q(
      "SELECT d.*,s.agent FROM deals d JOIN sale_credit s ON s.deal=d.id AND s.firm=d.firm WHERE d.firm=?",
    );
    const current = sales.filter((x) => !x.closed && x.created >= start);
    const booked = total(current, "price");
    const pace = Math.round(
      total(
        sales.filter(
          (x) =>
            !x.closed && x.created >= start - 90 * day && x.created < start,
        ),
        "price",
      ) / 3,
    );
    const daysLeft = (end - t) / day;
    const suggested = Math.min(
      booked + forecast.capacity,
      Math.max(
        pace,
        booked + Math.round(forecast.base * Math.min(1, daysLeft / 30)),
      ),
    );
    const key = "targets-" + period;
    let plan = d.rec("revenueMonth", key);
    if (!plan || (!plan.total && suggested)) {
      const roster = people.map((x) => x.user);
      plan = d.save(
        "revenueMonth",
        key,
        null,
        null,
        {
          total: suggested,
          auto: true,
          targets: allocate(suggested, roster),
          version: (plan?.version || 0) + 1,
        },
        true,
      );
    }
    const rows = new Map();
    function row(user) {
      if (!rows.has(user))
        rows.set(user, {
          user,
          name:
            people.find((x) => x.user === user)?.email ||
            "Former member #" + user,
          active: people.some((x) => x.user === user),
          target: plan.targets[user] || 0,
          booked: 0,
          bookings: 0,
          cancelled: 0,
          cash: 0,
          open: 0,
          risks: 0,
          completed: 0,
          missed: 0,
          due: 0,
          overdue: 0,
          locked: 0,
          eligible: 0,
          paid: 0,
        });
      return rows.get(user);
    }
    for (const x of people) row(x.user);
    for (const k of Object.keys(plan.targets)) row(+k);
    const byDeal = new Map(sales.map((x) => [x.id, x]));
    const collected = new Map();
    for (const x of q(
      "SELECT deal,amount,created FROM receipts WHERE firm=?",
    )) {
      collected.set(x.deal, (collected.get(x.deal) || 0) + x.amount);
      if (x.created >= start && byDeal.has(x.deal))
        row(byDeal.get(x.deal).agent).cash += x.amount;
    }
    for (const x of sales) {
      if (x.closed) {
        if (x.closed >= start) row(x.agent).cancelled++;
        continue;
      }
      const r = row(x.agent);
      if (x.created >= start) {
        r.booked += x.price;
        r.bookings++;
      }
      if (x.due < t) {
        r.due += x.price;
        r.overdue += x.price - (collected.get(x.id) || 0);
      }
    }
    const incentives = permits(f, "incentive_split");
    if (incentives)
      for (const split of d.many("split")) {
        const sale = byDeal.get(split.deal);
        if (!sale || sale.closed || sale.created < start) continue;
        split.people.forEach((user, i) => {
          if (split.amounts[i + 1])
            row(user)[split.status.toLowerCase()] += split.amounts[i + 1];
        });
      }
    const latest = new Map(),
      upcoming = new Set();
    for (const visit of q(
      "SELECT * FROM tours WHERE firm=? ORDER BY at DESC,id DESC",
    )) {
      if (visit.status === "Scheduled" && visit.at >= t)
        upcoming.add(visit.lead);
      if (visit.at <= t && !latest.has(visit.lead))
        latest.set(visit.lead, visit);
      if (visit.at < start || visit.at > t) continue;
      if (visit.status === "Completed") row(visit.host).completed++;
      if (visit.status === "No-show") row(visit.host).missed++;
    }
    const touched = new Map(
      q(
        "SELECT lead,MAX(at) AS last FROM history WHERE firm=? GROUP BY lead",
      ).map((x) => [x.lead, x.last]),
    );
    const replies = new Map();
    const stopped = new Set();
    for (const x of q(
      "SELECT t.lead,t.mode,r.role,r.at,r.delivery FROM threads t LEFT JOIN turns r ON r.thread=t.id AND r.firm=t.firm WHERE t.firm=? AND t.channel='WhatsApp' ORDER BY r.at DESC,r.id DESC",
    )) {
      if (x.mode === "Stopped") stopped.add(x.lead);
      if (
        !replies.has(x.lead) &&
        (x.role === "Buyer" ||
          (["Assistant", "Staff"].includes(x.role) &&
            ["Sent", "Accepted", "Delivered", "Read"].includes(x.delivery)))
      )
        replies.set(x.lead, x);
    }
    const leaks = [];
    for (const l of q(
      "SELECT p.*,i.name,i.created FROM prospects p JOIN items i ON i.id=p.id AND i.firm=p.firm WHERE p.firm=? AND p.stage NOT IN ('Lost','Booked')",
    )) {
      if (stopped.has(l.id)) continue;
      const r = row(l.agent);
      r.open++;
      const v = latest.get(l.id),
        reply = replies.get(l.id);
      const last = Math.max(l.created, touched.get(l.id) || 0, reply?.at || 0);
      const reasons = [];
      if (!r.active) reasons.push("Unassigned");
      if (reply?.role === "Buyer" && t - reply.at >= 900000)
        reasons.push("Unanswered WhatsApp");
      if (l.follow && l.follow < t) reasons.push("Overdue follow-up");
      if (v?.status === "Scheduled" && v.at < t - 3600000)
        reasons.push("Visit result missing");
      if (!upcoming.has(l.id) && !(l.follow > t)) {
        if (v?.status === "No-show") reasons.push("No-show without rebooking");
        if (l.stage === "New" && t - l.created >= 900000 && !reply)
          reasons.push("New beyond 15 minutes");
        if (t - last >= 3 * day) reasons.push("Idle for 3+ days");
        if (["Negotiation", "Qualified"].includes(l.stage))
          reasons.push("No next step");
      }
      if (!reasons.length) continue;
      r.risks++;
      leaks.push({
        id: l.id,
        name: l.name,
        user: l.agent,
        stage: l.stage,
        budget: l.budget || 0,
        scheduled: l.follow > t ? l.follow : null,
        reasons,
        stopped: stopped.has(l.id),
        severity:
          reasons.length +
          (l.stage === "Negotiation" ? 3 : 0) +
          (reasons.includes("Unanswered WhatsApp") ? 3 : 0),
        rev: l.rev,
      });
    }
    leaks.sort(sortByRisk);
    const teamRows = [...rows.values()];
    for (const r of teamRows) {
      Object.assign(r, scoreSales(r));
      const items = leaks.filter((x) => x.user === r.user);
      const topics = [];
      if (
        items.some((x) =>
          x.reasons.some((z) => /Unanswered|15 minutes/.test(z)),
        )
      )
        topics.push("response");
      if (items.some((x) => x.reasons.includes("Overdue follow-up")))
        topics.push("follow");
      if (
        r.missed ||
        items.some((x) => x.reasons.some((z) => /Visit|No-show/.test(z)))
      )
        topics.push("visit");
      if (r.overdue) topics.push("collection");
      if (r.risks) topics.push("pipeline");
      if (r.target > r.booked) topics.push("target");
      if (!topics.length) topics.push("steady");
      r.topics = topics;
      r.advice = lessons[topics[0]];
      const note = d.rec("salesCoach", period + "-" + r.user);
      r.coaching = note?.exercise;
      r.engine = note?.engine;
    }
    const yesterday = report.days.at(-2);
    const text =
      stamp(t) +
      " IST | Yesterday " +
      yesterday.leads +
      " leads, " +
      yesterday.sales +
      " bookings, " +
      yesterday.cancelled +
      " cancellations, net booked " +
      money(yesterday.net) +
      ", net cash " +
      money(yesterday.cash) +
      " | MTD active bookings " +
      money(booked) +
      " / " +
      money(plan.total) +
      " | MTD no-shows " +
      total(teamRows, "missed") +
      " | Open leads at risk " +
      leaks.length +
      " | 30d weighted bookings " +
      money(forecast.base) +
      " | Overdue " +
      money(report.totals.overdue);
    return {
      period,
      plan,
      forecast,
      booked,
      cash: total(teamRows, "cash"),
      leaks,
      riskBudget: total(leaks, "budget"),
      team: teamRows,
      incentives,
      summary: text,
      yesterday,
      overdue: report.totals.overdue,
      pace,
      suggested,
      projected:
        booked + Math.round(forecast.base * Math.min(1, daysLeft / 30)),
    };
  }
  function act(f, u, owner, b, model) {
    const d = context(f, u),
      id = f.id;
    if (b.op === "state" || b.op === "prepare" || b.op === "coach") {
      const v = build(f, u);
      if (b.op === "state") {
        if (!owner)
          return {
            self: true,
            period: v.period,
            team: v.team.filter((r) => r.user === u.id),
            leaks: v.leaks.filter((x) => x.user === u.id),
          };
        const dest = destination(f, u.id);
        if (!d.rec("revenueConfig", "desk"))
          d.save("revenueConfig", "desk", null, null, {
            actor: u.id,
            hour: 9,
            enabled: false,
          });
        const prefs = d.rec("revenueConfig", "desk");
        if (prefs.digestOnly)
          d.update("revenueConfig", prefs, { digestOnly: false });
        return {
          ...v,
          rate: v.incentives ? d.rec("revenueConfig", "bonus") : null,
          canEnable: paid(f, now()),
          evenings: permits(f, "call_digest")
            ? d.many("directorDigest").slice(-7).reverse()
            : null,
          reports: d.many("revenueDaily").slice(-14).reverse(),
          hour: prefs.hour,
          enabled: prefs.enabled,
          phone: dest?.revenueReport.phone.slice(-4),
        };
      }
      const r = v.team.find((x) => x.user === Number(b.user));
      check(owner && r?.active && b.period === v.period);
      if (b.op === "prepare") {
        check(charge(id, f.credits), "No AI credits available.", 409);
        return {
          topics: r.topics,
          open: r.open,
          atRisk: r.risks,
          completedVisits: r.completed,
          missedVisits: r.missed,
          score: r.score,
          overdue: r.overdue > 0,
        };
      }
      const generated =
        r.topics.includes(model?.topic) &&
        typeof model.exercise === "string" &&
        model.exercise.trim().length >= 12 &&
        model.exercise.length <= 350 &&
        !/[0-9@<>]|https?:/i.test(model.exercise);
      const topic = generated ? model.topic : r.topics[0];
      d.save(
        "salesCoach",
        v.period + "-" + r.user,
        null,
        null,
        {
          exercise: generated ? model.exercise.trim() : lessons[topic],
          engine: generated ? "Local AI" : "CRM rules",
          topic,
          actor: u.id,
        },
        true,
      );
      d.note(null, "Sales coaching updated · member #" + r.user);
      return {};
    }
    if (b.op === "review") {
      const l = one(
        "SELECT agent,rev,stage FROM prospects WHERE firm=? AND id=?",
        id,
        Number(b.lead),
      );
      check(l && (owner || l.agent === u.id));
      check(
        l.rev === Number(b.rev) && !["Lost", "Booked"].includes(l.stage),
        "Lead changed. Refresh first.",
        409,
      );
      const at = now() + day;
      check(
        !one(
          "SELECT id FROM units WHERE firm=? AND held=? AND untilAt>?",
          id,
          Number(b.lead),
          now(),
        ),
        "A booking hold is active.",
        409,
      );
      check(
        run(
          "UPDATE prospects SET follow=?,rev=rev+1 WHERE firm=? AND id=? AND rev=? AND (follow IS NULL OR follow<=?)",
          at,
          id,
          Number(b.lead),
          l.rev,
          now(),
        ).changes,
        "A future follow-up already exists.",
        409,
      );
      d.note(Number(b.lead), "Internal sales review scheduled for tomorrow");
      return {};
    }
    check(owner);
    if (b.op === "target") {
      const v = build(f, u);
      check(
        b.period === v.period && Number(b.version) === v.plan.version,
        "Refresh targets.",
        409,
      );
      const auto = b.mode === "auto";
      check(
        auto ||
          (b.mode === "manual" &&
            /^\d{1,11}$/.test(b.amount) &&
            Number(b.amount) > 0),
        "Enter a positive target in whole rupees.",
        400,
      );
      const amount = auto ? v.suggested : Number(b.amount) * 100;
      const roster = v.team.filter((x) => x.active).map((x) => x.user);
      d.update("revenueMonth", v.plan, {
        auto,
        total: amount,
        targets: allocate(amount, roster),
        version: v.plan.version + 1,
      });
      d.note(null, "Monthly sales targets updated · " + v.period);
    } else if (b.op === "bonus") {
      const enabled = b.confirm === "LOCK";
      check(
        b.confirm === "STOP" ||
          (enabled && paid(f, now()) && permits(f, "incentive_split")),
      );
      const bps = Math.round(Number(b.rate) * 100),
        share = Number(b.share);
      if (enabled)
        check(
          /^\d{1,2}(\.\d{1,2})?$/.test(b.rate) &&
            bps >= 1 &&
            bps <= 1000 &&
            Number.isInteger(share) &&
            share > 0 &&
            share <= 100,
          "Enter a fee up to 10% and a whole closer share of 1–100%.",
          400,
        );
      d.save(
        "revenueConfig",
        "bonus",
        null,
        null,
        {
          enabled,
          bps: enabled ? bps : 0,
          share: enabled ? share : 0,
          actor: u.id,
        },
        true,
      );
      d.note(
        null,
        "Automatic incentive lock " + (enabled ? "enabled" : "disabled"),
      );
    } else if (b.op === "report") {
      const dest = destination(f, u.id),
        enabled = b.confirm === "REPORT";
      check(
        b.confirm === "STOP" ||
          (enabled && dest && /^([0-9]|1[0-9]|2[0-3])$/.test(String(b.hour))),
      );
      d.save(
        "revenueConfig",
        "desk",
        null,
        null,
        {
          actor: u.id,
          hour: enabled ? Number(b.hour) : 9,
          enabled,
          recipient: enabled ? dest.revenueReport.phone : null,
        },
        true,
      );
      d.note(
        null,
        "Revenue report WhatsApp " + (enabled ? "enabled" : "disabled"),
      );
    } else check(false);
    return {};
  }
  function evening(f, d, key, t) {
    const id = f.id,
      start = Date.parse(key + "T00:00:00+05:30");
    if (!permits(f, "call_digest") || d.rec("directorDigest", key)) return;
    const sources = all(
      "SELECT p.source,count(*) AS n FROM prospects p JOIN items i ON i.firm=p.firm AND i.id=p.id WHERE p.firm=? AND i.created>=? AND i.created<=? GROUP BY p.source ORDER BY count(*) DESC,p.source",
      id,
      start,
      t,
    );
    const waiting = one(
      "SELECT count(*) AS n FROM prospects p JOIN items i ON i.firm=p.firm AND i.id=p.id WHERE p.firm=? AND p.stage='New' AND i.created<=? AND NOT EXISTS(SELECT 1 FROM threads x WHERE x.firm=p.firm AND x.lead=p.id AND x.mode='Stopped')",
      id,
      t - 1800000,
    ).n;
    const visits = one(
      "SELECT count(*) AS n FROM history WHERE firm=? AND at>=? AND at<=? AND detail LIKE 'Site visit scheduled · project #%'",
      id,
      start,
      t,
    ).n;
    const verified = permits(f, "geo_checkin")
      ? d
          .many("checkin")
          .filter(
            (r) =>
              r.at >= start &&
              r.at <= t &&
              !r.override &&
              Number.isFinite(r.meters),
          ).length
      : null;
    const byAgent = new Map();
    for (const call of d.many("voice")) {
      if (!call.live || !(call.ended >= start && call.ended <= t)) continue;
      byAgent.set(call.actor, (byAgent.get(call.actor) || 0) + 1);
    }
    const text = [
      key + " IST",
      "New leads by source " +
        (sources.map((x) => x.source + " × " + x.n).join(", ") || "0"),
      "Still New after 30 min " + waiting,
      "Visit bookings " + visits,
      verified === null ? null : "GPS check-ins " + verified,
      "Finished live calls by initiator " +
        ([...byAgent].map(([actor, n]) => "#" + actor + " × " + n).join(", ") ||
          "0"),
    ]
      .filter(Boolean)
      .join(" · ");
    d.save("directorDigest", key, null, null, { text });
  }
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      for (const entry of all(
        "SELECT firm,body FROM op_records WHERE kind='revenueConfig' AND ref='desk'",
      )) {
        const pref = JSON.parse(entry.body),
          id = entry.firm,
          t = now(),
          key = stamp(t);
        const hour = new Date(t + ist).getUTCHours();
        if (hour < Math.min(20, pref.hour)) continue;
        const f = firm(id);
        if (
          !f ||
          f.paused ||
          (f.expires && f.expires <= t) ||
          !isOwner(id, pref.actor)
        )
          continue;
        const u = { id: pref.actor },
          d = context(f, u),
          existing = d.rec("revenueDaily", key);
        if (hour >= 20) tx(() => evening(f, d, key, t));
        if (pref.digestOnly || !active(f, t) || hour < pref.hour) continue;
        if (existing) {
          if (existing.status === "Sending" && existing.at < t - 300000)
            tx(() => d.update("revenueDaily", existing, { status: "Review" }));
          continue;
        }
        const cfg = pref.enabled && destination(f, u.id);
        const live = cfg && cfg.revenueReport.phone === pref.recipient;
        const r = tx(() => {
          const v = build(f, u);
          return d.save("revenueDaily", key, null, null, {
            text: v.summary,
            status: live ? "Sending" : pref.enabled ? "Blocked" : "Dashboard",
          });
        });
        if (!live) continue;
        let status = "Review";
        try {
          await reportMessage(options.transport || fetch, cfg, r.text);
          status = "Accepted";
        } catch {}
        tx(() => d.update("revenueDaily", r, { status }));
      }
    } finally {
      busy = false;
    }
  }
  return { act, tick, booked };
}
