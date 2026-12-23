import { permits } from "./monetization.js";
export const inbound37 = [
  "exotel",
  "myoperator",
  "knowlarity",
  "searchconsole",
  "businessprofile",
  "settlements",
  "taxack",
];
export function adapter(k, b) {
  const x = b.data?.[0] || b.enquiry || b;
  const cols = {
    exotel: ["From", "CallerName"],
    myoperator: ["caller_number", "caller_name"],
    knowlarity: ["customer_number", "customer_name"],
    zoho: ["Mobile", "Last_Name"],
    salesforce: ["Phone", "Name"],
    leadsquared: ["Phone", "FirstName"],
    "sell-do": ["mobile", "full_name"],
    "99acres": ["MOBILE", "NAME"],
    magicbricks: ["sender_mobile", "sender_name"],
    housing: ["phone_number", "full_name"],
    propertyfinder: ["phone", "name"],
    bayut: ["mobile", "name"],
    sheets: ["Phone", "Name"],
  };
  const m = Object.hasOwn(cols, k) && cols[k];
  if (m && x[m[0]])
    return {
      phone: x[m[0]],
      name: x[m[1]] || x.name || x.Last_Name || x.full_name || k + " enquiry",
      budget: x.budget,
    };
}
export function ingest37(k, b, d, check, field, now) {
  const valid = (x) =>
    check(x, "Check the signed report, amounts and reference.", 400);
  if (k === "settlements" || k === "taxack") {
    const ref = field(b.ref, 100),
      doc = d.rec("invoice32", ref);
    valid(doc && doc.amount === b.amount && doc.currency === b.currency);
    const receipt = field(b.receipt, 120);
    valid(!d.many(k).some((x) => x.receipt === receipt));
    if (k === "taxack") {
      const gst = d.rec("gst33", ref);
      valid(
        gst &&
          gst.serial === b.number &&
          typeof b.irn === "string" &&
          /^[a-f0-9]{64}$/.test(b.irn) &&
          !d.many(k).some((x) => x.irn === b.irn),
      );
      d.save(k, ref, null, null, {
        number: b.number,
        irn: b.irn,
        receipt,
        received: now(),
      });
    } else {
      valid(
        doc.provider === b.provider &&
          Number.isSafeInteger(b.fees) &&
          b.fees >= 0 &&
          b.fees <= Math.abs(doc.amount) &&
          b.net === doc.amount - b.fees,
      );
      d.save(k, ref, null, null, {
        number: doc.number,
        receipt,
        net: b.net,
        fees: b.fees,
        currency: b.currency,
        received: now(),
      });
    }
    return true;
  }
  if (!["searchconsole", "businessprofile"].includes(k)) return false;
  const count = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e10;
  const date = field(b.date, 10);
  valid(
    /^\d{4}-\d\d-\d\d$/.test(date) &&
      Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date) &&
      Array.isArray(b.rows) &&
      b.rows.length > 0 &&
      b.rows.length <= 200,
  );
  let views = 0,
    actions = 0;
  for (const r of b.rows) {
    valid(r && typeof r === "object");
    const a = k === "searchconsole" ? r.impressions : r.views,
      c = k === "searchconsole" ? r.clicks : r.actions;
    valid(count(a) && count(c));
    views += a;
    actions += c;
  }
  d.save(
    "reach37",
    k + "-" + date,
    null,
    null,
    { source: k, date, views, actions },
    true,
  );
  return true;
}
export function tree(d, members, uid) {
  if (!d.rec("org37", "policy")) return null;
  const edges = d.many("report37"),
    scope = new Set([uid]);
  for (let n = 0; n < members.length; n++) {
    const size = scope.size;
    for (const x of edges)
      if (
        scope.has(x.parent) &&
        members.some(
          (m) =>
            m.user === x.child &&
            ["Member", "Sales manager"].includes(m.access),
        )
      )
        scope.add(x.child);
    if (size === scope.size) break;
  }
  return scope;
}
export function desk({
  inline,
  f,
  d,
  b,
  members,
  check,
  one,
  all,
  now,
  field,
}) {
  if (b.op === "state")
    return {
      teams: d.many("report37"),
      scoped: !!d.rec("org37", "policy"),
      metrics: d
        .many("reach37")
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 30),
      tax: d.many("taxack"),
      bank: d.many("settlements"),
      privacy: d.many("delete37"),
      tracking: d
        .many("feedback37")
        .filter((x) => x.active)
        .map((x) => x.lead),
      jobs: d
        .many("job37")
        .slice(-10)
        .map(({ ref, status, summary }) => ({ ref, status, summary })),
    };
  if (b.op === "report") {
    const child = Number(b.child),
      parent = Number(b.parent),
      team = members.slice(0, f.seats);
    check(
      team.some(
        (m) =>
          m.user === child && ["Member", "Sales manager"].includes(m.access),
      ) &&
        team.some(
          (m) =>
            m.user === parent && ["Owner", "Sales manager"].includes(m.access),
        ) &&
        b.confirm === "SCOPE",
    );
    d.save("org37", "policy", null, null, { active: true }, true);
    check(!tree(d, team, child).has(parent), "Reporting cycle.", 409);
    d.save("report37", child, null, null, { child, parent }, true);
    d.note(null, "Team scope #" + child + " reports to #" + parent);
    return {};
  }
  if (b.op === "snapshot") {
    check(permits(f, "native_lite_crm"));
    const day = new Date(now()).toISOString().slice(0, 10);
    d.save("job37", day, null, null, {
      status: inline ? "Done" : "Pending",
      summary: inline
        ? all(
            "SELECT stage,count(*) AS count FROM prospects WHERE firm=? AND source<>'Erased' GROUP BY stage ORDER BY stage",
            f.id,
          )
        : undefined,
      attempts: 0,
      next: 0,
    });
    d.note(
      null,
      inline
        ? "Daily pipeline snapshot ready"
        : "Daily pipeline snapshot queued",
    );
    return {};
  }
  const lead = Number(b.lead);
  check(Number.isSafeInteger(lead) && lead > 0);
  if (b.op === "feedback") {
    check(
      permits(f, "lead_aggregator") &&
        one("SELECT phone FROM prospects WHERE firm=? AND id=?", f.id, lead)
          ?.phone,
    );
    const active = b.confirm === "ALLOW";
    check(!active || !d.rec("case39", lead));
    check(active || b.confirm === "STOP");
    d.save(
      "feedback37",
      lead,
      lead,
      null,
      { active, evidence: field(b.evidence, 150), since: now() },
      true,
    );
    d.note(
      lead,
      active ? "Conversion sharing permitted" : "Conversion sharing stopped",
    );
    return {};
  }
  if (b.op === "deletion") {
    const p = one(
      "SELECT stage FROM prospects WHERE firm=? AND id=?",
      f.id,
      lead,
    );
    check(
      !d.rec("case39", lead) &&
        !d.rec("hold39", lead)?.active &&
        p?.stage === "Lost" &&
        b.confirm === "DELETE " + lead,
    );
    const providers = [
      ...new Set(
        field(b.provider, 150)
          .split(",")
          .map((v) => v.trim()),
      ),
    ];
    for (const provider of providers) {
      check(/^[a-z0-9_-]+$/.test(provider));
      d.save("delete37", lead + "-" + provider, null, null, {
        buyer: lead,
        provider,
        status: "Pending",
      });
    }
    const consent = d.rec("feedback37", lead);
    if (consent) d.update("feedback37", consent, { active: false });
    d.note(
      null,
      "Provider deletion requested for #" +
        lead +
        " via " +
        providers.join(","),
    );
    return {};
  }
  check(false);
}
export function analytic(q, crm, now) {
  const match = q
    .toLowerCase()
    .match(
      /(leads?|लीड|bookings?|deals?|receipts?|payments?|visits?|units?|brokers?|projects?)\s+(?:grouped )?(?:by|wise|के अनुसार)\s+(stage|source|agent|host|status|project|broker|method|layout|unit|deal|active|स्रोत)(?:\s+(?:last|पिछले)\s+(\d+)\s+(?:days?|दिन))?[?.!]*$/,
    );
  if (!match) return null;
  const [, noun, key, days] = match,
    group = key === "स्रोत" ? "source" : key;
  const [list, fields, value, time] = [
    [
      /lead|लीड/,
      "leads",
      ["stage", "source", "agent", "broker"],
      "budget",
      "created",
    ],
    [/booking|deal/, "deals", ["unit", "broker"], "price", "created"],
    [/payment|receipt/, "receipts", ["method", "deal"], "amount", "created"],
    [/visit/, "tours", ["status", "host", "project"], null, "at"],
    [/unit/, "units", ["layout", "project"], "price"],
    [/broker/, "brokers", ["active"]],
    [/project/, "projects", ["project"]],
  ]
    .find((x) => x[0].test(noun))
    .slice(1);
  if (
    !fields.includes(group) ||
    !crm[list] ||
    (days && (!time || Number(days) < 1 || Number(days) > 3650))
  )
    return {
      result:
        "Choose a supported group for " +
        list +
        ". Available fields include " +
        fields.join(", "),
      engine: "Workspace",
      at: now,
    };
  const map = new Map();
  for (const row of crm[list]) {
    if (days && !(row[time] >= now - days * 86400000 && row[time] <= now))
      continue;
    const k = (list === "projects" ? row.name : row[group]) ?? "Unassigned",
      v = map.get(k) || [0, 0];
    v[0]++;
    v[1] += Number(row[value] || 0);
    map.set(k, v);
  }
  const rows = [...map].sort((a, b) => b[1][0] - a[1][0]);
  return {
    result:
      rows
        .slice(0, 30)
        .map(
          ([k, [n, total]]) =>
            k +
            " · " +
            n +
            (value
              ? " · " + value + " ₹" + (total / 100).toLocaleString("en-IN")
              : ""),
        )
        .join(" | ") + (rows.length > 30 ? " (top 30)" : "") ||
      "No matching records",
    engine: "Workspace · " + list + " by " + group,
    at: now,
  };
}
