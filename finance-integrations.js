import { randomUUID, createHash } from "node:crypto";
import { workspaceSecretStore } from "./workspace-email.js";
import { financeAdapters, signature3, equal3 } from "./finance-adapters.js";
import { publicURL, publicRequest, financeError } from "./finance-http.js";
import { normalizeLead, parseProviderJSON } from "./lead-adapters.js";
import { permits } from "./monetization.js";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const safeError = e => e.financeSafe ? e.message : e.status === 403 ? "Workspace/module access unavailable." :
  e.status === 409 ? "Record changed or needs reconciliation." : "Provider outcome uncertain. Review before retrying.";
const kinds = ["zoho", "invoice", "partner", "custom"];
export function financeIntegrations({ options, one, all, run, tx, now, firm, ops, pay, bridge, flow, workspaceMail, check, audit, deliverable }) {
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-finance-integrations");
  const adapters = financeAdapters(options), cache = new Map();
  const partnerOrigins = (options.partnerOrigins || ["https://thepropertypillar.com","https://www.thepropertypillar.com"])
    .map(value => publicURL(value).origin);
  let busy = false, closed = false;
  const ctx = (id, u = { id: null }) => ops.context(firm(id), u, true, null);
  const rec = (id, kind) => ctx(id).rec("finance3Connection", kind);
  const save = (id, kind, value) => ctx(id).save("finance3Connection", kind, null, null, value, true);
  const secret = (id, value) => {
    try { return JSON.parse(vault.open(id, value)); }
    catch { throw financeError("Setup required: saved credentials could not be read. Restore the workspace vault key."); }
  };
  const pack = (id, value) => { check(vault.ready, "Setup required: private workspace vault unavailable.", 503); return vault.seal(id, JSON.stringify(value)); };
  function invalidate(id,kind) {
    for (const key of cache.keys()) if (key.startsWith(id+":"+kind+":")) cache.delete(key);
  }
  function owner(id, actor) {
    const f = firm(id);
    return f && !f.paused && (!f.expires || f.expires > now()) &&
      one("SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'", id, actor) &&
      (!options.requireAdminMFA || one("SELECT uid FROM factors WHERE uid=?", actor));
  }
  function active(id, kind, revision, actor) {
    const c = rec(id, kind);
    check(c && c.sealed && c.revision === revision && c.status !== "Disconnected" && owner(id, actor), "Connection or owner access changed.", 409);
    return c;
  }
  function integrationConfig(id, key) {
    if (!["pillar","custom"].includes(key)) return undefined;
    const kind = key === "pillar" ? "partner" : "custom", c = rec(id, kind);
    if (!c) return undefined;
    if (!c.sealed || !c.verified || !owner(id, c.actor)) return null;
    if (kind === "custom" && !c.config.url) return null;
    const keyCache = id + ":" + kind + ":" + c.revision;
    if (!cache.has(keyCache)) cache.set(keyCache, { ...c.config, ...secret(id, c.sealed), sso: kind === "partner",
      phase3: true, account: c.revision, version: c.revision });
    return cache.get(keyCache);
  }
  options.integrationConfig = integrationConfig;
  options.integrationRelayTransport = options.transport || publicRequest;
  options.zohoManaged = id => !!rec(id, "zoho");
  options.nativeInvoiceManaged = id => !!rec(id, "invoice");
  function job(id, ref) { return ctx(id).rec("finance3Job", ref); }
  function writeJob(id, value) { ctx(id).save("finance3Job", value.ref, null, null, value, true); }
  function queue(id, kind, ref, payload, connection) {
    const old = job(id, ref);
    if (old) return { queued: ["Queued","Processing","Retry"].includes(old.status), job: old.ref, status: old.status };
    const value = { ref, kind, connection, revision: rec(id, connection)?.revision, actor: payload.actor,
      status: "Queued", phase: "New", attempts: 0, due: now(), updated: now(), payload: pack(id, payload) };
    writeJob(id, value); return { job: ref, queued: true };
  }
  function state(f) {
    const id = f.id, d = ctx(id);
    const connections = kinds.map(kind => {
      const c = rec(id, kind);
      return { kind, revision: c?.revision || null, saved: !!c?.sealed,
        status: c?.status || "Setup required", verified: !!c?.verified, enabled: c?.enabled === true,
        config: c?.config || {}, error: c?.error || "", lastSuccess: c?.lastSuccess || null,
        legacy: kind === "zoho" && !!options.vendors?.workspaces?.[id]?.zoho,
        active: ["custom","partner"].includes(kind) ? !!d.rec("connector", kind === "partner" ? "pillar" : kind)?.enabled : false };
    });
    return { ready: vault.ready, connections, partnerOrigins, mappings: d.many("finance3Mapping").map(({ ref, customer, invoice, currency }) => ({ deal: ref, customer, invoice, currency })),
      jobs: d.many("finance3Job").slice(-100).reverse().map(({ payload, ...j }) => j),
      receipts: all("SELECT id,deal,amount,method,reference,created FROM receipts WHERE firm=? ORDER BY id DESC LIMIT 100", id),
      deals: all("SELECT id,lead FROM deals WHERE firm=? ORDER BY id DESC LIMIT 100", id),
      invoices: d.many("invoice32").map(({ ref, number, amount, currency }) => ({ ref, number, amount, currency })),
      partnerLinked: !!d.rec("partnerRequest", "link")?.used && !!one("SELECT user FROM partner_links WHERE provider='ThePropertyPillar' AND user=?", d.rec("partnerRequest", "link")?.actor || -1),
      projects: all("SELECT id,name FROM items WHERE firm=? AND kind='projects' ORDER BY id", id),
      callback: { custom: "/finance-hooks/" + id + "/custom", partner: "/bridge/" + id + "/pillar" } };
  }
  function act(f, u, b) {
    const id = f.id;
    if (b.op === "state") return state(f);
    check(owner(id, u.id), "Current workspace owner authorization required.", 403);
    const kind = b.kind;
    check(kinds.includes(kind), "Choose a finance connection.", 400);
    const c = rec(id, kind);
    if (b.op === "save") {
      check(b.revision === (c?.revision || null), "Settings changed. Refresh this page.", 409);
      check(!ctx(id).many("finance3Job").some(j => j.connection === kind && ["Queued","Processing","Retry"].includes(j.status)),
        "Finish or cancel pending jobs before replacing this connection.", 409);
      let config, credentials;
      const text = (name, max = 512) => { check(typeof b[name] === "string" && b[name].trim() && b[name].length <= max, "Enter " + name + ".", 400); return b[name].trim(); };
      if (kind === "zoho") {
        check(["in","com","eu"].includes(b.region) && /^\d{1,32}$/.test(b.organization), "Enter a supported Zoho region and organisation ID.", 400);
        config = { region: b.region, organization: b.organization };
        credentials = { clientId: text("clientId"), clientSecret: text("clientSecret"), refreshToken: text("refreshToken") };
      } else if (kind === "invoice") {
        if (b.useWorkspace === true) {
          const sender = workspaceMail.senderSnapshot(id);
          check(sender, "Save and verify a workspace email sender first.", 409);
          config = { provider: sender.provider, sender: sender.emailFrom }; credentials = { key: sender.emailKey };
        } else {
          check(["resend","gmail"].includes(b.provider), "Choose Resend or Gmail.", 400);
          const sender = text("sender", 200);
          check(/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(sender), "Enter a valid sender email.", 400);
          if (b.provider === "gmail") check(/@gmail\.com$/i.test(sender), "Use the authenticated Gmail address.", 400);
          const key = text("key");
          check(b.provider === "gmail" ? /^[a-z0-9]{16}$/i.test(key.replace(/\s/g, "")) : /^re_[A-Za-z0-9_-]{8,500}$/.test(key), "Enter valid sending credentials.", 400);
          config = { provider: b.provider, sender }; credentials = { key: b.provider === "gmail" ? key.replace(/\s/g, "") : key };
        }
      } else {
        const shared = text("secret"); check(shared.length >= 32, "Use a separate signing secret of at least 32 characters.", 400);
        credentials = { secret: shared };
        if (kind === "partner") {
          const origin = publicURL(text("origin")).origin;
          check(partnerOrigins.includes(origin), "This property website origin must be approved by the platform operator.",403);
          config = { origin };
        }
        else {
          const project = Number(b.project);
          check(one("SELECT id FROM items WHERE firm=? AND id=? AND kind='projects'", id, project), "Choose a project in this workspace.", 400);
          let fields;
          try { fields = typeof b.fields === "string" ? JSON.parse(b.fields) : b.fields; } catch {}
          check(fields && Object.keys(fields).every(k => ["name","phone","email","campaignId"].includes(k)) &&
            ["name","phone"].every(k => typeof fields[k] === "string") && Object.values(fields).every(v => typeof v === "string" && /^[A-Za-z][A-Za-z0-9_.]{0,79}$/.test(v)),
            "Map name, phone and optional email/campaignId fields.", 400);
          config = { project, fields, ...(b.url ? { url: publicURL(b.url).href } : {}) };
        }
      }
      // Disable existing partner/custom authorizations before rotating their binding.
      if (["partner","custom"].includes(kind) && ctx(id).rec("connector", kind === "partner" ? "pillar" : "custom")?.enabled)
        bridge.act(f, u, { op: "toggle", key: kind === "partner" ? "pillar" : "custom", confirm: "STOP" });
      save(id, kind, { config, sealed: pack(id, credentials), revision: randomUUID(), actor: u.id,
        verified: false, enabled: false, status: "Setup required", error: "" });
      invalidate(id,kind);
      audit(id, u.id, "Saved " + kind + " finance connection; verification required");
      return state(f);
    }
    check(c && c.sealed, "Save this connection first.", 409);
    if (b.op === "disconnect") {
      check(b.revision === c.revision, "Settings changed. Refresh first.", 409);
      if (["partner","custom"].includes(kind) && ctx(id).rec("connector", kind === "partner" ? "pillar" : "custom")?.enabled)
        bridge.act(f, u, { op: "toggle", key: kind === "partner" ? "pillar" : "custom", confirm: "STOP" });
      for (const j of ctx(id).many("finance3Job").filter(j => j.connection === kind && ["Queued","Retry","Processing"].includes(j.status)))
        writeJob(id, { ...j, status: "Cancelled", error: "Connection disconnected", lease: null });
      save(id, kind, { ...c, sealed: null, enabled: false, verified: false, status: "Disconnected", revision: randomUUID() });
      invalidate(id,kind);
      return state(f);
    }
    if (b.op === "test") {
      if (kind === "custom" && !c.config.url)
        return { message: "Setup required: send a signed lead.enquiry or connection.test event to verify this inbound feed." };
      if (kind === "invoice") check(typeof b.inbox === "string" && b.inbox.length <= 200 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(b.inbox), "Enter a test inbox you control.", 400);
      const latest = ctx(id).many("finance3Job").filter(j => j.connection === kind && j.kind === "test").at(-1);
      check(kind !== "invoice" || latest?.status !== "Review" || latest.phase !== "Sending" || b.confirmUncertain === true,
        "Check the previous email test in the provider/inbox, then explicitly confirm another test.",409);
      check(!latest || now() - latest.updated > 60000, "Wait one minute between connection tests.", 429);
      check(ctx(id).many("finance3Job").filter(j => j.connection === kind && j.kind === "test" && j.updated > now() - 3600000).length < 5,
        "Five connection tests have been requested this hour. Try again later.", 429);
      return queue(id, "test", randomUUID(), { actor: u.id, inbox: b.inbox || "" }, kind);
    }
    if (b.op === "mapping") {
      check(kind === "zoho" && /^\d{1,32}$/.test(b.customer) && /^\d{1,32}$/.test(b.invoice), "Enter customer and invoice IDs.", 400);
      check(one("SELECT id FROM deals WHERE firm=? AND id=?", id, Number(b.deal)), "Choose a deal in this workspace.", 400);
      ctx(id).save("finance3Mapping", String(Number(b.deal)), null, null, { customer: b.customer, invoice: b.invoice, currency: "INR" }, true);
      return state(f);
    }
    if (b.op === "enableEmail") {
      check(kind === "invoice" && c.verified, "Test this invoice sender first.", 409);
      save(id, kind, { ...c, enabled: true }); return state(f);
    }
    if (b.op === "enableRelay") {
      check(["partner","custom"].includes(kind) && c.verified && (kind !== "custom" || c.config.url), "Verify the remote backend first.", 409);
      const key = kind === "partner" ? "pillar" : "custom";
      const connector = bridge.act(f, u, { op: "state" }).connectors.find(c => c.key === key);
      bridge.act(f, u, { op: "toggle", key, confirm: "ENABLE", binding: connector.binding });
      return state(f);
    }
    if (b.op === "retry" || b.op === "notPosted" || b.op === "cancel") {
      check(typeof b.job === "string", "Choose a job.", 400);
      const j = job(id, b.job);
      check(j && j.connection === kind && !["Matched","Processed","Delivered","Accepted"].includes(j.status), "This job cannot be retried.", 409);
      if (b.op === "cancel") { writeJob(id, { ...j, status: "Cancelled", lease: null }); return state(f); }
      check(["Review","Retry","Cancelled"].includes(j.status), "Job is still running.", 409);
      if (j.kind === "invoice" || (j.kind === "test" && kind === "invoice"))
        check(j.phase !== "Sending", "Email outcome uncertain. Check provider/inbox; automatic resubmission is blocked.", 409);
      if (b.op === "notPosted") {
        check(j.kind === "receipt" && b.confirm === "NOT POSTED" && typeof b.evidence === "string" && b.evidence.trim().length >= 5 && b.evidence.length <= 140,
          "Confirm NOT POSTED with a remote ledger reference.", 400);
        const data = secret(id, j.payload); data.readOnly = false;
        j.payload = pack(id, data); j.phase = "New"; j.evidence = b.evidence.trim();
      }
      writeJob(id, { ...j, revision: c.revision, actor: u.id, status: "Queued", attempts: 0, due: now(), lease: null, error: "" });
      return state(f);
    }
    if (b.op === "postReceipt") {
      check(kind === "zoho" && c.verified && permits(f, "inventory_clp") && b.confirm === "POST", "Verify Zoho access, ERP module and confirm POST.", 409);
      const receipt = one("SELECT id,deal,amount,method,reference,created FROM receipts WHERE firm=? AND id=?", id, Number(b.receipt));
      check(receipt && receipt.amount > 0, "Select a verified positive ERP receipt. Refunds require separate review.", 400);
      const mapping = ctx(id).rec("finance3Mapping", receipt.deal);
      check(mapping, "Map this deal's customer and invoice first.", 409);
      const legacy = ctx(id).rec("post33", "zoho-" + receipt.id);
      const result = queue(id, "receipt", "receipt-" + receipt.id, { actor: u.id, receipt, mapping,
        reference: legacy ? receipt.reference : "pillar-" + id + "-receipt-" + receipt.id, readOnly: !!legacy,
        ...(legacy?.remote && /^\d+$/.test(String(legacy.remote)) ? {existingRemote:String(legacy.remote)} : {}) }, "zoho");
      return result;
    }
    if (b.op === "sendInvoice") {
      check(kind === "invoice" && c.enabled && c.verified && typeof b.document === "string", "Enable the verified invoice sender first.", 409);
      const document = ctx(id).rec("invoice32", b.document);
      check(document, "Select a billing document generated from verified charges.", 404);
      check(!ctx(id).many("bridgeJob").some(j => j.key === "billingmail" && j.entity === "invoice-" + document.number &&
        ["Accepted","Sending","Review"].includes(j.status)), "This document was already attempted by the legacy invoice email relay. Reconcile its provider/inbox record before further sends.",409);
      const recipient = one("SELECT u.email FROM users u JOIN members m ON u.id=m.user WHERE m.firm=? AND m.role='Owner'", id)?.email;
      return queue(id, "invoice", "invoice-" + b.document, { actor: u.id, document: b.document, recipient }, "invoice");
    }
    if (b.op === "delivery") {
      const j = job(id, b.job); check(j?.remote && j.connection === "invoice", "No provider delivery reference available.", 409);
      return queue(id, "delivery", randomUUID(), { actor: u.id, job: j.ref, remote: j.remote }, "invoice");
    }
    throw financeError("Unknown finance action.", 400);
  }
  async function hook(req, res, id) {
    check(firm(id), "Custom feed unavailable.", 404);
    const c = rec(id, "custom");
    check(c?.sealed && c.status !== "Disconnected" && owner(id, c.actor), "Custom feed unavailable.", 404);
    check(req.method === "POST" && req.headers["content-type"]?.split(";")[0] === "application/json");
    const time = req.headers["x-pillar-time"];
    check(/^\d{13}$/.test(time || "") && Math.abs(now() - Number(time)) <= 300000, "Expired feed request.", 403);
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; check(size <= 50000, "Payload too large.", 413); chunks.push(chunk); }
    const raw = Buffer.concat(chunks).toString("utf8"), path = req.url.split("?")[0];
    check(equal3(req.headers["x-pillar-signature"], signature3(secret(id, c.sealed).secret, time + "\n" + path + "\n" + raw)), "Invalid feed signature.", 403);
    let data; try { data = parseProviderJSON(raw); } catch { throw financeError("Invalid JSON.", 400); }
    check(["lead.enquiry","connection.test"].includes(data?.type) && typeof data.event === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(data.event) && data.data && typeof data.data === "object" && !Array.isArray(data.data), "Use a mapped lead.enquiry or connection.test event.", 400);
    const ref = "custom-" + hash(data.event), digest = hash(data);
    const result = tx(() => {
      active(id, "custom", c.revision, c.actor);
      const old = job(id, ref);
      check(!old || old.digest === digest, "Event ID reused with changed data.", 409);
      queue(id, data.type === "connection.test" ? "custom-test" : "custom", ref, { actor: c.actor, data: data.data, event: data.event }, "custom");
      if (!old) writeJob(id, { ...job(id, ref), digest });
      return { accepted: true, duplicate: !!old, event: data.event };
    });
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(result));
  }
  async function process(id, j) {
    let data, c;
    const valid = () => { const live=job(id,j.ref); check(!closed && live?.lease === j.lease && live.status === "Processing" && live.due > now(), "Job no longer active.", 409); return active(id, j.connection, j.revision, j.actor); };
    const beforeWrite = () => tx(() => {
      valid();
      if (j.kind === "receipt") {
        const mapping = ctx(id).rec("finance3Mapping", data.receipt.deal);
        check(mapping?.customer === data.mapping.customer && mapping?.invoice === data.mapping.invoice, "Accounting mapping changed before posting.", 409);
      }
      j.phase = "Sending"; writeJob(id, { ...j, updated: now() });
    });
    try {
      c = valid(); data = secret(id, j.payload); const credentials = secret(id, c.sealed);
      let result, status = "Matched";
      if (j.kind === "test") {
        if (j.connection === "zoho") result = await adapters.testZoho(c.config, credentials);
        else if (j.connection === "invoice") { check(j.phase !== "Sending", "Email test outcome uncertain. Check the inbox before further action.", 409); beforeWrite(); result = await adapters.sendEmail(c.config, credentials, { to: data.inbox,
          subject: "Pillar invoice sender test", text: "Verify this dedicated billing sender before enabling invoice emails.", idempotencyKey: "invoice-test-" + j.ref,
          canSend: () => { try { valid(); return true; } catch { return false; } } });
          if (result.status !== "Accepted") throw financeError(result.status === "Failed" ? "Invoice email provider rejected the test." : "Email outcome uncertain. Check the provider/inbox before further action.");
        } else if (j.connection === "custom" && !c.config.url) result = { verified: true, inboundOnly: true };
        else result = await adapters.testRelay(c.config, credentials, id, j.connection);
      } else if (j.kind === "receipt") {
        check(permits(firm(id), "inventory_clp"), "ERP module unavailable.", 403);
        const current = one("SELECT id,deal,amount,method,reference,created FROM receipts WHERE firm=? AND id=?", id, data.receipt.id);
        check(current && hash(current) === hash(data.receipt), "Receipt changed.", 409);
        const mapping = ctx(id).rec("finance3Mapping", data.receipt.deal);
        check(mapping?.customer === data.mapping.customer && mapping?.invoice === data.mapping.invoice, "Accounting mapping changed. Review the job.", 409);
        result = await adapters.receipt(c.config, credentials, { ...data, readOnly: data.readOnly || j.phase === "Sending" }, beforeWrite);
      } else if (j.kind === "invoice") {
        check(j.phase !== "Sending", "Email outcome uncertain. Check the provider/inbox before further action.", 409);
        check(c.enabled, "Invoice emails are disabled.", 409);
        check(one("SELECT u.email FROM users u JOIN members m ON u.id=m.user WHERE m.firm=? AND m.role='Owner'",id)?.email === data.recipient,
          "Billing recipient changed. Review this email.", 409);
        const pdf = await deliverable(bridge.act(firm(id), { id: j.actor }, { op: "invoice", ref: data.document }));
        valid(); beforeWrite();
        result = await adapters.sendEmail(c.config, credentials, { to: data.recipient, subject: "Pillar billing document",
          text: "Your verified Pillar billing document is attached.", attachment: pdf, idempotencyKey: "pillar-invoice-" + id + "-" + j.ref,
          canSend: () => { try { return !!valid().enabled; } catch { return false; } } });
        if (result.status !== "Accepted") throw financeError("Email outcome uncertain or rejected. Check the provider/inbox before further action.");
        status = "Accepted";
      } else if (j.kind === "delivery") {
        result = await adapters.emailStatus(c.config, credentials, data.remote);
        status = result.delivery === "delivered" ? "Delivered" : "Matched";
      } else if (j.kind === "custom-test") {
        result = { verified: true }; status = "Processed";
      } else if (j.kind === "custom") {
        const fields = Object.fromEntries(Object.entries(c.config.fields).map(([key,path]) => [key,
          path.split(".").reduce((v,k) => v && Object.hasOwn(v,k) ? v[k] : undefined, data.data)]));
        const lead = normalizeLead(fields);
        check(!lead.campaignId || (typeof lead.campaignId === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(lead.campaignId)), "Invalid mapped campaign ID.",400);
        tx(() => { valid(); check(one("SELECT id FROM items WHERE firm=? AND id=? AND kind='projects'", id, c.config.project), "Project unavailable.", 409);
          result = flow.ingest(id, "Partner", { ...lead, external: hash(["custom",id,data.event]), externalLeadId: data.event,
            projectId: c.config.project, campaign: lead.campaignId, receivedAt: now() }, false, true); });
        status = "Processed";
      }
      if (closed) return;
      tx(() => {
        valid(); writeJob(id, { ...j, status, result, remote: result?.remote || null, lease: null, updated: now(), error: "" });
        if (j.kind === "receipt") ctx(id).save("post33", "zoho-" + data.receipt.id, null, null,
          { status: "Accepted", remote: result.remote, verified: true, actor: j.actor }, true);
        if (j.kind === "delivery") { const old = job(id, data.job); writeJob(id, { ...old, delivery: result.delivery, ...(status === "Delivered" ? { status } : {}) }); }
        save(id, j.connection, { ...rec(id, j.connection), ...(["test","custom","custom-test"].includes(j.kind) ? { verified: true, status: "Connected" } : {}),
          lastSuccess: now(), error: "" });
      });
    } catch (error) {
      if (closed) return;
      tx(() => {
        const old = job(id, j.ref);
        if (old?.lease !== j.lease || old.status !== "Processing") return;
        const retry = error.retry && j.attempts < 5 && j.phase !== "Sending";
        const message = safeError(error);
        writeJob(id, { ...j, status: retry ? "Retry" : "Review", error: message, lease: null,
          updated: now(), due: now() + Math.min(3600000, 30000 * 2 ** (j.attempts - 1)) });
        if (rec(id, j.connection)?.revision === j.revision)
          save(id, j.connection, { ...rec(id, j.connection), error: message, ...(message.startsWith("Setup required:") ? { status: "Setup required", verified: false } : {}) });
      });
    }
  }
  async function tick() {
    if (busy || closed || !vault.ready) return;
    busy = true;
    try {
      let candidate;
      tx(() => {
        for (const row of all("SELECT firm,ref,body FROM op_records WHERE kind='finance3Job' ORDER BY id")) {
          let j = JSON.parse(row.body);
          if (j.status === "Processing" && j.due <= now()) { j = { ...j, status: "Queued", lease: null }; writeJob(row.firm, j); }
          if (["Queued","Retry"].includes(j.status) && j.due <= now()) {
            if (!firm(row.firm) || firm(row.firm).paused) continue;
            const claim = { ...j, status: "Processing", lease: randomUUID(), attempts: j.attempts + 1, due: now() + 120000 };
            writeJob(row.firm, claim); candidate = { id: row.firm, job: claim }; break;
          }
        }
      });
      if (candidate) await process(candidate.id, candidate.job);
    } finally { busy = false; }
  }
  return { act, hook, tick, state, integrationConfig, partnerReady: () => all("SELECT firm FROM op_records WHERE kind='finance3Connection' AND ref='partner'").some(r => !!integrationConfig(r.firm,"pillar")), close: () => { closed = true; } };
}
