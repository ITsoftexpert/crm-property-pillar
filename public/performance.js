const PerformanceAds = (() => {
  const inr = (n) =>
    n == null
      ? "—"
      : "₹" + (n / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const action = (op, data, title, html = "") =>
    form(
      "performance",
      Object.entries({ op, ...data })
        .map(
          ([k, v]) =>
            '<input type="hidden" name="' + k + '" value="' + esc(v) + '">',
        )
        .join("") + html,
      title,
    );
  const text = (label, k, n = 60, extra = "") =>
    "<label>" +
    label +
    '<input name="' +
    k +
    '" maxlength="' +
    n +
    '" ' +
    extra +
    " required></label>";
  const amount = (label, k) =>
    text(label, k, 7, 'type="number" min="1" step="1"');
  function planner(d) {
    if (!d.active || !d.projects.length)
      return "<p>Activate the Ads service and add a project to start.</p>";
    return action(
      "draft",
      {},
      "Build campaign draft",
      '<div class="adfields">' +
        text("Campaign name", "name") +
        '<label>Project<select name="project">' +
        d.projects
          .map(
            (x) => '<option value="' + x.id + '">' + esc(x.name) + "</option>",
          )
          .join("") +
        '</select></label><label>Network<select name="network"><option>Meta</option><option>Google</option></select></label><label>Audience<select name="mode"><option value="Auto">AI recommendation</option><option>Prospecting</option><option>Retargeting</option></select></label><label>Provider audience ID · optional<input name="list" inputmode="numeric" pattern="[0-9]{1,30}"></label><label class="check"><input name="consent" type="checkbox" value="YES">Audience use is authorized</label></div>' +
        "<p>India · housing. AI compares campaign lead rates for this project and network. It defaults to prospecting until both groups have 100 clicks. Retargeting requires an existing permitted provider audience.</p>" +
        '<fieldset data-network="Meta"><legend>Meta traffic</legend>' +
        text(
          "Approved website creative ID",
          "creative",
          30,
          'inputmode="numeric" pattern="[0-9]+"',
        ) +
        "</fieldset>" +
        '<fieldset data-network="Google" hidden disabled><legend>Google Search</legend><div class="adfields">' +
        text("City for search phrases", "city", 28) +
        text("HTTPS landing page", "url", 500, 'type="url"') +
        [1, 2, 3].map((n) => text("Headline " + n, "h" + n, 30)).join("") +
        [1, 2].map((n) => text("Description " + n, "d" + n, 90)).join("") +
        "</div></fieldset>" +
        '<div class="adfields">' +
        amount("Daily budget · ₹", "daily") +
        amount("Daily floor · ₹", "floor") +
        amount("Target cost per lead · ₹", "cpl") +
        "</div>",
    );
  }
  function plan(p, d) {
    const data = { ref: p.ref, version: p.version };
    let controls = "";
    if (p.status === "Draft") {
      controls +=
        p.account && d.active && p.daily <= d.max * 100
          ? action(
              "queue",
              { ...data, account: p.account, revision: p.revision },
              "Create paused campaign",
              text("Account " + esc(p.account) + " · type CREATE", "confirm"),
            )
          : "<p>To create remotely, check account access and the configured budget ceiling.</p>";
    }
    if (["Draft", "Queued"].includes(p.status))
      controls += action("cancel", data, "Cancel draft");
    if (p.status === "Created") {
      controls += p.auto
        ? action("auto", { ...data, confirm: "STOP" }, "Stop budget automation")
        : p.canOptimize
          ? action(
              "auto",
              data,
              "Enable automatic reductions",
              text(
                "Confirm lead tracking is working. Type REDUCE to authorize cuts",
                "confirm",
              ),
            )
          : "<p>Automatic reductions disabled.</p>";
      controls +=
        "<p>" +
        esc(p.suggestion.reason) +
        (p.suggestion.amount
          ? " · Suggested " + inr(p.suggestion.amount)
          : "") +
        "</p>";
    }
    const copy = p.creative
      ? "Creative #" + esc(p.creative)
      : esc([...p.titles, ...p.descriptions, p.url].join(" · ")) +
        "<p>Phrase match · " +
        esc(p.keywords.join(", ")) +
        "</p>";
    return (
      "<article><small>" +
      p.network +
      " / " +
      esc(p.status) +
      "</small><h3>" +
      esc(p.label) +
      "</h3><p>" +
      esc(p.target.group) +
      (p.list ? " · List " + esc(p.list) : "") +
      " · " +
      esc(p.target.reason) +
      "</p><strong>" +
      inr(p.daily) +
      " per day</strong><p>Floor " +
      inr(p.floor) +
      " · CPL goal " +
      inr(p.cpl) +
      "</p><details><summary>Review targeting and creative</summary><p>" +
      copy +
      (p.landing ? "</p><p>OTP tracking link · " + esc(p.landing) : "") +
      "</p>" +
      p.target.scores
        .map(
          (x) =>
            "<p>" +
            x.group +
            " · " +
            x.conversions +
            " leads / " +
            x.clicks +
            " clicks · estimated " +
            (x.rate * 100).toFixed(1) +
            "%</p>",
        )
        .join("") +
      "</details>" +
      (p.remote
        ? "<p>Provider campaign #" +
          esc(p.remote.campaign) +
          " · Tracking #" +
          esc(p.remote.external) +
          "</p>"
        : "") +
      (p.status === "Review"
        ? "<p>Check provider records using the exact campaign name. Automatic retries are blocked.</p>"
        : "") +
      controls +
      "</article>"
    );
  }
  function dailyReport(x) {
    if (!x.demo || !Array.isArray(x.daily)) return "";
    return '<details class="demo-days"><summary>View seven days of demo data</summary><div class="perf-table"><table><caption>Demo data - synthetic Meta ad performance in INR</caption><thead><tr><th scope="col">Date (IST)</th><th scope="col">Impressions</th><th scope="col">Clicks</th><th scope="col">Spend (INR)</th></tr></thead><tbody>' +
      x.daily.map(day => '<tr><th scope="row">' + esc(day.date) + '</th><td>' + esc(fmt(day.views)) + '</td><td>' + esc(fmt(day.clicks)) + '</td><td>' + esc(inr(day.spend)) + '</td></tr>').join("") +
      '</tbody></table></div></details>';
  }
  function view() {
    const d = s.performance;
    if (!d) return "";
    return (
      '<section class="perf28"><article><small>PERFORMANCE MARKETING / INDIA</small><h2>Performance Ads</h2>' +
      (d.rows.some(x => x.demo) ? '<p class="demo-data"><strong>Demo data</strong> - Synthetic Meta ad metrics in an isolated demo workspace. No live ad account is connected.</p>' : '') + '<p>New campaigns start paused. Review them in Ads Manager or Google Ads before activation. Optional reductions are limited to 10% per 24 hours and stop at your floor. No automatic increases.</p>' +
      btn("Refresh", "nav", "Performance Ads", "ghost") +
      btn("Live channels", "nav", "Live channels", "ghost") +
      '<p class="perf-summary" aria-live="polite">' +
      esc(d.summary) +
      '</p></article><div class="adgrid">' +
      d.rows
        .map(
          (x) =>
            "<article><small>" +
            x.network +
            " · " +
            (!x.fresh ? "STALE" : x.matched ? "SYNCED" : "NO ACTIVITY") +
            (x.demo ? " · Demo data" : "") +
            "</small><h3>" +
            esc(x.name) +
            "</h3><h2>" +
            (x.cashROAS == null ? "—" : x.cashROAS + "×") +
            " cash ROAS</h2><p>" +
            (x.views == null ? "" : fmt(x.views) + " impressions · ") +
            inr(x.spend) +
            " spend · " +
            x.clicks +
            " clicks · " +
            x.leads +
            " leads · " +
            inr(x.cpl) +
            " CPL</p><p>" +
            x.bookings +
            " bookings · " +
            inr(x.booked) +
            " booked · " +
            (x.bookedROAS == null ? "—" : x.bookedROAS + "×") +
            " booked ROAS</p><strong>" +
            inr(x.collected) +
            " collected</strong><p>" +
            esc(
              new Date(x.synced).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              }),
            ) +
            " IST</p>" + dailyReport(x) + "</article>",
        )
        .join("") +
      "</div>" +
      "<article><h3>New campaign</h3>" +
      planner(d) +
      '</article><div class="adgrid">' +
      d.plans.map((p) => plan(p, d)).join("") +
      "</div>" +
      "<article><h3>Daily WhatsApp report</h3><p>Rolling seven days, sent once during the selected hour in India. Cash counts net collections on active bookings attributed to the last ad lead before booking.</p>" +
      (d.enabled
        ? action(
            "digest",
            { confirm: "STOP" },
            "Stop daily report",
            "<p>Scheduled at " + d.hour + ":00 IST</p>",
          )
        : d.phone
          ? action(
              "digest",
              {},
              "Schedule report",
              text(
                "Hour IST · 0 to 23",
                "hour",
                2,
                'type="number" min="0" max="23" value="9"',
              ) +
                text(
                  "Owner phone ending " + esc(d.phone) + " · type REPORT",
                  "confirm",
                ),
            )
          : "<p>Preview only. Configure the verified owner number, consent and approved WhatsApp template on the server.</p>") +
      d.reports
        .map(
          (x) =>
            "<p><strong>" +
            esc(x.status) +
            "</strong> · " +
            esc(x.text) +
            "</p>",
        )
        .join("") +
      "</article></section>"
    );
  }
  return { view };
})();
