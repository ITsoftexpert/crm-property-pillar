const LocalVoiceSetup = (() => {
  function view(x) {
    if (!x) return '<article><h3>Local Twilio Voice test</h3><p>Refresh Integrations to load Voice setup.</p></article>';
    if (!x.runtime) return '<article><h3>Local Twilio Voice test</h3><p>Available only in the local SQLite test runtime. Hosted Voice uses its existing configuration.</p></article>';
    const field = (name, label, value, hint, attrs = "") => `<label for="lv-${name}">${label}<input id="lv-${name}" name="${name}" value="${esc(value || "")}" aria-describedby="lv-${name}-hint lv-${name}-error" ${attrs}></label><small id="lv-${name}-hint">${hint}</small><p id="lv-${name}-error" class="lv-error" data-lv-error="${name}" role="alert"></p>`;
    return `<article class="local-voice" id="local-twilio-voice" data-local-voice-panel data-workspace="${s.u.firm}"><h3>Local Twilio Voice test</h3>
      <p>One workspace, one purchased +1 From number and one verified +91 recipient. Saving, checking readiness and enabling test mode do not place a call.</p>
      <p class="lv-status" role="status">${esc(x.status)}</p><p role="status">${esc(x.reason || "Ready for an explicit call authorization. The public HTTPS forward has not been verified by a provider request.")}</p>
      ${x.entitlement ? `<p class="lv-error">${esc(x.entitlement)}</p><button type="button" class="ghost" data-a="nav" data-v="Plans">Open Plans</button>` : ""}
      <form data-local-voice="save">
      ${field("accountSid", "Twilio Account SID", x.accountSid, "Use the same Twilio account that owns the +1 Voice number and verified the +91 recipient.", 'required maxlength="34" autocomplete="off" spellcheck="false"')}
      ${x.hasToken ? '<p>Auth Token saved</p><button type="button" class="ghost" data-lv-action="replace">Replace token</button>' : ""}
      <div data-lv-token ${x.hasToken ? "hidden" : ""}>${field("authToken", "Twilio Auth Token", "", "Copy from Twilio Console. It stays encrypted on the server. A blank replacement keeps the saved token.", `type="password" maxlength="256" autocomplete="new-password" spellcheck="false" ${x.hasToken ? "disabled" : "required"}`)}</div>
      ${field("from", "Purchased Twilio +1 Voice number", x.from, "Enter the SMS/Voice account's purchased Voice-capable number in E.164 format, including +1.", 'type="tel" required maxlength="25" placeholder="+12025550123"')}
      ${field("recipient", "One verified +91 test recipient", x.recipient, "Use the exact recipient already verified in the same Twilio account. Only a CRM buyer with this phone can be called.", 'type="tel" required maxlength="25" placeholder="+919876543210"')}
      ${field("callbackOrigin", "Public HTTPS Voice callback origin", x.callbackOrigin, "Enter your trusted HTTPS forwarding origin, for example https://voice.example.com, without any path or trailing slash. Leave blank while setting up the forward; calls will remain unavailable.", 'type="url" maxlength="500" placeholder="https://voice.example.com" autocomplete="off"')}
      <button ${!x.ready ? "disabled" : ""}>Save Voice settings</button></form>
      <div class="lv-actions"><button type="button" data-lv-action="check">Check readiness</button><button type="button" data-lv-action="${x.enabled ? "disable" : "enable"}" ${!x.ready || (!x.enabled && (!x.hasToken || !x.callbackOrigin || !x.gateway.ready || x.entitlement)) ? "disabled" : ""}>${x.enabled ? "Disable local test mode" : "Enable local test mode"}</button><button type="button" class="ghost" data-lv-action="state">Refresh status</button></div>
      <details open><summary>Forward Voice callbacks only</summary><p>Keep the dashboard at <strong>http://127.0.0.1:57120</strong>. Configure your HTTPS proxy to forward only the following POST paths to the dedicated Voice-only listener:</p>
      <label>Private Voice callback target<input readonly value="${esc(x.gateway.target || "Listener not available yet")}"></label><ul>${x.paths.map(path => `<li><code>${esc(path)}</code></li>`).join("")}</ul>
      <p>The call reference is generated automatically for each authorization. Forward the original path, query, complete form body and X-Twilio-Signature header unchanged. The listener rejects login, dashboard, application API, recording and audio-clip routes. Never forward the whole CRM or port 57120. Pillar does not open a tunnel.</p>
      ${!x.gateway.ready ? `<p class="lv-error">${esc(x.gateway.error)}</p>` : '<p>The local callback listener is ready. Check readiness does not contact Twilio or probe your public HTTPS endpoint.</p>'}</details>
      <p>After setup: create the test buyer → Communication → Calls → Schedule outbound call → Provider default → recording off → permission reference → type CALL → Authorize call once.</p>
      <p>Saving changes or disabling suppresses queued local test calls. Failed or ambiguous attempts stay in Conversation history for review; they are never automatically redialled.</p>
      <a href="/communication">Open Communication</a><p class="lv-error" data-lv-error="action" role="alert"></p><p data-lv-feedback role="status" aria-live="polite"></p></article>`;
  }
  async function submit(form, op = "save") {
    const card = form.closest("[data-local-voice-panel]");
    if (card.dataset.pending === "true") return;
    const workspace = Number(card.dataset.workspace), x = s.localVoice, settings = card.querySelector("form");
    if (op === "enable" && (["accountSid", "from", "recipient", "callbackOrigin"].some(name => settings.elements[name].value !== x[name]) || settings.elements.authToken.value)) {
      card.querySelector('[data-lv-error="action"]').textContent = "Save changed Voice settings before enabling test mode."; return;
    }
    const data = op === "save" ? Object.fromEntries(new FormData(form)) : {};
    if (op === "save") data.authToken = data.authToken || "";
    card.querySelectorAll("[data-lv-error]").forEach(el => el.textContent = "");
    card.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
    const controls = [...card.querySelectorAll("button, input")].map(el => [el, el.disabled]);
    controls.forEach(([el]) => el.disabled = true);
    card.dataset.pending = "true"; card.setAttribute("aria-busy", "true");
    const feedback = card.querySelector("[data-lv-feedback]");
    feedback.textContent = op === "check" ? "Checking local readiness. No provider request…" : "Updating local Voice settings. No call will be placed…";
    try {
      const response = await fetch("/api/localvoice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, workspace, op, revision: x.revision }), signal: AbortSignal.timeout(15000) });
      const result = await response.json();
      if (!card.isConnected || s?.u?.firm !== workspace) return;
      if (!response.ok) {
        const name = ["accountSid", "authToken", "from", "recipient", "callbackOrigin"].includes(result.field) ? result.field : "action";
        if (name === "authToken") {
          card.querySelector("[data-lv-token]").hidden = false;
          const control = controls.find(([el]) => el === settings.elements.authToken);
          if (control) control[1] = false;
        }
        card.querySelector(`[data-lv-error="${name}"]`).textContent = result.error || "Unable to update Voice settings.";
        settings.elements.namedItem(name)?.setAttribute("aria-invalid", "true");
        feedback.textContent = "Check the highlighted field or readiness reason."; return;
      }
      settings.elements.authToken.value = "";
      s.localVoice = result; card.outerHTML = view(result);
      root.querySelector("[data-lv-feedback]").textContent = op === "save" ? "Saved and disabled. No call placed." : op === "enable" ? "Test mode enabled. No call placed. Use Authorize call with CALL in Communication." : op === "disable" ? "Test mode disabled. Queued test calls suppressed." : "Local readiness refreshed. No provider call or endpoint probe was made.";
    } catch { if (card.isConnected) feedback.textContent = "Result could not be confirmed. Refresh status before repeating the action."; }
    finally {
      if (card.isConnected) { card.dataset.pending = "false"; card.removeAttribute("aria-busy"); controls.forEach(([el, disabled]) => el.disabled = disabled); card.querySelector('[aria-invalid="true"]')?.focus(); }
    }
  }
  function click(button) {
    const card = button.closest("[data-local-voice-panel]");
    if (card.dataset.pending === "true") return;
    if (button.dataset.lvAction !== "replace") return submit(card.querySelector("form"), button.dataset.lvAction);
    card.querySelector("[data-lv-token]").hidden = false;
    const input = card.querySelector('[name="authToken"]'); input.disabled = false; input.focus(); button.hidden = true;
  }
  return { view, submit, click };
})();
