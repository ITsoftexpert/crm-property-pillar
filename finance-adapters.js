import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { providerJSON, financeError, publicRequest } from "./finance-http.js";
import { resendEmail } from "./channels.js";
import { workspaceGmail } from "./workspace-gmail.js";

export const signature3 = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");
export const equal3 = (a,b) => typeof a === "string" && typeof b === "string" && !!b &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const require3 = (ok, message) => { if (!ok) throw financeError(message); };
const minor = value => {
  const n = Number(value);
  require3(Number.isFinite(n) && Number.isSafeInteger(Math.round(n * 100)) && Math.abs(n * 100 - Math.round(n * 100)) < 0.000001, "Invalid provider amount.");
  return Math.round(n * 100);
};
export function financeAdapters(options = {}) {
  const transport = options.transport || fetch;
  async function zoho(config, credentials) {
    const token = await providerJSON(transport, "https://accounts.zoho." + config.region + "/oauth/v2/token", {
      method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", client_id: credentials.clientId,
        client_secret: credentials.clientSecret, refresh_token: credentials.refreshToken }) });
    require3(typeof token.access_token === "string", "Setup required: Zoho OAuth did not return access.");
    const base = "https://www.zohoapis." + config.region + "/books/v3/";
    return async (path, method = "GET", body) => {
      const result = await providerJSON(transport, base + path + (path.includes("?") ? "&" : "?") +
        "organization_id=" + encodeURIComponent(config.organization), { method,
        headers: { Authorization: "Zoho-oauthtoken " + token.access_token, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      require3(result.code === 0, "Zoho rejected the request. Review organisation and mapping.");
      return result;
    };
  }
  async function testZoho(config, credentials) {
    const api = await zoho(config, credentials), result = await api("organizations");
    const org = result.organizations?.find(o => String(o.organization_id) === config.organization);
    require3(org && org.is_org_active !== false && org.currency_code === "INR", "Choose an active INR Zoho organisation.");
    return { verified: true };
  }
  async function receipt(config, credentials, data, beforeWrite) {
    const api = await zoho(config, credentials), { mapping, receipt: r, reference } = data;
    const verifyPayment = payment => {
      require3(/^\d+$/.test(String(payment.payment_id)) && String(payment.customer_id) === mapping.customer && payment.reference_number === reference &&
        payment.currency_code === "INR" && minor(payment.amount) === r.amount &&
        Array.isArray(payment.invoices) && payment.invoices.length === 1 &&
        String(payment.invoices[0].invoice_id) === mapping.invoice && minor(payment.invoices[0].amount_applied) === r.amount,
        "Remote payment amount, currency, customer, invoice or reference mismatch.");
      return { remote: String(payment.payment_id), amount: r.amount, matched: true };
    };
    if (data.existingRemote) {
      const remote = await api("customerpayments/" + encodeURIComponent(data.existingRemote));
      require3(String(remote.payment?.payment_id) === data.existingRemote,"Legacy payment identity mismatch.");
      return verifyPayment(remote.payment || {});
    }
    // Search every bounded page and match the exact deterministic reference.
    let found = [], complete = false;
    for (let page = 1; page <= 20; page++) {
      const list = await api("customerpayments?reference_number=" + encodeURIComponent(reference) + "&per_page=200&page=" + page);
      require3(Array.isArray(list.customerpayments), "Zoho payment search unavailable.");
      found.push(...list.customerpayments.filter(p => p.reference_number === reference));
      if (list.page_context?.has_more_page === false || (!list.page_context?.has_more_page && list.customerpayments.length < 200)) { complete = true; break; }
    }
    require3(complete && found.length <= 1, "Payment history is incomplete or has duplicate references. Finance review required.");
    if (found.length) {
      const remote = await api("customerpayments/" + encodeURIComponent(found[0].payment_id));
      return verifyPayment(remote.payment || {});
    }
    require3(!data.readOnly, "No matching remote payment found. Confirm Not posted with ledger evidence before authorizing a new attempt.");
    const { invoice } = await api("invoices/" + mapping.invoice);
    require3(invoice && String(invoice.invoice_id) === mapping.invoice && String(invoice.customer_id) === mapping.customer &&
      invoice.currency_code === "INR" && minor(invoice.balance) >= r.amount && invoice.status !== "void",
      "Invoice customer, currency, outstanding balance or status does not match this receipt.");
    beforeWrite();
    const created = await api("customerpayments", "POST", { customer_id: mapping.customer,
      payment_mode: r.method === "Bank" ? "banktransfer" : r.method === "Cash" ? "cash" : "others",
      amount: r.amount / 100, date: new Date(r.created + 19800000).toISOString().slice(0,10), reference_number: reference,
      invoices: [{ invoice_id: mapping.invoice, amount_applied: r.amount / 100 }] });
    require3(/^\d+$/.test(String(created.payment?.payment_id)), "Payment acceptance uncertain. Reconcile the reference.");
    const remote = await api("customerpayments/" + encodeURIComponent(created.payment.payment_id));
    return verifyPayment(remote.payment || {});
  }
  async function sendEmail(config, credentials, message) {
    if (options.financeMailTransport) return options.financeMailTransport({ ...message, config, credentials });
    if (config.provider === "gmail") return workspaceGmail({ ...message, from: config.sender, key: credentials.key });
    let remote;
    const result = await resendEmail(async (...args) => {
      const response = await transport(...args);
      if (response.ok) try { remote = (await response.clone().json()).id; } catch {}
      return response;
    }, { ...message, from: config.sender, key: credentials.key });
    return { ...result, ...(remote ? { remote } : {}) };
  }
  async function emailStatus(config, credentials, remote) {
    require3(config.provider === "resend" && typeof remote === "string", "Gmail SMTP has no delivery-status API. Verify the inbox and record evidence.");
    const result = await providerJSON(transport, "https://api.resend.com/emails/" + encodeURIComponent(remote), {
      headers: { Authorization: "Bearer " + credentials.key } });
    require3(result.id === remote, "Email identity mismatch.");
    return { delivery: ["delivered","bounced","complained","failed","delivery_delayed","sent","queued"].includes(result.last_event) ? result.last_event : "unknown" };
  }
  async function testRelay(config, credentials, workspace, type) {
    const challenge = randomUUID(), url = type === "partner" ? config.origin + "/api/pillar/connection" : config.url;
    const raw = JSON.stringify({ event: challenge, workspace, operation: "connection-test", provider: type === "partner" ? "ThePropertyPillar" : "custom" });
    const time = String(Date.now()), path = new URL(url).pathname;
    const result = await providerJSON(options.transport || publicRequest, url, { method: "POST",
      headers: { "Content-Type": "application/json", "x-pillar-time": time,
        "x-pillar-signature": signature3(credentials.secret, time + "\n" + path + "\n" + raw) }, body: raw });
    require3(result.event === challenge && result.workspace === workspace && result.status === "accepted" &&
      equal3(result.proof, signature3(credentials.secret, "connection-response\n" + workspace + "\n" + challenge)),
      "Setup required: remote backend did not prove this workspace connection.");
    return { verified: true };
  }
  return { testZoho, receipt, sendEmail, emailStatus, testRelay };
}
