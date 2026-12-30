import { liveInstalled } from "./live-indic.js";
import { hasIndic } from "./indic.js";
import { installed as hasKokoro, narrate } from "./kokoro.js";
import { report39, parse39, propose39 } from "./analytics39.js";
import { vendor33 } from "./vendor33.js";
import { preflight } from "./preflight32.js";
import { cut38, joined } from "./engine38.js";
import { desk, tree, analytic } from "./desk37.js";
import { integrationHub } from "./integrations.js";
import { paymentSetup } from "./payment-setup.js";
import { financeIntegrations } from "./finance-integrations.js";
import { leadIntegrations } from "./lead-integrations.js";
import { intake } from "./intake.js";
import { revenueEngine, localCoach } from "./revenue.js";
import { conversionEngine } from "./conversion.js";
import { performanceEngine } from "./performance.js";
import { socialEngine } from "./social.js";
import { factory } from "./factory.js";
import { fulfilment } from "./fulfilment.js";
import {
  monetization,
  permits,
  enforce,
  filteredERP,
  erpTabs,
} from "./monetization.js";
import { growth, writeCreative } from "./growth.js";
import { communication } from "./communication.js";
import { operations, deliverable, listingDraft } from "./operations.js";
import { pgSettings } from "./database.js";
import { schedulePG } from "./pg-backup.js";
import { billing } from "./billing.js";
import { identity } from "./identity.js";
import { googleSignInOrigin, readGoogleSettings } from "./google-signin.js";
import { postgres } from "./pg-store.js";
import {
  verification,
  emailSender,
  registration,
  platformDelivery,
  previewDelivery,
} from "./verification.js";
import { estimate, pricingPolicy } from "./public/estimate.js";
import { daily } from "./backup.js";
import { workforce } from "./workforce.js";
import { insights, routeQuestion } from "./insights.js";
import { workflows } from "./workflows.js";
import { workspaceEmail, loadWorkspaceEmailKey } from "./workspace-email.js";
import { workspaceSearchConsole } from "./workspace-search-console.js";
import { workspaceWhatsApp } from "./workspace-whatsapp.js";
import { whatsappQualification } from "./whatsapp-qualification.js";
import { platformSignupSettings } from "./platform-signup.js";
import { platformPasskeys } from "./platform-passkeys.js";
import { platformEmailPath, readPlatformEmailFile } from "./platform-email-file.js";
import { sales } from "./sales.js";
import { classify, extract, helpAssistant } from "./intelligence.js";
import { whatsapp } from "./whatsapp.js";
import { estate } from "./estate.js";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DAY = 86400000,
  token = () => randomBytes(32).toString("hex");
const digest = (s) => createHash("sha256").update(s).digest("hex");
const derive = (p, s) =>
  promisify(scrypt)(p, s, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
const check = (ok, message = "Access denied", status = 403) => {
  if (!ok) throw Object.assign(new Error(message), { status });
};
function field(x, n = 80) {
  check(
    typeof x === "string" && x.trim() && x.length <= n,
    "Enter a value up to " + n + " characters.",
    400,
  );
  return x.trim();
}
function email(x) {
  const e = field(x, 200).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), "Enter a valid email.", 400);
  return e;
}
export function app(path, now = Date.now, options = {}) {
  const external = options.origin;
  const signupSettings = platformSignupSettings({ path: options.platformSignupPath,
    key: options.mfaKey, legacy: options.platformSignupConfig, transport: options.transport });
  if (signupSettings.hasSaved()) options.signupDelivery = signupSettings.delivery();
  const trialDays = options.trialDays ?? 14;
  const product = options.product ?? "Pillar";
  if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 365)
    throw Error("CRM_TRIAL_DAYS must be an integer from 0 to 365");
  if (
    typeof product !== "string" ||
    product !== product.trim() ||
    !product ||
    product.length > 40 ||
    /[<>\x00-\x1f]/.test(product)
  )
    throw Error("Check CRM_PRODUCT_NAME");
  const moduleRates = pricingPolicy(options.billing?.modulePricing);
  const features = {
    workspaceSearchConsole: true,
    moduleRates,
    product,
    trialDays,
    signupVerification: options.signupDelivery?.preview
      ? "preview"
      : options.signupDelivery
        ? "live"
        : options.requireSignupVerification
          ? "unavailable"
          : null,
    google: !!options.google,
    partner: Object.values(options.integrations || {}).some(
      (v) => v?.pillar?.sso === true,
    ),
    environment: options.staging ? "staging" : external ? "hosted" : "local",
  };
  options.trialDays = trialDays;
  options.moduleRates = moduleRates;
  if (
    external &&
    (!external.startsWith("https://") || new URL(external).origin !== external)
  )
    throw Error("Set a canonical HTTPS origin without a trailing slash");
  const secure = external ? "; Secure" : "";
  const db =
    options.db ||
    (options.postgres
      ? postgres(options.postgres)
      : path === ":memory:" && process.env.PILLAR_PG_TEST === "yes"
        ? postgres({}, true)
        : new DatabaseSync(path));
  const run = (q, ...p) => db.prepare(q).run(...p);
  const one = (q, ...p) => db.prepare(q).get(...p);
  const all = (q, ...p) => db.prepare(q).all(...p);
  db.exec(`
 PRAGMA foreign_keys=ON;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,salt TEXT,hash BLOB,admin INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS signup_contacts(uid INTEGER PRIMARY KEY REFERENCES users,phone TEXT UNIQUE NOT NULL,verified INTEGER NOT NULL,mode TEXT NOT NULL,ref TEXT UNIQUE NOT NULL,tries INTEGER NOT NULL,due INTEGER NOT NULL,status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tour_progress(uid INTEGER REFERENCES users,workspace INTEGER NOT NULL,step TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(uid,workspace));
 CREATE TABLE IF NOT EXISTS voice_preferences(uid INTEGER PRIMARY KEY REFERENCES users,preferences TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS plans(name TEXT PRIMARY KEY,price INTEGER,seats INTEGER,projects INTEGER,leads INTEGER,credits INTEGER,flows INTEGER);
 INSERT OR IGNORE INTO plans VALUES ('Free',0,1,2,100,20,1),('Starter',999,3,5,1000,200,5),('Growth',2999,10,20,5000,1000,20),('Pro',5999,25,50,20000,3000,50);
 CREATE TABLE IF NOT EXISTS firms(id INTEGER PRIMARY KEY,name TEXT,created INTEGER,plan TEXT REFERENCES plans,expires INTEGER,requested TEXT REFERENCES plans,paused INTEGER DEFAULT 0,source TEXT DEFAULT 'direct',campaign TEXT);
 CREATE TABLE IF NOT EXISTS estimates(firm INTEGER PRIMARY KEY REFERENCES firms,quote TEXT,updated INTEGER);
 CREATE TABLE IF NOT EXISTS members(firm INTEGER REFERENCES firms,user INTEGER REFERENCES users,role TEXT,PRIMARY KEY(firm,user));
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user INTEGER REFERENCES users,firm INTEGER,expires INTEGER);
 CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,firm INTEGER REFERENCES firms,kind TEXT,name TEXT,created INTEGER);
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,firm INTEGER REFERENCES firms,actor INTEGER REFERENCES users,msg TEXT,at INTEGER);
 CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY,firm INTEGER REFERENCES firms,email TEXT,expires INTEGER,UNIQUE(firm,email));
 CREATE TABLE IF NOT EXISTS partner_links(provider TEXT,subject TEXT,user INTEGER REFERENCES users,linked INTEGER,PRIMARY KEY(provider,subject),UNIQUE(provider,user));
 CREATE TABLE IF NOT EXISTS trial_grants(firm INTEGER PRIMARY KEY REFERENCES firms,owner INTEGER UNIQUE REFERENCES users,activated INTEGER,ends INTEGER);
 `);
  function tx(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const audit = (f, u, msg) =>
    run(
      "INSERT INTO events(firm,actor,msg,at) VALUES(?,?,?,?)",
      f,
      u,
      msg,
      now(),
    );
  const security = identity({
    db,
    run,
    one,
    now,
    check,
    key: options.mfaKey,
    google: options.google,
    origin: () => googleSignInOrigin(external, server.address()),
  });
  const passkeys = platformPasskeys({ db, all, one, run, tx, now, check });
  const enrollmentGuards = new Map();
  const enrollmentRates = new Map();
  const packages = monetization({ one, all, run, check, now, audit, options });
  const pay = billing({
    packages,
    db,
    run,
    one,
    all,
    now,
    audit,
    check,
    options,
    tx,
  });
  const erp = estate({
    canSell: (id, user) =>
      !["Finance", "Read only"].includes(bridge.role(id, user)),
    milestone: (id, lead, deal, event, ref) => {
      if (event === "BookingConfirmed") revenue.booked(id, deal);
      if (
        !one(
          "SELECT id FROM flows WHERE firm=? AND status='Published' AND event=?",
          id,
          event,
        )
      )
        return;
      const ctx = ops.context({ id }, { id: null }, false, null);
      const record = ctx.save("journeyEvent", event + ":" + ref, lead, null, {
        deal,
      });
      ctx.alert(event, record);
    },
    db,
    run,
    all,
    one,
    now,
    audit,
    check,
    field,
  });
  const ai = sales({
    qualify: input => options.qualification?.enqueue(input),
    buyerLink: (f, l) => conversion.buyerLink(f, l),
    allowed: (id) => permits(firm(id), "whatsapp_ai"),
    revokeVoice: (id, l) => comm.revoke(id, l),
    pay,
    db,
    run,
    all,
    one,
    now,
    check,
    field,
    audit,
  });
  const bi = insights({ db, one, all, run, now, check, field, audit });
  const understand = options.classify || classify;
  const numbers = new Map(),
    tenants = new Map();
  const legacy = options.wa || {};
  const makeWA = (config) =>
    whatsapp({
      allowed: (id) => permits(firm(id), "whatsapp_ai"),
      db,
      one,
      run,
      now,
      check,
      transport: options.transport,
      config,
      onStatus: status => { options.workspaceWA?.status(config.firm, config.number, status); options.qualification?.status(config.firm, config.number, status); },
      dispatchTemplates: () => options.workspaceWA?.dispatch(config.firm),
      current: () => options.workspaceWA?.current(config.firm, config.number, config.token) ?? true,
      canReply: phone => options.workspaceWA?.aiAllowed(config.firm, phone) ?? true,
      canSendTurn: turn => options.qualification?.allowTurn(config.firm, turn) ?? true,
      receive: async (id, b, ext, number) => {
        const forward =
          config.vaultSender === b.phone &&
          !b.failed &&
          !b.voice &&
          /^VAULT\s+/i.test(b.text);
        const model = b.attachment
          ? {}
          : forward
            ? await listingDraft(b.text.slice(6))
            : !b.voice && options.qualification?.handles(id, b.phone) ? {} : await understand(b.text);
        expire();
        tx(() => {
          if (one("SELECT id FROM turns WHERE firm=? AND external=?", id, ext))
            return;
          const f = firm(id);
          check(
            f &&
              !f.paused &&
              f.plan !== "Free" &&
              permits(f, forward ? "resale_vault" : "whatsapp_ai"),
          );
          const team = all(
            "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
            id,
            f.seats,
          );
          const u = { id: null };
          const crm = erp.workspace(id, u, false, team, f);
          if (forward) return ops.context(f, u, false, crm).intake(ext, model);
          // A late request handled by a retired manual client cannot rebind a thread.
          if (config.workspaceManaged && !options.workspaceWA.current(id, number, config.token)) return;
          const previousTurn = config.workspaceManaged ? (one("SELECT MAX(id) id FROM turns WHERE firm=?", id).id || 0) : 0;
          Object.assign(b, options.workspaceWA?.inbound(id, b.phone, b.contextMessage) || {});
          if (options.qualification?.resolveInbound(id, b, ext, number) === "stale") return;
          const enquiryRef = !b.geminiManaged && /\bRef\s+([a-f0-9-]{36})\b/i.exec(b.text)?.[1];
          const ownLead = one("SELECT id FROM prospects WHERE firm=? AND phone=?", id, b.phone);
          const linked = ownLead && ops.context(f, u, false, crm).many("websiteEnquiry").find(e => e.lead === ownLead.id && e.chatRef === enquiryRef && b.projectCandidates?.includes(e.project));
          if (!b.geminiManaged && linked) { b.enquiryPinned = true; b.projectContext = linked.project; b.enquiryContext = linked.id; b.enquiryContexts[linked.project] = linked.id; }
          const result = ai
            .workspace(f, u, false, team, crm)
            .act(b, model, ext);
          if (b.attachment && result.id) {
            const lead = one(
              "SELECT lead FROM threads WHERE firm=? AND id=?",
              id,
              result.id,
            ).lead;
            comm.scope(f, u, team, crm).receiveDoc(ext, lead, b.attachment);
          }
          if (result.id) {
            if (config.workspaceManaged) {
              const previous = one("SELECT number FROM wa_contact WHERE thread=?", result.id);
              // Only a verified inbound message to the new sender rebinds an
              // existing conversation. Earlier queued replies are never moved.
              if (previous && previous.number !== number)
                run("UPDATE turns SET delivery='Suppressed' WHERE firm=? AND thread=? AND delivery='Pending' AND id<=?", id, result.id, previousTurn);
              run("INSERT INTO wa_contact VALUES(?,?,?) ON CONFLICT(thread) DO UPDATE SET phone=excluded.phone,number=excluded.number", result.id, b.phone, number);
            } else run("INSERT OR IGNORE INTO wa_contact VALUES(?,?,?)", result.id, b.phone, number);
          }
          if (result.id && (b.projectContext || b.requireProjectChoice || b.projectUnavailable)) {
            const lead = one("SELECT lead FROM threads WHERE firm=? AND id=?", id, result.id)?.lead;
            const project = b.projectContext && one("SELECT name FROM items WHERE firm=? AND id=? AND kind='projects'", id, b.projectContext);
            if (lead) ops.context(f, u, false, crm).note(lead, "WhatsApp conversation linked · " + (project?.name || "project clarification required") + (b.enquiryResolution?.status === "linked" ? " · enquiry #" + b.enquiryResolution.enquiry : ""));
          }
        });
      },
    });
  const wa = makeWA(legacy);
  if (legacy.number) numbers.set(legacy.number, legacy.firm);
  for (const [key, channel] of Object.entries(options.marketing || {})) {
    if (!channel.inbox) continue;
    const number = channel.waNumber,
      id = Number(key);
    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      String(id) !== key ||
      legacy.firm === id ||
      numbers.has(number) ||
      !/^\d+$/.test(number) ||
      !channel.waToken ||
      !/^v\d+\.\d+$/.test(channel.version) ||
      !channel.inbox.secret ||
      !channel.inbox.verify
    )
      throw Error("Check workspace and unique WhatsApp inbox registration");
    const config = {
      ...channel.inbox,
      firm: id,
      number,
      token: channel.waToken,
      version: channel.version,
      send:
        !!(options.origin || options.transport) &&
        channel.live === true &&
        channel.inbox.send === true,
    };
    numbers.set(number, id);
    tenants.set(id, { config, client: makeWA(config) });
  }
  options.inboxFor = (id) =>
    tenants.get(id)?.config || (legacy.firm === id ? legacy : null);
  let swept = -Infinity;
  function expire() {
    security.prune();
    tx(() => {
      packages.tick();
      erp.expire();
      for (const f of all(
        "SELECT id,plan FROM firms WHERE expires<=?",
        now(),
      )) {
        run("UPDATE firms SET plan='Free',expires=NULL WHERE id=?", f.id);
        audit(f.id, null, f.plan + " access ended · moved to Free");
      }
      run(
        "UPDATE turns SET delivery='Review' WHERE delivery='Sending' AND at<?",
        now() - 1800000,
      );
      ai.tick();
      ops.tick();
      flow.tick();
      bi.tick();
      run("DELETE FROM sessions WHERE expires<=?", now());
      run(
        "DELETE FROM op_records WHERE kind='portalSession38' AND at<=?",
        now() - 43200000,
      );
      run("DELETE FROM invites WHERE expires<=?", now());
    });
    swept = now();
  }
  function enroll(u, b) {
    if (b.invite) {
      const i = one(
        "SELECT * FROM invites WHERE hash=? AND email=? AND expires>?",
        digest(field(b.invite)),
        u.email,
        now(),
      );
      check(i, "Invalid or expired invitation.");
      const f = firm(i.firm);
      check(
        !f.paused && count(i.firm, "members") < f.seats,
        "Workspace paused or seat limit reached.",
        409,
      );
      check(!membership(i.firm, u.id), "Already a member.", 409);
      run("INSERT INTO members VALUES(?,?,'Member')", i.firm, u.id);
      run("DELETE FROM invites WHERE hash=?", i.hash);
      audit(i.firm, u.id, "Team member joined");
      return i.firm;
    }
    check(!b.trial || trialDays > 0, "Trials are currently unavailable.", 409);
    const trial = b.trial === true,
      t = now(),
      ends = t + trialDays * DAY;
    const id = run(
      "INSERT INTO firms(name,created,plan,expires) VALUES(?,?,?,?)",
      field(b.company),
      t,
      trial ? "Growth" : "Free",
      trial ? ends : null,
    ).lastInsertRowid;
    run("INSERT INTO members VALUES(?,?,'Owner')", id, u.id);
    if (trial)
      run("INSERT INTO trial_grants VALUES(?,?,?,?)", id, u.id, t, ends);
    audit(
      id,
      u.id,
      trial
        ? trialDays + "-day Growth trial activated"
        : "Free workspace created",
    );
    return id;
  }
  const firm = (id) => {
    const f = one(
      "SELECT f.*,p.price,p.seats,p.projects,p.leads,p.credits,p.flows FROM firms f JOIN plans p ON p.name=f.plan WHERE f.id=?",
      id,
    );
    if (f) {
      f.features = packages.flags(f);
      f.erpTabs = erpTabs.map((k) => permits(f, k));
    }
    return f;
  };
  const ops = operations({
    db,
    run,
    one,
    all,
    now,
    tx,
    check,
    audit,
    field,
    options,
    firm,
    erp,
  });
  const revenue = revenueEngine({
    firm,
    one,
    all,
    run,
    tx,
    ops,
    bi,
    now,
    check,
    options,
    charge: ai.debit,
  });
  const conversion = conversionEngine({
    options,
    one,
    all,
    firm,
    ops,
    check,
    now,
    tx,
  });
  const social = socialEngine({
    one,
    all,
    run,
    tx,
    firm,
    ops,
    now,
    check,
    options,
    scope: (f) => hub.scope(f, { id: null }, true),
  });
  const hub = growth({
    social,
    ops,
    bi,
    firm,
    all,
    one,
    run,
    check,
    field,
    now,
    tx,
    options,
    charge: ai.debit,
  });
  const performanceAds = performanceEngine({
    one,
    all,
    tx,
    firm,
    ops,
    hub,
    social,
    now,
    check,
    field,
    options,
  });
  const studio = factory({
    one,
    all,
    firm,
    tx,
    ops,
    hub,
    now,
    check,
    audit,
    charge: ai.debit,
    options,
    generate: options.writeCreative || writeCreative,
  });
  const manager = fulfilment({
    one,
    all,
    tx,
    firm,
    ops,
    hub,
    now,
    audit,
    check,
    generate: options.writeCreative || writeCreative,
    charge: ai.debit,
  });
  options.localVoiceTestRuntime = !external && !options.staging && !options.postgres && db instanceof DatabaseSync &&
    process.env.NODE_ENV !== "production" && !["staging", "production"].includes(process.env.CRM_ENV);
  const comm = communication({
    one,
    all,
    run,
    now,
    check,
    field,
    tx,
    options,
    firm,
    ai,
    erp,
    ops,
  });
  const workspaceMail = workspaceEmail({ options, ops, firm, one, all, run, tx, now, audit });
  const flow = workflows({
    workspaceEmail: workspaceMail,
    quotePDF: async (job) => {
      const f = firm(job.firm);
      if (job.event !== "QuoteReady" || !permits(f, "microsite_costsheet"))
        return null;
      const quote = one(
        "SELECT r.ref FROM op_alerts a JOIN op_records r ON r.id=a.record AND r.firm=a.firm AND r.lead=a.lead WHERE a.id=? AND a.firm=? AND a.lead=? AND a.event='QuoteReady' AND r.kind='quote'",
        job.context,
        job.firm,
        job.lead,
      );
      if (!quote) return null;
      const data = ops
        .context(f, { id: null }, true, null)
        .perform({ op: "paper", kind: "quote", ref: quote.ref });
      return deliverable(data);
    },
    canSell: (id, user) =>
      !["Finance", "Read only"].includes(bridge.role(id, user)),
    pageToken: social.pageToken,
    eligible: ops.eligible,
    db,
    all,
    one,
    run,
    tx,
    now,
    firm,
    erp,
    field,
    check,
    audit,
    configs: options.marketing || {},
    transport: options.transport,
  });
  const leadSources = leadIntegrations({ db, one, all, run, tx, now, firm, check, flow, options, audit });
  const crew = workforce({
    db,
    all,
    one,
    run,
    tx,
    now,
    check,
    audit,
    firm,
    flow,
    planner: options.crewPlanner,
  });
  const vendor = vendor33({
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
  });
  function canChangeWhatsAppInbox(id, before, after, revision) {
    const current = tenants.get(id);
    return !!(current?.config.workspaceManaged && current.config.number === before && current.config.revision === revision &&
      numbers.get(before) === id && (!numbers.has(after) || numbers.get(after) === id) &&
      legacy.firm !== id && !options.marketing?.[id]?.inbox && !vendor.verifying(id) &&
      !ops.context(firm(id), { id: null }, true, null).rec("wa33", "inbox")?.active);
  }
  function changeWhatsAppInbox(id, before, revision, config, persist) {
    const checkOwnership = () => check(canChangeWhatsAppInbox(id, before, config.number, revision), "Inbox ownership changed during validation. Refresh before changing sender.", 409);
    checkOwnership();
    const previous = tenants.get(id), oldOwner = numbers.get(before), hadNew = numbers.has(config.number), newOwner = numbers.get(config.number);
    check(!previous.client.busy(), "This inbox is processing a request or delivery. Wait for it to finish before changing sender.", 409);
    const replacement = { config, client: makeWA(config) };
    try {
      tx(() => {
        checkOwnership();
        check(tenants.get(id) === previous && !previous.client.busy(), "The inbox changed or is busy. Refresh and try again.", 409);
        persist();
        numbers.delete(before);
        numbers.set(config.number, id);
        tenants.set(id, replacement);
      });
    } catch (error) {
      // The SQL transaction rolls back the record, queue updates and audit row.
      // Restore the in-memory registry too, including a failed COMMIT.
      tenants.set(id, previous);
      numbers.set(before, oldOwner);
      if (hadNew) numbers.set(config.number, newOwner); else numbers.delete(config.number);
      throw error;
    }
  }
  options.workspaceWA = workspaceWhatsApp({ options, ops, firm, one, all, run, tx, now, check,
    normalize: value => { const digits = String(value || "").replace(/[\s()+-]/g, ""); return digits.length === 10 ? "91" + digits : digits; },
    canChange: canChangeWhatsAppInbox, changeInbox: changeWhatsAppInbox,
    canInstall: (id, number) => (!numbers.has(number) || numbers.get(number) === id) && (!options.inboxFor(id) || options.inboxFor(id).number === number),
    install: (id, config) => { check(!numbers.has(config.number) || numbers.get(config.number) === id, "WhatsApp sender is assigned to another workspace.", 409); numbers.set(config.number, id); tenants.set(id, { config, client: makeWA(config) }); },
  });
  options.qualification = whatsappQualification({ options, ops, firm, one, all, run, tx, now, check });
  const bridge = integrationHub({
    options,
    firm,
    erp,
    one,
    all,
    run,
    now,
    check,
    field,
    ops,
    tx,
    audit,
    deliverable,
  });
  const searchConsole = workspaceSearchConsole({ options, ops, firm, one, now, tx, check });
  const paymentsSetup = paymentSetup({ options, one, all, run, tx, now, audit, check, pay });
  const financeConnections = financeIntegrations({ options, one, all, run, tx, now, firm, ops, pay, bridge, flow,
    workspaceMail, check, audit, deliverable });
  const membership = (f, u) =>
    one("SELECT role FROM members WHERE firm=? AND user=?", f, u);
  const count = (f, k) =>
    one(
      k === "members"
        ? "SELECT count(*) n FROM members WHERE firm=?"
        : "SELECT count(*) n FROM items WHERE firm=? AND kind=?",
      ...[f, ...(k === "members" ? [] : [k])],
    ).n;
  const tourSteps = new Set([
    "done",
    ...globalThis.PillarGuides.filter(
      (g) => !["Access", "Buyer", "Connect", "Review"].includes(g.screen),
    ).map((g) => JSON.stringify([g.screen, g.tab])),
  ]);
  const readTour = (uid, workspace) =>
    one(
      "SELECT step,revision FROM tour_progress WHERE uid=? AND workspace=?",
      uid,
      workspace ?? 0,
    ) || { step: null, revision: 0 };
  if (
    options.postgres &&
    !one("SELECT to_regclass('tour_progress') AS installed").installed
  ) {
    if (!options.signupDelivery?.preview)
      throw Error("Run npm run upgrade20 before starting CRM");
    run(
      "CREATE TABLE IF NOT EXISTS tour_progress(uid BIGINT REFERENCES users,workspace BIGINT NOT NULL,step TEXT NOT NULL,revision BIGINT NOT NULL,updated BIGINT NOT NULL,PRIMARY KEY(uid,workspace));",
    );
  }
  if (
    options.postgres &&
    !one("SELECT to_regclass('voice_preferences') AS installed").installed
  ) {
    if (!options.signupDelivery?.preview)
      throw Error("Run npm run upgrade20 before starting CRM");
    run(
      "CREATE TABLE IF NOT EXISTS voice_preferences(uid BIGINT PRIMARY KEY REFERENCES users,preferences TEXT NOT NULL);",
    );
  }
  const speechRates = new Map();
  const answerHelp = helpAssistant(now, check, options.helpInference);
  const verify = options.sendCode && verification(options.sendCode, now, check);
  if (
    options.signupDelivery &&
    options.postgres &&
    !one("SELECT to_regclass('signup_contacts') AS installed").installed
  ) {
    if (!options.signupDelivery.preview)
      throw Error("Run npm run upgrade20 before enabling registration");
    run(
      "CREATE TABLE IF NOT EXISTS signup_contacts(uid BIGINT PRIMARY KEY REFERENCES users,phone TEXT UNIQUE NOT NULL,verified BIGINT NOT NULL,mode TEXT NOT NULL,ref TEXT UNIQUE NOT NULL,tries BIGINT NOT NULL,due BIGINT NOT NULL,status TEXT NOT NULL)",
    );
  }
  const makeSignup = (send) =>
    send &&
    registration({
      send,
      now,
      check,
      run,
      one,
      product,
      origin: external,
    });
  let signup = makeSignup(options.signupDelivery);
  const sendWelcomes = () =>
    signup?.flush().catch(() => console.error("Welcome queue unavailable"));
  async function auth(action, b, cookie) {
    const partner = action === "partnerlogin";
    if (partner) action = "login";
    const g = action === "googlelogin" ? security.ticket(cookie) : null;
    if (g) check(!g.link);
    const e = g?.uid
        ? one("SELECT email FROM users WHERE id=?", g.uid).email
        : email(g?.email || b.email),
      p = b.password;
    check(
      partner ||
        g?.uid ||
        (typeof p === "string" && p.length >= 12 && p.length <= 128),
      "Use a 12–128 character password.",
      400,
    );
    const old = one("SELECT * FROM users WHERE email=?", e);
    const salt = old?.salt || token(),
      hash = partner || g?.uid ? null : await derive(p, salt);
    if (g) action = g.uid ? "login" : "signup";
    const validLogin =
      old &&
      (partner
        ? !old.admin && security.factor(old.id) && bridge.redeem(old, b, false)
        : g?.uid
          ? g.uid === old.id
          : timingSafeEqual(hash, old.hash));
    if (action === "login" && validLogin && security.factor(old.id) && !b.otp)
      return { factor: true };
    let proof;
    if (action === "signup" && (signup || options.requireSignupVerification)) {
      check(
        signup,
        "Signup verification is temporarily unavailable. Contact the administrator.",
        503,
      );
      check(!old, "Account already exists. Sign in instead.", 409);
      if (!b.invite) field(b.company);
      const engine = signup;
      proof = await engine.verify(e, b, g);
      check(engine === signup, "Signup settings changed. Restart registration.", 409);
      if (proof.challenge) return proof;
    }
    if (
      !proof &&
      verify &&
      !partner &&
      !g &&
      action !== "admin" &&
      !(old && security.factor(old.id))
    ) {
      if (action === "login")
        check(
          old && timingSafeEqual(hash, old.hash),
          "Email or password incorrect.",
          401,
        );
      else check(!old, "Account already exists. Sign in instead.", 409);
      const pending = await verify(action, e, b);
      if (pending) return pending;
    }
    if (action !== "admin") expire();
    const session = tx(() => {
      let u = old,
        f = null;
      if (action === "login") {
        check(validLogin, "Email or password incorrect.", 401);
        security.verify(u, b.otp);
        if (partner) f = bridge.redeem(u, b, true);
        if (g) security.consume(cookie);
        if (!u.admin && !partner)
          f =
            one(
              "SELECT firm FROM members WHERE user=? ORDER BY firm LIMIT 1",
              u.id,
            )?.firm ?? null;
      } else {
        check(
          !one("SELECT id FROM users WHERE email=?", e),
          "Account already exists. Sign in instead.",
          409,
        );
        const id = run(
          "INSERT INTO users(email,salt,hash,admin) VALUES(?,?,?,?)",
          e,
          salt,
          hash,
          action === "admin" ? 1 : 0,
        ).lastInsertRowid;
        if (action === "admin") return;
        u = { id, email: e };
        if (proof) signup.record(id, proof.phone);
        f = enroll(u, b);
        if (g) security.link(cookie, u, null);
      }
      const key = token();
      run(
        "INSERT INTO sessions VALUES(?,?,?,?)",
        digest(key),
        u.id,
        f,
        now() + 12 * 3600000,
      );
      if (partner)
        run(
          "INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,?,?,?,?)",
          f,
          "portalSession38",
          digest(key),
          "{}",
          now(),
        );
      return key;
    });
    if (proof) void sendWelcomes();
    return session;
  }
  function api(
    action,
    key,
    b,
    model = {},
    reauth = null,
    cookie = null,
    nextSession = null,
  ) {
    if (
      action !== "helpdesk" &&
      action !== "tour" &&
      action !== "voiceprefs" &&
      (action !== "state" ||
        now !== Date.now ||
        now() - swept >= 500 ||
        now() < swept ||
        one("SELECT id FROM firms WHERE expires<=? LIMIT 1", now()))
    )
      expire();
    if (!["state", "helpdesk", "tour", "voiceprefs"].includes(action))
      swept = -Infinity;
    return tx(() => {
      const h = digest(key);
      const u = one(
        "SELECT u.id,u.email,u.admin,s.firm FROM sessions s JOIN users u ON u.id=s.user WHERE s.hash=? AND s.expires>?",
        h,
        now(),
      );
      check(u, "Sign in to continue.", 401);
      const id = u.firm;
      const viaPortal = one(
        "SELECT firm FROM op_records WHERE kind='portalSession38' AND ref=? AND firm=?",
        h,
        id,
      );
      if (viaPortal && action !== "logout") {
        check(
          bridge.activeSession(firm(id), u) && security.factor(u.id),
          "Portal sign-in expired.",
          401,
        );
        check(
          !["switch", "join", "googlelink", "security"].includes(action) &&
            !packages.employee(u.id),
          "Sign in directly to manage your account.",
          403,
        );
      }
      const plans = all("SELECT * FROM plans ORDER BY rowid");
      if (action === "logout") {
        run("DELETE FROM sessions WHERE hash=?", h);
        return {};
      }
      const contact =
        signup &&
        one("SELECT phone,mode,status FROM signup_contacts WHERE uid=?", u.id);
      u.security = {
        contact: contact
          ? {
              last4: contact.phone.slice(-4),
              mode: contact.mode,
              welcome: contact.status,
            }
          : null,
        mfa: !!security.factor(u.id),
        available: !!options.mfaKey,
        google: !!options.google,
        linked: security.linked(u.id),
        emailOTP: !!verify,
      };
      if (action === "passkey") {
        check(u.admin, "Platform Super Admin access required.", 403);
        check(model.local === true && model.origin === "http://localhost:" + server.address().port,
          "Open http://localhost:" + server.address().port + "/signup-delivery and sign in to use Windows Hello.", 403);
        const authorize = () => check(one("SELECT u.id FROM users u JOIN sessions s ON s.user=u.id WHERE s.hash=? AND u.id=? AND u.admin=1 AND s.expires>?", h, u.id, now()), "Sign in again as Platform Super Admin.", 401);
        if (b.op === "enroll-options") {
          for (const [uid, rate] of enrollmentRates) if (rate.until <= now()) enrollmentRates.delete(uid);
          for (const [session, guard] of enrollmentGuards) if (guard.until <= now()) enrollmentGuards.delete(session);
          const rate = enrollmentRates.get(u.id) || { count: 0, until: now() + 60000 };
          check(rate.count++ < 5 && enrollmentRates.size < 500, "Wait one minute before retrying Windows Hello setup.", 429);
          enrollmentRates.set(u.id, rate);
          check(typeof b.password === "string" && b.password.length >= 12 && b.password.length <= 128, "Enter your current admin password.", 400);
          const row = one("SELECT salt,hash FROM users WHERE id=?", u.id);
          return async () => {
            authorize();
            check(timingSafeEqual(await derive(b.password, row.salt), row.hash), "Incorrect admin password.", 403);
            authorize();
            tx(() => {
              if (passkeys.state(u.id).hasPasskey) passkeys.consume(h, u.id, b.passkeyProof, { op: "enroll" });
              else if (security.factor(u.id)) security.verify(u, b.otp);
            });
            const factor = security.factor(u.id)?.sealed || null;
            const result = await passkeys.options(h, u, b, model.origin, authorize);
            enrollmentGuards.set(h, { uid: u.id, until: now() + 120000, factor });
            return result;
          };
        }
        if (b.op === "auth-options") {
          const intent = b.intent;
          const paymentActions = ["save", "test", "enable", "disconnect", "recover", "retryEvent", "closeEvent", "refund", "refundStatus"];
          const signupActions = ["save", "save-email", "test", "enroll"];
          const actions = intent?.scope === "paymentsetup" ? paymentActions : !intent?.scope || intent.scope === "signupdelivery" ? signupActions : [];
          check(intent && typeof intent === "object" && !Array.isArray(intent) && actions.includes(intent.op), "Choose a valid Windows Hello action.", 400);
          return () => passkeys.options(h, u, b, model.origin, authorize);
        }
        check(["enroll-finish", "auth-finish"].includes(b.op), "Unknown passkey action.", 400);
        if (b.op === "enroll-finish") {
          const guard = enrollmentGuards.get(h); enrollmentGuards.delete(h);
          check(guard && guard.uid === u.id && guard.until > now() && guard.factor === (security.factor(u.id)?.sealed || null), "Restart Windows Hello setup.", 403);
        }
        return () => passkeys.finish(h, u, b, authorize);
      }
      const employee = !u.admin && !!packages.employee(u.id);
      if (action === "security") {
        check(reauth === u.id, "Confirm your current password.", 403);
        // Rotate only after successful reauthentication. Preserve the database expiry.
        function rotate(result) {
          check(
            nextSession &&
              run(
                "UPDATE sessions SET hash=? WHERE hash=? AND user=?",
                digest(nextSession),
                h,
                u.id,
              ).changes === 1,
            "Session changed. Sign in again.",
            401,
          );
          run(
            "DELETE FROM sessions WHERE user=? AND hash<>?",
            u.id,
            digest(nextSession),
          );
          return result;
        }
        if (b.op === "revoke") {
          security.verify(u, b.otp);
          return rotate({});
        }
        if (b.op === "link") {
          security.verify(u, b.otp);
          security.link(cookie, u, h);
          return rotate({});
        }
        if (b.op === "unlink") {
          security.verify(u, b.otp);
          run("DELETE FROM google_ids WHERE uid=?", u.id);
          return rotate({});
        }
        check(
          !(
            options.requireAdminMFA &&
            (u.admin || employee) &&
            b.op === "disable"
          ),
        );
        const out = security.manage(u, h, b);
        return b.op === "begin" ? out : rotate(out);
      }
      if (options.requireAdminMFA && (u.admin || employee) && !u.security.mfa) {
        check(
          action === "state" || (u.admin && ["signupdelivery","paymentsetup"].includes(action) && b.op === "state"),
          "Set up your authenticator before continuing.",
        );
        if (action === "state") return { u, setup: true };
      }
      if (action === "state") {
        u.tour = readTour(u.id, id);
        u.neuralSpeech = hasKokoro();
        u.indicSpeech = hasIndic();
        u.indicLive = liveInstalled();
        u.voicePrefs = JSON.parse(
          one("SELECT preferences FROM voice_preferences WHERE uid=?", u.id)
            ?.preferences || "null",
        );
      }
      if (action === "voiceprefs") {
        check(
          b.account === u.id && (b.workspace ?? null) === (id ?? null),
          "Refresh your account.",
          409,
        );
        const { listen, mic, rate, automatic, speakers } = b;
        const langs = ["auto", "en", "hi", "hindi"];
        check(
          langs.includes(listen) &&
            langs.includes(mic) &&
            [0.8, 0.95, 1, 1.15, 1.3].includes(rate) &&
            typeof automatic === "boolean" &&
            (b.muted === undefined || typeof b.muted === "boolean") &&
            speakers &&
            langs
              .slice(1)
              .every(
                (k) =>
                  typeof speakers[k] === "string" &&
                  speakers[k].length <= 200 &&
                  !/[\x00-\x1f]/.test(speakers[k]),
              ),
          "Check voice settings.",
          400,
        );
        const prefs = {
          listen,
          mic,
          rate,
          automatic,
          ...(b.muted === true ? { muted: true } : {}),
          speakers: { en: speakers.en, hi: speakers.hi, hindi: speakers.hindi },
        };
        run(
          "INSERT INTO voice_preferences(uid,preferences) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET preferences=excluded.preferences",
          u.id,
          JSON.stringify(prefs),
        );
        return prefs;
      }
      if (action === "tour") {
        check(
          (id ?? null) === (b.workspace ?? null) && b.account === u.id,
          "Account changed. Refresh first.",
          409,
        );
        if (id) check(membership(id, u.id), "Workspace unavailable.", 403);
        const saved = readTour(u.id, id);
        if (b.op === "read") return saved;
        check(
          b.op === "save" &&
            tourSteps.has(b.step) &&
            Number.isSafeInteger(b.revision) &&
            b.revision >= 0,
          "Invalid tour step.",
          400,
        );
        if (saved.step === b.step) return saved;
        if (saved.revision !== b.revision) return { ...saved, conflict: true };
        run(
          "INSERT INTO tour_progress(uid,workspace,step,revision,updated) VALUES(?,?,?,?,?) ON CONFLICT(uid,workspace) DO UPDATE SET step=excluded.step,revision=excluded.revision,updated=excluded.updated",
          u.id,
          id ?? 0,
          b.step,
          saved.revision + 1,
          now(),
        );
        return readTour(u.id, id);
      }
      if (action === "helpdesk") {
        check(
          (id ?? null) === (b.workspace ?? null),
          "Refresh your workspace.",
          409,
        );
        return u.id;
      }
      if (action === "googlelink") return security.start(h);
      if (employee && action === "delivery") return packages.manage(u, b);
      if (employee && action === "state") u.agency = packages.board(u);
      if (action === "paymentsetup") {
        check(u.admin, "Platform Super Admin access required.", 403);
        if (b.op !== "state") {
          if (b.passkeyProof) {
            check(b.scope === "paymentsetup", "Verify this payment action with Windows Hello again.", 403);
            passkeys.consume(h, u.id, b.passkeyProof, b);
          }
          else { check(u.security.mfa, "Set up Windows Hello or an authenticator before managing platform payments.", 403); security.verify(u, b.otp); }
        }
        const authorize = () => check(one("SELECT u.id FROM users u JOIN sessions s ON s.user=u.id WHERE s.hash=? AND u.id=? AND u.admin=1 AND s.expires>?", h, u.id, now()), "Sign in again as Platform Super Admin.", 401);
        const result = paymentsSetup.act(u, b, model.origin, authorize);
        const present = value => ({ ...value, mfa: !!u.security.mfa, ...passkeys.state(u.id) });
        return typeof result === "function" ? async () => present(await result()) : present(result);
      }
      if (action === "signupdelivery") {
        check(u.admin, "Platform Super Admin access required.", 403);
        const state = () => ({ ...signupSettings.state(), mfa: !!u.security.mfa, ...passkeys.state(u.id) });
        if (b.op === "state") return state();
        check(["save", "save-email", "test"].includes(b.op), "Unknown signup delivery action.", 400);
        check(!b.scope || b.scope === "signupdelivery", "Use a Signup Delivery action approval for this screen.", 403);
        if (b.passkeyProof) passkeys.consume(h, u.id, b.passkeyProof, b);
        else {
          check(u.security.mfa, "Set up Windows Hello or an authenticator before changing signup delivery settings.", 403);
          security.verify(u, b.otp);
        }
        if (b.op === "test") {
          const authorize = () => check(one("SELECT u.id FROM users u JOIN sessions s ON s.user=u.id WHERE s.hash=? AND u.id=? AND u.admin=1 AND s.expires>?", h, u.id, now()), "Sign in again as Platform Super Admin.", 401);
          const sendTest = signupSettings.test(b, authorize);
          return async () => { await sendTest(); return state(); };
        }
        check(b.op === "save-email" || !options.staging || b.testOnly === true, "Staging requires approved test phone numbers.", 400);
        const saved = signupSettings.save(b, b.op === "save-email");
        options.signupDelivery = signupSettings.delivery();
        signup = makeSignup(options.signupDelivery);
        features.signupVerification = signup ? "live" : "unavailable";
        audit(null, u.id, "Updated platform signup delivery settings");
        return { ...saved, mfa: !!u.security.mfa, ...passkeys.state(u.id) };
      }
      if (u.admin) {
        if (action === "reconcile") {
          const provider = field(b.provider, 24),
            eventid = field(b.eventid, 180);
          const row = one(
            "SELECT o.firm,e.ref FROM billing_events e JOIN orders o ON o.ref=e.ref AND o.provider=e.provider WHERE e.provider=? AND e.eventid=? AND e.kind='review refund'",
            provider,
            eventid,
          );
          check(
            row &&
              b.confirm === "RECONCILED" &&
              [
                "Partial matched",
                "Subscription matched",
                "No adjustment",
              ].includes(b.outcome),
            "Check the open refund exception.",
            409,
          );
          const evidence = field(b.evidence, 120);
          const ref = digest(JSON.stringify([provider, eventid]));
          run(
            "INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,?,?,?,?)",
            row.firm,
            "refundDecision38",
            ref,
            JSON.stringify({
              actor: u.id,
              provider,
              eventid,
              outcome: b.outcome,
              evidence,
              order: row.ref,
            }),
            now(),
          );
          run(
            "UPDATE billing_events SET kind='resolved refund' WHERE provider=? AND eventid=?",
            provider,
            eventid,
          );
          audit(
            row.firm,
            u.id,
            "Refund review " + b.outcome + " · " + ref.slice(0, 12),
          );
          return {};
        }
        if (action === "staff") return packages.profile(u, b);
        if (action === "delivery") return packages.manage(u, b);
        check(action !== "bi" && action !== "biauth" && action !== "crew");
        if (action === "state")
          return {
            u,
            plans,
            agency: packages.board(),
            review: all(
              "SELECT o.firm,o.provider,o.ref,o.status,o.created FROM orders o WHERE status IN ('Review','Past due') OR (status IN ('Pending','Creating') AND untilms<?) ORDER BY created DESC LIMIT 50",
              now(),
            ),
            exceptions: all(
              "SELECT provider,eventid,kind,at FROM billing_events WHERE kind LIKE 'review %' OR kind='unmatched refund' ORDER BY at DESC LIMIT 50",
            ),
            estimates: all(
              "SELECT firm,quote,updated FROM estimates ORDER BY updated DESC",
            ).map((x) => ({ ...x, quote: JSON.parse(x.quote) })),
            firms: all(
              "SELECT f.*,t.ends trialEnd,(SELECT count(*) FROM members WHERE firm=f.id) seatsUsed FROM firms f LEFT JOIN trial_grants t ON t.firm=f.id ORDER BY f.id DESC",
            ),
            events: all(
              "SELECT firm,msg,at FROM events WHERE actor IN (SELECT id FROM users WHERE admin=1) ORDER BY id DESC LIMIT 30",
            ),
          };
        if (action === "edit") {
          const values = [
            "price",
            "seats",
            "projects",
            "leads",
            "credits",
            "flows",
          ].map((k) => b[k]);
          check(
            plans.some((p) => p.name === b.name) &&
              values.every(
                (v, i) =>
                  Number.isSafeInteger(v) &&
                  v < 10000000 &&
                  v >= (i === 0 && b.name === "Free" ? 0 : 1),
              ) &&
              (b.name !== "Free" || b.price === 0),
            "Check plan limits and price.",
            400,
          );
          run(
            "UPDATE plans SET price=?,seats=?,projects=?,leads=?,credits=?,flows=? WHERE name=?",
            ...values,
            b.name,
          );
          audit(
            null,
            u.id,
            "Updated " + b.name + " catalogue · " + values.join(" / "),
          );
          return {};
        }
        const f = firm(b.id ?? -1);
        check(f, "Unknown company.", 404);
        if (action === "pause") {
          run("UPDATE firms SET paused=? WHERE id=?", b.paused ? 1 : 0, f.id);
          audit(
            f.id,
            u.id,
            b.paused ? "Workspace suspended" : "Workspace restored",
          );
        } else if (action === "assign") {
          check(
            !pay.active(f.id) && !packages.active(f.id),
            "Resolve the existing subscription first.",
            409,
          );
          check(
            plans.some((p) => p.name === b.plan),
            "Invalid plan.",
            400,
          );
          const end = b.plan === "Free" ? null : now() + 30 * DAY;
          run(
            "UPDATE firms SET plan=?,expires=?,requested=NULL WHERE id=?",
            b.plan,
            end,
            f.id,
          );
          audit(
            f.id,
            u.id,
            "Admin assigned " + b.plan + (end ? " for 30 days" : ""),
          );
        } else check(false);
        return {};
      }
      if (action === "join" || action === "switch") {
        if (action === "join") check(b.invite);
        const target = action === "join" ? enroll(u, b) : b.id;
        check(Number.isSafeInteger(target) && membership(target, u.id));
        run("UPDATE sessions SET firm=? WHERE hash=?", target, h);
        return {};
      }
      if (action === "state" && !membership(id, u.id)) {
        return {
          u,
          companies: all(
            "SELECT f.name,f.id FROM firms f JOIN members m ON m.firm=f.id WHERE m.user=?",
            u.id,
          ),
          locked: true,
        };
      }
      const m = membership(id, u.id),
        f = firm(id);
      check(m && f);
      const owner = m.role === "Owner";
      const members = all(
        "SELECT u.email,m.role,m.user FROM members m JOIN users u ON u.id=m.user WHERE m.firm=? ORDER BY m.role DESC,m.user",
        id,
      );
      const roles = new Map(
        all(
          "SELECT ref,body FROM op_records WHERE firm=? AND kind='workspaceAccess'",
          id,
        ).map((r) => [Number(r.ref), JSON.parse(r.body).role]),
      );
      const access = owner ? "Owner" : roles.get(u.id) || "Member",
        managerRole = access === "Sales manager",
        finance = access === "Finance",
        observer = access === "Read only";
      for (const member of members)
        member.access =
          member.role === "Owner"
            ? "Owner"
            : roles.get(member.user) || "Member";
      const locked =
        !!f.paused || members.findIndex((x) => x.user === u.id) >= f.seats;
      const elevated =
        action === "state"
          ? managerRole || finance
          : action === "crm" &&
            ((managerRole &&
              [
                "lead",
                "update",
                "stage",
                "note",
                "visit",
                "visitstatus",
                "hold",
              ].includes(b.op)) ||
              (finance && b.op === "payment"));
      const scope = managerRole
        ? tree(ops.context(f, u, false, null), members.slice(0, f.seats), u.id)
        : null;
      if (scope && action === "crm" && elevated) {
        if (b.op === "lead") b.agent = b.agent || u.id;
        else {
          const lead =
            b.op === "visitstatus"
              ? one(
                  "SELECT lead FROM tours WHERE firm=? AND id=?",
                  id,
                  Number(b.tour),
                )?.lead
              : Number(b.lead);
          check(
            lead &&
              scope.has(
                one(
                  "SELECT agent FROM prospects WHERE firm=? AND id=?",
                  id,
                  lead,
                )?.agent,
              ),
          );
        }
        for (const key of ["agent", "host"])
          if (b[key]) check(scope.has(Number(b[key])));
      }
      const crm = erp.workspace(
        id,
        u,
        owner || elevated,
        members.slice(0, f.seats),
        f,
      );
      if (!locked) crm.repair();
      const advisor = ai.workspace(f, u, owner, members.slice(0, f.seats), crm);
      if (action === "state") {
        const base = {
          u,
          companies: viaPortal
            ? [{ name: f.name, id }]
            : all(
                "SELECT f.name,f.id FROM firms f JOIN members m ON m.firm=f.id WHERE m.user=?",
                u.id,
              ),
          locked,
        };
        if (locked) return base;
        const data = crm.state();
        if (managerRole) {
          if (scope) {
            data.leads = data.leads.filter((p) => scope.has(p.agent));
            const ids = new Set(data.leads.map((p) => p.id));
            for (const k of ["tours", "history"])
              data[k] = data[k].filter((x) => ids.has(x.lead));
            for (const x of data.units)
              if (x.held && !ids.has(x.held)) x.held = -1;
          }
          data.deals = [];
          data.receipts = [];
          data.brokers = data.brokers.map(({ id, name, active }) => ({
            id,
            name,
            active,
          }));
        }
        if (finance) {
          data.tours = [];
          data.history = [];
          data.brokers = [];
          data.leads = data.leads
            .filter((p) => data.deals.some((x) => x.lead === p.id))
            .map(({ id, name }) => ({ id, name }));
        }
        const leadAccess = permits(
          f,
          "lead_aggregator",
          "native_lite_crm",
          "service_ads",
        );
        if (!leadAccess) data.leads = data.history = [];
        if (!permits(f, "native_lite_crm", "geo_checkin", "whatsapp_ai"))
          data.tours = [];
        if (
          !permits(
            f,
            "inventory_clp",
            "microsite_costsheet",
            "eoi_queue",
            "whatsapp_ai",
            "dsa_copilot",
            "cp_portal",
          )
        )
          data.units = [];
        if (
          !permits(
            f,
            "inventory_clp",
            "incentive_split",
            "dsa_copilot",
            "cp_portal",
            "eoi_queue",
          )
        )
          data.deals = [];
        if (!permits(f, "inventory_clp", "incentive_split")) data.receipts = [];
        if (!permits(f, "inventory_clp", "cp_portal", "incentive_split"))
          data.brokers = [];
        return {
          ...base,
          access,
          f,
          plans,
          owner,
          members: scope ? members.filter((m) => scope.has(m.user)) : members,
          billing: owner ? pay.state(id) : null,
          quote: owner
            ? JSON.parse(
                one("SELECT quote FROM estimates WHERE firm=?", id)?.quote ||
                  "null",
              )
            : null,
          trial: one("SELECT * FROM trial_grants WHERE firm=?", id) || null,
          usage: {
            members: members.length,
            projects: count(id, "projects"),
            leads: count(id, "leads"),
          },
          crm: data,
          automation:
            owner && permits(f, "lead_aggregator")
              ? flow.workspace(f, u).state()
              : null,
          sales:
            !finance && !observer && permits(f, "whatsapp_ai")
              ? {
                  ...advisor.state(),
                  connected:
                    wa.enabled(id) || !!tenants.get(id)?.client.enabled(id),
                }
              : { threads: [], turns: [], docs: [], used: 0, connected: false },
          items:
            !leadAccess || finance
              ? data.projects.map((x) => ({ ...x, kind: "projects" }))
              : all(
                  "SELECT * FROM items WHERE firm=? AND kind!='retired' AND (? OR kind='projects' OR id IN (SELECT id FROM prospects WHERE firm=? AND agent=?)) ORDER BY id DESC LIMIT 100",
                  id,
                  Number(owner),
                  id,
                  u.id,
                ),
          events: !owner
            ? []
            : all(
                "SELECT msg,at FROM events WHERE firm=? ORDER BY id DESC LIMIT 15",
                id,
              ),
        };
      }
      check(!locked);
      if (observer || finance)
        check(
          action === "crm" &&
            (b.op === "stock" || (finance && b.op === "payment")),
        );
      enforce(f, action, b, check);
      if (action === "opsdesk") {
        check(
          owner &&
            b.workspace === id &&
            (!options.requireAdminMFA || u.security.mfa || b.op === "state"),
        );
        return desk({
          inline: db instanceof DatabaseSync,
          f,
          d: ops.context(f, u, true, crm),
          b,
          members,
          check,
          one,
          all,
          now,
          field,
        });
      }
      if (action === "finance") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage finance connections.", 403);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state", "Enable the authenticator in Security first.", 403);
        return financeConnections.act(f, u, b);
      }
      if (action === "paymentrecover") {
        check(owner && b.workspace === id && typeof b.ref === "string" &&
          one("SELECT ref FROM orders WHERE ref=? AND firm=?", b.ref, id), "Order unavailable.", 404);
        return () => pay.recover(b.ref, () => check(one("SELECT hash FROM sessions WHERE hash=? AND firm=? AND expires>?", h, id, now()) &&
          one("SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'", id, u.id), "Workspace session changed.", 403), b.remote);
      }
      if (action === "workspaceemail") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage email.", 403);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state",
          "Enable the authenticator in Security first.", 403);
        return workspaceMail.act(id, u, b, () => api("workspaceemail", key, { workspace: id, op: "authorize" }));
      }
      if (action === "workspacesearchconsole") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage Search Console.", 403);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state", "Enable the authenticator in Security first.", 403);
        const trustedOrigin = googleSignInOrigin(external, server.address());
        if (b.op === "connect") check(model.origin === trustedOrigin, "Open " + trustedOrigin + "/integrations to connect Search Console.", 400);
        const result = searchConsole.act(id, u, b, h, trustedOrigin);
        const present = value => ({ ...value, requiresMFA: !!options.requireAdminMFA, mfa: !!u.security.mfa });
        return typeof result === "function" ? async () => present(await result()) : present(result);
      }
      if (action === "workspacecalendar") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage Google Calendar.", 403);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state", "Enable the authenticator in Security first.", 403);
        const result = bridge.calendarAct(id, u, b, h, model.origin);
        const present = value => ({ ...value, requiresMFA: !!options.requireAdminMFA, mfa: !!u.security.mfa });
        return typeof result === "function" ? async () => present(await result()) : present(result);
      }
      if (action === "buyerportalsms") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage Buyer Portal SMS.", 403);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state", "Enable the authenticator in Security first.", 403);
        return { ...ops.buyerSMSAct(id, u, b), requiresMFA: !!options.requireAdminMFA, mfa: !!u.security.mfa };
      }
      if (action === "workspacewa") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage WhatsApp.", 403);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state", "Enable the authenticator in Security first.", 403);
        const result = options.workspaceWA.act(id, u, b, model.origin, () => api("workspacewa", key, { workspace: id, op: "authorize" }, { origin: model.origin }));
        const present = value => ({ ...value, requiresMFA: !!options.requireAdminMFA, mfa: !!u.security.mfa });
        return typeof result === "function" ? async () => present(await result()) : present(result);
      }
      if (action === "localvoice") {
        check(owner && b.workspace === id, "Only the current workspace owner can manage the local Voice test.", 403);
        check(["state", "check"].includes(b.op) || model.local === true, "Open the localhost dashboard to configure local Voice testing.", 403);
        return comm.localVoiceAct(id, u, b);
      }
      if (action === "vendor") {
        check(owner && b.workspace === id);
        return vendor.act(f, u, b, h);
      }
      if (action === "bridge") {
        check(owner && b.workspace === id);
        check(
          !options.requireAdminMFA || u.security.mfa || b.op === "state",
          "Enable the authenticator in Security first.",
          403,
        );
        return bridge.act(f, u, b);
      }
      if (action === "leadsources") {
        check(owner && b.workspace === id);
        check(!options.requireAdminMFA || u.security.mfa || b.op === "state",
          "Enable the authenticator in Security first.", 403);
        return leadSources.act(f, u, b);
      }
      if (action === "intake") {
        check(
          owner &&
            b.workspace === id &&
            permits(f, "native_lite_crm", "lead_aggregator"),
        );
        return intake({
          b,
          check,
          one,
          run,
          now,
          crm,
          context: ops.context(f, u, owner, crm),
          f,
          count,
        });
      }
      if (action === "revenue" || action === "coachfacts") {
        check(b.workspace === id && permits(f, "native_lite_crm"));
        check(action === "coachfacts" ? b.op === "coach" : b.op !== "prepare");
        return revenue.act(
          f,
          u,
          owner,
          action === "coachfacts" ? { ...b, op: "prepare" } : b,
          model,
        );
      }
      if (action === "conversion") {
        check(
          owner &&
            b.workspace === id &&
            permits(f, "native_lite_crm", "lead_aggregator"),
        );
        return conversion.act(f, u, b, crm);
      }
      if (action === "performance") {
        check(owner && b.workspace === id);
        return performanceAds.act(f, u, b);
      }
      if (action === "social") {
        check(owner && b.workspace === id);
        return social.act(f, u, b, h);
      }
      if (action === "factory") {
        check(owner && b.workspace === id);
        return studio.act(f, u, b);
      }
      if (action === "manager" || action === "clientreport") {
        check(owner && b.workspace === id);
        return manager.act(f, u, b, action === "clientreport");
      }
      if (action === "acceptdelivery") {
        check(owner && b.workspace === id);
        return packages.manage(u, { ...b, id }, true);
      }
      if (action === "packagepdf") {
        check(owner && b.workspace === id);
        return packages.receipt(id, field(b.ref));
      }
      if (["trial", "request"].includes(action))
        check(!packages.active(id), "Resolve your module package first.", 409);
      if (
        ["invite", "remove", "trial", "free", "request", "add"].includes(action)
      )
        check(b.workspace === id, "Workspace changed. Reload first.", 409);
      if (action === "ai" || action === "media" || action === "permit") {
        check(b.workspace === id, "Workspace changed. Reload first.", 409);
        if (action === "ai") return advisor.act(b, model);
        if (b.kind === "pdf") check(owner);
        return {};
      }
      if (action === "checkout") {
        check(owner && b.workspace === id);
        return pay.begin(id, u.id, b);
      }
      if (action === "cut") {
        check(
          owner &&
            b.workspace === id &&
            permits(f, "service_video") &&
            f.plan !== "Free",
        );
        return {};
      }
      if (action === "growth") {
        check(b.workspace === id, "Workspace changed.", 409);
        return hub.scope(f, u, owner).act(b);
      }
      if (action === "comm") {
        check(owner && b.workspace === id);
        return comm
          .scope(f, u, members.slice(0, f.seats), crm)
          .act(b, model, flow.workspace(f, u));
      }
      if (action === "erp") {
        check(b.workspace === id, "Workspace changed. Reload.", 409);
        const result = ops.context(f, u, owner, crm).perform(b);
        return b.op === "state" ? filteredERP(f, result) : result;
      }
      if (action === "crew") {
        check(owner && b.workspace === id);
        return crew.action(id, u, b);
      }
      if (action === "bi" || action === "biauth") {
        check(owner && b.workspace === id);

        if (
          ["ask", "explore", "aggregate"].includes(b.op) &&
          typeof b.text === "string" &&
          b.text.length <= 500 &&
          permits(f, "native_lite_crm", "inventory_clp")
        ) {
          const report = crm.state();
          if (!permits(f, "inventory_clp"))
            for (const k of ["units", "deals", "receipts", "brokers"])
              delete report[k];
          if (!permits(f, "native_lite_crm"))
            for (const k of ["leads", "tours"]) delete report[k];
          if (b.op === "aggregate")
            return report39(b.plan, report, members, now());
          if (b.op === "explore" && action === "biauth") return {};
          const plan = b.op === "explore" ? model.plan : parse39(b.text);
          if (b.op === "explore")
            check(
              plan,
              "Private model unavailable. Choose report fields directly.",
              503,
            );
          if (plan)
            return report39(plan, report, members, now(), b.op === "explore");
          const result =
            joined(b.text, report, now()) || analytic(b.text, report, now());
          if (result) return result;
        }
        if (action === "biauth") return {};
        if (
          b.op === "ask" &&
          /workforce|agents? (status|pending|queue|tasks)|which agent|agent team|approval|handoff|kya pending/i.test(
            b.text,
          )
        ) {
          const data = crew.state(id);
          const open = data.summary.filter(
            (x) => x.status === "Open" || x.status === "Review",
          );
          const count = open.reduce((sum, x) => sum + x.n, 0);
          return {
            at: now(),
            topic: "workforce",
            engine: data.engine,
            result:
              (data.enabled ? "Workforce running" : "Workforce paused") +
              " · " +
              count +
              " active items. " +
              data.report +
              ". " +
              data.bots
                .map(
                  (x) =>
                    x.role +
                    " " +
                    (x.enabled
                      ? open
                          .filter((y) => y.role === x.role)
                          .reduce((sum, y) => sum + y.n, 0)
                      : "paused"),
                )
                .join(" · ") +
              ". Open Workforce to review tasks or change priorities.",
          };
        }
        return bi.workspace(id, u).act(b, model);
      }
      if (action === "flow") {
        check(owner && b.workspace === id);
        return flow.workspace(f, u).act(b);
      }
      if (action === "crm") {
        check(b.workspace === id, "Workspace changed. Reload first.", 409);
        return crm.act({ ...b, legacy: false });
      }
      if (action === "add") {
        check(["projects", "leads"].includes(b.kind));
        return crm.act({
          op: b.kind === "projects" ? "project" : "lead",
          name: b.name,
          legacy: true,
        });
      }
      check(owner);
      if (action === "quote") {
        check(b.workspace === id, "Workspace changed. Reload first.", 409);
        const quote = estimate(b, packages.pricing(id), moduleRates);
        run(
          "INSERT OR REPLACE INTO estimates VALUES(?,?,?)",
          id,
          JSON.stringify(quote),
          now(),
        );
        audit(id, u.id, "Updated package estimate");
        return quote;
      }
      if (action === "invite") {
        const e = email(b.email),
          key = token();
        check(
          members.length < f.seats && !members.some((x) => x.email === e),
          "No available seats or already a member.",
          409,
        );
        run(
          "INSERT OR REPLACE INTO invites VALUES(?,?,?,?)",
          digest(key),
          id,
          e,
          now() + DAY,
        );
        audit(id, u.id, "Invitation created");
        return { invite: key };
      }
      if (action === "remove") {
        check(
          run(
            "DELETE FROM members WHERE firm=? AND user=? AND role='Member'",
            id,
            b.user ?? -1,
          ).changes,
        );
        run(
          "UPDATE sessions SET firm=(SELECT min(firm) FROM members WHERE user=?) WHERE user=? AND firm=?",
          b.user,
          b.user,
          id,
        );
        erp
          .workspace(
            id,
            u,
            true,
            members.filter((x) => x.user !== b.user).slice(0, f.seats),
            f,
          )
          .repair();
        bridge.clear(id, b.user);
        audit(id, u.id, "Member access removed");
      } else if (action === "trial") {
        check(trialDays > 0, "Trials are currently unavailable.", 409);
        check(
          f.plan === "Free" &&
            !one(
              "SELECT firm FROM trial_grants WHERE firm=? OR owner=?",
              id,
              u.id,
            ),
          "Trial already used.",
          409,
        );
        const t = now(),
          end = t + trialDays * DAY;
        run("INSERT INTO trial_grants VALUES(?,?,?,?)", id, u.id, t, end);
        run(
          "UPDATE firms SET plan='Growth',expires=?,requested=NULL WHERE id=?",
          end,
          id,
        );
        audit(id, u.id, trialDays + "-day Growth trial activated");
      } else if (action === "request") {
        check(plans.some((p) => p.name === b.plan && p.price > 0));
        run("UPDATE firms SET requested=? WHERE id=?", b.plan, id);
        audit(id, u.id, b.plan + " access requested");
      } else if (action === "free") {
        check(
          !pay.active(id) && !packages.active(id),
          "Manage the existing subscription first.",
          409,
        );
        run(
          "UPDATE firms SET plan='Free',expires=NULL,requested=NULL WHERE id=?",
          id,
        );
        audit(id, u.id, "Owner switched to Free");
      } else check(false);
      return {};
    });
  }
  const files = {
    "/configure": ["index.html", "text/html"],
    "/growth-hub": ["index.html", "text/html"],
    "/growth.js": ["growth.js", "text/javascript"],
    "/growth.css": ["growth.css", "text/css"],
    "/review": ["review.html", "text/html"],
    "/communication.js": ["communication.js", "text/javascript"],
    "/communication.css": ["communication.css", "text/css"],
    "/estimate.js": ["estimate.js", "text/javascript"],
    "/revenue": ["index.html", "text/html"],
    "/revenue.js": ["revenue.js", "text/javascript"],
    "/conversion": ["index.html", "text/html"],
    "/conversion.js": ["conversion.js", "text/javascript"],
    "/performance": ["index.html", "text/html"],
    "/performance.js": ["performance.js", "text/javascript"],
    "/social": ["index.html", "text/html"],
    "/social.js": ["social.js", "text/javascript"],
    "/factory.js": ["factory.js", "text/javascript"],
    "/factory": ["index.html", "text/html"],
    "/manager.js": ["manager.js", "text/javascript"],
    "/configure.js": ["configure.js", "text/javascript"],
    "/192.png": ["192.png", "image/png"],
    "/512.png": ["512.png", "image/png"],
    "/sw.js": ["sw.js", "text/javascript"],
    "/app.webmanifest": ["app.webmanifest", "application/manifest+json"],
    "/": ["index.html", "text/html"],
    "/crew.js": ["crew.js", "text/javascript"],
    "/crew.css": ["crew.css", "text/css"],
    "/owner.js": ["owner.js", "text/javascript"],
    "/owner.css": ["owner.css", "text/css"],
    "/flow.js": ["flow.js", "text/javascript"],
    "/flow.css": ["flow.css", "text/css"],
    "/sales.js": ["sales.js", "text/javascript"],
    "/sales.css": ["sales.css", "text/css"],
    "/crm.js": ["crm.js", "text/javascript"],
    "/crm.css": ["crm.css", "text/css"],
    "/ops.js": ["ops.js", "text/javascript"],
    "/ops.css": ["ops.css", "text/css"],
    "/portal.js": ["portal.js", "text/javascript"],
    "/jsqr.js": ["../node_modules/jsqr/dist/jsQR.js", "text/javascript"],
    "/account.js": ["account.js", "text/javascript"],
    "/platform-passkeys.js": ["platform-passkeys.js", "text/javascript"],
    "/embedded": ["embedded.html", "text/html"],
    "/embedded.js": ["embedded.js", "text/javascript"],
    "/vendor33.js": ["vendor33.js", "text/javascript"],
    "/integrations.js": ["integrations.js", "text/javascript"],
    "/finance-integrations.js": ["finance-integrations.js", "text/javascript"],
    "/lead-integrations.js": ["lead-integrations.js", "text/javascript"],
    "/workspace-email.js": ["workspace-email.js", "text/javascript"],
    "/workspace-calendar.js": ["workspace-calendar.js", "text/javascript"],
    "/workspace-search-console.js": ["workspace-search-console.js", "text/javascript"],
    "/buyer-sms.js": ["buyer-sms.js", "text/javascript"],
    "/workspace-whatsapp.js": ["workspace-whatsapp.js", "text/javascript"],
    "/local-voice.js": ["local-voice.js", "text/javascript"],
    "/integrations": ["index.html", "text/html"],
    "/payment-setup": ["index.html", "text/html"],
    "/communication": ["index.html", "text/html"],
    "/signup-delivery": ["index.html", "text/html"],
    "/help.js": ["help.js", "text/javascript"],
    "/help-content.js": ["help-content.js", "text/javascript"],
    "/help.css": ["help.css", "text/css"],
    "/voice.js": ["voice.js", "text/javascript"],
    "/ui.js": ["ui.js", "text/javascript"],
    "/style.css": ["style.css", "text/css"],
  };
  const attempts = new Map();
  const server = createServer(async (req, res) => {
    try {
      const readCookie = (name) => {
        const matches = (req.headers.cookie || "")
          .split(";")
          .map((pair) => pair.trim())
          .filter((pair) => pair.startsWith(name + "="));
        if (matches.length !== 1) return "";
        const v = matches[0].slice(name.length + 1);
        return /^[a-f0-9]{64}$/.test(v) ? v : "";
      };
      const localHost = "localhost:" + server.address().port;
      const origin = external || "http://" + (req.headers.host === localHost ? localHost : "127.0.0.1:" + server.address().port);
      const host = new URL(origin).host;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      );
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader(
        "Permissions-Policy",
        "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=()",
      );
      if (external) {
        check(req.headers.host === host);
        res.setHeader("Strict-Transport-Security", "max-age=31536000");
      }
      const path = req.url.split("?")[0];
      const oauthCookie = readCookie("pillar_oauth");
      const setOAuth = (c) =>
        res.setHeader(
          "Set-Cookie",
          "pillar_oauth=" +
            c +
            "; Path=/; HttpOnly; SameSite=Lax; Max-Age=300" +
            secure,
        );
      if (path === "/oauth/search-console") {
        const trustedOrigin = googleSignInOrigin(external, server.address());
        check(req.method === "GET" && trustedOrigin && req.headers.host === new URL(trustedOrigin).host);
        let result = "search-console-error";
        try {
          await searchConsole.callback(readCookie("pillar_search_console"), new URL(req.url, trustedOrigin).searchParams, trustedOrigin);
          result = "google-search-console";
        } catch {}
        res.writeHead(303, { Location: "/integrations#" + result,
          "Set-Cookie": "pillar_search_console=; Path=/oauth/search-console; HttpOnly; SameSite=Lax; Max-Age=0" + secure });
        return res.end();
      }
      if (path === "/oauth/calendar") {
        check(req.method === "GET" && req.headers.host === host);
        let result = "calendar-error";
        try {
          await bridge.calendarCallback(readCookie("pillar_calendar"), new URL(req.url, origin).searchParams, origin);
          result = "calendar-connected";
        } catch {}
        res.writeHead(303, { Location: "/integrations#" + result,
          "Set-Cookie": "pillar_calendar=; Path=/oauth/calendar; HttpOnly; SameSite=Lax; Max-Age=0" + secure });
        return res.end();
      }
      if (
        path === "/readyz" &&
        req.method === "GET" &&
        req.headers.host === host
      ) {
        try {
          check(one("SELECT name FROM plans WHERE name='Free'"));
          res.writeHead(200);
          return res.end("ready");
        } catch {
          res.writeHead(503);
          return res.end("unavailable");
        }
      }
      if (/^\/social-media\/[a-f0-9]{64}$/.test(path))
        return social.serve(req, res, path.split("/")[2]);
      if (/^\/oauth\/social\/(meta|youtube|googleads)$/.test(path)) {
        check(req.method === "GET" && req.headers.host === host);
        const cookie = req.headers.cookie?.match(
          /(?:^|; *)social_oauth=([a-f0-9]{64})(?:;|$)/,
        )?.[1];
        let result = "connection-error";
        try {
          await social.callback(
            path.split("/")[3],
            cookie,
            new URL(req.url, origin).searchParams,
          );
          result = "connected";
        } catch {}
        res.writeHead(303, {
          Location: "/social#" + result,
          "Set-Cookie":
            "social_oauth=; Path=/oauth/social; HttpOnly; SameSite=Lax; Secure; Max-Age=0",
        });
        return res.end();
      }
      if (path === "/oauth/google") {
        const googleOrigin = googleSignInOrigin(external, server.address());
        check(req.method === "GET" && googleOrigin && req.headers.host === new URL(googleOrigin).host);
        try {
          const c = await security.callback(
            oauthCookie,
            new URL(req.url, googleOrigin).searchParams,
          );
          setOAuth(c);
          res.writeHead(303, { Location: "/#google" });
        } catch {
          res.writeHead(303, { Location: "/#google-error" });
        }
        return res.end();
      }
      if (path.startsWith("/voice/")) return await comm.hook(req, res);
      if (path === "/billing/stripe" || path === "/billing/razorpay")
        return await pay.hook(path.split("/")[2], req, res);
      if (path.startsWith("/lead-hooks/")) {
        const match = path.match(/^\/lead-hooks\/(meta|google)(?:\/([a-f0-9-]{36}))?$/);
        check(match && (match[1] === "meta" || match[2]), "Webhook unavailable.", 404);
        return await leadSources.hook(req, res, match[1], match[2]);
      }
      if (path.startsWith("/finance-hooks/")) {
        const match = path.match(/^\/finance-hooks\/([1-9]\d{0,12})\/custom$/);
        check(match && req.headers.host === host, "Feed unavailable.", 404);
        return await financeConnections.hook(req, res, Number(match[1]));
      }
      if (path === "/ads/google" || path === "/ads/meta")
        return await flow.hook(req, res, path);
      if (/^\/whatsapp\/[1-9]\d*$/.test(path)) {
        const client = tenants.get(Number(path.split("/")[2]))?.client;
        if (
          !client &&
          req.method === "GET" &&
          vendor.verifying(Number(path.split("/")[2]))
        ) {
          const q = new URL(req.url, origin).searchParams;
          check(
            q.get("hub.mode") === "subscribe" &&
              q.get("hub.verify_token") === options.vendors.meta.verify,
          );
          return res.end(q.get("hub.challenge") || "");
        }
        check(client, "Inbox unavailable.", 404);
        return await client.webhook(req, res);
      }
      if (path.startsWith("/bridge/")) {
        check(req.headers.host === host);
        return await bridge.receive(req, res, path);
      }
      if (req.url.split("?")[0] === "/whatsapp")
        return await (tenants.get(legacy.firm)?.client || wa).webhook(req, res);
      check(req.headers.host === host);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data:; media-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (req.method === "GET" && path === "/embedded") {
        check(vendor.metaReady, "Configure the Meta app first.", 404);
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self' https://connect.facebook.net; connect-src 'self' https://*.facebook.com https://*.facebook.net; frame-src https://*.facebook.com; img-src 'self' data: https://*.facebook.com https://*.facebook.net; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        );
      }
      if (req.method === "GET" && path === "/sitemap.xml") {
        res.setHeader("Content-Type", "application/xml");
        return res.end(hub.sitemap(origin));
      }
      if (req.method === "GET" && /^\/p\/[a-z0-9-]+$/.test(path)) {
        const page = await ops.guest({ op: "page", slug: path.slice(3) });
        const nonce = token();
        const listing = JSON.stringify({
          "@context": "https://schema.org",
          "@type": "RealEstateListing",
          name: page.name,
          description: page.summary,
          identifier: page.rera,
        }).replaceAll("<", "\\u003c");
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self' 'nonce-" +
            nonce +
            "'; style-src 'self' 'nonce-" +
            nonce +
            "'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        );
        return res.end(
          readFileSync(new URL("./public/portal.html", import.meta.url), "utf8")
            .replace("</body>", () => hub.faq(path.slice(3)) + "</body>")
            .replace(
              "<!--metadata-->",
              () =>
                hub.metadata(path.slice(3), origin) +
                '<style nonce="' +
                nonce +
                '">body{--brand:' +
                page.color +
                '}</style><script type="application/ld+json" nonce="' +
                nonce +
                '">' +
                listing +
                "</script>",
            ),
        );
      }
      if (req.method === "GET" && Object.hasOwn(files, req.url)) {
        const [file, type] = files[req.url];
        res.setHeader(
          "Content-Type",
          type.startsWith("image") ? type : type + "; charset=utf-8",
        );
        const asset = readFileSync(
          new URL("./public/" + file, import.meta.url),
        );
        if (file === "app.webmanifest")
          return res.end(
            JSON.stringify({
              ...JSON.parse(asset.toString()),
              short_name: product,
              name: product + " Real Estate CRM",
            }),
          );
        if (file === "index.html") {
          const html = asset
            .toString()
            .replace(
              "<title>Pillar",
              () =>
                "<title>" +
                (options.staging ? "Staging · " : "") +
                product.replaceAll("&", "&amp;"),
            );
          if (!options.staging) return res.end(html);
          res.setHeader("X-Robots-Tag", "noindex, nofollow");
          return res.end(
            html.replace(
              "<body>",
              '<body><div class="staging-notice">STAGING · Test data only</div>',
            ),
          );
        }
        return res.end(asset);
      }
      check(
        req.method === "POST" &&
          req.headers.origin === origin &&
          req.headers["content-type"] === "application/json" &&
          /^\/api\/[a-z]+$/.test(req.url),
      );
      let raw = "",
        bytes = 0;
      req.setEncoding("utf8");
      for await (const chunk of req) {
        bytes += Buffer.byteLength(chunk);
        raw += chunk;
        check(
          bytes <
            ([
              "/api/cut",
              "/api/media",
              "/api/erp",
              "/api/portal",
              "/api/workspacewa",
              "/api/comm",
              "/api/growth",
              "/api/review",
            ].includes(req.url)
              ? 11200000
              : req.url === "/api/helpvoice"
                ? 2800000
                : ["/api/flow", "/api/intake", "/api/leadsources"].includes(req.url)
                  ? 120000
                  : req.url === "/api/ai"
                    ? 400000
                    : 8192),
          "Request too large.",
          413,
        );
      }
      let b;
      try {
        b = JSON.parse(raw);
      } catch {}
      check(
        b && typeof b === "object" && !Array.isArray(b),
        "Invalid request.",
        400,
      );
      const action = req.url.slice(5),
        key = readCookie("sid");
      res.setHeader("Content-Type", "application/json");
      if (action === "logout")
        res.setHeader(
          "Set-Cookie",
          "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" + secure,
        );
      if (["vendor", "workspaceemail", "workspacecalendar", "workspacesearchconsole", "buyerportalsms", "workspacewa", "localvoice", "passkey", "signupdelivery", "paymentsetup", "finance", "paymentrecover"].includes(action)) {
        const result = api(action, key, b, { origin, local: !external && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) });
        const value = typeof result === "function" ? await result() : result;
        if (action === "workspacesearchconsole" && value.oauthCookie) {
          res.setHeader("Set-Cookie", "pillar_search_console=" + value.oauthCookie + "; Path=/oauth/search-console; HttpOnly; SameSite=Lax; Max-Age=300" + secure);
          delete value.oauthCookie;
        }
        if (action === "workspacecalendar" && value.oauthCookie) {
          res.setHeader("Set-Cookie", "pillar_calendar=" + value.oauthCookie + "; Path=/oauth/calendar; HttpOnly; SameSite=Lax; Max-Age=300" + secure);
          delete value.oauthCookie;
        }
        return res.end(JSON.stringify(await deliverable(value)));
      }
      check(action !== "coachfacts", "Unknown action.", 404);
      if (
        action === "bridge" ||
        action === "packagepdf" ||
        action === "clientreport"
      )
        return res.end(JSON.stringify(await deliverable(api(action, key, b))));
      if (action === "review")
        return res.end(JSON.stringify(tx(() => hub.review(b))));
      if (action === "growth" && b.op === "generate") {
        const facts = api(action, key, b);
        return res.end(
          JSON.stringify(await (options.writeCreative || writeCreative)(facts)),
        );
      }
      if (action === "portal" || action === "erp") {
        const out = action === "erp" ? api(action, key, b) : await ops.guest(b, { address: req.socket.remoteAddress });
        return res.end(JSON.stringify(await deliverable(await out)));
      }
      if (action === "features") return res.end(JSON.stringify({ ...features, partner: features.partner || financeConnections.partnerReady() }));
      if (action === "googlestart" || action === "googlelink") {
        const googleOrigin = googleSignInOrigin(external, server.address());
        check(googleOrigin && origin === googleOrigin,
          "Open " + (googleOrigin || "the trusted local Pillar address") + " and sign in there before connecting Google.", 403);
        const result =
          action === "googlelink" ? api(action, key, b) : security.start(null);
        setOAuth(result.cookie);
        return res.end(JSON.stringify({ url: result.url }));
      }
      if (action === "googleinfo") {
        const g = security.ticket(oauthCookie);
        return res.end(
          JSON.stringify({
            email: g.email,
            link: !!g.link,
            existing: !!g.uid,
            conflict:
              !g.uid &&
              !g.link &&
              !!one("SELECT id FROM users WHERE email=?", g.email),
          }),
        );
      }
      const authenticate = [
        "signup",
        "login",
        "googlelogin",
        "partnerlogin",
      ].includes(action);
      if (authenticate || action === "security") {
        const minute = now() - 60000;
        for (const [k, v] of attempts)
          if (v.at(-1) <= minute) attempts.delete(k);
        const current =
          action === "security"
            ? one(
                "SELECT u.*,s.expires AS session_end FROM users u JOIN sessions s ON u.id=s.user WHERE s.hash=? AND s.expires>?",
                digest(key),
                now(),
              )
            : null;
        if (action === "security") check(current, "Sign in first.", 401);
        const account = digest(
          current?.email ||
            (action === "googlelogin"
              ? security.ticket(oauthCookie).email
              : email(b.email)),
        );
        const recent = (attempts.get(account) || []).filter((t) => t > minute);
        check(
          recent.length < 8 && (attempts.has(account) || attempts.size < 500),
          "Please wait a minute.",
          429,
        );
        attempts.set(account, [...recent, now()]);
        if (current) {
          if (b.op !== "confirm")
            check(
              typeof b.password === "string" &&
                b.password.length <= 128 &&
                timingSafeEqual(
                  await derive(b.password, current.salt),
                  current.hash,
                ),
              "Incorrect password.",
            );
          const nextSession = b.op === "begin" ? null : token();
          const result = api(
            action,
            key,
            b,
            {},
            current.id,
            oauthCookie,
            nextSession,
          );
          if (nextSession)
            res.setHeader(
              "Set-Cookie",
              "sid=" +
                nextSession +
                "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
                Math.max(0, Math.floor((current.session_end - now()) / 1000)) +
                secure,
            );
          if (result.uri) {
            result.qr = await security.qr(result.uri);
            delete result.uri;
          }
          return res.end(JSON.stringify(result));
        }
        const sid = await auth(action, b, oauthCookie);
        if (sid.challenge || sid.factor) return res.end(JSON.stringify(sid));
        res.setHeader(
          "Set-Cookie",
          "sid=" +
            sid +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200" +
            secure,
        );
        return res.end("{}");
      }
      if (action === "speak") {
        const uid = api("helpdesk", key, b);
        check(b.account === uid, "Account changed. Refresh first.", 409);
        const cancel = new AbortController();
        res.once("close", () => {
          if (!res.writableEnded) cancel.abort();
        });
        const result = await narrate(uid, b, cancel.signal);
        check(api("helpdesk", key, b) === uid, "Session changed.", 409);
        return res.end(JSON.stringify(result));
      }
      if (action === "helpvoice") {
        const uid = api("helpdesk", key, b);
        check(b.account === uid, "Account changed. Refresh first.", 409);
        check(
          typeof b.bytes === "string" &&
            b.bytes.length > 0 &&
            b.bytes.length % 4 === 0 &&
            /^[A-Za-z0-9+/]+={0,2}$/.test(b.bytes),
          "Invalid voice recording.",
          400,
        );
        const ts = now();
        for (const [key, r] of speechRates)
          if (r.until <= ts) speechRates.delete(key);
        const limit = speechRates.get(uid) || { count: 0, until: ts + 60000 };
        check(
          limit.count < 6 && speechRates.size < 2000,
          "Please wait a minute before recording again.",
          429,
        );
        limit.count++;
        speechRates.set(uid, limit);
        const audio = Buffer.from(b.bytes, "base64");
        const language = ["en", "hi", "hindi"].includes(b.language)
          ? b.language
          : "auto";
        const text = await (options.transcribe || extract)(
          "helpvoice",
          audio,
          language,
        );
        check(api("helpdesk", key, b) === uid, "Session changed.", 409);
        check(
          typeof text === "string" && text.trim() && text.length <= 400,
          "Please ask a shorter question (400 characters maximum).",
          422,
        );
        return res.end(JSON.stringify({ text: text.trim() }));
      }
      if (action === "helpdesk") {
        const uid = api(action, key, b);
        const reply = await answerHelp(uid, b);
        check(api(action, key, b) === uid, "Session changed.", 409);
        return res.end(JSON.stringify(reply));
      }
      if (action === "checkout") {
        const order = api(action, key, b);
        const result = await pay.checkout(order, b.op);
        return res.end(JSON.stringify(result));
      }
      let model = {};
      if (action === "comm" && b.op === "record") {
        api(action, key, { ...b, op: "inspect" });
        check(b.consent === true && typeof b.bytes === "string");
        model.transcript = await (options.transcribe || extract)(
          "call",
          Buffer.from(b.bytes, "base64"),
        );
        model.intent = (
          await understand(model.transcript.slice(0, 3000))
        ).intent;
      }
      if (action === "comm" && b.op === "turn") {
        api(action, key, { ...b, op: "inspectTurn" });
        model = await understand(field(b.text, 1800));
      }
      if (action === "cut") {
        api(action, key, b);
        const bytes = await cut38(b, check);
        api(action, key, b);
        return res.end(JSON.stringify({ bytes }));
      }
      if (action === "media") {
        api(action, key, b);
        check(["pdf", "voice"].includes(b.kind) && typeof b.bytes === "string");
        const text = await extract(
          b.kind,
          Buffer.from(b.bytes, "base64"),
          ["hi", "hindi", "en"].includes(b.language) ? b.language : "auto",
        );
        api(action, key, b);
        return res.end(JSON.stringify({ text }));
      }
      if (action === "revenue" && b.op === "coach") {
        const facts = api("coachfacts", key, b);
        model = await (options.revenueCoach || localCoach)(facts);
      }
      if (action === "ai" && b.op === "message") {
        api("permit", key, b);
        model = await understand(field(b.text, 2000));
      }
      if (action === "bi" && b.op === "explore") {
        api("biauth", key, b);
        model = {
          plan: await (options.propose39 || propose39)(field(b.text, 500)),
        };
      }
      if (action === "bi" && b.op === "ask") {
        const known = api("biauth", key, b);
        if (known.result) return res.end(JSON.stringify(known));
        model = await (options.routeQuestion || routeQuestion)(
          field(b.text, 500),
        );
      }
      const data = api(action, key, b, model);
      if (action === "social" && data.cookie) {
        res.setHeader(
          "Set-Cookie",
          "social_oauth=" +
            data.cookie +
            "; Path=/oauth/social; HttpOnly; SameSite=Lax; Secure; Max-Age=300",
        );
        delete data.cookie;
      }
      if (
        action === "crew" &&
        data.enabled &&
        ["run", "power", "focus", "configure"].includes(b.op)
      ) {
        crew
          .cycle(b.workspace)
          .catch(() => console.error("Workforce cycle failed"));
      }
      if (action === "logout")
        res.setHeader(
          "Set-Cookie",
          "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" + secure,
        );
      res.end(JSON.stringify(data));
    } catch (e) {
      if (!e.status) console.error(e.code || e.name);
      res.writeHead(e.status || 500, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: e.status ? e.message : "Unable to complete request.",
          ...(req.url === "/api/workspaceemail" && ["sender", "apiKey", "appPassword", "testInbox", "action"].includes(e.emailField) ? { field: e.emailField } : {}),
          ...(req.url === "/api/portal" && ["name", "phone", "budget"].includes(e.enquiryField) ? { field: e.enquiryField } : {}),
          ...(req.url === "/api/workspacesearchconsole" && ["clientId", "clientSecret", "property", "startDate", "endDate", "action"].includes(e.searchConsoleField) ? { field: e.searchConsoleField } : {}),
          ...(req.url === "/api/workspacecalendar" && ["clientId", "clientSecret", "calendarId", "action"].includes(e.calendarField) ? { field: e.calendarField } : {}),
          ...(req.url === "/api/buyerportalsms" && ["accountSid", "authToken", "sender", "allowedPhones", "action"].includes(e.buyerSMSField) ? { field: e.buyerSMSField } : {}),
          ...(req.url === "/api/workspacewa" && ["number", "waba", "version", "language", "otpTemplate", "brochureTemplate", "token", "secret", "verify", "allowedPhones", "action"].includes(e.workspaceWAField) ? { field: e.workspaceWAField } : {}),
          ...(req.url === "/api/localvoice" && ["accountSid", "authToken", "from", "recipient", "callbackOrigin", "action"].includes(e.localVoiceField) ? { field: e.localVoiceField } : {}),
          ...(req.url === "/api/portal" && ["phone", "code", "action"].includes(e.portalField) ? { field: e.portalField } : {}),
          ...(req.url === "/api/portal" && Number.isInteger(e.retryAfter) && e.retryAfter > 0 && e.retryAfter <= 3600 ? { retryAfter: e.retryAfter } : {}),
          ...(req.url === "/api/signupdelivery" && typeof e.signupField === "string" ? { field: e.signupField } : {}),
        }),
      );
    }
  });
  server.headersTimeout = 15000;
  server.requestTimeout = 60000;
  server.maxRequestsPerSocket = 500;
  let voiceCallbackServer;
  if (comm.localVoiceRuntime) server.on("listening", () => {
    const address = server.address();
    if (!address || typeof address === "string" || !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address.address) || address.port >= 65535) {
      comm.voiceGateway({ ready: false, error: "The CRM must be bound to loopback for local Voice testing." });
      return;
    }
    const port = address.port + 1;
    comm.voiceGateway({ port, ready: false, error: "Voice callback listener is starting." });
    voiceCallbackServer = createServer(async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
      res.setHeader("X-Content-Type-Options", "nosniff");
      // This listener has no dashboard, login, static assets or application API.
      if (req.method !== "POST" || !/^\/voice\/[a-f0-9-]{36}\/(answer|status|\d{1,2})$/.test(req.url.split("?")[0])) {
        res.writeHead(404); res.end("Voice callback route unavailable."); return;
      }
      try { await comm.hook(req, res, true); }
      catch {
        if (!res.headersSent) res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Voice callback rejected. Check the exact public callback URL and signed request.");
      }
    });
    voiceCallbackServer.headersTimeout = 10000;
    voiceCallbackServer.requestTimeout = 30000;
    voiceCallbackServer.maxRequestsPerSocket = 100;
    voiceCallbackServer.on("error", error => comm.voiceGateway({ ready: false,
      error: error.code === "EADDRINUSE" ? "Voice callback port " + port + " is in use. Close that local service and restart Pillar." : "Voice callback listener could not start. Restart Pillar and check its local port." }));
    voiceCallbackServer.listen(port, "127.0.0.1", () => {
      comm.voiceGateway({ ready: true, error: "" });
      voiceCallbackServer.unref();
    });
  });
  const workforceClock = setInterval(
    () => crew.tick().catch(() => console.error("Workforce scheduler failed")),
    10000,
  );
  workforceClock.unref();
  function scheduled(fn) {
    try {
      fn();
    } catch (e) {
      console.error("Scheduled transaction failed", e.code || e.name);
    }
  }
  const jobs = setInterval(() => {
    if (!options.manualQualification) options.qualification.tick().catch(() => console.error("WhatsApp qualification worker failed"));
    scheduled(() => pay.tick());
    if (!options.manualFinance) financeConnections.tick().catch(() => console.error("Finance integration worker failed"));
    if (!options.manualLeadSources)
      leadSources.tick().catch(() => console.error("Lead integration worker failed"));
    scheduled(() => tx(() => flow.tick()));
    if (!options.manualFactory)
      studio.tick().catch(() => console.error("Factory worker error"));
    hub.tick().catch(() => console.error("Growth scheduler failed"));
    comm.tick().catch(() => console.error("Voice worker failed"));
    flow.dispatch().catch(() => console.error("Marketing worker error"));
  }, 2500);
  jobs.unref();
  const production = setInterval(() => {
    void sendWelcomes();
    if (!options.manualBridge)
      bridge.tick().catch(() => console.error("Integration worker failed"));
    if (!options.manualRevenue)
      revenue.tick().catch(() => console.error("Revenue report worker failed"));
    if (!options.manualConversion)
      conversion.tick().catch(() => console.error("Conversion worker failed"));
    if (!options.manualSocial)
      social
        .tick()
        .then(() =>
          options.manualPerformance ? undefined : performanceAds.tick(),
        )
        .catch(() => console.error("Social sync failed"));
    manager.tick().catch(() => console.error("Agency production failed"));
  }, 15000);
  production.unref();
  const timer = setInterval(() => scheduled(expire), 60000);
  timer.unref();
  const pump = setInterval(() => {
    for (const client of [wa, ...Array.from(tenants.values(), (v) => v.client)])
      client.dispatch().catch(() => console.error("Delivery worker error"));
  }, 3000);
  pump.unref();
  server.on("close", () => {
    financeConnections.close();
    leadSources.close();
    clearInterval(production);
    studio.close();
    manager.close();
    crew.close();
    clearInterval(workforceClock);
    clearInterval(timer);
    clearInterval(jobs);
    clearInterval(pump);
    if (voiceCallbackServer?.listening) voiceCallbackServer.close(() => db.close());
    else db.close();
  });
  return {
    server,
    welcomeTick: sendWelcomes,
    ensureDb: () => one("SELECT 1"),
    workforceTick: crew.tick,
    voiceTick: comm.tick,
    growthTick: hub.tick,
    socialTick: social.tick,
    performanceTick: performanceAds.tick,
    conversionTick: conversion.tick,
    bridgeTick: bridge.tick,
    qualificationTick: options.qualification.tick,
    financeTick: financeConnections.tick,
    billingTick: pay.tick,
    leadSourcesTick: leadSources.tick,
    waTick: () =>
      Promise.all([...tenants.values()].map((x) => x.client.dispatch())),
    revenueTick: revenue.tick,
    managerTick: manager.tick,
    factoryTick: studio.tick,
    createAdmin: (email, password) => auth("admin", { email, password }),
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const dir = fileURLToPath(new URL("./.private/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  if (process.env.CRM_ORIGIN && process.argv[2] !== "admin") {
    try {
      preflight(process.env, dir);
    } catch (e) {
      throw Error(
        e.message.startsWith("Check hosted")
          ? e.message
          : "Check hosted configuration before startup",
      );
    }
  }
  const postgresConfig = pgSettings(
    process.env.CRM_PG_FILE || dir + "postgres.json",
  );
  if (!postgresConfig && existsSync(dir + "pg19/PG_VERSION"))
    throw Error(
      "PostgreSQL settings missing. Refusing to reopen legacy SQLite.",
    );
  const mfaPath = process.env.CRM_MFA_FILE || dir + "mfa.key";
  // Bootstrap only a fresh local key. Never replace an existing key or generate
  // a replacement for encrypted authenticator records whose key has been lost.
  if (!process.env.CRM_ORIGIN && process.env.NODE_ENV !== "production" &&
      !process.env.CRM_MFA_FILE && process.argv[2] !== "admin" && !existsSync(mfaPath)) {
    if (existsSync(dir + "platform-signup.json") || existsSync(dir + "platform-signup.json.tests"))
      throw Error("Restore the existing MFA key before opening encrypted platform signup settings");
    if (existsSync(dir + "pilot.sqlite")) {
      const local = new DatabaseSync(dir + "pilot.sqlite", { readOnly: true });
      try {
        if (local.prepare("SELECT name FROM sqlite_master WHERE name='factors'").get() &&
            local.prepare("SELECT uid FROM factors LIMIT 1").get())
          throw Error("Restore the existing MFA key before starting; authenticator records already exist");
      } finally { local.close(); }
    }
    try { writeFileSync(mfaPath, randomBytes(32), { flag: "wx", mode: 0o600 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  const optional = (file) =>
    file ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  if (process.env.CRM_ORIGIN && (!postgresConfig || !existsSync(mfaPath)))
    throw Error("Hosted mode requires PostgreSQL and a separate MFA key");
  const mailFile = platformEmailPath(dir, process.env.CRM_EMAIL_FILE);
  const mail = mailFile ? readPlatformEmailFile(mailFile) : undefined;
  const signupDelivery = mail?.whatsapp
    ? platformDelivery(mail)
    : !mail &&
        !process.env.CRM_ORIGIN &&
        process.env.NODE_ENV !== "production" &&
        process.argv[2] !== "admin"
      ? previewDelivery(dir + "Signup-preview.txt")
      : null;
  if (!signupDelivery && process.argv[2] !== "admin")
    console.warn(
      "Registration paused until WhatsApp authentication is configured.",
    );
  const { server, createAdmin, ensureDb } = app(
    dir + "pilot.sqlite",
    Date.now,
    {
      postgres: postgresConfig
        ? {
            ...postgresConfig,
            waitForPrimary: process.env.CRM_STANDBY === "yes",
            adminCommand: process.argv[2] === "admin",
          }
        : undefined,
      mfaKey: existsSync(mfaPath) ? readFileSync(mfaPath) : undefined,
      product: process.env.CRM_PRODUCT_NAME,
      trialDays:
        process.env.CRM_TRIAL_DAYS === undefined
          ? undefined
          : /^\d{1,3}$/.test(process.env.CRM_TRIAL_DAYS)
            ? Number(process.env.CRM_TRIAL_DAYS)
            : NaN,
      gemini: { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite" },
      google: readGoogleSettings(process.env.CRM_GOOGLE_FILE),
      voice: optional(process.env.CRM_VOICE_FILE),
      growth: optional(process.env.CRM_GROWTH_FILE),
      vendors: optional(process.env.CRM_VENDORS_FILE),
      integrations: optional(process.env.CRM_INTEGRATIONS_FILE),
      partnerOrigins: process.env.CRM_PARTNER_ORIGINS?.split(",").map(value => value.trim()).filter(Boolean),
      integrationKey: process.env.CRM_INTEGRATION_KEY_FILE
        ? readFileSync(process.env.CRM_INTEGRATION_KEY_FILE) : undefined,
      social: optional(process.env.CRM_SOCIAL_FILE),
      packageOnly:
        process.env.CRM_PACKAGE_ONLY === "yes" || !!process.env.CRM_ORIGIN,
      billing: optional(process.env.CRM_BILLING_FILE),
      staging: process.env.CRM_ENV === "staging",
      requireAdminMFA: !!process.env.CRM_ORIGIN,
      origin: process.env.CRM_ORIGIN,
      requireSignupVerification: true,
      signupDelivery,
      platformSignupPath: dir + "platform-signup.json",
      platformSignupConfig: mail,
      workspaceEmailKey: process.argv[2] === "admin"
        ? existsSync(dir + "workspace-email.key") ? readFileSync(dir + "workspace-email.key") : undefined
        : loadWorkspaceEmailKey(dir, existsSync(mfaPath) ? readFileSync(mfaPath) : undefined),
      sendCode: mail ? emailSender(mail) : undefined,
      marketing: existsSync(dir + "channels.json")
        ? JSON.parse(readFileSync(dir + "channels.json", "utf8"))
        : {},
      wa: {
        firm: Number(process.env.WA_FIRM),
        number: process.env.WA_NUMBER_ID,
        vaultSender: process.env.WA_VAULT_SENDER,
        secret: process.env.WA_APP_SECRET,
        verify: process.env.WA_VERIFY_TOKEN,
        token: process.env.WA_ACCESS_TOKEN,
        version: process.env.WA_VERSION,
        send: process.env.WA_SEND === "enabled",
      },
    },
  );
  if (process.argv[2] === "admin") {
    const password = token().slice(0, 24);
    try {
      await createAdmin(process.argv[3], password);
    } finally {
      server.close();
    }
    console.log("Local platform admin password (save privately)", password);
  } else {
    if (
      process.env.CRM_ORIGIN &&
      (!process.env.CRM_EMAIL_FILE || !process.env.CRM_BACKUP_KEY_FILE)
    )
      throw Error(
        "Hosted mode requires verification email and backup key files",
      );
    if (postgresConfig && process.env.NODE_ENV === "production") {
      const watchdog = setInterval(() => {
        try {
          if (!server.listening) return;
          ensureDb();
        } catch {
          console.error("Database unavailable. Restarting under supervisor.");
          process.exit(1);
        }
      }, 30000);
      watchdog.unref();
    }
    if (process.env.CRM_BACKUP_KEY_FILE && postgresConfig)
      schedulePG(
        postgresConfig,
        process.env.CRM_BACKUP_DIR || dir + "backups",
        process.env.CRM_BACKUP_KEY_FILE,
      );
    else if (process.env.CRM_BACKUP_KEY_FILE)
      daily(
        dir + "pilot.sqlite",
        process.env.CRM_BACKUP_DIR || dir + "backups",
        process.env.CRM_BACKUP_KEY_FILE,
      );
    const port = Number(process.env.PORT || 57120);
    if (process.env.NODE_ENV === "production" && !process.env.CRM_ORIGIN)
      throw Error("CRM_ORIGIN required");
    server.listen(
      port,
      process.env.CRM_ORIGIN && process.env.CRM_CONTAINER === "1"
        ? "0.0.0.0"
        : "127.0.0.1",
      () => console.log(process.env.CRM_ORIGIN || "http://127.0.0.1:" + port),
    );
  }
}
