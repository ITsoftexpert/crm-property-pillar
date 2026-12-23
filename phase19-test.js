import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./server.js";
import { once } from "node:events";
import { request } from "node:http";
import { randomBytes, createHmac } from "node:crypto";
import { TOTP, Secret } from "otpauth";
import Stripe from "stripe";
import { gateways } from "./providers.js";
const user = (name) => ({
  email: name + "@example.test",
  password: "test-account-phase19",
  company: name,
});
const stripe = new Stripe("sk_test_fixture");
const config = {
  stripe: { key: "sk_test_fixture", webhook: "whsec_testing" },
  razorpay: { id: "rzp_test_fixture", key: "secret", webhook: "razor_testing" },
};
const check = (ok, message, status = 403) => {
  if (!ok) throw Object.assign(Error(message), { status });
};
async function fixture(t, opts = {}) {
  let now = Date.now();
  const origin = "https://crm.example.test";
  const api = gateways(config, origin, check);
  let called = 0;
  const { server, createAdmin, welcomeTick } = app(":memory:", () => now, {
    origin,
    mfaKey: randomBytes(32),
    gateways: {
      ...api,
      async create(o) {
        called++;
        return {
          remote: "remote_" + o.ref,
          url:
            (o.provider === "stripe"
              ? "https://checkout.stripe.com/"
              : "https://rzp.io/") + o.ref,
        };
      },
      async cancel() {
        called++;
      },
    },
    classify: async () => ({}),
    ...opts,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  function client() {
    const cookies = new Map();
    const send = async (path, body = {}, status = 200, headers = {}) => {
      const response = await new Promise((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port: server.address().port,
            path: path.startsWith("/") ? path : "/api/" + path,
            method: body === null ? "GET" : "POST",
            headers: {
              host: "crm.example.test",
              origin,
              cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
              "content-type": "application/json",
              ...headers,
            },
          },
          resolve,
        );
        req.on("error", reject);
        req.end(body === null ? undefined : JSON.stringify(body));
      });
      let raw = "";
      for await (const chunk of response) raw += chunk;
      for (const cookie of response.headers["set-cookie"] || []) {
        const [k, v] = cookie.split(";")[0].split("=");
        cookies.set(k, v);
      }
      assert.equal(response.statusCode, status, path + " " + raw.slice(0, 120));
      if (body === null) return response.headers.location;
      return raw === "ok" ? raw : JSON.parse(raw);
    };
    send.session = () => cookies.get("sid");
    return send;
  }
  const webhook = async (provider, id, body, status = 200, invalid = false) => {
    const raw = JSON.stringify(body),
      headers =
        provider === "stripe"
          ? {
              "stripe-signature": stripe.webhooks.generateTestHeaderString({
                payload: raw,
                secret: invalid ? "wrong" : config.stripe.webhook,
              }),
            }
          : {
              "x-razorpay-event-id": id,
              "x-razorpay-signature": createHmac(
                "sha256",
                invalid ? "wrong" : config.razorpay.webhook,
              )
                .update(raw)
                .digest("hex"),
            };
    return client()("/billing/" + provider, body, status, headers);
  };
  return {
    client,
    welcomeTick,
    createAdmin,
    webhook,
    time: () => now,
    advance: (n) => (now += n),
    calls: () => called,
  };
}
test("MFA enrolment, replay protection, revocation and single-use recovery", async (t) => {
  const { client, time, advance, createAdmin } = await fixture(t, {
    requireAdminMFA: true,
  });
  const admin = user("director");
  await createAdmin(admin.email, admin.password);
  const c = client(),
    other = client();
  for (const r of [c, other]) await r("login", admin);
  assert.equal((await c("state")).setup, true);
  await c("pause", { id: 1, paused: true }, 403);
  const result = await c("security", { op: "begin", password: admin.password });
  assert.ok(result.qr.startsWith("data:image/png"));
  const factor = new TOTP({ secret: Secret.fromBase32(result.secret) });
  const code = factor.generate({ timestamp: time() });
  const { codes } = await c("security", { op: "confirm", code });
  assert.equal(codes.length, 8);
  await other("state", {}, 401);
  await c("logout");
  assert.equal((await c("login", admin)).factor, true);
  await c("login", { ...admin, otp: code }, 400);
  advance(61000);
  await c("login", { ...admin, otp: factor.generate({ timestamp: time() }) });
  assert.equal((await c("state")).u.security.mfa, true);
  await c("logout");
  await c("login", { ...admin, otp: codes[0] });
  await c("logout");
  await c("login", { ...admin, otp: codes[0] }, 400);
});
test("Google OAuth state, signup, sign-in and explicit account linking", async (t) => {
  let email = "new@example.test";
  const { client } = await fixture(t, {
    google: {
      clientId: "fixture",
      clientSecret: "fixture",
      testExchange: async (r) => ({
        email,
        sub: "fake-" + email,
        nonce: r.nonce,
        email_verified: true,
      }),
    },
  });
  const c = client();
  async function oauth(link = false) {
    const url = new URL((await c(link ? "googlelink" : "googlestart")).url);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    const callback =
      "/oauth/google?code=fixture&state=" + url.searchParams.get("state");
    assert.equal(await c(callback, null, 303), "/#google");
    assert.equal(await c(callback, null, 303), "/#google-error");
    return c("googleinfo");
  }
  assert.equal((await oauth()).existing, false);
  await c("googlelogin", {
    password: user("new").password,
    company: "Workspace",
    trial: true,
  });
  const state = await c("state");
  assert.equal(state.f.plan, "Growth");
  assert.equal(state.u.security.linked, true);
  await c("logout");
  assert((await oauth()).existing);
  await c("googlelogin");
  assert.equal((await c("state")).f.id, state.f.id);
  await c("logout");
  email = "other@example.test";
  await c("signup", user("other"));
  await c("logout");
  assert.equal((await oauth()).conflict, true);
  await c("googlelogin", user("other"), 409);
  await c("login", user("other"));
  await oauth(true);
  await c("security", { op: "link", password: user("other").password });
  assert.equal((await c("state")).u.security.linked, true);
});
const day = 86400000;
for (const provider of ["stripe", "razorpay"]) {
  test(
    provider + " signed subscription lifecycle, retry and downgrade",
    async (t) => {
      const { client, webhook, time, advance, calls } = await fixture(t);
      const c = client(),
        other = client();
      await c("signup", user("owner"));
      await other("signup", user("other"));
      const workspace = (await c("state")).f.id;
      const b = {
        op: "plan",
        workspace,
        plan: "Starter",
        amount: 99900,
        provider,
      };
      await other("checkout", b, 403);
      await c("checkout", { ...b, amount: 1 }, 409);
      const { url } = await c("checkout", b);
      assert.equal((await c("checkout", b)).url, url);
      assert.equal(calls(), 1);
      assert.equal((await c("state")).f.plan, "Free");
      const ref = url.split("/").at(-1),
        subscription = "remote_" + ref;
      const start = Math.floor(time() / 1000);
      function paid(id, n = 0, amount = 99900) {
        const period = {
          start: start + n * 2592000,
          end: start + (n + 1) * 2592000,
        };
        return provider === "stripe"
          ? {
              id,
              livemode: false,
              type: "invoice.payment_succeeded",
              data: {
                object: {
                  parent: {
                    subscription_details: {
                      metadata: { order: ref },
                      subscription,
                    },
                  },
                  id: "in_" + n,
                  amount_paid: amount,
                  currency: "inr",
                  lines: { data: [{ period }] },
                },
              },
            }
          : {
              event: "subscription.charged",
              payload: {
                subscription: {
                  entity: {
                    id: subscription,
                    notes: { order: ref },
                    current_start: period.start,
                    current_end: period.end,
                  },
                },
                payment: {
                  entity: {
                    id: "pay_" + n,
                    status: "captured",
                    currency: "INR",
                    amount,
                  },
                },
              },
            };
      }
      await webhook(provider, "bad", paid("bad"), 400, true);
      await webhook(provider, "low", paid("low", 0, 2), 409);
      for (const id of ["paid", "paid", "duplicate"])
        await webhook(provider, id, paid(id));
      let state = await c("state");
      assert.equal(state.f.plan, "Starter");
      assert.equal(state.billing.receipts.length, 1);
      assert.equal((await other("state")).f.plan, "Free");
      await c("free", { workspace }, 409);
      advance(30 * day);
      const fail = paid("decline", 1);
      if (provider === "stripe") fail.type = "invoice.payment_failed";
      else fail.event = "subscription.pending";
      await webhook(provider, "decline", fail);
      await c("login", user("owner"));
      const due = await c("state");
      assert.equal(due.f.plan, "Free");
      assert.equal(due.billing.subscription, "Past due");
      await webhook(provider, "renew", paid("renew", 1));
      await c("login", user("owner"));
      assert.equal((await c("state")).billing.receipts.length, 2);
      await c("checkout", { op: "cancel", workspace });
      assert.equal((await c("state")).billing.subscription, "Ending");
      const ended =
        provider === "stripe"
          ? {
              id: "end",
              livemode: false,
              type: "customer.subscription.deleted",
              data: { object: { id: subscription, metadata: { order: ref } } },
            }
          : {
              event: "subscription.cancelled",
              payload: {
                subscription: {
                  entity: { id: subscription, notes: { order: ref } },
                },
              },
            };
      await webhook(provider, "end", ended);
      advance(31 * day);
      await c("login", user("owner"));
      assert.equal((await c("state")).f.plan, "Free");
    },
  );
  test(
    provider +
      " wallet, included quota, single charge, refund and tenant isolation",
    async (t) => {
      const { client, webhook, createAdmin } = await fixture(t);
      const c = client(),
        other = client();
      await c("signup", user("owner"));
      await other("signup", user("other"));
      const workspace = (await c("state")).f.id;
      const { url } = await c("checkout", {
        op: "topup",
        amount: 19900,
        credits: 100,
        workspace,
        provider,
      });
      const ref = url.split("/").at(-1),
        remote = "remote_" + ref;
      const paid =
        provider === "stripe"
          ? {
              id: "event",
              livemode: false,
              type: "checkout.session.completed",
              data: {
                object: {
                  id: remote,
                  mode: "payment",
                  payment_status: "paid",
                  amount_total: 19900,
                  currency: "inr",
                  payment_intent: "pid",
                  metadata: { order: ref },
                },
              },
            }
          : {
              event: "payment_link.paid",
              payload: {
                payment_link: {
                  entity: { id: remote, status: "paid", reference_id: ref },
                },
                payment: {
                  entity: {
                    id: "pid",
                    status: "captured",
                    amount: 19900,
                    currency: "INR",
                  },
                },
              },
            };
      await webhook(provider, "event", paid);
      await webhook(provider, "event", paid);
      assert.equal((await c("state")).billing.balance, 100);
      assert.equal((await other("state")).billing.balance, 0);
      const { id: thread } = await c("ai", {
        op: "new",
        workspace,
        name: "Buyer",
        phone: "9876543210",
      });
      for (let i = 0; i < 21; i++)
        await c("ai", { workspace, op: "message", thread, text: "hello" });
      const state = await c("state");
      assert.equal(state.sales.used, 20);
      assert.equal(state.billing.balance, 99);
      const refund =
        provider === "stripe"
          ? {
              id: "refund",
              livemode: false,
              type: "charge.refunded",
              data: {
                object: {
                  payment_intent: "pid",
                  amount_refunded: 19900,
                  currency: "inr",
                },
              },
            }
          : {
              event: "refund.processed",
              payload: {
                refund: {
                  entity: { payment_id: "pid", amount: 19900, currency: "INR" },
                },
              },
            };
      if (provider === "stripe") {
        const partial = structuredClone(refund);
        partial.id = "partial";
        partial.data.object.amount_refunded = 100;
        await webhook(provider, "partial", partial);
        const admin = user("reviewer");
        await createAdmin(admin.email, admin.password);
        const reviewer = client();
        await reviewer("login", admin);
        const ex = (await reviewer("state")).exceptions.find(
          (x) => x.eventid === "partial",
        );
        assert(ex);
        const b = {
          provider,
          eventid: ex.eventid,
          outcome: "Partial matched",
          confirm: "RECONCILED",
          evidence: "fixture",
        };
        await c("reconcile", b, 403);
        await reviewer("reconcile", b);
        await reviewer("reconcile", b, 409);
        assert.equal((await c("state")).billing.balance, 99);
      }
      await webhook(provider, "refund", refund);
      await webhook(provider, "refund", refund);
      assert.equal((await c("state")).billing.balance, -1);
    },
  );
}
test("hosted checkout adapters send server-priced subscriptions and credit packs", async () => {
  const sent = [],
    calls = [];
  const fakeStripe = {
    checkout: {
      sessions: {
        create: async (data, options) => {
          sent.push({ data, options });
          return { id: "cs", url: "https://checkout.stripe.com/test" };
        },
      },
    },
    subscriptions: {
      update: async (id, b) => {
        assert.equal(id, "sub");
        return b;
      },
    },
  };
  const api = gateways(
    config,
    "https://crm.example.test",
    check,
    async (url, options) => {
      const data = JSON.parse(options.body);
      calls.push([url.split("/v1/")[1], data]);
      return {
        ok: true,
        json: async () => ({
          id: "sample",
          short_url: "https://rzp.io/sample",
        }),
      };
    },
    fakeStripe,
  );
  for (const provider of ["stripe", "razorpay"]) {
    const o = {
      ref: "order",
      amount: 99900,
      provider,
      plan: "Starter",
      untilms: Date.now() + 3600000,
    };
    await api.create(o);
    await api.create({
      ...o,
      ref: "pack",
      plan: null,
      credits: 100,
      amount: 19900,
    });
    await api.cancel({ ...o, subscription: "sub" });
  }
  assert.equal(sent[0].data.subscription_data.metadata.order, "order");
  assert.equal(sent[0].data.line_items[0].price_data.unit_amount, 99900);
  assert.equal(sent[0].options.idempotencyKey, "order");
  assert.equal(sent[1].data.payment_intent_data.metadata.order, "pack");
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["plans", "subscriptions", "payment_links", "subscriptions/sub/cancel"],
  );
  assert.equal(calls[0][1].item.amount, 99900);
  assert.equal(calls[1][1].notes.order, "order");
  assert.equal(calls[2][1].amount, 19900);
});
test("Phase 41 account changes rotate session, invalidate other devices and retain original expiry", async (t) => {
  const { client, advance } = await fixture(t);
  const primary = client(),
    other = client(),
    account = user("rotate");
  await primary("signup", account);
  await other("login", account);
  const original = primary.session();
  advance(11 * 3600000);
  await primary("security", { op: "revoke", password: account.password });
  assert.notEqual(primary.session(), original);
  await other("state", {}, 401);
  await other("state", {}, 401, { cookie: "sid=" + original });
  await other("state", {}, 401, { cookie: "sid=" + primary.session() + "x" });
  await other("state", {}, 401, {
    cookie: "sid=" + primary.session() + "; sid=" + primary.session(),
  });
  assert.equal((await primary("state")).u.email, account.email);
  advance(3600001);
  await primary("state", {}, 401);
});
test("Runtime branding and trial policy match direct signup and later activation", async (t) => {
  const { client } = await fixture(t, { trialDays: 9, product: "Estate QA" });
  const a = client(),
    b = client();
  const features = await a("features");
  assert.equal(features.trialDays, 9);
  assert.equal(features.environment, "hosted");
  assert.equal(features.product, "Estate QA");
  assert.equal(features.partner, false);
  await a("signup", { ...user("signup"), trial: true });
  await b("signup", user("later"));
  await b("trial", { workspace: 2 });
  for (const x of [a, b]) {
    const { trial, f } = await x("state");
    assert.equal(trial.ends - trial.activated, 9 * day);
    assert.equal(trial.ends, f.expires);
  }
});
test("Disabled trials remain disabled at the API and invalid settings fail startup", async (t) => {
  assert.throws(
    () => app(":memory:", Date.now, { trialDays: -1 }),
    /CRM_TRIAL_DAYS/,
  );
  assert.throws(
    () => app(":memory:", Date.now, { product: "<invalid>" }),
    /CRM_PRODUCT_NAME/,
  );
  const { client } = await fixture(t, { trialDays: 0 });
  const a = client();
  await a("signup", { ...user("blockedtrial"), trial: true }, 409);
  await a("signup", user("blockedtrial"));
  await a("trial", { workspace: 1 }, 409);
  assert.equal((await a("state")).f.plan, "Free");
});
test("Configured module prices reach estimates, saved quotes and checkout with no private settings exposed", async (t) => {
  const { client } = await fixture(t, {
    billing: {
      privateKey: "private-fixture-only",
      modulePricing: {
        annualPercent: 20,
        bundlePercent: 5,
        inrTaxPercent: 12,
        prices: { lead_aggregator: { INR: 800 }, service_seo: { INR: 2200 } },
      },
    },
  });
  const a = client();
  const publicData = await a("features");
  assert(!JSON.stringify(publicData).includes("private-fixture-only"));
  assert.equal(
    publicData.moduleRates.rows.find((row) => row[0] === "service_seo")[2],
    2200,
  );
  await a("signup", user("price"));
  const quote = await a("quote", {
    workspace: 1,
    keys: ["lead_aggregator", "service_seo"],
    cycle: "Annual",
    currency: "INR",
    mode: "Native",
    moduleRates: { annualPercent: 90 },
  });
  assert.equal(quote.base, 3600000);
  assert.equal(quote.annual, 720000);
  assert.equal(quote.bundle, 144000);
  assert.equal(quote.tax, 328320);
  assert.deepEqual((await a("state")).quote, quote);
  await a(
    "checkout",
    {
      workspace: 1,
      op: "package",
      provider: "stripe",
      amount: quote.total - 1,
      quote,
    },
    409,
  );
});
test("Unknown module IDs, non-positive prices and out-of-range percentages fail startup", () => {
  for (const modulePricing of [
    { annualPercent: 101 },
    { prices: { bad_key: { INR: 100 } } },
    { prices: { service_seo: { AED: 0 } } },
    { aedTaxPercent: -1 },
  ]) {
    assert.throws(
      () => app(":memory:", Date.now, { billing: { modulePricing } }),
      /modulePricing/,
    );
  }
});
test("Dual verification binds contact, enforces expiry, retries welcome and protects uniqueness", async (t) => {
  let mail,
    wa,
    fail = true;
  const welcomes = [];
  const { client, advance, welcomeTick } = await fixture(t, {
    signupDelivery: {
      email: async (e, c) => {
        mail = c;
      },
      whatsapp: async (p, c) => {
        assert.equal(p, "+919876543210");
        wa = c;
      },
      welcome: async (e, s, text, id) => {
        welcomes.push(id);
        assert.match(text, /Help Centre/);
        if (fail) throw Error("temporary");
      },
    },
  });
  const c = client(),
    b = { ...user("two"), phone: "+91 98765 43210", trial: true };
  await c("signup", { ...b, phone: "invalid" }, 400);
  const start = await c("signup", b);
  assert.equal(start.channel, "email");
  assert.equal(wa, undefined);
  assert(!c.session());
  await c("signup", { ...b, ...start, resend: true }, 429);
  advance(60001);
  const renewed = await c("signup", { ...b, ...start, resend: true });
  assert.notEqual(renewed.challenge, start.challenge);
  await c("signup", { ...b, ...start, code: mail }, 400);
  const second = await c("signup", { ...b, ...renewed, code: mail });
  assert.equal(second.channel, "whatsapp");
  assert(!c.session());
  await c("signup", { ...b, ...second, phone: "+919876543211", code: wa }, 400);
  await c(
    "signup",
    { ...b, ...second, code: wa === "00000000" ? "11111111" : "00000000" },
    400,
  );
  advance(300001);
  await c("signup", { ...b, ...second, code: wa }, 400);
  assert.deepEqual(welcomes, []);
  async function complete(x, body, status) {
    const a = await x("signup", body);
    const w = await x("signup", { ...body, ...a, code: mail });
    await x("signup", { ...body, ...w, code: wa }, status);
    return w;
  }
  const final = await complete(c, b, 200);
  assert(c.session());
  assert.equal((await c("state")).u.security.contact.welcome, "pending");
  await c("signup", { ...b, ...final, code: wa }, 409);
  advance(61000);
  fail = false;
  await welcomeTick();
  await welcomeTick();
  assert.equal(welcomes.length, 2);
  assert.equal(welcomes[0], welcomes[1]);
  assert.deepEqual((await c("state")).u.security.contact, {
    last4: "3210",
    mode: "live",
    welcome: "accepted",
  });
  const other = client();
  await complete(other, { ...user("other"), phone: "+919876543210" }, 409);
  assert(!other.session());
  assert.equal(welcomes.length, 2);
});
test("Registration blocks missing providers, delivery faults and exhausted codes", async (t) => {
  const b = { ...user("unverified"), phone: "+919876543210" };
  const off = await fixture(t, { requireSignupVerification: true });
  await off.client()("signup", b, 503);
  let mail;
  const { client, advance } = await fixture(t, {
    signupDelivery: {
      email: async (e, c) => {
        mail = c;
      },
      whatsapp: async () => {
        throw Error("offline");
      },
      welcome: async () => assert.fail(),
    },
  });
  const c = client(),
    first = await c("signup", b);
  for (let n = 0; n < 5; n++)
    await c(
      "signup",
      { ...b, ...first, code: mail === "00000000" ? "11111111" : "00000000" },
      400,
    );
  await c("signup", { ...b, ...first, code: mail }, 400);
  advance(61000);
  const again = await c("signup", b);
  await c("signup", { ...b, ...again, code: mail }, 503);
  assert(!c.session());
});
test("Google verified email still requires WhatsApp at registration", async (t) => {
  let code;
  const { client } = await fixture(t, {
    google: {
      clientId: "fixture",
      clientSecret: "fixture",
      testExchange: async (r) => ({
        email: "google@example.test",
        sub: "google",
        nonce: r.nonce,
        email_verified: true,
      }),
    },
    signupDelivery: {
      email: async () => assert.fail(),
      whatsapp: async (p, c) => {
        code = c;
      },
      welcome: async () => {},
    },
  });
  const c = client(),
    start = new URL((await c("googlestart")).url);
  await c(
    "/oauth/google?code=fixture&state=" + start.searchParams.get("state"),
    null,
    303,
  );
  const b = { ...user("google"), phone: "+919876543210" };
  const proof = await c("googlelogin", b);
  assert.equal(proof.channel, "whatsapp");
  assert(!c.session());
  await c("googlelogin", { ...b, ...proof, code });
  assert((await c("state")).u.security.linked);
});
test("Meta authentication template and Resend welcome use dedicated payloads", async () => {
  const { platformDelivery } = await import("./verification.js");
  const calls = [];
  const provider = platformDelivery(
    {
      key: "test",
      from: "sender@example.test",
      whatsapp: {
        numberId: "123",
        version: "v23.0",
        template: "verify_login",
        language: "en_US",
        token: "test",
        testOnly: true,
        allowedPhones: ["+919876543210"],
      },
    },
    async (url, o) => {
      calls.push({ url, body: JSON.parse(o.body), headers: o.headers });
      return {
        ok: true,
        json: async () => ({ messages: [{ id: "test" }], id: "accepted" }),
      };
    },
  );
  await provider.email("a@example.test", "01234567");
  await assert.rejects(provider.whatsapp("+919876543219", "12345678"));
  await provider.whatsapp("+919876543210", "01234567");
  await provider.welcome("a@example.test", "Welcome", "Message", "ref");
  assert.equal(calls.length, 3);
  assert.equal(calls[1].body.to, "919876543210");
  assert.deepEqual(
    calls[1].body.template.components.map((x) => x.parameters[0].text),
    ["01234567", "01234567"],
  );
  assert.equal(calls[2].headers["Idempotency-Key"], "signup/ref");
});
test("Help assistant limits context, checks session/workspace, and falls back to public guides", async (t) => {
  let count = 0;
  const { client, advance } = await fixture(t, {
    helpInference: async (init) => {
      const m = JSON.parse(init.body).messages;
      assert(!JSON.stringify(m).includes("contact@example.test"));
      assert(!JSON.stringify(m).includes("9876543210"));
      count++;
      if (count === 2) throw Error("Model unavailable");
      return Response.json({
        message: { content: JSON.stringify({ answer: "Choose + Lead." }) },
      });
    },
  });
  const a = client(),
    id = globalThis.PillarGuides.findIndex((x) => x.screen === "Pipeline");
  const query = {
    ids: [id],
    preferred: id,
    question: "Add a lead contact@example.test +91 9876543210",
    language: "en",
  };
  await a("helpdesk", query, 401);
  await a("signup", user("helpowner"));
  query.workspace = (await a("state")).f.id;
  await a("helpdesk", { ...query, workspace: query.workspace + 1 }, 409);
  await a("helpdesk", { ...query, ids: [9999] }, 400);
  assert.equal((await a("helpdesk", query)).answer, "Choose + Lead.");
  assert.deepEqual(await a("helpdesk", query), { guide: id, answer: "" });
  for (let i = 0; i < 10; i++) await a("helpdesk", query);
  await a("helpdesk", query, 429);
  advance(61000);
  await a("helpdesk", query);
  await a("logout");
  await a("helpdesk", query, 401);
  assert.equal(count, 13);
});

test("Tour checkpoints follow account and workspace, preserving newer steps across devices", async (t) => {
  const { client } = await fixture(t);
  const a = client(),
    phone = client(),
    other = client();
  const userA = user("onboarding"),
    userB = user("oncoworker");
  await a("signup", { ...userA, trial: true });
  await phone("login", userA);
  await other("signup", { ...userB, trial: true });
  const { u, f } = await a("state"),
    b = await other("state");
  const base = { account: u.id, workspace: f.id };
  const step = JSON.stringify(["Real Estate ERP", "Check-in"]);
  const save = { ...base, op: "save", step, revision: 0 };
  await client()("tour", save, 401);
  await a("tour", { ...save, step: "not a step" }, 400);
  await other("tour", save, 409);
  assert.deepEqual(await a("tour", save), { step, revision: 1 });
  assert.deepEqual((await phone("state")).u.tour, { step, revision: 1 });
  assert.deepEqual(
    await phone("tour", { ...save, step: "done", revision: 1 }),
    { step: "done", revision: 2 },
  );
  assert.deepEqual(await a("tour", save), {
    step: "done",
    revision: 2,
    conflict: true,
  });
  assert.deepEqual(await a("tour", { ...base, op: "read" }), {
    step: "done",
    revision: 2,
  });
  const { invite } = await other("invite", {
    workspace: b.f.id,
    email: userA.email,
  });
  await phone("join", { invite });
  await phone("tour", save, 409);
  assert.equal((await phone("state")).u.tour.revision, 0);
  await phone("tour", {
    ...save,
    workspace: b.f.id,
    step: JSON.stringify(["Security", null]),
  });
  assert.equal((await other("state")).u.tour.revision, 0);
  assert.equal((await a("state")).u.tour.step, "done");
  await phone("switch", { id: f.id });
  assert.equal((await phone("state")).u.tour.step, "done");
});
test("Help voice transcription checks sender, bounds input and never submits the draft", async (t) => {
  let calls = 0;
  const { client, advance } = await fixture(t, {
    transcribe: async (kind, buf) => {
      assert.equal(kind, "helpvoice");
      calls++;
      assert.equal(buf.toString(), "fixture");
      return calls === 1 ? "a".repeat(401) : "  लीड कैसे जोड़ें?  ";
    },
  });
  const a = client();
  await a("helpvoice", {}, 401);
  await a("signup", user("voice"));
  const { u, f } = await a("state"),
    body = {
      account: u.id,
      workspace: f.id,
      bytes: Buffer.from("fixture").toString("base64"),
    };
  await a("helpvoice", { ...body, workspace: f.id + 1 }, 409);
  await a("helpvoice", { ...body, account: u.id + 1 }, 409);
  await a("helpvoice", { ...body, bytes: "bad" }, 400);
  await a("helpvoice", body, 422);
  for (let i = 0; i < 5; i++)
    assert.deepEqual(await a("helpvoice", body), { text: "लीड कैसे जोड़ें?" });
  await a("helpvoice", body, 429);
  advance(61000);
  await a("helpvoice", body);
  assert.equal(calls, 7);
});
test("Account voice preferences persist across sessions and stay private", async (t) => {
  const { client } = await fixture(t);
  const a = client(),
    other = client(),
    second = client();
  const data = user("speaker");
  await a("signup", data);
  await other("signup", user("listener"));
  await second("login", data);
  const { u, f } = await a("state");
  const prefs = {
    listen: "hi",
    mic: "hindi",
    speakers: { hi: "Hindi 1", hindi: "Hindi 2", en: "English 1" },
    rate: 1.15,
    automatic: false,
  };
  const body = { workspace: f.id, account: u.id, ...prefs };
  await client()("voiceprefs", body, 401);
  await other("voiceprefs", body, 409);
  const speech = {
    account: u.id,
    workspace: f.id,
    lang: "hi",
    voice: "hf_alpha",
    text: "नमस्ते",
  };
  await client()("speak", speech, 401);
  await other("speak", speech, 409);
  await a("speak", { ...speech, voice: "am_echo" }, 400);
  await a("speak", { ...speech, text: "a".repeat(241) }, 400);
  await a("voiceprefs", { ...body, muted: "false" }, 400);
  await a("voiceprefs", { ...body, muted: true });
  assert.equal((await second("state")).u.voicePrefs.muted, true);
  await a("voiceprefs", { ...body, rate: 8 }, 400);
  await a("voiceprefs", { ...body, mic: "unrecognised" }, 400);
  await a("voiceprefs", { ...body, automatic: "false" }, 400);
  assert.deepEqual(await a("voiceprefs", body), prefs);
  assert.deepEqual((await second("state")).u.voicePrefs, prefs);
  assert.equal((await other("state")).u.voicePrefs, null);
  await second("voiceprefs", { ...body, listen: "en", automatic: true });
  assert.equal((await a("state")).u.voicePrefs.listen, "en");
});
