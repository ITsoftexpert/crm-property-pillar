import { createHmac, timingSafeEqual } from "node:crypto";
import { JWT, OAuth2Client } from "google-auth-library";

export const providerNames = { meta: "Meta", google: "Google", sheets: "Sheets" };
export const equalSecret = (a, b) =>
  typeof a === "string" && typeof b === "string" && !!b &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function problem(code, status = 400) {
  return Object.assign(Error(code), { integrationCode: code, status });
}
const requireValue = (ok, code = "Invalid provider data") => {
  if (!ok) throw problem(code);
};
export function externalId(value, optional = false) {
  if (optional && (value === undefined || value === null || value === "")) return "";
  requireValue(typeof value === "string" || Number.isSafeInteger(value), "Invalid external ID; send large IDs as strings");
  const text = String(value);
  requireValue(/^[A-Za-z0-9_.:@-]{1,180}$/.test(text), "Invalid external ID");
  return text;
}
// Provider form/campaign IDs can be full 64-bit integers. Node's reviver source
// preserves their original digits rather than rounding through a JS number.
export function parseProviderJSON(raw) {
  return JSON.parse(raw, (key, value, context) =>
    typeof value === "number" && !Number.isSafeInteger(value) &&
      ["id", "form_id", "campaign_id", "lead_id", "leadgen_id", "page_id", "ad_id"].includes(key) &&
      /^\d+$/.test(context.source || "") ? context.source : value);
}
export function validateConnection(provider, account, config, credentials) {
  requireValue(Object.hasOwn(providerNames, provider), "Choose a supported provider");
  externalId(account);
  requireValue(config && typeof config === "object" && !Array.isArray(config));
  requireValue(credentials && typeof credentials === "object" && !Array.isArray(credentials));
  const secret = (key, min = 1) => requireValue(
    typeof credentials[key] === "string" && credentials[key].length >= min && credentials[key].length <= 20000,
    "Setup required: missing " + key,
  );
  if (provider === "meta") {
    requireValue(/^\d{1,40}$/.test(account), "Use the Meta Page ID as account");
    requireValue(/^v\d{2,3}\.\d+$/.test(config.version), "Setup required: supported Graph version required");
    secret("pageToken"); secret("appSecret", 16); secret("verifyToken", 16);
    return { version: config.version };
  }
  if (provider === "google") {
    secret("googleKey", 16);
    // Google sends the configured key, not a Google API access token.
    return {};
  }
  requireValue(/^[A-Za-z0-9_-]{10,180}$/.test(account), "Use the spreadsheet ID as account");
  requireValue(typeof config.range === "string" && config.range.length <= 200 &&
    /^(?:'[^'\r\n]+'|[^!'\r\n]+)![A-Z]{1,3}1:[A-Z]{1,3}[1-9]\d{0,5}$/.test(config.range),
    "Use a bounded range starting at row 1, for example 'Leads'!A1:H1000");
  const lastRow = Number(config.range.match(/(\d+)$/)[1]);
  requireValue(lastRow >= 2 && lastRow <= 10001, "Read at most 10,000 rows per sheet");
  const columns = config.columns;
  requireValue(columns && typeof columns === "object" && !Array.isArray(columns), "Configure sheet columns");
  for (const key of ["id", "name", "phone"])
    requireValue(typeof columns[key] === "string" && columns[key].trim().length > 0 && columns[key].length <= 120,
      "Map the " + key + " column");
  requireValue(Object.keys(columns).every(k => ["id", "name", "phone", "email", "receivedAt"].includes(k)) &&
    Object.values(columns).every(v => typeof v === "string" && v.length <= 120) &&
    new Set(Object.values(columns).filter(Boolean)).size === Object.values(columns).filter(Boolean).length,
    "Map distinct column headers");
  const intervalMinutes = Number(config.intervalMinutes || 0);
  requireValue(intervalMinutes === 0 || (Number.isInteger(intervalMinutes) && intervalMinutes >= 15 && intervalMinutes <= 1440),
    "Sync interval must be 0 (manual) or 15–1440 minutes");
  if (credentials.clientEmail || credentials.privateKey) {
    secret("clientEmail"); secret("privateKey");
    requireValue(/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/.test(credentials.clientEmail), "Use a Google service account email");
    requireValue(credentials.privateKey.includes("-----BEGIN PRIVATE KEY-----"), "Use the service account private key");
  } else {
    secret("clientId"); secret("clientSecret"); secret("refreshToken");
  }
  return { range: config.range, columns, intervalMinutes };
}
export function normalizeLead(data) {
  requireValue(data && typeof data === "object");
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const digits = typeof data.phone === "string" ? data.phone.replace(/[\s()+-]/g, "") : "";
  requireValue(name && name.length <= 80 && !/[\x00-\x1f]/.test(name), "Invalid lead name");
  requireValue(/^[1-9]\d{6,14}$/.test(digits), "Invalid phone number");
  const email = typeof data.email === "string" ? data.email.trim() : "";
  requireValue(!email || (email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)), "Invalid email address");
  let receivedAt = data.receivedAt;
  if (receivedAt !== undefined && receivedAt !== null && receivedAt !== "") {
    if (typeof receivedAt === "string") {
      requireValue(/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/.test(receivedAt), "Use an ISO timestamp with timezone");
      receivedAt = Date.parse(receivedAt);
    }
    requireValue(Number.isSafeInteger(receivedAt) && receivedAt > 0 && receivedAt < 8640000000000000, "Invalid received timestamp");
  } else receivedAt = null;
  return { ...data, name, phone: digits.length === 10 ? "91" + digits : digits, email, receivedAt };
}
export function googleLead(body) {
  requireValue(body && typeof body === "object" && !Array.isArray(body));
  requireValue(body.is_test === undefined || typeof body.is_test === "boolean", "Invalid test flag");
  const external = externalId(body.lead_id), formId = externalId(body.form_id),
    campaignId = externalId(body.campaign_id, true);
  requireValue(Array.isArray(body.user_column_data) && body.user_column_data.length <= 100);
  const values = Object.fromEntries(body.user_column_data.map(c => {
    requireValue(c && typeof c.column_id === "string" && typeof c.string_value === "string");
    return [c.column_id, c.string_value];
  }));
  return { external, formId, campaignId, test: body.is_test === true,
    name: values.FULL_NAME || [values.FIRST_NAME, values.LAST_NAME].filter(Boolean).join(" "),
    phone: values.PHONE_NUMBER, email: values.EMAIL || "", clickId: body.gcl_id || "" };
}
export function verifyMeta(raw, supplied, secret) {
  return equalSecret(supplied, "sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));
}
export function leadAdapters(transport = fetch, tokenProvider) {
  async function request(url, options = {}) {
    let response;
    try { response = await transport(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) }); }
    catch { throw problem("Provider unavailable", 503); }
    if (!response.ok) throw problem(
      response.status === 401 || response.status === 403 ? "Setup required: provider denied access" :
        response.status === 429 ? "Provider rate limited" : "Provider request failed", 503);
    // Never propagate provider bodies, URLs, tokens or customer data to logs.
    const raw = await response.text();
    if (Buffer.byteLength(raw) > 4000000) throw problem("Provider response too large", 503);
    try { return parseProviderJSON(raw); } catch { throw problem("Invalid provider response", 503); }
  }
  async function sheetToken(credentials) {
    try {
      const client = credentials.privateKey ? new JWT({ email: credentials.clientEmail,
        key: credentials.privateKey, scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
        transporterOptions: { timeout: 15000, retry: false } }) :
        new OAuth2Client({ clientId: credentials.clientId, clientSecret: credentials.clientSecret,
          transporterOptions: { timeout: 15000, retry: false } });
      if (!credentials.privateKey) client.setCredentials({ refresh_token: credentials.refreshToken });
      const result = await client.getAccessToken();
      if (!result.token) throw Error();
      return result.token;
    } catch (e) {
      const status = e.response?.status;
      const invalidKey = typeof e.code === "string" && /^ERR_(?:OSSL|CRYPTO)/.test(e.code);
      throw problem([400, 401, 403].includes(status) || invalidKey ?
        "Setup required: Google token refresh failed" : status === 429 ? "Provider rate limited" : "Provider unavailable", 503);
    }
  }
  async function sheet(connection, credentials) {
    const token = await (tokenProvider || sheetToken)(credentials), config = JSON.parse(connection.config);
    const body = await request("https://sheets.googleapis.com/v4/spreadsheets/" + encodeURIComponent(connection.account) +
      "/values/" + encodeURIComponent(config.range) + "?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE",
      { headers: { Authorization: "Bearer " + token } });
    requireValue(body.values === undefined || Array.isArray(body.values), "Invalid sheet response");
    const [headers = [], ...rows] = body.values || [];
    requireValue(headers.every(h => typeof h === "string") && new Set(headers).size === headers.length,
      "Sheet headers must be unique text");
    for (const column of Object.values(config.columns).filter(Boolean))
      requireValue(headers.includes(column), "Mapped sheet header is missing");
    requireValue(rows.length <= 10000, "Sheet exceeds 10,000 rows");
    return rows.map((cells, index) => {
      if (!Array.isArray(cells) || cells.every(v => v === "" || v == null)) return null;
      const data = Object.fromEntries(Object.entries(config.columns).map(([key, column]) =>
        [key, column ? String(cells[headers.indexOf(column)] ?? "") : ""]));
      try { return { row: index + 2, data: normalizeLead({ ...data, external: externalId(data.id) }) }; }
      catch (e) { return { row: index + 2, error: e.integrationCode || "Invalid row" }; }
    }).filter(Boolean);
  }
  async function metaLead(connection, credentials, event) {
    const { version } = JSON.parse(connection.config);
    const lead = await request("https://graph.facebook.com/" + version + "/" + event.external +
      "?fields=id,field_data,form_id,ad_id,campaign_id,created_time",
      { headers: { Authorization: "Bearer " + credentials.pageToken } });
    requireValue(String(lead.id) === event.external && String(lead.form_id) === event.formId &&
      Array.isArray(lead.field_data), "Meta lead identity mismatch");
    const fields = Object.fromEntries(lead.field_data.map(f => [f.name, f.values?.[0]]));
    return normalizeLead({ ...event, campaignId: externalId(lead.campaign_id, true),
      name: fields.full_name || [fields.first_name, fields.last_name].filter(Boolean).join(" "),
      phone: fields.phone_number, email: fields.email || "", receivedAt: lead.created_time ? Date.parse(lead.created_time) : null });
  }
  async function test(connection, credentials) {
    if (connection.provider === "sheets") { await sheet(connection, credentials); return { verified: true }; }
    const { version } = JSON.parse(connection.config);
    const page = await request("https://graph.facebook.com/" + version + "/" + connection.account + "?fields=id,name",
      { headers: { Authorization: "Bearer " + credentials.pageToken } });
    requireValue(String(page.id) === connection.account, "Meta Page identity mismatch");
    const headers = { Authorization: "Bearer " + credentials.pageToken };
    const forms = await request("https://graph.facebook.com/" + version + "/" + connection.account +
      "/leadgen_forms?fields=id&limit=1", { headers });
    if (!Array.isArray(forms.data) || !/^\d+$/.test(String(forms.data[0]?.id || "")))
      throw problem("Setup required: no accessible Meta lead forms", 409);
    const leads = await request("https://graph.facebook.com/" + version + "/" + String(forms.data[0].id) +
      "/leads?fields=id&limit=1", { headers });
    requireValue(Array.isArray(leads.data), "Invalid provider response");
    return { verified: true };
  }
  return { sheet, metaLead, test };
}
