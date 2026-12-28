import { randomUUID } from "node:crypto";
import { permits } from "./monetization.js";
import { advertiser, reportMessage } from "./ad-providers.js";

const day = 86400000,
  ist = 19800000;
const date = (t) => new Date(t + ist).toISOString().slice(0, 10);
const net = (n) => (n === "Meta" ? "meta" : "googleads");
const money = (n) => "INR " + (n / 100).toFixed(2);
const ratio = (n, d) => (d ? Number((n / d).toFixed(2)) : null);

// Learn a smoothed conversion probability for each audience from observed clicks.
export function targeting(samples, mode, list) {
  const scores = ["Prospecting", "Retargeting"].map((group) => {
    const rows = samples.filter(
      (r) => r.group === group && r.fresh && r.clicks > 0,
    );
    const clicks = rows.reduce((n, x) => n + x.clicks, 0);
    const conversions = rows.reduce(
      (n, x) => n + Math.min(x.leads, x.clicks),
      0,
    );
    return {
      group,
      clicks,
      conversions,
      rate: (conversions + 1) / (clicks + 20),
    };
  });
  const enough = scores.every((s) => s.clicks >= 100);
  const group =
    mode === "Auto"
      ? list && enough && scores[1].rate > scores[0].rate
        ? "Retargeting"
        : "Prospecting"
      : mode;
  return {
    group,
    scores,
    reason:
      mode !== "Auto"
        ? "Owner selection"
        : !list
          ? "No approved list"
          : !enough
            ? "Collect 100 clicks per audience first"
            : "Higher estimated lead rate",
  };
}
export function optimize(p, r, t) {
  if (
    !r?.fresh ||
    !r.matched ||
    r.synced < p.created + 2 * day ||
    r.synced < (p.changed || 0) + day ||
    r.clicks < 100 ||
    r.spend < 3 * p.cpl
  )
    return {
      reason: "Waiting for fresh data, 48 hours, 100 clicks and 3× target CPL",
    };
  if (r.leads * p.cpl >= r.spend || r.collected >= r.spend)
    return { reason: "Target CPL or cash break-even reached" };
  const amount = Math.max(p.floor, Math.ceil(p.daily * 0.9));
  if (amount >= p.daily) return { reason: "Daily floor reached" };
  if (p.changed && t - p.changed < day) return { reason: "24 hour cooldown" };
  return { amount, reason: "High CPL and cash return below spend" };
}
export function performanceEngine({
  one,
  all,
  tx,
  firm,
  ops,
  hub,
  social,
  now,
  check,
  field,
  options,
}) {
  const db = (f, u = { id: null }) => ops.context(f, u, true, null);
  const active = (f) =>
    !!(
      f &&
      !f.paused &&
      f.plan !== "Free" &&
      (!f.expires || f.expires > now()) &&
      permits(f, "service_ads")
    );
  const owner = (id, user) =>
    one(
      "SELECT role FROM members WHERE firm=? AND user=? AND role='Owner'",
      id,
      user,
    );
  const config = (id) => options.social?.performance?.[id] || {};
  function account(f, n) {
    const l = db(f).rec("socialLink", net(n)),
      cfg = config(f.id);
    if (
      l?.ads &&
      cfg.create === true &&
      cfg[net(n)] === l.ads &&
      Number.isSafeInteger(cfg.maxDailyINR) &&
      cfg.maxDailyINR > 0 &&
      social.current(f.id, l) &&
      (n !== "Meta" || (l.write && l.expires > now()))
    )
      return l;
  }
  function reports(f) {
    const d = db(f),
      ctx = hub.scope(f, { id: null }, true);
    const campaigns = d
      .many("campaign")
      .filter(
        (c) =>
          c.active &&
          c.services.includes("ads") &&
          ["Meta", "Google"].includes(c.network) &&
          ctx.entitled(c),
      );
    const plans = d.many("adPlan");
    const out = [];
    // Use the latest touch before booking across networks, including unmapped ads.
    const touches = all(
      "SELECT id,lead,network,campaign,at FROM ad_events WHERE firm=? AND at>=? ORDER BY at DESC,id DESC",
      f.id,
      now() - 8 * day,
    );
    const sales = all(
      "SELECT d.id,d.lead,d.created,d.price,u.project,COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.firm=d.firm AND r.deal=d.id),0) AS collected FROM deals d JOIN units u ON u.firm=d.firm AND u.id=d.unit WHERE d.firm=? AND d.closed IS NULL AND d.created>=?",
      f.id,
      now() - 8 * day,
    );
    const byLead = new Map();
    for (const touch of touches) {
      if (!byLead.has(touch.lead)) byLead.set(touch.lead, []);
      byLead.get(touch.lead).push(touch);
    }
    const attributed = sales.map((x) => ({
      ...x,
      touch: byLead.get(x.lead)?.find((a) => a.at <= x.created),
    }));
    for (const c of campaigns) {
      const l = d.rec("socialLink", net(c.network)),
        s = d.rec("socialInsights", c.ref);
      if (!s || !l || s.revision !== l.revision) continue;
      const start = Date.parse(s.since + "T00:00:00+05:30");
      const matches = (a) =>
        a &&
        a.network === c.network &&
        a.campaign === c.external &&
        a.at >= start &&
        a.at <= s.synced;
      const leads = new Set(touches.filter(matches).map((x) => x.lead)).size;
      const deals = attributed.filter(
        (x) =>
          x.project === c.project && matches(x.touch) && x.created <= s.synced,
      );
      const collected = deals.reduce((n, x) => n + x.collected, 0),
        booked = deals.reduce((n, x) => n + x.price, 0);
      const p = plans.find((p) => p.mapping === c.ref);
      if (p && p.destination !== l.ads) continue;
      out.push({
        ref: c.ref,
        name: c.name,
        network: c.network,
        project: c.project,
        group: p?.target.group,
        matched: s.matched,
        synced: s.synced,
        fresh:
          !l.error && s.until === date(now()) && now() - s.synced < 1800000,
        demo: c.demo === true && l.demo === true && s.demo === true,
        daily: c.demo === true && l.demo === true && s.demo === true ? s.daily : undefined,
        views: s.views,
        spend: s.spend,
        clicks: s.clicks,
        leads,
        bookings: deals.length,
        booked,
        collected,
        cpl: ratio(s.spend, leads),
        cashROAS: ratio(collected, s.spend),
        bookedROAS: ratio(booked, s.spend),
      });
    }
    return out;
  }
  function summary(rows) {
    const valid = rows.filter((x) => x.fresh && x.matched);
    const sum = (k) => valid.reduce((n, x) => n + x[k], 0);
    const spend = sum("spend"),
      cash = sum("collected");
    return (
      date(now()) +
      " | 7d | " +
      valid.length +
      "/" +
      rows.length +
      " synced with activity | Spend " +
      money(spend) +
      " | Campaign leads " +
      sum("leads") +
      " | Bookings " +
      sum("bookings") +
      " | Cash " +
      money(cash) +
      " | Cash ROAS " +
      (ratio(cash, spend) === null ? "n/a" : ratio(cash, spend) + "x")
    );
  }
  function destination(f, user) {
    const c = options.marketing?.[f.id],
      r = c?.performanceReport;
    return options.origin &&
      c?.live === true &&
      c.waToken &&
      /^\d+$/.test(c.waNumber) &&
      /^v\d+\.\d+$/.test(c.version) &&
      r?.owner === user &&
      r.consent === true &&
      /^\d{8,15}$/.test(r.phone) &&
      /^[a-z0-9_]+$/.test(r.template) &&
      /^[a-z]{2}(_[A-Z]{2})?$/.test(r.language) &&
      permits(f, "whatsapp_ai")
      ? c
      : null;
  }
  function act(f, u, b) {
    const id = f.id,
      d = db(f, u),
      cfg = config(id);
    const pref = d.rec("adDigest", "owner"),
      dest = destination(f, u.id);
    if (b.op === "state") {
      const rows = reports(f),
        sites = new Map(
          all("SELECT project,slug FROM op_sites WHERE firm=?", id).map((x) => [
            x.project,
            x.slug,
          ]),
        ),
        accounts = { Meta: account(f, "Meta"), Google: account(f, "Google") };

      return {
        active: active(f),
        projects: all(
          "SELECT id,name FROM items WHERE firm=? AND kind='projects' ORDER BY id",
          id,
        ),
        rows,
        summary: summary(rows),
        reports: d.many("adReport").slice(-7).reverse(),
        enabled: !!pref?.enabled,
        hour: pref?.hour ?? 9,
        phone: dest?.performanceReport.phone.slice(-4),
        max: cfg.maxDailyINR,
        plans: d
          .many("adPlan")
          .reverse()
          .map((p) => {
            const l = accounts[p.network];
            const site = sites.get(p.project);
            return {
              landing:
                site && options.origin
                  ? options.origin + "/p/" + site + "?pillar_ad=" + p.ref
                  : null,
              ...p,
              account: l?.ads,
              revision: l?.revision,
              canOptimize: !!(
                l &&
                cfg.optimize === true &&
                l.revision === p.binding
              ),
              suggestion: optimize(
                p,
                rows.find((x) => x.ref === p.mapping),
                now(),
              ),
            };
          }),
      };
    }
    if (b.op === "digest") {
      const enabled = b.confirm === "REPORT";
      check(
        b.confirm === "STOP" ||
          (active(f) &&
            enabled &&
            dest &&
            /^([0-9]|1[0-9]|2[0-3])$/.test(String(b.hour))),
      );
      d.save(
        "adDigest",
        "owner",
        null,
        null,
        {
          enabled,
          hour: enabled ? Number(b.hour) : 9,
          actor: u.id,
          recipient: enabled ? dest.performanceReport.phone : null,
        },
        true,
      );
      d.note(null, "Performance digest " + (enabled ? "enabled" : "stopped"));
      return {};
    }
    if (b.op === "draft") {
      check(active(f) && d.many("adPlan").length < 100);
      const project = Number(b.project),
        network = b.network,
        mode = b.mode;
      check(
        Number.isSafeInteger(project) && project > 0,
        "Choose a project.",
        400,
      );
      const site = one(
        "SELECT name FROM items WHERE firm=? AND kind='projects' AND id=?",
        id,
        project,
      );
      check(
        site &&
          ["Google", "Meta"].includes(network) &&
          ["Auto", "Prospecting", "Retargeting"].includes(mode),
      );
      const amount = (v) => {
        check(
          /^\d{1,7}$/.test(String(v)) && +v > 0,
          "Use positive whole rupees.",
          400,
        );
        return Number(v) * 100;
      };
      const daily = amount(b.daily),
        floor = amount(b.floor),
        cpl = amount(b.cpl);
      check(floor <= daily, "Floor exceeds budget.", 400);
      const list = String(b.list || "").trim();
      check(
        (!list || (/^\d{1,30}$/.test(list) && b.consent === "YES")) &&
          (mode !== "Retargeting" || list),
        "Retargeting needs an approved provider list and consent.",
        400,
      );
      const target = targeting(
        reports(f).filter(
          (x) => x.network === network && x.project === project,
        ),
        mode,
        list,
      );
      const ref = randomUUID(),
        label = field(b.name, 60) + " · " + ref.slice(0, 8);
      const body = {
        label,
        network,
        mode,
        target,
        list: target.group === "Retargeting" ? list : "",
        daily,
        floor,
        cpl,
        status: "Draft",
        created: now(),
        actor: u.id,
        version: 1,
      };
      if (network === "Meta") {
        check(
          /^\d{1,30}$/.test(b.creative),
          "Enter an approved Meta creative ID.",
          400,
        );
        body.creative = String(b.creative);
      } else {
        let url;
        try {
          url = new URL(field(b.url, 500));
        } catch {
          check(false, "Check landing page URL.", 400);
        }
        check(
          /^https:\/\//.test(b.url) &&
            !url.username &&
            !url.password &&
            url.hostname !== "invalid.invalid",
          "Use a public HTTPS landing page.",
          400,
        );
        const city = field(b.city, 28);
        check(/^[\p{L}\p{M} ]+$/u.test(city), "Check city name.", 400);
        const units = all(
          "SELECT layout FROM units WHERE firm=? AND project=? AND id NOT IN (SELECT unit FROM deals WHERE firm=? AND closed IS NULL)",
          id,
          project,
          id,
        );
        const layouts = [
          ...new Set(
            units
              .map((x) =>
                x.layout.match(/\b[1-9]\s*BHK\b/i)?.[0]?.toLowerCase(),
              )
              .filter(Boolean),
          ),
        ];
        body.keywords = [
          "flats in " + city,
          "homes for sale in " + city,
          ...layouts.slice(0, 4).map((x) => x + " in " + city),
        ];
        if (url.origin === options.origin && url.pathname.startsWith("/p/")) {
          check(
            one(
              "SELECT project FROM op_sites WHERE firm=? AND project=? AND slug=?",
              id,
              project,
              url.pathname.slice(3),
            ),
            "Choose this project's microsite.",
            400,
          );
          url.searchParams.set("pillar_ad", ref);
        }
        body.url = url.href;
        body.titles = [b.h1, b.h2, b.h3].map((x) => field(x, 30));
        body.descriptions = [b.d1, b.d2].map((x) => field(x, 90));
        check(
          new Set(body.titles).size === 3 &&
            new Set(body.descriptions).size === 2,
          "Use unique ad copy.",
          400,
        );
      }
      d.save("adPlan", ref, null, project, body);
      d.note(null, "Campaign drafted · " + label);
      return { ref };
    }
    const p = d.rec("adPlan", String(b.ref));
    check(
      p && p.version === Number(b.version),
      "Refresh campaign status.",
      409,
    );
    const l = account(f, p.network);
    let patch;
    if (b.op === "cancel") {
      check(["Draft", "Queued"].includes(p.status));
      patch = { status: "Cancelled" };
    } else if (b.op === "queue") {
      check(
        active(f) &&
          p.status === "Draft" &&
          b.confirm === "CREATE" &&
          l &&
          l.ads === b.account &&
          l.revision === b.revision &&
          p.daily <= cfg.maxDailyINR * 100 &&
          d.many("campaign").length < 100,
        "Check spending ceiling, connection and approval.",
      );
      patch = {
        status: "Queued",
        binding: l.revision,
        actor: u.id,
        queued: now(),
        destination: l.ads,
      };
    } else {
      check(p.status === "Created" && b.op === "auto");
      const auto = b.confirm === "REDUCE";
      check(
        b.confirm === "STOP" ||
          (auto &&
            active(f) &&
            cfg.optimize === true &&
            l &&
            l.revision === p.binding),
      );
      patch = { auto, actor: u.id };
    }
    d.update("adPlan", p, { ...patch, version: p.version + 1 });
    d.note(null, "Campaign " + b.op + " · " + p.label);
    return {};
  }
  async function work(f, p) {
    const id = f.id,
      d = db(f),
      cfg = config(id);
    const create = p.status === "Queued";
    if (!create && !(p.status === "Created" && p.auto)) {
      if (
        ["Creating", "Reducing"].includes(p.status) &&
        now() - p.started > 300000
      )
        tx(() => d.update("adPlan", p, { status: "Review", auto: false }));
      return;
    }
    function valid() {
      const fresh = firm(id),
        l = account(fresh, p.network),
        row = d.rec("adPlan", p.ref);
      const c = p.mapping && d.rec("campaign", p.mapping);
      return (
        active(fresh) &&
        owner(id, p.actor) &&
        l &&
        l.revision === p.binding &&
        l.ads === p.destination &&
        p.daily <= cfg.maxDailyINR * 100 &&
        row.version === p.version &&
        (create
          ? now() - p.queued < 900000
          : cfg.optimize === true &&
            c?.active &&
            c.external === p.remote.external &&
            c.network === p.network &&
            c.project === p.project &&
            hub.scope(fresh, { id: null }, true).entitled(c))
      );
    }
    if (!valid()) {
      tx(() =>
        d.update("adPlan", p, {
          status: create ? "Draft" : "Created",
          auto: false,
          version: p.version + 1,
        }),
      );
      return;
    }
    const next = create
      ? null
      : optimize(
          p,
          reports(f).find((x) => x.ref === p.mapping),
          now(),
        ).amount;
    if (!create && !next) return;
    tx(() =>
      d.update("adPlan", p, {
        status: create ? "Creating" : "Reducing",
        started: now(),
      }),
    );
    let remote;
    try {
      const l = await social.access(id, account(f, p.network));
      const api = advertiser(options, l, p, valid);
      if (create) remote = await api.create();
      else await api.reduce(next);
      tx(() => {
        check(valid());
        const patch = { version: p.version + 1, status: "Created" };
        if (create) {
          const result = hub.scope(firm(id), { id: p.actor }, true).act({
            op: "create",
            project: p.project,
            name: p.label,
            editor: p.actor,
            network: p.network,
            external: remote.external,
            ads: true,
            posts: 0,
            reels: 0,
            budget: (p.daily * 30) / 100,
          });
          Object.assign(patch, { remote, mapping: result.ref, created: now() });
          const link = account(f, p.network);
          d.update("socialLink", link, { next: now() });
        } else Object.assign(patch, { daily: next, changed: now() });
        d.update("adPlan", p, patch);
        d.note(
          null,
          (create
            ? "Paused campaign created"
            : "Budget reduced to " + money(next)) +
            " · " +
            p.label,
        );
      });
    } catch {
      tx(() => {
        d.update("adPlan", p, {
          status: "Review",
          remote: remote || p.remote,
          auto: false,
          version: p.version + 1,
        });
        d.note(null, "Verify provider before retry · " + p.label);
      });
    }
  }
  async function digest(f) {
    const id = f.id,
      d = db(f),
      pref = d.rec("adDigest", "owner"),
      key = date(now());
    if (
      !pref?.enabled ||
      !active(f) ||
      !owner(id, pref.actor) ||
      new Date(now() + ist).getUTCHours() !== pref.hour ||
      d.rec("adReport", key)
    )
      return;
    const c = destination(f, pref.actor);
    if (!c || c.performanceReport.phone !== pref.recipient) return;
    const text = summary(reports(f));
    const r = tx(() =>
      d.save("adReport", key, null, null, { text, status: "Sending" }),
    );
    let status = "Accepted";
    try {
      await reportMessage(options.transport || fetch, c, text);
    } catch {
      status = "Review";
    }
    tx(() => d.update("adReport", r, { status }));
  }
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      for (const { firm: id } of all(
        "SELECT DISTINCT firm FROM op_records WHERE kind IN ('adPlan','adDigest')",
      )) {
        const f = firm(id);
        if (!active(f)) continue;
        for (const p of db(f).many("adPlan"))
          if (p.auto || ["Queued", "Creating", "Reducing"].includes(p.status))
            await work(firm(id), db(f).rec("adPlan", p.ref));
        await digest(firm(id));
      }
    } finally {
      busy = false;
    }
  }
  return { act, tick };
}
