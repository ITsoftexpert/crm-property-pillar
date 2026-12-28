import Stripe from "stripe";
import { createHmac, timingSafeEqual } from "node:crypto";

export function paymentMode(cfg) {
  const mode = cfg.mode || "sandbox";
  if (!["live", "sandbox"].includes(mode))
    throw Error("Invalid payment environment");
  const prefix = mode === "live" ? "live" : "test";
  if (
    (cfg.stripe &&
      (!cfg.stripe.key?.startsWith("sk_" + prefix + "_") ||
        !cfg.stripe.webhook)) ||
    (cfg.razorpay &&
      (!cfg.razorpay.id?.startsWith("rzp_" + prefix + "_") ||
        !cfg.razorpay.key ||
        !cfg.razorpay.webhook))
  )
    throw Error("Invalid or mixed payment credentials");
  return mode;
}
export function gateways(
  config,
  origin,
  check,
  transport = fetch,
  stripeClient = null,
) {
  paymentMode(config);
  const stripe =
    stripeClient ||
    (config.stripe
      ? new Stripe(config.stripe.key, { maxNetworkRetries: 1, timeout: 12000 })
      : null);
  const razor = config.razorpay;
  const providers = [];
  if (origin && stripe && config.stripe.webhook) providers.push("stripe");
  if (origin && razor?.id && razor.key && razor.webhook)
    providers.push("razorpay");
  async function request(path, data, method = "POST") {
    const response = await transport("https://api.razorpay.com/v1/" + path, {
      method,
      headers: {
        "content-type": "application/json",
        authorization:
          "Basic " + Buffer.from(razor.id + ":" + razor.key).toString("base64"),
      },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    if (!response.ok) throw Error("Razorpay request declined");
    return response.json();
  }
  async function create(o) {
    const plan = !!o.plan || !!o.recurring;
    const annual = o.recurring && o.package?.cycle === "Annual";
    const title = o.package
      ? "Pillar " +
        o.package.cycle +
        " package · " +
        o.package.keys.length +
        " modules"
      : plan
        ? "Pillar " + o.plan
        : "Pillar " + o.credits + " AI credits";
    const metadata = { order: o.ref };
    if (o.provider === "stripe") {
      const session = await stripe.checkout.sessions.create(
        {
          mode: plan ? "subscription" : "payment",
          client_reference_id: o.ref,
          success_url: origin + "/#billing",
          cancel_url: origin + "/#billing",
          expires_at: Math.floor(o.untilms / 1000),
          metadata,
          ...(plan
            ? { subscription_data: { metadata } }
            : { payment_intent_data: { metadata } }),
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: o.package?.currency.toLowerCase() || "inr",
                product_data: { name: title },
                unit_amount: o.amount,
                ...(plan
                  ? { recurring: { interval: annual ? "year" : "month" } }
                  : {}),
              },
            },
          ],
        },
        { idempotencyKey: o.ref },
      );
      return { remote: session.id, url: session.url };
    }
    const common = { expire_by: Math.floor(o.untilms / 1000), notes: metadata };
    if (plan) {
      const item = await request("plans", {
        period: annual ? "yearly" : "monthly",
        interval: 1,
        item: { name: title, amount: o.amount, currency: "INR" },
      });
      const sub = await request("subscriptions", {
        ...common,
        plan_id: item.id,
        total_count: annual ? 5 : 60,
        quantity: 1,
        customer_notify: 0,
      });
      return { remote: sub.id, url: sub.short_url };
    }
    const link = await request("payment_links", {
      ...common,
      amount: o.amount,
      currency: "INR",
      description: title,
      reference_id: o.ref,
      accept_partial: false,
      callback_url: origin + "/",
      callback_method: "get",
    });
    return { remote: link.id, url: link.short_url };
  }
  async function cancel(o) {
    if (o.provider === "stripe") {
      const sub = await stripe.subscriptions.update(
        o.subscription,
        { cancel_at_period_end: true },
        { idempotencyKey: o.ref + "-end" },
      );
      if (!sub.cancel_at_period_end) throw Error("Cancellation not scheduled");
    } else
      await request(
        "subscriptions/" + encodeURIComponent(o.subscription) + "/cancel",
        { cancel_at_cycle_end: 1 },
      );
  }
  function decode(provider, body, headers) {
    check(providers.includes(provider), "Unavailable", 404);
    let event, id;
    try {
      if (provider === "stripe") {
        event = stripe.webhooks.constructEvent(
          body,
          headers["stripe-signature"],
          config.stripe.webhook,
        );
        check(event.livemode === config.stripe.key.startsWith("sk_live_"));
        id = event.id;
      } else {
        const sig = createHmac("sha256", razor.webhook)
          .update(body)
          .digest("hex");
        const supplied = Buffer.from(headers["x-razorpay-signature"] || "");
        check(
          supplied.length === 64 && timingSafeEqual(Buffer.from(sig), supplied),
        );
        event = JSON.parse(body);
        id = headers["x-razorpay-event-id"];
        if (razor.account) check(razor.account === event.account_id);
      }
      check(typeof id === "string" && id.length > 0 && id.length <= 255);
    } catch {
      check(false, "Invalid billing signature or event.", 400);
    }
    const base = { provider, id };
    if (provider === "stripe") {
      const obj = event.data.object;
      const type = event.type;
      if (
        [
          "checkout.session.completed",
          "checkout.session.async_payment_succeeded",
        ].includes(type) &&
        obj.mode === "payment" &&
        obj.payment_status === "paid"
      )
        return {
          ...base,
          kind: "credit",
          ref: obj.metadata?.order,
          remote: obj.id,
          payment: obj.payment_intent,
          amount: obj.amount_total,
          currency: obj.currency,
        };
      if (
        type === "invoice.payment_succeeded" ||
        type === "invoice.payment_failed"
      ) {
        const sub =
          obj.parent?.subscription_details || obj.subscription_details;
        const line = obj.lines?.data?.[0];
        return {
          ...base,
          kind: type.endsWith("failed") ? "failed" : "renew",
          ref: sub?.metadata?.order,
          subscription: sub?.subscription || obj.subscription,
          payment: obj.id,
          amount: obj.amount_paid,
          currency: obj.currency,
          start: line?.period?.start,
          end: line?.period?.end,
        };
      }
      if (
        type === "customer.subscription.deleted" ||
        (type === "customer.subscription.updated" && obj.cancel_at_period_end)
      )
        return {
          ...base,
          kind: type.endsWith("deleted") ? "ended" : "ending",
          ref: obj.metadata?.order,
          subscription: obj.id,
        };
      if (type === "checkout.session.expired")
        return {
          ...base,
          kind: "expired",
          ref: obj.metadata?.order,
          remote: obj.id,
        };
      if (type === "charge.refunded")
        return {
          ...base,
          kind: "refund",
          payment: obj.payment_intent,
          amount: obj.amount_refunded,
          currency: obj.currency,
        };
    } else {
      const p = event.payload || {},
        sub = p.subscription?.entity,
        link = p.payment_link?.entity,
        pay = p.payment?.entity;
      if (
        event.event === "payment_link.paid" &&
        link?.status === "paid" &&
        pay?.status === "captured"
      )
        return {
          ...base,
          kind: "credit",
          ref: link.reference_id,
          remote: link.id,
          payment: pay.id,
          amount: pay.amount,
          currency: pay.currency,
        };
      if (
        event.event === "subscription.charged" &&
        pay?.status === "captured" &&
        sub
      )
        return {
          ...base,
          kind: "renew",
          ref: sub.notes?.order,
          remote: sub.id,
          subscription: sub.id,
          payment: pay.id,
          amount: pay.amount,
          currency: pay.currency,
          start: sub.current_start,
          end: sub.current_end,
        };
      const kind = {
        "subscription.cancelled": "ended",
        "subscription.completed": "ended",
        "subscription.halted": "failed",
        "subscription.pending": "failed",
        "subscription.expired": "expired",
        "payment_link.expired": "expired",
      }[event.event];
      if (typeof kind === "string")
        return {
          ...base,
          kind,
          ref: sub?.notes?.order || link?.reference_id,
          remote: sub?.id || link?.id,
          subscription: sub?.id,
        };
      if (event.event === "refund.processed") {
        const refund = p.refund?.entity;
        return {
          ...base,
          kind: "refund",
          payment: refund?.payment_id,
          amount: refund?.amount,
          currency: refund?.currency,
        };
      }
    }
    return null;
  }
  async function verify() {
    if (stripe) {
      const account = await stripe.accounts.retrieve();
      check(typeof account.id === "string", "Provider identity unavailable.", 502);
      return { account: account.id };
    }
    const result = await request("payments?count=1", undefined, "GET");
    check(Array.isArray(result.items), "Provider access unavailable.", 502);
    return { verified: true };
  }
  async function recover(o) {
    const events = [];
    if (o.provider === "stripe") {
      if (o.plan || o.recurring) {
        let subscription = o.subscription;
        if (!subscription && o.remote.startsWith("cs_")) {
          const session = await stripe.checkout.sessions.retrieve(o.remote);
          check(session.client_reference_id === o.ref || session.metadata?.order === o.ref, "Order mismatch.", 409);
          subscription = session.subscription;
        }
        if (!subscription && o.remote.startsWith("sub_")) {
          const value = await stripe.subscriptions.retrieve(o.remote);
          check(value.metadata?.order === o.ref, "Order mismatch.", 409); subscription = value.id;
        }
        check(typeof subscription === "string", "Subscription identity requires reconciliation.", 409);
        const invoices = await stripe.invoices.list({ subscription, limit: 100 });
        check(!invoices.has_more, "Reconcile older subscription invoices separately.", 409);
        for (const v of invoices.data.filter(x => x.status === "paid")) {
          const line = v.lines?.data?.[0];
          events.push({ provider: "stripe", id: "fetch-invoice-" + v.id, kind: "renew", ref: o.ref,
            subscription, payment: v.id, amount: v.amount_paid, currency: v.currency,
            start: line?.period?.start, end: line?.period?.end });
        }
      } else {
        const v = await stripe.checkout.sessions.retrieve(o.remote);
        check(v.client_reference_id === o.ref || v.metadata?.order === o.ref, "Order mismatch.", 409);
        if (v.payment_status === "paid") events.push({ provider: "stripe", id: "fetch-session-" + v.id, kind: "credit",
          ref: o.ref, remote: v.id, payment: v.payment_intent, amount: v.amount_total, currency: v.currency });
        else if (v.status === "expired") events.push({provider:"stripe",id:"fetch-expired-"+v.id,kind:"expired",ref:o.ref,remote:v.id});
      }
    } else if (o.plan || o.recurring) {
      const subscription = o.subscription || o.remote;
      const v = await request("subscriptions/" + encodeURIComponent(subscription), undefined, "GET");
      check(v.id === subscription && v.notes?.order === o.ref, "Order mismatch.", 409);
      const invoices = await request("invoices?subscription_id=" + encodeURIComponent(subscription) + "&count=100", undefined, "GET");
      check(Array.isArray(invoices.items) && invoices.items.length < 100, "Subscription history needs finance review.", 409);
      for (const invoice of invoices.items.filter(x => x.status === "paid" && x.payment_id)) {
        check(invoice.subscription_id === subscription, "Subscription invoice mismatch.", 409);
        const p = await request("payments/" + encodeURIComponent(invoice.payment_id), undefined, "GET");
        check(p.id === invoice.payment_id && p.status === "captured", "Payment not captured.", 409);
        events.push({ provider: "razorpay", id: "fetch-invoice-" + invoice.id, kind: "renew", ref: o.ref,
          remote: subscription, subscription, payment: p.id, amount: p.amount, currency: p.currency,
          start: invoice.billing_start, end: invoice.billing_end });
      }
      if (["halted","pending","cancelled","completed","expired"].includes(v.status))
        events.push({provider:"razorpay",id:"fetch-subscription-"+v.id+"-"+v.status+"-"+(v.current_end||0),
          kind:["halted","pending"].includes(v.status)?"failed":"ended",ref:o.ref,remote:subscription,subscription});
    } else {
      const v = await request("payment_links/" + encodeURIComponent(o.remote), undefined, "GET");
      check(v.id === o.remote && v.reference_id === o.ref, "Order mismatch.", 409);
      if (v.status === "paid") {
        check(Array.isArray(v.payments) && v.payments.length === 1, "Payment link needs finance review.", 409);
        const p = await request("payments/" + encodeURIComponent(v.payments[0].payment_id), undefined, "GET");
        check(p.id === v.payments[0].payment_id && p.status === "captured", "Payment not captured.", 409);
        events.push({ provider: "razorpay", id: "fetch-payment-" + p.id, kind: "credit", ref: o.ref,
          remote: o.remote, payment: p.id, amount: p.amount, currency: p.currency });
      }
      else if (["expired","cancelled"].includes(v.status)) events.push({provider:"razorpay",id:"fetch-expired-"+v.id,kind:"expired",ref:o.ref,remote:v.id});
    }
    return events;
  }
  async function refund(payment, amount, ref, provider) {
    if (provider === "stripe") {
      const result = await stripe.refunds.create({ payment_intent: payment, amount, metadata: { pillar_ref: ref } }, { idempotencyKey: ref });
      check(result.payment_intent === payment && result.amount === amount, "Refund needs reconciliation.", 409);
      return { id: result.id, status: result.status, processed: result.status === "succeeded" };
    }
    const before = await request("payments/" + encodeURIComponent(payment), undefined, "GET");
    check(before.id === payment && before.status === "captured" && before.amount === amount && !before.amount_refunded,
      "Payment/refund needs reconciliation.", 409);
    const result = await request("payments/" + encodeURIComponent(payment) + "/refund", { amount, receipt: ref.slice(0, 40) });
    check(result.payment_id === payment && result.amount === amount, "Refund needs reconciliation.", 409);
    return { id: result.id, status: result.status, processed: result.status === "processed" };
  }
  async function refundStatus(payment, amount, ref, provider, remote) {
    let result;
    if (provider === "stripe") {
      if (remote) result = await stripe.refunds.retrieve(remote);
      else {
        const list = await stripe.refunds.list({ payment_intent: payment, limit: 100 });
        check(!list.has_more, "Refund history requires manual review.", 409);
        const matches = list.data.filter(r => r.metadata?.pillar_ref === ref);
        check(matches.length === 1, "Refund not uniquely found. Check the provider dashboard.", 409); result = matches[0];
      }
      check(result.payment_intent === payment && result.amount === amount, "Refund identity mismatch.", 409);
      return { id: result.id, processed: result.status === "succeeded", status: result.status };
    }
    const list = await request("payments/" + encodeURIComponent(payment) + "/refunds?count=100", undefined, "GET");
    check(Array.isArray(list.items) && list.items.length < 100, "Refund history requires manual review.", 409);
    const matches = list.items.filter(r => remote ? r.id === remote : r.receipt === ref.slice(0,40));
    check(matches.length === 1 && matches[0].payment_id === payment && matches[0].amount === amount, "Refund not uniquely matched. Check the provider dashboard.", 409);
    result = matches[0]; return { id: result.id, processed: result.status === "processed", status: result.status };
  }
  return { providers, create, cancel, decode, verify, recover, refund, refundStatus };
}
