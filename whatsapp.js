import { createHmac, timingSafeEqual } from "node:crypto";
import { extract } from "./intelligence.js";
export function whatsapp({
  allowed = () => true,
  db,
  one,
  run,
  now,
  check,
  receive,
  config,
  transport = fetch,
  onStatus,
  dispatchTemplates,
  current = () => true,
  canReply = () => true,
  canSendTurn = () => true,
}) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS wa_contact(thread INTEGER PRIMARY KEY,phone TEXT,number TEXT)",
  );
  const { firm, number, secret, verify, version, token, send } = config;
  const ready =
    Number.isSafeInteger(firm) &&
    firm > 0 &&
    /^\d+$/.test(number) &&
    secret &&
    verify;
  const graph = "https://graph.facebook.com/" + version + "/";
  let sending = false, activeWork = 0;
  const opt = { redirect: "error" };
  const headers = { Authorization: "Bearer " + token };
  async function fetchMedia(media, limit = 8388608) {
    check(token && /^v\d+\.\d+$/.test(version) && /^\d+$/.test(media));
    const info = await transport(graph + media + "?phone_number_id=" + number, {
      ...opt,
      headers,
      signal: AbortSignal.timeout(7000),
    });
    const data = await info.json(),
      url = new URL(data.url);
    check(
      url.protocol === "https:" &&
        url.hostname === "lookaside.fbsbx.com" &&
        data.file_size <= limit,
    );
    const r = await transport(url, {
      ...opt,
      headers,
      signal: AbortSignal.timeout(10000),
    });
    check(r.ok);
    let size = 0;
    const parts = [];
    for await (const bytes of r.body) {
      size += bytes.length;
      check(size <= limit);
      parts.push(bytes);
    }
    return Buffer.concat(parts);
  }
  async function handleWebhook(req, res) {
    check(ready, "Not configured.", 404);
    const query = new URL(req.url, "http://localhost").searchParams;
    if (req.method === "GET") {
      check(
        query.get("hub.mode") === "subscribe" &&
          query.get("hub.verify_token") === verify,
      );
      return res.end(query.get("hub.challenge") || "");
    }
    check(req.method === "POST");
    let n = 0;
    const chunks = [];
    for await (const part of req) {
      n += part.length;
      check(n <= 512000, "Too large.", 413);
      chunks.push(part);
    }
    const bytes = Buffer.concat(chunks);
    const sig = Buffer.from(
      "sha256=" + createHmac("sha256", secret).update(bytes).digest("hex"),
    );
    const provided = Buffer.from(req.headers["x-hub-signature-256"] || "");
    check(sig.length === provided.length && timingSafeEqual(sig, provided));
    const body = JSON.parse(bytes);
    check(body.object === "whatsapp_business_account");
    for (const entry of body.entry || [])
      for (const change of entry.changes || []) {
        const v = change.value;
        if (v?.metadata?.phone_number_id !== number) continue;
        for (const s of v.statuses || []) {
          onStatus?.(s);
          const states = ["Accepted", "Sent", "Delivered", "Read"];
          const next = {
            sent: "Sent",
            delivered: "Delivered",
            read: "Read",
            failed: "Failed",
          }[s.status];
          if (!next || typeof next !== "string" || !s.id || !s.recipient_id)
            continue;
          const r = one(
            "SELECT r.id,r.delivery FROM turns r JOIN wa_contact c ON c.thread=r.thread WHERE r.firm=? AND r.external=? AND c.number=? AND c.phone=? AND r.role<>'Buyer'",
            firm,
            "out:" + s.id,
            number,
            s.recipient_id,
          );
          if (!r) continue;
          if (
            (next === "Failed" && ["Accepted", "Sent"].includes(r.delivery)) ||
            (r.delivery !== "Failed" &&
              states.indexOf(next) > states.indexOf(r.delivery))
          )
            run(
              "UPDATE turns SET delivery=? WHERE firm=? AND id=?",
              next,
              firm,
              r.id,
            );
        }
        for (const m of v.messages || []) {
          if (
            !m.id ||
            !/^\d{7,15}$/.test(m.from) ||
            !m.timestamp ||
            !Number.isSafeInteger(Number(m.timestamp)) ||
            Math.abs(now() - Number(m.timestamp) * 1000) > 3600000 ||
            one("SELECT id FROM turns WHERE firm=? AND external=?", firm, m.id)
          )
            continue;
          let text = m.text?.body,
            failed = false;
          let attachment;
          if (["document", "image"].includes(m.type)) {
            failed = true;
            text = "[WhatsApp document · owner review]";
            attachment = {};
            try {
              const bytes = await fetchMedia(m[m.type].id, 2097152);
              const pdf = bytes.subarray(0, 5).toString() === "%PDF-";
              if (
                pdf ||
                bytes.subarray(0, 3).toString("hex") === "ffd8ff" ||
                bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
              ) {
                attachment.bytes = bytes.toString("base64");
                if (pdf) attachment.text = await extract("pdf", bytes);
              }
            } catch {}
          }
          if (m.type === "audio")
            try {
              text = await extract("voice", await fetchMedia(m.audio.id));
            } catch {
              failed = true;
            }
          if (!text || text.length > 2000) {
            text = "[Needs manual review]";
            failed = true;
          }
          await receive(
            firm,
            {
              op: "new",
              name:
                v.contacts
                  ?.find((c) => c.wa_id === m.from)
                  ?.profile?.name?.slice(0, 80) || "WhatsApp buyer",
              phone: m.from,
              attachment,
              voice: m.type === "audio",
              failed,
              text,
              providerTimestamp: Number(m.timestamp) * 1000,
              contextMessage: typeof m.context?.id === "string" && m.context.id.length <= 512 ? m.context.id : null,
            },
            m.id,
            number,
          );
        }
      }
    res.end("OK");
  }
  async function dispatchWork() {
    if (!ready) return;
    if (!current()) return;
    await dispatchTemplates?.();
    // A normal Save can retire this client while template work awaits I/O.
    if (!current()) return;
    if (
      !ready ||
      send !== true ||
      !token ||
      !/^v\d+\.\d+$/.test(version) ||
      sending
    )
      return;
    sending = true;
    try {
      const r = one(
        `SELECT r.*,c.phone,c.number,t.received,t.mode,t.consent,p.phone current,p.stage,f.paused,f.plan,f.expires FROM turns r JOIN threads t ON t.id=r.thread AND t.firm=r.firm JOIN wa_contact c ON c.thread=t.id JOIN prospects p ON p.id=t.lead AND p.firm=t.firm JOIN firms f ON f.id=t.firm WHERE r.firm=? AND t.channel='WhatsApp' AND r.delivery='Pending' ORDER BY r.id LIMIT 1`,
        firm,
      );
      if (!r) return;
      const eligible =
        current() && allowed(firm) &&
        canReply(r.phone) && canSendTurn(r) &&
        r.number === number &&
        r.phone === r.current &&
        !r.paused &&
        r.plan !== "Free" &&
        (!r.expires || r.expires > now()) &&
        now() - r.received < (r.origin?.startsWith("Gemini") ? 24 : 22) * 3600000 &&
        now() - r.at < 5 * 60000 &&
        (r.role === "Staff"
          ? r.mode === "Human"
          : (r.mode === "Auto" || (r.mode === "Human" && r.origin === "Gemini handoff")) && !["Lost", "Booked"].includes(r.stage)) &&
        (r.role !== "Follow-up" ||
          (r.consent &&
            !one(
              "SELECT id FROM tours WHERE firm=? AND lead=(SELECT lead FROM threads WHERE id=?) AND status='Scheduled'",
              firm,
              r.thread,
            )));
      if (
        !run(
          "UPDATE turns SET delivery=? WHERE id=? AND delivery='Pending'",
          eligible ? "Sending" : "Suppressed",
          r.id,
        ).changes ||
        !eligible
      )
        return;
      let status = "Review";
      try {
        const response = await transport(graph + number + "/messages", {
          ...opt,
          method: "POST",
          signal: AbortSignal.timeout(10000),
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: r.phone,
            type: "text",
            text: { body: r.body },
          }),
        });
        if (response.ok) {
          const message = (await response.json()).messages?.[0]?.id;
          if (
            typeof message === "string" &&
            message.length > 0 &&
            message.length <= 512
          ) {
            run(
              "UPDATE turns SET external=? WHERE firm=? AND id=?",
              "out:" + message,
              firm,
              r.id,
            );
            status = "Accepted";
          }
        }
      } catch {}
      run("UPDATE turns SET delivery=? WHERE id=?", status, r.id);
    } finally {
      sending = false;
    }
  }
  async function webhook(req, res) {
    activeWork++;
    try { return await handleWebhook(req, res); } finally { activeWork--; }
  }
  async function dispatch() {
    activeWork++;
    try { return await dispatchWork(); } finally { activeWork--; }
  }
  return { webhook, dispatch, busy: () => activeWork > 0, enabled: (id) => Boolean(ready && id === firm) };
}
