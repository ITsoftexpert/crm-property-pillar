import { randomUUID, createHash } from "node:crypto";
import { gateways } from "./providers.js";
import { financeDDL } from "./finance-schema.js";

export function billing({
  packages,
  db,
  one,
  all,
  run,
  now,
  check,
  tx,
  audit,
  options,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS orders(ref TEXT PRIMARY KEY,firm INTEGER REFERENCES firms,actor INTEGER REFERENCES users,provider TEXT,plan TEXT REFERENCES plans,credits INTEGER,amount INTEGER,status TEXT,created INTEGER,untilms INTEGER,remote TEXT,url TEXT,subscription TEXT,paidto INTEGER,UNIQUE(provider,remote),UNIQUE(provider,subscription));
 CREATE UNIQUE INDEX IF NOT EXISTS active_subscription ON orders(firm) WHERE plan IS NOT NULL AND status IN ('Creating','Pending','Active','Ending','Past due','Review');
 CREATE TABLE IF NOT EXISTS billing_events(provider TEXT,eventid TEXT,ref TEXT,kind TEXT,at INTEGER,PRIMARY KEY(provider,eventid));
 CREATE TABLE IF NOT EXISTS charges(provider TEXT,payment TEXT,ref TEXT REFERENCES orders,amount INTEGER,periodend INTEGER,at INTEGER,refunded INTEGER DEFAULT 0,PRIMARY KEY(provider,payment),UNIQUE(ref,periodend));
 CREATE TABLE IF NOT EXISTS credit_log(id INTEGER PRIMARY KEY,firm INTEGER REFERENCES firms,delta INTEGER,reason TEXT,ref TEXT,at INTEGER);
 CREATE INDEX IF NOT EXISTS wallet_by_firm ON credit_log(firm,id);
 `);
  db.exec(financeDDL);
  let api =
    options.gateways || gateways(options.billing || {}, options.origin, check);
  const pack = options.billing?.pack || { amount: 19900, credits: 100 };
  if (
    ![pack.amount, pack.credits].every(
      (n) => Number.isSafeInteger(n) && n > 0 && n <= 100000000,
    )
  )
    throw Error("Check credit pack");
  const byRef = (ref) => one("SELECT * FROM orders WHERE ref=?", ref);
  const active = (id) =>
    one(
      "SELECT * FROM orders WHERE firm=? AND plan IS NOT NULL AND status IN ('Creating','Pending','Active','Ending','Past due','Review')",
      id,
    );
  function balance(id) {
    return one(
      "SELECT COALESCE(SUM(delta),0) n FROM credit_log WHERE firm=?",
      id,
    ).n;
  }
  function spend(id) {
    if (balance(id) < 1) return false;
    run(
      "INSERT INTO credit_log(firm,delta,reason,at) VALUES(?,-1,'AI conversation',?)",
      id,
      now(),
    );
    return true;
  }
  function state(id) {
    return {
      providers: api.providers,
      sandbox: options.billing?.mode !== "live",
      packages: packages.state(id),
      pricing: packages.pricing(id),
      pack,
      balance: balance(id),
      ledger: all(
        "SELECT delta,reason,at FROM credit_log WHERE firm=? ORDER BY id DESC LIMIT 25",
        id,
      ),
      orders: all(
        "SELECT ref,plan,provider,credits,amount,status,created,paidto FROM orders WHERE firm=? ORDER BY created DESC LIMIT 20",
        id,
      ),
      subscription: active(id)?.status || null,
      receipts: all(
        "SELECT o.ref,o.provider,o.plan,o.credits,c.payment,c.amount,c.at,c.refunded FROM charges c JOIN orders o ON c.ref=o.ref WHERE o.firm=? ORDER BY c.at DESC LIMIT 25",
        id,
      ),
      recovery: all("SELECT i.provider,i.eventid,i.status,i.attempts,i.error,i.created FROM billing_inbox i JOIN orders o ON o.ref=i.ref WHERE o.firm=? ORDER BY i.created DESC LIMIT 25", id),
    };
  }
  function begin(id, user, b) {
    const sub = active(id);
    if (b.op === "stopPackage") {
      const o = byRef(String(b.ref));
      check(
        o &&
          o.firm === id &&
          o.subscription &&
          ["On", "Past due"].includes(packages.find(o)?.renewal),
        "No renewable package.",
        409,
      );
      return o;
    }
    if (b.op === "cancel") {
      check(
        sub?.subscription && ["Active", "Past due"].includes(sub.status),
        "No renewable subscription.",
        409,
      );
      return sub;
    }
    check(
      ["plan", "topup", "package"].includes(b.op) &&
        api.providers.includes(b.provider),
      "Select an enabled payment provider.",
      400,
    );
    if (b.op === "package") {
      check(
        !sub,
        "Resolve your plan subscription before buying a package.",
        409,
      );
      check(
        (options.gateways && !options.billing?.[b.provider]) ||
          (b.provider === "stripe"
            ? options.billing?.stripe?.key?.startsWith("sk_test_")
            : options.billing?.razorpay?.id?.startsWith("rzp_test_")) ||
          (options.billing?.allowLivePackages === true &&
            (!b.recurring || options.billing?.allowLiveRenewals === true)),
        "Live package checkout disabled.",
        409,
      );
      const snapshot = packages.price(id, b);
      const pending = one(
        "SELECT * FROM orders WHERE firm=? AND plan IS NULL AND credits=0 AND status IN ('Pending','Creating','Review')",
        id,
      );
      if (pending) {
        check(
          pending.status === "Pending" &&
            pending.provider === b.provider &&
            pending.untilms > now() &&
            JSON.stringify(packages.find(pending)) === JSON.stringify(snapshot),
          "Resolve the current package checkout first.",
          409,
        );
        return pending;
      }
      const ref = randomUUID();
      run(
        "INSERT INTO orders(ref,firm,actor,provider,credits,amount,status,created,untilms) VALUES(?,?,?,?,0,?,'Creating',?,?)",
        ref,
        id,
        user,
        b.provider,
        snapshot.quote.total,
        now(),
        now() + 3600000,
      );
      packages.store(id, ref, snapshot);
      audit(
        id,
        user,
        "Requested package checkout · " + snapshot.quote.currency + " · " + ref,
      );
      return {
        ...byRef(ref),
        package: snapshot.quote,
        recurring: snapshot.recurring,
      };
    }
    if (b.op === "plan")
      check(
        !packages.active(id),
        "Resolve or finish the active package first.",
        409,
      );
    const p =
      b.op === "plan"
        ? one("SELECT * FROM plans WHERE name=? AND price>0", b.plan || "")
        : null;
    check(b.op === "topup" || p, "Plan unavailable.", 400);
    const amount = p ? p.price * 100 : pack.amount;
    check(
      b.amount === amount && (p || b.credits === pack.credits),
      "Price changed. Refresh before paying.",
      409,
    );
    const existing = p
      ? sub
      : one(
          "SELECT * FROM orders WHERE firm=? AND plan IS NULL AND credits>0 AND status IN ('Pending','Creating','Review') ORDER BY created DESC LIMIT 1",
          id,
        );
    if (existing) {
      check(
        existing.status === "Pending" &&
          existing.provider === b.provider &&
          existing.plan === (p?.name || null) &&
          existing.amount === amount &&
          existing.untilms > now(),
        "Resolve the current checkout or subscription first.",
        409,
      );
      return existing;
    }
    const ref = randomUUID();
    run(
      "INSERT INTO orders(ref,firm,actor,provider,plan,credits,amount,status,created,untilms) VALUES(?,?,?,?,?,?,?,'Creating',?,?)",
      ref,
      id,
      user,
      b.provider,
      p?.name || null,
      p ? 0 : pack.credits,
      amount,
      now(),
      now() + 3600000,
    );
    audit(id, user, "Checkout requested · " + (p?.name || "AI credits"));
    return byRef(ref);
  }
  async function checkout(o, op) {
    if (op === "cancel" || op === "stopPackage") {
      try {
        await api.cancel(o);
      } catch {
        check(
          false,
          "Cancellation unconfirmed. Check provider before retry.",
          502,
        );
      }
      if (op === "stopPackage") {
        tx(() => {
          const current = byRef(o.ref);
          packages.renewal(current, "Ending");
        });
        return {};
      }
      run(
        "UPDATE orders SET status='Ending' WHERE ref=? AND status IN ('Active','Past due')",
        o.ref,
      );
      return {};
    }
    if (o.status === "Pending") return { url: o.url };
    try {
      const { remote, url } = await api.create(o);
      const dest = new URL(url);
      if (
        !remote ||
        dest.protocol !== "https:" ||
        !(
          o.provider === "stripe"
            ? ["checkout.stripe.com"]
            : ["rzp.io", "razorpay.com", "payments.razorpay.com", "rzp.live"]
        ).includes(dest.hostname)
      )
        throw Error("Unexpected payment host");
      run(
        "UPDATE orders SET status='Pending',remote=?,url=? WHERE ref=? AND status='Creating'",
        remote,
        url,
        o.ref,
      );
      return { url };
    } catch {
      run(
        "UPDATE orders SET status='Review' WHERE ref=? AND status='Creating'",
        o.ref,
      );
      check(
        false,
        "Provider setup needs reconciliation. Do not pay again.",
        502,
      );
    }
  }
  function apply(e) {
    const { provider, id, kind } = e;
    if (
      one(
        "SELECT ref FROM billing_events WHERE provider=? AND eventid=?",
        provider,
        id,
      )
    )
      return;
    let charge;
    if (kind === "refund") {
      charge = one(
        "SELECT * FROM charges WHERE provider=? AND payment=?",
        provider,
        e.payment || "",
      );
      if (!charge) {
        record(e, "payment:" + e.payment, "unmatched refund");
        return;
      }
      e.ref = charge.ref;
    }
    if (!e.ref) return;
    const o = byRef(e.ref);
    if (!o || provider !== o.provider) return;
    check(o.status !== "Creating", "Retry after checkout creation.", 503);
    check(
      o.remote &&
        (!e.remote || o.remote === e.remote) &&
        (!o.subscription ||
          !e.subscription ||
          o.subscription === e.subscription),
      "Order mismatch.",
      409,
    );
    const packOrder = packages.find(o);
    const currency = packOrder?.quote.currency || "INR";
    record(e, o.ref, kind);
    if (kind === "refund") {
      if (charge.refunded) return;
      if (
        e.amount !== charge.amount ||
        e.currency?.toUpperCase() !== currency ||
        o.plan ||
        packOrder?.recurring
      ) {
        run(
          "UPDATE billing_events SET kind='review refund' WHERE eventid=? AND provider=?",
          id,
          provider,
        );
        audit(o.firm, null, "Refund needs reconciliation");
        return;
      }
      run(
        "UPDATE charges SET refunded=1 WHERE provider=? AND payment=?",
        provider,
        e.payment,
      );
      if (packOrder) {
        packages.close(o, "Refunded");
        return;
      }
      run(
        "INSERT INTO credit_log(firm,delta,reason,ref,at) VALUES(?,?,'Pack refund',?,?)",
        o.firm,
        -o.credits,
        o.ref,
        now(),
      );
      run("UPDATE orders SET status='Refunded' WHERE ref=?", o.ref);
      return;
    }
    if (["expired", "ending", "ended", "failed"].includes(kind)) {
      if (kind === "expired" && o.status === "Pending")
        run("UPDATE orders SET status='Expired' WHERE ref=?", o.ref);
      if (
        packOrder?.recurring &&
        e.subscription &&
        ["Active", "Past due", "Pending"].includes(o.status) &&
        kind !== "expired"
      ) {
        if (kind === "failed" && e.end * 1000 <= o.paidto) return;
        if (!o.subscription)
          run(
            "UPDATE orders SET subscription=? WHERE ref=?",
            e.subscription,
            o.ref,
          );
        packages.renewal(
          o,
          { failed: "Past due", ending: "Ending", ended: "Ended" }[kind],
        );
        return;
      }
      if (!o.plan || !e.subscription) return;
      const next = { ending: "Ending", ended: "Ended", failed: "Past due" }[
        kind
      ];
      if (
        next &&
        o.status !== "Ended" &&
        !(
          kind === "failed" &&
          (o.status === "Ending" || e.end * 1000 <= o.paidto)
        )
      ) {
        run(
          "UPDATE orders SET status=?,subscription=? WHERE ref=?",
          next,
          e.subscription,
          o.ref,
        );
        audit(o.firm, null, o.provider + " · " + next);
      }
      return;
    }
    check(
      e.amount === o.amount &&
        e.currency?.toUpperCase() === currency &&
        typeof e.payment === "string" &&
        e.payment,
      "Payment mismatch.",
      409,
    );
    if (
      one(
        "SELECT ref FROM charges WHERE provider=? AND payment=?",
        provider,
        e.payment,
      )
    )
      return;
    if (kind === "credit") {
      check(
        !packOrder?.recurring && !o.plan && e.remote === o.remote,
        "Unexpected top-up.",
        409,
      );
      if (
        o.status !== "Pending" ||
        (packOrder?.quote.baseOrder &&
          (packages.pricing(o.firm)?.ref !== packOrder.quote.baseOrder ||
            packOrder.quote.ends <= now() ||
            (packOrder.quote.keys.includes("cp_marketing_kit") &&
              !packOrder.quote.keys.includes("cp_portal") &&
              !packages.pricing(o.firm)?.keys.includes("cp_portal")))) ||
        one(
          "SELECT eventid FROM billing_events WHERE provider=? AND kind='unmatched refund' AND ref=?",
          provider,
          "payment:" + e.payment,
        )
      ) {
        run(
          "UPDATE billing_events SET kind='review late payment' WHERE eventid=? AND provider=?",
          id,
          provider,
        );
        if (o.status === "Pending")
          run("UPDATE orders SET status='Review' WHERE ref=?", o.ref);
        return;
      }
      run(
        "INSERT INTO charges(provider,payment,ref,amount,at) VALUES(?,?,?,?,?)",
        provider,
        e.payment,
        o.ref,
        o.amount,
        now(),
      );
      if (packOrder) {
        packages.activate(o, packOrder, e);
        return;
      }
      run(
        "INSERT INTO credit_log(firm,delta,reason,ref,at) VALUES(?,?,'Credit pack',?,?)",
        o.firm,
        o.credits,
        o.ref,
        now(),
      );
      run("UPDATE orders SET status='Paid',url=NULL WHERE ref=?", o.ref);
      audit(o.firm, null, "AI credit pack paid");
      return;
    }
    const end = e.end * 1000,
      start = e.start * 1000;
    if (packOrder?.recurring) {
      const days = (end - start) / 86400000;
      check(
        kind === "renew" &&
          typeof e.subscription === "string" &&
          e.subscription &&
          Number.isSafeInteger(end) &&
          Number.isSafeInteger(start) &&
          start <= now() + 300000 &&
          (packOrder.quote.cycle === "Annual"
            ? days >= 364 && days <= 367
            : days >= 27 && days <= 32),
        "Check renewal period.",
        409,
      );
      if (
        !["Pending", "Active", "Past due"].includes(o.status) ||
        ["Ended", "Ending"].includes(packOrder.renewal) ||
        end <= now() ||
        end <= o.paidto ||
        (o.paidto && start < o.paidto - 300000) ||
        one(
          "SELECT eventid FROM billing_events WHERE provider=? AND kind='unmatched refund' AND ref=?",
          provider,
          "payment:" + e.payment,
        )
      ) {
        run(
          "UPDATE billing_events SET kind='review late payment' WHERE provider=? AND eventid=?",
          provider,
          id,
        );
        audit(o.firm, null, "Review subscription payment · " + o.ref);
        return;
      }
      run(
        "INSERT INTO charges(provider,payment,ref,amount,periodend,at) VALUES(?,?,?,?,?,?)",
        provider,
        e.payment,
        o.ref,
        o.amount,
        end,
        now(),
      );
      run(
        "UPDATE orders SET subscription=? WHERE ref=?",
        e.subscription,
        o.ref,
      );
      packages.activate(o, packOrder, e);
      return;
    }
    check(
      kind === "renew" &&
        o.plan &&
        typeof e.subscription === "string" &&
        e.subscription &&
        Number.isSafeInteger(end) &&
        Number.isSafeInteger(start) &&
        end > start &&
        end - start <= 32 * 86400000 &&
        start <= now() + 86400000,
      "Subscription mismatch.",
      409,
    );
    if (
      ["Ended", "Expired", "Review"].includes(o.status) ||
      end <= now() ||
      end <= o.paidto
    ) {
      run(
        "UPDATE billing_events SET kind='review late payment' WHERE provider=? AND eventid=?",
        provider,
        id,
      );
      return;
    }
    run(
      "INSERT INTO charges(provider,payment,ref,amount,periodend,at) VALUES(?,?,?,?,?,?)",
      provider,
      e.payment,
      o.ref,
      o.amount,
      end,
      now(),
    );
    run(
      "UPDATE orders SET subscription=?,paidto=?,status=?,url=NULL WHERE ref=?",
      e.subscription,
      end,
      o.status === "Ending" ? "Ending" : "Active",
      o.ref,
    );
    run(
      "UPDATE firms SET plan=?,expires=?,requested=NULL WHERE id=?",
      o.plan,
      end,
      o.firm,
    );
    audit(o.firm, null, o.provider + " payment verified · " + o.plan);
  }
  function record(e, ref, kind) {
    run(
      "INSERT INTO billing_events VALUES(?,?,?,?,?)",
      e.provider,
      e.id,
      ref,
      kind,
      now(),
    );
  }
  async function hook(provider, req, res) {
    check(req.method === "POST");
    const chunks = [];
    let n = 0;
    for await (const c of req) {
      n += c.length;
      check(n <= 512000, "Event too large.", 413);
      chunks.push(c);
    }
    const event = api.decode(provider, Buffer.concat(chunks), req.headers);
    if (event) {
      const payload = JSON.stringify(event), digest = createHash("sha256").update(payload).digest("hex");
      tx(() => {
        const old = one("SELECT digest,status FROM billing_inbox WHERE provider=? AND eventid=?", provider, event.id);
        if (old && old.digest !== digest && old.status !== "Processed") {
          check(old.status === "Review" && !one("SELECT eventid FROM billing_events WHERE provider=? AND eventid=?", provider, event.id), "Event ID reused with different data.", 409);
          run("UPDATE billing_inbox SET payload=?,digest=?,status='Received',error=NULL,attempts=0,due=? WHERE provider=? AND eventid=?", payload,digest,now(),provider,event.id);
        }
        if (!old) run("INSERT INTO billing_inbox(provider,eventid,payload,digest,status,due,created,ref,binding) VALUES(?,?,?,?,'Received',?,?,?,?)",
          provider, event.id, payload, digest, now(), now(), event.ref || null, options.billing?.connectionRevision || "startup");
      });
      processInbox(provider, event.id, true);
    }
    res.end("ok");
  }
  function processInbox(provider, eventid, propagate = false) {
    const row = one("SELECT * FROM billing_inbox WHERE provider=? AND eventid=?", provider, eventid);
    if (!row || ["Processed","Closed"].includes(row.status)) return;
    try {
      tx(() => {
        apply(JSON.parse(row.payload));
        run("UPDATE billing_inbox SET status='Processed',attempts=attempts+1,error=NULL WHERE provider=? AND eventid=?", provider, eventid);
      });
    } catch (error) {
      const retry = error.status === 503 && row.attempts < 4;
      run("UPDATE billing_inbox SET status=?,attempts=attempts+1,due=?,error=? WHERE provider=? AND eventid=?",
        retry ? "Retry" : "Review", now() + 30000 * 2 ** row.attempts,
        error.status === 409 ? "Payment identity, amount, currency or lifecycle requires review." : "Payment processing requires reconciliation.", provider, eventid);
      if (propagate) throw error;
    }
  }
  function tick() {
    for (const row of all("SELECT provider,eventid FROM billing_inbox WHERE status IN ('Received','Retry') AND due<=? ORDER BY due LIMIT 5", now()))
      processInbox(row.provider, row.eventid);
  }
  function configure(config) {
    const next = gateways(config, options.origin, check, options.transport || fetch);
    options.billing = config; api = next;
  }
  async function recover(ref, authorize, remoteHint) {
    const order = byRef(ref);
    check(order && api.recover && (order.remote || (typeof remoteHint === "string" && /^[A-Za-z0-9_]{5,180}$/.test(remoteHint))), "Enter the checkout/subscription ID from the provider dashboard to reconcile uncertain creation.", 409);
    const remote = order.remote || remoteHint;
    const events = await api.recover({ ...order, remote, recurring: packages.find(order)?.recurring });
    authorize();
    tx(() => {
      const current = byRef(ref);
      check(current?.remote === order.remote && current.provider === order.provider, "Order changed.", 409);
      if (!current.remote) run("UPDATE orders SET remote=?,status='Pending' WHERE ref=? AND status IN ('Review','Creating')",remote,ref);
      for (const event of events) apply(event);
    });
    return { checked: true, events: events.length, status: byRef(ref).status };
  }
  return { state, balance, spend, active, begin, checkout, hook, tick, configure, recover,
    provider: () => api, applyVerified: e => tx(() => apply(e)) };
}
