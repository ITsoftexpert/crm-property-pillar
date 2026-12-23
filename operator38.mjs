// Runs under a separate operator identity, outside the CRM web tier.
import { preview40 } from "./feeds40.mjs";
import { proof40, equal40, digest40 } from "./proof40.js";
import { contacts39, refresh39, conversion39, purge39 } from "./vendor39.mjs";
import { createServer } from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  renameSync,
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const requireOk = (ok) => {
  if (!ok)
    throw Error("Operator validation failed. Reconcile before retrying.");
};
const digest = (b) => createHash("sha256").update(b).digest("hex");
const mac = (secret, t, path, body) =>
  createHmac("sha256", secret)
    .update(t + "\n" + path + "\n" + body)
    .digest("hex");
const https = (url) => {
  const u = new URL(url);
  requireOk(
    u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      !u.port,
  );
  return u;
};
function file(dir, event, ext) {
  requireOk(/^[a-f0-9]{64}$/.test(event));
  return join(dir, event + "." + ext);
}
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const save = (p, v) =>
  writeFileSync(p, JSON.stringify(v), { flag: "wx", mode: 0o600 });
export function accept(
  config,
  { raw, signature, time, path },
  now = Date.now(),
) {
  const { secret, dir, workspace, key } = config;
  requireOk(
    typeof secret === "string" &&
      secret.length >= 32 &&
      typeof raw === "string" &&
      Buffer.byteLength(raw) <= 65536 &&
      path === "/" + key &&
      /^\d{13}$/.test(time) &&
      Math.abs(now - Number(time)) <= 300000 &&
      /^[a-f0-9]{64}$/.test(signature) &&
      timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(mac(secret, time, path, raw)),
      ),
  );
  const { event, data, workspace: id } = JSON.parse(raw);
  requireOk(
    workspace === id &&
      (key === "financeops"
        ? ["issue", "refund"].includes(data.operation)
        : key === "erasure" && data.operation === "erase"),
  );
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const p = file(dir, event, "request");
  const record = {
    event,
    workspace,
    key,
    data,
    hash: digest(raw),
    raw,
    time,
    path,
    signature,
    received: now,
  };
  try {
    save(p, record);
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    requireOk(read(p).hash === record.hash);
  }
  if (key === "erasure") {
    if (data.caseId && !existsSync(file(dir, event, "started"))) {
      const fresh = file(dir, event, "latest");
      const tmp = file(dir, event, "update-" + signature);
      save(tmp, record);
      renameSync(tmp, fresh);
    }
    if (!existsSync(file(dir, event, "receipt")))
      return { event, status: "pending", receipt: record.hash };
    const r = read(file(dir, event, "receipt"));
    requireOk(r.hash === record.hash && r.status === "erased");
    if (data.caseId) {
      requireOk(
        equal40(r.proof, proof40(secret, workspace, event, data, r.receipt)),
      );
      return { event, status: "purged", receipt: r.receipt, proof: r.proof };
    }
    return { event, status: "erased", receipt: r.receipt };
  }
  return { event, status: "accepted", receipt: record.hash };
}
async function send(fetcher, url, method, headers, body) {
  https(url);
  const r = await fetcher(url, {
    method,
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  requireOk(r.ok);
  if (r.status === 204) return {};
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body) {
    size += chunk.length;
    requireOk(size <= 1048576);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export async function approve(
  config,
  event,
  expected,
  fetcher = fetch,
  now = Date.now(),
) {
  const { dir, workspace, key } = config;
  const initial = read(file(dir, event, "request"));
  const latest = file(dir, event, "latest");
  const request =
    key === "erasure" && existsSync(latest) ? read(latest) : initial;
  requireOk(initial.hash === request.hash);
  const { hash } = request;
  requireOk(
    digest(request.raw) === hash &&
      request.path === "/" + key &&
      mac(config.secret, request.time, request.path, request.raw) ===
        request.signature,
  );
  const original = JSON.parse(request.raw);
  requireOk(original.event === event && original.workspace === workspace);
  const d = original.data;
  requireOk(
    request.workspace === workspace &&
      request.key === key &&
      event === request.event &&
      expected === hash &&
      now >= request.received &&
      now - request.received < 86400000 &&
      Math.abs(now - Number(request.time)) < 86400000 &&
      config.enabled === true,
  );
  if (key === "erasure" && d.caseId) {
    requireOk(
      now - request.received < 300000 &&
        Math.abs(now - Number(request.time)) < 300000 &&
        /^[a-f0-9]{32}$/.test(d.caseId) &&
        Number.isSafeInteger(d.lead) &&
        d.lead > 0,
    );
    const route = route40(config, d);
    const marker = {
      hash,
      identity: digest40([route.url, route.verifyUrl, route.mapping[d.lead]]),
    };
    save(file(dir, event, "started"), marker);
    await purge39(config, event, d, fetcher);
    return verify40(config, { event, data: d, workspace }, hash, fetcher);
  }
  const action = d.operation;
  let url,
    body,
    method = "POST",
    headers = { "Idempotency-Key": event };
  if (action === "refund") {
    requireOk(
      key === "financeops" &&
        Number.isSafeInteger(d.amount) &&
        d.amount > 0 &&
        config.currency === d.currency,
    );
    const payment = config.payments?.[d.ref];
    requireOk(
      payment?.order === d.order &&
        payment.amount === d.amount &&
        payment.provider === d.provider,
    );
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (d.provider.toLowerCase() === "stripe") {
      requireOk(
        /^pi_[a-zA-Z0-9]+$/.test(payment.id) &&
          config.stripe?.startsWith("sk_test_"),
      );
      url = "https://api.stripe.com/v1/refunds";
      headers.Authorization = "Bearer " + config.stripe;
      body = new URLSearchParams({
        payment_intent: payment.id,
        amount: String(d.amount),
      }).toString();
    } else {
      requireOk(
        d.provider.toLowerCase() === "razorpay" &&
          /^pay_[a-zA-Z0-9]+$/.test(payment.id) &&
          config.razorpay?.id.startsWith("rzp_test_") &&
          config.razorpay.secret,
      );
      url = "https://api.razorpay.com/v1/payments/" + payment.id + "/refund";
      headers.Authorization =
        "Basic " +
        Buffer.from(config.razorpay.id + ":" + config.razorpay.secret).toString(
          "base64",
        );
      headers["Content-Type"] = "application/json";
      body = JSON.stringify({
        amount: d.amount,
        speed: "normal",
        receipt: event.slice(0, 36),
      });
    }
  } else if (action === "issue") {
    requireOk(
      key === "financeops" &&
        d.document?.serial &&
        d.document.total === d.amount &&
        config.issuer?.token,
    );
    url = config.issuer.url;
    headers.Authorization = "Bearer " + config.issuer.token;
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({ event, workspace, ...d });
  } else if (
    key === "erasure" &&
    action === "erase" &&
    Number.isSafeInteger(d.lead) &&
    Object.hasOwn(config.processors || {}, d.provider)
  ) {
    save(file(dir, event, "started"), { hash, at: now });
    const result = {
      hash,
      status: "erased",
      ...(await purge39(config, event, d, fetcher)),
    };
    save(file(dir, event, "receipt"), result);
    return result;
  } else {
    requireOk(
      key === "erasure" &&
        action === "erase" &&
        Number.isSafeInteger(d.lead) &&
        ["zoho", "salesforce"].includes(d.provider),
    );
    const crm = await refresh39(
        { ...config[d.provider], key: d.provider },
        fetcher,
      ),
      remote = crm?.mapping?.[String(d.lead)];
    requireOk(crm?.token && remote);
    method = "DELETE";
    if (d.provider === "zoho") {
      requireOk(
        /^\d{5,30}$/.test(remote) && ["in", "com", "eu"].includes(crm.region),
      );
      url = "https://www.zohoapis." + crm.region + "/crm/v8/Leads/" + remote;
      headers.Authorization = "Zoho-oauthtoken " + crm.token;
    } else {
      requireOk(
        /^[a-z0-9.-]+\.my\.salesforce\.com$/.test(crm.host) &&
          /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(remote) &&
          /^v\d+\.0$/.test(crm.version),
      );
      url =
        "https://" +
        crm.host +
        "/services/data/" +
        crm.version +
        "/sobjects/Lead/" +
        remote;
      headers.Authorization = "Bearer " + crm.token;
    }
  }
  save(file(dir, event, "started"), { hash, at: now });
  const r = await send(fetcher, url, method, headers, body);
  if (action === "erase" && d.provider === "zoho")
    requireOk(
      r.data?.[0]?.code === "SUCCESS" &&
        String(r.data[0].details?.id) === String(config.zoho.mapping[d.lead]),
    );
  if (action === "refund")
    requireOk(
      r.id &&
        r.amount === d.amount &&
        (r.payment_intent || r.payment_id) === config.payments[d.ref].id &&
        ["succeeded", "processed", "pending", "created"].includes(r.status),
    );
  if (action === "issue")
    requireOk(
      r.receipt &&
        r.number === d.document.serial &&
        /^[0-9a-f]{64}$/.test(r.irn),
    );
  const result = {
    hash,
    status:
      action === "erase" ? "erased" : action === "issue" ? "issued" : r.status,
    receipt: r.receipt || r.id || event,
    irn: r.irn,
    number: r.number,
  };
  save(file(dir, event, "receipt"), result);
  return result;
}
function route40(c, d) {
  const route = c.processors?.[d.provider];
  requireOk(
    c.enabled === true &&
      route?.token &&
      route.verifyToken &&
      route.verifyToken !== route.token &&
      route.mapping &&
      Object.hasOwn(route.mapping, d.lead) &&
      typeof route.mapping[d.lead] === "string" &&
      route.mapping[d.lead].trim() &&
      https(route.url).href !== https(route.verifyUrl).href,
  );
  return route;
}
async function verify40(c, { event, data: d, workspace }, hash, fetcher) {
  const route = route40(c, d);
  const remote = route.mapping[d.lead];
  const started = read(file(c.dir, event, "started"));
  requireOk(
    started.hash === hash &&
      started.identity === digest40([route.url, route.verifyUrl, remote]),
  );
  const result = await send(
    fetcher,
    route.verifyUrl,
    "POST",
    {
      "Content-Type": "application/json",
      Authorization: "Bearer " + route.verifyToken,
    },
    JSON.stringify({
      operation: "verify-erasure",
      event,
      workspace,
      provider: d.provider,
      remote,
    }),
  );
  requireOk(
    result.event === event &&
      result.workspace === workspace &&
      result.provider === d.provider &&
      result.remote === remote,
  );
  if (result.status === "pending" || result.recoverable === true)
    return { event, status: "pending", receipt: hash };
  requireOk(
    result.status === "purged" &&
      result.recoverable === false &&
      typeof result.receipt === "string" &&
      /^[a-zA-Z0-9_.:-]{1,120}$/.test(result.receipt),
  );
  const proof = proof40(c.secret, workspace, event, d, result.receipt);
  const record = { hash, status: "erased", receipt: result.receipt, proof };
  save(file(c.dir, event, "receipt"), record);
  return { event, status: "purged", receipt: result.receipt, proof };
}
export async function poll40(c, packet, fetcher = fetch) {
  const ack = accept(c, packet);
  const original = JSON.parse(packet.raw);
  if (
    ack.status === "pending" &&
    original.data.caseId &&
    existsSync(file(c.dir, ack.event, "started"))
  ) {
    return verify40(c, original, ack.receipt, fetcher);
  }
  return ack;
}
export async function forward(c, data, fetcher = fetch) {
  const origin = https(c.origin).origin;
  requireOk(
    c.origin === origin &&
      Number.isSafeInteger(c.workspace) &&
      c.workspace > 0 &&
      [
        "searchconsole",
        "businessprofile",
        "taxack",
        "settlements",
        "zoho",
        "salesforce",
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
      ].includes(c.key) &&
      c.secret?.length >= 32,
  );
  const path = "/bridge/" + c.workspace + "/" + c.key,
    t = String(Date.now()),
    raw = JSON.stringify({ ...data, event: digest(JSON.stringify(data)) });
  return send(
    fetcher,
    origin + path,
    "POST",
    {
      "Content-Type": "application/json",
      "x-pillar-time": t,
      "x-pillar-signature": mac(c.secret, t, path, raw),
    },
    raw,
  );
}
export async function pullContacts(c, fetcher = fetch) {
  return contacts39(c, forward, fetcher);
}
export async function pull(c, date, fetcher = fetch) {
  c = await refresh39(c, fetcher);
  requireOk(
    /^\d{4}-\d\d-\d\d$/.test(date) &&
      new Date(date).toISOString().startsWith(date) &&
      c.token,
  );
  const headers = {
    Authorization: "Bearer " + c.token,
    "Content-Type": "application/json",
  };
  let rows;
  if (c.key === "searchconsole") {
    requireOk(c.site);
    const r = await send(
      fetcher,
      "https://www.googleapis.com/webmasters/v3/sites/" +
        encodeURIComponent(c.site) +
        "/searchAnalytics/query",
      "POST",
      headers,
      JSON.stringify({ startDate: date, endDate: date }),
    );
    requireOk(r.rows?.length === 1);
    rows = [{ impressions: r.rows[0].impressions, clicks: r.rows[0].clicks }];
  } else {
    requireOk(c.key === "businessprofile" && /^\d+$/.test(c.location));
    const metrics = [
      "BUSINESS_IMPRESSIONS_DESKTOP_MAPS",
      "BUSINESS_IMPRESSIONS_MOBILE_MAPS",
      "BUSINESS_IMPRESSIONS_DESKTOP_SEARCH",
      "BUSINESS_IMPRESSIONS_MOBILE_SEARCH",
      "CALL_CLICKS",
      "WEBSITE_CLICKS",
      "BUSINESS_DIRECTION_REQUESTS",
    ];
    const params = new URLSearchParams(metrics.map((k) => ["dailyMetrics", k]));
    for (const side of ["startDate", "endDate"])
      date
        .split("-")
        .forEach((v, i) =>
          params.set(
            "dailyRange." + side + "." + ["year", "month", "day"][i],
            Number(v),
          ),
        );
    const r = await fetcher(
      "https://businessprofileperformance.googleapis.com/v1/locations/" +
        c.location +
        ":fetchMultiDailyMetricsTimeSeries?" +
        params,
      { headers, signal: AbortSignal.timeout(15000), redirect: "error" },
    );
    requireOk(r.ok);
    const series = (await r.json()).multiDailyMetricTimeSeries?.flatMap(
      (x) => x.dailyMetricTimeSeries,
    );
    requireOk(series?.length);
    let views = 0,
      actions = 0;
    for (const s of series) {
      requireOk(metrics.includes(s.dailyMetric));
      for (const item of s.timeSeries.datedValues) {
        requireOk(
          date
            .split("-")
            .every(
              (v, i) => Number(v) === item.date[["year", "month", "day"][i]],
            ),
        );
        const v = Number(item.value || 0);
        requireOk(Number.isSafeInteger(v) && v >= 0);
        if (s.dailyMetric.includes("IMPRESSIONS")) views += v;
        else actions += v;
      }
    }
    rows = [{ views, actions }];
  }
  return forward(c, { date, rows }, fetcher);
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const [cmd, config, input, hash] = process.argv.slice(2),
    c = read(config);
  if (cmd === "preview") {
    console.log(JSON.stringify(preview40(c, read(input))));
  } else if (cmd === "serve") {
    requireOk(
      ["erasure", "financeops", "conversions"].includes(c.key) &&
        Number.isInteger(c.port) &&
        c.port > 1024 &&
        c.port < 65536,
    );
    const server = createServer(async (req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      try {
        requireOk(req.method === "POST" && req.url === "/" + c.key);
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          requireOk(size <= 65536);
          chunks.push(chunk);
        }
        const packet = {
          raw: Buffer.concat(chunks).toString("utf8"),
          signature: req.headers["x-pillar-signature"],
          time: req.headers["x-pillar-time"],
          path: req.url,
        };
        const ack =
          c.key === "conversions"
            ? await conversion39(c, packet)
            : await poll40(c, packet);
        res.end(JSON.stringify(ack));
      } catch {
        res.writeHead(400);
        res.end("{}");
      }
    });
    server.requestTimeout = 15000;
    server.listen(c.port, "127.0.0.1");
  } else if (cmd === "schedule") {
    requireOk(
      Number.isInteger(c.intervalMinutes) &&
        c.intervalMinutes >= 15 &&
        c.intervalMinutes <= 1440,
    );
    const sync = async () => {
      try {
        const current = read(config);
        requireOk(current.workspace === c.workspace && current.key === c.key);
        if (["businessprofile", "searchconsole"].includes(c.key)) {
          const delay = current.lagDays ?? 3;
          requireOk(Number.isInteger(delay) && delay >= 1 && delay <= 90);
          await pull(
            current,
            new Date(Date.now() - delay * 86400000).toISOString().slice(0, 10),
          );
        } else await pullContacts(current);
        console.log(new Date().toISOString(), "Sync completed");
      } catch {
        console.error(
          new Date().toISOString(),
          "Sync failed. Review provider access and pagination.",
        );
      }
      setTimeout(sync, c.intervalMinutes * 60000);
    };
    await sync();
  } else if (cmd === "contacts") await pullContacts(c);
  else if (cmd === "pull") await pull(c, input);
  else if (cmd === "approve") await approve(c, input, hash);
  else if (cmd === "forward") await forward(c, read(input));
  else throw Error("Expected pull, approve or forward");
  if (!["preview", "serve", "schedule"].includes(cmd))
    console.log("Completed. Review operator records.");
}
