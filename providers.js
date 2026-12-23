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
  async function request(path, data) {
    const response = await transport("https://api.razorpay.com/v1/" + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization:
          "Basic " + Buffer.from(razor.id + ":" + razor.key).toString("base64"),
      },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify(data),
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
  return { providers, create, cancel, decode };
}
