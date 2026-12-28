import { randomUUID } from "node:crypto";
import { workspaceSecretStore } from "./workspace-email.js";
import { paymentMode, gateways } from "./providers.js";
import { financeError } from "./finance-http.js";

export function paymentSetup({ options, one, all, run, tx, now, audit, check, pay }) {
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-platform-payments");
  const startup = options.billing || {};
  const stored = () => {
    const row = one("SELECT body FROM platform_billing WHERE id=1");
    return row ? JSON.parse(row.body) : null;
  };
  const write = data => run("INSERT INTO platform_billing(id,body,updated) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,updated=excluded.updated", JSON.stringify(data), now());
  function credentials(r) {
    try { return JSON.parse(vault.open(0, r.sealed)); }
    catch { throw financeError("Setup required: payment credentials cannot be decrypted."); }
  }
  function effective(r = stored(), includeDisabled = false) {
    if (!r) return startup;
    const base = { ...startup }; delete base.stripe; delete base.razorpay;
    return { ...base, mode: r.mode, connectionRevision: r.revision, ...(r.enabled || includeDisabled ? { [r.provider]: credentials(r) } : {}) };
  }
  if (stored()) pay.configure(effective());
  function state(origin) {
    const r = stored(), c = r ? null : startup;
    const provider = r?.provider || (c?.razorpay ? "razorpay" : c?.stripe ? "stripe" : "razorpay");
    const hasOrigin = !!options.origin?.startsWith("https://");
    return { ready: vault.ready, source: r ? "Dashboard" : c?.[provider] ? "Server configuration" : "Not configured",
      provider, mode: r?.mode || c?.mode || "sandbox", revision: r?.revision || null,
      saved: !!r?.sealed || !!c?.[provider], verified: !!r?.verified, enabled: r ? r.enabled === true : !!c?.[provider],
      keyId: r?.keyId || (provider === "razorpay" ? c?.razorpay?.id : "") || "",
      account: r?.account || c?.[provider]?.account || "", status: r?.error ? "Setup required" : r?.enabled ? "Connected" : r?.verified ? "Test accepted" : "Setup required",
      error: r?.error || "", canEnable: !!r?.verified && hasOrigin,
      webhookVerified: !!one("SELECT eventid FROM billing_inbox WHERE provider=? AND binding=? AND status='Processed' LIMIT 1",provider,r?.revision || "startup"),
      callback: (options.origin || origin) + "/billing/" + provider,
      originRequired: !hasOrigin, lastTest: r?.tested || null,
      events: all("SELECT provider,eventid,status,attempts,error,created FROM billing_inbox ORDER BY created DESC LIMIT 50"),
      orders: all("SELECT ref,firm,provider,plan,credits,amount,status,created FROM orders WHERE status IN ('Pending','Creating','Review','Past due','Active','Ending') ORDER BY created DESC LIMIT 50"),
      refundRequests: all("SELECT firm,ref,body FROM op_records WHERE kind='paymentRefund3' ORDER BY at DESC LIMIT 30").map(r => ({ firm: r.firm, ref: r.ref, ...JSON.parse(r.body) })),
    };
  }
  const active = () => one("SELECT ref FROM orders WHERE status IN ('Creating','Pending','Review','Active','Ending','Past due') LIMIT 1") ||
    one("SELECT eventid FROM billing_inbox WHERE status IN ('Received','Retry','Review') LIMIT 1") ||
    all("SELECT body FROM op_records WHERE kind='paymentRefund3'").some(r => ["Sending","Accepted","Review"].includes(JSON.parse(r.body).status));
  function act(u, b, origin, authorize) {
    if (b.op === "state") return state(origin);
    if (b.op === "recover") {
      check(typeof b.ref === "string", "Choose an order.", 400);
      return async () => { const result = await pay.recover(b.ref, authorize, b.remote); return { ...state(origin), result }; };
    }
    if (b.op === "retryEvent") {
      check(typeof b.eventid === "string" && ["stripe","razorpay"].includes(b.provider), "Choose an event.", 400);
      run("UPDATE billing_inbox SET status='Retry',attempts=0,due=? WHERE provider=? AND eventid=? AND status='Review'", now(), b.provider, b.eventid);
      return state(origin);
    }
    if (b.op === "closeEvent") {
      check(["stripe","razorpay"].includes(b.provider) && typeof b.eventid === "string" && b.confirm === "CLOSE" &&
        typeof b.evidence === "string" && b.evidence.trim().length >= 5 && b.evidence.length <= 140,
        "Confirm CLOSE with the provider/ledger evidence reference. This records no balance adjustment.", 400);
      check(run("UPDATE billing_inbox SET status='Closed',error=? WHERE provider=? AND eventid=? AND status='Review'",
        "Reviewed without adjustment: " + b.evidence.trim(),b.provider,b.eventid).changes === 1,"Review event unavailable.",409);
      audit(null,u.id,"Closed billing event after provider review: "+b.provider+" "+b.eventid);
      return state(origin);
    }
    if (b.op === "refundStatus") {
      const current = stored();
      check(current?.enabled && typeof b.payment === "string", "Choose a refund on the connected gateway.", 409);
      const charge = one("SELECT c.*,o.firm FROM charges c JOIN orders o ON o.ref=c.ref AND o.provider=c.provider WHERE c.provider=? AND c.payment=?",current.provider,b.payment);
      const row = charge && one("SELECT body FROM op_records WHERE firm=? AND kind='paymentRefund3' AND ref=?",charge.firm,b.payment);
      check(row, "Refund request unavailable.", 404);
      const saved = JSON.parse(row.body);
      return async () => {
        const result = await pay.provider().refundStatus(b.payment,charge.amount,saved.id,current.provider,saved.remote);
        authorize();
        if (result.processed) pay.applyVerified({provider:current.provider,id:"verified-refund-"+result.id,kind:"refund",payment:b.payment,amount:charge.amount,currency:"INR"});
        tx(()=>run("UPDATE op_records SET body=? WHERE firm=? AND kind='paymentRefund3' AND ref=?",JSON.stringify({...saved,remote:result.id,status:result.processed?"Processed":"Accepted"}),charge.firm,b.payment));
        return state(origin);
      };
    }
    check(vault.ready, "Setup required: private platform vault unavailable.", 503);
    const r = stored();
    check(b.revision === (r?.revision || null), "Settings changed. Refresh payment setup.", 409);
    if (b.op === "save") {
      check(!active(), "Resolve active/pending payments and subscriptions before replacing gateway settings.", 409);
      check(["razorpay","stripe"].includes(b.provider) && ["sandbox","live"].includes(b.mode), "Choose gateway and environment.", 400);
      if (b.mode === "live") check(options.origin && !options.staging && b.confirm === "LIVE PAYMENTS", "Confirm LIVE PAYMENTS on a configured production HTTPS host.", 409);
      const secret = (key, min = 1) => check(typeof b[key] === "string" && b[key].length >= min && b[key].length <= 512, "Enter " + key + ".", 400);
      secret("webhook", 16); secret("key");
      if (b.provider === "razorpay") secret("keyId");
      const config = b.provider === "razorpay" ? { id: b.keyId, key: b.key, webhook: b.webhook,
        ...(b.account ? { account: b.account } : {}) } : { key: b.key, webhook: b.webhook };
      check(!b.account || /^acc_[A-Za-z0-9]+$/.test(b.account), "Enter the Razorpay merchant account ID.", 400);
      if (b.mode === "live" && b.provider === "razorpay") check(b.account, "Live Razorpay requires merchant account binding.", 400);
      try { paymentMode({ mode: b.mode, [b.provider]: config }); }
      catch { throw financeError("Use test keys for sandbox or matching live keys for live mode.",400); }
      write({ provider: b.provider, mode: b.mode, keyId: b.provider === "razorpay" ? b.keyId : "",
        account: b.account || "", sealed: vault.seal(0, JSON.stringify(config)), revision: randomUUID(), enabled: false, verified: false });
      pay.configure(effective());
      audit(null, u.id, "Platform payment settings saved; checkout disabled pending verification");
      return state(origin);
    }
    check(r?.sealed, "Save payment settings first.", 409);
    if (b.op === "test") {
      const rev = r.revision, config = effective(r, true);
      return async () => {
        let failure = "";
        try { await gateways(config, options.origin, check, options.transport || fetch).verify(); }
        catch { failure = "Setup required: gateway did not confirm API access. Check credentials and permissions."; }
        authorize();
        tx(() => { check(stored()?.revision === rev, "Payment settings changed.", 409);
          write({ ...stored(), verified: !failure, tested: now(), error: failure }); });
        return state(origin);
      };
    }
    if (b.op === "enable") {
      check(r.verified && options.origin?.startsWith("https://") && !r.error, "Verify API access and configure CRM_ORIGIN with a public HTTPS callback first.", 409);
      write({ ...r, enabled: true }); pay.configure(effective());
      audit(null, u.id, "Platform " + r.provider + " checkout enabled in " + r.mode);
      return state(origin);
    }
    if (b.op === "disconnect") {
      check(!active(), "Resolve active/pending orders and subscriptions before disconnecting their webhook credentials.", 409);
      write({ ...r, sealed: null, enabled: false, verified: false, revision: randomUUID() });
      pay.configure(effective()); return state(origin);
    }
    if (b.op === "refund") {
      check(b.confirm === "REFUND" && typeof b.payment === "string", "Confirm REFUND for the selected verified payment.", 400);
      const charge = one("SELECT c.*,o.firm,o.provider,o.plan,o.credits FROM charges c JOIN orders o ON o.ref=c.ref AND o.provider=c.provider WHERE c.provider=? AND c.payment=?", r.provider, b.payment);
      check(charge && !charge.refunded && !charge.plan && charge.credits > 0, "Only an unrefunded one-time credit top-up can be refunded here. Other refunds require finance review.", 409);
      const old = one("SELECT ref FROM op_records WHERE firm=? AND kind='paymentRefund3' AND ref=?", charge.firm, b.payment);
      check(!old, "Refund already requested. Reconcile its provider record before further action.", 409);
      const id = randomUUID();
      const save = value => run("INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,'paymentRefund3',?,?,?) ON CONFLICT(firm,kind,ref) DO UPDATE SET body=excluded.body",
        charge.firm, b.payment, JSON.stringify(value), now());
      save({ id, status: "Sending", amount: charge.amount });
      return async () => {
        authorize(); let result;
        try {
          result = await pay.provider().refund(charge.payment, charge.amount, id, charge.provider);
          authorize();
          if (result.processed) pay.applyVerified({ provider: charge.provider, id: "verified-refund-" + result.id,
            kind: "refund", payment: charge.payment, amount: charge.amount, currency: "INR" });
          tx(() => save({ id, status: result.processed ? "Processed" : "Accepted", remote: result.id, amount: charge.amount }));
        } catch { tx(() => save({ id, status: "Review", amount: charge.amount, error: "Refund outcome uncertain. Check provider records; do not request another refund." })); }
        return state(origin);
      };
    }
    throw financeError("Unknown payment setup action.", 400);
  }
  return { act, state };
}
