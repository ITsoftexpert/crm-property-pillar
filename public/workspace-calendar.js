const WorkspaceCalendar = (() => {
  let pending = false;
  const blocked = x => !x.ready || !x.eligible || (x.requiresMFA && !x.mfa);
  const action = (op, label, disabled = false, visit) => `<button type="button" class="ghost" data-calendar-action="${op}" ${visit == null ? "" : `data-visit="${visit}"`} ${disabled ? "disabled" : ""}>${label}</button>`;
  function view(x) {
    if (!x) return '<p>Google Calendar settings are unavailable. Refresh Integrations.</p>';
    const field = (name, label, value, hint, attrs) => `<label for="wc-${name}">${label}<input id="wc-${name}" name="${name}" value="${esc(value || "")}" aria-describedby="wc-${name}-hint wc-${name}-error" ${attrs}><small id="wc-${name}-hint">${hint}</small></label><p class="calendar-error" data-calendar-error="${name}" id="wc-${name}-error" role="alert"></p>`;
    return `<section class="workspace-calendar" id="google-calendar" data-calendar-panel aria-labelledby="wc-title">
      <h4 id="wc-title">Google Calendar setup</h4><p>One-way sync: Pillar → your dedicated test calendar. Events contain visit and project IDs only, with no buyer contacts or guest invitations.</p>
      <p class="calendar-status" role="status">${esc(x.status)}</p>
      ${x.message ? `<p role="status">${esc(x.message)}</p>` : ""}
      ${x.legacy ? '<p>Your server-configured Calendar connection remains in use. Saving this form starts a separate pilot for new or selected visits and pauses that workspace connection.</p>' : ""}
      ${!x.ready ? '<p class="calendar-error">Private credential storage is unavailable.</p>' : ""}
      ${!x.eligible ? '<p class="calendar-error">An active workspace plan with Site visits integration is required.</p>' : ""}
      <details><summary>Google Cloud setup instructions</summary><ol><li>Enable the Google Calendar API in your Google Cloud project.</li><li>Set up the OAuth consent screen and add your Google account as a test user while the app is in Testing.</li><li>Create an OAuth Client ID of type <strong>Web application</strong>. Register the exact callback URL below, then copy its Client ID and Client Secret into Pillar.</li><li>In Google Calendar, create a dedicated test calendar. Open its Settings → Integrate calendar and copy its Calendar ID.</li></ol><p><a href="https://developers.google.com/identity/protocols/oauth2/web-server" target="_blank" rel="noopener noreferrer">Google OAuth setup guide</a>. Pillar requests Calendar events access only for calendars you own; it does not request access to your Gmail.</p></details>
      <label for="wc-callback">Exact callback URL to register in Google Cloud<input id="wc-callback" readonly value="${esc(x.callbackURL)}"></label>
      <form data-workspace-calendar="save">
      ${field("clientId", "OAuth Client ID", x.clientId, "From your Google Cloud Web application OAuth client.", 'required maxlength="280" autocomplete="off" spellcheck="false"')}
      ${x.hasSecret ? '<p>Client Secret saved</p>' : ""}
      ${field("clientSecret", "Client Secret", "", "From the same OAuth client. Leave blank to keep the saved secret; enter a new value to replace it.", `type="password" autocomplete="new-password" maxlength="500" ${x.hasSecret ? "" : "required"}`)}
      ${field("calendarId", "Calendar ID", x.calendarId, "Use Settings → Integrate calendar in your dedicated test calendar. Do not enter primary.", 'required maxlength="200" autocomplete="off" spellcheck="false"')}
      <label class="calendar-check"><input type="checkbox" name="dedicated" ${x.calendarId ? "checked" : ""} required>This is a dedicated test calendar I own.</label>
      <p>Saving changed settings pauses sync and requires a fresh Google connection and check. Saved secrets and tokens stay on the server.</p>
      <button type="submit" ${blocked(x) ? "disabled" : ""}>Save settings</button></form>
      ${x.requiresMFA && !x.mfa ? '<p class="calendar-error">Saving and connection actions are blocked until you enable your authenticator in Security.</p><button type="button" class="ghost" data-a="nav" data-v="Security">Open Security</button>' : ""}
      <div class="calendar-actions">${action("connect", "Connect Google Calendar", blocked(x) || !x.clientId)}${action("check", "Check connection", blocked(x) || !x.connected)}${action(x.enabled ? "pause" : "enable", x.enabled ? "Pause sync" : "Enable sync", blocked(x) || (!x.enabled && !x.checked))}${action("state", "Refresh sync status")}${action("disconnect", "Disconnect", blocked(x) || !x.managed)}</div>
      <p>Save → Connect Google Calendar → Check connection → Enable sync. Check only reads calendar access; it does not create a test event. Existing visits stay out unless you choose Sync this visit. Visits created after Enable sync are included automatically.</p>
      <details><summary>Visit sync status</summary>${x.visits.length ? x.visits.map(v => `<div class="calendar-visit"><strong>${esc(v.projectName)} · ${esc(new Date(v.at).toLocaleString())}</strong><p>${esc(v.status)} · Google Calendar: ${esc(v.sync)}</p>${visit(v)}</div>`).join("") : '<p>No site visits yet. Schedule one under Site visits after enabling sync.</p>'}</details>
      <p class="calendar-error" data-calendar-error="action" role="alert"></p><p data-calendar-feedback role="status" aria-live="polite"></p>
      <p>Disconnect stops local sync and removes saved credentials. Existing Google events remain. You can also remove Pillar access in your Google Account.</p>
    </section>`;
  }
  function visit(v) {
    const x = s.calendar;
    if (!x?.managed) return "";
    const state = x.visits.find(item => item.id === v.id);
    if (!state) return "";
    return `<div class="calendar-visit-status"><small>Google Calendar: ${esc(state.sync)}</small>${state.error ? `<p class="calendar-error">${esc(state.error)}</p>` : ""}${!state.selected && v.status === "Scheduled" ? action("select", "Sync this visit", blocked(x), v.id) : state.sync === "Review" ? action("retry", "Retry sync", blocked(x) || !x.enabled, v.id) : ""}</div>`;
  }
  async function submit(form, op = "save", visit, clicked) {
    if (pending) return;
    if (op === "disconnect" && !confirm("Disconnect Google Calendar and stop sync? Existing Google events will remain.")) return;
    const workspace = s.u.firm, x = s.calendar;
    const panel = root.querySelector("[data-calendar-panel]");
    const settings = panel?.querySelector("form");
    if (["connect", "check", "enable"].includes(op) && settings && (settings.elements.clientId.value.trim() !== x.clientId || settings.elements.calendarId.value.trim() !== x.calendarId || settings.elements.clientSecret.value.trim())) {
      panel.querySelector('[data-calendar-error="action"]').textContent = "Save your changed settings first.";
      return;
    }
    const data = op === "save" ? Object.fromEntries(new FormData(form)) : {};
    if (op === "save") data.dedicated = form.elements.dedicated.checked;
    const feedback = panel?.querySelector("[data-calendar-feedback]");
    panel?.querySelectorAll("[data-calendar-error]").forEach(el => el.textContent = "");
    panel?.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
    pending = true;
    panel?.setAttribute("aria-busy", "true");
    const buttons = [...(panel?.querySelectorAll("button") || []), ...(clicked ? [clicked] : [])];
    const previous = buttons.map(el => [el, el.disabled]);
    buttons.forEach(el => el.disabled = true);
    if (feedback) feedback.textContent = op === "check" ? "Checking connection…" : op === "save" ? "Saving settings…" : "Updating calendar setup…";
    try {
      const response = await fetch("/api/workspacecalendar", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, workspace, op, visit, revision: x.revision }), signal: AbortSignal.timeout(30000) });
      const result = await response.json();
      if (s?.u?.firm !== workspace) return;
      if (!response.ok) {
        const name = ["clientId", "clientSecret", "calendarId"].includes(result.field) ? result.field : "action";
        const error = panel?.querySelector(`[data-calendar-error="${name}"]`);
        if (error) error.textContent = result.error || "Unable to update Calendar setup.";
        else msg(result.error || "Unable to update Calendar setup.");
        settings?.elements.namedItem(name)?.setAttribute("aria-invalid", "true");
        settings?.elements.namedItem(name)?.focus();
        if (feedback) feedback.textContent = "Check the highlighted field or action.";
        return;
      }
      if (op === "save" && settings) settings.elements.clientSecret.value = "";
      if (result.url) { location.assign(result.url); return; }
      s.calendar = result;
      await refresh();
      msg(op === "check" ? result.message : op === "select" ? "Visit selected. Enable sync to send it through the integration worker." : op === "retry" ? "Retry queued. Refresh sync status shortly." : "Calendar settings updated.");
    } catch {
      if (s?.u?.firm === workspace) {
        const error = panel?.querySelector('[data-calendar-error="action"]');
        if (error) error.textContent = "The result could not be confirmed. Refresh sync status before trying again.";
        else msg("The result could not be confirmed. Refresh the page before trying again.");
      }
    } finally {
      pending = false;
      panel?.removeAttribute("aria-busy");
      previous.forEach(([el, disabled]) => el.disabled = disabled);
    }
  }
  const click = button => submit(button.closest("form"), button.dataset.calendarAction, button.dataset.visit ? Number(button.dataset.visit) : undefined, button);
  return { view, visit, submit, click };
})();
