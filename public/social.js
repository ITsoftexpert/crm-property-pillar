const Social = (() => {
  const names = {
    meta: "Facebook & Instagram",
    googleads: "Google Ads",
    youtube: "YouTube Shorts",
  };
  const when = (t) =>
    new Date(t).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }) + " IST";
  const money = (n) =>
    "₹" + (n / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });
  const action = (op, fields, label, body = "") =>
    form(
      "social",
      Object.entries({ op, ...fields })
        .map(
          ([k, v]) =>
            '<input type="hidden" name="' + k + '" value="' + esc(v) + '">',
        )
        .join("") + body,
      label,
    );
  const numeric = (n, label, required = false) =>
    "<label>" +
    label +
    '<input name="' +
    n +
    '" inputmode="numeric" pattern="[0-9]{1,30}" ' +
    (required ? "required" : "") +
    "></label>";
  function account(l, d) {
    const p = l.ref;
    const inputs =
      p === "meta"
        ? numeric("page", "Page ID") +
          numeric("ads", "Ad account ID without act_") +
          "<p>Enter either ID or both. Instagram uses the linked professional account.</p>"
        : p === "googleads"
          ? numeric("ads", "Customer ID without dashes", true)
          : "<p>Choose the channel that will receive vertical videos.</p>";
    return (
      "<article><small>" +
      (!l.ready ? "SETUP REQUIRED" : l.connected ? "CONNECTED" : "AVAILABLE") +
      "</small><h3>" +
      names[p] +
      "</h3>" +
      (l.connected
        ? "<strong>" +
          esc(
            [
              l.name,
              l.page || l.channel,
              l.username && "@" + l.username,
              l.account,
              l.ads,
            ]
              .filter(Boolean)
              .join(" · "),
          ) +
          "</strong>" +
          (l.expires ? "<p>Reconnect by " + when(l.expires) + "</p>" : "") +
          (l.ads
            ? "<p>" +
              (l.last
                ? "Last sync " + when(l.last)
                : "Waiting for first sync") +
              (l.error ? " · Sync failed. Check access or reconnect." : "") +
              "</p>" +
              (l.ready && d.paid
                ? action("sync", { provider: p }, "Queue sync")
                : "")
            : "") +
          action("disconnect", { provider: p }, "Disconnect")
        : "") +
      (l.ready && d.paid
        ? (l.connected
            ? "<details><summary>Replace connection</summary><p>Pending direct posts return to preview mode.</p>"
            : "") +
          action(
            "connect",
            { provider: p },
            "Continue with " + (p === "meta" ? "Meta" : "Google"),
            inputs,
          ) +
          (l.connected ? "</details>" : "")
        : "<p>" +
          (!l.ready
            ? "Configure HTTPS and provider credentials on the server."
            : "Activate the matching service to connect.") +
          "</p>") +
      "</article>"
    );
  }
  function delivery(x, d) {
    const status =
      x.status === "Scheduled"
        ? x.direct
          ? "Direct scheduled"
          : x.live
            ? "Relay scheduled"
            : "Preview only"
        : x.status;
    const v = { ref: x.ref, rev: x.rev };
    return (
      '<div class="row"><div><strong>' +
      esc(x.title) +
      " · v" +
      x.rev +
      "</strong><p>" +
      esc(x.channel) +
      " · " +
      when(x.due) +
      " · " +
      status +
      "</p><p>" +
      esc(
        [
          x.destination && "Account " + x.destination,
          x.remote && "Receipt " + x.remote,
          x.visibility,
        ]
          .filter(Boolean)
          .join(" · "),
      ) +
      "</p></div>" +
      (x.status !== "Scheduled"
        ? ""
        : x.direct
          ? action("disarm", v, "Return to preview")
          : !x.live && d.publish && d.paid && x.destination
            ? action(
                "arm",
                { ...v, destination: x.destination, revision: x.revision },
                "Schedule public upload",
                input("Type PUBLISH", "confirm"),
              )
            : "") +
      "</div>"
    );
  }
  function report(r) {
    return (
      "<article><small>" +
      esc(r.network + " · " + r.external) +
      "</small><h3>" +
      esc(r.name) +
      "</h3>" +
      (r.since
        ? "<p>" +
          r.since +
          " — " +
          r.until +
          "</p>" +
          (r.matched
            ? "<h2>" +
              money(r.spend) +
              "</h2><p>" +
              r.views +
              " impressions · " +
              r.clicks +
              " clicks</p><strong>" +
              r.windowLeads +
              " webhook leads · " +
              (r.cpl === null
                ? "CPL unavailable"
                : money(r.cpl) + " per lead") +
              "</strong>"
            : "<p>No matching delivery in this period. Check the mapped ID.</p>")
        : "<p>Waiting for account sync.</p>") +
      "<p>Lifetime CRM · " +
      r.leads +
      " leads · " +
      r.bookings +
      " bookings</p></article>"
    );
  }
  function view() {
    const d = s.social;
    if (!d) return "";
    return (
      '<section class="live27"><article><small>MARKETING / CONNECTIONS</small><h2>Live channels</h2>' +
      (location.hash === "#connected"
        ? "<strong>Account connected.</strong>"
        : location.hash === "#connection-error"
          ? "<strong>Connection failed. Check permissions and account ID, then try again.</strong>"
          : "") +
      "<p>" +
      (d.publish
        ? "Enable each public upload after client approval. Disconnecting cancels pending direct uploads."
        : "Direct publishing is off. Approved posts stay in preview unless a separate relay is enabled.") +
      "</p>" +
      btn("Refresh", "nav", "Live channels", "ghost") +
      (featureTab("Performance Ads")
        ? btn("Performance Ads", "nav", "Performance Ads", "ghost")
        : "") +
      btn("Growth Hub", "nav", "Growth Hub", "ghost") +
      btn("Content Factory", "nav", "Content Factory", "ghost") +
      '</article><div class="links27">' +
      d.links.map((x) => account(x, d)).join("") +
      "</div><article><h3>Delivery queue</h3><p>Accepted means the provider returned a receipt. Verify the public link in Growth Hub.</p>" +
      (d.queue.map((x) => delivery(x, d)).join("") ||
        "<p>Approved scheduled posts with media will appear here.</p>") +
      '</article><article><h3>Ad attribution · last 7 days</h3><p>Read-only INR spend refreshes every 15 minutes. Map a Meta ad ID or Google campaign ID in Growth Hub. Lead counts use distinct CRM leads from webhooks and tracked OTP logins. Lifetime totals also include verified leads.</p></article><div class="links27">' +
      (d.reports.map(report).join("") ||
        "<article>Create an ads campaign in Growth Hub to track spend and bookings.</article>") +
      "</div></section>"
    );
  }
  return { view };
})();
