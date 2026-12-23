import { feed40 } from "./feeds40.mjs";
import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
const check = (x) => {
  if (!x)
    throw Error(
      "Verify connector configuration, response and provider receipts.",
    );
};
const hash = (x) => createHash("sha256").update(x).digest("hex");
const salesHost = (h) =>
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.my\.salesforce\.com$/.test(h);
const site = (value) => {
  const u = new URL(value);
  check(
    u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !u.search &&
      !u.port,
  );
  return u;
};
async function request(fetcher, url, options = {}) {
  const r = await fetcher(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  check(r.ok);
  if (r.status === 204) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    check(size <= 4194304);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export async function refresh39(c, fetcher = fetch) {
  if (!c.oauth) return c;
  const { clientId, clientSecret, refreshToken } = c.oauth;
  check(clientId && clientSecret && refreshToken);
  let url;
  if (["searchconsole", "businessprofile", "google", "sheets"].includes(c.key))
    url = "https://oauth2.googleapis.com/token";
  else if (c.key === "zoho") {
    check(["in", "com", "eu"].includes(c.region));
    url = "https://accounts.zoho." + c.region + "/oauth/v2/token";
  } else {
    check(c.key === "salesforce" && salesHost(c.host));
    url = "https://" + c.host + "/services/oauth2/token";
  }
  const result = await request(fetcher, url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  check(typeof result.access_token === "string" && result.access_token);
  return { ...c, token: result.access_token };
}
export async function contacts39(config, forward, fetcher = fetch) {
  const c = await refresh39(config, fetcher);
  const bound = c.maxPages ?? 25;
  check(c.token && Number.isInteger(bound) && bound > 0 && bound <= 100);
  let url,
    auth = "Bearer " + c.token,
    kind = c.key,
    base,
    page = c.page || 1;
  if (kind === "zoho") {
    check(
      ["in", "com", "eu"].includes(c.region) &&
        Number.isInteger(page) &&
        page >= 1 &&
        page <= 10,
    );
    base =
      "https://www.zohoapis." +
      c.region +
      "/crm/v8/Leads?fields=Last_Name,Mobile&per_page=200&";
    auth = "Zoho-oauthtoken " + c.token;
    url = base + "page=" + page;
  } else if (kind === "salesforce") {
    check(salesHost(c.host) && /^v\d+\.0$/.test(c.version));
    base = "https://" + c.host;
    url =
      base +
      "/services/data/" +
      c.version +
      "/query?" +
      new URLSearchParams({
        q: "SELECT Id,Name,Phone FROM Lead WHERE Phone != null ORDER BY LastModifiedDate DESC, Id",
      });
  } else if (kind === "sheets" && c.spreadsheet) {
    check(
      /^[a-zA-Z0-9_-]{10,150}$/.test(c.spreadsheet) &&
        typeof c.range === "string" &&
        c.range.length > 0 &&
        c.range.length < 150,
    );
    url =
      "https://sheets.googleapis.com/v4/spreadsheets/" +
      c.spreadsheet +
      "/values/" +
      encodeURIComponent(c.range) +
      "?majorDimension=ROWS";
  } else {
    check(
      !c.oauth &&
        [
          "exotel",
          "myoperator",
          "knowlarity",
          "99acres",
          "magicbricks",
          "housing",
          "bayut",
          "propertyfinder",
          "sell-do",
          "leadsquared",
          "sheets",
        ].includes(kind),
    );
    base = site(c.feed).href;
    url = base;
  }
  // Complete a bounded read before any CRM write. Duplicate IDs must describe the same contact.
  const queued = [],
    byId = new Map();
  let count = 0;
  function stage(lead) {
    check(++count <= 50000);
    check(
      typeof lead.name === "string" &&
        lead.name.trim() &&
        lead.name.length <= 80 &&
        !/[\x00-\x1f]/.test(lead.name),
    );
    const digits = lead.phone.replace(/[\s()+-]/g, "");
    check(/^[1-9]\d{6,14}$/.test(digits));
    if (lead.external != null) {
      check(
        typeof lead.external === "string" ||
          Number.isSafeInteger(lead.external),
      );
      const id = String(lead.external).trim(),
        normalized = digits.length === 10 ? "91" + digits : digits;
      check(id.length > 0 && id.length <= 128);
      if (byId.has(id)) {
        check(byId.get(id) === normalized);
        return;
      }
      byId.set(id, normalized);
      lead.external = id;
    }
    queued.push(lead);
  }
  const pages = new Set();
  while (url) {
    check(!pages.has(url) && pages.size < bound);
    pages.add(url);
    const batch = await request(fetcher, url, {
      headers: { Authorization: auth },
    });
    if (!batch) {
      check(pages.size === 1);
      break;
    }
    if (kind === "zoho" || kind === "salesforce") {
      const rows = kind === "zoho" ? batch.data : batch.records;
      check(Array.isArray(rows) && rows.length <= 2000);
      for (const row of rows) {
        const name = kind === "zoho" ? row.Last_Name : row.Name,
          phone = kind === "zoho" ? row.Mobile : row.Phone;
        if (!phone || !name) continue;
        stage({
          op: "lead",
          name,
          phone: String(phone),
          external: row.id ?? row.Id,
        });
      }
    } else {
      const pageData = feed40(c, batch);
      check(!pageData.rejected.length);
      for (const lead of pageData.valid) {
        stage(lead);
      }
    }
    url = null;
    if (kind === "salesforce" && batch.done === false)
      check(batch.nextRecordsUrl);
    if (kind === "salesforce" && batch.nextRecordsUrl) {
      check(
        /^\/services\/data\/v\d+\.0\/query\/[A-Za-z0-9_-]+$/.test(
          batch.nextRecordsUrl,
        ),
      );
      url = base + batch.nextRecordsUrl;
    } else if (kind === "zoho" && batch.info?.more_records) {
      const token = batch.info.next_page_token;
      if (!token) check(++page <= 10);
      url =
        base +
        (token ? "page_token=" + encodeURIComponent(token) : "page=" + page);
    } else if (!["zoho", "salesforce"].includes(kind) && batch.next) {
      check(
        base && typeof batch.next === "string" && batch.next.length <= 1024,
      );
      url = base + "?cursor=" + encodeURIComponent(batch.next);
    }
  }
  for (const lead of queued) await forward(c, lead, fetcher);
  return queued.length;
}
export function verify39(c, p, now = Date.now()) {
  check(
    c.secret?.length >= 32 &&
      p.path === "/" + c.key &&
      /^\d{13}$/.test(p.time) &&
      Math.abs(now - Number(p.time)) <= 300000 &&
      /^[0-9a-f]{64}$/.test(p.signature),
  );
  check(
    timingSafeEqual(
      Buffer.from(p.signature, "hex"),
      createHmac("sha256", c.secret)
        .update(p.time + "\n" + p.path + "\n" + p.raw)
        .digest(),
    ),
  );
  const b = JSON.parse(p.raw);
  check(
    b.workspace === c.workspace &&
      Number.isSafeInteger(c.workspace) &&
      /^[0-9a-f]{64}$/.test(b.event),
  );
  return b;
}
export async function conversion39(c, packet, fetcher = fetch) {
  const { event, data: d, workspace } = verify39(c, packet);
  check(
    c.enabled === true &&
      c.key === "conversions" &&
      ["booked", "cancelled"].includes(d.event) &&
      d.currency === "INR" &&
      Number.isSafeInteger(d.priceMinor) &&
      d.priceMinor > 0 &&
      Number.isSafeInteger(d.id),
  );
  const order = "pillar-" + workspace + "-" + d.id,
    network = d.attribution?.network,
    when = new Date(d.closed || d.created).toISOString();
  mkdirSync(c.dir, { recursive: true, mode: 0o700 });
  const path = join(c.dir, event),
    digest = hash(packet.raw);
  if (existsSync(path + ".ack")) {
    const prior = JSON.parse(readFileSync(path + ".ack", "utf8"));
    check(prior.digest === digest);
    return prior.ack;
  }
  let url,
    body,
    headers = { "Content-Type": "application/json" };
  if (network === "Google") {
    const g = await refresh39({ ...c.google, key: "google" }, fetcher);
    check(g.token && /^\d+$/.test(g.customer) && /^\d+$/.test(g.action));
    headers.Authorization = "Bearer " + g.token;
    if (d.event === "booked") {
      check(/^[a-zA-Z0-9_-]{5,250}$/.test(d.clickId || ""));
      url = "https://datamanager.googleapis.com/v1/events:ingest";
      body = {
        destinations: [
          {
            operatingAccount: {
              accountType: "GOOGLE_ADS",
              accountId: g.customer,
            },
            productDestinationId: g.action,
          },
        ],
        events: [
          {
            transactionId: order,
            eventTimestamp: when,
            adIdentifiers: { gclid: d.clickId },
            conversionValue: d.priceMinor / 100,
            currency: d.currency,
          },
        ],
      };
    } else {
      check(/^v\d+$/.test(g.version) && g.developerToken && d.closed);
      url =
        "https://googleads.googleapis.com/" +
        g.version +
        "/customers/" +
        g.customer +
        ":uploadConversionAdjustments";
      headers["developer-token"] = g.developerToken;
      body = {
        partialFailure: true,
        conversionAdjustments: [
          {
            orderId: order,
            conversionAction:
              "customers/" + g.customer + "/conversionActions/" + g.action,
            adjustmentType: "RETRACTION",
            adjustmentDateTime: when.slice(0, 19).replace("T", " ") + "+00:00",
          },
        ],
      };
    }
  } else {
    const m = c.meta;
    check(
      network === "Meta" &&
        m?.token &&
        /^v\d+\.0$/.test(m.version) &&
        /^\d+$/.test(m.dataset) &&
        /^\d+$/.test(d.attribution.external),
    );
    url =
      "https://graph.facebook.com/" + m.version + "/" + m.dataset + "/events";
    headers.Authorization = "Bearer " + m.token;
    body = {
      data: [
        {
          event_name: d.event === "booked" ? "Purchase" : "BookingCancelled",
          event_id: order + "-" + d.event,
          event_time: Math.floor(Date.parse(when) / 1000),
          action_source: "system_generated",
          user_data: { lead_id: d.attribution.external },
          custom_data: {
            order_id: order,
            currency: d.currency,
            value: d.priceMinor / 100,
          },
        },
      ],
    };
    if (m.testCode) body.test_event_code = m.testCode;
  }
  writeFileSync(path + ".started", digest, { mode: 0o600, flag: "wx" });
  const response = await request(fetcher, url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  check(
    !response.error &&
      !response.partialFailureError &&
      (network === "Google"
        ? d.event === "booked"
          ? response.requestId
          : response.results?.length === 1
        : response.events_received === 1),
  );
  const ack = {
    event,
    status: "accepted",
    receipt: response.requestId || response.fbtrace_id || event,
  };
  writeFileSync(path + ".ack", JSON.stringify({ digest, ack }), {
    mode: 0o600,
    flag: "wx",
  });
  return ack;
}
export async function purge39(config, event, d, fetcher = fetch) {
  const route = config.processors?.[d.provider];
  check(
    route?.token &&
      route.url &&
      route.mapping?.[d.lead] &&
      /^[a-z0-9_-]+$/.test(d.provider),
  );
  const result = await request(fetcher, site(route.url).href, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + route.token,
      "Idempotency-Key": event,
    },
    body: JSON.stringify({
      event,
      workspace: config.workspace,
      provider: d.provider,
      remote: route.mapping[d.lead],
      operation: "permanent-erasure",
    }),
  });
  check(
    result.event === event &&
      result.status === "purged" &&
      typeof result.receipt === "string" &&
      result.receipt.length > 0 &&
      result.receipt.length <= 120,
  );
  return { receipt: result.receipt };
}
