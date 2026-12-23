import { agency } from "./agency.js";
import { randomUUID } from "node:crypto";
import { estimate } from "./public/estimate.js";
const day = 86400000;
const services = {
  service_ads: "Prepare campaign, tracking and weekly performance report",
  service_seo: "Audit local search and plan four monthly articles",
  service_social: "Collect brand assets and plan 15 monthly posts",
  service_video: "Collect footage and plan 12 reels and two walkthroughs",
};

export const permits = (f, ...keys) =>
  !f?.features || keys.some((k) => f.features.includes(k));
export function termEnd(ms, cycle, months = 1) {
  const d = new Date(ms),
    original = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + (cycle === "Annual" ? 12 : months));
  const end = new Date(d);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(original, end.getUTCDate()));
  return d.getTime();
}
export function monetization({ one, all, run, check, now, audit, options }) {
  const rows = (id, kind) =>
    all(
      "SELECT ref,body FROM op_records WHERE firm=? AND kind=? ORDER BY id DESC",
      id,
      kind,
    ).map((x) => ({ ...JSON.parse(x.body), ref: x.ref }));
  const read = (id, kind, ref) =>
    JSON.parse(
      one(
        "SELECT body FROM op_records WHERE firm=? AND kind=? AND ref=?",
        id,
        kind,
        ref,
      )?.body || "null",
    );
  const save = (id, kind, ref, data, p = null) =>
    run(
      "INSERT INTO op_records(firm,kind,ref,project,body,at) VALUES(?,?,?,?,?,?)",
      id,
      kind,
      ref,
      p,
      JSON.stringify(data),
      now(),
    );
  const write = (id, kind, ref, data) =>
    run(
      "UPDATE op_records SET body=? WHERE firm=? AND kind=? AND ref=?",
      JSON.stringify(data),
      id,
      kind,
      ref,
    );
  const find = (o) =>
    o && !o.plan && !o.credits ? read(o.firm, "package", o.ref) : null;
  const listing = (id) =>
    all(
      "SELECT o.ref,o.status,o.provider,o.amount,o.paidto,o.created,r.body FROM orders o JOIN op_records r ON r.firm=o.firm AND r.kind='package' AND r.ref=o.ref WHERE o.firm=? ORDER BY o.created DESC",
      id,
    ).map(({ body, ...x }) => ({ ...x, ...JSON.parse(body) }));
  function flags(f) {
    const packages = listing(f.id);
    const valid = packages.filter(
      (x) => x.status === "Active" && x.paidto > now(),
    );
    if (valid.length) {
      const set = new Set(
        valid
          .filter(
            (x) =>
              !x.quote.baseOrder ||
              valid.some((y) => y.ref === x.quote.baseOrder),
          )
          .flatMap((x) => x.quote.keys),
      );
      if (!set.has("cp_portal")) set.delete("cp_marketing_kit");
      return [...set];
    }
    if (
      packages.some(
        (x) => x.status === "Active" || (x.activated && f.plan === "Free"),
      )
    )
      return [];
    if (options.packageOnly && f.plan === "Free") return [];
    return null;
  }
  const active = (id) =>
    one(
      "SELECT ref FROM orders WHERE firm=? AND credits=0 AND plan IS NULL AND status IN ('Pending','Creating','Review','Active','Past due')",
      id,
    );
  function pricing(id) {
    const held = listing(id).filter(
      (p) => p.status === "Active" && p.paidto > now(),
    );
    const p = held.find((x) => x.quote.keys.includes("lead_aggregator"));
    if (!p) return null;
    const days = Math.round((p.paidto - (p.periodStart || p.activated)) / day);
    return {
      ref: p.ref,
      keys: held.flatMap((x) => x.quote.keys),
      cycle: p.quote.cycle,
      currency: p.quote.currency,
      mode: p.quote.mode,
      end: p.paidto,
      days,
      remaining:
        p.paidto - now() < 3600000
          ? 0
          : Math.min(days, Math.ceil((p.paidto - now()) / day)),
    };
  }
  function price(id, b) {
    const saved = JSON.parse(
      one("SELECT quote FROM estimates WHERE firm=?", id)?.quote || "null",
    );
    check(saved, "Save the package first.", 409);
    const context = pricing(id),
      q = estimate(saved, context, options.moduleRates);
    check(
      JSON.stringify(q) === JSON.stringify(saved) &&
        b.amount === q.total &&
        b.quote &&
        JSON.stringify(estimate(b.quote, context, options.moduleRates)) ===
          JSON.stringify(q),
      "Selection or price changed. Save and confirm again.",
      409,
    );
    check(
      b.provider === "stripe" || q.currency === "INR",
      "Use Stripe for AED.",
      400,
    );
    const project = Number(b.project || 0);
    check(
      project === 0 ||
        (Number.isSafeInteger(project) &&
          one(
            "SELECT id FROM items WHERE firm=? AND id=? AND kind='projects'",
            id,
            project,
          )),
      "Select your own project.",
      400,
    );
    const f = one("SELECT * FROM firms WHERE id=?", id);
    const past = listing(id);
    check(
      f.plan === "Free" ||
        past.some((x) => x.status === "Active") ||
        one(
          "SELECT firm FROM trial_grants WHERE firm=? AND ends=?",
          id,
          f.expires,
        ),
      "Finish your existing plan before switching.",
      409,
    );
    check(
      !past.some((x) => x.status === "Past due"),
      "Resolve past due renewals first.",
      409,
    );
    const held = past
      .filter((x) => x.status === "Active" && x.paidto > now())
      .flatMap((x) => x.quote.keys);
    check(
      !q.keys.some((k) => held.includes(k)),
      "Already active. Select only additional modules.",
      409,
    );
    check(
      !b.recurring || (b.recurring === true && !q.baseOrder),
      "Prorated additions are one-time only.",
      400,
    );
    return {
      ...(b.recurring ? { recurring: true, renewal: "Pending" } : {}),
      quote: q,
      project: project || null,
      items: options.moduleRates.rows
        .filter((x) => q.keys.includes(x[0]))
        .map(([k, name, inr, aed]) => ({
          key: k,
          name,
          price: 100 * (q.currency === "INR" ? inr : aed),
        })),
    };
  }
  function store(id, ref, p) {
    save(id, "package", ref, p, p.project);
  }
  function sync(id) {
    const ends = one(
      "SELECT MAX(paidto) n FROM orders WHERE firm=? AND plan IS NULL AND credits=0 AND status='Active' AND paidto>?",
      id,
      now(),
    ).n;
    run(
      "UPDATE firms SET plan=?,expires=?,requested=NULL WHERE id=?",
      ends ? "Growth" : "Free",
      ends || null,
      id,
    );
  }
  const team = agency({
    one,
    all,
    run,
    check,
    read,
    write,
    audit,
    now,
    options,
  });
  function renewal(o, renewal) {
    const p = find(o);
    if (!p?.recurring || p.renewal === "Ended") return;
    if (p.renewal === "Ending" && renewal === "Past due") return;
    write(o.firm, "package", o.ref, { ...p, renewal });
    if (
      ["Ended", "Ending"].includes(renewal) &&
      (!o.paidto || o.paidto <= now())
    )
      close(o, "Expired");
    audit(o.firm, null, "Renewal · " + renewal);
  }
  function deliverMonth(o, pack, p, campaign, keys, t, end, slot) {
    const id = o.firm;
    for (const key of keys) {
      const ref = randomUUID(),
        assignee = team.pick(key, id);
      save(
        id,
        "deliveryTask",
        ref,
        {
          order: o.ref,
          campaign,
          key,
          title: pack.items.find((item) => item.key === key).name,
          instructions: services[key],
          assignee,
          status: "Assigned",
          created: t,
          slot,
          due: team.deadline(key, t),
          periodEnd: end,
          version: 1,
        },
        p,
      );
      audit(
        id,
        null,
        pack.items.find((item) => item.key === key).name +
          " delivery · " +
          (assignee ? "assigned to agency #" + assignee : "agency queue"),
      );
    }
  }
  // Anchor on the paid date so a short February never shifts March's date.
  function monthly() {
    for (const o of all(
      "SELECT o.ref,o.firm,o.paidto,r.body FROM orders o JOIN firms f ON f.id=o.firm JOIN op_records r ON r.kind='package' AND r.ref=o.ref AND r.firm=o.firm WHERE o.status='Active' AND f.paused=0 AND o.paidto>?",
      now(),
    )) {
      const pack = JSON.parse(o.body);
      if (!pack.campaign || pack.quote.cycle !== "Annual") continue;
      const start = pack.periodStart || pack.activated;
      let slot = pack.monthSlot || 0;
      while (slot < 11 && termEnd(start, "Monthly", slot + 1) <= now()) {
        slot++;
        const at = termEnd(start, "Monthly", slot);
        if (at >= o.paidto) break;
        deliverMonth(
          o,
          pack,
          pack.project,
          pack.campaign,
          pack.quote.keys.filter((k) => services[k]),
          at,
          o.paidto,
          slot,
        );
        write(o.firm, "package", o.ref, { ...pack, monthSlot: slot });
      }
    }
  }
  function activate(o, pack, e) {
    const id = o.firm,
      t = now(),
      end = pack.recurring
        ? e.end * 1000
        : pack.quote.ends || termEnd(t, pack.quote.cycle);
    run(
      "UPDATE orders SET status='Active',paidto=?,url=NULL WHERE ref=?",
      end,
      o.ref,
    );
    const keys = pack.quote.keys.filter((k) => services[k]);
    const campaign = keys.length ? pack.campaign || randomUUID() : null;
    let p = pack.project;
    if (campaign) {
      if (!p)
        p =
          one(
            "SELECT id FROM items WHERE firm=? AND kind='projects' ORDER BY id LIMIT 1",
            id,
          )?.id ||
          run(
            "INSERT INTO items(firm,kind,name,created) VALUES(?,'projects',?,?)",
            id,
            "Growth onboarding",
            t,
          ).lastInsertRowid;
      if (!pack.campaign) {
        const editor = one(
          "SELECT user FROM members WHERE firm=? AND role='Owner' ORDER BY user LIMIT 1",
          id,
        ).user;
        save(
          id,
          "campaign",
          campaign,
          {
            order: o.ref,
            name: "Service kickoff · " + o.ref.slice(0, 8),
            network: "Organic",
            external: "package-" + o.ref,
            editor,
            services: keys.map((k) => k.slice(8)),
            budget: 0,
            posts: keys.includes("service_social") ? 15 : 0,
            reels: keys.includes("service_video") ? 12 : 0,
            active: true,
            brief: null,
          },
          p,
        );
        save(
          id,
          "agencyTask",
          randomUUID(),
          {
            campaign,
            editor,
            text: "Complete the kickoff brief and add approved assets",
          },
          p,
        );
      }
      deliverMonth(o, pack, p, campaign, keys, t, end, 0);
    }
    write(id, "package", o.ref, {
      ...pack,
      project: p,
      campaign,
      ...(pack.recurring
        ? { renewal: "On", cycles: (pack.cycles || 0) + 1 }
        : {}),
      monthSlot: 0,
      periodStart: pack.recurring ? e.start * 1000 : t,
      activated: t,
      payment: e.payment,
    });
    sync(id);
    audit(id, null, "Package activated · " + pack.quote.keys.join(", "));
  }
  function close(o, status) {
    const id = o.firm,
      p = find(o);
    run("UPDATE orders SET status=?,url=NULL WHERE ref=?", status, o.ref);
    if (p?.campaign) {
      const c = read(id, "campaign", p.campaign);
      if (c)
        write(id, "campaign", p.campaign, {
          ...c,
          active: false,
          hash: null,
          expires: 0,
        });
      for (const x of rows(id, "deliveryTask").filter(
        (x) => x.order === o.ref && !["Done", "Cancelled"].includes(x.status),
      ))
        write(id, "deliveryTask", x.ref, {
          ...x,
          status: "Cancelled",
          version: x.version + 1,
        });
    }
    if (o.status === "Active" && status !== "Refunded") sync(id);
    if (status === "Refunded" && o.status === "Active") {
      for (const add of listing(id).filter(
        (x) =>
          x.status === "Active" &&
          (x.quote.baseOrder === o.ref ||
            (p.quote.keys.includes("cp_portal") &&
              x.quote.baseOrder &&
              x.quote.keys.includes("cp_marketing_kit"))),
      )) {
        run("UPDATE orders SET status='Review' WHERE ref=?", add.ref);
        audit(
          id,
          null,
          "Dependent software requires reconciliation · " + add.ref,
        );
      }
      sync(id);
    }
    team.rebalance();
    audit(id, null, "Package " + status + " · " + o.ref);
  }
  function tick() {
    for (const o of all(
      "SELECT * FROM orders WHERE plan IS NULL AND credits=0 AND status='Active' AND paidto<=?",
      now(),
    )) {
      const p = find(o);
      if (p?.recurring && !["Ending", "Ended"].includes(p.renewal)) {
        run("UPDATE orders SET status='Past due' WHERE ref=?", o.ref);
        renewal(o, "Past due");
        sync(o.firm);
        team.rebalance();
      } else close(o, "Expired");
    }
    monthly();
    team.tick();
  }
  function state(id) {
    const tasks = rows(id, "deliveryTask");
    const payments = all(
      "SELECT c.ref,c.payment,c.at,c.amount,c.periodend FROM charges c JOIN orders o ON o.ref=c.ref WHERE o.firm=? AND o.credits=0 AND o.plan IS NULL AND c.periodend IS NOT NULL ORDER BY c.at DESC",
      id,
    );

    return listing(id).map((p) => ({
      ...p,
      payments: payments.filter((x) => x.ref === p.ref),
      tasks: tasks
        .filter((t) => t.order === p.ref)
        .map(
          ({
            ref,
            title,
            status,
            due,
            version,
            note,
            url,
            feedback,
            history,
            level,
            created,
            delivery,
            applied,
            slot,
          }) => ({
            ref,
            title,
            status,
            due,
            version,
            note,
            url,
            feedback,
            history,
            level,
            created,
            delivery,
            applied,
            slot,
          }),
        ),
    }));
  }
  function receipt(id, ref) {
    const p = listing(id).find((x) => x.ref === ref && x.activated);
    check(p);
    const q = p.quote,
      m = (n) => q.currency + " " + (n / 100).toFixed(2);
    return {
      pdf: {
        brand: "Pillar · Package billing",
        title: "Payment receipt",
        lines: [
          one("SELECT name FROM firms WHERE id=?", id).name,
          "Order " + ref,
          p.provider + " / " + p.payment,
          "Paid " + new Date(p.activated).toISOString() + " · " + p.status,
          "Term through " + new Date(p.paidto).toISOString(),
          ...p.items.map((x) => x.name + " · " + m(x.price) + " / month"),
          "Base " + m(q.base) + "   Annual discount " + m(q.annual),
          "Bundle discount " + m(q.bundle) + "   Estimated tax " + m(q.tax),
          "Total " + m(q.total),
          "Payment record only. No statutory tax invoice issued.",
        ],
      },
    };
  }
  return {
    pricing,
    find,
    store,
    active,
    price,
    activate,
    close,
    state,
    ...team,
    tick,
    renewal,
    receipt,
    flags,
  };
}
export const erpTabs = [
  "microsite_costsheet",
  "cp_portal",
  "geo_checkin",
  "inventory_clp",
  "incentive_split",
  "resale_vault",
  "eoi_queue",
  "dsa_copilot",
  "microsite_costsheet",
  "cp_marketing_kit",
];
const erpGroups = [
  ["site", "spec", "quote", "access"],
  ["register", "sanction"],
  ["pass", "checkin"],
  ["hold", "milestone"],
  ["split", "release", "payroll", "exportPayroll"],
  ["parse", "vault", "review", "dismiss"],
  ["eoi", "verify", "reject", "skip", "refund", "allot"],
  ["loan", "document", "advance"],
  [],
  ["kit"],
];
export function enforce(f, action, b, check) {
  if (!f.features) return;
  const allowed = (...keys) =>
    check(
      permits(f, ...keys),
      "This module is not active. Open Plans to review your package.",
      403,
    );
  if (["ai", "permit"].includes(action)) allowed("whatsapp_ai");
  if (action === "media") {
    if (b.kind === "voice")
      allowed("whatsapp_ai", "call_digest", "native_lite_crm");
    else allowed("whatsapp_ai", "call_digest");
  }
  if (action === "comm") allowed("call_digest");
  if (action === "growth")
    allowed("service_ads", "service_seo", "service_video", "service_social");
  if (action === "bi" || action === "biauth" || action === "crew")
    allowed("native_lite_crm");
  if (action === "flow") allowed("lead_aggregator");
  if (action === "crm") {
    if (b.op === "project") return;
    if (["lead", "note", "update"].includes(b.op))
      allowed("lead_aggregator", "service_ads", "native_lite_crm");
    else if (["visit", "visitstatus"].includes(b.op))
      allowed("native_lite_crm", "geo_checkin");
    else if (["broker", "editbroker", "payout"].includes(b.op))
      allowed("cp_portal");
    else if (["stage", "reminder", "reassign"].includes(b.op))
      allowed("native_lite_crm");
    else if (["unit", "stock"].includes(b.op))
      allowed(
        "inventory_clp",
        "microsite_costsheet",
        "eoi_queue",
        "whatsapp_ai",
      );
    else allowed("inventory_clp");
  }
  if (action === "add" && b.kind === "leads")
    allowed("lead_aggregator", "service_ads");
  if (action === "erp") {
    if (b.op === "state" || b.op === "file") return allowed(...erpTabs);
    if (b.op === "paper")
      return allowed(
        {
          quote: "microsite_costsheet",
          demand: "inventory_clp",
          receipt: "inventory_clp",
          ledger: "inventory_clp",
          eoi: "eoi_queue",
          sanction: "cp_portal",
        }[b.kind],
      );
    const index = erpGroups.findIndex((g) => g.includes(b.op));
    allowed(erpTabs[index]);
    if (b.op === "access" && b.role === "partner") allowed("cp_portal");
  }
}
export function filteredERP(f, d) {
  if (!f.features) return d;
  const groups = {
    sites: 0,
    specs: 0,
    quotes: 0,
    claims: 1,
    sanctions: 1,
    checkins: 2,
    demands: 3,
    holds: 3,
    splits: 4,
    vault: 5,
    forwards: 5,
    queue: 6,
    loans: 7,
    kits: 9,
  };
  for (const [k, n] of Object.entries(groups))
    if (!permits(f, erpTabs[n])) d[k] = [];
  if (d.alerts)
    d.alerts = d.alerts.filter((a) =>
      permits(
        f,
        erpTabs[
          {
            DemandIssued: 3,
            PaymentReminder: 3,
            QuoteReady: 0,
            VisitFeedback: 2,
            LoanChecklist: 7,
            LoanOverdue: 7,
            EOIVerified: 6,
          }[a.event]
        ],
      ),
    );
  return d;
}
