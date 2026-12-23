import { randomUUID } from "node:crypto";
const day = 86400000;
const editable = (t) =>
  ["Assigned", "In progress", "Changes requested"].includes(t.status);
const clean = (v, n) =>
  String(v || "")
    .trim()
    .slice(0, n);
const cash = (n) => (n == null ? "Unavailable" : "INR " + (n / 100).toFixed(2));
const month = (n) => new Date(n + 19800000).toISOString().slice(0, 7);
export function inspect(d) {
  const issues = [];
  const text = [d.headline, d.caption, d.cta, d.article, d.description].join(
    " ",
  );
  if (
    /guarantee|assured|risk.free|100\s*%|double your|गारंटी|https?:|www\.|\b\d{10}\b|[\w.-]+@[\w.-]+/i.test(
      text,
    )
  )
    issues.push("Remove promises, links or contact details");
  if (/₹|\b(?:inr|aed|crores?|lakhs?|bhk|sqft)\b|\d\s*%/i.test(text))
    issues.push("Remove price, size and investment claims");
  if (!d.headline || !d.cta || d.caption.length < 30)
    issues.push("Include a headline, 30+ character body and call to action");
  if (
    d.key === "service_seo" &&
    (d.headline.length < 20 ||
      d.headline.length > 65 ||
      d.description.length < 80 ||
      d.description.length > 165 ||
      d.article.length < 200)
  )
    issues.push(
      "Use a 20–65 character title, 80–165 character description and 200+ character article",
    );
  if (d.key === "service_video" && d.caption.length > 210)
    issues.push("Shorten the reel script to 210 characters");
  return issues;
}
export function editDraft(d, b, check) {
  const out = { ...d, engine: "Edited" };
  for (const [k, n] of Object.entries({
    headline: 90,
    caption: 1200,
    cta: 60,
    ...(d.key === "service_seo" ? { description: 165, article: 5000 } : {}),
  })) {
    check(
      typeof b[k] === "string" && b[k].trim() && b[k].length <= n,
      "Check " + k,
      400,
    );
    out[k] = b[k].trim();
  }
  return { ...out, issues: inspect(out) };
}
export function optimize(m, budget) {
  if (budget && m.spend >= budget)
    return "Budget reached. Hold additional spend and reconcile campaign costs.";
  if (!m.spend)
    return "Record campaign spend and verified leads before changing the budget.";
  if (!m.verified)
    return "Hold scaling. Check tracking and compare a second audience against the original.";
  if (!m.visits)
    return "Keep spend flat. Test a site visit CTA and review lead response times.";
  if (!m.bookings)
    return "Review visit feedback and test a follow-up before adding spend.";
  return m.roas >= 1
    ? "Test a second creative with 10% of the remaining budget. Compare cost per verified visit."
    : "Review acquisition costs against bookings before scaling.";
}
function draft(job, copy) {
  const { facts, key, briefAt, plan } = job;
  const d = {
    key,
    briefAt,
    project: facts.project,
    engine: copy.engine,
    theme: copy.theme || "Jade",
    headline: clean(copy.headline, 90),
    cta: clean(copy.cta, 60),
    caption: clean(copy.caption, 1200),
  };
  if (key === "service_seo") {
    d.headline = (facts.project + " | Buyer guide and site visits").slice(
      0,
      65,
    );
    d.description = (
      facts.project +
      " buyer guide. Review project details, compare current availability and prepare for a site visit with the project team."
    ).slice(0, 165);
    d.article = [
      d.caption,
      facts.summary,
      "Before you visit " +
        facts.project +
        ", request the current cost sheet and check the registration details. Ask which units you can view and how the payment schedule works.",
      "At the site, compare the layout with the floor plan. Ask the team to confirm specifications and timelines in writing.",
      d.cta,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  if (key === "service_ads") d.plan = plan;
  return { ...d, issues: inspect(d) };
}
export function fulfilment({
  one,
  all,
  tx,
  firm,
  ops,
  hub,
  now,
  audit,
  check,
  generate,
  charge,
}) {
  let running = false,
    closed = false;
  function context(f, u, ref) {
    const db = ops.context(f, u, true, null),
      growth = hub.scope(f, u, true);
    const pack = db.rec("package", ref),
      c = pack?.campaign && db.rec("campaign", pack.campaign);
    if (!c || c.order !== ref || f.paused || !growth.entitled(c)) return null;
    const cfg = db.rec("manager", ref) || {};
    const tasks = db.many("deliveryTask").filter((t) => t.order === ref);
    return { f, db, growth, c, cfg, tasks, ref };
  }
  function stats({ c, growth, db, f }, period) {
    const m = c.services.includes("ads") ? growth.metrics(c) : null;
    const seo = c.services.includes("seo") ? growth.seo(c) : null;
    const lines = [
      "Reporting month " + period + " (IST)",
      "Service assignments opened this month",
    ];
    const work = db
      .many("deliveryTask")
      .filter((t) => t.campaign === c.ref && month(t.created) === period);
    lines.push(
      ...(work.length
        ? work.map((t) => t.title + " / " + t.status)
        : ["No new assignments"]),
    );
    if (m) {
      const spend = db
        .many("adSpend")
        .filter(
          (x) =>
            x.campaign === c.ref &&
            month(x.at) === period &&
            (!x.amount ||
              one(
                "SELECT id FROM owner_costs WHERE firm=? AND id=? AND voided IS NULL",
                f.id,
                x.cost,
              )),
        );
      const verified = db
        .many("verifiedLead")
        .filter((x) => x.campaign === c.ref && month(x.at) === period);
      lines.push(
        "Monthly spend " +
          cash(spend.reduce((n, x) => n + x.amount, 0)) +
          " / Clicks " +
          spend.reduce((n, x) => n + x.clicks, 0) +
          " / New verifications " +
          verified.length,
        "Campaign to date / Spend " +
          cash(m.spend) +
          " / Leads " +
          m.leads +
          " / Verified " +
          m.verified +
          " / Cost per verified lead " +
          cash(m.cpl),
        "Visits " +
          m.visits +
          " / Bookings " +
          m.bookings +
          " / Booked value " +
          cash(m.revenue) +
          " / ROAS " +
          (m.roas ?? "Unavailable"),
        optimize(m, c.budget),
        ...(c.budget
          ? [
              "Planned cap " +
                cash(c.budget) +
                " / Remaining " +
                cash(Math.max(0, c.budget - m.spend)),
              "Suggested creative test reserve " +
                cash(
                  m.verified && m.visits && m.bookings && Number(m.roas) >= 1
                    ? Math.floor(Math.max(0, c.budget - m.spend) / 10)
                    : 0,
                ),
            ]
          : []),
      );
    }
    if (seo) {
      lines.push(
        "Current SEO checks " +
          seo.tasks.filter((x) => x[1]).length +
          "/" +
          seo.tasks.length,
        ...seo.tasks.filter((x) => !x[1]).map((x) => "Next step / " + x[0]),
      );
      for (const x of seo.records
        .filter((r) => r.period === period)
        .slice(0, 12))
        lines.push(
          x.keyword +
            " / Position " +
            x.position +
            " / Organic visits " +
            x.organic,
        );
    }
    const posts = db
      .many("creative")
      .filter((x) => x.campaign === c.ref && month(x.due) === period);
    lines.push(
      "Calendar items due " +
        posts.length +
        " / Published " +
        posts.filter((x) => x.status === "Published").length,
    );
    return {
      lines,
      project: growth.project(c),
      plan: m ? optimize(m, c.budget) : null,
    };
  }
  function act(f, u, b, pdf) {
    const ref = String(b.ref),
      ctx = context(f, u, ref);
    check(ctx);
    const { cfg, c, db, growth, tasks } = ctx;
    const period = b.period || month(now());
    check(
      typeof period === "string" &&
        /^\d{4}-(0[1-9]|1[012])$/.test(period) &&
        period <= month(now()),
      "Choose a reporting month.",
      400,
    );
    if (pdf)
      return {
        pdf: {
          brand: growth.project(c),
          title: "Client report " + period,
          lines: stats(ctx, period).lines,
        },
      };
    if (b.op === "tracking") {
      check(c.services.includes("ads"));
      const budget = Math.round(Number(b.budget) * 100);
      check(
        /^\d{1,9}(?:\.\d{1,2})?$/.test(String(b.budget)) && budget >= 0,
        "Check the budget.",
        400,
      );
      let network = c.network,
        external = c.external;
      if (b.network !== network || b.external !== external) {
        check(
          network === "Organic" &&
            ["Meta", "Google"].includes(b.network) &&
            typeof b.external === "string" &&
            /^[\w.-]{1,120}$/.test(b.external),
          "Use a valid, unmapped ad identifier. A linked ID is fixed.",
          409,
        );
        check(
          !db
            .many("campaign")
            .some((x) => x.network === b.network && x.external === b.external),
          "This campaign already has an owner.",
          409,
        );
        network = b.network;
        external = b.external;
      }
      db.update("campaign", c, { network, external, budget });
      audit(f.id, u.id, "Updated internal campaign tracking · " + ref);
      return {};
    }
    if (b.op === "state")
      return {
        ...stats(ctx, period),
        tracking: c.services.includes("ads")
          ? { network: c.network, external: c.external, budget: c.budget }
          : null,
        period,
        enabled: !!cfg.enabled,
        language: cfg.language || "English",
        ready: !!(c.active && c.brief),
        tasks: tasks.map((t) => ({
          ref: t.ref,
          version: t.version,
          title: t.title,
          status: t.status,
          phase: t.draft
            ? t.draft.briefAt !== c.brief?.submitted
              ? "Brief changed"
              : t.draft.issues.length
                ? "Needs edits"
                : "Checks passed"
            : t.job?.status || "Waiting",
          created: t.created,
        })),
      };
    if (b.op === "enable" || b.op === "pause") {
      const enabled = b.op === "enable";
      if (enabled)
        check(
          c.active &&
            c.brief &&
            ["English", "Hindi", "Hinglish"].includes(b.language),
          "Complete the Growth Hub brief and select a language.",
          409,
        );
      db.save(
        "manager",
        ref,
        null,
        c.project,
        {
          enabled,
          language: enabled ? b.language : cfg.language || "English",
          token: randomUUID(),
        },
        true,
      );
      audit(
        f.id,
        u.id,
        "Agency automation " + (enabled ? "enabled" : "paused") + " · " + ref,
      );
      return {};
    }
    const t = tasks.find((x) => x.ref === b.task);
    check(t && c.active);
    if (b.op === "reset") {
      check(
        editable(t) &&
          Number(b.version) === t.version &&
          cfg.enabled &&
          (!t.job ||
            t.job.status !== "Generating" ||
            now() - t.job.at > 120000),
        "Refresh the queue and wait for any current job.",
        409,
      );
      db.update("deliveryTask", t, {
        job: null,
        draft: null,
        version: t.version + 1,
      });
      audit(f.id, u.id, "Requested a fresh agency draft · " + t.ref);
      return {};
    }
    const d = t.delivery;
    check(
      b.op === "apply" &&
        t.status === "Done" &&
        d &&
        !t.applied &&
        !inspect(d).length &&
        d.briefAt === c.brief?.submitted,
      "Only a current approved delivery can be applied once.",
      409,
    );
    let target;
    if (d.key === "service_seo") {
      growth.act({
        op: "seo",
        campaign: c.ref,
        title: d.headline,
        description: d.description,
        question: "How can I arrange a visit?",
        answer: d.cta,
      });
      target = "SEO metadata applied";
    } else {
      check(["service_social", "service_video"].includes(d.key));
      growth.act({
        op: "draft",
        campaign: c.ref,
        kind: d.key === "service_video" ? "Reel" : "Post",
        channel: "Instagram",
        headline: d.headline,
        caption: d.caption,
        theme: d.theme,
        cta: d.cta,
        due: now() + day,
      });
      target = "Copied to Growth Hub drafts";
    }
    db.update("deliveryTask", t, { applied: target, version: t.version + 1 });
    return {};
  }
  function claim() {
    for (const row of all(
      "SELECT r.firm,r.ref,r.body FROM op_records r JOIN orders o ON o.ref=r.ref AND o.firm=r.firm WHERE r.kind='manager' AND o.status='Active' AND o.paidto>? ORDER BY r.id",
      now(),
    )) {
      if (!JSON.parse(row.body).enabled) continue;
      const f = firm(row.firm),
        ctx = f && context(f, { id: null }, row.ref);
      if (!ctx?.c.active || !ctx.c.brief) continue;
      const { db, c, cfg, tasks, growth } = ctx;
      for (const t of tasks) {
        if (!editable(t) || t.draft) continue;
        if (t.job) {
          if (t.job.status === "Generating" && now() - t.job.at > 120000)
            db.update("deliveryTask", t, { job: { status: "Interrupted" } });
          continue;
        }
        if (!charge(f.id, f.credits)) {
          db.update("deliveryTask", t, {
            job: { status: "Allowance exhausted" },
          });
          continue;
        }
        const job = { status: "Generating", at: now(), token: randomUUID() };
        db.update("deliveryTask", t, { job });
        const facts = {
          project: growth.project(c),
          summary: clean(growth.site(c)?.summary, 500),
          channel: t.key === "service_seo" ? "Buyer guide" : "Instagram",
          kind: t.key === "service_video" ? "Reel" : "Post",
          language: cfg.language,
          brief: clean(
            [
              t.title,
              month(t.created),
              c.brief.goal,
              c.brief.audience,
              t.feedback,
            ]
              .filter(Boolean)
              .join(" · "),
            600,
          ),
        };
        return {
          firm: f.id,
          ref: row.ref,
          task: t.ref,
          token: job.token,
          config: cfg.token,
          briefAt: c.brief.submitted,
          key: t.key,
          facts,
          plan:
            t.key === "service_ads"
              ? optimize(growth.metrics(c), c.budget)
              : null,
        };
      }
    }
  }
  async function tick() {
    if (closed || running) return;
    running = true;
    try {
      const j = tx(claim);
      if (!j) return;
      let result;
      try {
        result = draft(j, await generate(j.facts));
      } catch {}
      if (closed) return;
      tx(() => {
        const ctx = context(firm(j.firm), { id: null }, j.ref);
        if (!ctx) return;
        const { db, c, cfg, tasks } = ctx;
        const t = tasks.find((x) => x.ref === j.task);
        if (!t || t.job?.token !== j.token) return;
        if (
          !editable(t) ||
          !cfg.enabled ||
          !c.active ||
          cfg.token !== j.config ||
          c.brief?.submitted !== j.briefAt
        )
          result = null;
        db.update("deliveryTask", t, {
          job: { status: result ? "Ready" : "Interrupted" },
          draft: result || null,
          version: t.version + 1,
        });
        audit(
          j.firm,
          null,
          "Agency draft " + (result ? "prepared" : "held") + " · " + t.title,
        );
      });
    } finally {
      running = false;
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
