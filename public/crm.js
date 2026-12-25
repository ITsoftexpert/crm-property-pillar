const modules = [
  "Pipeline",
  "Inventory",
  "Site visits",
  "Bookings",
  "Payments",
  "Brokers",
];
const modal = document.querySelector("dialog");
const steps = [
  "New",
  "Contacted",
  "Qualified",
  "Visit",
  "Negotiation",
  "Booked",
  "Lost",
];
const editable = steps.filter((x) => x !== "Booked");
let search = "",
  filter = "",
  dragging = null;
function resetView() {
  search = "";
  filter = "";
  modal.close();
}
const rupees = (n) => "₹" + fmt(n / 100);
const stamp = (t) =>
  new Date(t).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const local = (t) =>
  t
    ? new Date(t - new Date(t).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
const lookup = (list, id) => s.crm[list].find((x) => x.id === id) || {};
const titleOf = (list, id) => lookup(list, id).name || "—";
const unitName = (id) => {
  const x = lookup("units", id);
  return titleOf("projects", x.project) + " / " + x.label;
};
const agentName = (id) =>
  s.members.find((m) => m.user === id)?.email || "Former member";
const leadName = (id) => titleOf("leads", id);
const option = (v, t, current) =>
  `<option value="${esc(v)}" ${String(v) === String(current) ? "selected" : ""}>${esc(t)}</option>`;
const choose = (title, n, values, current) =>
  `<label>${title}<select name="${n}" required>${values.map((x) => (Array.isArray(x) ? option(...x, current) : option(x, x, current))).join("")}</select></label>`;
const box = (label, name, v = "", type = "text", required = true) =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(v ?? "")}" ${required ? "required" : ""} maxlength="${name === "note" || name === "feedback" ? 500 : 80}" ${type === "number" ? 'step="0.01" min="0"' : ""}></label>`;
const hidden = (n, v) => `<input type="hidden" name="${n}" value="${esc(v)}">`;
const openBtn = (label, op, id = "", style = "ghost") =>
  btn(label, "open", op + "-" + id, style);
const sum = (list, key) => list.reduce((n, x) => n + x[key], 0);
const active = () => s.crm.deals.filter((d) => !d.closed);
const outstanding = (d) => d.price - d.collected;
function leadIntakeInfo(lead) {
  return (lead.intake_project ? "<p>Project: " + esc(titleOf("projects", lead.intake_project)) + "</p>" : "") +
    (lead.enquiry_count ? "<small>" + lead.enquiry_count + " recorded enquiries</small>" : "");
}
function summaryBar() {
  const deals = active(),
    c = s.crm;
  return (
    '<div class="stats">' +
    [
      [
        "Open leads",
        c.leads.filter((x) => editable.includes(x.stage) && x.stage !== "Lost")
          .length,
      ],
      [
        "Visits scheduled",
        c.tours.filter((t) => t.status === "Scheduled").length,
      ],
      ...(s.owner
        ? [
            ["Bookings", deals.length],
            ["Collected", rupees(sum(deals, "collected"))],
            [
              "Outstanding",
              rupees(sum(deals, "price") - sum(deals, "collected")),
            ],
          ]
        : []),
    ]
      .map(
        ([l, n]) =>
          "<div><small>" + l + "</small><strong>" + n + "</strong></div>",
      )
      .join("") +
    "</div>"
  );
}
function salesPage() {
  const c = s.crm;
  const [sub, buttons, filters] = {
    Pipeline: [
      "Drag cards between stages or use the stage menu. Booked is set by a confirmed sale.",
      openBtn("+ Lead", "lead", "", ""),
      [["mine", "My leads"], ["due", "Follow-up due"], ...steps],
    ],
    Inventory: [
      "Stock refreshes every 5 seconds. Holds expire after 15 minutes.",
      openBtn("+ Project", "project") +
        (s.owner ? openBtn("+ Unit", "unit", "", "") : ""),
      ["Available", "Held", "Booked"],
    ],
    "Site visits": [
      "One-hour slots in your local time zone.",
      openBtn("+ Schedule visit", "visit", "", "") +
        (s.owner && s.calendar?.managed ? '<button type="button" class="ghost" data-calendar-action="state">Refresh Google sync</button>' : ""),
      ["Scheduled", "Completed", "Cancelled", "No-show"],
    ],
    Bookings: [
      "Select a unit in Inventory to confirm a new booking.",
      btn("View inventory →", "nav", "Inventory"),
      ["Outstanding", "Overdue", "Paid", "Cancelled"],
    ],
    Payments: [
      "Manual ledger of receipts and refunds. No funds are transferred.",
      btn("View bookings →", "nav", "Bookings"),
      ["Receipt", "Refund"],
    ],
    Brokers: [
      "Commission is fixed at booking and payable after full collection.",
      s.owner ? openBtn("+ Broker", "broker", "", "") : "",
      ["Active", "Inactive"],
    ],
  }[page];
  return (
    '<div class="sales"><div class="tools"><p>' +
    sub +
    "</p>" +
    (s.access === "Read only" || s.access === "Finance" ? "" : buttons) +
    "</div>" +
    (page === "Pipeline" && s.owner && featureTab("Lead conversion")
      ? '<details><summary>Import leads from CSV</summary><form id="import31"><p>UTF-8 · up to 100 rows. Required columns are name,phone. Optional columns are source,budget (whole INR),last_contact (YYYY-MM-DD in India). Historical contacts enter Contacted. Confirm consent separately in Automations before reactivation.</p><input type="file" accept=".csv,text/csv" required aria-label="Lead CSV"><button>Preview import</button></form></details>'
      : "") +
    (page === "Bookings" || page === "Payments" ? summaryBar() : "") +
    '<div class="tools"><input id="search" type="search" placeholder="Search ' +
    page.toLowerCase() +
    '…" aria-label="Search"><select id="filter" aria-label="Filter">' +
    option("", "All", "") +
    filters
      .map((x) => (Array.isArray(x) ? option(...x) : option(x, x)))
      .join("") +
    '</select><small id="sync"></small></div><div id="results">' +
    results() +
    "</div></div>"
  );
}
function results() {
  const c = s.crm;
  const match = (...v) => v.join(" ").toLowerCase().includes(search);
  const show = (status) => !filter || filter === status;
  const row = (a, b, status, actions = "") =>
    '<article class="line"><div><strong>' +
    esc(a) +
    "</strong><p>" +
    esc(b) +
    "</p></div><em>" +
    esc(status) +
    "</em>" +
    actions +
    "</article>";
  const empty = "<article>No matching records yet.</article>";
  if (page === "Pipeline") {
    const leads = c.leads.filter(
      (x) =>
        match(
          x.name,
          x.phone,
          x.source,
          agentName(x.agent),
          titleOf("brokers", x.broker),
        ) &&
        (filter === "mine"
          ? x.agent === s.u.id
          : filter === "due"
            ? x.follow &&
              x.follow <= Date.now() &&
              !["Lost", "Booked"].includes(x.stage)
            : show(x.stage)),
    );
    return (
      '<div class="board">' +
      steps
        .filter((k) => !steps.includes(filter) || filter === k)
        .map((k) => {
          const list = leads.filter((x) => x.stage === k);
          return `<div class="lane" data-stage="${k}"><h3>${k}<span>${list.length}</span></h3>${list.map((x) => `<article draggable="${k !== "Booked"}" data-lead="${x.id}"><small>${esc(x.source)} · #${x.id}</small>${openBtn(esc(x.name), "update", x.id, "link")}<p>${/^\d{7,15}$/.test(x.phone) ? `<a draggable="false" href="tel:+${x.phone}">${esc(x.phone)}</a> · <a draggable="false" href="https://wa.me/${x.phone}" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>` : "No phone"}<br>${x.budget ? rupees(x.budget) : "Budget pending"}</p><small>${esc(agentName(x.agent))}</small>${x.follow ? '<p class="' + (x.follow <= Date.now() ? "due" : "") + '">Follow up · ' + stamp(x.follow) + "</p>" : ""}${k === "Booked" ? "<em>Confirmed</em>" : '<select aria-label="Lead stage" data-move="' + x.id + '">' + editable.map((v) => option(v, v, k)).join("") + "</select>"}${openBtn("Notes & history", "note", x.id)}${ERP.nav("Cost sheet", 0, x.id)}</article>`).join("") || "<p>Empty stage</p>"}</div>`;
        })
        .join("") +
      "</div>"
    );
  }
  if (page === "Inventory") {
    return (
      c.projects
        .map((p) => {
          const units = c.units.filter((x) => x.project === p.id);
          const cards = units
            .map((x) => {
              const status = x.sale ? "Booked" : x.held ? "Held" : "Available";
              if (
                !match(x.label, x.layout, p.name, leadName(x.held)) ||
                !show(status)
              )
                return "";
              return `<article class="stock ${status}"><em>${status}</em><h3>${esc(x.label)}</h3><small>${esc(x.layout)}</small><h2>${rupees(x.price)}</h2>${x.held ? "<p>" + esc(leadName(x.held)) + " · until " + stamp(x.untilAt) + "</p>" : ""}<div class="tools">${x.sale ? (s.owner ? btn("Booking #" + x.sale, "nav", "Bookings") : "Sold") : (!x.held && s.access !== "Read only" ? openBtn("Hold", "hold", x.id) : s.owner ? openBtn("Release", "release", x.id) : "") + (s.owner ? openBtn("Book", "book", x.id, "") + (!x.held ? openBtn("Price", "price", x.id) : "") : "")}</div></article>`;
            })
            .join("");
          return (
            "<h3>" +
            esc(p.name) +
            " · " +
            units.filter((x) => !x.sale && !x.held).length +
            " available / " +
            units.length +
            '</h3><div class="stockgrid">' +
            (cards || empty) +
            "</div>"
          );
        })
        .join("") || "<article>Create a project, then add its units.</article>"
    );
  }
  if (page === "Site visits")
    return (
      c.tours
        .map((t) => {
          const l = leadName(t.lead),
            pr = titleOf("projects", t.project),
            a = agentName(t.host);
          return show(t.status) && match(l, pr, a)
            ? row(
                l + " · " + pr,
                stamp(t.at) + " · " + a + " " + (t.feedback || ""),
                t.status,
                (t.status === "Scheduled"
                  ? openBtn("Reschedule", "visit", t.id) +
                      openBtn("Outcome", "visitstatus", t.id) +
                      btn("Save calendar file", "calendarfile", t.id, "ghost") +
                      ERP.nav("Gate check-in", 2, t.id)
                  : "") + (s.owner ? WorkspaceCalendar.visit(t) : ""),
              )
            : "";
        })
        .join("") || empty
    );
  if (page === "Bookings")
    return (
      c.deals
        .map((d) => {
          const status = d.closed
            ? "Cancelled"
            : !outstanding(d)
              ? "Paid"
              : d.due < Date.now()
                ? "Overdue"
                : "Outstanding";
          const label =
            "#" + d.id + " · " + leadName(d.lead) + " · " + unitName(d.unit);
          return match(label) && show(status)
            ? row(
                label,
                rupees(d.price) +
                  " · Collected " +
                  rupees(d.collected) +
                  " · " +
                  (d.closed
                    ? "Closed " + date(d.closed)
                    : "Due " + rupees(outstanding(d)) + " by " + date(d.due)),
                status,
                !d.closed && (s.owner || s.access === "Finance") && !d.paidRef
                  ? (outstanding(d)
                      ? openBtn("Receipt", "payment", d.id, "")
                      : "") +
                      (!s.owner
                        ? ""
                        : d.collected
                          ? openBtn("Refund", "refund", d.id)
                          : openBtn("Cancel", "cancel", d.id))
                  : "",
              )
            : "";
        })
        .join("") || empty
    );
  if (page === "Payments")
    return (
      c.receipts
        .map((r) => {
          const d = lookup("deals", r.deal),
            status = r.amount > 0 ? "Receipt" : "Refund",
            label = "#" + r.id + " · " + r.reference + " · " + leadName(d.lead);
          return match(label, r.method, unitName(d.unit)) && show(status)
            ? row(
                label,
                stamp(r.created) +
                  " · " +
                  r.method +
                  " · Booking #" +
                  d.id +
                  " · " +
                  unitName(d.unit),
                status + " " + rupees(r.amount),
                openBtn("View slip", "slip", r.id),
              )
            : "";
        })
        .join("") || empty
    );
  return (
    c.brokers
      .map((b) => {
        const deals = active().filter((d) => d.broker === b.id),
          status = b.active ? "Active" : "Inactive";
        return match(b.name, b.phone) && show(status)
          ? row(
              b.name + " · " + b.phone,
              b.rate / 100 +
                "% · " +
                c.leads.filter((x) => x.broker === b.id).length +
                " leads · " +
                deals.length +
                " sales · " +
                rupees(sum(deals, "commission")) +
                " commission",
              status,
              s.owner ? openBtn("Edit", "editbroker", b.id) : "",
            ) +
              deals
                .map((d) =>
                  row(
                    "Booking #" + d.id + " · " + leadName(d.lead),
                    rupees(d.commission),
                    d.paidRef
                      ? "Paid · " + d.paidRef
                      : outstanding(d)
                        ? "Awaiting collection"
                        : "Earned",
                    s.owner && !d.paidRef && !outstanding(d) && d.commission
                      ? openBtn("Record payout", "payout", d.id)
                      : "",
                  ),
                )
                .join("")
          : "";
      })
      .join("") || empty
  );
}
function openForm(v) {
  const [op, key] = v.split("-"),
    id = Number(key),
    c = s.crm;
  const agents = s.members
    .slice(0, s.f.seats)
    .filter((m) => !["Finance", "Read only"].includes(m.access))
    .map((x) => [x.user, x.email]);
  const projects = c.projects.map((p) => [p.id, p.name]);
  const leads = c.leads
    .filter((x) => !["Booked", "Lost"].includes(x.stage))
    .map((x) => [x.id, x.name + " #" + x.id]);
  const x = lookup("leads", id),
    u = lookup("units", id),
    t = lookup("tours", id),
    d = lookup("deals", id),
    br = lookup("brokers", id);
  let html = "",
    title = "",
    submit = "Save";
  const amount = (label, n, v) => box(label, n, v, "number");
  const buyer = (list = leads, val) => choose("Lead", "lead", list, val);
  const project = (val) => choose("Project", "project", projects, val);
  const dt = (l, n, v) => box(l, n, local(v), "datetime-local");
  const unit = () =>
    hidden("unit", id) +
    "<p>" +
    esc(unitName(id)) +
    " · " +
    rupees(u.price) +
    "</p>";
  if (op === "project") {
    title = "Add project";
    html = box("Project name", "name");
  }
  if (op === "lead" || op === "update") {
    title = id ? "Edit lead" : "New lead";
    html =
      box("Full name", "name", x.name) +
      box("Phone with country code", "phone", x.phone, "tel") +
      box("Lead source", "source", x.source || "Direct") +
      box(
        "Budget in ₹",
        "budget",
        x.budget ? x.budget / 100 : "",
        "number",
        false,
      ) +
      choose(
        "Broker",
        "broker",
        [
          [0, "Direct sale"],
          ...c.brokers
            .filter((b) => b.active || b.id === x.broker)
            .map((b) => [b.id, b.name]),
        ],
        x.broker,
      ) +
      box(
        "Next follow-up",
        "follow",
        local(x.follow),
        "datetime-local",
        false,
      ) +
      (id
        ? hidden("lead", id) +
          hidden("rev", x.rev) +
          (s.owner || s.access === "Sales manager"
            ? choose("Assigned to", "agent", agents, x.agent)
            : "")
        : "<small>Assigned automatically by round robin</small>");
  }
  if (op === "note") {
    title = x.name;
    html =
      hidden("lead", id) +
      box("Add note", "note") +
      leadIntakeInfo(x) +
      '<div class="history">' +
      c.history
        .filter((h) => h.lead === id)
        .map(
          (h) =>
            "<p>" +
            esc(h.detail) +
            "<br><small>" +
            stamp(h.at) +
            " · " +
            esc(h.actor ? agentName(h.actor) : "Automation") +
            "</small></p>",
        )
        .join("") +
      "</div>";
  }
  if (op === "unit") {
    if (!projects.length) return msg("Add a project first.");
    title = "Add unit";
    html =
      project() +
      box("Unit number", "label") +
      box("Layout / area", "layout") +
      amount("List price in ₹", "price");
  }
  if (op === "price") {
    title = "Change list price";
    html = unit() + amount("New price in ₹", "price", u.price / 100);
  }
  if (op === "release") {
    title = "Release hold";
    html = unit() + hidden("untilAt", u.untilAt);
    submit = "Release unit";
  }
  if (op === "hold" || op === "book") {
    if (!leads.length) return msg("Add an open lead first.");
    title = op === "hold" ? "Hold for 15 minutes" : "Confirm booking";
    html =
      unit() +
      buyer(u.held ? leads.filter((a) => a[0] === u.held) : leads) +
      (op === "book"
        ? hidden("price", u.price / 100) +
          dt("Balance due", "due", Date.now() + 30 * 86400000) +
          "<small>Other holds and pending visits for this buyer will be cleared.</small>"
        : "");
    submit = title;
  }
  if (op === "visit") {
    if (!leads.length || !projects.length)
      return msg("Create a project and an open lead first.");
    title = id ? "Reschedule visit" : "Schedule visit";
    html =
      (id
        ? hidden("tour", id) +
          hidden("lead", t.lead) +
          "<p>" +
          esc(leadName(t.lead)) +
          "</p>"
        : buyer()) +
      project(t.project) +
      choose("Host", "host", agents, t.host) +
      dt("Starts at", "at", t.at);
  }
  if (op === "visitstatus") {
    title = "Visit outcome";
    html =
      hidden("tour", id) +
      choose(
        "Status",
        "status",
        t.at > Date.now()
          ? ["Cancelled"]
          : ["Completed", "No-show", "Cancelled"],
      ) +
      box("Feedback", "feedback", "", "text", false);
  }
  if (op === "broker" || op === "editbroker") {
    title = id ? "Edit broker" : "New broker";
    html =
      box("Broker name", "name", br.name) +
      box("Phone", "phone", br.phone, "tel") +
      amount("Commission %", "rate", id ? br.rate / 100 : 2) +
      (id
        ? hidden("broker", id) +
          choose("Active", "active", ["yes", "no"], br.active ? "yes" : "no")
        : "");
  }
  if (["payment", "refund", "cancel", "payout"].includes(op)) {
    title = {
      payment: "Record receipt",
      refund: "Record refund",
      cancel: "Cancel booking",
      payout: "Record broker payout",
    }[op];
    html =
      hidden("deal", id) +
      "<p>Booking #" +
      id +
      " · " +
      esc(leadName(d.lead)) +
      " · " +
      esc(unitName(d.unit)) +
      "</p>";
    if (op !== "cancel")
      html +=
        (op === "payout"
          ? "<strong>" + rupees(d.commission) + "</strong>"
          : amount(
              "Amount in ₹",
              "amount",
              (op === "refund" ? d.collected : outstanding(d)) / 100,
            ) + choose("Method", "method", ["Bank", "UPI", "Cash", "Cheque"])) +
        box("Unique transaction reference", "reference");
    submit = title;
  }
  if (op === "slip") {
    const r = lookup("receipts", id),
      deal = lookup("deals", r.deal);
    title = (r.amount > 0 ? "Receipt" : "Refund") + " #" + id;
    html =
      "<strong>" +
      esc(s.f.name) +
      "</strong><p>" +
      esc(leadName(deal.lead)) +
      " · " +
      esc(unitName(deal.unit)) +
      "</p><h2>" +
      rupees(Math.abs(r.amount)) +
      "</h2><p>" +
      esc(r.method) +
      " · " +
      esc(r.reference) +
      "<br>" +
      stamp(r.created) +
      " · Booking #" +
      deal.id +
      "</p><small>Manual ledger entry</small>";
    submit = "Print";
  }
  modal.innerHTML =
    '<div class="tools"><h3>' +
    esc(title) +
    '</h3><button type="button" class="ghost" aria-label="Close">×</button></div><form data-op="' +
    op +
    '">' +
    html +
    '<div class="error" role="alert"></div><button>' +
    submit +
    "</button></form>";
  modal.querySelector("[aria-label=Close]").onclick = () => modal.close();
  modal.showModal();
}
async function saveCrm(data) {
  if (busy) return;
  busy = true;
  try {
    for (const k of ["at", "due", "follow"])
      if (data[k]) data[k] = new Date(data[k]).getTime();
    if (data.broker === "0") data.broker = "";
    await api("crm", { ...data, workspace: s.f.id });
    modal.close();
    await refresh();
    msg("Changes saved");
  } catch (e) {
    if (modal.open) modal.querySelector(".error").textContent = e.message;
    else {
      msg(e.message);
      if (s) await refresh();
    }
  } finally {
    busy = false;
  }
}
modal.onsubmit = (e) => {
  e.preventDefault();
  const op = e.target.dataset.op;
  if (op === "slip") return window.print();
  saveCrm({ op, ...Object.fromEntries(new FormData(e.target)) });
};
function moveLead(id, k) {
  const x = lookup("leads", Number(id));
  if (k === x.stage) return;
  if (k === "Booked") return msg("Book a unit from Inventory.");
  if (
    k === "Lost" &&
    !confirm("Mark lost and cancel pending visits and holds?")
  )
    return draw();
  saveCrm({ op: "stage", lead: x.id, rev: x.rev, stage: k });
}
function draw() {
  const el = document.querySelector("#results");
  if (el) el.innerHTML = results();
}
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    search = e.target.value.toLowerCase();
    draw();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "filter") {
    filter = e.target.value;
    draw();
  }
  if (e.target.dataset.move) moveLead(e.target.dataset.move, e.target.value);
});
document.addEventListener("dragstart", (e) => {
  dragging = e.target.closest("[data-lead]")?.dataset.lead;
  if (dragging) e.dataTransfer.setData("text/plain", dragging);
});
document.addEventListener("dragover", (e) => {
  if (dragging && e.target.closest(".lane")) e.preventDefault();
});
document.addEventListener("dragend", () => (dragging = null));
document.addEventListener("drop", (e) => {
  const lane = e.target.closest(".lane");
  if (lane && dragging) {
    e.preventDefault();
    moveLead(dragging, lane.dataset.stage);
  }
  dragging = null;
});
let polling = false;
setInterval(async () => {
  if (document.hidden || page !== "Inventory" || !s?.crm || busy || polling)
    return;
  const current = s;
  polling = true;
  try {
    const { units } = await api("crm", { op: "stock", workspace: s.f.id });
    if (current !== s || busy) return;
    if (JSON.stringify(units) !== JSON.stringify(s.crm.units)) {
      if (!modal.open) await refresh();
      else {
        s.crm.units = units;
        draw();
      }
    }
    const sync = document.querySelector("#sync");
    if (sync) sync.textContent = "Synced " + new Date().toLocaleTimeString();
  } catch (e) {
    const sync = document.querySelector("#sync");
    if (sync) sync.textContent = "Stock stale · " + e.message;
  } finally {
    polling = false;
  }
}, 5000);
function calendarFile(id) {
  const t = s.crm.tours.find(
    (t) => t.id === Number(id) && t.status === "Scheduled",
  );
  if (!t) throw Error("Refresh the visit list.");
  const utc = (at) =>
    new Date(at)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d+Z$/, "Z");
  const text = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pillar//CRM//EN",
    "BEGIN:VEVENT",
    "UID:" + s.u.firm + "-" + t.id + "@pillar.invalid",
    "DTSTAMP:" + utc(Date.now()),
    "DTSTART:" + utc(t.at),
    "DTEND:" + utc(t.at + 3600000),
    "SUMMARY:Site visit - project " + t.project + " - visit " + t.id,
    "CLASS:PRIVATE",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([text], { type: "text/calendar;charset=utf-8" }),
  );
  link.download = "visit-" + t.id + ".ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
