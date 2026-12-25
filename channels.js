import { createHmac, timingSafeEqual } from "node:crypto";
import { workspaceGmail } from "./workspace-gmail.js";
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  !!b &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const request = (transport, url, options) =>
  transport(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    ...options,
  });
// Shared Resend transport for workspace tests and queued workflow emails.
// Acceptance is not a delivery receipt. Ambiguous sends must never auto-retry.
export async function resendEmail(transport, message) {
  if (message.canSend && !message.canSend()) return { status: "Suppressed" };
  try {
    const response = await request(transport, "https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + message.key,
        "Content-Type": "application/json",
        "Idempotency-Key": message.idempotencyKey,
      },
      body: JSON.stringify({
        from: message.from, to: [message.to], subject: message.subject,
        text: message.text,
        ...(message.attachment ? { attachments: [{
          filename: message.attachment.name, content: message.attachment.download,
        }] } : {}),
      }),
    });
    if (!response.ok) {
      if (response.status === 401)
        return { status: "Failed", field: "apiKey", message: "Resend did not accept this API key. Replace it and try again." };
      if (response.status === 403)
        return { status: "Failed", field: "sender", message: "Check that this sender is verified in Resend and the key can send from it." };
      if (response.status === 402)
        return { status: "Failed", field: "action", message: "Check your Resend account's sending allowance or billing, then try again." };
      if ([400, 422, 429].includes(response.status))
        return { status: "Failed", field: "action", message: response.status === 429 ? "Resend is busy. Wait before sending another test." : "Resend rejected the email. Check your verified sender and test inbox, then try again." };
      return { status: "Review", message: "Delivery uncertain. Check Resend before sending another test." };
    }
    const body = await response.json();
    return typeof body.id === "string" && body.id
      ? { status: "Accepted" }
      : { status: "Review", message: "Delivery uncertain. Check Resend before sending another test." };
  } catch {
    return { status: "Review", message: "Delivery uncertain. Check Resend before sending another test." };
  }
}
// One Programmable Messaging request, with no automatic retries. Keep provider
// response bodies and authentication details out of caller-visible errors.
export async function twilioSMS(transport, config, message) {
  try {
    if (message.canSend && !message.canSend()) return { status: "Suppressed", message: "Buyer SMS settings changed. Request a new code after setup is enabled." };
    const response = await request(transport, "https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(config.smsSid) + "/Messages.json", {
      method: "POST", headers: {
        Authorization: "Basic " + Buffer.from(config.smsSid + ":" + config.smsToken).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: "+" + message.phone, From: config.smsFrom, Body: message.text }),
    });
    if (!response.ok) return { status: "Review", message: response.status === 401 || response.status === 403
      ? "Twilio rejected SMS access. Ask the workspace owner to check the Account SID, Auth Token and account permissions."
      : "Twilio did not accept the SMS. Ask the workspace owner to check the SMS sender, destination permissions, account balance and any trial recipient restrictions." };
    const result = await response.json();
    return result.sid ? { status: "Accepted" } : { status: "Review", message: "SMS delivery could not be confirmed. Wait one minute before requesting a new code." };
  } catch {
    return { status: "Review", message: "SMS delivery could not be confirmed. Wait one minute before requesting a new code." };
  }
}
export async function whatsappTemplate(transport, c, message) {
  const current = () => !message.canSend || message.canSend();
  try {
    if (!current()) return { status: "Suppressed" };
    const components = [...(message.components || [])];
    if (message.attachment) {
      let document;
      if (message.attachment.link) document = { link: message.attachment.link, filename: message.attachment.name };
      else {
        const file = new FormData();
        file.set("messaging_product", "whatsapp");
        file.set("type", "application/pdf");
        file.set("file", new Blob([Buffer.from(message.attachment.download, "base64")], { type: "application/pdf" }), message.attachment.name);
        const r = await request(transport, "https://graph.facebook.com/" + c.version + "/" + c.number + "/media", { method: "POST", headers: { Authorization: "Bearer " + c.token }, body: file });
        if (!r.ok) return { status: "Failed", reason: "Meta rejected the PDF upload. Check the approved project brochure." };
        const v = await r.json();
        if (!/^\d{1,64}$/.test(v.id || "")) return { status: "Review", reason: "PDF upload outcome uncertain; no message retry was attempted." };
        document = { id: v.id, filename: message.attachment.name };
      }
      components.unshift({ type: "header", parameters: [{ type: "document", document }] });
    }
    if (!current()) return { status: "Suppressed" };
    // Called immediately before /messages, after a potentially slow media upload.
    if (message.beforeSend && !message.beforeSend()) return { status: "Suppressed" };
    const r = await request(transport, "https://graph.facebook.com/" + c.version + "/" + c.number + "/messages", {
      method: "POST", headers: { Authorization: "Bearer " + c.token, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: message.phone, type: "template",
        ...(message.tag ? { biz_opaque_callback_data: message.tag } : {}),
        template: { name: message.template, language: { code: message.language }, components } }),
    });
    if (!r.ok) return { status: r.status < 500 && r.status !== 429 ? "Failed" : "Review", reason: "Meta did not accept the template message. Check sender access, approved template, language and recipient setup." };
    const v = await r.json(), item = v.messages?.[0];
    return typeof item?.id === "string" && item.id.length > 0 && item.id.length <= 512 && item.message_status !== "rejected"
      ? { status: "Accepted", remote: item.id } : { status: "Review", reason: "Provider acceptance is uncertain. Reconcile using the Meta delivery status; do not resend." };
  } catch { return { status: "Review", reason: "Provider outcome uncertain. Check Meta delivery status; no automatic resend will occur." }; }
}
export function channels({
  workspaceEmail,
  pageToken,
  configs = {},
  transport = fetch,
  check,
  ingest,
}) {
  const token = (firm, c) =>
    c.useOAuth === true ? pageToken?.(firm, c.page) : c.pageToken;
  const config = (firm) => configs[firm] || {};
  const emailConfig = (firm, delivery) =>
    workspaceEmail?.config(firm, delivery?.id) ?? config(firm);
  function status(firm) {
    const c = config(firm);
    return {
      WhatsApp: !!(c.waToken && c.waNumber && c.version && c.templates),
      Email: !!(emailConfig(firm).emailFrom && emailConfig(firm).emailKey),
      SMS: !!(c.smsFrom && c.smsSid && c.smsToken),
      Meta: !!(
        c.page &&
        token(firm, c) &&
        c.version &&
        c.appSecret &&
        c.verify
      ),
      Google: !!(c.googleKey && c.googleForm),
      live: c.live === true || emailConfig(firm).live === true,
    };
  }
  function allowed(firm, n, delivery) {
    const c = n.type === "Email" ? emailConfig(firm, delivery) : config(firm);
    if (n.type === "Email") return !!(c.emailFrom && c.emailKey && c.live === true);
    return (
      status(firm)[n.type] &&
      c.live === true &&
      (n.type !== "WhatsApp" ||
        (Object.hasOwn(c.templates, n.template) &&
          (c.templates[n.template].document === true) === !!n.attachment &&
          c.templates[n.template].body === n.text))
    );
  }
  async function deliver(firm, n, d) {
    const c = config(firm);
    if (!allowed(firm, n, d)) return n.type === "Email" ? "Suppressed" : "Blocked";
    if (n.type === "WhatsApp") {
      const template = c.templates[n.template];
      const components = [];
      if (n.attachment && (!d.attachment || !d.canSend?.())) return "Suppressed";
      if (n.text.includes("{{name}}"))
        components.push({
          type: "body",
          parameters: [{ type: "text", text: d.name }],
        });
      const result = await whatsappTemplate(transport, { number: c.waNumber, token: c.waToken, version: c.version }, {
        phone: d.phone, template: n.template, language: template.language, components,
        attachment: n.attachment ? d.attachment : null, canSend: d.canSend,
      });
      return result.status === "Failed" ? "Review" : result.status;
    } else if (n.type === "Email") {
      const email = emailConfig(firm, d);
      if (!allowed(firm, n, d) || (n.attachment && !d.attachment)) return "Suppressed";
      const message = {
        from: email.emailFrom, key: email.emailKey, to: d.email,
        subject: n.subject, text: d.text, attachment: d.attachment,
        idempotencyKey: "pillar-" + firm + "-" + d.id,
        canSend: () => allowed(firm, n, d) && (!d.canSend || d.canSend()),
      };
      const result = email.emailProvider === "gmail" ? await workspaceGmail(message) : await resendEmail(transport, message);
      return result.status === "Failed" ? "Review" : result.status;
    } else if (n.type === "SMS") {
      return (await twilioSMS(transport, c, d)).status;
    } else return "Blocked";
  }
  async function hook(req, res, path) {
    const u = new URL(req.url, "http://localhost");
    const entries = Object.entries(configs);
    if (req.method === "GET" && path === "/ads/meta") {
      check(
        u.searchParams.get("hub.mode") === "subscribe" &&
          entries.some(([, c]) =>
            equal(u.searchParams.get("hub.verify_token"), c.verify),
          ),
      );
      res.setHeader("Content-Type", "text/plain");
      return res.end(u.searchParams.get("hub.challenge") || "");
    }
    check(req.method === "POST");
    let length = 0;
    const chunks = [];
    for await (const part of req) {
      length += part.length;
      check(length <= 256000, "Too large.", 413);
      chunks.push(part);
    }
    const raw = Buffer.concat(chunks);
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      check(false, "Invalid JSON", 400);
    }
    if (path === "/ads/google") {
      const matches = entries.filter(
        ([, c]) =>
          c.googleForm &&
          String(data.form_id) === String(c.googleForm) &&
          equal(data.google_key, c.googleKey),
      );
      check(matches.length === 1);
      if (!data.is_test) {
        const values = Object.fromEntries(
          (data.user_column_data || []).map((x) => [
            x.column_id,
            x.string_value,
          ]),
        );
        ingest(Number(matches[0][0]), "Google", {
          external: data.lead_id,
          clickId: data.gcl_id,
          name:
            values.FULL_NAME ||
            [values.FIRST_NAME, values.LAST_NAME].filter(Boolean).join(" ") ||
            "Google lead",
          phone: values.PHONE_NUMBER,
          email: values.EMAIL,
          campaign: data.campaign_id,
        });
      }
    } else {
      check(data.object === "page");
      for (const entry of data.entry || []) {
        const matches = entries.filter(
          ([, c]) =>
            c.page &&
            String(c.page) === String(entry.id) &&
            c.appSecret &&
            equal(
              req.headers["x-hub-signature-256"],
              "sha256=" +
                createHmac("sha256", c.appSecret).update(raw).digest("hex"),
            ),
        );
        check(matches.length === 1);
        const [id, c] = matches[0];
        for (const item of entry.changes || []) {
          if (item.field !== "leadgen") continue;
          const v = item.value;
          check(
            String(v.page_id) === String(c.page) &&
              /^\d+$/.test(v.leadgen_id) &&
              status(id).Meta &&
              (!c.metaForm || String(c.metaForm) === String(v.form_id)),
          );
          const resp = await request(
            transport,
            "https://graph.facebook.com/" +
              c.version +
              "/" +
              v.leadgen_id +
              "?fields=id,field_data,form_id,ad_id",
            { headers: { Authorization: "Bearer " + token(id, c) } },
          );
          check(resp.ok, "Could not fetch lead", 502);
          const lead = await resp.json();
          check(
            lead.id === String(v.leadgen_id) &&
              String(lead.form_id) === String(v.form_id),
          );
          const values = Object.fromEntries(
            lead.field_data.map((x) => [x.name, x.values?.[0]]),
          );
          ingest(Number(id), "Meta", {
            external: lead.id,
            name: values.full_name || "Meta lead",
            phone: values.phone_number,
            email: values.email,
            campaign: lead.ad_id || v.ad_id,
          });
        }
      }
    }
    res.setHeader("Content-Type", "application/json");
    res.end("{}");
  }
  return { status, hook, allowed, deliver };
}
