import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { app } from "./server.js";
import { postgres } from "./pg-store.js";
import { leadAdapters, problem, normalizeLead, externalId, parseProviderJSON } from "./lead-adapters.js";

const password = "integration-test-only-123";
const metaSecret = "meta-app-secret-test-123456";
const googleKey = "google-webhook-key-test-123456";
const user = name => ({ email: name + "@example.test", password, company: name, trial: true });
async function fixture(t, options = {}) {
  let clock = Date.parse("2026-12-24T06:00:00Z");
  const db = options.db || (process.env.PILLAR_LEAD_PG_FILE ?
    postgres(JSON.parse(readFileSync(process.env.PILLAR_LEAD_PG_FILE, "utf8")), true) : new DatabaseSync(":memory:"));
  const instance = app(":memory:", () => clock, { integrationKey: randomBytes(32), db,
    classify: async () => ({}), manualLeadSources: true, manualBridge: true,
    manualSocial: true, manualFactory: true, manualRevenue: true, manualConversion: true, ...options });
  instance.server.listen(0, "127.0.0.1"); await once(instance.server, "listening");
  t.after(() => new Promise(resolve => instance.server.close(resolve)));
  const origin = "http://127.0.0.1:" + instance.server.address().port;
  const clients = [];
  function client() {
    let cookie = "";
    const call = async (action, body = {}, status = 200) => {
      const response = await fetch(origin + "/api/" + action, { method: "POST",
        headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
      if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
      const result = await response.json();
      assert.equal(response.status, status, action + ": " + JSON.stringify(result)); return result;
    };
    clients.push(call); return call;
  }
  const owner = client(); await owner("signup", user("owner"));
  const state = await owner("state"), workspace = state.f.id;
  const { id: project } = await owner("crm", { workspace, op: "project", name: "Project One" });
  const api = (body, status) => owner("leadsources", { workspace, ...body }, status);
  const connect = async (provider, account = provider === "meta" ? "123456789" : provider === "google" ? "987654321" : "spreadsheet_test_001", extra = {}) => {
    const credentials = provider === "meta" ? { pageToken: "page-test-token", appSecret: metaSecret, verifyToken: "verify-test-token-123456" } :
      provider === "google" ? { googleKey } : { clientId: "test-client", clientSecret: "test-secret", refreshToken: "test-refresh" };
    const config = provider === "meta" ? { version: "v24.0" } : provider === "google" ? {} :
      { range: "'Leads'!A1:E1000", columns: { id: "Enquiry", name: "Buyer", phone: "Mobile", email: "Email" }, intervalMinutes: 15 };
    return (await api({ op: "connect", provider, account, config, credentials, ...extra })).id;
  };
  const map = (connection, kind = "form", external = "555", target = project) =>
    api({ connection, op: "mapping", kind, external, project: target });
  const google = (id, external = "lead-1", phone = "9876543210", extra = {}) => hook("google", id, {
    google_key: googleKey, lead_id: external, form_id: "555", campaign_id: "777",
    user_column_data: [{ column_id: "FULL_NAME", string_value: "Buyer One" },
      { column_id: "PHONE_NUMBER", string_value: phone }, { column_id: "EMAIL", string_value: "buyer@example.test" }], ...extra });
  async function hook(provider, id, body, status = 200, valid = true) {
    const raw = typeof body === "string" ? body : JSON.stringify(body);
    const response = await fetch(origin + "/lead-hooks/" + provider + "/" + id, { method: "POST",
      headers: { "content-type": "application/json", ...(provider === "meta" ? {
        "x-hub-signature-256": valid ? "sha256=" + createHmac("sha256", metaSecret).update(raw).digest("hex") : "sha256=bad",
      } : {}) }, body: raw });
    const result = await response.json(); assert.equal(response.status, status, JSON.stringify(result)); return result;
  }
  return { ...instance, db, owner, client, workspace, project, api, connect, map, google, hook, origin,
    advance: milliseconds => { clock += milliseconds; }, now: () => clock,
    one: (sql, ...args) => db.prepare(sql).get(...args), all: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args) };
}
const metaEvent = (id = "1111", form = "555", page = "123456789") => ({ object: "page", entry: [
  { id: page, changes: [{ field: "leadgen", value: { leadgen_id: id, form_id: form, page_id: page } }] }] });

test("lead connections require real setup, encrypt secrets, redact API and enforce workspace/owner access", async t => {
  const x = await fixture(t);
  const id = await x.connect("google");
  const row = x.one("SELECT * FROM lead_connections WHERE id=?", id);
  assert(!row.sealed.includes(googleKey));
  const state = await x.api({ op: "state" });
  assert.equal(state.connections[0].status, "Setup required");
  assert(!JSON.stringify(state).includes(googleKey));
  assert.equal((await x.api({ op: "test", connection: id })).status, "Setup required");
  await x.api({ op: "connect", provider: "google", account: "x", config: {}, credentials: {} }, 400);
  const other = x.client(); await other("signup", user("other"));
  const otherWorkspace = (await other("state")).f.id;
  await other("leadsources", { workspace: otherWorkspace, connection: id, op: "test" }, 404);
  await other("leadsources", { workspace: x.workspace, op: "state" }, 403);
  await other("leadsources", { workspace: otherWorkspace, op: "connect", provider: "google", account: "987654321", config: {}, credentials: { googleKey } }, 409);
  const { id: foreignProject } = await other("crm", { workspace: otherWorkspace, op: "project", name: "Other" });
  await x.api({ op: "mapping", connection: id, kind: "form", external: "555", project: foreignProject }, 400);
  const member = x.client(), { invite } = await x.owner("invite", { workspace: x.workspace, email: "member@example.test" });
  await member("signup", { ...user("member"), invite });
  await member("leadsources", { workspace: x.workspace, op: "state" }, 403);
  await member("leadsources", { workspace: x.workspace, connection: id, op: "disconnect" }, 403);
  await x.api({ op: "disconnect", connection: id });
  assert.equal(x.one("SELECT sealed FROM lead_connections WHERE id=?", id).sealed, null);
  await x.hook("google", id, {}, 404);
});

test("missing encryption key stays Setup required and cannot save credentials", async t => {
  const x = await fixture(t, { integrationKey: undefined });
  assert.equal((await x.api({ op: "state" })).keyReady, false);
  await x.api({ op: "connect", provider: "google", account: "1", config: {}, credentials: { googleKey } }, 409);
});

test("Google verified intake: invalid requests, pending mappings, duplicate concurrency and genuine re-enquiries", async t => {
  const x = await fixture(t), id = await x.connect("google");
  await x.hook("google", id, { google_key: "wrong" }, 403);
  await x.hook("google", id, "invalid-json", 400);
  assert.equal(x.one("SELECT count(*) n FROM lead_integration_events").n, 0);
  await x.google(id, "lead-1", "9876543210", { workspaceId: 999, projectId: 999 });
  await x.leadSourcesTick();
  let state = await x.api({ op: "state" });
  assert.equal(state.events[0].status, "Pending mapping");
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 0);
  await x.map(id); await x.leadSourcesTick();
  let lead = x.one("SELECT * FROM prospects");
  assert.equal(lead.source, "Google"); assert(lead.agent);
  assert.equal(x.one("SELECT project FROM lead_integration_events WHERE external='lead-1'").project, x.project);
  const assignments = x.one("SELECT count(*) n FROM history WHERE detail LIKE '%assigned to%'").n;
  await Promise.all(Array.from({ length: 6 }, () => x.google(id)));
  await x.leadSourcesTick();
  assert.equal(x.one("SELECT count(*) n FROM ad_events").n, 1);
  assert.equal(x.one("SELECT count(*) n FROM history WHERE detail LIKE '%assigned to%'").n, assignments);
  const original = x.one("SELECT body FROM op_records WHERE kind='leadFirstTouch'").body;
  await x.google(id, "lead-2", "+91 98765 43210"); await x.leadSourcesTick();
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 1);
  assert.equal(x.one("SELECT count(*) n FROM ad_events").n, 2);
  assert.equal(x.one("SELECT count(*) n FROM op_records WHERE kind='leadEnquiry'").n, 2);
  assert.equal(x.one("SELECT body FROM op_records WHERE kind='leadFirstTouch'").body, original);
  assert.equal(x.one("SELECT agent FROM prospects").agent, lead.agent);
  assert.equal(x.one("SELECT count(*) n FROM history WHERE detail LIKE 'Repeat enquiry%'").n, 1);
  await x.google(id, "test-only", "", { is_test: true });
  await x.leadSourcesTick();
  assert.equal(x.one("SELECT status FROM lead_integration_events WHERE external='test-only'").status, "Test received");
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 1);
  assert.equal((await x.api({ op: "test", connection: id })).status, "Connected");
  await x.google(id, "invalid-phone", "abc"); await x.leadSourcesTick();
  assert.equal(x.one("SELECT status FROM lead_integration_events WHERE external='invalid-phone'").status, "Failed");
});

test("Meta validates signatures and Page, retries durable fetches and resolves campaign mapping", async t => {
  let fail = true, calls = 0;
  const x = await fixture(t, { transport: async (url, options) => {
    calls++; assert(url.startsWith("https://graph.facebook.com/v24.0/"));
    assert.equal(options.headers.Authorization, "Bearer page-test-token");
    if (fail) return new Response("do-not-log-secret-personal-data", { status: 429 });
    return Response.json({ id: "1111", form_id: "555", campaign_id: "888", created_time: "2026-12-24T06:00:00+0000",
      field_data: [{ name: "full_name", values: ["Meta Buyer"] }, { name: "phone_number", values: ["9876543210"] }] });
  } });
  const id = await x.connect("meta");
  const challenge = await fetch(x.origin + "/lead-hooks/meta/" + id + "?hub.mode=subscribe&hub.verify_token=verify-test-token-123456&hub.challenge=42");
  assert.equal(challenge.status, 200); assert.equal(await challenge.text(), "42");
  await x.hook("meta", id, metaEvent(), 403, false);
  await x.hook("meta", id, metaEvent("1111", "555", "other-page"), 403);
  await x.hook("meta", id, metaEvent()); assert.equal(calls, 0);
  await x.leadSourcesTick();
  let event = (await x.api({ op: "state" })).events[0];
  assert.equal(event.status, "Retry"); assert.equal(event.error, "Provider rate limited");
  assert(!JSON.stringify(await x.api({ op: "state" })).includes("do-not-log"));
  fail = false; x.advance(30001); await x.leadSourcesTick();
  event = (await x.api({ op: "state" })).events[0];
  assert.equal(event.status, "Pending mapping"); assert.equal(event.campaign_id, "888");
  await x.map(id, "campaign", "888"); await x.leadSourcesTick();
  assert.equal(x.one("SELECT source FROM prospects").source, "Meta");
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 1);
  await x.hook("meta", id, metaEvent()); await x.leadSourcesTick();
  assert.equal(x.one("SELECT count(*) n FROM ad_events").n, 1);
});

test("Sheets real API adapter maps columns; preview, invalid rows, stable IDs, sync and scheduled re-enquiries", async t => {
  let values = [["Enquiry", "Buyer", "Mobile", "Email"], ["row-1", "Sheet Buyer", "9876543210", "a@example.test"],
    ["row-bad", "Invalid", "bad"], ["row-1", "Duplicate ID", "9876543211"]];
  let fetches = 0;
  const adapters = leadAdapters(async (url, options) => {
    assert(url.startsWith("https://sheets.googleapis.com/v4/spreadsheets/spreadsheet_test_001/values/"));
    assert.equal(options.headers.Authorization, "Bearer fixture-access"); fetches++; return Response.json({ values });
  }, async () => "fixture-access");
  const x = await fixture(t, { leadAdapters: adapters }), id = await x.connect("sheets");
  await x.map(id, "account");
  let { job: preview } = await x.api({ op: "preview", connection: id }); await x.leadSourcesTick();
  let result = (await x.api({ op: "state" })).jobs.find(j => j.id === preview);
  assert.equal(result.status, "Preview"); assert.equal(result.summary.invalid, 2); assert.equal(result.summary.newLeads, 1);
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 0);
  await x.api({ op: "sync", connection: id, preview }); await x.leadSourcesTick();
  assert.equal(x.one("SELECT source FROM prospects").source, "Sheets");
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 1);
  await x.api({ op: "sync", connection: id, preview }, 409);
  // Sorting and changing fields under the same stable ID do not create enquiries.
  values = [["Enquiry", "Buyer", "Mobile", "Email"], ["row-1", "Edited Buyer", "9876543210", "a@example.test"]];
  ({ job: preview } = await x.api({ op: "preview", connection: id })); await x.leadSourcesTick();
  result = (await x.api({ op: "state" })).jobs.find(j => j.id === preview);
  assert.equal(result.summary.duplicates, 1);
  await x.api({ op: "sync", connection: id, preview }); await x.leadSourcesTick();
  assert.equal(x.one("SELECT count(*) n FROM ad_events").n, 1);
  values.push(["row-2", "Repeat Buyer", "9876543210", "a@example.test"]);
  x.advance(15 * 60000 + 1); await x.leadSourcesTick();
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 1);
  assert.equal(x.one("SELECT count(*) n FROM ad_events").n, 2);
  assert.equal(x.one("SELECT count(*) n FROM history WHERE detail LIKE 'Repeat enquiry%'").n, 1);
  assert(fetches >= 3);
  assert((await x.api({ op: "state" })).connections[0].last_success);
});

test("failed jobs and expired processing leases recover; disconnect cancels queued jobs", async t => {
  let denied = true;
  const x = await fixture(t, { leadAdapters: { test: async () => {
    if (denied) throw problem("Setup required: provider denied access", 503);
  } } });
  const id = await x.connect("meta"), { job } = await x.api({ op: "test", connection: id });
  await x.leadSourcesTick();
  assert.equal(x.one("SELECT status FROM lead_integration_jobs WHERE id=?", job).status, "Failed");
  denied = false; await x.api({ op: "retryJob", connection: id, id: job });
  x.run("UPDATE lead_integration_jobs SET status='Processing',lease='interrupted',due=? WHERE id=?", x.now() - 1, job);
  await x.leadSourcesTick();
  assert.equal(x.one("SELECT status FROM lead_integration_jobs WHERE id=?", job).status, "Completed");
  await x.api({ op: "test", connection: id }); await x.api({ op: "disconnect", connection: id });
  await x.leadSourcesTick();
  assert.equal(x.one("SELECT count(*) n FROM lead_integration_jobs WHERE status='Cancelled'").n, 1);
});

test("disconnect during an in-flight fetch prevents late ingestion; reconnect preserves event idempotency", async t => {
  let release, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const x = await fixture(t, { leadAdapters: { metaLead: async (_c, _secret, event) => {
    started(); await new Promise(resolve => { release = resolve; });
    return { ...event, name: "Late Buyer", phone: "919876543210", email: "" };
  } } });
  const id = await x.connect("meta"); await x.map(id); await x.hook("meta", id, metaEvent());
  const processing = x.leadSourcesTick(); await waiting;
  await x.api({ op: "disconnect", connection: id }); release(); await processing;
  assert.equal(x.one("SELECT count(*) n FROM prospects").n, 0);
  assert.equal(x.one("SELECT status FROM lead_integration_events").status, "Cancelled");
  const reconnect = await x.connect("meta"); assert.equal(reconnect, id);
  await x.hook("meta", id, metaEvent());
  assert.equal(x.one("SELECT count(*) n FROM lead_integration_events").n, 1);
});

test("adapter validation rejects unsafe IDs, malformed phones, dates and missing headers", async () => {
  assert.throws(() => externalId(Number.MAX_SAFE_INTEGER + 1));
  assert.equal(externalId("9223372036854775807"), "9223372036854775807");
  assert.equal(parseProviderJSON('{"form_id":9223372036854775807}').form_id, "9223372036854775807");
  assert.throws(() => normalizeLead({ name: "Test", phone: "-abc" }));
  assert.throws(() => normalizeLead({ name: "Test", phone: "9876543210", receivedAt: "2026-12-24" }));
  const adapter = leadAdapters(async () => Response.json({ values: [["Wrong"]] }), async () => "fixture");
  await assert.rejects(adapter.sheet({ account: "sheet", config: JSON.stringify({ range: "A1:H9", columns: { id: "ID" } }) }, {}), /Mapped sheet header/);
  await assert.rejects(leadAdapters().sheet({ account: "sheet", config: "{}" }, {
    clientEmail: "fixture@test.iam.gserviceaccount.com",
    privateKey: "-----BEGIN PRIVATE KEY-----\ninvalid\n-----END PRIVATE KEY-----",
  }), /Setup required: Google token refresh failed/);
});

test("Meta connection test checks lead retrieval permissions and denied access remains Setup required", async t => {
  let denied = true, calls = 0;
  const transport = async url => {
    calls++;
    if (url.includes("/leadgen_forms?")) return Response.json({ data: [{ id: "555" }] });
    if (url.includes("/555/leads?")) return denied ? new Response("never-log-this-token", { status: 403 }) : Response.json({ data: [] });
    return Response.json({ id: "123456789" });
  };
  const x = await fixture(t, { transport }), id = await x.connect("meta");
  x.run("UPDATE lead_connections SET status='Connected' WHERE id=?", id);
  const { job } = await x.api({ op: "test", connection: id }); await x.leadSourcesTick();
  let state = await x.api({ op: "state" });
  assert.equal(state.jobs[0].status, "Failed"); assert.equal(state.connections[0].status, "Setup required");
  assert(!JSON.stringify(state).includes("never-log"));
  denied = false; await x.api({ op: "retryJob", connection: id, id: job }); await x.leadSourcesTick();
  state = await x.api({ op: "state" }); assert.equal(state.connections[0].status, "Connected");
  assert.equal(calls, 6);
});

test("Meta shared callback verifies every Page before committing a batch and isolates workspaces", async t => {
  const x = await fixture(t);
  const id = await x.connect("meta");
  const other = x.client(); await other("signup", user("shared-meta"));
  const workspace = (await other("state")).f.id;
  const { id: second } = await other("leadsources", { workspace, op: "connect", provider: "meta", account: "987654321",
    config: { version: "v24.0" }, credentials: { pageToken: "second-page-token", appSecret: metaSecret, verifyToken: "second-verify-token-123456" } });
  const body = { object: "page", entry: [...metaEvent().entry, ...metaEvent("2222", "666", "987654321").entry] };
  async function send(data, status = 200) {
    const raw = JSON.stringify(data);
    const response = await fetch(x.origin + "/lead-hooks/meta", { method: "POST", headers: { "content-type": "application/json",
      "x-hub-signature-256": "sha256=" + createHmac("sha256", metaSecret).update(raw).digest("hex") }, body: raw });
    assert.equal(response.status, status, await response.text());
  }
  await send({ object: "page", entry: [] }, 400);
  await send({ object: "page", entry: [...body.entry, ...metaEvent("3333", "777", "111000000").entry] }, 403);
  assert.equal(x.one("SELECT count(*) n FROM lead_integration_events").n, 0);
  await send(body);
  const first = await x.api({ op: "state" }), secondState = await other("leadsources", { workspace, op: "state" });
  assert.equal(first.events.length, 1); assert.equal(first.events[0].connection, id);
  assert.equal(secondState.events.length, 1); assert.equal(secondState.events[0].connection, second);
  assert.equal(first.connections[0].webhook, "/lead-hooks/meta");
});

test("specific mappings win; other providers preserve manual first-touch and staff assignment", async t => {
  const x = await fixture(t), id = await x.connect("google");
  const { id: accountProject } = await x.owner("crm", { workspace: x.workspace, op: "project", name: "Account Project" });
  const { id: campaignProject } = await x.owner("crm", { workspace: x.workspace, op: "project", name: "Campaign Project" });
  await x.map(id, "account", "", accountProject);
  await x.map(id, "campaign", "777", campaignProject);
  await x.map(id, "form", "555");
  await x.owner("crm", { workspace: x.workspace, op: "lead", name: "Original Buyer", phone: "9876543210", source: "Referral" });
  const before = x.one("SELECT * FROM prospects");
  await x.google(id); await x.leadSourcesTick();
  assert.equal(x.one("SELECT project FROM lead_integration_events").project, x.project);
  assert.equal(x.one("SELECT source FROM prospects").source, "Referral");
  assert.equal(x.one("SELECT agent FROM prospects").agent, before.agent);
  const first = (await x.api({ op: "state" })).mappings.find(m => m.kind === "form");
  await x.api({ op: "removeMapping", connection: id, mapping: first.id });
  await x.google(id, "second-enquiry"); await x.leadSourcesTick();
  assert.equal(x.one("SELECT project FROM lead_integration_events WHERE external='second-enquiry'").project, campaignProject);
  const lead = (await x.owner("state")).crm.leads[0];
  assert.equal(lead.intake_project, campaignProject); assert.equal(lead.enquiry_count, 2);
});

test("SQLite restart retains encrypted queued events, leases and duplicate tombstones", async t => {
  const directory = mkdtempSync(join(tmpdir(), "pillar-lead-intake-")), path = join(directory, "crm.sqlite");
  const key = randomBytes(32), options = { integrationKey: key, manualLeadSources: true, manualBridge: true,
    manualFactory: true, manualSocial: true, manualConversion: true, manualRevenue: true };
  let instance = app(path, Date.now, options);
  const listen = async () => { instance.server.listen(0, "127.0.0.1"); await once(instance.server, "listening"); };
  await listen();
  t.after(async () => { if (instance.server.listening) await new Promise(resolve => instance.server.close(resolve)); });
  let cookie = "";
  async function call(action, data) {
    const origin = "http://127.0.0.1:" + instance.server.address().port;
    const response = await fetch(origin + "/api/" + action, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(data || {}) });
    if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    const result = await response.json(); assert.equal(response.status, 200, JSON.stringify(result)); return result;
  }
  await call("signup", user("restart"));
  const workspace = (await call("state")).f.id;
  const { id: project } = await call("crm", { workspace, op: "project", name: "Persistent Project" });
  const { id } = await call("leadsources", { workspace, op: "connect", provider: "google", account: "1234567890", config: {}, credentials: { googleKey } });
  await call("leadsources", { workspace, connection: id, op: "mapping", kind: "account", project });
  const payload = { google_key: googleKey, lead_id: "persistent-lead", form_id: "555", user_column_data: [
    { column_id: "FULL_NAME", string_value: "Persistent Buyer" }, { column_id: "PHONE_NUMBER", string_value: "9876543210" }] };
  async function send() {
    const origin = "http://127.0.0.1:" + instance.server.address().port;
    assert((await fetch(origin + "/lead-hooks/google/" + id, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) })).ok);
  }
  await send(); await new Promise(resolve => instance.server.close(resolve));
  instance = app(path, Date.now, options); await listen();
  assert.equal((await call("leadsources", { workspace, op: "state" })).events[0].status, "Queued");
  await instance.leadSourcesTick();
  await send(); await instance.leadSourcesTick();
  const state = await call("state"); assert.equal(state.crm.leads.length, 1);
  assert.equal(state.crm.leads[0].enquiry_count, 1);
  assert.equal((await call("leadsources", { workspace, op: "state" })).events[0].status, "Processed");
});

if (process.env.PILLAR_LEAD_PG_FILE) test("PostgreSQL upgrades existing schema idempotently without replacing existing data", async () => {
  const { default: pg } = await import("pg"), { upgrade20 } = await import("./upgrade20.js");
  const cfg = JSON.parse(readFileSync(process.env.PILLAR_LEAD_PG_FILE, "utf8"));
  const schema = "lead_upgrade_" + randomUUID().replaceAll("-", "");
  const db = new pg.Client(cfg); await db.connect();
  try {
    await db.query("CREATE SCHEMA " + schema); await db.query("SET search_path TO " + schema);
    const oldSchema = readFileSync(new URL("./schema20.sql", import.meta.url), "utf8")
      .replace(/CREATE TABLE lead_(?:connections|mappings|integration_events|integration_jobs)\([\s\S]*?\);\n/g, "")
      .replace(/CREATE INDEX lead_(?:event_due|event_workspace|job_due)[^;]*;\n/g, "");
    await db.query(oldSchema);
    await db.query("INSERT INTO users(email) VALUES('existing@example.test')");
    await upgrade20({ ...cfg, schema }); await upgrade20({ ...cfg, schema });
    assert.equal((await db.query("SELECT email FROM users")).rows[0].email, "existing@example.test");
    assert.equal((await db.query("SELECT count(*) FROM lead_connections")).rows[0].count, "0");
  } finally { await db.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE"); await db.end(); }
});
