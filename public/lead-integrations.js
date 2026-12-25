const LeadSources = (() => {
  const time = t => t ? esc(new Date(t).toLocaleString("en-IN")) : "—";
  const field = (label, name, value = "", type = "text", required = true) =>
    `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" maxlength="20000" ${required ? "required" : ""} ${type === "password" ? 'autocomplete="new-password"' : ""}></label>`;
  const action = (c, op, label, body = "") => form("leadsources",
    hidden("connection", c.id) + hidden("op", op) + body, label);
  function summary(job, c) {
    const x = job.summary;
    return `<div class="receipt37"><strong>${esc(job.kind)} · ${esc(job.status)}</strong><p>${time(job.created)}${job.error ? " · " + esc(job.error) : ""}</p>` +
      (x && x.total !== undefined ? `<p>${x.total} rows · ${x.newLeads} new leads · ${x.repeatEnquiries} repeat enquiries · ${x.duplicates} already received · ${x.invalid} invalid${x.queued !== undefined ? " · " + x.queued + " queued" : ""}</p>` +
        (x.sample?.length ? '<table><caption>Import preview (up to 10 valid rows)</caption><thead><tr><th>Row</th><th>Enquiry ID</th><th>Name</th><th>Phone</th></tr></thead><tbody>' +
          x.sample.map(r => `<tr><td>${r.row}</td><td>${esc(r.enquiryId)}</td><td>${esc(r.name)}</td><td>${esc(r.phone)}</td></tr>`).join("") + "</tbody></table>" : "") +
        (x.errors || []).map(r => `<p>Row ${r.row}: ${esc(r.error)}</p>`).join("") : "") +
      (x?.processed !== undefined ? `<p>Intake results: ${x.processed} processed · ${x.failed} failed · ${x.pending} pending. Row counts above describe the import preview.</p>` : "") +
      (job.status === "Preview" && c.status !== "Disconnected" ? action(c, "sync", "Sync now — import reviewed rows", hidden("preview", job.id)) : "") +
      (["Failed", "Retry"].includes(job.status) && c.status !== "Disconnected" ? action(c, "retryJob", "Retry job", hidden("id", job.id)) : "") + "</div>";
  }
  function connectionCard(c, x) {
    const active = c.status !== "Disconnected";
    return `<article><h3>${esc(x.providers[c.provider])} · ${esc(c.account)}</h3><p><strong>${esc(c.status)}</strong></p>` +
      `<p>Last successful lead sync: ${time(c.last_success)}<br>Connection verified: ${time(c.verified)}</p>` +
      (c.error ? `<p role="alert">${esc(c.error)}</p>` : "") +
      (c.webhook ? `<p>Webhook callback URL</p><code>${esc(location.origin + c.webhook)}</code>` : "") +
      (active ? action(c, "test", "Test connection") +
        (c.provider === "google" ? "<p>In Google Ads, use Send test data with this callback URL and your configured Google key. A test is logged without creating a lead.</p>" : "") +
        (c.provider === "sheets" ? `<p>Range: ${esc(c.config.range)} · ${c.config.intervalMinutes ? "Sync every " + c.config.intervalMinutes + " minutes after the first reviewed import" : "Manual sync"}</p>` +
          action(c, "preview", "Preview latest sheet") : "") +
        '<details><summary>Configure mapping</summary><p>Form mapping takes priority, followed by campaign and then an explicit account fallback. Unmapped enquiries wait for review.</p>' +
        (s.crm.projects.length ? action(c, "mapping", "Save mapping",
          choose("Match", "kind", c.provider === "sheets" ? [["account", "This spreadsheet"]] :
            [["form", "Form ID"], ["campaign", "Campaign ID"], ["account", "Entire connected account"]]) +
          field("External form/campaign ID (leave empty for account)", "external", "", "text", false) +
          choose("Project", "project", s.crm.projects.map(p => [p.id, p.name]))) : "<p>Add a project in Inventory first.</p>") +
        x.mappings.filter(m => m.connection === c.id).map(m =>
          `<p>${esc(m.kind)} ${esc(m.external)} → ${esc(s.crm.projects.find(p => p.id === m.project)?.name || "Project #" + m.project)}</p>` +
          action(c, "removeMapping", "Remove mapping", hidden("mapping", m.id))).join("") + "</details>" +
        action(c, "disconnect", "Disconnect") : "<p>Credentials have been removed. Use Connect below to reconnect this account.</p>") +
      '<details><summary>Recent jobs and import summaries</summary>' +
      (x.jobs.filter(j => j.connection === c.id).map(j => summary(j, c)).join("") || "<p>No jobs yet.</p>") + "</details></article>";
  }
  function connect(provider, label, extra) {
    return `<details><summary>Connect ${label}</summary>` + form("leadsources",
      hidden("op", "connect") + hidden("provider", provider) +
      field(provider === "meta" ? "Meta Page ID" : provider === "google" ? "Google Ads account ID (digits only)" : "Google spreadsheet ID", "account") + extra,
      "Save connection") + "</details>";
  }
  function view(x) {
    if (!x) return "";
    return '<article><h3>Lead intake connections</h3><p>Meta Lead Ads, Google Ads lead forms and Google Sheets use the existing lead inbox and staff assignment. New enquiries preserve the original source and assignee. Refresh status to see worker results.</p>' +
      (x.keyReady ? "" : '<p role="alert">Setup required: set CRM_INTEGRATION_KEY_FILE to a private 32-byte key file and restart the server.</p>') +
      '<details><summary>Connect a provider</summary><p>Credentials are encrypted on the server and are never returned to this screen. Use this owner-only screen over HTTPS when hosted. Saving credentials does not verify provider access.</p>' +
      connect("meta", "Meta Lead Ads", field("Supported Graph API version (vNN.0)", "version") +
        field("Page access token", "pageToken", "", "password") + field("Meta App secret", "appSecret", "", "password") +
        field("Webhook verify token (16+ characters)", "verifyToken", "", "password")) +
      connect("google", "Google Ads lead forms", field("Google webhook key (16+ characters; configure the same key in Google Ads)", "googleKey", "", "password")) +
      connect("sheets", "Google Sheets", field("Range including headers", "range", "'Leads'!A1:H1000") +
        field("Sync interval minutes (0 for manual; otherwise 15–1440)", "intervalMinutes", "0", "number") +
        [ ["Stable enquiry ID header", "column_id"], ["Name header", "column_name"], ["Phone header", "column_phone"],
          ["Email header (optional)", "column_email"], ["ISO timestamp header (optional)", "column_receivedAt"] ]
          .map(([title, key]) => field(title, key, "", "text", !["column_email", "column_receivedAt"].includes(key))).join("") +
        '<p>Each enquiry needs a permanent, unique ID in the sheet. Keep this ID unchanged when sorting or editing. A genuinely new enquiry must have a new ID.</p>' +
        '<label>Service account JSON (share the sheet with its client_email), or OAuth JSON with clientId, clientSecret and refreshToken<textarea name="googleCredentials" rows="5" required autocomplete="off"></textarea></label>') + "</details></article>" +
      '<div class="cards30">' + x.connections.map(c => connectionCard(c, x)).join("") + "</div>" +
      '<article><h3>Received lead events</h3><p>Latest 100 events. Pending mapping means the enquiry is saved and awaiting a project. Failed items remain available for review and retry.</p>' +
      (x.events.map(e => {
        const c = x.connections.find(c => c.id === e.connection);
        return `<div class="receipt37"><strong>${esc(x.providers[c?.provider] || "Provider")} · ${esc(e.status)}</strong><p>Event ${esc(e.external)} · form ${esc(e.form_id || "—")} · campaign ${esc(e.campaign_id || "—")} · ${time(e.received)}${e.lead ? " · lead #" + e.lead : ""} · attempts ${e.attempts}</p>` +
          (e.error ? `<p>${esc(e.error)}</p>` : "") +
          (c && c.status !== "Disconnected" && ["Failed", "Retry", "Pending mapping", "Cancelled"].includes(e.status) ?
            action(c, "retryEvent", "Retry event", hidden("id", e.id)) : "") + "</div>";
      }).join("") || "<p>No provider enquiries received.</p>") + "</article>";
  }
  async function submit(formElement) {
    if (busy) return;
    busy = true;
    const workspace = s.f.id;
    try {
      const data = Object.fromEntries(new FormData(formElement));
      if (data.op === "connect") {
        data.config = {}; data.credentials = {};
        if (data.provider === "meta") {
          data.config.version = data.version;
          for (const key of ["pageToken", "appSecret", "verifyToken"]) data.credentials[key] = data[key];
        } else if (data.provider === "google") data.credentials.googleKey = data.googleKey;
        else {
          data.config = { range: data.range, intervalMinutes: Number(data.intervalMinutes), columns: {} };
          for (const key of ["id", "name", "phone", "email", "receivedAt"])
            if (data["column_" + key]) data.config.columns[key] = data["column_" + key];
          let credentials;
          try { credentials = JSON.parse(data.googleCredentials); } catch { throw Error("Enter valid Google credential JSON."); }
          data.credentials = credentials.private_key ? { clientEmail: credentials.client_email, privateKey: credentials.private_key } :
            { clientId: credentials.clientId, clientSecret: credentials.clientSecret, refreshToken: credentials.refreshToken };
        }
        // Send only supported fields, then clear credentials from the DOM.
        const result = await api("leadsources", { workspace, op: data.op, provider: data.provider,
          account: data.account, config: data.config, credentials: data.credentials });
        formElement.reset();
        if (s.f.id === workspace) await refresh();
        msg("Saved. Test the connection and configure its project mapping.");
        return result;
      }
      if (data.op === "mapping") data.project = Number(data.project);
      const result = await api("leadsources", { ...data, workspace });
      if (s.f.id === workspace) await refresh();
      msg(result.message || (result.queued ? "Queued. Refresh status to review the result." : "Changes saved"));
    } catch (e) { msg(e.message); }
    finally { busy = false; }
  }
  return { view, submit };
})();
