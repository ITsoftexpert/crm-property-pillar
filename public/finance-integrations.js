const FinanceConnections = (() => {
  const field = (label, name, value = "", type = "text", required = true) =>
    `<label>${label}<input name="${name}" value="${esc(value)}" type="${type}" maxlength="512" ${required ? "required" : ""} ${type === "password" ? 'autocomplete="new-password"' : ""}></label>`;
  const action = (scope, op, label, data = {}, html = "") => form("phase3",
    hidden("scope", scope) + hidden("op", op) + Object.entries(data).map(([k,v]) => hidden(k,v)).join("") + html, label);
  const card = (title, html) => `<article><h3>${title}</h3>${html}</article>`;
  const status = c => `<p><strong>${esc(c.status)}</strong>${c.lastSuccess ? " · Last success " + esc(new Date(c.lastSuccess).toLocaleString("en-IN")) : ""}</p>${c.error ? `<p role="alert">${esc(c.error)}</p>` : ""}`;
  function view(x) {
    if (!x) return "";
    const c = Object.fromEntries(x.connections.map(c => [c.kind,c])), base = kind => ({ kind, revision: c[kind].revision || "" });
    const settings = (kind, html) => '<details><summary>Configure connection</summary>' +
      action("finance","save","Save connection",base(kind),html) + '</details>';
    const controls = kind => c[kind].saved ? action("finance","test","Test connection",base(kind),kind === "invoice" ? field("Test inbox", "inbox", "", "email") : "") +
      (["partner","custom"].includes(kind) && c[kind].verified && !c[kind].active && (kind !== "custom" || c[kind].config.url) ?
        action("finance","enableRelay",kind === "partner" ? "Enable account linking" : "Enable outbound relay",base(kind)) : "") +
      action("finance","disconnect","Disconnect",base(kind)) : "";
    const picker = (label,name,rows) => rows.length ? choose(label,name,rows) : `<p>No ${esc(label.toLowerCase())} available.</p>`;
    return '<section class="sales30 finance3"><article><h3>Finance and partner connections</h3><p>Reconcile verified ERP receipts, send billing documents and connect approved partner systems. Pillar plan payments are managed by the Platform Super Admin in Payment Setup.</p>' +
      (!x.ready ? '<p role="alert">Setup required: private workspace vault unavailable.</p>' : "") + '</article><div class="cards30">' +
      card("Zoho Books reconciliation",status(c.zoho) + settings("zoho",
        choose("Zoho data centre","region",[["in","India"],["com","US"],["eu","Europe"]],c.zoho.config.region || "in") +
        field("Organisation ID","organization",c.zoho.config.organization || "") + field("OAuth client ID","clientId") +
        field("OAuth client secret","clientSecret","","password") + field("OAuth refresh token","refreshToken","","password")) + controls("zoho") +
        (c.zoho.saved && x.deals.length ? '<details><summary>Customer / invoice mappings</summary>' +
          action("finance","mapping","Save accounting mapping",base("zoho"),picker("ERP deal","deal",x.deals.map(d=>[d.id,"Deal #"+d.id])) +
            field("Zoho customer ID","customer") + field("Zoho invoice ID","invoice")) +
          x.mappings.map(m=>`<p>Deal #${esc(m.deal)} → customer ${esc(m.customer)}, invoice ${esc(m.invoice)} · INR</p>`).join("") + '</details>' : "") +
        (c.zoho.verified && x.receipts.some(r=>r.amount>0) ? action("finance","postReceipt","Post / reconcile receipt",base("zoho"),
          picker("Verified ERP receipt","receipt",x.receipts.filter(r=>r.amount>0).map(r=>[r.id,"#"+r.id+" · "+r.reference+" · INR "+(r.amount/100).toFixed(2)])) +
          field("Type POST","confirm")) : '<p>A verified connection, deal mapping and positive ERP receipt are required. Refunds retain their separate finance review.</p>')) +
      card("Invoice email",status(c.invoice) + '<p>Billing documents use a dedicated sender authorization. Saving this connection replaces the legacy invoice email relay. Signup and workflow email enablement stay independent. Acceptance does not confirm inbox delivery.</p>' +
        settings("invoice",choose("Provider","provider",[["resend","Resend"],["gmail","Gmail SMTP"]],c.invoice.config.provider || "resend") +
          field("Sender email","sender",c.invoice.config.sender || "","email") + field("Resend API key / Google App Password","key","","password")) +
        action("finance","save","Use verified workspace sender",{ ...base("invoice"), useWorkspace:"true" },"<p>Explicitly copy the already verified workspace sender into this separate invoice connection, then test it here.</p>") + controls("invoice") +
        (c.invoice.verified && !c.invoice.enabled ? action("finance","enableEmail","Enable invoice emails",base("invoice")) : "") +
        (c.invoice.enabled && x.invoices.length ? action("finance","sendInvoice","Email selected billing document",base("invoice"),
          picker("Verified billing document","document",x.invoices.map(d=>[d.ref,d.number+" · "+d.currency+" "+(d.amount/100).toFixed(2)])) + '<p>Recipient is the workspace owner on record.</p>') : "")) +
      card("ThePropertyPillar.com",status(c.partner) + '<p>The property website must mount the supplied backend adapter. Verify its connection before enabling pairing and sign-in below.</p>' +
        '<p>Approved origins: '+esc(x.partnerOrigins.join(", "))+'</p>' +
        settings("partner",field("Property website HTTPS origin","origin",c.partner.config.origin || "","url") +
          field("Shared signing secret (32+ characters)","secret","","password")) + controls("partner") +
        `<p>${x.partnerLinked ? "Account linked. Pairing, sign-in and unlink controls are in Messaging and partner access below." : "No linked property website account."}</p>`) +
      card("Approved custom feed",status(c.custom) + '<p>Inbound supports signed lead.enquiry and connection.test events. Lead routing uses this saved project and field mapping. Optional outbound relay requires a verified endpoint and explicit enablement.</p>' +
        settings("custom",picker("Project","project",x.projects.map(p=>[p.id,p.name])) + field("Shared signing secret (32+ characters)","secret","","password") +
          field("Outbound HTTPS endpoint (optional)","url",c.custom.config.url || "","url",false) +
          '<label>Field mapping JSON<textarea name="fields" required rows="4">'+esc(JSON.stringify(c.custom.config.fields || {name:"name",phone:"phone",email:"email"}))+'</textarea></label>') +
        `<p>Inbound callback</p><code>${esc(location.origin+x.callback.custom)}</code>` + controls("custom")) +
      '</div><article><h3>Finance processing log</h3><p>Latest 100 jobs. An uncertain posting requires remote lookup; an uncertain email is held for inbox/provider review.</p>' +
      (x.jobs.map(j => `<div class="receipt37"><strong>${esc(j.connection)} / ${esc(j.kind)} · ${esc(j.status)}</strong><p>${esc(j.ref)} · attempts ${j.attempts}${j.remote ? " · provider reference " + esc(j.remote) : ""}${j.delivery ? " · delivery " + esc(j.delivery) : ""}</p>${j.error ? `<p>${esc(j.error)}</p>` : ""}` +
        (["Review","Retry","Cancelled"].includes(j.status) ? action("finance","retry","Retry / check remote status",{kind:j.connection,job:j.ref}) : "") +
        (j.kind === "receipt" && j.status === "Review" ? action("finance","notPosted","Authorize after ledger review",{kind:j.connection,job:j.ref},
          field("Evidence reference from remote ledger","evidence") + field("Type NOT POSTED","confirm")) : "") +
        (["Queued","Retry"].includes(j.status) ? action("finance","cancel","Cancel job",{kind:j.connection,job:j.ref}) : "") +
        (j.kind === "invoice" && j.remote ? action("finance","delivery","Check delivery status",{kind:"invoice",job:j.ref}) : "") + '</div>').join("") || '<p>No finance jobs yet.</p>') + '</article></section>';
  }
  function payments(x) {
    if (!x) return "<article>Payment settings unavailable. Refresh this page.</article>";
    const hello = x.hasPasskey === true && x.passkeyAvailable === true, code = !!x.mfa;
    const verify = () => {
      if (!hello && !code) return '<p role="status">Verification setup required. Open Security to set up an authenticator.</p>';
      const chooser = hello && code
        ? '<label>Verify with<select name="verificationMethod" data-payment-factor><option value="passkey">Windows Hello</option><option value="totp">Authenticator code</option></select></label>'
        : hidden("verificationMethod", hello ? "passkey" : "totp");
      return chooser + (code ? '<div data-payment-code '+(hello ? 'hidden' : '')+'><label>Current authenticator code<input name="otp" type="password" autocomplete="one-time-code" maxlength="80" '+(hello ? 'disabled' : 'required')+'></label><small>Use a fresh code from your enrolled authenticator for this action.</small></div>' : '<p>Windows Hello will verify this exact payment action.</p>');
    };
    const paymentAction = (op,label,data={},html="") => '<form data-a="phase3">' + hidden("scope","paymentsetup") + hidden("op",op) +
      Object.entries({revision:x.revision || "",...data}).map(([k,v])=>hidden(k,v)).join("") + html + verify() +
      '<button type="submit" '+(!hello&&!code ? 'disabled' : '')+'>'+label+'</button><p data-payment-status role="status" aria-live="polite"></p></form>';
    return '<section class="sales30 finance3"><article><h3>Platform payment gateway</h3><p>Only the Platform Super Admin manages the merchant account. Workspace owners see their own orders, credits and receipts.</p>' +
      `<p><strong>${esc(x.status)}</strong> · ${esc(x.mode)} · Source: ${esc(x.source)}</p>${x.error ? `<p role="alert">${esc(x.error)}</p>` : ""}` +
      (!x.ready ? '<p role="alert">Setup required: private platform vault unavailable.</p>' : "") +
      (!hello && !code ? '<p role="alert">No usable payment verification is set up for this address. Enroll an authenticator in Security. Windows Hello works only on localhost with an available platform authenticator; saved passkeys do not need resetting.</p>' + btn("Open Security","nav","Security","ghost") + (location.hostname === "localhost" ? btn("Set up Windows Hello","nav","Signup Delivery","ghost") : "") : "") +
      (x.originRequired ? '<p>Setup required for checkout: configure the canonical public HTTPS CRM_ORIGIN and provider callback.</p>' : "") +
      `<p>Provider callback</p><code>${esc(x.callback || "Setup required: configure the public HTTPS CRM origin.")}</code>` +
      `<p>Signed payment webhook: ${x.webhookVerified ? "received and processed" : "awaiting a provider test transaction"}</p>` +
      '<details><summary>Configure one gateway</summary>' + paymentAction("save","Save payment settings",{},
        choose("Gateway","provider",[["razorpay","Razorpay"],["stripe","Stripe"]],x.provider) +
        choose("Environment","mode",[["sandbox","Sandbox"],["live","Live"]],x.mode) + field("Razorpay Key ID (blank for Stripe)","keyId",x.keyId,"text",false) +
        field("API secret key","key","","password") + field("Webhook signing secret","webhook","","password") +
        field("Razorpay merchant account ID (required for live)","account",x.account,"text",false) + field("For live mode type LIVE PAYMENTS","confirm","","text",false)) + '</details>' +
      (x.saved ? paymentAction("test","Test provider API access") + (!x.enabled && x.canEnable ? paymentAction("enable","Enable checkout") : "") +
        paymentAction("disconnect","Disconnect gateway") : "") + '</article><article><h3>Payment recovery</h3>' +
      x.orders.map(o=>`<div class="receipt37"><p>Workspace #${o.firm} · ${esc(o.provider)} · ${esc(o.status)} · ${esc(o.ref)} · ${(o.amount/100).toFixed(2)}</p>` +
        paymentAction("recover","Fetch verified provider status",{ref:o.ref},field("Checkout/subscription ID if creation was uncertain (optional)","remote","","text",false)) + '</div>').join("") +
      '<p>For credit top-up refunds, select the verified provider payment ID from its receipt. Full one-time credit top-ups are supported here; package/subscription/partial refunds use the existing finance review workflow.</p>' +
      paymentAction("refund","Request full credit top-up refund",{},field("Provider payment ID","payment")+field("Type REFUND","confirm")) +
      x.refundRequests.map(r=>`<p>${esc(r.ref)} · ${esc(r.status)}${r.remote ? " · "+esc(r.remote) : ""}${r.error ? " · "+esc(r.error) : ""}</p>`+
        (["Sending","Accepted","Review"].includes(r.status)?paymentAction("refundStatus","Fetch refund status",{payment:r.ref}):"")).join("") + '</article><article><h3>Verified webhook processing</h3>' +
      (x.events.map(e=>`<div class="receipt37"><p>${esc(e.provider)} · ${esc(e.eventid)} · ${esc(e.status)} · attempts ${e.attempts}${e.error ? " · "+esc(e.error) : ""}</p>` +
        (e.status === "Review" ? paymentAction("retryEvent","Retry stored event",{provider:e.provider,eventid:e.eventid}) +
          paymentAction("closeEvent","Record no adjustment after review",{provider:e.provider,eventid:e.eventid},field("Provider/ledger evidence reference","evidence")+field("Type CLOSE","confirm")) : "") + '</div>').join("") || '<p>No verified webhook events received.</p>') + '</article></section>';
  }
  function factor(formElement) {
    const method=formElement.elements.verificationMethod?.value, holder=formElement.querySelector('[data-payment-code]');
    if (!holder) return;
    const input=holder.querySelector('[name="otp"]'), useCode=method === "totp";
    holder.hidden=!useCode;input.disabled=!useCode;input.required=useCode;
    if (!useCode) input.value="";
  }
  document.addEventListener("change", event => {
    if (event.target.matches('[data-payment-factor]')) factor(event.target.form);
  });
  async function submit(formElement) {
    if (busy) return;
    busy = true;
    const data = Object.fromEntries(new FormData(formElement)), scope = data.scope; delete data.scope;
    const payment=scope === "paymentsetup", status=formElement.querySelector('[data-payment-status]');
    const button=formElement.querySelector('button[type="submit"],button:not([type])'), label=button?.textContent;
    const controls=[...formElement.querySelectorAll('input,select,textarea,button')].map(el=>[el,el.disabled]);
    try {
      if (data.revision === "") data.revision = null;
      if (data.useWorkspace) data.useWorkspace = data.useWorkspace === "true";
      if (scope === "finance" && data.op === "test" && data.kind === "invoice") {
        const latest = s.finance.jobs.find(j => j.kind === "test" && j.connection === "invoice");
        if (latest?.status === "Review" && latest.phase === "Sending") {
          if (!confirm("Have you checked the previous test in the provider and inbox? Another test may send another email.")) return;
          data.confirmUncertain = true;
        }
      }
      let request=data;
      if (payment) {
        const method=data.verificationMethod;delete data.verificationMethod;
        // Explicitly match the shared API helper's final body before requesting approval.
        // The scope is part of the existing exact digest; another screen cannot consume it.
        data.workspace=null;data.scope="paymentsetup";
        if (method === "passkey") {
          if (!s.paymentSetup?.hasPasskey || !s.paymentSetup?.passkeyAvailable) throw Error("Windows Hello is unavailable at this address. Choose an enrolled authenticator, or open Security to set it up.");
          delete data.otp;
        } else if (method !== "totp" || !s.paymentSetup?.mfa) throw Error("Set up an authenticator in Security before authorizing this payment action.");
        Object.freeze(data);
        formElement.setAttribute('aria-busy','true');controls.forEach(([el])=>el.disabled=true);
        if (button) button.textContent=method === "passkey" ? "Verifying with Windows Hello…" : "Verifying authenticator…";
        if (status) status.textContent="Verifying this payment action…";
        if (method === "passkey") request={...data,passkeyProof:await PlatformPasskeys.verify(data)};
        if (button) button.textContent=data.op === "save" ? "Saving…" : "Processing…";
        if (status) status.textContent=data.op === "save" ? "Saving payment settings…" : "Processing authorized payment action…";
      }
      const result = await api(scope, request);
      if (formElement.isConnected) for (const input of formElement.querySelectorAll('input[type="password"]')) input.value = "";
      await refresh();
      msg(result.message || (result.queued ? "Queued. Refresh status to review the result." : "Changes saved"));
    } catch(e) { if (status && formElement.isConnected) status.textContent=e.message;msg(e.message); }
    finally {
      busy = false;
      if (payment && formElement.isConnected) {
        formElement.removeAttribute('aria-busy');controls.forEach(([el,disabled])=>el.disabled=disabled);
        if (button) button.textContent=label;
        factor(formElement);
      }
    }
  }
  return { view, payments, submit };
})();
