import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, createHmac } from "node:crypto";
import { app } from "./server.js";
import { distance, parseListing } from "./operations.js";
const day = 86400000;
const proof = Buffer.from("%PDF-1.4\nsynthetic fixture\n%%EOF").toString(
  "base64",
);
const photo = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
const creds = (n) => ({
  email: n + "@example.test",
  password: "phase-20-local-only",
  company: n,
  trial: true,
});
async function setup(t, extra = {}) {
  let time = Date.now(),
    otp;
  const { server, conversionTick } = app(":memory:", () => time, {
    manualConversion: true,
    ...extra,
    mfaKey: randomBytes(32),
    portalOTP: async (ph, c) => {
      otp = c;
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (op, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + op, {
        method: "POST",
        headers: { "content-type": "application/json", origin, cookie },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const data = await r.json();
      assert.equal(
        r.status,
        status,
        op + " " + b.op + " " + (data.error || ""),
      );
      return data;
    };
  }
  const a = client(),
    other = client(),
    guest = client();
  await a("signup", creds("alpha"));
  await other("signup", creds("beta"));
  const state = () => a("state");
  const workspace = (await state()).f.id;
  const crm = (op, b = {}, status) => a("crm", { op, workspace, ...b }, status);
  const act = (op, b = {}, status) => a("erp", { op, workspace, ...b }, status);
  const view = () => act("state");
  const project = (await crm("project", { name: "Blue Park" })).id;
  await crm("unit", {
    project,
    label: "T-101",
    layout: "2 BHK",
    price: 5000000,
  });
  await crm("unit", {
    project,
    label: "T-102",
    layout: "3 BHK",
    price: 6500000,
  });
  const [unit, second] = (await state()).crm.units.map((x) => x.id);
  await crm("broker", { name: "North Realty", phone: "9123456780", rate: 2 });
  const broker = (await state()).crm.brokers[0].id;
  const config = {
    project,
    slug: "blue-park",
    summary: "Gardens",
    rera: "Demo-101",
    terms: "Sample",
    schedule: "By construction",
    lat: 30.7,
    lng: 76.7,
    plc: 5000,
    tax: 5,
    rise: 2000,
    published: true,
  };
  await act("site", config);
  await act("spec", { unit, tower: "Tower A", floor: 3, area: 1200 });
  const portal = (op, b = {}, status) =>
    guest("portal", { slug: config.slug, op, ...b }, status);
  async function login(phone, role = "buyer", cp = "") {
    await portal("request", { role, phone });
    const credentials = { phone, role, code: otp, name: "Sample buyer", cp };
    const { ticket } = await portal("login", credentials);
    await portal("login", credentials, 403);
    return (op, data = {}, status) => portal(op, { ...data, ticket }, status);
  }
  const register = (phone, name = "Buyer") => crm("lead", { phone, name });
  return {
    a,
    other,
    client,
    origin,
    workspace,
    conversionTick,
    state,
    crm,
    act,
    view,
    portal,
    login,
    register,
    project,
    unit,
    second,
    broker,
    config,
    now: () => time,
    advance: async (n) => {
      time += n;
      await a("login", creds("alpha"));
    },
  };
}
test("published site, OTP, quote PDF, protected partner lead, pass, geofence, feedback and isolation", async (t) => {
  const {
    crm,
    act,
    view,
    state,
    origin,
    portal,
    login,
    other,
    project,
    broker,
    unit,
    now,
    advance,
  } = await setup(t);
  const html = await (await fetch(origin + "/p/blue-park")).text();
  assert.match(html, /RealEstateListing/);
  assert(!JSON.stringify(await portal("page")).includes("price"));
  await portal("home", {}, 401);
  const partner = await login("9123456780", "partner");
  const { code } = await partner("kit", {
    agency: "My agency",
    contact: "9123456780",
    logo: photo,
  });
  assert.equal(
    (await portal("page", { cp: code })).partner.agency,
    "My agency",
  );
  const buyer = await login("9123456781", "buyer", code);
  const { crm: c, u } = await state();
  const lead = c.leads[0].id;
  assert.equal(c.leads[0].broker, broker);
  assert.equal((await partner("home")).claims.length, 1);
  await partner("register", { name: "Repeat", phone: "9123456781" }, 409);
  await crm(
    "update",
    { lead, rev: c.leads[0].rev, name: "New", phone: "9123456781" },
    409,
  );
  const quote = await buyer("quote", { unit, plan: "30:40:30" });
  assert(Buffer.from(quote.download, "base64").toString().startsWith("%PDF"));
  const r = (await view()).quotes[0];
  assert.equal(r.total, (6500000 + 6000 + 5000) * 105);
  const wrong = await login("9123456782");
  await wrong("paper", { kind: "quote", ref: r.ref }, 403);
  await other(
    "erp",
    {
      op: "paper",
      kind: "quote",
      ref: r.ref,
      workspace: (await other("state")).f.id,
    },
    403,
  );
  await crm("visit", { project, lead, host: u.id, at: now() + 2000 });
  const tour = (await state()).crm.tours[0].id;
  const { qr, passcode } = await buyer("pass", { tour });
  assert.match(qr, /^data:image\/png/);
  await advance(3000);
  await crm("visitstatus", { tour, status: "Completed" }, 409);
  const check = {
    tour,
    passcode,
    lat: 30.7,
    lng: 76.7,
    accuracy: 15,
    consent: true,
    timestamp: now(),
  };
  await act("checkin", { ...check, lat: 31 }, 409);
  await act("checkin", check);
  await act("checkin", check, 409);
  await buyer("rate", { tour, rating: 5 });
  await buyer("rate", { tour, rating: 1 }, 403);
  assert.equal((await view()).checkins[0].rating, 5);
  assert(distance([30.7, 76.7], [30.7, 76.7]) === 0);
});
test("EOI priority, competing buyers, single booking, automatic deposit receipt and refund tracking", async (t) => {
  const { act, view, project, unit, second, login, state, now, crm } =
    await setup(t);
  const buyer = await login("9123456790"),
    buyer2 = await login("9123456791");
  const form = {
    first: unit,
    second,
    identity: "1234",
    method: "UPI",
    amount: 250000,
    proof,
  };
  const { ref } = await buyer("eoi", form);
  await buyer("eoi", form, 409);
  const b = (await buyer2("eoi", form)).ref;
  await act("verify", { ref, reference: "UTR-A" });
  await act("verify", { ref: b, reference: "UTR-B" });
  const queue = (await view()).queue;
  assert.deepEqual(
    queue.map((x) => x.priority),
    [1, 2],
  );
  assert.equal(
    (await buyer("paper", { kind: "eoi", ref })).mime,
    "application/pdf",
  );
  const due = now() + 5 * day;
  await act("allot", { ref: b, unit, due }, 409);
  await crm("book", { lead: queue[0].lead, unit, price: 6500000, due }, 409);
  await act("allot", { ref, unit, due });
  await act("allot", { ref, unit, due }, 409);
  await act("allot", { ref: b, unit, due }, 409);
  await act("skip", { ref: b, reason: "No preference available" });
  await act("refund", { ref: b, reference: "RTGS-1" });
  const result = (await state()).crm;
  assert.equal(result.deals.length, 1);
  assert.equal(result.receipts[0].amount, 25000000);
  assert.equal((await buyer2("home")).queue[0].status, "Refunded");
  assert.equal((await buyer("home")).deals.length, 1);
});
test("CLP tower, settlement reminders, broker note, staff cash lock and buyer ledger", async (t) => {
  const { crm, act, state, view, project, unit, broker, now, login, advance } =
    await setup(t);
  await act("register", { name: "Mira", phone: "9111222333", broker, project });
  const lead = (await state()).crm.leads[0].id;
  await act("hold", { lead, unit, proof });
  assert.equal((await state()).crm.units[0].untilAt, now() + 2 * day);
  const { id: deal } = await crm("book", {
    unit,
    lead,
    price: 6500000,
    due: now() + 40 * day,
  });
  const user = (await state()).u.id;
  const split = {
    deal,
    house: 60,
    closer: 25,
    caller: 10,
    leader: 5,
    callerId: user,
    closerId: user,
    leaderId: user,
    rate: 2,
  };
  await act("split", { ...split, house: 70 }, 400);
  await act("split", split);
  await act("payroll", { deal, reference: "wrong" }, 409);
  await act("release", { deal, reference: "BANK1" });
  await act("payroll", { deal, reference: "SALARY1" });
  const csv = await act("exportPayroll", {
    month: new Date(now() + 19800000).toISOString().slice(0, 7),
  });
  const rows = Buffer.from(csv.download, "base64").toString().split("\r\n");
  assert.equal(rows.length, 4);
  assert.match(rows[1], /SALARY1/);
  const r = (await view()).splits[0];
  assert.equal(
    r.amounts.reduce((a, v) => a + v),
    13000000,
  );
  const milestone = {
    project,
    title: "Slab",
    percent: 15,
    instructions: "Contact finance",
    tower: "Tower A",
    photo,
  };
  await act("milestone", milestone);
  await act("milestone", milestone, 409);
  const buyer = await login("9111222333");
  const m = (await buyer("home")).demands[0];
  assert.equal(m.dueAmount, 97500000);
  assert.equal((await buyer("file", { ref: m.photos[0] })).mime, "image/png");
  assert.equal(
    (await buyer("paper", { kind: "demand", ref: m.ref })).mime,
    "application/pdf",
  );
  await act("sanction", { deal, tax: 18, withholding: 2 }, 409);
  await crm("payment", {
    deal,
    amount: 650000,
    method: "Bank",
    reference: "PAY1",
  });
  await act("sanction", { deal, tax: 18, withholding: 2 });
  const receipt = (await buyer("home")).deals[0].receipts[0];
  assert.equal(
    (await buyer("paper", { kind: "receipt", deal, receipt: receipt.id })).mime,
    "application/pdf",
  );
  await advance(7 * day);
  await crm("payment", {
    deal,
    amount: 325000,
    method: "UPI",
    reference: "PAY2",
  });
  await advance(14 * day);
  const d = await view();
  assert.equal(d.demands[0].dueAmount, 0);
  assert.deepEqual(
    d.alerts.filter((x) => x.event === "PaymentReminder").map((x) => x.status),
    ["Suppressed", "Suppressed", "Internal"],
  );
});
test("loan checklist, provider-neutral escalation, encrypted file access and one disbursement", async (t) => {
  const { crm, act, register, state, view, unit, now, advance, login, other } =
    await setup(t);
  const { id: lead } = await register("9333222111");
  const { id: deal } = await crm("book", {
    lead,
    unit,
    price: 6500000,
    due: now() + 30 * day,
  });
  for (const bank of ["First Bank", "Next Bank"])
    await act("loan", { deal, bank, employment: "Salaried", rate: 0.5 });
  await advance(2 * day);
  const s = await view();
  assert.equal(
    s.alerts.filter((x) => x.event === "LoanOverdue" && x.status === "Internal")
      .length,
    2,
  );
  const buyer = await login("9333222111");
  const { ref, checklist } = s.loans[0];
  await act("advance", { ref, stage: "Logged in" }, 409);
  for (const document of checklist)
    await buyer("document", { ref, document, proof });
  const file = (await view()).loans[0].files[checklist[0]];
  assert.equal((await act("file", { ref: file })).download, proof);
  await other("login", creds("beta"));
  await other(
    "erp",
    { workspace: (await other("state")).f.id, op: "file", ref: file },
    403,
  );
  for (const stage of ["Logged in", "Sanctioned", "Disbursed"])
    await act("advance", { ref, stage, amount: 4000000, reference: "DSA1" });
  assert.equal((await view()).loans[0].commission, 2000000);
  await crm("cancel", { deal }, 409);
});
test("vault parser and server-side masking, closed permissions and suspension", async (t) => {
  const { act, a, workspace, client } = await setup(t);
  const row = parseListing(
    "Sector 65, 3 BHK apartment, 4th floor, 1500 sqft, 2.4 Cr, 9988776655",
  );
  assert.equal(row.bhk, "3");
  assert.equal(row.phone, "9988776655");
  await act("vault", row);
  const member = client(),
    invite = (await a("invite", { workspace, email: creds("staff").email }))
      .invite;
  await member("signup", { ...creds("staff"), invite });
  const data = await member("erp", { op: "state", workspace });
  assert(!JSON.stringify(data).includes(row.phone));
  assert.equal(data.loans, undefined);
  assert.equal(data.vault.length, 1);
  await member("erp", { op: "access", workspace }, 403);
});
test("signed WhatsApp listing draft, duplicate delivery, owner review and re-delivery", async (t) => {
  const sender = "919876541111";
  const { origin, view, act, now, state } = await setup(t, {
    wa: {
      firm: 1,
      number: "54321",
      secret: "test-app",
      verify: "token",
      version: "v99.0",
      token: "demo",
      vaultSender: sender,
    },
  });
  const body = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "54321" },
              messages: [
                {
                  id: "abc123",
                  from: sender,
                  timestamp: String(Math.floor(now() / 1000)),
                  type: "text",
                  text: {
                    body: "VAULT Sector 65, 3 BHK apartment, 4th floor, 1500 sqft, 2.4 Cr, 9988776655",
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const post = async () =>
    assert.equal(
      (
        await fetch(origin + "/whatsapp", {
          method: "POST",
          headers: {
            "x-hub-signature-256":
              "sha256=" +
              createHmac("sha256", "test-app").update(body).digest("hex"),
          },
          body,
        })
      ).status,
      200,
    );
  await post();
  await post();
  assert.equal((await view()).forwards.length, 1);
  const draft = await act("review", { forward: "abc123" });
  assert.equal(draft.location, "Sector 65");
  await act("vault", draft);
  await post();
  assert.equal((await view()).forwards.length, 0);
  assert.equal((await view()).vault.length, 1);
  assert.equal((await state()).crm.leads.length, 0);
});
test("a published ERP trigger creates one CRM workflow task", async (t) => {
  const { state, a, workspace, register, act, unit, view } = await setup(t);
  const { id: lead } = await register("9911223344");
  const nodes = [
    { id: 1, type: "Trigger", event: "QuoteReady", next: 2, x: 10, y: 20 },
    { id: 2, type: "Task", text: "Review offer", x: 10, y: 120 },
  ];
  const { id } = await a("flow", {
    workspace,
    op: "save",
    name: "New quote",
    nodes,
  });
  await a("flow", { workspace, op: "publish", id, rev: 1 });
  await act("quote", { lead, unit, plan: "CLP" });
  assert.equal((await view()).alerts[0].status, "Workflow");
  await state();
  assert.equal(
    JSON.stringify((await state()).crm).split("Automation · Review offer")
      .length,
    2,
  );
});

import { conversionModel, templates } from "./conversion.js";
test("Phase 29 prediction respects the historical window and source sample", () => {
  const t = 100 * day;
  const history = Array.from({ length: 30 }, (_, i) => ({
    created: 0,
    source: i < 15 ? "Meta" : "Direct",
    won: i < 10 ? 20 * day : null,
  }));
  history.push({ created: t - day, source: "Meta", won: null });
  const predict = conversionModel(history, t);
  const hot = predict({ created: t, source: "Meta" });
  assert.equal(hot.sample, 30);
  assert.equal(hot.sourceSample, 15);
  assert(hot.chance > predict({ created: t, source: "Direct" }).chance);
  assert.equal(predict({ created: 0, source: "Meta" }).chance, null);
});
test("Phase 29 buyer booking requires an active offer, current price, correct buyer and OTP portal", async (t) => {
  const { a, other, workspace, register, login, unit, second, state, advance } =
    await setup(t);
  const conversion = (op, b = {}, status = 200) =>
    a("conversion", { op, workspace, ...b }, status);
  const { id: lead } = await register("9123456791");
  const buyer = await login("9123456791");
  const stranger = await login("9123456792");
  const rev = (await state()).crm.leads.find((x) => x.id === lead).rev;
  const input = {
    lead,
    rev,
    unit,
    price: (await state()).crm.units.find((x) => x.id === unit).price,
    days: 7,
    confirm: "OFFER",
  };
  await other("conversion", { op: "state", workspace }, 403);
  await conversion("offer", { ...input, price: 5 }, 409);
  const { ref } = await conversion("offer", input);
  const accept = { ref, confirm: "BOOK", price: input.price };
  const { id: thread } = await a("ai", {
    workspace,
    op: "new",
    phone: "9123456791",
    name: "Buyer",
  });
  assert.match(
    (await a("ai", { workspace, op: "message", thread, text: "BOOK" })).answer,
    /\/p\/blue-park/,
  );
  assert.equal((await state()).crm.deals.length, 0);
  assert.equal((await buyer("home")).bookingOffers.length, 1);
  await stranger("acceptBooking", accept, 409);
  await buyer("acceptBooking", { ...accept, price: 1 }, 409);
  await conversion("revoke", { ref });
  await buyer("acceptBooking", accept, 409);
  await advance(16 * 60000);
  const expired = await conversion("offer", input);
  await advance(16 * 60000);
  const fresh = await login("9123456791");
  await fresh("acceptBooking", { ...accept, ref: expired.ref }, 409);
  const offer = await conversion("offer", input);
  await fresh("acceptBooking", { ...accept, ref: offer.ref, unit: second });
  await fresh("acceptBooking", { ...accept, ref: offer.ref }, 409);
  const crm = (await state()).crm;
  assert.equal(crm.deals.length, 1);
  assert.equal(crm.deals[0].unit, unit);
  assert.equal(crm.receipts.length, 0);
  assert.equal(crm.leads.find((x) => x.id === lead).stage, "Booked");
});
test("Phase 29 objection handling, snooze, opt-out and visit-only confirmation", async (t) => {
  const { a, workspace, state } = await setup(t, {
    classify: async (text) =>
      text === "compare options" ? { objection: "Comparison" } : {},
  });
  const ai = (op, b) => a("ai", { workspace, op, ...b });
  const { id: thread } = await ai("new", {
    phone: "9533311111",
    name: "Buyer",
  });
  const say = (text) => ai("message", { thread, text });
  await say("START");
  assert.match((await say("price bahut mehenga hai")).answer, /T-101/);
  assert.match((await say("compare options")).answer, /carpet area/);
  assert.match((await say("loan")).answer, /AGENT/);
  assert.match((await say("baad mein")).answer, /30/);
  assert.equal((await state()).sales.threads[0].due, null);
  await say("START");
  assert.match((await say("VISIT")).answer, /CONFIRM/);
  await say("CONFIRM");
  assert.equal((await state()).crm.deals.length, 0);
  assert.equal((await state()).crm.tours.length, 1);
  await say("STOP");
  assert.equal((await state()).sales.threads[0].mode, "Stopped");
});
test("Phase 29 consent, no-show recovery, preview, frequency cap and cold reactivation", async (t) => {
  const sent = [];
  const f = await setup(t, {
    classify: async () => ({}),
    wa: {
      firm: 1,
      number: "123",
      send: true,
      verify: "fake",
      secret: "dummy",
      version: "v27.0",
      token: "test",
    },
    marketing: {
      1: {
        waNumber: "123",
        waToken: "dummy",
        version: "v27.0",
        live: true,
        conversion: Object.fromEntries(
          Object.keys(templates).map((k) => [k, k.toLowerCase()]),
        ),
        templates: Object.fromEntries(
          Object.entries(templates).map(([k, body]) => [
            k.toLowerCase(),
            { body, language: "en_US" },
          ]),
        ),
      },
    },
    transport: async (url, o) => {
      sent.push(JSON.parse(o.body));
      return Response.json({ messages: [{ id: "mock" }] });
    },
  });
  const {
    a,
    workspace,
    register,
    state,
    crm,
    conversionTick,
    project,
    now,
    advance,
  } = f;
  const conv = (op, b = {}) => a("conversion", { op, workspace, ...b });
  const consent = (lead, on) =>
    a("flow", {
      workspace,
      op: "consent",
      lead,
      WhatsApp: on,
      evidence: "Synthetic form",
    });
  const missed = (await register("9100011111")).id;
  const cold = (await register("9100011112")).id;
  const blocked = (await register("9100011113")).id;
  await consent(missed, true);
  await consent(cold, true);
  const at = now() + 3600000;
  await crm("visit", { lead: missed, host: (await state()).u.id, project, at });
  await advance(3700000);
  const tour = (await state()).crm.tours[0].id;
  await crm("visitstatus", { tour, status: "No-show" });
  const india = 19800000;
  const next =
    Math.floor((now() + india) / day) * day + day + 12 * 3600000 - india;
  await advance(next - now());
  await conv("policy", { mode: "Preview" });
  await conversionTick();
  assert.equal(sent.length, 0);
  assert.equal((await conv("state")).log[0].kind, "Missed");
  await conv("policy", { mode: "Live", confirm: "ENABLE" });
  await conversionTick();
  await conversionTick();
  assert.deepEqual(
    sent.map((x) => x.template.name),
    ["missed"],
  );
  const { id: thread } = await a("ai", {
    op: "new",
    workspace,
    name: "Visitor",
    phone: "9100011111",
  });
  const say = (text) => a("ai", { op: "message", workspace, thread, text });
  assert.match((await say("VISIT")).answer, /Blue Park/);
  await say("CONFIRM");
  assert.equal(
    (await state()).crm.tours.filter((x) => x.status === "Scheduled").length,
    1,
  );
  await advance(2 * day);
  await conversionTick();
  assert.equal(sent.at(-1).template.name, "followup");
  await consent(missed, false);
  await advance(6 * day);
  await conversionTick();
  await conversionTick();
  assert.deepEqual(
    sent.map((x) => x.template.name),
    ["missed", "followup", "cold"],
  );
  assert((await conv("state")).rows.find((x) => x.id === blocked).block);
  await conv("policy", { mode: "Off" });
  await consent(blocked, true);
  await conversionTick();
  assert.equal(sent.length, 3);
});
test("Phase 31 brochure and map use published project data only", async (t) => {
  const { a, workspace, config, act } = await setup(t, {
    classify: async () => ({}),
  });
  const data = { ...config, brochure: "https://example.test/approved.pdf" };
  await act("site", data);
  const { id: thread } = await a("ai", {
    workspace,
    op: "new",
    name: "Guest",
    phone: "9533311119",
  });
  const say = async () =>
    (
      await a("ai", {
        workspace,
        op: "message",
        thread,
        text: "Blue Park brochure",
      })
    ).answer;
  const answer = await say();
  assert.match(answer, /approved\.pdf/);
  assert.match(answer, /maps\.google\.com\/\?q=30.7,76.7/);
  await act("site", { ...data, published: false });
  assert.doesNotMatch(await say(), /approved\.pdf|maps\.google/);
});
test("Phase 36 consented quote email attaches the triggering cost sheet once", async (t) => {
  const sent = [];
  const { state, a, workspace, register, act, unit } = await setup(t, {
    marketing: {
      1: { live: true, emailFrom: "crm@example.test", emailKey: "fixture" },
    },
    transport: async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "test-receipt" });
    },
  });
  const { id: lead } = await register("9911223377");
  const flow = (op, data) => a("flow", { workspace, op, ...data });
  const nodes = [
    { id: 1, type: "Trigger", event: "QuoteReady", next: 2, x: 10, y: 20 },
    {
      id: 2,
      type: "Email",
      subject: "Requested estimate",
      attachment: "quote",
      text: "Cost sheet for {{name}}",
      x: 10,
      y: 120,
    },
  ];
  const { id } = await flow("save", { name: "Cost sheet", nodes });
  await flow("publish", { id, rev: 1, live: true });
  await act("quote", { lead, unit, plan: "CLP" });
  await state();
  assert.equal((await state()).automation.deliveries[0].status, "Suppressed");
  await flow("consent", {
    lead,
    Email: true,
    email: "buyer@example.test",
    evidence: "Requested estimate",
  });
  await act("quote", { lead, unit, plan: "CLP" });
  await state();
  for (let i = 0; i < 24 && !sent.length; i++)
    await new Promise((r) => setTimeout(r, 250));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to[0], "buyer@example.test");
  assert.equal(
    Buffer.from(sent[0].attachments[0].content, "base64")
      .subarray(0, 4)
      .toString(),
    "%PDF",
  );
});
test("Phase 37 consented WhatsApp attaches the triggering cost sheet once", async (t) => {
  const sent = [];
  const { state, a, workspace, register, act, unit } = await setup(t, {
    marketing: {
      1: {
        live: true,
        waToken: "fixture",
        waNumber: "123",
        version: "v26.0",
        templates: {
          estimate: {
            document: true,
            language: "en",
            body: "Cost sheet for {{name}}",
          },
        },
      },
    },
    transport: async (url, options) => {
      if (url.endsWith("/media")) {
        assert.equal(
          (await options.body.get("file").text()).slice(0, 4),
          "%PDF",
        );
        return Response.json({ id: "1234" });
      }
      sent.push(JSON.parse(options.body));
      return Response.json({ messages: [{ id: "test-receipt" }] });
    },
  });
  const { id: lead } = await register("9911223377");
  const flow = (op, data) => a("flow", { workspace, op, ...data });
  const nodes = [
    { id: 1, type: "Trigger", event: "QuoteReady", next: 2, x: 10, y: 20 },
    {
      id: 2,
      type: "WhatsApp",
      template: "estimate",
      subject: "Requested estimate",
      attachment: "quote",
      text: "Cost sheet for {{name}}",
      x: 10,
      y: 120,
    },
  ];
  const { id } = await flow("save", { name: "Cost sheet", nodes });
  await flow("publish", { id, rev: 1, live: true });
  await act("quote", { lead, unit, plan: "CLP" });
  await state();
  assert.equal((await state()).automation.deliveries[0].status, "Suppressed");
  await flow("consent", {
    lead,
    WhatsApp: true,
    email: "buyer@example.test",
    evidence: "Requested estimate",
  });
  await act("quote", { lead, unit, plan: "CLP" });
  await state();
  for (let i = 0; i < 24 && !sent.length; i++)
    await new Promise((r) => setTimeout(r, 250));
  assert.equal(sent.length, 1);
  assert.equal(
    sent[0].template.components[0].parameters[0].document.id,
    "1234",
  );
});
