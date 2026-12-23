const Conversion = (() => {
  const form29 = (op, values, label, body = "") =>
    form(
      "conversion",
      Object.entries({ op, ...values })
        .map(
          ([k, v]) =>
            '<input type="hidden" name="' + k + '" value="' + esc(v) + '">',
        )
        .join("") + body,
      label,
    );
  const price = (n) => "₹" + (n / 100).toLocaleString("en-IN");
  const time = (t) =>
    new Date(t).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }) + " IST";
  const names = {
    Cold: "Cold lead",
    Missed: "Missed visit",
    Followup: "Follow-up",
  };
  function controls(d) {
    return (
      "<article><small>WHATSAPP · " +
      esc(d.mode) +
      "</small><h2>Buyer recovery</h2><p>Follow up after 2 days, revisit cold leads after 7 days and offer a new visit after a recorded no-show. Live messages require saved WhatsApp consent. Maximum two attempts per buyer in 30 days.</p>" +
      btn("Refresh", "nav", "Lead conversion", "ghost") +
      (featureTab("AI Sales")
        ? btn("AI Sales", "nav", "AI Sales", "ghost")
        : "") +
      (featureTab("Automations")
        ? btn("Consent settings", "nav", "Automations", "ghost")
        : "") +
      '<div class="choice29">' +
      (d.enabled && d.mode !== "Preview"
        ? form29("policy", { mode: "Preview" }, "Start preview")
        : "") +
      (d.mode !== "Off"
        ? form29("policy", { mode: "Off" }, "Stop recovery")
        : "") +
      "</div>" +
      (d.mode === "Live"
        ? "<p>Live sending between 10 am and 7 pm IST.</p>"
        : d.ready
          ? form29(
              "policy",
              { mode: "Live" },
              "Enable WhatsApp recovery",
              input("Type ENABLE for automatic messages", "confirm"),
            )
          : "<p>Live delivery disabled. Configure the WhatsApp sender and three approved templates.</p>") +
      "</article>"
    );
  }
  function lead(x, d) {
    const canOffer = d.units.length && !x.block?.includes("hold");
    const score = x.chance == null ? "Learning" : x.chance + "%";
    const offer = canOffer
      ? "<details><summary>Prepare booking offer</summary>" +
        form29(
          "offer",
          { lead: x.id, rev: x.rev },
          "Hold unit for 15 minutes",
          '<label>Available unit<select name="unit">' +
            d.units
              .map(
                (u) =>
                  '<option value="' +
                  u.id +
                  "/" +
                  u.price +
                  '">' +
                  esc(u.name + " · " + u.label + " · " + price(u.price)) +
                  "</option>",
              )
              .join("") +
            '</select></label><label>Payment due in days<input type="number" name="days" min="1" max="90" value="7" required></label>' +
            input("Type OFFER to approve buyer self-booking", "confirm"),
        ) +
        "</details>"
      : "";
    return (
      "<article><small>" +
      esc(names[x.kind] || "Pipeline") +
      " · #" +
      x.id +
      "</small><h3>" +
      esc(x.name) +
      "</h3><p>" +
      esc(x.stage + " · " + x.source + " · " + x.days + "d inactive") +
      "</p><strong>" +
      score +
      " · 30-day estimate</strong><p>" +
      x.sample +
      " historical leads · " +
      x.sourceSample +
      " same source · priority " +
      x.priority +
      "/100</p>" +
      (x.objection ? "<p>Last objection · " + esc(x.objection) + "</p>" : "") +
      "<em>" +
      esc(x.block || "Eligible for recovery") +
      "</em>" +
      (x.text
        ? "<details><summary>Message preview</summary><p>" +
          esc(x.text) +
          "</p></details>"
        : "") +
      offer +
      "</article>"
    );
  }
  function pageOf(d, filter = "", term = "", index = 0) {
    const rows = d.rows.filter(
      (x) =>
        (!filter || (filter === "Ready" ? !x.block : filter === x.kind)) &&
        [x.name, x.stage, x.source, String(x.id)].some((v) =>
          v.toLowerCase().includes(term.trim().toLowerCase()),
        ),
    );
    const by = 20;
    return (
      '<div class="choice29">' +
      (index > 0
        ? '<button class="ghost" data-pager29="' +
          (index - 1) +
          '">Previous</button>'
        : "") +
      "<p>" +
      rows.length +
      " results · Page " +
      (index + 1) +
      "</p>" +
      (rows.length > (index + 1) * by
        ? '<button class="ghost" data-pager29="' +
          (index + 1) +
          '">Next</button>'
        : "") +
      '</div><div class="cards29">' +
      rows
        .slice(index * by, (index + 1) * by)
        .map((x) => lead(x, d))
        .join("") +
      "</div>"
    );
  }
  function filter(index = 0) {
    const scope = document.querySelector(".convert29");
    if (scope)
      scope.querySelector(".results29").innerHTML = pageOf(
        s.conversion,
        scope.querySelector("#kind29").value,
        scope.querySelector("#query29").value,
        index,
      );
  }
  function view() {
    const d = s.conversion;
    if (!d) return "";
    return (
      '<section class="convert29">' +
      controls(d) +
      "<article><h3>Booking offers</h3><p>The owner reserves a unit at its current list price. The buyer confirms on the project page after OTP sign-in. Buyers can request the project link by typing BOOK. No payment is collected here. Revoking an offer blocks acceptance until the hold expires.</p>" +
      (!d.units.length
        ? "<p>Offers need an available unit on a published project, inventory access and buyer portal access.</p>"
        : "") +
      d.offers
        .map(
          (x) =>
            '<div class="row"><div><strong>' +
            esc(x.label) +
            " · buyer #" +
            x.lead +
            " · " +
            price(x.price) +
            "</strong><p>" +
            esc(x.status) +
            " · " +
            time(x.until) +
            "</p></div>" +
            (x.status === "Offered"
              ? '<a target="_blank" rel="noopener" href="/p/' +
                esc(x.slug) +
                '">Buyer page</a>' +
                form29("revoke", { ref: x.ref }, "Revoke offer")
              : "") +
            "</div>",
        )
        .join("") +
      "</article>" +
      "<article><h3>" +
      d.rows.filter((x) => !x.block).length +
      " ready for recovery · " +
      d.rows.length +
      " open leads</h3><p>The estimate uses historical booking rates for similarly aged leads and their source. Learning appears until 20 historical leads have a full observation window. Priority uses engagement, budget and visit history.</p></article>" +
      '<article><label>Find a lead<input id="query29" type="search" placeholder="Name, ID, stage or source"></label><label>Recovery queue<select id="kind29"><option value="">All open leads</option><option value="Ready">Eligible</option><option value="Followup">Follow-up</option><option value="Cold">Cold leads</option><option value="Missed">Missed visits</option></select></label></article><div class="results29">' +
      pageOf(d) +
      "</div><article><h3>Outreach history</h3>" +
      (d.log
        .map(
          (x) =>
            "<p>" +
            esc(
              time(x.at) +
                " · #" +
                (x.buyer || x.lead) +
                " · " +
                names[x.kind] +
                " · " +
                x.status,
            ) +
            "</p>",
        )
        .join("") || "<p>No attempts recorded.</p>") +
      "</article></section>"
    );
  }
  return { view, filter };
})();
