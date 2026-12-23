import { app } from "./server.js";
import { gateways } from "./providers.js";
import { once } from "node:events";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { Secret, TOTP } from "otpauth";

const dir = resolve(".private/stage34");
Object.assign(process.env, {
  PGHOST: dir,
  PGPORT: "57434",
  PGDATABASE: "postgres",
  PGUSER: "stage_owner",
  PILLAR_PG_TEST: "yes",
  PILLAR_AI: "off",
});
const cert = readFileSync(dir + "/local.crt");
let handler;
const tls = createServer(
  { cert, key: readFileSync(dir + "/local.key") },
  (req, res) => handler(req, res),
);
tls.listen(0, "127.0.0.1");
await once(tls, "listening");
const origin = "https://127.0.0.1:" + tls.address().port;
const stripe = new Stripe("sk_test_fixture");
const billing = {
  stripe: { key: "sk_test_fixture", webhook: randomBytes(32).toString("hex") },
};
const gateway = gateways(billing, origin, (x) => assert(x));
const party = {
  name: "Example",
  address: "Demo",
  stateName: "Punjab",
  state: "03",
  gstin: "03ABCDE1234F1Z5",
};
let otp,
  order,
  now = Date.now();
const relaySecret = randomBytes(32).toString("hex");
const requests = [];
const { server, bridgeTick } = app(":memory:", () => now, {
  origin,
  staging: true,
  requireAdminMFA: true,
  packageOnly: true,
  mfaKey: randomBytes(32),
  manualBridge: true,
  integrations: {
    1: {
      financeops: {
        secret: relaySecret,
        url: "https://finance.example.test/approval",
      },
      settlements: { secret: relaySecret },
      taxack: { secret: relaySecret },
    },
  },
  billing,
  sendCode: async (email, code) => {
    assert.equal(email, "stage@example.test");
    otp = code;
  },
  vendors: {
    workspaces: {
      1: {
        gst: {
          seller: party,
          buyer: party,
          rate: 18,
          sac: "998314",
          place: { name: "Punjab", code: "03" },
        },
        tally: {
          company: "Demo",
          accounts: { Bank: "Bank" },
          parties: { 1: "Buyer" },
        },
      },
    },
  },
  gateways: {
    ...gateway,
    create: async (o) => {
      order = o;
      return {
        remote: "remote_" + o.ref,
        url: "https://checkout.stripe.com/test",
      };
    },
  },
  transport: async (url, o) => {
    if (url === "https://finance.example.test/approval") {
      const { event, data } = JSON.parse(o.body);
      requests.push(data.operation);
      return Response.json({
        event,
        status: "accepted",
        receipt: "fixture-" + data.operation,
      });
    }
    throw Error("No external calls in rehearsal");
  },
});
handler = (req, res) => server.emit("request", req, res);
const cookies = new Map();
async function call(path, b = {}, expected = 200, headers = {}) {
  const raw = JSON.stringify(b);
  const res = await new Promise((ok, no) => {
    const req = request(
      origin + (path.startsWith("/") ? path : "/api/" + path),
      {
        ca: cert,
        method: b === null ? "GET" : "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: [...cookies.values()].join("; "),
          ...headers,
        },
      },
      ok,
    );
    req.on("error", no);
    req.end(b === null ? undefined : raw);
  });
  let s = "";
  for await (const part of res) s += part;
  for (const cookie of res.headers["set-cookie"] || []) {
    const c = cookie.split(";")[0];
    cookies.set(c.split("=")[0], c);
    if (c.startsWith("sid=")) assert.match(cookie, /Secure/i);
  }
  assert.equal(
    res.statusCode,
    expected,
    path +
      " " +
      res.statusCode +
      " " +
      (res.statusCode >= 400 ? s.slice(0, 120) : ""),
  );
  return res.headers["content-type"]?.includes("application/json")
    ? JSON.parse(s)
    : s;
}
try {
  assert.equal(await call("/readyz", null), "ready");
  assert.match(await call("/integrations", null), /STAGING · Test data only/);
  const user = {
    company: "Stage",
    email: "stage@example.test",
    password: randomBytes(18).toString("hex"),
    trial: true,
  };
  const { challenge } = await call("signup", user);
  assert(challenge && otp);
  await call("signup", { ...user, challenge, code: otp });
  const state = () => call("state");
  const workspace = (await state()).f.id;
  assert.equal(workspace, 1);
  const { secret } = await call("security", {
    op: "begin",
    password: user.password,
  });
  const factor = new TOTP({ secret: Secret.fromBase32(secret) });
  await call("security", {
    op: "confirm",
    code: factor.generate({ timestamp: now }),
  });
  assert((await state()).u.security.mfa);
  console.log(
    "PASS verified local TLS, readiness, signup with captured email OTP, trial and MFA",
  );
  const crm = (op, b, status) => call("crm", { workspace, op, ...b }, status);
  const ai = (op, b) => call("ai", { workspace, op, ...b });
  const { id: project } = await crm("project", { name: "SkyPark" });
  await crm("unit", { project, label: "A12", layout: "2 BHK", price: 6600000 });
  const { id: thread } = await ai("new", {
    name: "Buyer",
    phone: "9876543210",
  });
  const say = (text) => ai("message", { thread, text });
  assert.match((await say("Mujhe 2 BHK 70 lakh mein chahiye")).answer, /A12/);
  await say("START");
  assert.match((await say("kal visit 2 pm")).answer, /CONFIRM/);
  await say("confirm");
  await say("confirm");
  const view = (await state()).crm;
  assert.equal(view.tours.length, 1);
  const lead = view.leads[0].id,
    unit = view.units[0].id;
  console.log(
    "PASS inventory, Hinglish enquiry, lead and exactly one confirmed visit",
  );
  await crm("hold", { lead, unit });
  const booking = { unit, lead, price: 6600000, due: now + 86400000 };
  const { id: deal } = await crm("book", booking);
  await crm("book", booking, 409);
  const receipt = { deal, method: "Bank", reference: "stage", amount: 25000 };
  await crm("payment", receipt);
  await crm("payment", receipt, 409);
  const vendor = (op, b) => call("vendor", { workspace, op, ...b });
  const voucher = await vendor("xml", { receipt: 1 });
  assert.match(Buffer.from(voucher.download, "base64").toString(), /25000.00/);
  await crm("refund", { ...receipt, reference: "reverse" });
  assert.equal((await state()).crm.deals[0].collected, 0);
  console.log(
    "PASS booking, duplicate controls, receipt, Tally XML and refund",
  );
  const quote = await call("quote", {
    workspace,
    keys: ["lead_aggregator", "native_lite_crm", "inventory_clp"],
    mode: "Native",
    currency: "INR",
    cycle: "Monthly",
  });
  await call("checkout", {
    workspace,
    op: "package",
    provider: "stripe",
    amount: quote.total,
    quote,
  });
  const event = {
    id: "evt_stage",
    livemode: false,
    type: "checkout.session.completed",
    data: {
      object: {
        id: "remote_" + order.ref,
        mode: "payment",
        payment_status: "paid",
        amount_total: quote.total,
        currency: "inr",
        payment_intent: "pi_stage",
        metadata: { order: order.ref },
      },
    },
  };
  const sig = stripe.webhooks.generateTestHeaderString({
    payload: JSON.stringify(event),
    secret: billing.stripe.webhook,
  });
  for (let i = 0; i < 2; i++)
    await call("/billing/stripe", event, 200, { "stripe-signature": sig });
  const { invoices } = await call("bridge", { op: "state", workspace });
  assert.equal(invoices.length, 1);
  const draft = await vendor("gst", { ref: invoices[0].ref });
  assert.equal(
    Buffer.from(draft.download, "base64").subarray(0, 4).toString(),
    "%PDF",
  );
  const doc = invoices[0],
    serial = (await vendor("state")).documents[0].serial;
  for (const key of ["financeops", "settlements", "taxack"]) {
    const route = (
      await call("bridge", { op: "state", workspace })
    ).connectors.find((c) => c.key === key);
    await call("bridge", {
      op: "toggle",
      workspace,
      key,
      confirm: "ENABLE",
      binding: route.binding,
    });
    if (key === "financeops") {
      for (const type of ["issue", "refund"]) {
        const b = {
          workspace,
          op: "submitfinance",
          ref: doc.ref,
          type,
          confirm: type.toUpperCase() + " " + doc.number,
        };
        await call("bridge", b);
        await call("bridge", b, 409);
        await bridgeTick();
      }
      await bridgeTick();
      assert.deepEqual(requests, ["issue", "refund"]);
      console.log("PASS signed finance requests with duplicate protection");
      continue;
    }
    const path = "/bridge/" + workspace + "/" + key;
    const submit = (body, status) =>
      call(path, body, status, {
        "x-pillar-time": String(now),
        "x-pillar-signature": createHmac("sha256", relaySecret)
          .update(now + "\n" + path + "\n" + JSON.stringify(body))
          .digest("hex"),
      });
    const packet = {
      event: "f37",
      receipt: "fixture",
      ref: doc.ref,
      provider: doc.provider,
      currency: doc.currency,
      amount: doc.amount,
      fees: 25,
      net: doc.amount - 25,
      number: serial,
      irn: "a".repeat(64),
    };
    await submit({ ...packet, amount: 1 }, 400);
    await submit(packet, 200);
    assert((await submit(packet, 200)).duplicate);
  }
  const desk = await call("opsdesk", { workspace, op: "state" });
  assert.equal(desk.bank.length, 1);
  assert.equal(desk.tax.length, 1);
  console.log(
    "PASS settlement and tax receipts, amount mismatch and duplicate suppression",
  );
  await call("logout");
  await call("state", {}, 401);
  now += 65000;
  await call("login", { ...user, otp: factor.generate({ timestamp: now }) });
  assert.equal((await state()).crm.deals.length, 1);
  console.log(
    "PASS simulated signed Stripe checkout, webhook replay, GST PDF, logout and MFA re-login",
  );
} finally {
  tls.closeAllConnections();
  tls.close();
  server.close();
}
