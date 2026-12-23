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
  const { server, createAdmin, managerTick, bridgeTick } = app(
    ":memory:",
    () => now,
    {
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
    },
  );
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
    createAdmin,
    managerTick,
    bridgeTick,
    webhook,
    time: () => now,
    advance: (n) => (now += n),
    calls: () => called,
  };
}
import { estimate } from "./public/estimate.js";
import { termEnd } from "./monetization.js";
function event(provider, ref, quote, payment = "pay1", id = "evt1") {
  const remote = "remote_" + ref;
  return provider === "stripe"
    ? {
        id,
        livemode: false,
        type: "checkout.session.completed",
        data: {
          object: {
            id: remote,
            mode: "payment",
            payment_status: "paid",
            amount_total: quote.total,
            currency: quote.currency.toLowerCase(),
            payment_intent: payment,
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
              id: payment,
              status: "captured",
              amount: quote.total,
              currency: quote.currency,
            },
          },
        },
      };
}
function refund(provider, payment, q) {
  return provider === "stripe"
    ? {
        id: "refund" + payment,
        livemode: false,
        type: "charge.refunded",
        data: {
          object: {
            payment_intent: payment,
            amount_refunded: q.total,
            currency: q.currency,
          },
        },
      }
    : {
        event: "refund.processed",
        payload: {
          refund: {
            entity: {
              payment_id: payment,
              amount: q.total,
              currency: q.currency,
            },
          },
        },
      };
}
async function setup(t, opts) {
  const fx = await fixture(t, opts),
    c = fx.client(),
    admin = fx.client(),
    other = fx.client();
  await fx.createAdmin(user("agency").email, user("agency").password);
  await admin("login", user("agency"));
  await c("signup", user("owner"));
  await other("signup", user("other"));
  const workspace = (await c("state")).f.id;
  const quote = async (keys, currency = "INR", cycle = "Monthly") =>
    c("quote", { workspace, keys, mode: "Native", currency, cycle });
  const order = (q, provider = "stripe", extra = {}, status = 200) =>
    c(
      "checkout",
      {
        workspace,
        op: "package",
        provider,
        amount: q.total,
        quote: q,
        ...extra,
      },
      status,
    );
  return { ...fx, c, admin, other, workspace, quote, order };
}
for (const provider of ["stripe", "razorpay"])
  test(
    provider +
      " verified package, scoped services, kickoff, admin routing, replay and refund",
    async (t) => {
      const { workspace, quote, order, c, other, webhook, calls, admin } =
        await setup(t);
      const q = await quote(
        ["lead_aggregator", "whatsapp_ai", "service_video", "service_seo"],
        provider === "stripe" ? "AED" : "INR",
        "Annual",
      );
      assert(q.bundle && q.annual);
      await order(q, provider, { amount: q.total - 1 }, 409);
      const { url } = await order(q, provider);
      assert.equal((await order(q, provider)).url, url);
      assert.equal(calls(), 1);
      const ref = url.split("/").at(-1),
        body = event(provider, ref, q);
      await webhook(provider, "evt1", body, 400, true);
      await webhook(
        provider,
        "evt1",
        event(provider, ref, { ...q, currency: "USD" }),
        409,
      );
      assert.equal((await admin("state")).agency.tasks.length, 0);
      await webhook(provider, "evt1", body);
      await webhook(provider, "evt1", body);
      await webhook(provider, "evt2", event(provider, ref, q, "pay1", "evt2"));
      const s = await c("state");
      assert.deepEqual(s.f.features, q.keys);
      assert.equal(s.billing.balance, 0);
      assert.equal(s.billing.packages[0].tasks.length, 2);
      assert.equal((await other("state")).billing.packages.length, 0);
      await other("packagepdf", { ref, workspace }, 403);
      const pdf = await c("packagepdf", { ref, workspace });
      assert.equal(pdf.mime, "application/pdf");
      const invoices = (await c("bridge", { workspace, op: "state" })).invoices;
      assert.equal(invoices.length, 1);
      assert.equal(invoices[0].currency, q.currency);
      assert.equal(invoices[0].amount, q.total);
      assert.equal(
        (await c("bridge", { workspace, op: "invoice", ref: invoices[0].ref }))
          .mime,
        "application/pdf",
      );
      const board = (await admin("state")).agency;
      assert.equal(board.tasks.length, 2);
      const task = board.tasks[0];
      assert.equal(task.assignee, board.users[0].id);
      const action = { id: workspace, ref: task.ref, version: 1, op: "Start" };
      await c("delivery", action, 403);
      await admin("delivery", action);
      await admin("delivery", action, 409);
      await admin("delivery", { ...action, version: 2, op: "Complete" }, 403);
      await admin("delivery", {
        ...action,
        version: 2,
        op: "Submit",
        note: "Ready for review",
      });
      await c("acceptdelivery", {
        ...action,
        workspace,
        version: 3,
        op: "Approve",
      });
      const campaign = (await c("growth", { op: "state", workspace }))
        .campaigns[0];
      assert.deepEqual(campaign.services, ["seo", "video"]);
      await c(
        "growth",
        {
          workspace,
          op: "create",
          name: "Other",
          network: "Meta",
          external: "bad",
          project: campaign.project,
          editor: s.u.id,
          ads: true,
        },
        403,
      );
      await c("erp", { workspace, op: "vault" }, 403);
      await order(q, provider, {}, 409);
      await webhook(provider, "refund1", refund(provider, "pay1", q));
      assert.equal(
        (await c("bridge", { workspace, op: "state" })).invoices[0].amount,
        -q.total,
      );
      const end = await c("state");
      assert.equal(end.f.plan, "Free");
      assert.deepEqual(end.f.features, []);
      assert.equal(end.billing.balance, 0);
      await c("growth", { workspace, op: "state" }, 403);
      await c(
        "ai",
        { workspace, op: "new", name: "Blocked", phone: "9123456789" },
        403,
      );
    },
  );
test("service-only package, add-on, independent expiry, currency and price validation", async (t) => {
  const { workspace, quote, order, c, webhook, advance } = await setup(t, {
    packageOnly: true,
  });
  await c("growth", { workspace, op: "state" }, 403);
  const q = await quote(["service_social"], "AED");
  await order(q, "razorpay", {}, 400);
  const q2 = await quote(["service_ads"], "INR", "Annual");
  await order(q, "stripe", {}, 409);
  const ref = (await order(q2)).url.split("/").at(-1);
  await webhook("stripe", "evt1", event("stripe", ref, q2));
  const q3 = await quote(["service_social"]);
  const ref2 = (await order(q3)).url.split("/").at(-1);
  await webhook("stripe", "evt2", event("stripe", ref2, q3, "pay2", "evt2"));
  assert.equal((await c("state")).f.features.length, 2);
  advance(32 * 86400000);
  await c("login", user("owner"));
  const s = await c("state");
  assert.deepEqual(s.f.features, ["service_ads"]);
  assert.equal(s.f.plan, "Growth");
  assert.equal(
    (await c("growth", { workspace, op: "state" })).campaigns.length,
    1,
  );
  advance(336 * 86400000);
  await c("login", user("owner"));
  assert.deepEqual((await c("state")).f.features, []);
});
test("calendar term end clamps month boundaries", () => {
  assert.equal(
    termEnd(Date.UTC(2024, 0, 31), "Monthly"),
    Date.UTC(2024, 1, 29),
  );
  assert.equal(termEnd(Date.UTC(2024, 1, 29), "Annual"), Date.UTC(2025, 1, 28));
});
test("software additions prorate on remaining days and expire with the base order", async (t) => {
  const { workspace, quote, order, c, webhook, advance } = await setup(t);
  const q = await quote(["lead_aggregator"]);
  const ref = (await order(q)).url.split("/").at(-1);
  await webhook("stripe", "evt1", event("stripe", ref, q));
  advance(11 * 86400000);
  await c("login", user("owner"));
  const add = await quote(["inventory_clp"]);
  assert.equal(add.remaining, add.days - 11);
  assert.equal(add.base, Math.round((999900 * add.remaining) / add.days));
  assert.equal(add.baseOrder, ref);
  await c("crm", { workspace, op: "stock" }, 403);
  const ref2 = (await order(add)).url.split("/").at(-1);
  await webhook("stripe", "evt2", event("stripe", ref2, add, "pay2", "evt2"));
  await c("crm", { workspace, op: "stock" });
  const s = await c("state");
  assert.equal(s.billing.packages[0].paidto, s.billing.packages[1].paidto);
  await webhook("stripe", "refund", refund("stripe", "pay1", q));
  await c("crm", { workspace, op: "stock" }, 403);
  assert(
    (await c("state")).billing.packages.some((x) => x.status === "Review"),
  );
});
test("refund before payment cannot activate service or create an agency task", async (t) => {
  const { quote, order, webhook, c, admin } = await setup(t);
  const q = await quote(["service_ads"]);
  const ref = (await order(q)).url.split("/").at(-1);
  await webhook("stripe", "refund", refund("stripe", "pay1", q));
  await webhook("stripe", "evt1", event("stripe", ref, q));
  assert.equal((await c("state")).billing.packages[0].status, "Review");
  assert.equal((await admin("state")).agency.tasks.length, 0);
});
test("Stripe adapter sends AED amount and product without a subscription or credit purchase", async () => {
  let sent;
  const g = gateways(config, "https://crm.example.test", check, undefined, {
    checkout: {
      sessions: {
        create: async (opts) => {
          sent = opts;
          return { id: "cs1", url: "https://checkout.stripe.com/foo" };
        },
      },
    },
  });
  const q = estimate({
    keys: ["service_video"],
    currency: "AED",
    mode: "Native",
    cycle: "Annual",
  });
  await g.create({
    provider: "stripe",
    amount: q.total,
    package: q,
    ref: "order",
    untilms: Date.now() + 3600000,
  });
  assert.equal(sent.mode, "payment");
  assert.equal(sent.line_items[0].price_data.currency, "aed");
  assert.equal(sent.line_items[0].price_data.unit_amount, q.total);
  assert.match(sent.line_items[0].price_data.product_data.name, /package/);
});
test("unrecognized payment keys never allow implicit live package sales", async (t) => {
  const { order, quote, calls } = await setup(t, {
    billing: { stripe: { key: "rk_live_fixture" } },
  });
  await order(await quote(["service_video"]), "stripe", {}, 409);
  assert.equal(calls(), 0);
});
test("Phase 24 capacity, team isolation, overdue routing, client review and revocation", async (t) => {
  const { workspace, admin, c, other, quote, order, webhook, advance } =
    await setup(t);
  const worker = (await other("state")).u;
  const profile = {
    op: "save",
    uid: worker.id,
    email: worker.email,
    capacity: 1,
    skill: "all",
  };
  await other("staff", profile, 403);
  await admin("staff", profile);
  const q = await quote(["service_ads", "service_video"]);
  const ref = (await order(q)).url.split("/").at(-1);
  await webhook("stripe", "evt1", event("stripe", ref, q));
  const board = async () => (await admin("state")).agency;
  const list = (await board()).tasks;
  assert.equal(list.filter((x) => x.assignee === worker.id).length, 1);
  const task = list.find((x) => x.assignee === worker.id);
  const queue = list.find((x) => !x.assignee);
  assert(queue);
  const action = { id: workspace, ref: task.ref, version: 1, op: "Start" };
  await other("delivery", { ...action, ref: queue.ref }, 403);
  await admin(
    "delivery",
    { ...action, ref: queue.ref, op: "assign", assignee: worker.id },
    409,
  );
  await other("delivery", action);
  advance(2 * 86400000 + 1);
  await admin("login", user("agency"));
  assert.equal((await board()).tasks.find((x) => x.ref === task.ref).level, 1);
  advance(86400000);
  await admin("login", user("agency"));
  await c("login", user("owner"));
  await other("login", user("other"));
  const escalated = (await board()).tasks.find((x) => x.ref === task.ref);
  assert.equal(escalated.level, 2);
  assert.equal(
    (await board()).tasks.find((x) => x.ref === task.ref).version,
    escalated.version,
  );
  const sub = {
    ...action,
    op: "Submit",
    note: "preview",
    version: escalated.version,
  };
  await other("delivery", { ...sub, url: "javascript:alert(1)" }, 400);
  await other("delivery", sub);
  const review = {
    ...action,
    workspace,
    op: "Approve",
    version: sub.version + 1,
  };
  await other("acceptdelivery", review, 403);
  await c("acceptdelivery", { ...review, op: "Revise" }, 400);
  await c("acceptdelivery", review);
  await c("acceptdelivery", review, 409);
  assert.equal(
    (await board()).tasks.find((x) => x.ref === queue.ref).assignee,
    worker.id,
  );
  await admin("staff", { ...profile, op: "remove" });
  assert.equal((await other("state")).u.agency, undefined);
  await other("delivery", { ...action, ref: queue.ref, version: 2 }, 403);
});
for (const provider of ["stripe", "razorpay"])
  test(
    "Phase 24 " +
      provider +
      " recurring periods, payment failure, replay and cancellation",
    async (t) => {
      const {
        workspace,
        c,
        admin,
        other,
        order,
        quote,
        webhook,
        time,
        advance,
      } = await setup(t);
      const annual = provider === "stripe";
      const q = await quote(
        ["service_seo"],
        "INR",
        annual ? "Annual" : "Monthly",
      );
      const ref = (await order(q, provider, { recurring: true })).url
        .split("/")
        .at(-1);
      const state = async () => (await c("state")).billing.packages[0];
      const duration = (annual ? 365 : 30) * 86400;
      const start = Math.floor(time() / 1000);
      const deliver = async (
        id,
        n,
        failed = false,
        status = 200,
        amount = q.total,
      ) => {
        const s = start + n * duration,
          e = s + duration;
        const body = annual
          ? {
              id,
              type: failed
                ? "invoice.payment_failed"
                : "invoice.payment_succeeded",
              livemode: false,
              data: {
                object: {
                  id: "inv" + n,
                  currency: "inr",
                  amount_paid: amount,
                  subscription_details: {
                    subscription: "sub1",
                    metadata: { order: ref },
                  },
                  lines: { data: [{ period: { start: s, end: e } }] },
                },
              },
            }
          : {
              event: failed ? "subscription.pending" : "subscription.charged",
              payload: {
                subscription: {
                  entity: {
                    id: "remote_" + ref,
                    notes: { order: ref },
                    current_start: s,
                    current_end: e,
                  },
                },
                payment: {
                  entity: {
                    id: "pay" + n,
                    status: "captured",
                    currency: "INR",
                    amount,
                  },
                },
              },
            };
        await webhook(provider, id, body, status);
      };
      await webhook(provider, "fake", event(provider, ref, q), 409);
      await deliver("wrong", 0, false, 409, 1);
      await deliver("first", 0);
      await deliver("first", 0);
      await deliver("same", 0);
      assert.equal((await state()).cycles, 1);
      assert.equal((await state()).tasks.length, 1);
      advance(duration * 1000 + 1000);
      await admin("login", user("agency"));
      await c("login", user("owner"));
      await other("login", user("other"));
      await deliver("failed", 1, true);
      assert.equal((await state()).status, "Past due");
      assert.deepEqual((await c("state")).f.features, []);
      await deliver("second", 1);
      const paid = await state();
      assert.equal(paid.status, "Active");
      assert.equal(paid.cycles, 2);
      assert.equal(paid.payments.length, 2);
      assert.equal(paid.tasks.length, 2);
      assert.equal((await admin("state")).agency.tasks.length, 2);
      const cancel = { workspace, op: "stopPackage", ref };
      await other(
        "checkout",
        { ...cancel, workspace: (await other("state")).f.id },
        409,
      );
      await c("checkout", cancel);
      assert.equal((await state()).renewal, "Ending");
      assert.equal((await state()).status, "Active");
      advance(duration * 1000);
      await c("login", user("owner"));
      assert.equal((await state()).status, "Expired");
      await deliver("late", 2);
      assert.equal((await state()).cycles, 2);
    },
  );
test("Phase 24 gateways build recurring annual package with scoped metadata", async () => {
  const requests = [];
  const g = gateways(
    config,
    "https://crm.example.test",
    check,
    async (url, o) => {
      requests.push(JSON.parse(o.body));
      return {
        ok: true,
        json: async () => ({ id: "mock", short_url: "https://rzp.io/mock" }),
      };
    },
    {
      checkout: {
        sessions: {
          create: async (opts) => {
            requests.push(opts);
            return { id: "mock", url: "https://checkout.stripe.com/mock" };
          },
        },
      },
    },
  );
  for (const provider of ["stripe", "razorpay"])
    await g.create({
      ref: "order",
      provider,
      recurring: true,
      package: { cycle: "Annual", currency: "INR", keys: ["service_social"] },
      amount: 100000,
      untilms: Date.now() + 3600000,
    });
  assert.equal(requests[0].mode, "subscription");
  assert.equal(requests[0].line_items[0].price_data.recurring.interval, "year");
  assert.equal(requests[0].subscription_data.metadata.order, "order");
  assert.equal(requests[1].period, "yearly");
  assert.equal(requests[2].total_count, 5);
});
test("Phase 24 live one-off permission cannot enable renewals", async (t) => {
  const { quote, order, calls } = await setup(t, {
    billing: { stripe: { key: "sk_live_fixture" }, allowLivePackages: true },
  });
  await order(await quote(["service_ads"]), "stripe", { recurring: true }, 409);
  assert.equal(calls(), 0);
});
test("Phase 24 workspace owners cannot receive their own delivery assignments", async (t) => {
  const { c, admin, workspace, quote, order, webhook } = await setup(t);
  const { u } = await c("state");
  await admin("staff", {
    op: "save",
    uid: u.id,
    email: u.email,
    skill: "all",
    capacity: 2,
  });
  const q = await quote(["service_social"]);
  const ref = (await order(q)).url.split("/").at(-1);
  await webhook("stripe", "evt1", event("stripe", ref, q));
  const task = (await admin("state")).agency.tasks[0];
  assert.equal(task.assignee, null);
  assert.equal((await c("state")).u.agency.tasks.length, 0);
  await admin(
    "delivery",
    { id: workspace, ref: task.ref, version: 1, op: "assign", assignee: u.id },
    409,
  );
});
async function managed(t, generate) {
  const fx = await setup(t, { writeCreative: generate });
  const { workspace, c, order, quote, webhook } = fx;
  const q = await quote(
    ["service_ads", "service_social", "service_video", "service_seo"],
    "INR",
    "Annual",
  );
  const ref = (await order(q)).url.split("/").at(-1);
  await webhook("stripe", "paid", event("stripe", ref, q));
  const campaign = (await c("state")).billing.packages[0].campaign;
  const manage = (op, data = {}, status = 200) =>
    c("manager", { workspace, ref, op, ...data }, status);
  await manage("enable", { language: "English" }, 409);
  await c("growth", {
    workspace,
    op: "brief",
    campaign,
    goal: "Plan site visits",
    audience: "Buyers",
    access: "Private access information",
  });
  await manage("enable", { language: "English" });
  return { ...fx, ref, campaign, manage };
}
test("Phase 25 monthly service work, credit metering, QA, signed-in reports and Growth drafts", async (t) => {
  const inputs = [];
  const {
    c,
    workspace,
    managerTick,
    admin,
    other,
    ref,
    manage,
    campaign,
    advance,
  } = await managed(t, async (facts) => {
    inputs.push(facts);
    return {
      headline: "Preview the neighbourhood",
      caption: "Guaranteed return with your visit today",
      cta: "Plan a visit",
      engine: "Fixture",
    };
  });
  await other(
    "manager",
    { op: "state", ref, workspace: (await other("state")).f.id },
    403,
  );
  await other("clientreport", { ref, workspace }, 403);
  await c("growth", {
    op: "spend",
    workspace,
    campaign,
    amount: 500,
    clicks: 10,
    reference: "audit25",
  });
  await manage("tracking", {
    network: "Meta",
    external: "sample-id25",
    budget: 450,
  });
  await manage(
    "tracking",
    { network: "Google", external: "different", budget: 1000 },
    409,
  );
  const report = await manage("state");
  assert.equal(report.tracking.budget, 45000);
  assert.match(report.plan, /Budget reached/);
  assert(
    report.lines.some(
      (l) => l.includes("INR 500.00") && l.includes("Clicks 10"),
    ),
  );
  assert.equal(
    (await c("clientreport", { workspace, ref })).mime,
    "application/pdf",
  );
  for (let i = 0; i < 6; i++) await managerTick();
  assert.equal(inputs.length, 4);
  assert(!JSON.stringify(inputs).includes("Private access"));
  assert((await manage("state")).tasks.every((x) => x.phase === "Needs edits"));
  const tasks = (await admin("state")).agency.tasks;
  const task = tasks.find((t) => t.key === "service_social");
  assert(tasks.find((t) => t.key === "service_seo").draft.article.length > 200);
  assert(tasks.find((t) => t.key === "service_ads").draft.plan);
  assert(!JSON.stringify((await c("state")).billing).includes("Guaranteed"));
  const op = (op, version, data = {}, status = 200) =>
    admin(
      "delivery",
      { op, id: workspace, ref: task.ref, version, ...data },
      status,
    );
  await op("Start", task.version);
  await op("Submit", task.version + 1, { note: "Ready" }, 409);
  await op("Edit", task.version + 1, {
    headline: "Project preview",
    caption: "Meet our team and plan your next project visit.",
    cta: "Contact us",
  });
  await op("Submit", task.version + 2, { note: "Ready" });
  await manage("apply", { task: task.ref }, 409);
  await c("acceptdelivery", {
    workspace,
    ref: task.ref,
    op: "Approve",
    version: task.version + 3,
  });
  await manage("apply", { task: task.ref });
  await manage("apply", { task: task.ref }, 409);
  assert.equal(
    (await c("growth", { workspace, op: "state" })).campaigns[0].cards[0]
      .status,
    "Draft",
  );
  await manage("pause");
  advance(65 * 86400000);
  await c("login", user("owner"));
  assert.equal((await manage("state")).tasks.length, 12);
  assert.equal((await manage("state")).tasks.length, 12);
  await managerTick();
  assert.equal(inputs.length, 4);
});
test("Phase 25 pause prevents late drafts from reaching staff", async (t) => {
  let resolve, started;
  const wait = new Promise((r) => (started = r));
  const fx = await managed(t, async () => {
    started();
    return new Promise((r) => (resolve = r));
  });
  const work = fx.managerTick();
  await wait;
  await fx.manage("pause");
  resolve({
    headline: "Late",
    caption: "This campaign must never be published",
    cta: "Contact",
    engine: "Fixture",
  });
  await work;
  assert(!(await fx.admin("state")).agency.tasks.some((x) => x.draft));
});
test("Phase 25 calendar anchors survive shorter February", () => {
  assert.equal(
    termEnd(Date.UTC(2028, 0, 31), "Monthly", 2),
    Date.UTC(2028, 2, 31),
  );
});
test("Phase 25 limited credits, manual retry and stale task protection", async (t) => {
  let n = 0;
  const { admin, managerTick, manage } = await managed(t, async () => {
    n++;
    return {
      headline: "New",
      caption: "Explore the project with our team today",
      cta: "Plan a visit",
      engine: "Fixture",
    };
  });
  const plan = (await admin("state")).plans.find((p) => p.name === "Growth");
  await admin("edit", { ...plan, credits: 1 });
  for (let i = 0; i < 5; i++) await managerTick();
  assert.equal(n, 1);
  const tasks = (await manage("state")).tasks;
  assert.equal(
    tasks.filter((t) => t.phase === "Allowance exhausted").length,
    3,
  );
  const task = tasks.find((t) => t.phase === "Checks passed");
  await manage("reset", { task: task.ref, version: task.version - 1 }, 409);
  await manage("reset", { task: task.ref, version: task.version });
  await managerTick();
  assert.equal(n, 1);
});
test("Phase 32 approved invoice relay handles signed charge, replay and reversal once", async (t) => {
  const sent = [];
  const { c, workspace, quote, order, webhook, bridgeTick, advance } =
    await setup(t, {
      manualBridge: true,
      integrations: {
        1: {
          billingmail: {
            secret: "test-secret-for-billing-only-00001",
            url: "https://billing.example.test/send",
          },
        },
      },
      transport: async (url, o) => {
        sent.push(JSON.parse(o.body));
        return Response.json({ ok: true });
      },
    });
  const api = (op, b = {}) => c("bridge", { workspace, op, ...b });
  const key = "billingmail",
    binding = (await api("state")).connectors.find(
      (x) => x.key === key,
    ).binding;
  await api("toggle", { key, binding, confirm: "ENABLE" });
  advance(1000);
  const q = await quote(["lead_aggregator", "native_lite_crm"]);
  const { url } = await order(q);
  const ref = url.split("/").at(-1);
  await webhook("stripe", "evt1", event("stripe", ref, q));
  await bridgeTick();
  await bridgeTick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].recipient, user("owner").email);
  assert.equal(sent[0].document.mime, "application/pdf");
  await webhook("stripe", "refund1", refund("stripe", "pay1", q));
  await bridgeTick();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].data.amount, -q.total);
});
test("Phase 33 signed sandbox charge produces stable GST draft and linked credit note", async (t) => {
  const party = {
    name: "Demo",
    stateName: "Punjab",
    state: "03",
    address: "Test address",
    gstin: "03ABCDE1234F1Z5",
  };
  const gst = {
    seller: party,
    buyer: party,
    place: { code: "03", name: "Punjab" },
    rate: 18,
    sac: "998314",
  };
  const { c, other, workspace, quote, order, webhook } = await setup(t, {
    vendors: { workspaces: { 1: { gst } } },
  });
  const q = await quote(["lead_aggregator", "native_lite_crm"]);
  const { url } = await order(q);
  const ref = url.split("/").at(-1);
  await webhook("stripe", "evt1", event("stripe", ref, q));
  const commercial = async () =>
    (await c("bridge", { op: "state", workspace })).invoices[0].ref;
  const draft = { workspace, op: "gst", ref: await commercial() };
  await other("vendor", draft, 403);
  for (let i = 0; i < 2; i++)
    assert.equal((await c("vendor", draft)).mime, "application/pdf");
  const list = async () =>
    (await c("vendor", { workspace, op: "state" })).documents;
  assert.equal((await list()).length, 1);
  await webhook("stripe", "refund1", refund("stripe", "pay1", q));
  await c("vendor", { ...draft, ref: await commercial() });
  assert.equal((await list()).length, 2);
  assert.match((await list())[1].serial, /^C/);
});
test("Phase 33 Meta embedded signup checks business membership, single use and inbound first", async (t) => {
  const calls = [];
  const meta = {
    appId: "123",
    configId: "345",
    secret: "fixture",
    verify: "mock",
    version: "v27.0",
    send: true,
  };
  const transport = async (url, opts) => {
    calls.push([url, opts]);
    if (url.includes("oauth/access_token"))
      return Response.json({ access_token: "private-fixture-token" });
    if (url.includes("/phone_numbers"))
      return Response.json({ data: [{ id: "700", status: "PENDING" }] });
    return Response.json({ success: true });
  };
  const { c, other, workspace } = await setup(t, {
    vendors: { meta },
    transport,
  });
  await c("trial", { workspace });
  const api = (op, b = {}, status) =>
    c("vendor", { workspace, op, ...b }, status);
  const { nonce } = await api("start");
  const details = {
    nonce,
    number: "700",
    waba: "600",
    pin: "123456",
    code: "test-code",
  };
  await other("vendor", { workspace, op: "finish", ...details }, 403);
  await api("finish", { ...details, number: "901" }, 409);
  await api("finish", details, 403);
  await api("finish", { ...details, nonce: (await api("start")).nonce });
  const state = await api("state");
  assert(state.linked && !state.send);
  assert.equal(JSON.stringify(state).includes("private-fixture-token"), false);
  assert.equal(calls.filter(([u]) => u.endsWith("/register")).length, 1);
  assert.equal(
    JSON.parse(calls.at(-1)[1].body).override_callback_uri,
    "https://crm.example.test/whatsapp/1",
  );
  await api("inbox", { confirm: "SEND" });
  assert((await api("state")).send);
  await api("inbox", { confirm: "STOP" });
  assert(!(await api("state")).send);
});
test("Phase 33 native Zoho and Tally voucher handoff records provider acceptance once", async (t) => {
  const calls = [];
  const vendors = {
    workspaces: {
      1: {
        tally: {
          company: "Test",
          accounts: { Bank: "Bank" },
          parties: { 1: "Party" },
          post: true,
          url: "http://127.0.0.1:9000",
        },
        zoho: {
          post: true,
          region: "in",
          organization: "100",
          clientId: "test",
          clientSecret: "secret",
          refreshToken: "fixture",
          deals: { 1: { customer: "21", invoice: "31" } },
        },
      },
    },
  };
  const { c, workspace, time } = await setup(t, {
    vendors,
    transport: async (url, o) => {
      calls.push({ url, o });
      if (url.includes("accounts.zoho"))
        return Response.json({ access_token: "mock" });
      if (url.includes("zohoapis"))
        return Response.json({ code: 0, payment: { payment_id: "501" } });
      return new Response(
        "<RESPONSE><CREATED>1</CREATED><ERRORS>0</ERRORS></RESPONSE>",
      );
    },
  });
  await c("trial", { workspace });
  const crm = (op, b) => c("crm", { op, workspace, ...b });
  const project = (await crm("project", { name: "Demo" })).id;
  await crm("unit", { project, label: "A", layout: "Studio", price: 150000 });
  const lead = (await crm("lead", { name: "Customer", phone: "917777777777" }))
    .id;
  const unit = (await c("state")).crm.units[0].id;
  const deal = (
    await crm("book", { unit, lead, price: 150000, due: time() + 86400000 })
  ).id;
  await crm("payment", {
    deal,
    amount: 12500,
    method: "Bank",
    reference: "Test ref",
  });
  const xml = await c("vendor", { workspace, op: "xml", receipt: 1 });
  assert.equal(xml.mime, "application/xml");
  for (const target of ["zoho", "tally"]) {
    const data = { workspace, op: "post", receipt: 1, target, confirm: "POST" };
    assert.equal((await c("vendor", data)).posting, "Accepted");
    await c("vendor", data, 409);
  }
  assert.equal(calls.length, 3);
  assert.equal(JSON.parse(calls[1].o.body).invoices[0].amount_applied, 12500);
  assert.match(calls[2].o.body, /VOUCHER/);
});

test("Phase 36 owner lead actions verify membership and version, historical forecasts exclude later cancellations", async (t) => {
  const { c, workspace, time, advance, other } = await setup(t, {});
  await c("trial", { workspace });
  const crm = (op, b = {}, status) => c("crm", { op, workspace, ...b }, status);
  const { id: project } = await crm("project", { name: "Test" });
  await crm("unit", { project, label: "S36", layout: "2 BHK", price: 200000 });
  const { id: lead } = await crm("lead", {
    name: "Buyer",
    phone: "9900045000",
    budget: 200000,
  });
  const state = async () => (await c("state")).crm;
  const item = (await state()).leads[0];
  await other(
    "crm",
    { workspace, op: "reminder", lead, rev: item.rev, minutes: 10 },
    409,
  );
  await crm("reminder", { lead, rev: item.rev, minutes: 10 });
  assert.equal((await state()).leads[0].follow, time() + 600000);
  await crm("reassign", { lead, rev: item.rev, agent: item.agent }, 409);
  await crm("reassign", { lead, rev: item.rev + 1, agent: 999 }, 400);
  await crm("reassign", { lead, rev: item.rev + 1, agent: item.agent });
  const report = async () =>
    (await c("bi", { op: "report", workspace })).forecast;
  const original = await report();
  assert.equal(original.history.length, 0);
  advance(2000);
  const { id: deal } = await crm("book", {
    unit: (await state()).units[0].id,
    lead,
    price: 200000,
    due: time() + 86400000,
  });
  await report();
  advance(31 * 86400000);
  await c("login", user("owner"));
  const history = (await report()).history;
  assert.equal(history.length, 1);
  assert.equal(history[0].predicted, original.base);
  assert.equal(history[0].actual, 20000000);
  assert.equal(history[0].error, 20000000 - original.base);
});
test("Phase 36 interrupted accounting handoff requires evidence and never reposts", async (t) => {
  const { c, workspace, time } = await setup(t, {
    vendors: {
      workspaces: {
        1: {
          tally: {
            company: "Demo",
            url: "http://127.0.0.1:9000",
            accounts: { Bank: "Bank" },
            parties: { 1: "Buyer" },
            post: true,
          },
        },
      },
    },
    transport: async () => {
      throw Error("provider timeout");
    },
  });
  await c("trial", { workspace });
  const crm = (op, b) => c("crm", { workspace, op, ...b });
  const { id: project } = await crm("project", { name: "Test" });
  await crm("unit", { project, label: "A", layout: "2 BHK", price: 100000 });
  const { id: lead } = await crm("lead", { name: "Test", phone: "9922222200" });
  const { id: deal } = await crm("book", {
    unit: (await c("state")).crm.units[0].id,
    lead,
    price: 100000,
    due: time() + 86400000,
  });
  await crm("payment", {
    deal,
    amount: 1000,
    method: "Bank",
    reference: "Test receipt",
  });
  const v = (op, data = {}, status) =>
    c(
      "vendor",
      { workspace, op, receipt: 1, target: "tally", confirm: "POST", ...data },
      status,
    );
  assert.equal((await v("post")).posting, "Review");
  const evidence = { outcome: "Matched", evidence: "ledger #35" };
  assert.equal((await v("resolve", evidence)).posting, "Matched");
  await v("resolve", evidence, 409);
  await v("post", {}, 409);
});
