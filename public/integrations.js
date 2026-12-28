const IntegrationDesk = (() => {
  const labels = {
    financeops: "Finance approval relay",
    "99acres": "99acres",
    magicbricks: "MagicBricks",
    housing: "Housing.com",
    bayut: "Bayut",
    propertyfinder: "Property Finder",
    website: "Website",
    zoho: "Zoho CRM",
    salesforce: "Salesforce",
    "sell-do": "Sell.Do",
    leadsquared: "LeadSquared",
    sheets: "Google Sheets",
    books: "Accounting relay",
    billingmail: "Invoice email relay",
    calendar: "Google Calendar",
    custom: "Custom API",
    pillar: "ThePropertyPillar.com",
    exotel: "Exotel",
    myoperator: "MyOperator",
    knowlarity: "Knowlarity",
    searchconsole: "Search Console (legacy signed relay)",
    businessprofile: "Business Profile",
    settlements: "Settlement reconciliation",
    taxack: "Tax acknowledgements",
    erasure: "Erasure relay",
    conversions: "Booking conversions",
  };
  const action = (op, data, label, html = "") =>
    form(
      "bridge",
      Object.entries({ op, ...data })
        .map(([k, v]) => hidden(k, v))
        .join("") + html,
      label,
    );
  const card = (title, body) =>
    "<article><h3>" + title + "</h3>" + body + "</article>";
  const line = (label, value) =>
    '<div class="row"><strong>' +
    label +
    "</strong><div>" +
    value +
    "</div></div>";
  const stamp32 = (t) =>
    new Date(t).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  function controls(x, picker, list) {
    const task = (op, html, label) =>
      form("opsdesk", hidden("op", op) + html, label);
    const people = (roles) =>
      s.members
        .filter((m) => roles.includes(m.access))
        .map((m) => [m.user, m.email]);
    const rows = (a, fn) =>
      a.map((r) => '<p class="receipt37">' + esc(fn(r)) + "</p>").join("");
    return (
      '<div class="cards30">' +
      card(
        "Reporting structure",
        "<p>" +
          (x.scoped
            ? "Managers see their reporting tree."
            : "The first reporting line restricts every manager to their own team.") +
          "</p>" +
          rows(x.teams, (r) => "#" + r.child + " reports to #" + r.parent) +
          (people(["Sales manager", "Member"]).length
            ? task(
                "report",
                choose(
                  "Employee",
                  "child",
                  people(["Sales manager", "Member"]),
                ) +
                  choose(
                    "Reports to",
                    "parent",
                    people(["Owner", "Sales manager"]),
                  ) +
                  input("Type SCOPE", "confirm"),
                "Save reporting line",
              )
            : "<p>Invite a team member to start.</p>") +
          task(
            "snapshot",
            "<p>Pipeline report · once per UTC day</p>",
            "Queue snapshot",
          ) +
          rows(
            x.jobs,
            (r) =>
              r.ref +
              " · " +
              r.status +
              " " +
              (r.summary || []).map((v) => v.stage + " " + v.count).join(", "),
          ),
      ) +
      card(
        "Calls and search",
        list([
          "exotel",
          "myoperator",
          "knowlarity",
          "searchconsole",
          "businessprofile",
        ]) +
          rows(x.metrics, (r) =>
            [r.date, r.source, r.views + " views", r.actions + " actions"].join(
              " · ",
            ),
          ),
      ) +
      card(
        "Settlement and tax evidence",
        list(["financeops", "settlements", "taxack"]) +
          (s.bridge.invoices.length
            ? action(
                "submitfinance",
                {},
                "Send for finance review",
                choose(
                  "Commercial document",
                  "ref",
                  s.bridge.invoices.map((x) => [x.ref, x.number]),
                ) +
                  choose("Request", "type", [
                    ["issue", "Submit GST draft"],
                    ["refund", "Request full refund"],
                  ]) +
                  input(
                    "Type ISSUE or REFUND followed by space and invoice number",
                    "confirm",
                  ),
              )
            : "") +
          rows(s.bridge.requests, (r) =>
            [r.type, r.number, r.status, r.receipt].join(" · "),
          ) +
          rows(
            x.bank,
            (r) =>
              r.number +
              " · net " +
              r.net / 100 +
              " " +
              r.currency +
              " · " +
              r.receipt,
          ) +
          rows(x.tax, (r) => r.number + " · " + r.receipt + " · " + r.irn),
      ) +
      card(
        "Conversion sharing",
        list(["conversions"]) +
          "<p>Share future booking values and IDs. Active lead IDs " +
          esc(x.tracking.join(", ") || "None") +
          "</p>" +
          task(
            "feedback",
            picker(false) +
              input("Consent or withdrawal evidence", "evidence") +
              input("Type ALLOW or STOP", "confirm"),
            "Update permission",
          ),
      ) +
      card(
        "Provider erasure",
        list(["erasure"]) +
          "<p>Recorded CRM sync destinations for lost leads, including uncertain deliveries</p>" +
          rows(
            s.bridge.recipients.filter((r) =>
              s.crm.leads.some((l) => r.lead === l.id && l.stage === "Lost"),
            ),
            (r) => "#" + r.lead + " · " + r.keys.join(", "),
          ) +
          "<p>Send a deletion request by lead ID. Review retention obligations first.</p>" +
          task(
            "deletion",
            picker(true) +
              input("Provider slugs separated by commas", "provider") +
              input("Type DELETE followed by space and lead ID", "confirm"),
            "Request provider deletion",
          ) +
          rows(
            x.privacy,
            (r) =>
              "#" +
              r.buyer +
              " · " +
              r.provider +
              " · " +
              r.status +
              " " +
              (r.receipt || ""),
          ),
      ) +
      "</div>"
    );
  }
  function view(x) {
    const leadSources = s.leadSources;
    const linked = x.connectors.filter((c) => c.active).length +
      (leadSources?.connections.filter(c => c.status === "Connected").length || 0);
    const list = (keys) =>
      keys
        .map((key) => {
          const c = x.connectors.find((c) => c.key === key);
          return line(
            labels[key] + (c.host ? "<p>" + esc(c.host) + "</p>" : ""),
            "<small>" +
              (c.active
                ? "Enabled"
                : !c.ready
                  ? "Setup required"
                  : !c.eligible
                    ? "Plan required"
                    : "Paused") +
              "</small>" +
              (c.configured
                ? action("toggle", { key, confirm: "STOP" }, "Pause")
                : c.ready && c.eligible
                  ? action(
                      "toggle",
                      { key, binding: c.binding },
                      "Enable",
                      input("Type ENABLE", "confirm"),
                    )
                  : ""),
          );
        })
        .join("");
    const picker = (lost) =>
      '<label>Lead<select name="lead" required><option value="">Choose lead</option>' +
      s.crm.leads
        .filter((l) => !lost || (l.stage === "Lost" && l.phone))
        .map(
          (l) =>
            '<option value="' +
            l.id +
            '">#' +
            l.id +
            " · " +
            esc(l.name) +
            "</option>",
        )
        .join("") +
      "</select></label>";
    return (
      '<div class="sales30"><article class="hero30"><small>WORKSPACE #' +
      s.f.id +
      '</small><h2>Integration center</h2><div class="stats30">' +
      [
        ["Enabled routes", linked],
        ["Recent inbound events", x.events.length + (leadSources?.events.length || 0)],
        ["Needs review", x.jobs.filter((j) => j.status === "Review").length +
          (leadSources?.events.filter(e => ["Failed", "Pending mapping"].includes(e.status)).length || 0) +
          (leadSources?.jobs.filter(j => j.status === "Failed").length || 0)],
        ["Invoices and credits", x.invoices.length],
      ]
        .map(
          ([k, n]) =>
            '<div class="metric30"><small>' +
            k +
            "</small><strong>" +
            n +
            "</strong></div>",
        )
        .join("") +
      "</div></article><article><h3>Connection controls</h3><p>Connect native lead sources below and configure their project mappings. Credentials are stored securely. Relay connections use private server configuration. Refresh status after queued work. Enabling an existing outbound relay can include historical records.</p>" +
      btn("Refresh status", "nav", "Integrations", "ghost") +
      "</article>" +
      LeadSources.view(s.leadSources) +
      FinanceConnections.view(s.finance) +
      WorkspaceEmail.view(s.workspaceEmail) +
      (typeof WorkspaceSearchConsole === "undefined" ? "" : WorkspaceSearchConsole.view(s.searchConsole)) +
      BuyerPortalSMS.view(s.buyerSMS) +
      WorkspaceWA.view(s.workspaceWA) +
      LocalVoiceSetup.view(s.localVoice) +
      NativeVendors.view(s.vendor, x.invoices) +
      controls(s.desk, picker, list) +
      "<article><h3>Signed adapters</h3>" +
      '</article><div class="cards30">' +
      card(
        "Lead sources",
        "<p>Signed lead or labelled email text · duplicates merge by phone. Marketing stays off.</p>" +
          list([
            "99acres",
            "magicbricks",
            "housing",
            "propertyfinder",
            "bayut",
            "website",
          ]),
      ) +
      card(
        "CRM sync",
        "<p>Shares names, numbers, budgets, stages and visit records with each approved adapter. Changes from a connected system require a matching revision.</p>" +
          list(["zoho", "salesforce", "sell-do", "leadsquared", "sheets"]),
      ) +
      card(
        "Business tools",
        "<p>Books receives billing PDFs and payment records. The invoice email relay receives new billing documents and the owner email. Calendar receives visit times and IDs. Custom API receives lead status and visit events.</p>" +
          list(["books", "billingmail", "custom"]) +
          WorkspaceCalendar.view(s.calendar) +
          (s.calendar?.legacy ? list(["calendar"]) : ""),
      ) +
      card(
        "Messaging and partner access",
        "<h4>WhatsApp inbox</h4>" +
          (x.inbox
            ? "<p>Number ID ending " +
              esc(x.inbox.suffix) +
              " · " +
              (x.inbox.send ? "Sending configured" : "Inbound only") +
              "</p><p>" +
              esc(x.inbox.path) +
              "</p>"
            : "<p>Register a unique number ID and private webhook credentials for this workspace.</p>") +
          "<p>Linking shares attribution. Partner login needs separate consent and MFA.</p>" +
          list(["pillar"]) +
          (x.linked
            ? action("unlink", {}, "Unlink", input("Type UNLINK", "confirm"))
            : x.connectors.find((c) => c.key === "pillar").active
              ? action(
                  "partner",
                  {},
                  "Create five-minute code",
                  input("Type LINK", "confirm") +
                    '<label><input type="checkbox" name="sso" value="yes">Allow MFA-protected portal sign-in</label>' +
                    (settings.trialDays
                      ? '<label><input type="checkbox" name="trial" value="yes">Start a ' +
                        settings.trialDays +
                        "-day trial if eligible</label>"
                      : ""),
                ) + '<code id="link32"></code>'
              : ""),
      ) +
      card(
        "Employee permissions",
        "<p>Managers handle the team pipeline. Finance can record receipts. Read only is for inventory review.</p>" +
          (x.team
            .map((m) =>
              line(
                esc(m.email),
                action(
                  "access",
                  { user: m.user },
                  "Save access",
                  choose(
                    "Role",
                    "role",
                    x.access.map((a) => [a, a]),
                    m.access,
                  ),
                ),
              ),
            )
            .join("") || btn("Invite a teammate", "nav", "Team", "ghost")),
      ) +
      card(
        "Privacy review",
        action("export", {}, "Export lead JSON", picker(false)) +
          "<h4>Erasure cases</h4><p>Inspect linked records and recipients first. A confirmed case stops outreach and waits 24 hours. Permanent removal deletes the eligible CRM lead. Each recipient requires a separate check confirming the record cannot be recovered. Holds block pending work.</p>" +
          action("inspect39", {}, "Inspect records", picker(true)) +
          '<p id="review39"></p>' +
          action(
            "hold39",
            {},
            "Set or release hold",
            picker(false) +
              input("Type HOLD or RELEASE then space and lead ID", "confirm"),
          ) +
          "<p>Holds · " +
          esc(x.holds.map((r) => "#" + r.buyer).join(", ") || "None") +
          "</p>" +
          action(
            "case39",
            {},
            "Schedule permanent deletion",
            picker(true) +
              '<label>Recipient list from review, blank if none<input name="targets" maxlength="500"></label>' +
              input("Type PURGE followed by space and lead ID", "confirm"),
          ) +
          x.cases
            .map(
              (r) =>
                "<p>" +
                esc(
                  "#" +
                    r.buyer +
                    " · " +
                    r.status +
                    " · " +
                    stamp32(r.finished || r.after),
                ) +
                "</p>",
            )
            .join("") +
          "<p>Review inactive Lost leads. Review never erases automatically.</p>" +
          action(
            "retention",
            {},
            "Save review interval",
            choose(
              "Review after",
              "days",
              [[0, "Off"], ...[30, 90, 180, 365].map((v) => [v, v + " days"])],
              x.retention,
            ) + input("Type SAVE", "confirm"),
          ) +
          "<p>Due for review · " +
          (x.reviews.map((r) => "#" + r.id).join(", ") || "None") +
          "</p><details><summary>Remove Lost lead personal fields</summary><p>Permanent for eligible local records. Linked records require manual review.</p>" +
          action(
            "erase",
            {},
            "Remove personal fields",
            picker(true) +
              input("Type ERASE followed by a space and lead ID", "confirm"),
          ) +
          "</details>",
      ) +
      "</div>" +
      card(
        "Invoices and credits",
        "<p>Generated from recorded SaaS charges. Finance review required before statutory use.</p>" +
          (x.invoices
            .map((i) =>
              line(
                esc(i.number) +
                  " · " +
                  esc(i.currency) +
                  " " +
                  (i.amount / 100).toFixed(2),
                action("invoice", { ref: i.ref }, "Download PDF"),
              ),
            )
            .join("") || "No posted charges."),
      ) +
      card(
        "Delivery log",
        x.jobs
          .map((j) =>
            line(
              esc(labels[j.key]) + " · " + esc(j.entity),
              esc(j.status) +
                " · " +
                stamp32(j.updated) +
                (j.status === "Review"
                  ? action(
                      "retry",
                      { ref: j.ref },
                      "Queue current version",
                      input("Check provider first. Type RETRY", "confirm"),
                    )
                  : ""),
            ),
          )
          .join("") || "No outbound attempts.",
      ) +
      card(
        "Inbound log",
        x.events
          .map((r) =>
            line(
              esc(labels[r.source]),
              stamp32(r.at) + (r.lead ? " · #" + r.lead : ""),
            ),
          )
          .join("") || "No signed events received.",
      ) +
      "</div>"
    );
  }
  function download(result) {
    const link = document.createElement("a");
    link.download = result.name;
    link.href = URL.createObjectURL(
      new Blob(
        [Uint8Array.from(atob(result.download), (c) => c.charCodeAt(0))],
        { type: result.mime },
      ),
    );
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  return { view, download };
})();
