// Shared by the browser and the server. Pilot assumptions from roadmap pp.16–19.
export const catalog = [
  ["lead_aggregator", "Lead inbox & sync", 4999, 249],
  ["native_lite_crm", "Lite CRM", 3999, 199],
  ["whatsapp_ai", "WhatsApp AI", 6999, 349],
  ["microsite_costsheet", "Microsite & cost sheet", 4999, 249],
  ["call_digest", "Call log & director digest", 3499, 179],
  ["cp_portal", "Partner portal", 7999, 399],
  ["cp_marketing_kit", "Partner marketing kit", 4999, 249],
  ["inventory_clp", "Inventory & collections", 9999, 499],
  ["geo_checkin", "Visit check-in", 3999, 199],
  ["incentive_split", "Incentive splits", 4499, 229],
  ["resale_vault", "Resale vault", 5999, 299],
  ["eoi_queue", "EOI queue", 7999, 399],
  ["dsa_copilot", "Home loan co-pilot", 4999, 249],
  ["service_ads", "Performance marketing", 24999, 1499],
  ["service_seo", "Local SEO", 19999, 1199],
  ["service_social", "Social media", 14999, 899],
  ["service_video", "Video production", 19999, 1199],
];
// Validate one deployment-wide public pricing policy. Never expose billing secrets.
export function pricingPolicy(input = {}) {
  const defaults = {
    annualPercent: 15,
    bundlePercent: 10,
    inrTaxPercent: 18,
    aedTaxPercent: 5,
  };
  const plain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const valid = (x) => {
    if (!x) throw Error("Invalid modulePricing in billing configuration");
  };
  valid(
    plain(input) &&
      Object.keys(input).every(
        (k) => k === "prices" || Object.hasOwn(defaults, k),
      ),
  );
  for (const key of Object.keys(defaults)) {
    const value = Object.hasOwn(input, key) ? input[key] : defaults[key];
    valid(
      Number.isInteger(value) &&
        value >= 0 &&
        value <= (key.endsWith("TaxPercent") ? 40 : 90),
    );
    defaults[key] = value;
  }
  const prices = input.prices === undefined ? {} : input.prices;
  valid(
    plain(prices) &&
      Object.keys(prices).every((key) => catalog.some((row) => row[0] === key)),
  );
  const rows = catalog.map(([id, label, inr, aed]) => {
    const override = Object.hasOwn(prices, id) ? prices[id] : {};
    valid(
      plain(override) &&
        Object.entries(override).every(
          ([currency, value]) =>
            ["INR", "AED"].includes(currency) &&
            Number.isSafeInteger(value) &&
            value > 0 &&
            value <= 1000000,
        ),
    );
    return [id, label, override.INR ?? inr, override.AED ?? aed];
  });
  return { ...defaults, rows };
}
export function estimate(
  { keys, currency, cycle, mode },
  context = null,
  policy = pricingPolicy(),
) {
  const invalid = (message) => {
    throw Object.assign(Error(message), { status: 400 });
  };
  if (
    !Array.isArray(keys) ||
    !keys.length ||
    !["INR", "AED"].includes(currency) ||
    !["Monthly", "Annual"].includes(cycle) ||
    !["Native", "External"].includes(mode)
  )
    invalid("Select modules and a pricing option.");
  const rows = policy.rows.filter(([k]) => keys.includes(k));
  if (rows.length !== keys.length) invalid("Check module selection.");
  const tech = rows.some(([k]) => !k.startsWith("service_"));
  const addon = tech && !keys.includes("lead_aggregator") && context;
  if (addon) {
    if (rows.some(([k]) => k.startsWith("service_")))
      invalid(
        "Buy growth services separately from a prorated software addition.",
      );
    if (
      context.currency !== currency ||
      context.cycle !== cycle ||
      context.mode !== mode
    )
      invalid("Match the existing software currency, term and CRM mode.");
    if (context.remaining < 1)
      invalid("Renew base access before adding software.");
  }
  if (tech && !keys.includes("lead_aggregator") && !addon)
    invalid("Select Lead inbox & sync for software.");
  if (
    keys.includes("cp_marketing_kit") &&
    !keys.includes("cp_portal") &&
    !(addon && context.keys.includes("cp_portal"))
  )
    invalid("Partner marketing kit requires Partner portal.");
  if (mode === "External" && keys.includes("native_lite_crm"))
    invalid("Deselect Lite CRM for external sync.");
  const full =
    100 *
    rows.reduce((a, r) => a + r[currency === "INR" ? 2 : 3], 0) *
    (cycle === "Annual" ? 12 : 1);
  const base = addon
    ? Math.round((full * context.remaining) / context.days)
    : full;
  const annual =
    cycle === "Annual" ? Math.round((base * policy.annualPercent) / 100) : 0;
  const bundle =
    tech && rows.some(([k]) => k.startsWith("service_"))
      ? Math.round(((base - annual) * policy.bundlePercent) / 100)
      : 0;
  const tax = Math.round(
    ((base - annual - bundle) *
      (currency === "INR" ? policy.inrTaxPercent : policy.aedTaxPercent)) /
      100,
  );
  return {
    ...(addon
      ? {
          baseOrder: context.ref,
          ends: context.end,
          days: context.days,
          remaining: context.remaining,
        }
      : {}),
    keys: rows.map((r) => r[0]),
    currency,
    mode,
    cycle,
    base,
    annual,
    bundle,
    tax,
    total: base - annual - bundle + tax,
  };
}
