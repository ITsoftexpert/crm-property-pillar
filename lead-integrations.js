import { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash } from "node:crypto";
import { leadIntegrationDDL } from "./lead-integration-schema.js";
import { leadAdapters, providerNames, validateConnection, externalId, normalizeLead,
  googleLead, verifyMeta, equalSecret, problem, parseProviderJSON } from "./lead-adapters.js";
import { permits } from "./monetization.js";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const retryable = ["Provider unavailable", "Provider rate limited", "Provider request failed", "Invalid provider response"];
const failure = e => e.integrationCode || (e.status === 409 ? "Lead intake conflict; review plan or contact restrictions" :
  e.status === 403 ? "Workspace or module access required" : e.status === 400 ? "Lead validation failed" : "Processing failed");
const leaseMs = 120000;

export function leadIntegrations({ db, one, all, run, tx, now, firm, check, flow, options, audit }) {
  db.exec(leadIntegrationDDL);
  const key = options.integrationKey;
  if (key && (!Buffer.isBuffer(key) || key.length !== 32)) throw Error("Integration key must be exactly 32 bytes");
  const adapters = options.leadAdapters || leadAdapters(options.transport);
  let busy = false, closed = false;
  const connection = (id, workspace) => {
    check(typeof id === "string", "Connection unavailable.", 404);
    const row = one("SELECT * FROM lead_connections WHERE id=? AND firm=?", id, workspace);
    check(row, "Connection unavailable.", 404);
    return row;
  };
  function seal(value, aad) {
    check(key, "Setup required: configure CRM_INTEGRATION_KEY_FILE.", 409);
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(aad));
    return Buffer.concat([iv, cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]).toString("base64");
  }
  function open(value, aad) {
    try {
      if (!key) throw Error();
      const bytes = Buffer.from(value, "base64"), cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
      cipher.setAAD(Buffer.from(aad)); cipher.setAuthTag(bytes.subarray(-16));
      return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString());
    } catch { throw problem("Setup required: encryption key unavailable", 409); }
  }
  const aad = c => ["connection", c.firm, c.provider, c.account, c.id].join(":");
  const credentials = c => open(c.sealed, aad(c));
  function eligible(id) {
    const f = firm(id);
    check(f && !f.paused && (!f.expires || f.expires > now()) && permits(f, "lead_aggregator", "service_ads"),
      "Workspace or lead intake module unavailable.", 403);
    return f;
  }
  function project(id, workspace) {
    check(Number.isSafeInteger(id) && one("SELECT id FROM items WHERE id=? AND firm=? AND kind='projects'", id, workspace),
      "Choose a project in this workspace.", 400);
    return id;
  }
  function mapping(c, data) {
    const matches = all("SELECT * FROM lead_mappings WHERE firm=? AND connection=?", c.firm, c.id);
    // A specific form wins over campaign, then the explicit account fallback.
    for (const [kind, value] of [["form", data.formId], ["campaign", data.campaignId], ["account", c.account]]) {
      const found = value && matches.find(m => m.kind === kind && m.external === value);
      if (found) return project(found.project, c.firm);
    }
    return null;
  }
  function receive(c, data, batch = null) {
    const previous = one("SELECT id,status FROM lead_integration_events WHERE connection=? AND external=?", c.id, data.external);
    if (previous) return { duplicate: true, id: previous.id };
    const id = randomUUID();
    run("INSERT INTO lead_integration_events(id,firm,connection,external,form_id,campaign_id,payload,status,due,received,batch) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      id, c.firm, c.id, data.external, data.formId || "", data.campaignId || "",
      seal(data, "event:" + c.firm + ":" + id), data.test ? "Test received" : "Queued", now(), now(), batch);
    if (data.test) run("UPDATE lead_connections SET verified=?,status='Connected',error=NULL,updated=? WHERE id=?", now(), now(), c.id);
    return { duplicate: false, id };
  }
  function state(f) {
    const connections = all("SELECT id,provider,account,config,status,generation,verified,last_success,error,created,updated FROM lead_connections WHERE firm=? ORDER BY created", f.id)
      .map(c => ({ ...c, config: JSON.parse(c.config), status: !key && c.status !== "Disconnected" ? "Setup required" : c.status,
        webhook: c.provider === "sheets" ? null : c.provider === "meta" ? "/lead-hooks/meta" : "/lead-hooks/google/" + c.id }));
    return { keyReady: !!key, providers: providerNames, connections,
      mappings: all("SELECT * FROM lead_mappings WHERE firm=? ORDER BY id", f.id),
      events: all("SELECT id,connection,external,form_id,campaign_id,project,lead,status,attempts,due,error,received,processed FROM lead_integration_events WHERE firm=? ORDER BY received DESC,id LIMIT 100", f.id),
      jobs: all("SELECT id,connection,kind,status,attempts,error,summary,created,finished FROM lead_integration_jobs WHERE firm=? ORDER BY created DESC,id LIMIT 30", f.id)
        .map(j => {
          const summary = j.summary ? JSON.parse(j.summary) : null;
          if (summary && ["sync", "scheduled"].includes(j.kind)) {
            const statuses = all("SELECT status,count(*) n FROM lead_integration_events WHERE firm=? AND batch=? GROUP BY status", f.id, j.id);
            summary.processed = statuses.filter(s => s.status === "Processed").reduce((n, s) => n + s.n, 0);
            summary.failed = statuses.filter(s => ["Failed", "Cancelled"].includes(s.status)).reduce((n, s) => n + s.n, 0);
            summary.pending = statuses.filter(s => !["Processed", "Failed", "Cancelled"].includes(s.status)).reduce((n, s) => n + s.n, 0);
          }
          return { ...j, summary };
        }) };
  }
  function queue(c, kind, payload = {}) {
    const existing = one("SELECT id FROM lead_integration_jobs WHERE connection=? AND kind=? AND status IN ('Queued','Retry','Processing')", c.id, kind);
    if (existing) return { job: existing.id, queued: true };
    const id = randomUUID();
    run("INSERT INTO lead_integration_jobs(id,firm,connection,kind,payload,status,due,created) VALUES(?,?,?,?,?,'Queued',?,?)",
      id, c.firm, c.id, kind, seal(payload, "job:" + c.firm + ":" + id), now(), now());
    return { job: id, queued: true };
  }
  // Called inside the existing authenticated API transaction. Network work runs after COMMIT.
  function act(f, u, b) {
    if (b.op === "state") return state(f);
    if (b.op === "connect") {
      check(key, "Setup required: configure CRM_INTEGRATION_KEY_FILE.", 409);
      const provider = b.provider, account = externalId(b.account);
      const config = validateConnection(provider, account, b.config, b.credentials);
      const previous = one("SELECT * FROM lead_connections WHERE provider=? AND account=?", provider, account);
      check(!previous || previous.firm === f.id, "Provider account already registered.", 409);
      if (provider === "google")
        for (const other of all("SELECT * FROM lead_connections WHERE provider='google' AND status<>'Disconnected'"))
          check(other.id === previous?.id || !equalSecret(credentials(other).googleKey, b.credentials.googleKey),
            "Use a different Google webhook key for each connected account.", 409);
      const c = previous || { id: randomUUID(), firm: f.id, provider, account };
      if (previous) {
        check(!one("SELECT id FROM lead_integration_jobs WHERE connection=? AND status='Processing'", c.id) &&
          !one("SELECT id FROM lead_integration_events WHERE connection=? AND status='Processing'", c.id),
          "A job is running. Retry after it finishes.", 409);
        check(previous.status === "Disconnected" || hash(JSON.parse(previous.config)) === hash(config),
          "Disconnect before changing sheet or provider configuration.", 409);
        // A configuration change invalidates both routing and old import previews.
        if (hash(JSON.parse(previous.config)) !== hash(config)) {
          run("DELETE FROM lead_mappings WHERE firm=? AND connection=?", f.id, c.id);
          run("UPDATE lead_integration_jobs SET status='Cancelled' WHERE connection=? AND status='Preview'", c.id);
        }
        run("UPDATE lead_connections SET config=?,sealed=?,status='Setup required',verified=NULL,error=NULL,generation=generation+1,updated=? WHERE id=? AND firm=?",
          JSON.stringify(config), seal(b.credentials, aad(c)), now(), c.id, f.id);
      } else run("INSERT INTO lead_connections(id,firm,provider,account,config,sealed,status,created,updated) VALUES(?,?,?,?,?,?,'Setup required',?,?)",
        c.id, f.id, provider, account, JSON.stringify(config), seal(b.credentials, aad(c)), now(), now());
      audit(f.id, u.id, providerNames[provider] + " lead connection saved");
      return { id: c.id, status: "Setup required" };
    }
    const c = connection(b.connection, f.id);
    if (b.op === "disconnect") {
      run("UPDATE lead_connections SET sealed=NULL,status='Disconnected',verified=NULL,generation=generation+1,updated=? WHERE id=? AND firm=?", now(), c.id, f.id);
      run("UPDATE lead_integration_events SET status='Cancelled',lease=NULL,error='Connection disconnected' WHERE connection=? AND status IN ('Queued','Retry','Processing','Pending mapping','Failed')", c.id);
      run("UPDATE lead_integration_jobs SET status='Cancelled',lease=NULL,error='Connection disconnected' WHERE connection=? AND status IN ('Queued','Retry','Processing','Preview','Failed')", c.id);
      audit(f.id, u.id, providerNames[c.provider] + " lead connection disconnected");
      return { disconnected: true };
    }
    check(c.status !== "Disconnected" && c.sealed && key, "Setup required: connect the provider first.", 409);
    if (b.op === "mapping") {
      check(["account", "form", "campaign"].includes(b.kind) && (c.provider !== "sheets" || b.kind === "account"), "Choose mapping type.", 400);
      const external = b.kind === "account" ? c.account : externalId(b.external);
      const target = project(Number(b.project), f.id);
      run("INSERT INTO lead_mappings(id,firm,connection,kind,external,project) VALUES(?,?,?,?,?,?) ON CONFLICT(connection,kind,external) DO UPDATE SET project=excluded.project",
        randomUUID(), f.id, c.id, b.kind, external, target);
      run("UPDATE lead_integration_events SET status='Queued',due=?,error=NULL,attempts=0 WHERE connection=? AND status='Pending mapping'", now(), c.id);
      return { saved: true };
    }
    if (b.op === "removeMapping") {
      check(typeof b.mapping === "string", "Choose a mapping.", 400);
      run("DELETE FROM lead_mappings WHERE id=? AND firm=? AND connection=?", b.mapping, f.id, c.id);
      return { removed: true };
    }
    eligible(f.id);
    if (b.op === "retryEvent" || b.op === "retryJob") {
      check(typeof b.id === "string", "Choose an event or job.", 400);
      const table = b.op === "retryEvent" ? "lead_integration_events" : "lead_integration_jobs";
      const item = one("SELECT * FROM " + table + " WHERE id=? AND firm=? AND connection=?", b.id, f.id, c.id);
      check(item && ["Failed", "Retry", "Pending mapping", "Cancelled"].includes(item.status), "This item cannot be retried.", 409);
      run("UPDATE " + table + " SET status='Queued',attempts=0,due=?,lease=NULL,error=NULL WHERE id=? AND firm=?", now(), item.id, f.id);
      return { queued: true };
    }
    if (b.op === "test") {
      if (c.provider === "google") return { status: c.verified ? "Connected" : "Setup required",
        message: "Use Send test data in the Google Ads lead form. Only a verified webhook confirms this connection." };
      return queue(c, "test");
    }
    check(c.provider === "sheets", "Ads leads arrive by webhook. Use provider test tools.", 400);
    if (b.op === "preview") return queue(c, "preview");
    if (b.op === "sync") {
      check(mapping(c, {}), "Configure an account-to-project mapping first.", 409);
      check(typeof b.preview === "string", "Preview the sheet before importing.", 409);
      const preview = one("SELECT * FROM lead_integration_jobs WHERE id=? AND firm=? AND connection=? AND kind='preview' AND status='Preview'", b.preview, f.id, c.id);
      check(preview && preview.finished > now() - 86400000, "Preview the sheet before importing. Preview expires after 24 hours.", 409);
      const data = open(preview.payload, "job:" + f.id + ":" + preview.id);
      check(data.generation === c.generation, "Connection changed. Preview again.", 409);
      const result = queue(c, "sync", { preview: preview.id, generation: c.generation, rows: data.rows });
      run("UPDATE lead_integration_jobs SET status='Imported' WHERE id=? AND firm=?", preview.id, f.id);
      return result;
    }
    throw problem("Unknown integration action");
  }
  async function hook(req, res, provider, id) {
    if (provider === "meta" && !id) return sharedMetaHook(req, res);
    const c = one("SELECT * FROM lead_connections WHERE id=? AND provider=?", id, provider);
    check(c && c.status !== "Disconnected" && c.sealed && key, "Connection unavailable.", 404);
    const secret = credentials(c), url = new URL(req.url, "http://localhost");
    if (provider === "meta" && req.method === "GET") {
      check(url.searchParams.get("hub.mode") === "subscribe" &&
        equalSecret(url.searchParams.get("hub.verify_token"), secret.verifyToken));
      res.setHeader("Content-Type", "text/plain");
      return res.end(url.searchParams.get("hub.challenge") || "");
    }
    check(req.method === "POST" && req.headers["content-type"]?.split(";")[0] === "application/json");
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; check(size <= 256000, "Payload too large.", 413); chunks.push(chunk); }
    const raw = Buffer.concat(chunks);
    if (provider === "meta") check(verifyMeta(raw, req.headers["x-hub-signature-256"], secret.appSecret));
    let body;
    try { body = parseProviderJSON(raw); } catch { throw problem("Invalid JSON"); }
    const result = tx(() => {
      // Recheck after reading the body: disconnect can happen while it is streaming.
      const current = connection(c.id, c.firm);
      check(current.generation === c.generation && current.status !== "Disconnected", "Connection changed.", 409);
      if (provider === "google") {
        check(equalSecret(body?.google_key, secret.googleKey));
        return [receive(c, googleLead(body))];
      }
      check(body?.object === "page" && Array.isArray(body.entry) && body.entry.length > 0 && body.entry.length <= 100, "Invalid Meta event.", 400);
      const results = [];
      for (const entry of body.entry) {
        check(String(entry.id) === c.account && Array.isArray(entry.changes), "Meta Page mismatch.", 403);
        for (const change of entry.changes) {
          if (change.field !== "leadgen") continue;
          const v = change.value;
          check(v && String(v.page_id) === c.account, "Meta Page mismatch.", 403);
          const external = externalId(v.leadgen_id), formId = externalId(v.form_id);
          check(/^\d+$/.test(external) && /^\d+$/.test(formId), "Invalid Meta IDs.", 400);
          results.push(receive(c, { external, formId, campaignId: "" }));
        }
      }
      return results;
    });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ received: true, events: result.length }));
  }
  // Meta configures one callback per app. Route each Page in a shared delivery
  // through its registered connection, verifying every signature before commit.
  async function sharedMetaHook(req, res) {
    check(key, "Setup required.", 409);
    if (req.method === "GET") {
      const query = new URL(req.url, "http://localhost").searchParams;
      check(query.get("hub.mode") === "subscribe" &&
        all("SELECT * FROM lead_connections WHERE provider='meta' AND status<>'Disconnected'")
          .some(c => equalSecret(query.get("hub.verify_token"), credentials(c).verifyToken)));
      res.setHeader("Content-Type", "text/plain");
      return res.end(query.get("hub.challenge") || "");
    }
    check(req.method === "POST" && req.headers["content-type"]?.split(";")[0] === "application/json");
    const chunks = []; let size = 0;
    for await (const part of req) { size += part.length; check(size <= 256000, "Payload too large.", 413); chunks.push(part); }
    const raw = Buffer.concat(chunks); let body;
    try { body = parseProviderJSON(raw); } catch { throw problem("Invalid JSON"); }
    check(body?.object === "page" && Array.isArray(body.entry) && body.entry.length > 0 && body.entry.length <= 100, "Invalid Meta event.", 400);
    let count = 0;
    tx(() => {
      for (const entry of body.entry) {
        const c = one("SELECT * FROM lead_connections WHERE provider='meta' AND account=? AND status<>'Disconnected'", externalId(entry.id));
        check(c && Array.isArray(entry.changes) && verifyMeta(raw, req.headers["x-hub-signature-256"], credentials(c).appSecret));
        for (const change of entry.changes) {
          if (change.field !== "leadgen") continue;
          const v = change.value;
          check(v && String(v.page_id) === c.account, "Meta Page mismatch.", 403);
          const external = externalId(v.leadgen_id), formId = externalId(v.form_id);
          check(/^\d+$/.test(external) && /^\d+$/.test(formId), "Invalid Meta IDs.", 400);
          receive(c, { external, formId, campaignId: "" }); count++;
        }
      }
    });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ received: true, events: count }));
  }
  function claim(table) {
    return tx(() => {
      run("UPDATE " + table + " SET status='Retry',lease=NULL,error='Worker interrupted' WHERE status='Processing' AND due<=?", now());
      const row = one("SELECT * FROM " + table + " WHERE status IN ('Queued','Retry') AND due<=? ORDER BY due,id LIMIT 1", now());
      if (!row) return null;
      const lease = randomUUID();
      const result = run("UPDATE " + table + " SET status='Processing',attempts=attempts+1,lease=?,due=? WHERE id=? AND status IN ('Queued','Retry')",
        lease, now() + leaseMs, row.id);
      return result.changes ? { ...row, lease, attempts: row.attempts + 1 } : null;
    });
  }
  function current(table, item, c) {
    const row = one("SELECT status,lease FROM " + table + " WHERE id=? AND firm=?", item.id, item.firm);
    const latest = connection(c.id, c.firm);
    return !closed && row?.status === "Processing" && row.lease === item.lease &&
      latest.status !== "Disconnected" && latest.generation === c.generation;
  }
  function fail(table, item, e) {
    const message = failure(e), again = retryable.includes(message) || (message === "Processing failed" && item.attempts < 3);
    tx(() => {
      const result = run("UPDATE " + table + " SET status=?,error=?,lease=NULL,due=? WHERE id=? AND firm=? AND status='Processing' AND lease=?",
        again && item.attempts < 5 ? "Retry" : "Failed", message,
        now() + Math.min(3600000, 30000 * 2 ** (item.attempts - 1)), item.id, item.firm, item.lease);
      if (result.changes) run("UPDATE lead_connections SET error=?,status=CASE WHEN ?=1 THEN 'Setup required' ELSE status END,updated=? WHERE id=? AND firm=? AND status<>'Disconnected'",
        message, Number(message.startsWith("Setup required:")), now(), item.connection, item.firm);
    });
  }
  async function processEvent(item) {
    const c = connection(item.connection, item.firm);
    try {
      eligible(c.firm);
      check(c.status !== "Disconnected", "Disconnected", 409);
      let data = open(item.payload, "event:" + item.firm + ":" + item.id);
      if (c.provider === "meta" && !data.phone) data = await adapters.metaLead(c, credentials(c), data);
      else data = normalizeLead(data);
      if (closed) return;
      tx(() => {
        if (!current("lead_integration_events", item, c)) return;
        // Save fetched Meta details so a mapping retry does not lose its campaign.
        const target = mapping(c, data);
        if (!target) {
          run("UPDATE lead_integration_events SET status='Pending mapping',lease=NULL,payload=?,campaign_id=?,error='Configure project mapping' WHERE id=?",
            seal(data, "event:" + item.firm + ":" + item.id), data.campaignId || "", item.id);
          return;
        }
        const result = flow.ingest(c.firm, providerNames[c.provider], { ...data,
          external: c.provider === "sheets" ? hash([c.account, data.external]) : data.external,
          externalLeadId: data.external, projectId: target,
          campaign: data.campaignId, receivedAt: data.receivedAt || item.received }, false, true);
        run("UPDATE lead_integration_events SET status='Processed',project=?,lead=?,processed=?,lease=NULL,error=NULL,campaign_id=? WHERE id=?",
          target, result.lead, now(), data.campaignId || "", item.id);
        run("UPDATE lead_connections SET status='Connected',last_success=?,verified=COALESCE(verified,?),error=NULL,updated=? WHERE id=?", now(), now(), now(), c.id);
      });
    } catch (e) { if (!closed) fail("lead_integration_events", item, e); }
  }
  function sheetSummary(c, rows) {
    const summary = { total: rows.length, valid: 0, invalid: 0, duplicates: 0, newLeads: 0, repeatEnquiries: 0, errors: [], sample: [] };
    const ids = new Set(), phones = new Set();
    for (const row of rows) {
      if (row.error) { summary.invalid++; if (summary.errors.length < 100) summary.errors.push({ row: row.row, error: row.error }); continue; }
      const data = row.data;
      if (ids.has(data.external)) { summary.invalid++; if (summary.errors.length < 100) summary.errors.push({ row: row.row, error: "Duplicate sheet enquiry ID" }); continue; }
      ids.add(data.external); summary.valid++;
      if (one("SELECT id FROM lead_integration_events WHERE connection=? AND external=?", c.id, data.external)) summary.duplicates++;
      else if (phones.has(data.phone) || one("SELECT id FROM prospects WHERE firm=? AND phone=?", c.firm, data.phone)) summary.repeatEnquiries++;
      else summary.newLeads++;
      phones.add(data.phone);
      if (summary.sample.length < 10) summary.sample.push({ row: row.row, name: data.name,
        phone: "••••" + data.phone.slice(-4), enquiryId: data.external });
    }
    return summary;
  }
  async function processJob(item) {
    const c = connection(item.connection, item.firm);
    try {
      eligible(c.firm);
      const secret = credentials(c);
      let summary, payload = open(item.payload, "job:" + item.firm + ":" + item.id), rows;
      if (item.kind === "test") { await adapters.test(c, secret); summary = { verified: true }; }
      else if (item.kind === "preview" || item.kind === "scheduled") rows = await adapters.sheet(c, secret);
      else {
        check(payload.generation === c.generation, "Connection changed", 409);
        rows = payload.rows;
      }
      if (closed) return;
      tx(() => {
        if (!current("lead_integration_jobs", item, c)) return;
        if (rows) summary = sheetSummary(c, rows);
        if (item.kind === "preview") payload = { rows, generation: c.generation };
        if (item.kind === "sync" || item.kind === "scheduled") {
          check(mapping(c, {}), "Configure project mapping", 409);
          const ids = new Set(); let queued = 0;
          for (const row of rows) {
            if (row.error || ids.has(row.data.external)) continue;
            ids.add(row.data.external);
            if (!receive(c, row.data, item.id).duplicate) queued++;
          }
          summary.queued = queued;
        }
        run("UPDATE lead_integration_jobs SET status=?,payload=?,summary=?,finished=?,lease=NULL,error=NULL WHERE id=?",
          item.kind === "preview" ? "Preview" : "Completed", seal(payload, "job:" + item.firm + ":" + item.id), JSON.stringify(summary), now(), item.id);
        if (item.kind === "test" || item.kind === "preview")
          run("UPDATE lead_connections SET status='Connected',verified=?,error=NULL,updated=? WHERE id=?", now(), now(), c.id);
        // last_success denotes completed intake, not merely fetching a sheet.
        if (item.kind === "scheduled" || item.kind === "sync")
          run("UPDATE lead_connections SET error=NULL,updated=? WHERE id=?", now(), c.id);
      });
    } catch (e) { if (!closed) fail("lead_integration_jobs", item, e); }
  }
  async function tick() {
    if (busy || closed || !key) return;
    busy = true;
    try {
      tx(() => {
        for (const c of all("SELECT * FROM lead_connections WHERE provider='sheets' AND status='Connected'")) {
          const d = JSON.parse(c.config);
          if (!d.intervalMinutes || !mapping(c, {})) continue;
          // Only begin automatic sync after the first owner-reviewed import.
          const imported = one("SELECT finished FROM lead_integration_jobs WHERE connection=? AND kind IN ('sync','scheduled') AND status='Completed' ORDER BY finished DESC LIMIT 1", c.id);
          if (imported && now() - imported.finished >= d.intervalMinutes * 60000 &&
            !one("SELECT id FROM lead_integration_jobs WHERE connection=? AND kind='scheduled' AND status='Failed'", c.id)) queue(c, "scheduled");
        }
      });
      const job = claim("lead_integration_jobs");
      if (job) await processJob(job);
      // Bounded batches keep the existing single-process worker responsive.
      for (let i = 0; i < 10 && !closed; i++) {
        const event = claim("lead_integration_events");
        if (!event) break;
        await processEvent(event);
      }
    } finally { busy = false; }
  }
  return { act, hook, tick, close: () => { closed = true; } };
}
