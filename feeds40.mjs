// Reviewed export profiles. Operators may override columns with own-property paths.
const profiles = {
  exotel: ["Calls", "CallerName|Name", "From|CustomerNumber", "Sid|CallSid"],
  myoperator: [
    "data.calls",
    "caller_name|contact.name",
    "caller_number|caller.number",
    "call_id|uuid",
  ],
  knowlarity: [
    "objects",
    "customer_name|customer.name",
    "customer_number|customer.phone",
    "call_uuid|call_id",
  ],
  "99acres": [
    "leads",
    "NAME|BUYER_NAME",
    "MOBILE|BUYER_MOBILE",
    "LEAD_ID|QUERY_ID",
  ],
  magicbricks: [
    "responses",
    "sender_name|contact.name",
    "sender_mobile|contact.mobile",
    "response_id|lead_id",
  ],
  housing: [
    "data.leads",
    "full_name|user.name",
    "phone_number|user.phone",
    "lead_id|enquiry_id",
  ],
  bayut: [
    "results",
    "name|contact.name",
    "mobile|contact.mobile",
    "reference|lead_id",
  ],
  propertyfinder: [
    "data",
    "name|attributes.name",
    "phone|attributes.phone",
    "lead_id|reference",
  ],
  "sell-do": [
    "data.leads",
    "full_name|lead.name",
    "mobile|lead.phone",
    "lead_id|_id",
  ],
  leadsquared: [
    "Prospects",
    "FirstName|FullName",
    "Phone|Mobile",
    "ProspectID|ProspectAutoId",
  ],
  sheets: ["values", "Name|Full Name", "Phone|Mobile", "ID|Lead ID"],
};
function requireField(v) {
  if (!v)
    throw Error("Invalid export profile or row. Run preview before importing.");
}
function field(row, paths) {
  requireField(typeof paths === "string" && paths.length < 200);
  for (const path of paths.split("|")) {
    let v = row;
    for (const k of path.split(".")) {
      requireField(k && !["__proto__", "prototype", "constructor"].includes(k));
      v = v && typeof v === "object" && Object.hasOwn(v, k) ? v[k] : undefined;
    }
    if (v != null && v !== "") return v;
  }
}
function scalar(v) {
  requireField(typeof v === "string" || Number.isSafeInteger(v));
  return String(v).trim();
}
export function feed40(c, batch) {
  requireField(Object.hasOwn(profiles, c.key));
  const [path, name, phone, id] = profiles[c.key];
  let rows = c.rowsField
    ? field(batch, c.rowsField)
    : Array.isArray(batch)
      ? batch
      : (batch.rows ?? field(batch, path));
  requireField(Array.isArray(rows) && rows.length <= 2001);
  if (c.key === "sheets" && Array.isArray(rows[0])) {
    const headers = rows[0].map(scalar);
    requireField(
      headers.length <= 128 &&
        new Set(headers).size === headers.length &&
        headers.every(Boolean),
    );
    rows = rows
      .slice(1)
      .filter((r) => (Array.isArray(r) ? r.some((x) => x !== "") : true))
      .map((r) => {
        requireField(Array.isArray(r) && r.length <= headers.length);
        return Object.fromEntries(headers.map((h, i) => [h, r[i]]));
      });
  }
  requireField(rows.length <= 2000);
  const valid = [],
    rejected = [],
    seen = new Map();
  let duplicates = 0;
  for (const [i, r] of rows.entries()) {
    try {
      requireField(r && typeof r === "object" && !Array.isArray(r));
      const number = scalar(field(r, c.phoneField || phone)).replace(
        /[\s()+-]/g,
        "",
      );
      requireField(/^[1-9]\d{6,14}$/.test(number));
      const label = scalar(field(r, c.nameField || name) ?? c.key + " enquiry");
      requireField(
        label.length > 0 && label.length <= 80 && !/[\x00-\x1f]/.test(label),
      );
      const ext = field(r, c.idField || id + "|id|Id");
      const external = ext == null ? undefined : scalar(ext);
      requireField(
        (!c.idField && external === undefined) ||
          /^[\w.@:-]{1,128}$/.test(external || ""),
      );
      const key = external ? "id:" + external : "phone:" + number;
      if (seen.has(key)) {
        requireField(seen.get(key) === number);
        duplicates++;
        continue;
      }
      seen.set(key, number);
      valid.push({
        op: "lead",
        name: label,
        phone: number,
        ...(external ? { external } : {}),
      });
    } catch {
      rejected.push(i + 1);
    }
  }
  return { valid, rejected, duplicates };
}
export function preview40(c, batch) {
  const { valid, rejected, duplicates } = feed40(c, batch);
  return {
    accepted: valid.length,
    rejected,
    duplicates,
    missingId: valid.filter((x) => !x.external).length,
  };
}
