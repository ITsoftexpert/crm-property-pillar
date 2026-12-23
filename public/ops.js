const ERP = (() => {
  const e = (x) =>
    String(x ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const cash = (n) => "₹" + (n / 100).toLocaleString("en-IN");
  const when = (n) =>
    new Date(n).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  const h = (name, v) =>
    '<input type="hidden" name="' + name + '" value="' + e(v) + '">';
  const input = (label, name, v = "", type = "text", optional = false) =>
    "<label>" +
    e(label) +
    '<input name="' +
    name +
    '" type="' +
    type +
    '" value="' +
    e(v) +
    '" ' +
    (optional ? "" : "required") +
    (type === "number" ? ' step="any"' : "") +
    "></label>";
  const number = (label, name, v = 0) => input(label, name, v, "number");
  const file = (label, name = "proof", optional = false) =>
    "<label>" +
    label +
    '<input name="' +
    name +
    '" type="file" accept="image/png,image/jpeg,application/pdf" ' +
    (optional ? "" : "required") +
    "></label>";
  const select = (label, name, items, current, optional = false) =>
    "<label>" +
    label +
    '<select name="' +
    name +
    '" ' +
    (optional ? "" : "required") +
    ">" +
    (optional ? '<option value="">None</option>' : "") +
    items
      .map((x) => {
        const [v, t] = Array.isArray(x) ? x : [x, x];
        return (
          '<option value="' +
          e(v) +
          '" ' +
          (String(current) === String(v) ? "selected" : "") +
          ">" +
          e(t) +
          "</option>"
        );
      })
      .join("") +
    "</select></label>";
  const form = (op, inside, label, css = "") =>
    '<form data-erp="' +
    op +
    '" class="opform ' +
    css +
    '">' +
    inside +
    "<button>" +
    e(label) +
    "</button></form>";
  const card = (title, detail, body) =>
    "<article><h3>" +
    e(title) +
    "</h3><p>" +
    e(detail) +
    "</p>" +
    body +
    "</article>";
  const row = (title, detail, body = "") =>
    '<section class="oprow"><div><strong>' +
    e(title) +
    "</strong><p>" +
    e(detail) +
    '</p></div><div class="opactions">' +
    body +
    "</div></section>";
  const action = (label, op, data = {}) =>
    '<button class="ghost" type="button" data-do="' +
    op +
    '" data-args="' +
    e(JSON.stringify(data)) +
    '">' +
    e(label) +
    "</button>";
  const paper = (kind, ref, data = {}) =>
    action("PDF", "paper", { kind, ref, ...data });
  const more = (title, body) =>
    "<details><summary>" + e(title) + "</summary>" + body + "</details>";
  const link = (url, name) =>
    url
      ? '<a target="_blank" rel="noopener noreferrer" href="' +
        e(url) +
        '">' +
        e(name) +
        "</a>"
      : "";
  const proof = (ref) => action("View file", "file", { ref });
  const empty = '<p class="opempty">No records yet</p>';
  const plans = select("Payment plan", "plan", [
    "CLP",
    "30:40:30",
    "Down payment",
  ]);
  const eoiFields = (units) =>
    select("First choice", "first", units) +
    select("Second choice", "second", units, "", true) +
    select("Third choice", "third", units, "", true) +
    input("ID · last four only", "identity") +
    number("Token amount ₹", "amount", 500000) +
    select("Payment", "method", ["Bank", "UPI", "Cheque"]) +
    file("Payment proof · 2 MB");
  const kitFields = (name, phone) =>
    input("Agency name", "agency", name) +
    input("Public contact", "contact", phone) +
    file("Agency logo · PNG or JPEG", "logo", true);
  const paymentPlan = (units, fields) =>
    form(
      "quote",
      fields + select("Available unit", "unit", units) + plans,
      "Get cost sheet PDF",
    );
  const bytes = (f) =>
    new Promise((resolve, reject) => {
      if (f.size > 2097152)
        return reject(Error("Each file must be 2 MB or smaller."));
      const r = new FileReader();
      r.onerror = () => reject(Error("Could not read file."));
      r.onload = () => resolve(r.result.split(",")[1]);
      r.readAsDataURL(f);
    });
  async function read(f) {
    const b = { op: f.dataset.erp };
    for (const [name, v] of new FormData(f)) {
      if (v instanceof File) {
        if (v.size) b[name] = await bytes(v);
      } else b[name] = v;
    }
    for (const el of f.querySelectorAll("input[type=checkbox]"))
      b[el.name] = el.checked;
    if (b.due) b.due = new Date(b.due).getTime();
    return b;
  }
  function download(d) {
    const blob = new Blob(
      [Uint8Array.from(atob(d.download), (ch) => ch.charCodeAt(0))],
      { type: d.mime },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = d.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function pass(d) {
    const dialog = document.querySelector("dialog");
    dialog.innerHTML =
      '<h3>Site entry pass</h3><img alt="Pass QR" src="' +
      e(d.qr) +
      '"><code>' +
      e(d.passcode) +
      '</code><p>Share only at the project gate.</p><a download="gate-pass.png" href="' +
      e(d.qr) +
      '">Download QR</a> <button type="button" id="dismissPass">Close</button>';
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.showModal();
  }
  const categories = [
    "Projects",
    "Partners",
    "Check-in",
    "Recovery",
    "Incentives",
    "Resale",
    "EOI",
    "Loans",
    "Buyer portal",
    "Marketing kit",
  ];
  let tab = 0,
    workspace = null,
    focused = null;
  const nav = (title, n, selection = "") =>
    '<button class="ghost" type="button" data-tab="' +
    n +
    '" data-selection="' +
    e(selection) +
    '">' +
    e(title) +
    "</button>";
  function open(n, k) {
    workspace = s.f.id;
    tab = n;
    focused = k || null;
    page = "Real Estate ERP";
    return refresh();
  }
  function view() {
    const d = s.operations,
      c = s.crm;
    if (!d) return "";
    if (s.f.id !== workspace) {
      tab = 0;
      focused = null;
      workspace = s.f.id;
    }
    const visibleTab = (i) =>
      s.f.erpTabs[i] && (s.owner || [0, 2, 5].includes(i));
    if (!visibleTab(tab)) tab = categories.findIndex((_, i) => visibleTab(i));
    if (tab < 0) return "";
    const site = (p) => d.sites.find((x) => x.project === +p);
    const projects = c.projects.map((x) => [x.id, x.name]),
      buyers = c.leads.map((x) => [x.id, x.name + " · #" + x.id]),
      brokers = c.brokers.filter((x) => x.active).map((x) => [x.id, x.name]);
    const units = c.units
      .filter((x) => !x.sale && !x.held)
      .map((x) => [x.id, unitName(x.id)]);
    const deals = c.deals
      .filter((x) => !x.closed)
      .map((x) => [
        x.id,
        "#" + x.id + " · " + leadName(x.lead) + " / " + unitName(x.unit),
      ]);
    const project = select("Project", "project", projects),
      buyer = select("Buyer", "lead", buyers, focused),
      broker = select("Partner", "broker", brokers),
      booking = select("Booking", "deal", deals);
    const host = location.origin;
    const siteUrl = (x) => host + "/p/" + x.slug;
    const newProject = btn("Open inventory", "nav", "Inventory");
    const byId = (k) => titleOf("projects", k);
    const split = (a, b) =>
      '<div class="opgrid"><div>' + a + "</div><div>" + b + "</div></div>";
    let body = "";
    if (tab === 0) {
      const pages = c.projects
        .map((p) => {
          const x = site(p.id) || {};
          return more(
            p.name + " · " + (x.published ? "Published" : "Draft"),
            (x.published ? link(siteUrl(x), "View microsite ↗") : "") +
              (s.owner
                ? form(
                    "site",
                    h("project", p.id) +
                      input(
                        "URL slug",
                        "slug",
                        x.slug || "project-" + s.f.id + "-" + p.id,
                      ) +
                      input("RERA / registration", "rera", x.rera) +
                      input("Project overview", "summary", x.summary) +
                      input("Disclosures", "terms", x.terms) +
                      input("CLP schedule", "schedule", x.schedule) +
                      input("Accent", "color", x.color || "#0b635a", "color") +
                      number("Latitude", "lat", x.coords?.[0] ?? "") +
                      number("Longitude", "lng", x.coords?.[1] ?? "") +
                      input(
                        "Brochure URL",
                        "brochure",
                        x.brochure,
                        "url",
                        true,
                      ) +
                      input(
                        "Floor plan URL",
                        "floorplan",
                        x.floorplan,
                        "url",
                        true,
                      ) +
                      input("Virtual tour URL", "tour", x.tour, "url", true) +
                      [
                        ["rise", "Per floor ₹"],
                        ["plc", "PLC ₹"],
                        ["edc", "EDC / IDC ₹"],
                        ["parking", "Parking ₹"],
                        ["tax", "Estimated tax %"],
                      ]
                        .map(([k, l]) => number(l, k, (x[k] || 0) / 100))
                        .join("") +
                      '<label class="check"><input type="checkbox" name="published" ' +
                      (x.published ? "checked" : "") +
                      "> Publish project page</label>",
                    "Save project page",
                  )
                : ""),
          );
        })
        .join("");
      const specs = c.units
        .map((x) => {
          const a = d.specs.find((z) => z.unit === x.id);
          return more(
            unitName(x.id),
            form(
              "spec",
              h("unit", x.id) +
                input("Tower", "tower", a?.tower) +
                number("Floor", "floor", a?.floor) +
                number("Area sq ft", "area", a?.area),
              "Save unit details",
            ),
          );
        })
        .join("");
      body = split(
        card(
          "Project pages",
          "Publish a buyer microsite using live stock. Complete pricing before sharing.",
          pages || newProject,
        ) +
          (s.owner
            ? card(
                "Unit specifications",
                "Floor rise uses these details.",
                specs || newProject,
              )
            : ""),
        card(
          "Cost sheet",
          "Generated quotes are stored on the buyer timeline.",
          paymentPlan(units, buyer) +
            d.quotes
              .slice(-10)
              .reverse()
              .map((x) =>
                row(
                  leadName(x.lead),
                  cash(x.total) + " · " + when(x.at),
                  paper("quote", x.ref),
                ),
              )
              .join(""),
        ) +
          card(
            "48-hour token hold",
            "Attach verified deposit proof. Approve by booking the held unit in Inventory.",
            form(
              "hold",
              buyer + select("Unit", "unit", units) + file("Proof · 2 MB"),
              "Block unit",
            ) +
              (d.holds || [])
                .map((r) =>
                  row(
                    unitName(r.unit),
                    lookup("units", r.unit).untilAt === r.until
                      ? "Until " + when(r.until)
                      : "Released or booked",
                    proof(r.proof),
                  ),
                )
                .join(""),
          ),
      );
    }
    if (tab === 1) {
      const rows = d.claims
        .map((x) =>
          row(
            leadName(x.lead) + " · " + titleOf("brokers", x.broker),
            when(x.registered) + " · Protected until " + when(x.until),
          ),
        )
        .join("");
      body = split(
        card(
          "Register a buyer",
          "Existing registrations are checked before assigning a 45-day protection window.",
          form(
            "register",
            project +
              broker +
              input("Buyer name", "name") +
              input("Buyer phone", "phone"),
            "Register buyer",
          ) + btn("Manage brokers", "nav", "Brokers"),
        ) + card("Attribution", "First-touch protection", rows || empty),
        card(
          "Broker sanctions",
          "Enter finance-reviewed rates. Issue a note after 10% collection. Final payment stays in Brokers.",
          c.deals
            .filter((x) => x.broker && !x.closed)
            .map((x) => {
              const a = d.sanctions.find((r) => r.deal === x.id);
              return row(
                leadName(x.lead) + " · " + titleOf("brokers", x.broker),
                cash(x.commission) +
                  " brokerage · " +
                  (x.paidRef
                    ? "Paid"
                    : a
                      ? "Sanction issued"
                      : "Awaiting review"),
                a
                  ? paper("sanction", a.ref)
                  : x.paidRef
                    ? ""
                    : form(
                        "sanction",
                        h("deal", x.id) +
                          number("Tax %", "tax", "") +
                          number("Withholding %", "withholding", ""),
                        "Issue note",
                      ),
              );
            })
            .join("") || empty,
        ) + nav("Partner access", 8),
      );
    }
    if (tab === 2) {
      body =
        card(
          "Gate verification",
          "Scan a pass image or enter the pass code. Allow current location within 500 m of the project during the visit window.",
          btn("Schedule a visit", "nav", "Site visits") +
            c.tours
              .filter((t) => t.status === "Scheduled")
              .sort(
                (a, b) => Number(+focused === b.id) - Number(+focused === a.id),
              )
              .map((t) =>
                row(
                  leadName(t.lead) + " · " + byId(t.project),
                  when(t.at),
                  action("Issue QR", "pass", { tour: t.id }) +
                    form(
                      "checkin",
                      h("tour", t.id) +
                        '<label>Scan QR<input type="file" accept="image/*" capture="environment" data-scan></label>' +
                        input("Pass code", "passcode") +
                        '<label class="check"><input required type="checkbox" name="consent"> Use current location</label>',
                      "Verify location",
                    ) +
                    (s.owner
                      ? more(
                          "Manager override",
                          form(
                            "checkin",
                            h("tour", t.id) +
                              input("Exception reason", "override"),
                            "Record override",
                          ),
                        )
                      : ""),
                ),
              )
              .join(""),
        ) +
        card(
          "Arrival history",
          "Buyer ratings appear after feedback.",
          d.checkins
            .map((x) =>
              row(
                leadName(x.lead),
                "Visit #" +
                  x.tour +
                  " · " +
                  (x.override || x.meters + " m") +
                  " · " +
                  (x.rating ? x.rating + "/5" : "Awaiting rating"),
              ),
            )
            .join("") || empty,
        );
    }
    if (tab === 3) {
      body = split(
        card(
          "Raise a construction demand",
          "Percentage is additional to earlier milestones. Receipts settle the oldest amount first.",
          form(
            "milestone",
            project +
              input("Tower · optional", "tower", "", "text", true) +
              input("Milestone", "title") +
              number("Additional %", "percent", "") +
              input("Reviewed payment instructions", "instructions") +
              file("Site photo 1", "photo", true) +
              file("Site photo 2", "photo2", true),
            "Issue demands",
          ),
        ) +
          card(
            "Reminders",
            "Day 7, 14 and 21. Connect the ERP triggers in Automations for channel delivery.",
            btn("Automations", "nav", "Automations") +
              d.alerts
                .slice(0, 15)
                .map((a) =>
                  row(
                    a.event,
                    leadName(a.lead) + " · " + when(a.due) + " · " + a.status,
                  ),
                )
                .join(""),
          ),
        card(
          "Demand register",
          "Current amount due from the booking ledger.",
          btn("Record payment", "nav", "Bookings") +
            d.demands
              .slice()
              .reverse()
              .map((r) =>
                row(
                  leadName(r.lead) + " · " + r.unit,
                  r.title +
                    " · " +
                    (r.closed
                      ? "Cancelled"
                      : r.dueAmount
                        ? cash(r.dueAmount) + " due"
                        : "Settled"),
                  r.closed
                    ? ""
                    : paper("demand", r.ref) + r.photos.map(proof).join(""),
                ),
              )
              .join(""),
        ),
      );
    }
    if (tab === 4) {
      const reps = s.members.slice(0, s.f.seats).map((x) => [x.user, x.email]);
      body = split(
        card(
          "Deal sheet",
          "Assign the four shares. Payroll is locked until the builder payment clears.",
          form(
            "split",
            booking +
              number("Brokerage %", "rate", 2) +
              number("House %", "house", 60) +
              [
                ["closer", 25],
                ["caller", 10],
                ["leader", 5],
              ]
                .map(
                  ([k, v]) =>
                    select(k + " · staff", k + "Id", reps) +
                    number(k + " %", k, v),
                )
                .join(""),
            "Lock split",
          ),
        ),
        card(
          "Payroll register",
          "References record payments only. No bank transfer is made. Export by builder clearance month.",
          form(
            "exportPayroll",
            input(
              "Month · IST",
              "month",
              new Date(Date.now() + 19800000).toISOString().slice(0, 7),
              "month",
            ),
            "Download payroll CSV",
          ) +
            (d.splits
              .map((r) =>
                row(
                  leadName(r.lead) + " · #" + r.deal + " · " + r.status,
                  ["House", "Closer", "Caller", "Leader"]
                    .map(
                      (label, i) =>
                        label +
                        " " +
                        (i ? agentName(r.people[i - 1]) + " " : "") +
                        cash(r.amounts[i]),
                    )
                    .join(" · "),
                  r.status === "Paid"
                    ? e(r.payroll)
                    : form(
                        r.status === "Locked" ? "release" : "payroll",
                        h("deal", r.deal) +
                          input("Cleared UTR / reference", "reference"),
                        r.status === "Locked"
                          ? "Confirm builder payment"
                          : "Record payroll",
                      ),
                ),
              )
              .join("") || empty),
        ),
      );
    }
    if (tab === 5) {
      body = split(
        card(
          "Import resale or lease",
          "Paste a listing from WhatsApp. Review the extracted details before saving.",
          form(
            "parse",
            '<label>Listing text<textarea name="raw" maxlength="1500" required rows="4"></textarea></label>',
            "Extract details",
          ) +
            (d.forwards || [])
              .map((r) =>
                row(
                  "WhatsApp draft · " + when(r.at),
                  r.fields.location || "Check details",
                  action("Review", "review", { forward: r.ref }) +
                    action("Dismiss", "dismiss", { forward: r.ref }),
                ),
              )
              .join("") +
            form(
              "vault",
              h("forward", "") +
                select("Transaction", "purpose", ["Resale", "Lease"]) +
                ["location", "type", "bhk", "area", "floor", "price", "phone"]
                  .map((k) =>
                    input(
                      k,
                      k,
                      "",
                      "text",
                      ["bhk", "floor", "area"].includes(k),
                    ),
                  )
                  .join(""),
              "Save private listing",
            ),
        ),
        card(
          "Private inventory",
          "Only owners receive the unmasked phone number.",
          '<input id="vaultfilter" placeholder="Search area, type, price">' +
            d.vault
              .slice()
              .reverse()
              .map((x) =>
                row(
                  x.location + " · " + x.type + " · " + x.purpose,
                  [
                    x.bhk + " BHK",
                    x.area,
                    "Floor " + x.floor,
                    x.price,
                    x.phone,
                  ].join(" · "),
                ),
              )
              .join(""),
        ),
      );
    }
    if (tab === 6) {
      const queue = d.queue
        .slice()
        .sort((a, b) => (a.priority || Infinity) - (b.priority || Infinity));
      body = split(
        card(
          "Expression of interest",
          "Priority is assigned on finance verification. Provide only the last four ID characters.",
          form("eoi", project + buyer + eoiFields(units), "Submit EOI"),
        ),
        card(
          "Allotment board",
          "Verified tokens are processed by project in priority order.",
          queue
            .map((r) => {
              const ref = h("ref", r.ref);
              return row(
                (r.priority
                  ? "EOI-" + String(r.priority).padStart(3, "0")
                  : "Awaiting token") +
                  " · " +
                  leadName(r.lead),
                byId(r.project) +
                  " · " +
                  r.status +
                  " · " +
                  cash(r.amount) +
                  " · " +
                  r.method,
                proof(r.proof) +
                  (r.status === "Submitted"
                    ? form(
                        "verify",
                        ref + input("Verified UTR / cheque", "reference"),
                        "Verify deposit",
                      ) +
                      form("reject", ref + input("Reason", "reason"), "Reject")
                    : r.status === "Verified"
                      ? paper("eoi", r.ref) +
                        form(
                          "allot",
                          ref +
                            select(
                              "Select unit",
                              "unit",
                              r.choices.map((x) => [x, unitName(x)]),
                            ) +
                            input("Balance due", "due", "", "datetime-local"),
                          "Allot and book",
                        ) +
                        form(
                          "skip",
                          ref + input("Reason", "reason"),
                          "Mark for refund",
                        )
                      : r.status === "Refund due"
                        ? form(
                            "refund",
                            ref + input("Refund UTR", "reference"),
                            "Record refund",
                          )
                        : e(r.reason || r.refund || "")),
              );
            })
            .join("") || empty,
        ),
      );
    }
    if (tab === 7) {
      body = split(
        card(
          "Home loan",
          "Open a separate application for each bank. Outstanding documents trigger a 48-hour reminder.",
          form(
            "loan",
            booking +
              input("Bank", "bank") +
              select("Employment", "employment", [
                "Salaried",
                "Self-employed",
              ]) +
              number("DSA commission %", "rate", 0.5),
            "Start application",
          ),
        ),
        card(
          "Bank tracker",
          "Check submissions before advancing.",
          d.loans
            .map((r) => {
              const stage = ["Logged in", "Sanctioned", "Disbursed"][
                ["Docs pending", "Logged in", "Sanctioned"].indexOf(r.stage)
              ];
              return more(
                r.bank + " · " + leadName(r.lead) + " · " + r.stage,
                r.checklist
                  .map((doc) =>
                    row(
                      doc,
                      r.files[doc] ? "Uploaded" : "Pending",
                      r.files[doc]
                        ? proof(r.files[doc])
                        : form(
                            "document",
                            h("ref", r.ref) +
                              h("document", doc) +
                              file("Upload"),
                            "Attach",
                          ),
                    ),
                  )
                  .join("") +
                  (stage
                    ? form(
                        "advance",
                        h("ref", r.ref) +
                          h("stage", stage) +
                          (stage === "Disbursed"
                            ? number("Amount ₹", "amount", "") +
                              input("Disbursement reference", "reference")
                            : ""),
                        "Mark " + stage,
                      )
                    : "<p>DSA commission " + cash(r.commission) + "</p>"),
              );
            })
            .join("") || empty,
        ),
      );
    }
    if (tab === 8) {
      body = split(
        card(
          "Secure access",
          "Only issue a five-minute code after independently verifying the recipient. Share it privately.",
          form(
            "access",
            project +
              select("Portal", "role", ["buyer", "partner"]) +
              input("Registered phone", "phone"),
            "Issue one-time code",
          ),
        ),
        card(
          "Portal links",
          "Buyers can view ledgers, receipts, site updates, loan documents and passes. Partners can register buyers and create marketing kits.",
          d.sites
            .filter((x) => x.published)
            .map((x) =>
              row(x.name, siteUrl(x), link(siteUrl(x), "Open portal ↗")),
            )
            .join("") || nav("Publish a project", 0),
        ) +
          card(
            "Buyer statements",
            "Owner copies of current statements.",
            deals
              .map(([id, label]) =>
                row(label, "Ledger", paper("ledger", "", { deal: id })),
              )
              .join("") || empty,
          ),
      );
    }
    if (tab === 9) {
      body = split(
        card(
          "Create partner kit",
          "Use only public contact details and a logo approved by the partner.",
          form("kit", broker + kitFields("", ""), "Save kit"),
        ),
        card(
          "Co-branded pages",
          "Open the partner page for ten downloadable poster designs. New verified buyers enter the CRM with protection.",
          d.kits
            .map((k) =>
              more(
                k.agency,
                d.sites
                  .filter((x) => x.published)
                  .map((x) => {
                    const url = siteUrl(x) + "?cp=" + k.code;
                    return row(x.name, url, link(url, "Open kit ↗"));
                  })
                  .join("") || "<p>Publish a project first</p>",
              ),
            )
            .join("") || empty,
        ),
      );
    }
    const links = categories
      .map((name, n) =>
        visibleTab(n)
          ? '<button type="button" class="' +
            (n === tab ? "" : "ghost") +
            '" data-tab="' +
            n +
            '">' +
            name +
            "</button>"
          : "",
      )
      .join("");
    return (
      '<div class="opwrap"><div class="opbar"><div><small>PROJECT OPERATIONS</small><h2>' +
      categories[tab] +
      "</h2></div>" +
      btn("Refresh", "nav", "Real Estate ERP", "ghost") +
      '</div><div class="opnav">' +
      links +
      "</div>" +
      body +
      "</div>"
    );
  }
  async function submit(b) {
    if (busy) return;
    busy = true;
    try {
      if (
        [
          "allot",
          "skip",
          "refund",
          "verify",
          "release",
          "payroll",
          "milestone",
          "sanction",
          "reject",
          "advance",
        ].includes(b.op) &&
        !confirm("Confirm this record and its effects?")
      )
        return;
      const firm = s.f.id;
      if (b.op === "checkin" && !b.override) {
        const p = await new Promise((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 15000,
          }),
        );
        Object.assign(b, {
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
          timestamp: p.timestamp,
        });
      }
      const result = await api("erp", { ...b, workspace: firm });
      if (result.download) {
        download(result);
        if (b.op === "quote") await refresh();
        return;
      }
      if (result.qr) return pass(result);
      if (b.op === "parse" || b.op === "review") {
        const f = document.querySelector('[data-erp="vault"]');
        f.reset();
        f.elements.forward.value = "";
        for (const [k, v] of Object.entries(result)) f.elements[k].value = v;
        return msg("Check the extracted details before saving.");
      }
      if (b.op === "access") {
        modal.innerHTML =
          "<h3>One-time code</h3><code>" +
          e(result.code) +
          '</code><p>Expires in five minutes. Send only to the verified recipient.</p><button type="button">Close</button>';
        modal.querySelector("button").onclick = () => modal.close();
        modal.showModal();
        return;
      }
      await refresh();
      msg(result.message || "Record saved");
    } catch (err) {
      msg(err.message);
    } finally {
      busy = false;
    }
  }
  async function scan(el) {
    if (!el.files[0]) return;
    if (!window.jsQR)
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/jsqr.js";
        script.onload = resolve;
        script.onerror = () => reject(Error("Scanner unavailable"));
        document.head.append(script);
      });
    const image = await createImageBitmap(el.files[0]),
      cv = document.createElement("canvas"),
      ratio = Math.min(1, 1400 / Math.max(image.width, image.height));
    cv.width = image.width * ratio;
    cv.height = image.height * ratio;
    const ctx = cv.getContext("2d");
    ctx.drawImage(image, 0, 0, cv.width, cv.height);
    image.close();
    const result = window.jsQR(
      ctx.getImageData(0, 0, cv.width, cv.height).data,
      cv.width,
      cv.height,
    );
    if (!result) throw Error("Could not read QR. Enter the code manually.");
    el.form.elements.passcode.value = result.data;
  }
  return {
    view,
    open,
    nav,
    submit,
    scan,
    e,
    cash,
    when,
    h,
    input,
    number,
    file,
    select,
    form,
    card,
    row,
    action,
    paper,
    more,
    link,
    proof,
    empty,
    plans,
    eoiFields,
    kitFields,
    paymentPlan,
    read,
    download,
    pass,
  };
})();
