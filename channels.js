import { createHmac, timingSafeEqual } from "node:crypto";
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
export function channels({
  pageToken,
  configs = {},
  transport = fetch,
  check,
  ingest,
}) {
  const token = (firm, c) =>
    c.useOAuth === true ? pageToken?.(firm, c.page) : c.pageToken;
  const config = (firm) => configs[firm] || {};
  function status(firm) {
    const c = config(firm);
    return {
      WhatsApp: !!(c.waToken && c.waNumber && c.version && c.templates),
      Email: !!(c.emailFrom && c.emailKey),
      SMS: !!(c.smsFrom && c.smsSid && c.smsToken),
      Meta: !!(
        c.page &&
        token(firm, c) &&
        c.version &&
        c.appSecret &&
        c.verify
      ),
      Google: !!(c.googleKey && c.googleForm),
      live: c.live === true,
    };
  }
  function allowed(firm, n) {
    const c = config(firm);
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
    if (!allowed(firm, n)) return "Blocked";
    let url, body, headers, receipt;
    if (n.type === "WhatsApp") {
      const template = c.templates[n.template];
      const components = [];
      if (n.attachment) {
        if (!d.attachment || !d.canSend?.()) return "Suppressed";
        const file = new FormData();
        file.set("messaging_product", "whatsapp");
        file.set("type", "application/pdf");
        file.set(
          "file",
          new Blob([Buffer.from(d.attachment.download, "base64")], {
            type: "application/pdf",
          }),
          d.attachment.name,
        );
        const uploaded = await request(
          transport,
          "https://graph.facebook.com/" +
            c.version +
            "/" +
            c.waNumber +
            "/media",
          {
            method: "POST",
            headers: { Authorization: "Bearer " + c.waToken },
            body: file,
          },
        );
        if (!uploaded.ok) return "Review";
        const { id } = await uploaded.json();
        if (typeof id !== "string" || !/^\d{1,64}$/.test(id)) return "Review";
        if (!d.canSend()) return "Suppressed";
        components.push({
          type: "header",
          parameters: [
            { type: "document", document: { id, filename: d.attachment.name } },
          ],
        });
      }
      if (n.text.includes("{{name}}"))
        components.push({
          type: "body",
          parameters: [{ type: "text", text: d.name }],
        });
      url =
        "https://graph.facebook.com/" +
        c.version +
        "/" +
        c.waNumber +
        "/messages";
      headers = {
        Authorization: "Bearer " + c.waToken,
        "Content-Type": "application/json",
      };
      body = JSON.stringify({
        messaging_product: "whatsapp",
        to: d.phone,
        type: "template",
        template: {
          name: n.template,
          language: { code: template.language },
          components,
        },
      });
      receipt = (j) => j.messages?.[0]?.id;
    } else if (n.type === "Email") {
      url = "https://api.resend.com/emails";
      headers = {
        Authorization: "Bearer " + c.emailKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "pillar-" + firm + "-" + d.id,
      };
      body = JSON.stringify({
        from: c.emailFrom,
        to: [d.email],
        subject: n.subject,
        ...(d.attachment
          ? {
              attachments: [
                { filename: d.attachment.name, content: d.attachment.download },
              ],
            }
          : {}),
        text: d.text,
      });
      receipt = (j) => j.id;
    } else if (n.type === "SMS") {
      url =
        "https://api.twilio.com/2010-04-01/Accounts/" +
        c.smsSid +
        "/Messages.json";
      headers = {
        Authorization:
          "Basic " +
          Buffer.from(c.smsSid + ":" + c.smsToken).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      };
      body = new URLSearchParams({
        To: "+" + d.phone,
        From: c.smsFrom,
        Body: d.text,
      });
      receipt = (j) => j.sid;
    } else return "Blocked";
    const response = await request(transport, url, {
      method: "POST",
      headers,
      body,
    });
    return response.ok && receipt(await response.json())
      ? "Accepted"
      : "Review";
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
