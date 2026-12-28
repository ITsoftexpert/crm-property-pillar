import {
  randomBytes,
  randomUUID,
  hkdfSync,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { permits } from "./monetization.js";
const date = (t) => new Date(t + 19800000).toISOString().slice(0, 10);
const amount = (n) => (n / 100).toFixed(2);
const xml = (v) =>
  String(v)
    .replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&apos;",
        })[c],
    )
    .replace(/[\x00-\x1f]/g, " ");
const digits = (s) => typeof s === "string" && /^\d{1,32}$/.test(s);
const requireData = (ok, msg = "Check vendor configuration.") => {
  if (!ok) throw Object.assign(Error(msg), { status: 409 });
};
export function tallyVoucher(id, r, c) {
  const party = c?.parties?.[r.deal],
    bank = c?.accounts?.[r.method];
  requireData(
    c?.company && party && bank && party !== bank,
    "Map company, deal party and payment ledger first.",
  );
  const entry = (ledger, n, customer) =>
    "<ALLLEDGERENTRIES.LIST><LEDGERNAME>" +
    xml(ledger) +
    "</LEDGERNAME><ISDEEMEDPOSITIVE>" +
    (n < 0 ? "Yes" : "No") +
    "</ISDEEMEDPOSITIVE><ISPARTYLEDGER>" +
    (customer ? "Yes" : "No") +
    "</ISPARTYLEDGER><AMOUNT>" +
    amount(n) +
    "</AMOUNT>" +
    (customer
      ? "<BILLALLOCATIONS.LIST><BILLTYPE>On Account</BILLTYPE><AMOUNT>" +
        amount(n) +
        "</AMOUNT></BILLALLOCATIONS.LIST>"
      : "") +
    "</ALLLEDGERENTRIES.LIST>";
  return (
    "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Import</TALLYREQUEST><TYPE>Data</TYPE><ID>Vouchers</ID></HEADER><BODY><DESC><STATICVARIABLES><SVCURRENTCOMPANY>" +
    xml(c.company) +
    '</SVCURRENTCOMPANY></STATICVARIABLES></DESC><DATA><TALLYMESSAGE><VOUCHER ACTION="Create"><DATE>' +
    date(r.created).replaceAll("-", "") +
    "</DATE><VOUCHERTYPENAME>" +
    (r.amount < 0 ? "Payment" : "Receipt") +
    "</VOUCHERTYPENAME><VOUCHERNUMBER>P" +
    id +
    "-" +
    r.id +
    "</VOUCHERNUMBER><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><ISINVOICE>No</ISINVOICE><NARRATION>" +
    xml(r.reference) +
    "</NARRATION>" +
    entry(bank, -r.amount, false) +
    entry(party, r.amount, true) +
    "</VOUCHER></TALLYMESSAGE></DATA></BODY></ENVELOPE>"
  );
}
export function gstSnapshot(doc, g) {
  const { seller, buyer, sac, place, rate } = g;
  const valid = (p) =>
    p?.name &&
    p.address &&
    /^\d{2}$/.test(p.state) &&
    p.stateName &&
    (!p.gstin ||
      (/^\d{2}[A-Z0-9]{13}$/.test(p.gstin) && p.gstin.startsWith(p.state)));
  requireData(
    doc.currency === "INR" &&
      doc.tax != null &&
      valid(seller) &&
      seller.gstin &&
      valid(buyer) &&
      place?.name &&
      /^\d{2}$/.test(place.code) &&
      /^\d{6}$/.test(sac) &&
      Number.isInteger(rate) &&
      rate > 0 &&
      rate <= 40,
    "Check GST profile, INR package and place of supply.",
  );
  const base = doc.amount - doc.tax;
  requireData(
    Math.round((Math.abs(base) * rate) / 100) === Math.abs(doc.tax),
    "Tax differs from approved rate. Finance review required.",
  );
  const local = seller.state === place.code;
  const cgst = local
    ? Math.sign(doc.tax) * Math.floor(Math.abs(doc.tax) / 2)
    : 0;
  return {
    seller,
    buyer,
    sac,
    place,
    rate,
    base,
    cgst,
    sgst: local ? doc.tax - cgst : 0,
    igst: local ? 0 : doc.tax,
    total: doc.amount,
    item: doc.item,
    original: doc.number,
    local,
  };
}
export function gstPaper(r) {
  const party = (p) => [
    p.name,
    p.address,
    p.stateName + " (" + p.state + ") | GSTIN " + (p.gstin || "Unregistered"),
  ];
  return {
    pdf: {
      brand: "Pillar | Finance review | Not issued",
      title: r.credit ? "GST credit note draft" : "GST invoice draft",
      lines: [
        r.serial + " | " + date(r.created),
        "Supplier",
        ...party(r.seller),
        "Bill to",
        ...party(r.buyer),
        "Place of supply " + r.place.name + " (" + r.place.code + ")",
        "Service " + r.item + " | SAC " + r.sac,
        "Billing reference " + r.original,
        ...(r.credit ? ["Against " + r.credit] : []),
        "Taxable value INR " + amount(r.base),
        ...(r.local
          ? [
              "CGST " + r.rate / 2 + "%   " + amount(r.cgst),
              "SGST " + r.rate / 2 + "%   " + amount(r.sgst),
            ]
          : ["IGST " + r.rate + "%   " + amount(r.igst)]),
        "Total INR " + amount(r.total),
        "Reverse charge: No | Domestic regular services only",
        "Awaiting authorized approval and IRP processing where applicable.",
      ],
    },
  };
}
export function vendor33({
  options,
  ops,
  firm,
  one,
  all,
  tx,
  now,
  check,
  field,
  numbers,
  tenants,
  makeWA,
}) {
  const cfg = options.vendors || {},
    meta = cfg.meta,
    transport = options.transport || fetch;
  const hosted = !!(options.origin || options.transport);
  const metaReady = !!(
    meta &&
    options.origin &&
    options.mfaKey &&
    digits(meta.appId) &&
    digits(meta.configId) &&
    meta.secret &&
    meta.verify &&
    /^v\d+\.\d+$/.test(meta.version)
  );
  const pending = new Map(),
    reserved = new Set();
  const context = (f, u) => ops.context(f, u, true, null);
  const key = (id) =>
    hkdfSync(
      "sha256",
      options.mfaKey,
      "pillar-embedded-whatsapp",
      String(id),
      32,
    );
  function pack(id, token) {
    const iv = randomBytes(12),
      aes = createCipheriv("aes-256-gcm", key(id), iv);
    return Buffer.concat([
      iv,
      aes.update(token),
      aes.final(),
      aes.getAuthTag(),
    ]).toString("base64");
  }
  function install(id, record) {
    requireData(
      !numbers.has(record.number) &&
        !tenants.has(id) &&
        options.wa?.firm !== id &&
        record.appId === meta.appId,
    );
    const bytes = Buffer.from(record.sealed, "base64");
    const aes = createDecipheriv("aes-256-gcm", key(id), bytes.subarray(0, 12));
    aes.setAuthTag(bytes.subarray(-16));
    const token = Buffer.concat([
      aes.update(bytes.subarray(12, -16)),
      aes.final(),
    ]).toString();
    const config = {
      firm: id,
      number: record.number,
      secret: meta.secret,
      verify: meta.verify,
      version: meta.version,
      token,
      send: meta.send === true && record.send === true,
    };
    const client = makeWA(config);
    tenants.set(id, { client, config });
    numbers.set(config.number, id);
  }
  if (metaReady)
    for (const row of all(
      "SELECT firm,body FROM op_records WHERE kind='wa33' AND ref='inbox'",
    )) {
      const r = JSON.parse(row.body);
      if (r.active) install(row.firm, r);
    }
  async function request(url, init = {}) {
    return transport(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
  }
  async function json(url, init) {
    const res = await request(url, init);
    requireData(res.ok, "Provider did not acknowledge. Check its dashboard.");
    return res.json();
  }
  function allowed(f, u) {
    return (
      f &&
      !f.paused &&
      (!f.expires || f.expires > now()) &&
      one(
        "SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'",
        f.id,
        u.id,
      ) &&
      (!options.requireAdminMFA ||
        one("SELECT uid FROM factors WHERE uid=?", u.id))
    );
  }
  function signup(f, u, b, d, session) {
    const id = f.id;
    check(
      metaReady &&
        permits(f, "whatsapp_ai") &&
        f.plan !== "Free" &&
        !options.inboxFor(id),
    );
    if (b.op === "start") {
      for (const [k, x] of pending)
        if (x.until < now() || x.id === id) pending.delete(k);
      const nonce = randomUUID();
      pending.set(nonce, { id, user: u.id, session, until: now() + 600000 });
      return {
        appId: meta.appId,
        configId: meta.configId,
        version: meta.version,
        nonce,
      };
    }
    const p = pending.get(b.nonce);
    check(
      p &&
        p.id === id &&
        p.user === u.id &&
        p.session === session &&
        p.until > now(),
    );
    const number = b.number,
      waba = b.waba,
      code = field(b.code, 4096);
    check(
      digits(number) &&
        digits(waba) &&
        !numbers.has(number) &&
        !reserved.has(number) &&
        !reserved.has("w" + waba) &&
        !all(
          "SELECT body FROM op_records WHERE kind='wa33' AND ref='inbox'",
        ).some((row) => {
          const other = JSON.parse(row.body);
          return other.active && other.waba === waba;
        }) &&
        !reserved.has("f" + id),
    );
    pending.delete(b.nonce);
    reserved.add(number);
    reserved.add("w" + waba);
    reserved.add("f" + id);
    return async () => {
      try {
        const base = "https://graph.facebook.com/" + meta.version + "/";
        const result = await json(
          base +
            "oauth/access_token?" +
            new URLSearchParams({
              client_id: meta.appId,
              client_secret: meta.secret,
              code,
            }),
        );
        const token = result.access_token;
        requireData(typeof token === "string" && token.length > 0);
        const headers = {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        };
        const list = await json(
          base + waba + "/phone_numbers?fields=id,status&limit=100",
          { headers },
        );
        const phone = list.data?.find((x) => x.id === number);
        requireData(
          phone,
          "Number does not belong to the authorized business.",
        );
        check(allowed(firm(id), u));
        if (phone.status !== "CONNECTED") {
          requireData(
            /^\d{6}$/.test(b.pin),
            "Enter the six-digit registration PIN.",
          );
          const registration = await json(base + number + "/register", {
            method: "POST",
            headers,
            body: JSON.stringify({ messaging_product: "whatsapp", pin: b.pin }),
          });
          requireData(registration.success === true);
        }
        const sub = await json(base + waba + "/subscribed_apps", {
          method: "POST",
          headers,
          body: JSON.stringify({
            override_callback_uri: options.origin + "/whatsapp/" + id,
            verify_token: meta.verify,
          }),
        });
        requireData(sub.success === true);
        const record = {
          appId: meta.appId,
          waba,
          number,
          active: true,
          send: false,
          sealed: pack(id, token),
        };
        tx(() => {
          const cur = firm(id);
          check(
            allowed(cur, u) &&
              permits(cur, "whatsapp_ai") &&
              cur.plan !== "Free" &&
              !options.inboxFor(id),
          );
          d.save("wa33", "inbox", null, null, record, true);
          d.note(null, "Embedded WhatsApp inbox linked · inbound only");
        });
        install(id, record);
        return {};
      } finally {
        reserved.delete(number);
        reserved.delete("w" + waba);
        reserved.delete("f" + id);
      }
    };
  }
  async function postZoho(r, c) {
    const account = c.deals?.[r.deal];
    requireData(
      r.amount > 0 &&
        digits(account?.customer) &&
        digits(account.invoice) &&
        digits(c.organization) &&
        ["in", "com", "eu"].includes(c.region),
      "Map the customer and invoice. Refunds require reconciliation.",
    );
    const auth = await json(
      "https://accounts.zoho." + c.region + "/oauth/v2/token",
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: c.clientId,
          client_secret: c.clientSecret,
          refresh_token: c.refreshToken,
        }),
      },
    );
    requireData(auth.access_token);
    const value = r.amount / 100;
    const res = await json(
      "https://www.zohoapis." +
        c.region +
        "/books/v3/customerpayments?organization_id=" +
        c.organization,
      {
        method: "POST",
        headers: {
          Authorization: "Zoho-oauthtoken " + auth.access_token,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          customer_id: account.customer,
          payment_mode:
            r.method === "Bank"
              ? "banktransfer"
              : r.method === "Cash"
                ? "cash"
                : "others",
          amount: value,
          date: date(r.created),
          reference_number: r.reference,
          invoices: [{ invoice_id: account.invoice, amount_applied: value }],
        }),
      },
    );
    requireData(res.code === 0 && digits(res.payment?.payment_id));
    return res.payment.payment_id;
  }
  async function postTally(id, r, c) {
    const url = new URL(c.url);
    requireData(
      (url.protocol === "https:" || url.origin === "http://127.0.0.1:9000") &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash,
    );
    const res = await request(url.href, {
      method: "POST",
      headers: {
        "content-type": "text/xml;charset=utf-8",
        ...(c.token ? { authorization: "Bearer " + c.token } : {}),
      },
      body: tallyVoucher(id, r, c),
    });
    const result = await res.text();
    requireData(
      res.ok &&
        /<CREATED>\s*1\s*<\/CREATED>/i.test(result) &&
        /<ERRORS>\s*0\s*<\/ERRORS>/i.test(result) &&
        !/<LINEERROR>/i.test(result),
    );
    return "P" + id + "-" + r.id;
  }
  function act(f, u, b, session) {
    const id = f.id,
      d = context(f, u),
      config = cfg.workspaces?.[id] || {},
      inbox = d.rec("wa33", "inbox");
    const ledger = permits(f, "inventory_clp");
    if (b.op === "state") {
      const entries = ledger
        ? all(
            "SELECT id,deal,amount,method,reference,created FROM receipts WHERE firm=? ORDER BY id DESC LIMIT 100",
            id,
          )
        : [];
      return {
        zohoManaged: options.zohoManaged?.(id) === true,
        sandbox: options.billing?.mode !== "live",
        workspaceManaged: options.workspaceWA?.managed(id) === true,
        gateways: ["stripe", "razorpay"].filter((k) => options.billing?.[k]),
        embedded:
          metaReady &&
          permits(f, "whatsapp_ai") &&
          f.plan !== "Free" &&
          !options.inboxFor(id),
        linked: !!inbox?.active,
        send: !!options.inboxFor(id)?.send,
        canSend: !!meta?.send,
        gst: !!config.gst,
        documents: d
          .many("gst33")
          .map((x) => ({ ref: x.ref, serial: x.serial })),
        tally: !!config.tally,
        tallyPost: hosted && config.tally?.post === true,
        zohoPost: hosted && config.zoho?.post === true,
        zoho: !!config.zoho,
        entries: entries.map((r) => ({
          ...r,
          postings: Object.fromEntries(
            ["tally", "zoho"].map((k) => [
              k,
              (() => {
                const job = d.rec("post33", k + "-" + r.id);
                return job?.status === "Sending" && now() - job.at > 300000
                  ? "Review"
                  : job?.status || "New";
              })(),
            ]),
          ),
        })),
      };
    }
    check(allowed(f, u));
    if (["start", "finish"].includes(b.op)) return signup(f, u, b, d, session);
    if (b.op === "unlink") {
      check(inbox?.active && b.confirm === "UNLINK");
      d.update("wa33", inbox, { active: false, send: false, sealed: null });
      d.note(null, "Local WhatsApp authorization removed");
      return () => {
        if (tenants.get(id)?.config.number === inbox.number) {
          tenants.delete(id);
          numbers.delete(inbox.number);
        }
        return {};
      };
    }
    if (b.op === "inbox") {
      check(
        metaReady &&
          inbox?.active &&
          tenants.get(id)?.config.number === inbox.number,
      );
      const send = b.confirm === "SEND";
      check(
        b.confirm === "STOP" ||
          (send &&
            meta.send === true &&
            permits(f, "whatsapp_ai") &&
            f.plan !== "Free"),
      );
      d.update("wa33", inbox, { send });
      d.note(null, "WhatsApp replies " + (send ? "enabled" : "paused"));
      return () => {
        const v = tenants.get(id);
        v.config.send = send;
        v.client = makeWA(v.config);
        return {};
      };
    }
    if (b.op === "gst") {
      const ref = field(b.ref, 100),
        doc = d.rec("invoice32", ref);
      check(doc && config.gst);
      let saved = d.rec("gst33", ref);
      if (!saved) {
        const original = doc.reversal ? d.rec("gst33", ref.slice(7)) : null;
        requireData(
          !doc.reversal || original,
          "Prepare the original invoice before a credit note.",
        );
        const data = gstSnapshot(doc, original || config.gst);
        const t = now(),
          dt = date(t),
          fy = +dt.slice(0, 4) - Number(+dt.slice(5, 7) < 4);
        const prefix = (original ? "C" : "I") + fy + "-";
        const seq =
          one(
            "SELECT count(*) AS n FROM op_records WHERE kind='gst33' AND body LIKE ?",
            '%\"serial\":\"' + prefix + "%",
          ).n + 1;
        const serial = prefix + String(seq).padStart(8, "0");
        saved = d.save("gst33", ref, null, null, {
          ...data,
          serial,
          created: t,
          credit: original?.serial,
        });
        d.note(null, "GST draft prepared " + serial);
      }
      return gstPaper(saved);
    }
    check(ledger && ["xml", "post", "resolve"].includes(b.op));
    const r = one(
      "SELECT * FROM receipts WHERE firm=? AND id=?",
      id,
      Number(b.receipt),
    );
    check(r);
    if (b.op === "xml")
      return {
        name: "Tally-" + r.id + ".xml",
        mime: "application/xml",
        download: Buffer.from(tallyVoucher(id, r, config.tally)).toString(
          "base64",
        ),
      };
    const k = b.target,
      ref = k + "-" + r.id;
    check(k !== "zoho" || !options.zohoManaged?.(id), "Use Finance connections to reconcile this Zoho receipt.", 409);
    if (b.op === "resolve") {
      check(
        ["zoho", "tally"].includes(k) &&
          ["Matched", "Not posted"].includes(b.outcome),
      );
      const job = d.rec("post33", ref);
      requireData(
        job &&
          (job.status === "Review" ||
            (job.status === "Sending" && now() - job.at > 300000)),
        "No pending reconciliation",
      );
      const evidence = field(b.evidence, 140);
      d.update("post33", job, {
        status: b.outcome,
        evidence,
        resolvedBy: u.id,
        resolvedAt: now(),
      });
      d.note(
        null,
        "Ledger review " + ref + " · " + b.outcome + " · " + evidence,
      );
      return { posting: b.outcome };
    }
    check(
      ["zoho", "tally"].includes(k) &&
        hosted &&
        config[k]?.post === true &&
        b.confirm === "POST",
    );
    requireData(
      !d.rec("post33", ref),
      "Posting already attempted. Reconcile in the ledger first.",
    );
    const job = d.save("post33", ref, null, null, {
      status: "Sending",
      actor: u.id,
    });
    d.note(null, "Posting " + k + " receipt #" + r.id);
    return async () => {
      let remote;
      try {
        remote =
          k === "zoho"
            ? await postZoho(r, config.zoho)
            : await postTally(id, r, config.tally);
      } catch {}
      tx(() =>
        d.update("post33", job, {
          status: remote ? "Accepted" : "Review",
          remote,
        }),
      );
      return { posting: remote ? "Accepted" : "Review" };
    };
  }
  return {
    act,
    metaReady,
    verifying: (id) => metaReady && reserved.has("f" + id),
  };
}
