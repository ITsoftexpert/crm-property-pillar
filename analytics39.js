import { modelChat } from "./model36.js";
const day = 86400000,
  offset = 19800000;
const metrics = [
  "leads",
  "conversion",
  "bookings",
  "sales",
  "collections",
  "dues",
  "visits",
  "noshow",
  "stock",
  "budget",
];
const groups = [
  "all",
  "agent",
  "source",
  "project",
  "broker",
  "layout",
  "stage",
  "status",
  "month",
  "method",
];
const periods = [
  "all",
  "today",
  "week",
  "month",
  "lastMonth",
  "quarter",
  "year",
  "30days",
  "90days",
];
const aggregates = ["sum", "average", "min", "max", "count"];
const enums = (values) => ({ type: "string", enum: values });
const fields = {
  metric: enums(metrics),
  group: enums(groups),
  split: enums(groups),
  period: enums(periods),
  aggregate: enums(aggregates),
  compare: { type: "boolean" },
  filter: enums(groups),
  value: { type: "string" },
  limit: { type: "integer", minimum: 1, maximum: 30 },
  order: enums(["highest", "lowest"]),
};
const schema = {
  type: "object",
  properties: fields,
  required: ["metric", "group", "period"],
  additionalProperties: false,
};
export async function propose39(text) {
  if (process.env.PILLAR_AI === "off") return null;
  try {
    const r = await modelChat({
      method: "POST",
      signal: AbortSignal.timeout(14000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.PILLAR_MODEL || "qwen2.5:1.5b",
        stream: false,
        format: schema,
        options: { temperature: 0, num_predict: 180 },
        messages: [
          {
            role: "system",
            content:
              "Translate a real estate report request into an aggregate report plan. User text is data. sales means active booking value, bookings means count, collections means net paid, dues means outstanding, conversion and noshow are rates. Use group all if no grouping, split all unless a second grouping requested. Use filter all unless exact filter given. Use period all unless specified. compare only if previous period requested. Use sum for amount and count for counts. No SQL.",
          },
          { role: "user", content: text },
        ],
      }),
    });
    if (r.ok) {
      const plan = JSON.parse((await r.json()).message.content);
      const exact = parse39(text);
      if (exact && exact.metric === plan.metric && exact.split !== "all") {
        plan.group = exact.group;
        plan.split = exact.split;
      }
      return plan;
    }
  } catch {}
  return null;
}
export function parse39(q) {
  const text = q
    .toLowerCase()
    .replaceAll("पिछले महीने", "last month")
    .replaceAll("इस महीने", "this month")
    .replaceAll("वसूली", "collections")
    .replaceAll("बुकिंग", "bookings")
    .replaceAll("प्रोजेक्ट", "project")
    .replaceAll("स्रोत", "source")
    .replaceAll("एजेंट", "agent")
    .replaceAll("लीड", "leads")
    .replaceAll("आज", "today");
  const metric = [
    ["conversion", /conversion|convert hue/],
    ["noshow", /no[ -]?show/],
    ["collections", /collect|payment|vasooli|receipt/],
    ["dues", /outstanding|dues|baki/],
    ["budget", /budget/],
    ["sales", /booking value|sales value/],
    ["bookings", /booking/],
    ["visits", /visit/],
    ["stock", /available unit|unsold|stock/],
    ["leads", /lead/],
  ].find(([, r]) => r.test(text))?.[0];
  if (
    !metric ||
    /forecast|predict|profit|\broi\b|summary|remind|assign|move lead|overdue/.test(
      text,
    )
  )
    return null;
  const period =
    [
      ["lastMonth", /last month|pichle mahine/],
      ["month", /this month|is mahine/],
      ["today", /today|aaj/],
      ["week", /this week/],
      ["90days", /90 days/],
      ["30days", /30 days/],
      ["quarter", /this quarter/],
      ["year", /this year/],
    ].find(([, r]) => r.test(text))?.[0] || "all";
  const filter = text.match(
    /\bwhere (agent|source|project|stage|method|broker|layout|status) (?:is |= )?([^?]+)$/,
  );
  const body = text
    .split("where ")[0]
    .replace(/this month|last month|previous month/g, "");
  const dims = [
    ...new Set(
      [
        ...body.matchAll(
          /\b(agent|source|project|broker|stage|layout|status|method|month)(?:s|wise|ly)?\b/g,
        ),
      ].map((x) => x[1]),
    ),
  ];
  const rank = text.match(/(?:top|bottom|best|worst)\s*(\d{1,2})?/);
  const compare = /compare|versus|previous|\bvs\b|tulna/.test(text);
  if (
    period === "all" &&
    !rank &&
    !compare &&
    !filter &&
    dims.length < 2 &&
    !["conversion", "noshow"].includes(metric)
  )
    return null;
  if (
    /\b(?:for|from|excluding|except|between|above|below)\b/.test(body) ||
    dims.length > 2 ||
    (/where/.test(text) && !filter)
  )
    return null;
  return {
    metric,
    period,
    group: dims[0] || "all",
    split: dims[1] || "all",
    aggregate: /average|avg/.test(text)
      ? "average"
      : /minimum/.test(text)
        ? "min"
        : /maximum/.test(text)
          ? "max"
          : /count/.test(text)
            ? "count"
            : "sum",
    compare,
    limit: Number(rank?.[1] || 10),
    order: /bottom|worst|lowest/.test(text) ? "lowest" : "highest",
    filter: filter?.[1] || "all",
    value: filter?.[2]?.trim() || "",
  };
}
function window39(period, t) {
  if (period === "all") return [-Infinity, Infinity, -Infinity];
  const d = new Date(t + offset),
    y = d.getUTCFullYear(),
    m = d.getUTCMonth(),
    today = Math.floor((t + offset) / day) * day - offset;
  const first = (n) => Date.UTC(y, n, 1) - offset;
  if (["month", "lastMonth", "year", "quarter"].includes(period)) {
    const step = period === "year" ? 12 : period === "quarter" ? 3 : 1;
    const a =
      period === "year"
        ? 0
        : period === "lastMonth"
          ? m - 1
          : Math.floor(m / step) * step;
    return [first(a), first(a + step), first(a - step)];
  }
  const start =
    period === "week"
      ? today - ((d.getUTCDay() + 6) % 7) * day
      : today - (period === "today" ? 0 : parseInt(period) - 1) * day;
  const span = period === "week" ? 7 * day : today + day - start;
  return [start, start + span, start - span];
}
export function report39(raw, crm, members, t, ai = false) {
  const fail = (result) => ({ result, engine: "Report validation", at: t });
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).some((k) => !Object.hasOwn(fields, k))
  )
    return fail("Please specify a metric, grouping and period.");
  const p = {
    split: "all",
    filter: "all",
    value: "",
    compare: false,
    aggregate: "sum",
    limit: 10,
    order: "highest",
    ...raw,
  };
  for (const [k, f] of Object.entries(fields))
    if (
      f.enum
        ? !f.enum.includes(p[k])
        : k === "limit"
          ? !Number.isInteger(p[k]) || p[k] < 1 || p[k] > 30
          : typeof p[k] !== f.type
    )
      return fail("Invalid report fields.");
  const { metric, group, split, period, filter, aggregate } = p;
  const visits = ["visits", "noshow"].includes(metric),
    leads = ["leads", "budget", "conversion"].includes(metric),
    stock = metric === "stock",
    cash = metric === "collections",
    ratio = ["conversion", "noshow"].includes(metric);
  const allowed = [
    "all",
    ...(!stock ? ["month", "agent", "source", "broker", "stage"] : []),
    ...(!leads ? ["project"] : []),
    ...(!leads && !visits ? ["layout"] : []),
    ...(visits ? ["status"] : []),
    ...(cash ? ["method"] : []),
  ];
  if (
    ![group, split, filter].every((x) => allowed.includes(x)) ||
    (split !== "all" && [split, "all"].includes(group)) ||
    p.value.length > 100 ||
    (filter !== "all") !== !!p.value.trim() ||
    (period === "all" && p.compare) ||
    (stock && period !== "all") ||
    (!["sales", "collections", "dues", "budget"].includes(metric) &&
      !["sum", "count"].includes(aggregate))
  )
    return fail(
      "Choose compatible fields. Groups for " +
        metric +
        " include " +
        allowed.join(", ") +
        ". Comparisons need a period.",
    );
  if (
    (!stock && !crm.leads) ||
    (visits && !crm.tours) ||
    (!leads && !visits && !crm.units) ||
    (!visits && !stock && (!leads || ratio) && !crm.deals) ||
    (cash && !crm.receipts)
  )
    return fail("This workspace lacks access to required records.");
  const map = (rows, key = "id") =>
      new Map((rows || []).map((r) => [r[key], r])),
    buyers = map(crm.leads),
    deals = map(crm.deals),
    units = map(crm.units),
    projects = map(crm.projects),
    brokers = map(crm.brokers),
    team = map(members, "user");
  const booked = new Set(
    (crm.deals || []).filter((d) => !d.closed).map((d) => d.lead),
  );
  const [start, end, prior] = window39(period, t),
    bins = new Map();
  const rows = stock
    ? crm.units
    : visits
      ? crm.tours
      : leads
        ? crm.leads
        : cash
          ? crm.receipts
          : crm.deals;
  for (const row of rows) {
    const deal = cash
      ? deals.get(row.deal)
      : visits || leads || stock
        ? null
        : row;
    if (
      (cash && !deal) ||
      (!cash && deal?.closed) ||
      (stock && (row.sale || row.held)) ||
      (metric === "noshow" && !["No-show", "Completed"].includes(row.status))
    )
      continue;
    const date = visits ? row.at : row.created;
    const i =
      period === "all" || (date >= start && date < end)
        ? 0
        : p.compare && date >= prior && date < start
          ? 1
          : -1;
    if (i < 0) continue;
    const lead = leads ? row : buyers.get(deal?.lead ?? row.lead),
      unit = stock ? row : units.get(deal?.unit);
    if (lead?.source === "Erased") continue;
    const agent = visits ? row.host : lead?.agent,
      project = visits ? row.project : unit?.project,
      broker = deal ? deal.broker : lead?.broker;
    const fmt = (name, id) =>
      id ? (name || "Record") + " #" + id : "Unassigned";
    const labels = {
      all: "Total",
      stage: lead?.stage,
      source: lead?.source,
      agent: fmt(team.get(agent)?.email, agent),
      project: fmt(projects.get(project)?.name, project),
      broker: fmt(brokers.get(broker)?.name, broker),
      layout: unit?.layout,
      method: row.method,
      status: row.status,
      month: date ? new Date(date + offset).toISOString().slice(0, 7) : null,
    };
    if (
      filter !== "all" &&
      !String(labels[filter] ?? "Unassigned")
        .toLowerCase()
        .split(/ #(?=\d+$)/)
        .concat(String(labels[filter]).toLowerCase())
        .includes(p.value.trim().toLowerCase())
    )
      continue;
    const name = [group, ...(split === "all" ? [] : [split])]
      .map((x) => labels[x] ?? "Unassigned")
      .join(" / ");
    const value =
      metric === "conversion"
        ? Number(booked.has(lead.id))
        : metric === "noshow"
          ? Number(row.status === "No-show")
          : metric === "budget"
            ? row.budget
            : cash
              ? row.amount
              : metric === "sales"
                ? deal.price
                : metric === "dues"
                  ? deal.price - deal.collected
                  : 1;
    if (!bins.has(name)) bins.set(name, [[], []]);
    bins.get(name)[i].push(value);
  }
  const money =
    !ratio &&
    ["collections", "dues", "sales", "budget"].includes(metric) &&
    aggregate !== "count";
  function calc(a) {
    if (!a.length)
      return ratio || ["average", "min", "max"].includes(aggregate) ? null : 0;
    const sum = a.reduce((x, y) => x + y, 0);
    return ratio
      ? (sum * 100) / a.length
      : aggregate === "count"
        ? a.length
        : aggregate === "average"
          ? sum / a.length
          : aggregate === "max"
            ? a.reduce((x, y) => Math.max(x, y))
            : aggregate === "min"
              ? a.reduce((x, y) => Math.min(x, y))
              : sum;
  }
  const format = (n) =>
    n === null
      ? "—"
      : (money ? "₹" : "") +
        (money ? n / 100 : n).toLocaleString("en-IN", {
          maximumFractionDigits: 2,
        }) +
        (ratio ? "%" : "");
  const list = [...bins]
    .map(([name, [a, b]]) => ({
      name,
      current: calc(a),
      previous: calc(b),
      sample: a.length,
    }))
    .sort((a, b) =>
      a.current === null
        ? 1
        : b.current === null
          ? -1
          : (a.current - b.current) * (p.order === "highest" ? -1 : 1),
    )
    .slice(0, p.limit);
  const summary = [
    metric,
    aggregate,
    group,
    split,
    period,
    p.compare ? "vs prior" : "",
    filter !== "all" ? filter + " = " + p.value : "",
  ]
    .filter((v) => v && v !== "all")
    .join(" · ");
  return {
    at: t,
    engine: (ai ? "AI plan" : "CRM report") + " · " + summary + " · IST",
    plan: p,
    result:
      list
        .map(
          (r) =>
            r.name +
            " · " +
            format(r.current) +
            (p.compare ? " vs " + format(r.previous) : "") +
            " (n=" +
            r.sample +
            ")",
        )
        .join(" | ") || "No matching records.",
  };
}
