const WorkspaceEmail = (() => {
  const statusName = (test, provider = "resend") => ({ Sending: "Sending test", Accepted: provider === "gmail" ? "Accepted by Gmail" : "Accepted by Resend", Failed: "Failed", Review: "Delivery uncertain" })[test?.status] || "Not sent yet";
  const field = (name, label, value, hint, options = "") =>
    `<label for="we-${name}">${label}<input id="we-${name}" name="${name}" value="${esc(value || "")}" aria-describedby="we-${name}-hint we-${name}-error" ${options}></label><small id="we-${name}-hint">${hint}</small><p id="we-${name}-error" data-email-error="${name}" class="email-error" role="alert"></p>`;
  const button = (label, disabled = false) => `<button type="submit" ${disabled ? "disabled" : ""}>${label}</button>`;
  function view(x, draft = {}) {
    if (!x) return '<article><h3>Email</h3><p>Email settings could not be loaded. Refresh this screen.</p></article>';
    const state = x.enabled ? "Workflow email enabled" : x.connected ? "Saved" : "Setup required";
    const test = x.test;
    const gmail = x.provider === "gmail", resendSaved = x.hasKey && !gmail, gmailSaved = x.hasKey && gmail;
    return `<article class="workspace-email" data-workspace="${s.u.firm}" aria-labelledby="we-title">
      <h3 id="we-title">Email</h3>
      <p>Connect your workspace sender for approved workflow emails and buyer cost-sheet PDFs.</p>
      <p class="email-status" role="status" aria-live="polite">${state}</p>
      ${!x.ready ? '<p role="alert">Email storage is unavailable. Please ask your administrator to check private server storage.</p>' : ""}
      ${x.legacy ? '<p>Your existing workflow email settings remain active until you save a new connection here.</p>' : ""}
      <section aria-labelledby="we-step1"><h4 id="we-step1">Step 1: Save your email sender</h4>
      <form data-workspace-email="save">
      <label for="we-provider">Email provider<select id="we-provider" name="provider"><option value="resend" ${!gmail ? "selected" : ""}>Resend</option><option value="gmail" ${gmail ? "selected" : ""}>Gmail SMTP</option></select></label>
      ${field("sender", `<span data-email-sender-label>${gmail ? "Gmail address" : "Sender email"}</span>`, draft.sender ?? x.sender, `<span data-email-sender-hint>${gmail ? "Use your Gmail address. Gmail sends from this authenticated address." : "Use an address on a domain verified in Resend."}</span>`, 'type="email" required maxlength="200" autocomplete="email"')}
      <fieldset data-workspace-provider="gmail" ${!gmail ? "hidden disabled" : ""}><legend>Gmail SMTP credentials</legend>
      ${gmailSaved ? '<p>App Password saved</p>' : ""}
      ${field("appPassword", "Google App Password", "", "Create an App Password in your Google Account security settings after enabling 2-Step Verification. This is not your normal Google password. Leave blank to keep the saved App Password.", `type="password" autocomplete="new-password" spellcheck="false" maxlength="64" ${!gmailSaved ? "required" : ""}`)}
      </fieldset><fieldset data-workspace-provider="resend" ${gmail ? "hidden disabled" : ""}><legend>Resend credentials</legend>
      ${resendSaved ? '<p>Resend API key: •••••••• (saved)</p><button type="button" class="ghost" data-email-action="replace">Replace key</button>' : ""}
      <div data-email-key ${resendSaved ? "hidden" : ""}>
      ${field("apiKey", "Resend API key", "", 'Create a sending key in <a href="https://resend.com/api-keys" target="_blank" rel="noopener noreferrer">Resend → API Keys</a>, then paste it here. Pillar keeps it encrypted and never displays the saved key.', `type="password" autocomplete="new-password" spellcheck="false" maxlength="503" ${resendSaved ? "disabled" : "required"}`)}
      </div></fieldset><p>Saving a sender, provider or credential switches workflow emails off until a fresh test is accepted.</p>
      ${button("Save settings", !x.ready)}
      </form></section>
      <section aria-labelledby="we-step2"><h4 id="we-step2">Step 2: Send a test email</h4>
      <form data-workspace-email="test">
      ${field("testInbox", "Test inbox", draft.testInbox ?? test?.inbox, "This is the inbox where you will receive the test email. Use an inbox you can open.", 'type="email" required maxlength="200" autocomplete="email"')}
      ${button("Send test email", !x.connected || !x.ready || test?.status === "Sending")}
      </form>
      <p class="email-test-status" role="status" aria-live="polite">${statusName(test, x.provider)}${test?.status === "Accepted" ? ". Check your inbox and spam folder. Provider acceptance does not confirm delivery." : ""}</p>
      ${test?.message ? `<p class="email-error">${esc(test.message)}</p>` : ""}
      ${test?.status === "Review" ? '<p>Check your email provider and inbox before trying again; the previous email may have been sent.</p>' : ""}
      <button type="button" class="ghost" data-email-action="refresh">Refresh status</button>
      </section>
      <section aria-labelledby="we-step3"><h4 id="we-step3">Step 3: Enable workflow emails</h4>
      <p>${x.enabled ? "Your saved sender is available to approved workflow emails, including buyer cost-sheet PDFs." : "Workflow emails stay off until you enable them after an accepted test."} Workflow approval, publishing, buyer permission and document access still apply. Preview workflows do not send emails.</p>
      <form data-workspace-email="${x.enabled ? "disable" : "enable"}">${button(x.enabled ? "Disable workflow emails" : "Enable workflow emails", !x.ready || (!x.enabled && (!x.connected || !x.verified)))}</form>
      ${x.connected ? '<form data-workspace-email="remove"><button type="submit" class="ghost">Remove connection</button></form>' : ""}
      </section><p data-email-error="action" class="email-error" role="alert"></p>
      <p data-email-feedback role="status" aria-live="polite"></p>
    </article>`;
  }
  function draft(card) {
    return {
      sender: card.querySelector('[name="sender"]')?.value,
      provider: card.querySelector('[name="provider"]')?.value,
      testInbox: card.querySelector('[name="testInbox"]')?.value,
    };
  }
  function showError(card, name, message) {
    const fieldName = ["sender", "apiKey", "appPassword", "testInbox"].includes(name) ? name : "action";
    if (fieldName === "apiKey") {
      card.querySelector("[data-email-key]").hidden = false;
      card.querySelector('[name="apiKey"]').disabled = false;
      card.querySelector('[name="apiKey"]').required = true;
    }
    const input = card.querySelector(`[name="${fieldName}"]`);
    input?.setAttribute("aria-invalid", "true");
    const error = card.querySelector(`[data-email-error="${fieldName}"]`);
    error.textContent = message;
    input?.focus();
  }
  async function submit(form, override) {
    const card = form.closest(".workspace-email");
    if (!card || card.dataset.pending === "true") return;
    const op = override || form.dataset.workspaceEmail;
    if (op === "remove" && !confirm("Remove this email connection? Queued workflow emails using it will stop.")) return;
    const snapshot = draft(card), workspace = Number(card.dataset.workspace);
    if (["test", "enable"].includes(op) && (snapshot.provider !== s.workspaceEmail.provider || snapshot.sender !== s.workspaceEmail.sender || card.querySelector('[name="apiKey"]').value || card.querySelector('[name="appPassword"]').value)) {
      showError(card, "action", "Save your sender or key changes first, then send a test email.");
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    const payload = { ...(op === "save" ? data : op === "test" ? { testInbox: data.testInbox } : {}), workspace, op, version: s.workspaceEmail.version ?? null };
    if (op === "save") { if (data.provider === "gmail") payload.appPassword = data.appPassword || ""; else payload.apiKey = data.apiKey || ""; }
    if (op === "remove") payload.confirm = true;
    if (op === "test" && s.workspaceEmail?.test?.status === "Review") {
      if (!confirm("Have you checked your provider and inbox for the previous test? Another test may send another email.")) return;
      payload.confirmUncertain = true;
    }
    for (const el of card.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    for (const el of card.querySelectorAll("[data-email-error]")) el.textContent = "";
    card.dataset.pending = "true";
    card.setAttribute("aria-busy", "true");
    const controls = [...card.querySelectorAll("button, select")].map(el => [el, el.disabled]);
    controls.forEach(([el]) => el.disabled = true);
    const feedback = card.querySelector("[data-email-feedback]");
    feedback.textContent = ({ test: "Sending test…", state: "Refreshing status…", disable: "Disabling workflow emails…", remove: "Removing connection…", enable: "Enabling workflow emails…" })[op] || "Saving…";
    if (op === "test") card.querySelector(".email-test-status").textContent = "Sending test";
    try {
      const response = await fetch("/api/workspaceemail", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json();
      if (!card.isConnected || s?.u?.firm !== workspace) return;
      if (!response.ok) {
        showError(card, result.field, result.error || "Unable to save email settings. Try again.");
        if (op === "test") card.querySelector(".email-test-status").textContent = statusName(s.workspaceEmail?.test, s.workspaceEmail.provider);
        feedback.textContent = "Please check the highlighted field or action.";
        return;
      }
      s.workspaceEmail = result;
      card.outerHTML = view(result, { ...snapshot, ...(op === "save" ? { sender: result.sender } : {}), ...(op === "remove" ? { sender: "" } : {}) });
      const current = root.querySelector(".workspace-email");
      if (result.test?.status === "Failed" && op === "test") showError(current, result.test.field, result.test.message);
      current.querySelector("[data-email-feedback]").textContent = ({ save: "Saved. Send a test email next.", enable: "Workflow email enabled.", disable: "Workflow emails disabled. Queued emails using this connection have been stopped.", remove: "Connection removed.", test: statusName(result.test, result.provider) })[op] || "Status updated.";
    } catch {
      if (!card.isConnected || s?.u?.firm !== workspace) return;
      showError(card, "action", op === "test" ? "Delivery uncertain. Refresh status and check your inbox before trying again." : "The result could not be confirmed. Refresh status before repeating this action.");
      feedback.textContent = "Unable to confirm the result.";
      if (op === "test") {
        card.querySelector(".email-test-status").textContent = "Delivery uncertain";
        // Fetch the saved attempt before allowing another send after a lost response.
        s.workspaceEmail.test = { ...s.workspaceEmail.test, status: "Review" };
      }
    } finally {
      if (card.isConnected) {
        card.dataset.pending = "false";
        card.removeAttribute("aria-busy");
        controls.forEach(([el, disabled]) => el.disabled = disabled);
      }
    }
  }
  function click(button) {
    const card = button.closest(".workspace-email");
    if (card.dataset.pending === "true") return;
    if (button.dataset.emailAction === "refresh") return submit(card.querySelector("form"), "state");
    const area = card.querySelector("[data-email-key]");
    area.hidden = false;
    const input = area.querySelector("input");
    input.disabled = false;
    input.required = true;
    input.focus();
    button.hidden = true;
  }
  function provider(form) {
    const card = form.closest(".workspace-email");
    if (card.dataset.pending === "true") return;
    const gmail = form.elements.provider.value === "gmail";
    for (const area of form.querySelectorAll("[data-workspace-provider]")) {
      area.hidden = area.disabled = area.dataset.workspaceProvider !== form.elements.provider.value;
      if (area.disabled) for (const input of area.querySelectorAll('input[type="password"]')) input.value = "";
    }
    card.querySelector("[data-email-sender-label]").textContent = gmail ? "Gmail address" : "Sender email";
    card.querySelector("[data-email-sender-hint]").textContent = gmail ? "Use your Gmail address. Gmail sends from this authenticated address." : "Use an address on a domain verified in Resend.";
  }
  return { view, submit, click, provider };
})();
