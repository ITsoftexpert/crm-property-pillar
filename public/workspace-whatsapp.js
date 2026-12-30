const WorkspaceWA = (() => {
  function view(x) {
    if (!x) return '<article><h3>Workspace WhatsApp</h3><p>Refresh Integrations to load setup.</p></article>';
    const blocked = !x.ready || (x.requiresMFA && !x.mfa);
    const field = (name, label, value, help, type = "text") => `<label for="ww-${name}">${label}<input id="ww-${name}" name="${name}" type="${type}" value="${esc(value || "")}" maxlength="${type === "password" ? "4096" : "120"}" autocomplete="${type === "password" ? "new-password" : "off"}" aria-describedby="ww-${name}-hint"><small id="ww-${name}-hint">${help}</small></label><p class="ww-error" data-ww-error="${name}" role="alert"></p>`;
    const secret = (name, label, saved, hint) => field(name, label + (saved ? " · Saved" : ""), "", hint + " Leave blank to keep the saved value.", "password");
    const actions = (op, title, flow, disabled = false) => `<button type="button" data-ww-action="${op}" ${flow ? `data-flow="${flow}"` : ""} ${disabled ? "disabled" : ""}>${title}</button>`;
    const flowNames = { otp: "Buyer WhatsApp OTP", brochure: "Brochure + Maps", ai: "AI Sales replies", welcome: "Enquiry welcome" };
    return `<article class="workspace-wa" id="workspace-whatsapp" data-ww-panel data-workspace="${s.u.firm}"><h3>Workspace WhatsApp · Meta Cloud API</h3>
      <p>Active sender: <strong>${esc(x.displayPhone || x.number || "Setup required")}</strong> · Phone Number ID ${esc(x.number || "not saved")}. This workspace connection is separate from Platform Signup Delivery.</p>
      <p role="status">${esc(x.message || "Save sender credentials, check templates, then enable each flow you need. Saving sends no messages.")}</p>
      ${!x.ready ? '<p class="ww-error">Private workspace credential storage is unavailable.</p>' : ""}
      <form data-workspace-wa="save">
      ${field("number", "WhatsApp Phone Number ID", x.number, "Meta → WhatsApp → API Setup. Keep your existing linked workspace sender when one is present.")}
      ${field("waba", "WhatsApp Business Account ID", x.waba, "Use the business account that owns this sender and the approved templates.")}
      ${field("version", "Graph API version", x.version, "Enter the supported version configured for your Meta app, in vNN.0 format.")}
      ${secret("token", "Meta access token", x.hasToken, "Use a server access token with WhatsApp messaging and template-management read permission.")}
      ${secret("secret", "Meta App Secret", x.hasSecret, "From the sender's Meta app. Used only to verify incoming webhook signatures.")}
      ${secret("verify", "Webhook verify token", x.hasVerify, "Choose a private verify token and enter the same value when registering the callback in Meta.")}
      ${field("otpTemplate", "Buyer OTP authentication template", x.otpTemplate, "Approved AUTHENTICATION template: one code body parameter and one COPY_CODE OTP button. Do not use the brochure template here.")}
      ${field("brochureTemplate", "Brochure + Maps document template", x.brochureTemplate, "Approved template: DOCUMENT header, body {{1}} = project name and {{2}} = Google Maps URL, with no buttons or other parameters.")}
      ${field("language", "Exact template language", x.language, "For example en_US. Both configured templates must have this approved language.")}
      <label for="ww-phones">Allowed test phones with country code<textarea id="ww-phones" name="allowedPhones" rows="4" maxlength="2000" placeholder="+91 98765 43210">${esc(x.allowedPhones)}</textarea><small>One number per line, up to 30. Buyer OTP, brochure delivery and replies from this UI-managed sender are limited to these authorized test numbers.</small></label><p class="ww-error" data-ww-error="allowedPhones" role="alert"></p>
      <button ${blocked ? "disabled" : ""}>Save WhatsApp settings</button></form>
      ${x.canChangeSender ? `<div class="ww-actions">${actions("change-sender", "Change sender", null, blocked)}</div><p>To replace this manual sender, enter the proposed IDs and access token above, then choose Change sender. You will confirm both sender IDs. Metadata is checked without messaging; flows stay disabled and old queued messages are not transferred. Keep the old IDs and valid token privately if you may switch back.</p>` : ""}
      <label>Webhook callback URL<input readonly value="${esc(x.webhook)}"></label><p>Meta must reach this exact callback over public HTTPS for real inbound replies and delivery receipts. A laptop-only localhost URL is not reachable by Meta. Register the same verify token and subscribe to messages in your Meta app.</p>
      ${x.requiresMFA && !x.mfa ? '<p class="ww-error">Enable your authenticator in Security before changing WhatsApp settings.</p><button type="button" data-a="nav" data-v="Security">Open Security</button>' : ""}
      <div class="ww-actions">${actions("check", "Check approved templates", null, blocked || !x.revision)}${actions("state", "Refresh WhatsApp status")}</div>
      <p>Check templates reads provider metadata and sender ownership; it does not send a message. An accepted template send is separate from delivery to the phone.</p>
      ${Object.entries(flowNames).map(([flow, title]) => `<section><h4>${title}</h4><p role="status">${x.readiness[flow] ? "Enabled and ready" : x.enabled[flow] ? "Enabled · setup needs attention" : "Disabled"}${flow !== "ai" ? " · Template: " + esc((flow === "welcome" ? x.qualification?.welcomeTemplate : flow === "otp" ? x.otpTemplate : x.brochureTemplate) || "Setup required") + " · " + (x.checked[flow] ? "Checked" : "Check required") : " · Existing AI Sales rules, human takeover and STOP controls apply"}</p>${actions(x.enabled[flow] ? "disable" : "enable", (x.enabled[flow] ? "Disable " : "Enable ") + title, flow, blocked || !x.revision || (!x.enabled[flow] && flow !== "ai" && !x.checked[flow]))}</section>`).join("")}
      <section><h4>Gemini enquiry qualification</h4><p>Server Gemini: ${x.geminiReady ? "Configured" : "Setup required: operator must set GEMINI_API_KEY"} · Model: ${esc(x.geminiModel)}. Enable AI Sales replies before qualification. Only approved test numbers can receive messages.</p>
      <form data-workspace-wa="qualification"><label class="ww-check"><input type="checkbox" name="enabled" ${x.qualification?.enabled ? "checked" : ""}>Use Gemini for website property enquiries</label><label>Idle closing after minutes<input type="number" name="idleMinutes" min="1" max="1440" value="${x.qualification?.idleMinutes || 30}" required></label><label>Approved enquiry welcome template<input name="welcomeTemplate" value="${esc(x.qualification?.welcomeTemplate || "")}" maxlength="120"><small>Optional approved short text template with only {{1}} for the project. Save, Check approved templates, then explicitly enable Enquiry welcome above.</small></label><label>Welcome template language<input name="welcomeLanguage" value="${esc(x.qualification?.welcomeLanguage || "en_US")}" required></label><button ${blocked || !x.revision ? "disabled" : ""}>Save qualification settings</button></form><p>Saving sends nothing. Welcome opt-in is separate from brochure, OTP and marketing consent. Free-form replies require an incoming buyer message. Chat closure does not mark the deal Lost.</p></section>
      <details><summary>Approve a project brochure PDF</summary><p>The callback uses the published project's saved public HTTPS .pdf URL, or the approved PDF uploaded here. Public visitors cannot choose the attachment or Maps coordinates. Uploads use the existing private encrypted file store.</p>
      ${x.projects.length ? `<form data-workspace-wa="brochure"><label>Project<select name="project">${x.projects.map(p => `<option value="${p.project}">${esc(p.name)}${p.uploaded ? " · PDF saved" : ""}</option>`).join("")}</select></label><label>Approved brochure PDF · up to 2 MB<input name="pdf" type="file" accept="application/pdf" required></label><label class="ww-check"><input type="checkbox" name="approved" required>This is the approved brochure for the selected project.</label><button ${blocked ? "disabled" : ""}>Save approved PDF</button></form>` : '<p>Publish your project first.</p>'}</details>
      <details><summary>Enquiry AI and welcome outcomes</summary>${(x.enquiryJobs || []).map(j => '<p>' + esc(({waEnquiryWelcome:'Enquiry welcome',waQualJob:'AI response',waQualSession:'Chat'})[j.kind] || 'Enquiry') + ' · Enquiry #' + esc(j.enquiry) + ' · ' + esc(j.status) + (j.delivery ? ' · WhatsApp: ' + esc(j.delivery) : '') + (j.reason ? ' · ' + esc(j.reason) : '') + '</p>').join('') || '<p>No enquiry jobs yet.</p>'}</details>
      <details><summary>AI usage</summary>${(x.aiUsage || []).map(j => '<p>Enquiry #' + esc(j.enquiry) + ' · ' + esc(j.model) + ' · ' + esc(j.outcome) + ' · input ' + esc(j.inputTokens) + ' / output ' + esc(j.outputTokens) + ' tokens</p>').join('') || '<p>No Gemini usage yet.</p>'}</details>
      <details><summary>Brochure delivery log</summary>${x.deliveries.map(j => `<p>${esc(x.projects.find(p => p.project === j.project)?.name || "Project")} · ${esc(s.crm?.leads?.find(p => p.id === j.lead)?.name || "Buyer")} · ${esc(new Date(j.at).toLocaleString())} · enquiry #${esc(j.ref)} · ${esc(j.status)}${j.reason ? " · " + esc(j.reason) : ""}</p>`).join("") || '<p>No brochure requests recorded yet.</p>'}</details>
      ${x.deliveries.some(j => ["Review", "Sending"].includes(j.status)) ? `<details><summary>Reconcile an uncertain delivery</summary><p>Check the message in Meta first. Marking the outcome never resends the brochure.</p><form data-workspace-wa="reconcile"><label>Delivery<select name="ref">${x.deliveries.filter(j => ["Review", "Sending"].includes(j.status)).map(j => `<option value="${esc(j.ref)}">Enquiry #${esc(j.ref)} · ${esc(j.status)}</option>`).join("")}</select></label><label>Confirmed outcome<select name="outcome"><option>Accepted</option><option>Delivered</option><option>Failed</option></select></label><label class="ww-check"><input type="checkbox" name="confirmed" required>I checked this outcome in Meta.</label><button ${blocked ? "disabled" : ""}>Save reconciliation</button></form></details>` : ""}
      <p class="ww-error" data-ww-error="action" role="alert"></p><p data-ww-feedback role="status" aria-live="polite"></p></article>`;
  }
  async function submit(form, override, flow) {
    const panel = form.closest("[data-ww-panel]");
    if (panel.dataset.pending === "true") return;
    const op = override || form.dataset.workspaceWa, workspace = Number(panel.dataset.workspace);
    const switching = op === "change-sender";
    const data = !override || switching ? Object.fromEntries(new FormData(form)) : {};
    if (op === "brochure") {
      const file = form.elements.pdf.files[0];
      if (!file || file.size > 2097152) { panel.querySelector('[data-ww-error="action"]').textContent = "Select a PDF brochure up to 2 MB."; return; }
      panel.dataset.pending = "true";
      try { data.pdf = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(",")[1]); reader.onerror = reject; reader.readAsDataURL(file); }); }
      catch { panel.querySelector('[data-ww-error="action"]').textContent = "The PDF could not be read. Select it again."; return; }
      finally { panel.dataset.pending = "false"; }
      data.approved = form.elements.approved.checked;
    }
    if (op === "qualification") data.enabled = form.elements.enabled.checked;
    if (op === "reconcile") data.confirm = form.elements.confirmed.checked ? "CHECKED" : "";
    if (["enable", "check"].includes(op)) {
      const settings = panel.querySelector('[data-workspace-wa="save"]');
      const x = s.workspaceWA;
      if (["number", "waba", "version", "language", "otpTemplate", "brochureTemplate", "allowedPhones"].some(name => settings.elements[name].value !== x[name]) || ["token", "secret", "verify"].some(name => settings.elements[name].value)) {
        panel.querySelector('[data-ww-error="action"]').textContent = "Save your changed WhatsApp settings first."; return;
      }
    }
    panel.querySelectorAll("[data-ww-error]").forEach(el => el.textContent = "");
    panel.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
    if (switching) {
      if (!form.reportValidity()) return;
      if (data.number.trim() === s.workspaceWA.number || !data.token.trim()) {
        const field = data.number.trim() === s.workspaceWA.number ? "number" : "token";
        panel.querySelector('[data-ww-error="' + field + '"]').textContent = field === "number" ? "Use Save WhatsApp settings for the existing sender." : "Enter the access token for the proposed sender.";
        form.elements[field].setAttribute("aria-invalid", "true"); form.elements[field].focus(); return;
      }
      if (!window.confirm("Change this workspace's WhatsApp sender?\n\nCurrent Phone Number ID: " + s.workspaceWA.number + "\nProposed Phone Number ID: " + data.number.trim() + "\nProposed Messaging Account ID: " + data.waba.trim() + "\n\nAll outbound flows will be disabled. Old queued work will not be transferred; conversation and delivery history will be kept.")) return;
      data.currentNumber = s.workspaceWA.number; data.confirm = "CHANGE";
    }
    const controls = [...panel.querySelectorAll("button, input, textarea, select")].map(el => [el, el.disabled]);
    controls.forEach(([el]) => el.disabled = true);
    panel.dataset.pending = "true";
    panel.setAttribute("aria-busy", "true");
    const feedback = panel.querySelector("[data-ww-feedback]");
    feedback.textContent = switching ? "Validating Meta access and changing sender..." : op === "check" ? "Checking Meta template metadata…" : "Saving WhatsApp setup…";
    try {
      const response = await fetch("/api/workspacewa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, op, flow, workspace, revision: s.workspaceWA.revision }), signal: AbortSignal.timeout(45000) });
      const result = await response.json();
      if (!panel.isConnected || s?.u?.firm !== workspace) return;
      if (!response.ok) {
        const area = [...panel.querySelectorAll("[data-ww-error]")].find(el => el.dataset.wwError === result.field) || panel.querySelector('[data-ww-error="action"]');
        area.textContent = result.error || "Unable to save WhatsApp setup.";
        const input = panel.querySelector(`[name="${["number", "waba", "version", "language", "token", "secret", "verify", "otpTemplate", "brochureTemplate", "allowedPhones"].includes(result.field) ? result.field : "none"}"]`);
        input?.setAttribute("aria-invalid", "true");
        feedback.textContent = "Check the highlighted field or action."; return;
      }
      panel.querySelectorAll('input[type="password"]').forEach(el => el.value = "");
      s.workspaceWA = result;
      await refresh();
      msg(switching ? "Sender changed. Flows are disabled; check templates before enabling." : op === "save" ? "Saved. No message sent; check templates before enabling." : op === "check" ? result.message : "WhatsApp setup updated.");
    } catch {
      if (panel.isConnected) feedback.textContent = "The result could not be confirmed. Refresh status before repeating the action.";
    } finally {
      if (panel.isConnected) { panel.dataset.pending = "false"; panel.removeAttribute("aria-busy"); controls.forEach(([el, disabled]) => el.disabled = disabled); panel.querySelector('[aria-invalid="true"]')?.focus(); }
    }
  }
  const click = button => submit(button.closest("[data-ww-panel]").querySelector("form"), button.dataset.wwAction, button.dataset.flow);
  return { view, submit, click };
})();
