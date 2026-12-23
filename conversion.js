import { randomUUID } from "node:crypto";
import { permits } from "./monetization.js";
import { channels } from "./channels.js";

const hour = 3600000,
  day = 24 * hour;
const active = (f, t) =>
  f && !f.paused && f.plan !== "Free" && (!f.expires || f.expires > t);
const canBook = (f, t) =>
  active(f, t) &&
  permits(f, "inventory_clp") &&
  permits(f, "microsite_costsheet");
export const templates = {
  Followup:
    "Would you like a fresh property shortlist? Reply with your budget or STOP to opt out.",
  Cold: "Are you still looking for a home? Reply with your preferred location or STOP to opt out.",
  Missed:
    "We missed you at the site visit. Reply VISIT for another slot or STOP to opt out.",
};

// Weekly age bands keep recent leads out of their own training labels.
export function conversionModel(history, t) {
  const buckets = new Map();
  return (lead) => {
    const age = Math.max(0, t - lead.created),
      key = Math.floor(age / (7 * day));
    if (!buckets.has(key)) {
      const start = key * 7 * day,
        totals = { n: 0, wins: 0 },
        sources = new Map();
      for (const x of history) {
        const cutoff = x.created + start;
        if (cutoff + 30 * day > t || (x.won != null && x.won < cutoff))
          continue;
        const win = Number(x.won != null && x.won < cutoff + 30 * day);
        const group = sources.get(x.source) || { n: 0, wins: 0 };
        group.n++;
        group.wins += win;
        sources.set(x.source, group);
        totals.n++;
        totals.wins += win;
      }
      buckets.set(key, { totals, sources });
    }
    const { totals, sources } = buckets.get(key),
      g = sources.get(lead.source) || { n: 0, wins: 0 };
    const prior = (totals.wins + 1) / (totals.n + 2);
    return {
      chance:
        totals.n < 20
          ? null
          : Math.round((100 * (g.wins + 10 * prior)) / (g.n + 10)),
      sample: totals.n,
      sourceSample: g.n,
    };
  };
}
export function bookingPortal({
  f,
  site,
  session,
  b,
  ctx,
  one,
  all,
  erp,
  now,
  check,
}) {
  const id = f.id,
    l = session.subject;
  if (session.role !== "buyer" || !canBook(f, now())) {
    check(b.op === "home");
    return [];
  }
  const lead = one("SELECT * FROM prospects WHERE firm=? AND id=?", id, l);
  check(lead && lead.phone === session.phone);
  const offers = ctx
    .many("bookingOffer")
    .filter(
      (x) =>
        x.lead === l &&
        x.project === site.project &&
        x.status === "Offered" &&
        x.until > now(),
    );
  const valid = offers.filter((x) => {
    const unit = one(
      "SELECT * FROM units WHERE firm=? AND id=? AND project=?",
      id,
      x.unit,
      site.project,
    );
    return (
      unit &&
      unit.price === x.price &&
      unit.held === l &&
      unit.untilAt === x.until &&
      lead.rev === x.rev &&
      !["Booked", "Lost"].includes(lead.stage) &&
      one(
        "SELECT role FROM members WHERE firm=? AND user=? AND role='Owner'",
        id,
        x.actor,
      )
    );
  });
  if (b.op === "home")
    return valid.map(({ ref, label, price, until, due }) => ({
      ref,
      label,
      price,
      until,
      due,
    }));
  const x = valid.find((y) => y.ref === b.ref);
  check(
    x && Number(b.price) === x.price && b.confirm === "BOOK",
    "Offer unavailable or changed. Ask for a new offer.",
    409,
  );
  const team = all(
    "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
    id,
    f.seats,
  );
  check(team.some((m) => m.user === x.actor));
  // The buyer may accept exactly this owner-approved offer. Never forward request fields to CRM.
  const crm = erp.workspace(id, { id: x.actor }, true, team, f);
  const result = crm.act({
    op: "book",
    unit: x.unit,
    lead: l,
    price: (x.price / 100).toFixed(2),
    due: x.due,
  });
  ctx.update("bookingOffer", x, {
    status: "Booked",
    accepted: now(),
    deal: result.id,
  });
  ctx.note(l, "Buyer confirmed offer via OTP portal · booking #" + result.id);
  return { message: "Booking confirmed · #" + result.id };
}

export function conversionEngine({
  options,
  one,
  all,
  firm,
  ops,
  check,
  now,
  tx,
}) {
  const context = (f, u = { id: null }) => ops.context(f, u, true, null);
  const sender = channels({
    configs: options.marketing,
    transport: options.transport,
    check,
  });
  function template(id, kind) {
    const name = options.marketing?.[id]?.conversion?.[kind];
    const n = { type: "WhatsApp", template: name, text: templates[kind] };
    return typeof name === "string" &&
      /^[a-z0-9_]+$/.test(name) &&
      options.marketing[id]?.templates?.[name]?.language &&
      sender.allowed(id, n)
      ? n
      : null;
  }
  const ready = (id) => {
    const wa = options.inboxFor(id);
    return (
      !!(options.origin || options.transport) &&
      wa?.firm === id &&
      wa.send === true &&
      !!wa.secret &&
      !!wa.verify &&
      !!wa.token &&
      /^v\d+\.\d+$/.test(wa.version) &&
      /^\d+$/.test(wa.number) &&
      wa.number === options.marketing?.[id]?.waNumber &&
      wa.version === options.marketing[id].version &&
      Object.keys(templates).every((k) => template(id, k))
    );
  };
  function snapshot(f, forWorker = false) {
    const id = f.id,
      t = now(),
      d = context(f);
    const list = (q, ...params) => all(q, id, ...params);
    const history = list(
      "SELECT p.id,p.stage,p.source,p.phone,p.budget,p.rev,p.follow,i.created,i.name,a.phone AS agreed,a.WhatsApp AS consent,a.evidence,(SELECT MIN(created) FROM deals WHERE firm=p.firm AND lead=p.id AND closed IS NULL) AS won FROM prospects p JOIN items i ON i.firm=p.firm AND i.id=p.id LEFT JOIN audience a ON a.firm=p.firm AND a.lead=p.id WHERE p.firm=? ORDER BY p.id DESC",
    );
    const predict = conversionModel(history, t);
    const tours = list(
      "SELECT * FROM tours WHERE firm=? ORDER BY at DESC,id DESC",
    );
    const threads = list(
      "SELECT * FROM threads WHERE firm=? ORDER BY received DESC",
    );
    const imported = new Map(d.many("importContact").map((r) => [r.lead, r]));
    const notes = list(
      "SELECT lead,MAX(at) AS last,MAX(id) AS seq FROM history WHERE firm=? AND actor IS NOT NULL GROUP BY lead",
    );
    const deliveries = list(
      "SELECT j.lead,MAX(d.at) AS last FROM deliveries d JOIN journeys j ON j.firm=d.firm AND j.id=d.journey WHERE d.firm=? AND d.channel='WhatsApp' AND d.status IN ('Pending','Sending','Accepted','Review') GROUP BY j.lead",
    );
    const turns = list(
      "SELECT t.lead,MAX(r.at) AS last FROM turns r JOIN threads t ON t.firm=r.firm AND t.id=r.thread WHERE r.firm=? AND t.channel='WhatsApp' AND r.role<>'Buyer' GROUP BY t.lead",
    );
    const last = (rows) => new Map(rows.map((x) => [x.lead, x.last]));
    const staff = last(
        notes.filter((n) => n.seq > (imported.get(n.lead)?.through || 0)),
      ),
      flow = last(deliveries),
      wa = last(turns);
    const group = (rows) => {
      const map = new Map();
      for (const r of rows) {
        if (!map.has(r.lead)) map.set(r.lead, []);
        map.get(r.lead).push(r);
      }
      return map;
    };
    const conversations = group(threads),
      visits = group(tours),
      sent = group(d.many("recovery").reverse());
    const holds = new Set(
      list(
        "SELECT held FROM units WHERE firm=? AND held IS NOT NULL AND untilAt>?",
        t,
      ).map((x) => x.held),
    );
    const rows = [];
    for (const x of history) {
      if (x.won != null || ["Booked", "Lost"].includes(x.stage)) continue;
      const chats = conversations.get(x.id) || [],
        trips = visits.get(x.id) || [],
        trip = trips[0];
      const recent = sent.get(x.id) || [],
        contact = chats.find((c) => c.channel === "WhatsApp");
      const lastInteraction = Math.max(
        imported.get(x.id)?.last || x.created,
        contact?.received || 0,
        staff.get(x.id) || 0,
        trip?.at || 0,
      );
      const days = Math.max(0, Math.floor((t - lastInteraction) / day));
      const missed =
        trip?.status === "No-show" &&
        trip.at <= t - 2 * hour &&
        trip.at > t - 7 * day &&
        (!contact || contact.received <= trip.at);
      const kind = missed
        ? "Missed"
        : days >= 7
          ? "Cold"
          : days >= 2
            ? "Followup"
            : null;
      const key =
        kind + "-" + x.id + "-" + (missed ? trip.id : lastInteraction);
      const block = chats.some((c) => JSON.parse(c.profile).snooze > t)
        ? "Buyer requested time"
        : chats.some((c) => c.mode !== "Auto")
          ? "Human control or opt-out"
          : holds.has(x.id)
            ? "Active hold"
            : trips.some((r) => r.status === "Scheduled")
              ? "Visit scheduled"
              : !x.phone || !x.consent || !x.evidence || x.phone !== x.agreed
                ? "WhatsApp consent required"
                : !kind
                  ? "Not due"
                  : recent.some((r) => r.ref === key)
                    ? "Already attempted"
                    : x.follow > t
                      ? "Staff follow-up planned"
                      : Math.max(flow.get(x.id) || 0, wa.get(x.id) || 0) >
                            t - day || chats.some((c) => c.due)
                        ? "Recent or pending contact"
                        : recent.some((r) => r.at > t - 2 * day) ||
                            recent.filter((r) => r.at > t - 30 * day).length >=
                              2
                          ? "Frequency limit"
                          : null;
      const profile = chats
        .map((c) => JSON.parse(c.profile))
        .find((p) => p.objection);
      const score = Math.max(0, ...chats.map((c) => c.score));
      const priority = Math.min(
        100,
        Math.round(score * 0.5) +
          (x.budget ? 10 : 0) +
          (x.stage === "Negotiation" ? 30 : missed ? 20 : 0) +
          (days < 3 ? 10 : 0),
      );
      rows.push({
        id: x.id,
        rev: x.rev,
        name: x.name,
        source: x.source,
        stage: x.stage,
        kind,
        key,
        days,
        priority,
        objection: profile?.objection,
        block,
        ...(forWorker ? {} : predict(x)),
        text: templates[kind],
        phone: x.phone,
      });
    }
    return rows.sort(
      (a, b) =>
        Number(!!a.block) - Number(!!b.block) || b.priority - a.priority,
    );
  }
  function act(f, u, b, crm) {
    const d = context(f, u),
      id = f.id,
      policy = d.rec("conversionPolicy", "owner");
    const eligible =
      active(f, now()) &&
      permits(f, "whatsapp_ai") &&
      permits(f, "lead_aggregator");
    if (b.op === "state") {
      const units = canBook(f, now())
        ? all(
            "SELECT u.id,u.label,u.price,i.name,s.slug,s.details FROM units u JOIN op_sites s ON s.firm=u.firm AND s.project=u.project JOIN items i ON i.firm=u.firm AND i.id=u.project WHERE u.firm=? AND u.held IS NULL AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.firm=u.firm AND d.unit=u.id AND d.closed IS NULL)",
            id,
          )
            .filter((x) => JSON.parse(x.details).published)
            .map(({ details, ...u }) => u)
        : [];
      return {
        mode: policy?.mode || "Off",
        enabled: eligible,
        ready: eligible && ready(id),
        rows: snapshot(f).map(({ key, phone, ...r }) => r),
        units,
        offers: d
          .many("bookingOffer")
          .reverse()
          .slice(0, 30)
          .map((x) => ({
            ...x,
            status:
              x.status === "Offered" && x.until <= now() ? "Expired" : x.status,
          })),
        log: [...d.many("recovery"), ...d.many("recoveryPreview")]
          .sort((a, b) => b.at - a.at)
          .slice(0, 30),
      };
    }
    if (b.op === "policy") {
      check(
        b.mode === "Off" ||
          (eligible &&
            (b.mode === "Preview" ||
              (b.mode === "Live" && ready(id) && b.confirm === "ENABLE"))),
      );
      d.save(
        "conversionPolicy",
        "owner",
        null,
        null,
        { actor: u.id, mode: b.mode },
        true,
      );
      d.note(null, "Conversion outreach · " + b.mode);
      return {};
    }
    if (b.op === "revoke") {
      const x = d.rec("bookingOffer", String(b.ref));
      check(x?.status === "Offered");
      d.update("bookingOffer", x, { status: "Revoked" });
      d.note(
        x.lead,
        "Booking offer revoked · hold expires at the original time",
      );
      return {};
    }
    check(b.op === "offer" && canBook(f, now()) && b.confirm === "OFFER");
    check(
      [b.lead, b.unit, b.price, b.rev].every(
        (v) => Number.isSafeInteger(Number(v)) && Number(v) >= 0,
      ),
      "Choose a buyer and unit.",
      400,
    );
    const lead = one(
      "SELECT * FROM prospects WHERE firm=? AND id=?",
      id,
      Number(b.lead),
    );
    const unit = one(
      "SELECT u.*,s.slug,s.details FROM units u JOIN op_sites s ON s.firm=u.firm AND s.project=u.project WHERE u.firm=? AND u.id=?",
      id,
      Number(b.unit),
    );
    check(
      lead?.phone &&
        lead.rev === Number(b.rev) &&
        !["Lost", "Booked"].includes(lead.stage) &&
        unit &&
        JSON.parse(unit.details).published &&
        unit.price === Number(b.price),
      "Check buyer, published project and current price.",
      409,
    );
    check(
      !one(
        "SELECT id FROM units WHERE firm=? AND held=? AND untilAt>?",
        id,
        lead.id,
        now(),
      ),
      "Buyer already has a hold.",
      409,
    );
    check(
      !d
        .many("eoi")
        .some((x) => x.project === unit.project && x.status === "Verified"),
      "Process verified EOI priority before offering a unit.",
      409,
    );
    const days = Number(b.days);
    check(Number.isInteger(days) && days >= 1 && days <= 90);
    crm.act({ op: "hold", lead: lead.id, unit: unit.id });
    const until = one(
      "SELECT untilAt FROM units WHERE firm=? AND id=?",
      id,
      unit.id,
    ).untilAt;
    const ref = randomUUID();
    d.save("bookingOffer", ref, lead.id, unit.project, {
      actor: u.id,
      unit: unit.id,
      price: unit.price,
      label: unit.label,
      rev: lead.rev,
      slug: unit.slug,
      status: "Offered",
      until,
      due: now() + days * day,
    });
    d.note(
      lead.id,
      "Booking offer approved for " + unit.label + " · owner #" + u.id,
    );
    return { ref };
  }
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const hourIST = new Date(now() + 19800000).getUTCHours();
      for (const row of all(
        "SELECT firm,body FROM op_records WHERE kind='conversionPolicy'",
      )) {
        const f = firm(row.firm),
          policy = JSON.parse(row.body);
        if (
          !active(f, now()) ||
          !permits(f, "whatsapp_ai") ||
          !permits(f, "lead_aggregator") ||
          policy.mode === "Off" ||
          !one(
            "SELECT role FROM members WHERE firm=? AND user=? AND role='Owner'",
            row.firm,
            policy.actor,
          )
        )
          continue;
        const live = policy.mode === "Live";
        if (live && (hourIST < 10 || hourIST >= 19 || !ready(f.id))) continue;
        const d = context(f);
        for (const pending of d
          .many("recovery")
          .filter((x) => x.status === "Sending" && x.at < now() - 300000))
          tx(() => d.update("recovery", pending, { status: "Review" }));
        const eligible = snapshot(f, true).filter((x) => !x.block);
        if (!live) {
          const seen = new Set(d.many("recoveryPreview").map((x) => x.ref));
          tx(() => {
            for (const x of eligible
              .filter((x) => !seen.has(x.key))
              .slice(0, 100))
              d.save("recoveryPreview", x.key, null, null, {
                kind: x.kind,
                buyer: x.id,
                text: x.text,
                status: "Preview",
              });
          });
          continue;
        }
        const x = eligible[0];
        if (!x) continue;
        const n = template(f.id, x.kind);
        const r = tx(() =>
          d.save("recovery", x.key, x.id, null, {
            kind: x.kind,
            status: "Sending",
            text: x.text,
          }),
        );
        let status = "Review";
        try {
          status = await sender.deliver(f.id, n, {
            phone: x.phone,
            name: x.name,
          });
        } catch {}
        tx(() => {
          d.update("recovery", r, { status });
          d.note(x.id, "WhatsApp recovery · " + x.kind + " · " + status);
        });
      }
    } finally {
      busy = false;
    }
  }
  function buyerLink(f, lead) {
    if (!canBook(f, now())) return null;
    const ctx = context(f);
    const offer = ctx
      .many("bookingOffer")
      .find(
        (x) => x.lead === lead.id && x.status === "Offered" && x.until > now(),
      );
    if (!offer) return null;
    const page = one(
      "SELECT slug,details FROM op_sites WHERE firm=? AND project=?",
      f.id,
      offer.project,
    );
    if (!page || !JSON.parse(page.details).published) return null;
    const valid = bookingPortal({
      f,
      site: { project: offer.project },
      session: { role: "buyer", subject: lead.id, phone: lead.phone },
      b: { op: "home" },
      ctx,
      one,
      all,
      now,
      check,
    });
    return valid.length ? (options.origin || "") + "/p/" + page.slug : null;
  }
  return { act, tick, buyerLink };
}
