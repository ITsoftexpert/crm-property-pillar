const passwordField = () =>
  input(
    "Current password",
    "password",
    "password",
    'autocomplete="current-password"',
  );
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
      : "Local password mode") +
    "</p>" +
    (x.contact
      ? "<p>" +
        (x.contact.mode === "preview"
          ? "Simulated signup"
          : "Email and WhatsApp verified") +
        " · •••• " +
        esc(x.contact.last4) +
        "</p><p>Welcome " +
        (x.contact.mode === "preview" ? "preview" : "email") +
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
        ? btn("Connect Google", "googlelink")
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
          "</p>",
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
