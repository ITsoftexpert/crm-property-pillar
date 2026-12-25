const BuyerPortalSMS = (() => {
  function view(x) {
    if (!x) return '<article><h3>Buyer Portal SMS OTP</h3><p>Settings could not be loaded. Refresh Integrations.</p></article>';
    const blocked = !x.ready || (x.requiresMFA && !x.mfa);
    const field = (name, label, value, hint, attrs) => `<label for="bs-${name}">${label}<input id="bs-${name}" name="${name}" value="${esc(value || "")}" aria-describedby="bs-${name}-hint bs-${name}-error" ${attrs}></label><small id="bs-${name}-hint">${hint}</small><p id="bs-${name}-error" data-buyer-sms-error="${name}" class="buyer-sms-error" role="alert"></p>`;
    return `<article class="buyer-sms" id="buyer-portal-sms" data-buyer-sms-panel data-workspace="${s.u.firm}" aria-labelledby="bs-title">
      <h3 id="bs-title">Buyer Portal SMS OTP</h3><p>Let authorized test buyers receive a phone verification code on your published project page. This connection sends buyer portal codes only.</p>
      <p class="buyer-sms-status" role="status" aria-live="polite">${esc(x.status)}</p>
      ${x.sender ? `<p>Saved SMS sender: <strong>${esc(x.sender)}</strong></p>` : ""}
      ${x.message ? `<p class="buyer-sms-error" role="alert">${esc(x.message)}</p>` : ""}
      ${x.legacy ? '<p>Your existing server-configured buyer SMS remains active until you save or disable this UI connection. Partner and workflow senders keep their own settings.</p>' : ""}
      ${!x.ready ? '<p class="buyer-sms-error">Private credential storage is unavailable. Ask your administrator to check the existing workspace vault.</p>' : ""}
      <form data-buyer-sms="save">
      ${field("accountSid", "Twilio Account SID", x.accountSid, 'Copy the Account SID beginning with AC from your <a href="https://console.twilio.com/" target="_blank" rel="noopener noreferrer">Twilio Console</a>.', 'required maxlength="34" autocomplete="off" spellcheck="false"')}
      ${x.hasToken ? '<p>Auth Token saved</p><button type="button" class="ghost" data-buyer-sms-action="replace">Replace token</button>' : ""}
      <div data-buyer-sms-token ${x.hasToken ? "hidden" : ""}>
      ${field("authToken", "Twilio Auth Token", "", "Copy the Auth Token from the same Twilio account. Pillar encrypts it and never displays it after saving. A blank replacement keeps the saved token.", `type="password" maxlength="256" autocomplete="new-password" spellcheck="false" ${x.hasToken ? "disabled" : "required"}`)}
      </div>
      ${field("sender", "SMS From sender", x.sender, "Use your SMS-capable Twilio number with +country code, or an approved alphanumeric Sender ID supported by your destination. The sender must belong to your Twilio account.", 'required maxlength="40" autocomplete="off" spellcheck="false"')}
      <label for="bs-allowedPhones">Allowed test phone numbers with country code<textarea id="bs-allowedPhones" name="allowedPhones" rows="4" maxlength="1500" required aria-describedby="bs-allowedPhones-hint bs-allowedPhones-error" placeholder="+91 98765 43210">${esc(x.allowedPhones)}</textarea></label>
      <small id="bs-allowedPhones-hint">Enter 1–20 authorized test phones, one per line. Use only people who agreed to receive this test code. Twilio trial accounts may also require recipients verified in Twilio Console. This list does not grant marketing consent.</small>
      <p id="bs-allowedPhones-error" data-buyer-sms-error="allowedPhones" class="buyer-sms-error" role="alert"></p>
      <p>Saving does not send an SMS. It switches Buyer Portal SMS off until you explicitly enable it.</p>
      <button type="submit" ${blocked ? "disabled" : ""}>Save settings</button></form>
      ${x.requiresMFA && !x.mfa ? '<p class="buyer-sms-error">Enable your authenticator in Security before changing these settings.</p><button type="button" class="ghost" data-a="nav" data-v="Security">Open Security</button>' : ""}
      <div class="buyer-sms-actions"><button type="button" data-buyer-sms-action="${x.enabled ? "disable" : "enable"}" ${blocked || (!x.enabled && !x.hasToken) ? "disabled" : ""}>${x.enabled ? "Disable Buyer Portal SMS" : "Enable Buyer Portal SMS"}</button>${!x.enabled && x.legacy ? `<button type="button" class="ghost" data-buyer-sms-action="disable" ${blocked ? "disabled" : ""}>Disable Buyer Portal SMS</button>` : ""}<button type="button" class="ghost" data-buyer-sms-action="state">Refresh status</button></div>
      <p>After enabling, open your published project page → Access your project → buyer → Send code. Unlisted test numbers are blocked on the server. Email, marketing SMS, WhatsApp and partner OTP settings are independent.</p>
      ${x.lastDelivery ? `<p role="status">Last buyer SMS request: ${esc(x.lastDelivery.status)}. ${esc(x.lastDelivery.message || "")}</p>` : ""}
      <p data-buyer-sms-error="action" class="buyer-sms-error" role="alert"></p><p data-buyer-sms-feedback role="status" aria-live="polite"></p>
    </article>`;
  }
  async function submit(form, op = "save") {
    const card = form.closest("[data-buyer-sms-panel]");
    if (card.dataset.pending === "true") return;
    const workspace = Number(card.dataset.workspace), x = s.buyerSMS;
    const settings = card.querySelector("form");
    if (op === "enable" && (settings.elements.accountSid.value.trim() !== x.accountSid || settings.elements.sender.value.trim() !== x.sender || settings.elements.allowedPhones.value !== x.allowedPhones || settings.elements.authToken.value)) {
      card.querySelector('[data-buyer-sms-error="action"]').textContent = "Save your changed settings first, then enable Buyer Portal SMS.";
      return;
    }
    for (const el of card.querySelectorAll("[data-buyer-sms-error]")) el.textContent = "";
    for (const el of card.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    const data = op === "save" ? Object.fromEntries(new FormData(settings)) : {};
    if (op === "save") data.authToken = data.authToken || "";
    const controls = [...card.querySelectorAll("input, textarea, button")].map(el => [el, el.disabled]);
    controls.forEach(([el]) => el.disabled = true);
    card.dataset.pending = "true";
    card.setAttribute("aria-busy", "true");
    const feedback = card.querySelector("[data-buyer-sms-feedback]");
    feedback.textContent = op === "save" ? "Saving settings…" : op === "enable" ? "Enabling Buyer Portal SMS…" : op === "disable" ? "Disabling Buyer Portal SMS…" : "Refreshing status…";
    try {
      const response = await fetch("/api/buyerportalsms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, workspace, op, revision: x.revision }), signal: AbortSignal.timeout(20000) });
      const result = await response.json();
      if (!card.isConnected || s?.u?.firm !== workspace) return;
      if (!response.ok) {
        const name = ["accountSid", "authToken", "sender", "allowedPhones"].includes(result.field) ? result.field : "action";
        if (name === "authToken") {
          card.querySelector("[data-buyer-sms-token]").hidden = false;
          settings.elements.authToken.disabled = false;
          const saved = controls.find(([el]) => el === settings.elements.authToken);
          if (saved) saved[1] = false;
        }
        card.querySelector(`[data-buyer-sms-error="${name}"]`).textContent = result.error || "Unable to update Buyer SMS settings.";
        settings.elements.namedItem(name)?.setAttribute("aria-invalid", "true");
        feedback.textContent = "Check the highlighted field or action.";
        return;
      }
      settings.elements.authToken.value = "";
      s.buyerSMS = result;
      card.outerHTML = view(result);
      root.querySelector("[data-buyer-sms-feedback]").textContent = op === "save" ? "Saved. No SMS was sent. Enable Buyer Portal SMS when ready." : op === "enable" ? "Buyer Portal SMS enabled for the allowed test phones." : op === "disable" ? "Buyer Portal SMS disabled. The legacy sender will not be used for buyer requests." : "Status refreshed.";
    } catch {
      if (card.isConnected && s?.u?.firm === workspace) feedback.textContent = "The result could not be confirmed. Refresh status before trying again.";
    } finally {
      if (card.isConnected) {
        card.dataset.pending = "false";
        card.removeAttribute("aria-busy");
        controls.forEach(([el, disabled]) => el.disabled = disabled);
        card.querySelector('[aria-invalid="true"]')?.focus();
      }
    }
  }
  function click(button) {
    const card = button.closest("[data-buyer-sms-panel]");
    if (card.dataset.pending === "true") return;
    if (button.dataset.buyerSmsAction !== "replace") return submit(card.querySelector("form"), button.dataset.buyerSmsAction);
    card.querySelector("[data-buyer-sms-token]").hidden = false;
    const input = card.querySelector('[name="authToken"]');
    input.disabled = false;
    input.focus();
    button.hidden = true;
  }
  return { view, submit, click };
})();
