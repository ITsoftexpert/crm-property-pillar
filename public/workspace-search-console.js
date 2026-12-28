const WorkspaceSearchConsole = (() => {
  let pending = false, generation = 0, controller;
  const drafts = new Map();
  const action = (op, label, disabled) => '<button type="button" class="ghost" data-gsc-action="' + op + '" ' + (disabled ? 'disabled' : '') + '>' + label + '</button>';
  const setupLink = '<a class="ghost gsc-link" href="/integrations#google-search-console">Set up Search Console</a>';
  const blocked = x => !x.ready || !x.eligible || (x.requiresMFA && !x.mfa);
  const field = (name, label, value, attrs, hint) => '<div class="gsc-field"><label for="gsc-' + name + '">' + label + '<input id="gsc-' + name + '" name="' + name + '" value="' + esc(value || '') + '" ' + attrs + ' aria-describedby="gsc-' + name + '-hint gsc-' + name + '-error"><small id="gsc-' + name + '-hint">' + hint + '</small></label><p id="gsc-' + name + '-error" data-gsc-error="' + name + '" role="alert"></p></div>';
  const status = x => '<p class="gsc-status" role="status">' + esc(x.status) + '</p>' + (x.message ? '<p role="status">' + esc(x.message) + '</p>' : '');
  const feedback = '<p class="gsc-error" data-gsc-error="action" role="alert"></p><p data-gsc-feedback role="status" aria-live="polite"></p>';
  const draftKey = x => JSON.stringify([s.u.firm, x.property]);
  function dates(x) {
    const key = draftKey(x);
    if (!drafts.has(key)) drafts.set(key, { startDate: x.startDate, endDate: x.endDate });
    return drafts.get(key);
  }
  function draftMessage(x, values) {
    const r = x.report;
    return !r || values.startDate !== r.startDate || values.endDate !== r.endDate
      ? 'These date filters have not been synced. The saved report below keeps its own property and date range.'
      : 'Date filters match the saved report. Only Sync requests fresh Google data.';
  }
  function captureDraft(target) {
    const form = target.closest('[data-workspace-search-console="sync"]');
    const x = s?.searchConsole;
    if (!form || !x || s.searchConsoleWorkspace !== s.u.firm) return;
    const values = { startDate: form.elements.startDate.value, endDate: form.elements.endDate.value };
    drafts.set(draftKey(x), values);
    const hint = form.querySelector('[data-gsc-draft-hint]');
    if (hint) hint.textContent = draftMessage(x, values);
  }
  function reset() {
    generation++; pending = false; controller?.abort(); controller = null; drafts.clear();
  }
  function view(x) {
    if (!x) return '';
    return '<article id="google-search-console" class="workspace-gsc" data-gsc-panel aria-labelledby="gsc-title"><h3 id="gsc-title">Google Search Console</h3><p>Connect an authorized Google account and choose your website property. Website performance reports are under Growth Hub → SEO. This connection remains separate from Google Sign-In, Calendar, Sheets and the legacy signed relay.</p>' + status(x) +
      (!x.ready ? '<p class="gsc-error">Private credential storage is unavailable. Ask your operator to restore its existing key.</p>' : '') +
      (!x.eligible ? '<p class="gsc-error">An active workspace plan with SEO or lead aggregation is required.</p>' : '') +
      (x.requiresMFA && !x.mfa ? '<p class="gsc-error">Protected actions require your authenticator. <button type="button" class="ghost" data-a="nav" data-v="Security">Open Security</button></p>' : '') +
      '<details><summary>Google Cloud setup instructions</summary><ol><li>Enable the Google Search Console API in your Google Cloud project.</li><li>Configure its OAuth consent screen; add your Google account as a test user while in Testing.</li><li>Create a separate Web application OAuth client for this Search Console connection. Register the exact redirect URI below. Pillar requests only webmasters.readonly.</li><li>Copy this client\'s ID and secret into this private owner form. Your Google account must already have access to the property in Search Console.</li></ol></details>' +
      '<label for="gsc-callback">Exact OAuth redirect URI<input id="gsc-callback" readonly value="' + esc(x.callbackURL) + '"></label>' +
      '<form data-workspace-search-console="save"><div class="gsc-fields">' +
      field('clientId', 'Search Console OAuth Client ID', x.clientId, 'required autocomplete="off" maxlength="280"', 'From the dedicated Google Cloud Web application OAuth client.') +
      field('clientSecret', 'Client Secret', '', 'type="password" autocomplete="new-password" maxlength="500" ' + (x.hasSecret ? '' : 'required'), x.hasSecret ? 'Client Secret saved. Leave blank to keep it; enter a new secret to replace it.' : 'Saved encrypted on the server. Never put the secret in a URL or chat.') +
      '</div><button type="submit" ' + (blocked(x) || pending ? 'disabled' : '') + '>Save settings</button></form>' +
      '<div class="gsc-actions">' + action('connect', 'Connect Google', blocked(x) || !x.clientId || pending) + action('check', 'Check connection', blocked(x) || !x.connected || pending || x.running) + action('state', 'Refresh connection status', pending) + action('disconnect', 'Disconnect', !x.managed || (x.requiresMFA && !x.mfa) || pending) + '</div>' +
      '<form data-workspace-search-console="select"><label for="gsc-property">Authorized Search Console property<select id="gsc-property" name="property" required ' + (!x.connected || pending ? 'disabled' : '') + '><option value="">Select a property returned by Google</option>' + x.properties.map(p => '<option value="' + esc(p.siteUrl) + '" ' + (x.property === p.siteUrl ? 'selected' : '') + '>' + esc(p.siteUrl) + '</option>').join('') + '</select><small>URL-prefix properties keep their exact trailing slash. Domain properties retain sc-domain:.</small></label><p data-gsc-error="property" id="gsc-property-error" role="alert"></p><button type="submit" ' + (blocked(x) || !x.connected || !x.properties.length || pending ? 'disabled' : '') + '>Use selected property</button></form>' +
      '<p><a class="ghost gsc-link" href="/growth-hub#seo">View SEO report</a></p>' + feedback +
      '<p>Disconnect removes this connection\'s credentials; historical snapshots remain stored. It does not change your other Google integrations.</p></article>';
  }
  function savedReport(x) {
    const r = x.report;
    if (!r) return '<p>No saved report yet. Choose dates and click Sync.</p>';
    return '<article class="gsc-report"><h4>Last successful Google report' + (x.status === 'Failed' ? ' (retained)' : '') + '</h4><p><strong>' + esc(r.property) + '</strong><br>' + esc(r.startDate) + ' to ' + esc(r.endDate) + ' · Web search · Google Pacific Time dates</p><p>Synced ' + esc(new Date(r.synced).toLocaleString()) + '</p>' +
      (r.status === 'No data' ? '<p class="gsc-status">No data</p>' : '') + '<dl class="gsc-metrics">' +
      [['Clicks', fmt(r.metrics.clicks)], ['Impressions', fmt(r.metrics.impressions)], ['CTR', (r.metrics.ctr * 100).toFixed(2) + '%'], ['Average position', r.metrics.position == null ? '—' : r.metrics.position.toFixed(2)]].map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl><p>Google\'s property-level totals and averages for this saved range. Recent data may be delayed.</p></article>';
  }
  function reportView(x) {
    if (!s?.owner) return '<article class="workspace-gsc"><h3>Google Search Console</h3><p>Only this workspace owner can view and sync its Search Console report.</p></article>';
    if (!x || s.searchConsoleWorkspace !== s.u.firm) return '<article class="workspace-gsc"><h3>Google Search Console</h3><p>Search Console report is unavailable for this workspace.</p>' + setupLink + '</article>';
    const usable = x.connected && x.property;
    const values = dates(x);
    return '<article class="workspace-gsc" data-gsc-panel aria-labelledby="gsc-report-title"><h3 id="gsc-report-title">Google Search Console</h3><p>Workspace website performance. No campaign is required. Existing campaign-specific monthly SEO snapshots remain under Campaigns.</p>' + status(x) +
      (!usable ? '<p>Connect Google and select an authorized property in Integrations before syncing.</p>' + setupLink : '<p>Selected property: <strong>' + esc(x.property) + '</strong> · Search type: <strong>Web</strong></p><p><a class="gsc-link" href="/integrations#google-search-console">Manage Search Console connection</a></p>') +
      (!x.eligible ? '<p class="gsc-error">An active workspace plan with SEO or lead aggregation is required.</p>' : '') +
      (x.requiresMFA && !x.mfa ? '<p class="gsc-error">Sync requires your authenticator. Enable it under Security.</p>' : '') +
      (usable ? '<form data-workspace-search-console="sync"><div class="gsc-fields">' + field('startDate', 'Start date', values.startDate, 'type="date" required', 'Inclusive date, in Google Pacific Time.') + field('endDate', 'End date', values.endDate, 'type="date" required', 'Recent days may not have final data yet.') + '</div><p data-gsc-draft-hint>' + esc(draftMessage(x, values)) + '</p><button type="submit" ' + (blocked(x) || pending || x.running ? 'disabled' : '') + '>' + (pending ? 'Syncing…' : 'Sync') + '</button></form>' : '') +
      '<div class="gsc-actions">' + action('state', 'Refresh report', pending) + '</div>' +
      (x.attempt ? '<p>Last request: ' + esc(x.attempt.status) + ' · ' + esc(x.attempt.property || 'property access check') + (x.attempt.startDate ? ' · ' + esc(x.attempt.startDate) + ' to ' + esc(x.attempt.endDate) : '') + '</p>' : '') + savedReport(x) + feedback + '</article>';
  }
  async function submit(form, op = form?.dataset.workspaceSearchConsole) {
    if (pending) return;
    if (op === 'disconnect' && !confirm('Disconnect Search Console and remove its saved credentials? Historical reports will remain stored.')) return;
    const workspace = s.u.firm, x = s.searchConsole, version = generation, panel = root.querySelector('[data-gsc-panel]');
    if (!s.owner || !x || s.searchConsoleWorkspace !== workspace || !panel) return;
    const error = name => panel.querySelector('[data-gsc-error="' + name + '"]') || panel.querySelector('[data-gsc-error="action"]');
    const settings = panel.querySelector('[data-workspace-search-console="save"]');
    if (['connect', 'check', 'select', 'sync'].includes(op) && settings && (settings.elements.clientId.value.trim() !== x.clientId || settings.elements.clientSecret.value.trim())) { error('action').textContent = 'Save the changed OAuth settings first.'; return; }
    const data = form ? Object.fromEntries(new FormData(form)) : {};
    if (op === 'sync') { data.property = x.property; data.type = 'web'; captureDraft(form.elements.startDate); }
    panel.querySelectorAll('[data-gsc-error]').forEach(el => el.textContent = '');
    panel.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    const previous = [...panel.querySelectorAll('button')].map(el => [el, el.disabled, el.textContent]);
    pending = true; controller = new AbortController(); panel.setAttribute('aria-busy', 'true'); previous.forEach(([el]) => el.disabled = true);
    if (op === 'sync') form.querySelector('button[type=submit]').textContent = 'Syncing…';
    const feedback = panel.querySelector('[data-gsc-feedback]');
    feedback.textContent = op === 'sync' ? 'Syncing Google report…' : op === 'check' ? 'Checking Google access…' : 'Updating Search Console…';
    try {
      const response = await fetch('/api/workspacesearchconsole', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, workspace, op, revision: x.revision }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]) });
      const result = await response.json();
      if (generation !== version || s?.u?.firm !== workspace) return;
      if (!response.ok) {
        const field = ['clientId', 'clientSecret', 'property', 'startDate', 'endDate'].includes(result.field) ? result.field : 'action';
        error(field).textContent = result.error || 'This request could not be completed.'; panel.querySelector('[name="' + field + '"]')?.setAttribute('aria-invalid', 'true'); feedback.textContent = 'Check the highlighted field or action.'; return;
      }
      if (op === 'save') settings.elements.clientSecret.value = '';
      if (result.url) { location.assign(result.url); return; }
      s.searchConsole = result; s.searchConsoleWorkspace = workspace;
      pending = false; render();
    } catch { if (generation === version && s?.u?.firm === workspace) error('action').textContent = 'The request could not be confirmed. Refresh report before trying again.'; }
    finally { if (generation === version) { pending = false; controller = null; } panel.removeAttribute('aria-busy'); previous.forEach(([el, disabled, text]) => { el.disabled = disabled; el.textContent = text; }); }
  }
  return { view, reportView, captureDraft, reset, submit, click: button => submit(null, button.dataset.gscAction) };
})();
