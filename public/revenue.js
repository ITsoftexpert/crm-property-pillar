const Revenue = (() => {
  const cash = (n) =>
    "₹" + (n / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const stamp = (t) =>
    new Date(t).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }) + " IST";
  const action = (op, data, title, fields = "") =>
    form(
      "revenue",
      Object.entries({ op, ...data })
        .map(
          ([k, v]) =>
            '<input type="hidden" name="' + k + '" value="' + esc(v) + '">',
        )
        .join("") + fields,
      title,
    );
  const line = (label, n) =>
    '<div class="metric30"><small>' +
    label +
    "</small><strong>" +
    esc(n) +
    "</strong></div>";
  function bar(value, max) {
    const percent = Math.max(
      0,
      Math.min(100, Math.round((100 * value) / (max || 1))),
    );
    return (
      '<progress max="100" value="' +
      percent +
      '" aria-label="Progress">' +
      percent +
      "%</progress>"
    );
  }
  function overview(d) {
    const f = d.forecast,
      settings = { period: d.period, version: d.plan.version };
    return (
      '<article class="hero30"><small>MONTH TO DATE · ' +
      d.period +
      ' IST</small><h2>Revenue outlook</h2><div class="stats30">' +
      line("Active bookings", cash(d.booked)) +
      line("Net cash", cash(d.cash)) +
      line("Overdue balance", cash(d.overdue)) +
      line("Projected month end", cash(d.projected)) +
      "</div></article>" +
      '<div class="cards30"><article><small>OPEN PIPELINE</small><h3>30-day booking forecast</h3><h2>' +
      cash(f.base) +
      "</h2><p>Range " +
      cash(f.low) +
      " – " +
      cash(f.high) +
      " · unsold inventory " +
      cash(f.capacity) +
      "</p>" +
      f.stages
        .filter((x) => x.count)
        .map(
          (x) =>
            "<p>" +
            esc(x.name) +
            " · " +
            x.count +
            " leads · " +
            x.weight +
            "% · " +
            cash(x.expected) +
            "</p>" +
            bar(x.expected, f.raw),
        )
        .join("") +
      "<p>" +
      f.missing +
      " leads missing a budget. Scheduled receivables over 30 days amount to " +
      cash(f.due) +
      ".</p>" +
      btn("Command Center", "nav", "Command Center", "ghost") +
      "</article>" +
      "<article><small>" +
      (d.plan.auto ? "AUTOMATIC" : "OWNER SET") +
      "</small><h3>Monthly target</h3><h2>" +
      cash(d.plan.total) +
      "</h2>" +
      bar(d.booked, d.plan.total) +
      "<p>Remaining " +
      cash(Math.max(0, d.plan.total - d.booked)) +
      " · recent monthly pace " +
      cash(d.pace) +
      "</p><p>The target is fixed for this month. Recalculate to use the current team, inventory and forecast.</p>" +
      action(
        "target",
        { ...settings, mode: "auto" },
        "Recalculate · " + cash(d.suggested),
      ) +
      "<details><summary>Set a team target</summary>" +
      action(
        "target",
        { ...settings, mode: "manual" },
        "Divide equally",
        input(
          "Monthly bookings in whole rupees",
          "amount",
          "number",
          'min="1" step="1"',
        ),
      ) +
      "</details></article></div>"
    );
  }
  function card(r, d) {
    return (
      "<article><small>" +
      (r.active ? "SALES" : "FORMER MEMBER") +
      " · #" +
      esc(r.user) +
      "</small><h3>" +
      esc(r.name) +
      "</h3><h2>" +
      (r.score === null ? "Awaiting activity" : r.score + " / 100") +
      "</h2>" +
      "<p>" +
      r.bookings +
      " active bookings · " +
      r.cancelled +
      " cancellations · " +
      cash(r.booked) +
      " of " +
      cash(r.target) +
      "</p>" +
      bar(r.booked, r.target) +
      '<div class="stats30">' +
      line("Net cash", cash(r.cash)) +
      line("At risk", r.risks + " / " + r.open) +
      line("Visits completed", r.completed) +
      line("No-shows", r.missed) +
      "</div>" +
      "<details><summary>Score breakdown</summary>" +
      r.parts
        .map(
          (p) =>
            "<p>" +
            p.label +
            " · " +
            p.percent +
            "% · weight " +
            p.weight +
            "</p>",
        )
        .join("") +
      "<p>Only measured components count. Scores guide coaching and never determine pay.</p></details>" +
      (d.incentives
        ? "<p>Incentives · locked " +
          cash(r.locked) +
          " · eligible " +
          cash(r.eligible) +
          " · paid " +
          cash(r.paid) +
          "</p>"
        : "") +
      '<div class="tip30"><strong>Next step</strong><p>' +
      esc(r.advice) +
      "</p>" +
      (r.coaching
        ? "<strong>" +
          esc(r.engine) +
          " · practice</strong><p>" +
          esc(r.coaching) +
          "</p>"
        : "") +
      "</div>" +
      (!d.self && r.active
        ? action(
            "coach",
            { user: r.user, period: d.period },
            "Coach this rep · 1 AI credit",
            "<p>The exercise is visible to this rep. CRM guidance is used if local AI is unavailable.</p>",
          )
        : "") +
      "</article>"
    );
  }
  function leakList(d) {
    return (
      "<article><h3>Lead leakage · " +
      d.leaks.length +
      "</h3><p>" +
      (!d.self ? cash(d.riskBudget) + " in stated buyer budgets. " : "") +
      "Each lead appears once. Scheduling a review updates the CRM follow-up without messaging the buyer.</p>" +
      (d.leaks
        .map(
          (x) =>
            '<div class="row"><div><strong>' +
            esc(x.name) +
            " · #" +
            x.id +
            "</strong><p>" +
            esc(x.stage) +
            " · rep #" +
            esc(x.user) +
            " · " +
            esc(x.reasons.join(" · ")) +
            "</p>" +
            (x.stopped ? "<em>Opted out · internal review only</em>" : "") +
            "</div>" +
            (x.scheduled
              ? "<p>" + stamp(x.scheduled) + "</p>"
              : action(
                  "review",
                  { lead: x.id, rev: x.rev },
                  "Review tomorrow",
                )) +
            "</div>",
        )
        .join("") || "<p>No open leads flagged.</p>") +
      "</article>"
    );
  }
  function settings(d) {
    const bonus = d.incentives
      ? "<article><h3>Closer incentives</h3><p>New deals only. The closer receives a share of the fee on the booking value. Builder clearance and payroll stay in Real Estate ERP.</p>" +
        (d.rate?.enabled
          ? action(
              "bonus",
              { confirm: "STOP" },
              "Stop new locks",
              "<strong>" +
                d.rate.bps / 100 +
                "% fee · " +
                d.rate.share +
                "% to closer</strong>",
            )
          : d.canEnable
            ? action(
                "bonus",
                {},
                "Enable automatic locks",
                input(
                  "Fee rate %",
                  "rate",
                  "number",
                  'step="0.01" min="0.01" max="10"',
                ) +
                  input(
                    "Closer share of fee %",
                    "share",
                    "number",
                    'min="1" max="100" step="1"',
                  ) +
                  input("Type LOCK for future bookings", "confirm"),
              )
            : "<p>Requires an active trial or paid plan.</p>") +
        btn("Real Estate ERP", "nav", "Real Estate ERP", "ghost") +
        "</article>"
      : "";
    return (
      '<div class="cards30">' +
      bonus +
      "<article><h3>Daily owner report</h3><p>" +
      esc(d.summary) +
      "</p><p>Dashboard archive from " +
      d.hour +
      ":00 IST. A report already saved today is never resent.</p>" +
      (d.enabled
        ? action(
            "report",
            { confirm: "STOP" },
            "Stop WhatsApp report",
            d.phone
              ? "<p>Configured for •••• " + esc(d.phone) + "</p>"
              : "<p>Delivery unavailable. Check sender and consent.</p>",
          )
        : d.phone
          ? action(
              "report",
              {},
              "Schedule WhatsApp report",
              input(
                "Hour IST",
                "hour",
                "number",
                'min="0" max="23" value="9"',
              ) +
                input(
                  "Phone ending " + esc(d.phone) + " · type REPORT",
                  "confirm",
                ),
            )
          : "<p>WhatsApp off. Configure an approved template and verified owner number to enable.</p>") +
      (d.evenings
        ? "<details><summary>Director digest · 8 pm IST</summary><p>Internal snapshots · last seven days with activity checks</p>" +
          (d.evenings.map((r) => "<p>" + esc(r.text) + "</p>").join("") ||
            "<p>Waiting for the first evening check.</p>") +
          "</details>"
        : "") +
      "<details><summary>Recent reports · " +
      d.reports.length +
      "</summary>" +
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
      "</details></article></div>"
    );
  }
  function view() {
    const d = s.revenue;
    if (!d) return "";
    return (
      '<div class="sales30">' +
      (d.self ? "" : overview(d)) +
      "<article><small>" +
      d.period +
      " IST</small><h3>" +
      (d.self ? "My sales performance" : "Sales coaching") +
      "</h3><p>Targets use active bookings this month. Cash includes receipts and refunds recorded this month. Visit counts follow the host.</p>" +
      btn("Refresh scores", "nav", "Sales performance", "ghost") +
      '</article><div class="cards30">' +
      d.team.map((r) => card(r, d)).join("") +
      "</div>" +
      leakList(d) +
      (d.self ? "" : settings(d)) +
      "</div>"
    );
  }
  return { view };
})();
