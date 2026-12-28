const passwordField = () =>
  input(
    "Current password",
    "password",
    "password",
    'autocomplete="current-password"',
  );
const PlatformSignup = (() => {
  const field = (x, name, label, hint, type = "text", secret = false, disabled = false, formId = "") =>
    `<div class="sd-field"><label for="ps-${name}">${label}<input id="ps-${name}" name="${name}" type="${type}" value="${secret ? "" : esc(x[name] || "")}" ${secret ? 'autocomplete="new-password"' : ""} ${disabled ? "disabled" : ""} ${formId ? `form="${formId}"` : ""} aria-describedby="ps-${name}-hint ps-${name}-error"></label><small id="ps-${name}-hint">${hint}</small><p id="ps-${name}-error" data-ps-error="${name}" class="email-error" role="alert"></p></div>`;
  function emailStatus(x, selected) {
    const configured = selected === "gmail" ? x.hasAppPassword && x.gmailAddress : x.hasKey && x.from;
    return !configured ? "Setup required" : selected === "gmail" && x.emailTest?.status === "Accepted by Gmail" ? "Test accepted" : "Saved";
  }
  function testHelp(x, selected, dirty = false) {
    if (selected !== "gmail") return "This screen supports test sends for Gmail only. Choose Gmail SMTP and save its settings to enable this button.";
    if (!x.canTestGmail) return x.source === "dashboard" ? "Dashboard settings take priority over startup settings. Save Gmail email settings here to configure a sender." : "Save your Gmail address and App Password using Save email settings first.";
    if (dirty) return "Use Save email settings for the changed Gmail address or App Password before testing.";
    if (!x.mfa && !x.hasPasskey) return "Complete verification setup using the link beside Save settings first.";
    return "Uses the saved Gmail sender. No WhatsApp setup or signup enable switch is needed for this protected test. Acceptance does not confirm inbox delivery.";
  }
  function view(x) {
    if (!x) return "<article>Signup delivery settings could not be loaded. Refresh this page.</article>";
    return `<article class="workspace-email signup-delivery"><p class="sd-intro">Manage platform signup messages. Workspace workflow emails are configured separately.</p>
    <form id="platform-signup-form" data-platform-signup="save">
    <article class="sd-card" aria-labelledby="sd-email-title"><div class="sd-card-heading"><h3 id="sd-email-title">Email sender</h3><span class="sd-status" data-ps-email-status role="status">${emailStatus(x, x.provider)}</span></div>
    <p class="sd-sender">Effective email sender: <strong data-ps-sender>${esc((x.provider === "gmail" ? x.gmailAddress : x.from) || "Not configured")}</strong><br>Source: ${x.source === "dashboard" ? "Dashboard" : x.source === "startup" ? "Server startup configuration" : "Not configured"}</p>
    <p>Effective Gmail sender: <strong>${esc(x.provider === "gmail" && x.hasAppPassword ? x.gmailAddress : "Not configured")}</strong></p>
    ${x.dashboardDisabled ? '<p>Dashboard signup delivery is disabled. Startup settings will not override it. A protected test of the dashboard Gmail sender does not enable signup delivery.</p>' : ""}
    <label for="ps-provider">Email provider<select id="ps-provider" name="provider"><option value="gmail" ${x.provider === "gmail" ? "selected" : ""}>Gmail SMTP</option><option value="resend" ${x.provider !== "gmail" ? "selected" : ""}>Resend</option></select></label>
    <fieldset data-ps-provider="gmail" ${x.provider !== "gmail" ? "disabled" : ""}><legend>Gmail SMTP settings</legend>
    ${x.provider !== "gmail" ? '<small data-ps-gmail-hint>Select Gmail SMTP above to edit and save these fields.</small>' : '<small data-ps-gmail-hint></small>'}
    ${field(x, "gmailAddress", "Gmail address", "The authenticated Gmail address will also be the sender. Custom SMTP hosts and sender overrides are not used.", "email")}
    ${x.hasAppPassword ? '<p class="sd-secret">App Password saved</p>' : ""}
    ${field(x, "appPassword", "App Password", "Create a Google App Password after enabling 2-Step Verification. Leave blank to keep the existing App Password, or enter a new value to replace it.", "password", true)}
    </fieldset>
    <fieldset data-ps-provider="resend" ${x.provider === "gmail" ? "hidden disabled" : ""}><legend>Resend settings</legend>
    ${field(x, "from", "Sender email", "Use an address on your verified Resend domain.", "email")}
    ${x.hasKey ? '<p class="sd-secret">Resend API key <span class="sd-status">Saved</span></p>' : ""}
    ${field(x, "apiKey", "Resend API key", "Copy a sending key from Resend → API Keys. Leave blank to keep the saved key.", "password", true)}
    </fieldset>
    <button type="button" data-platform-email-save ${!x.ready ? "disabled" : ""}>Save email settings</button>
    <small>Email-only Save requires admin verification and leaves saved WhatsApp settings and the signup delivery switch unchanged.</small>
    <section class="sd-test" aria-labelledby="sd-test-title"><h4 id="sd-test-title">Test your saved sender</h4>
    ${field({}, "testInbox", "Test inbox", "The test email will arrive in this inbox.", "email", false, x.provider !== "gmail")}
    <div class="sd-test-action"><button type="button" data-platform-email-test aria-describedby="ps-test-help" ${x.provider !== "gmail" || !x.canTestGmail || (!x.mfa && !x.hasPasskey) ? "disabled" : ""}>Send test email</button><small id="ps-test-help">${testHelp(x, x.provider)}</small></div>
    <p data-ps-test-result role="status" aria-live="polite">${x.provider === "gmail" ? esc(x.emailTest?.status || "No test sent") : "Test email is unavailable for Resend on this screen."}${x.provider === "gmail" && x.emailTest?.status === "Accepted by Gmail" ? ". Check your inbox and spam folder." : ""}</p>
    ${x.emailTest?.message && x.provider === "gmail" ? `<p class="email-error">${esc(x.emailTest.message)}</p>` : ""}
    </section></article>
    <article class="sd-card" aria-labelledby="sd-wa-title"><h3 id="sd-wa-title">WhatsApp OTP</h3><p>Use your approved Meta authentication template for the second signup step.</p>
    <div class="sd-columns">
    ${field(x, "numberId", "Meta Phone Number ID", "Find this in Meta Developers → WhatsApp → API Setup. This is not the phone number itself.")}
    <div class="sd-field-group">${x.hasToken ? '<p class="sd-secret">Meta access token <span class="sd-status">Saved</span></p>' : ""}
    ${field(x, "token", "Meta messaging access token", "Use a token with WhatsApp messaging permission. Leave blank to keep the saved token.", "password", true)}
    </div>
    ${field(x, "version", "Graph API version", "Enter the supported version used by your Meta app, including its v prefix.")}
    ${field(x, "template", "Approved authentication template", "Copy the exact approved template name. It must have a copy-code button and five-minute expiry.")}
    ${field(x, "language", "Template language code", "Copy the approved template language, for example en_US or hi.")}
    </div><section class="sd-phone-test" aria-label="Test phone restrictions">
    <label class="check"><input type="checkbox" name="testOnly" ${x.testOnly || (!x.saved && !x.hasToken) ? "checked" : ""}>Restrict WhatsApp OTPs to test phone numbers</label>
    ${field({ allowedPhones: x.allowedPhones.join(", ") }, "allowedPhones", "Allowed test phone numbers", "Include + and country code; separate numbers with commas. Required when test restriction is on.")}
    </section></article>
    <article class="sd-card sd-save" aria-labelledby="sd-save-title"><h3 id="sd-save-title">Save and verification</h3>
    <label class="check"><input type="checkbox" name="enabled" ${x.enabled ? "checked" : ""}>Enable provider delivery for new signups and welcome emails</label>
    <small>Delivery off pauses new registration. Saving never sends a test message.</small>
    <div class="sd-save-action"><button type="submit" aria-describedby="ps-save-help" ${!x.ready ? "disabled" : ""}>Save settings</button>
    <p id="ps-save-help" role="status">Admin verification required to save. ${!x.mfa && !x.hasPasskey ? '<span class="sd-save-blocked">Saving blocked until setup.</span> ' : ""}<a href="#signup-verification" data-platform-setup>Verification options</a></p></div>
    <p data-ps-error="action" class="email-error" role="alert"></p><p data-ps-status role="status" aria-live="polite"></p>
    </article></form><details id="signup-verification" class="sd-card sd-verification"><summary>Verification options</summary>
    ${x.mfa ? field({}, "otp", "Authenticator or recovery code", "Enter a fresh code here, then select Save settings. Leave blank to use your saved Windows Hello passkey.", "password", true, false, "platform-signup-form") : ""}
    ${btn("Open Security", "nav", "Security", "ghost")}${PlatformPasskeys.view(x, true)}</details></article>`;
  }
  async function submit(form, op = "save") {
    if (form.dataset.pending) return;
    provider(form);
    if (!s.platformSignup.mfa && !s.platformSignup.hasPasskey) {
      form.querySelector('[data-ps-error="action"]').textContent = "Saving is blocked. Open Verification options beside Save settings to set up admin verification.";
      form.querySelector("[data-platform-setup]").focus();
      return;
    }
    const body = Object.fromEntries(new FormData(form));
    body.op = op; body.revision = s.platformSignup.revision;
    body.testOnly = form.elements.testOnly.checked; body.enabled = form.elements.enabled.checked;
    if (op === "test") {
      if (body.provider !== "gmail" || body.provider !== s.platformSignup.provider || body.gmailAddress.trim().toLowerCase() !== s.platformSignup.gmailAddress.trim().toLowerCase() || body.appPassword) {
        form.querySelector('[data-ps-error="action"]').textContent = "Use Save email settings for Gmail changes before sending a test email."; return;
      }
      const otp = body.otp;
      for (const k of Object.keys(body)) if (!["op", "revision", "testInbox"].includes(k)) delete body[k];
      if (otp) body.otp = otp;
      if (["Delivery uncertain", "Sending"].includes(s.platformSignup.emailTest?.status)) {
        if (!confirm("Have you checked the inbox for the previous test? Another test may send another email.")) return;
        body.confirmUncertain = true;
      }
    }
    if (op === "save-email") {
      for (const k of Object.keys(body)) if (!["op", "revision", "provider", "gmailAddress", "appPassword", "from", "apiKey", "otp"].includes(k)) delete body[k];
    }
    for (const p of form.querySelectorAll("[data-ps-error]")) p.textContent = "";
    for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    const buttons = [...form.querySelectorAll("button")].map(el => [el, el.disabled]), status = form.querySelector("[data-ps-status]");
    const saveButton = form.querySelector(op === "save-email" ? "[data-platform-email-save]" : 'button[type="submit"]'), saveLabel = saveButton.textContent;
    const selector = form.elements.provider;
    selector.disabled = true;
    form.dataset.pending = "true"; form.setAttribute("aria-busy", "true"); buttons.forEach(([el]) => el.disabled = true);
    if (op !== "test") saveButton.textContent = "Verifying…";
    status.textContent = op === "test" ? "Verifying before sending test…" : "Verifying before saving…";
    try {
      if (!body.otp && s.platformSignup.hasPasskey) body.passkeyProof = await PlatformPasskeys.verify(body);
      status.textContent = op === "test" ? "Sending test email…" : "Saving settings…";
      if (op !== "test") saveButton.textContent = "Saving…";
      const response = await fetch("/api/signupdelivery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      const result = await response.json();
      if (!form.isConnected) return;
      if (!response.ok) {
        const name = ["from", "apiKey", "token", "numberId", "version", "template", "language", "allowedPhones", "gmailAddress", "appPassword", "testInbox"].includes(result.field) ? result.field : "action";
        form.querySelector(`[data-ps-error="${name}"]`).textContent = result.error || "Unable to save settings.";
        form.elements[name]?.setAttribute("aria-invalid", "true");
        form.elements[name]?.focus(); status.textContent = "Check the error and verify this action again before retrying.";
        return;
      }
      form.elements.appPassword.value = "";
      s.platformSignup = result;
      form.closest("article").outerHTML = view(result);
      root.querySelector("[data-ps-status]").textContent = op === "test" ? result.emailTest?.status + ". Check the test inbox before trying again." : op === "save-email" ? "Email settings saved. Saved WhatsApp settings and the signup delivery switch were not changed. No message was sent." : "Saved. No test message was sent. Pending signup codes were reset; restart any registration already in progress.";
    } catch (error) {
      if (form.isConnected) status.textContent = error.name === "NotAllowedError" ? "Windows Hello was cancelled. Nothing was submitted." : "Could not confirm the action. " + error.message + " Refresh this page before retrying.";
    } finally {
      if (form.isConnected) { if (form.elements.otp) form.elements.otp.value = ""; delete form.dataset.pending; form.removeAttribute("aria-busy"); buttons.forEach(([el, disabled]) => el.disabled = disabled); selector.disabled = false; saveButton.textContent = saveLabel; }
    }
  }
  function provider(form) {
    const selected = form.elements.provider.value, x = s.platformSignup;
    for (const el of form.querySelectorAll("[data-ps-provider]")) {
      el.disabled = el.dataset.psProvider !== selected;
      el.hidden = el.disabled && el.dataset.psProvider !== "gmail";
      if (el.disabled) for (const secret of el.querySelectorAll('input[type="password"]')) secret.value = "";
    }
    form.querySelector("[data-ps-gmail-hint]").textContent = selected === "gmail" ? "" : "Select Gmail SMTP above to edit and save these fields.";
    form.elements.testInbox.disabled = selected !== "gmail";
    const dirty = selected === "gmail" && (form.elements.gmailAddress.value.trim().toLowerCase() !== x.gmailAddress.trim().toLowerCase() || !!form.elements.appPassword.value);
    form.querySelector("[data-platform-email-test]").disabled = selected !== "gmail" || !x.canTestGmail || dirty || (!x.mfa && !x.hasPasskey);
    form.querySelector("#ps-test-help").textContent = testHelp(x, selected, dirty);
    form.querySelector("[data-ps-email-status]").textContent = emailStatus(x, selected);
    form.querySelector("[data-ps-sender]").textContent = (x.provider === "gmail" ? x.gmailAddress : x.from) || "Not configured";
    form.querySelector("[data-ps-test-result]").textContent = selected === "gmail" ? (x.emailTest?.status || "No test sent") + (x.emailTest?.status === "Accepted by Gmail" ? ". Check your inbox and spam folder." : "") : "Test email is unavailable for Resend on this screen.";
  }
  return { view, submit, provider };
})();
const factorField = (name = "otp") =>
  input(
    "Authenticator or recovery code",
    name,
    "text",
    'autocomplete="one-time-code"',
  );
function securityPage() {
  const { security: x } = s.u;
  const tools = x.available
    ? x.mfa
      ? form(
          "security",
          '<input type="hidden" name="op" value="disable">' +
            passwordField() +
            factorField("code"),
          "Disable authenticator",
        )
      : form(
          "security",
          '<input type="hidden" name="op" value="begin">' + passwordField(),
          "Set up authenticator",
        )
    : "<p>Configure a private MFA key to enable setup.</p>";
  return (
    '<div class="split"><article><h3>Authenticator app</h3><p>' +
    (x.mfa
      ? "Enabled · Keep your recovery codes offline."
      : "Use a new six-digit code each time you sign in.") +
    '</p><div id="factor">' +
    tools +
    "</div></article><article><h3>Sign-in methods</h3><p>Email verification · " +
    (x.emailOTP
      ? "Enabled for password signups and accounts without an authenticator"
      : "Password sign-in") +
    "</p>" +
    (x.contact
      ? "<p>" +
        (x.contact.mode === "preview"
          ? "Account registered"
          : "Email and WhatsApp verified") +
        " · •••• " +
        esc(x.contact.last4) +
        "</p><p>Welcome " +
        (x.contact.mode === "preview" ? "message" : "email") +
        " · " +
        esc(x.contact.welcome) +
        "</p>"
      : "") +
    "<p>Google · " +
    (x.linked
      ? "Connected"
      : x.google
        ? "Available"
        : "Provider setup required") +
    "</p>" +
    (x.linked
      ? form(
          "security",
          '<input type="hidden" name="op" value="unlink">' +
            passwordField() +
            (x.mfa ? factorField() : ""),
          "Disconnect Google",
        )
      : x.google
        ? "<p>Choose the Google account with the same email as your Pillar sign-in. Confirm your current password after returning; your authenticator is also required if enabled.</p>" + btn("Connect Google", "googlelink")
        : "") +
    "<h3>Other sessions</h3><p>Keep this browser signed in and revoke access on your other devices.</p>" +
    form(
      "security",
      '<input type="hidden" name="op" value="revoke">' +
        input(
          "Re-enter password",
          "revokePassword",
          "password",
          'autocomplete="current-password"',
        ) +
        (x.mfa ? factorField() : ""),
      "Sign out other sessions",
    ) +
    "</article></div>"
  );
}
function setupFactor(result) {
  document.getElementById("factor").innerHTML =
    '<p>Scan in your authenticator or enter the secret manually.</p><img width="210" height="210" alt="Authenticator setup" src="' +
    esc(result.qr) +
    '"><code>' +
    esc(result.secret) +
    "</code>" +
    form(
      "security",
      '<input type="hidden" name="op" value="confirm">' +
        input(
          "Six-digit code",
          "code",
          "text",
          'inputmode="numeric" pattern="[0-9]{6}"',
        ),
      "Verify and enable",
    );
}
function loginPrompt(result) {
  const f = root.querySelector("form");
  if (f.elements.otp) return;
  const button = f.querySelector("button");
  button.insertAdjacentHTML("beforebegin", factorField());
  button.textContent = "Verify authenticator";
  f.elements.otp.focus();
}
async function afterGoogle() {
  const g = await api("googleinfo");
  if (g.link) {
    if (!s) throw Error("Sign in again, then link from Security.");
    page = "Security";
    render();
    document.getElementById("factor").innerHTML =
      "<p>Link " +
      esc(g.email) +
      " to this account?</p>" +
      form(
        "security",
        '<input type="hidden" name="op" value="link">' +
          passwordField() +
          (s.u.security.mfa ? factorField() : ""),
        "Confirm Google link",
      );
    return;
  }
  if (g.conflict)
    return msg("Sign in with your password and connect Google from Security.");
  auth("login");
  const target = root.querySelector(".entry article");
  target.innerHTML =
    "<h2>" +
    (g.existing ? "Google sign-in" : "Create a workspace") +
    "</h2><p>" +
    esc(g.email) +
    "</p>" +
    form(
      "googlelogin",
      g.existing
        ? ""
        : input("Company name", "company") +
            signupPhone(true) +
            input(
              "Set a backup password",
              "password",
              "password",
              'minlength="12"',
            ) +
            trialChoice(),
      g.existing ? "Continue" : "Create workspace",
    ) +
    btn("Back to sign-in", "auth", "login", "ghost");
  window.PillarHelp?.sync();
}
function billingReview() {
  const rows = [
    ...s.review.map(
      (r) =>
        "#" + r.firm + " · " + r.provider + " · " + r.status + " · " + r.ref,
    ),
    ...s.exceptions.map((e) => e.provider + " · " + e.kind + " · " + e.eventid),
  ];
  return rows.length
    ? "<article><h3>Billing review</h3><p>Reconcile in the provider dashboard before changing access.</p>" +
        rows.map((r) => "<p>" + esc(r) + "</p>").join("") +
        s.exceptions
          .filter((x) => x.kind === "review refund")
          .map((x) =>
            form(
              "reconcile",
              hidden("provider", x.provider) +
                hidden("eventid", x.eventid) +
                "<p>" +
                esc(x.eventid) +
                " · Records a review only. Reconcile credits and access separately.</p>" +
                choose(
                  "Review outcome",
                  "outcome",
                  [
                    "Partial matched",
                    "Subscription matched",
                    "No adjustment",
                  ].map((k) => [k, k]),
                ) +
                input("Evidence reference", "evidence") +
                input("Type RECONCILED", "confirm"),
              "Record review",
            ),
          )
          .join("") +
        "</article>"
    : "";
}
function billingPanel() {
  const b = s.billing;
  if (!b) return "";
  const inr = (amount) =>
    "₹" + (amount / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const buy = (op, amount, plan = "") =>
    b.providers
      .map((provider) =>
        form(
          "checkout",
          '<input type="hidden" name="op" value="' +
            op +
            '"><input type="hidden" name="amount" value="' +
            amount +
            '"><input type="hidden" name="credits" value="' +
            b.pack.credits +
            '"><input type="hidden" name="plan" value="' +
            esc(plan) +
            '"><input type="hidden" name="provider" value="' +
            provider +
            '">',
          provider === "stripe" ? "Stripe" : "Razorpay",
        ),
      )
      .join("");
  const options = s.plans
    .filter((p) => p.price > 0)
    .map(
      (p) =>
        '<div class="row"><strong>' +
        esc(p.name) +
        " · " +
        inr(p.price * 100) +
        '/month</strong><div class="tools">' +
        buy("plan", p.price * 100, p.name) +
        "</div></div>",
    )
    .join("");
  const status = b.subscription;
  const custom = b.packages.some((x) =>
    ["Pending", "Active", "Creating", "Review"].includes(x.status),
  );
  return (
    (b.sandbox && b.providers.length
      ? "<p>Payment sandbox · Use test details only</p>"
      : "") +
    '<div class="split wallet"><article><small>AI WALLET</small><h2>' +
    fmt(b.balance) +
    " credits</h2><p>" +
    Math.max(0, s.f.credits - s.sales.used) +
    " monthly credits left · Used before your wallet</p>" +
    (b.providers.length
      ? "<p>" +
        b.pack.credits +
        " credits · " +
        inr(b.pack.amount) +
        ' one time</p><div class="tools">' +
        buy("topup", b.pack.amount) +
        "</div>"
      : "<p>Top-ups are off until payment providers are configured.</p>") +
    "<details><summary>Credit activity</summary>" +
    (b.ledger
      .map(
        (r) =>
          "<p>" +
          date(r.at) +
          " · " +
          esc(r.reason) +
          " · " +
          (r.delta > 0 ? "+" : "") +
          r.delta +
          "</p>",
      )
      .join("") || "<p>No credit activity yet</p>") +
    "</details></article><article><small>SUBSCRIPTION</small><h2>" +
    esc(s.f.features?.length ? "Module package" : s.f.plan) +
    "</h2><p>" +
    esc(status || "No automatic renewal") +
    (s.f.expires ? " · Access until " + date(s.f.expires) : "") +
    "</p>" +
    (["Active", "Past due"].includes(status)
      ? form(
          "checkout",
          '<input type="hidden" name="op" value="cancel">',
          "Cancel renewal",
        )
      : !custom && b.providers.length && (!status || status === "Pending")
        ? "<p>Monthly renewal until cancelled or the provider term expires. Activation follows verified payment.</p>" +
          options
        : "") +
    "<details><summary>Orders and payments</summary>" +
    b.orders
      .filter((o) => o.plan || o.credits)
      .map(
        (o) =>
          "<p>" +
          date(o.created) +
          " · " +
          esc(o.plan || o.credits + " credits") +
          " · " +
          inr(o.amount) +
          " · " +
          esc(o.provider) +
          " · " +
          esc(o.status) +
          "</p>" + (["Pending","Creating","Review","Past due"].includes(o.status) ? form("paymentrecover",hidden("ref",o.ref) +
            '<label>Provider checkout ID if creation was uncertain (optional)<input name="remote" maxlength="180"></label>',"Check payment status") : ""),
      )
      .join("") +
    b.receipts
      .filter((o) => o.plan || o.credits)
      .map(
        (r) =>
          "<p>" +
          date(r.at) +
          " · " +
          esc(r.payment) +
          " · " +
          inr(r.amount) +
          (r.refunded ? " · Refunded" : "") +
          "</p>",
      )
      .join("") +
    "</details>" +
    btn("Refresh billing", "nav", "Plans", "ghost") +
    "</article></div>"
  );
}
