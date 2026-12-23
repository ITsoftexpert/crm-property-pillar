let ownerView;
function resetOwner() {
  ownerView = {
    tab: "Briefing",
    chat: [],
    firm: null,
    report: null,
    trend: "cash",
    index: 29,
  };
}
resetOwner();
const biRequest = (body) => api("bi", { workspace: s.f.id, ...body });
async function loadOwner() {
  const data = await biRequest({ op: "report" });
  ownerView.firm = s.f.id;
  ownerView.report = data;
}
const biButton = (title, action, key = "", css = "ghost") =>
  `<button type="button" class="${css}" data-bi="${action}" data-param="${esc(key)}">${esc(title)}</button>`;
const biPercent = (x) => (x == null ? "—" : x + "%");
const biDate = (x) =>
  new Date(x).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const biTabs = [
  "Briefing",
  "Forecast",
  "Projects",
  "Team",
  "Marketing",
  "Costs",
];
function biTable(head, rows) {
  if (!rows.length) return "<p>No matching records yet.</p>";
  return (
    '<div class="biScroll"><table><thead><tr>' +
    head.map((h) => "<th>" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((c) => "<td>" + esc(c) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
function biMetrics(rows) {
  return (
    '<div class="biMetrics">' +
    rows
      .map(
        ([title, value, caption]) =>
          "<article><small>" +
          esc(title) +
          "</small><strong>" +
          esc(value) +
          "</strong><span>" +
          esc(caption) +
          "</span></article>",
      )
      .join("") +
    "</div>"
  );
}
function biTitle(title, detail, actions = "") {
  return (
    '<div class="biTitle"><div><h3>' +
    esc(title) +
    "</h3><p>" +
    esc(detail) +
    "</p></div>" +
    actions +
    "</div>"
  );
}
function ownerPanel() {
  const d = ownerView.report;
  if (!s.owner || !d || s.f.id !== ownerView.firm) return "";
  const tab = ownerView.tab;
  const header =
    '<div class="binav">' +
    biTabs
      .map((k) =>
        biButton(
          k === "Team" ? "Sales team" : k,
          "tab",
          k,
          tab === k ? "biOn" : "ghost",
        ),
      )
      .join("") +
    "<div></div>" +
    biButton("↻ Refresh", "refresh") +
    biButton("+ Add cost", "add", "", "") +
    "</div>";
  const panel = {
    Briefing: briefPage,
    Forecast: forecastPage,
    Projects: projectPage,
    Team: teamPage,
    Marketing: marketPage,
    Costs: costPage,
  }[tab];
  return (
    '<div class="business">' +
    header +
    panel(d) +
    assistantHTML() +
    btn("Manage AI workforce →", "nav", "Workforce", "ghost") +
    "<footer>Owner only · INR · IST · Updated " +
    esc(stamp(d.at)) +
    " · " +
    biButton("How figures work", "definitions") +
    "</footer></div>"
  );
}
function chart(d) {
  const k = ownerView.trend,
    days = d.days.slice(-14),
    values = days.map((x) => x[k]),
    min = Math.min(...values, 0),
    max = Math.max(...values, 0) || 1;
  const y = (v) => Math.round(155 - ((v - min) / (max - min)) * 128);
  const points = values.map((v, i) => 19 + i * 39 + "," + y(v)).join(" ");
  const display = (v) => (k === "leads" ? String(v) : rupees(v));
  const idx = ownerView.index >= 16 ? ownerView.index - 16 : 13;
  const title =
    k === "cash"
      ? "Net collections"
      : k === "net"
        ? "Net bookings"
        : "New leads";
  return (
    '<article class="biChart">' +
    biTitle(
      title,
      "Last 14 days · " + display(values.reduce((a, b) => a + b, 0)) + " total",
      '<select id="biTrend" aria-label="Trend">' +
        [
          ["cash", "Collections"],
          ["net", "Booking value"],
          ["leads", "Leads"],
        ]
          .map(([v, l]) => option(v, l, k))
          .join("") +
        "</select>",
    ) +
    `<svg class="art trendGraph" viewBox="0 0 545 186" role="img" aria-label="${title} in the last 14 days">
 <defs><linearGradient id="trendShade" x2="0" y2="1"><stop stop-color="#25aa93" stop-opacity=".30"/><stop offset="1" stop-color="#25aa93" stop-opacity=".02"/></linearGradient></defs>
 ${[27, 59, 91, 123, 155].map((v) => '<path d="M15 ' + v + 'H530" stroke="#dce6ea" stroke-dasharray="4 5"/>').join("")}
 <polygon points="19,${y(0)} ${points} 526,${y(0)}" fill="url(#trendShade)"/>
 <polyline points="${points}" fill="none" stroke="#0c8a78" stroke-width="3" stroke-linejoin="round"/>
 ${days.map((x, i) => `<g data-bi="day" data-param="${16 + i}" tabindex="0" role="button" aria-label="${x.date} ${display(x[k])}"><title>${x.date} · ${display(x[k])}</title><circle cx="${19 + i * 39}" cy="${y(x[k])}" r="${i === idx ? 6 : 3.5}" fill="${i === idx ? "#0c8a78" : "#fff"}" stroke="#0c8a78" stroke-width="2"/><text x="${19 + i * 39}" y="179" text-anchor="middle" font-size="12" fill="#587083">${x.date.slice(8)}</text><rect x="${i * 39}" width="38" height="184" fill="transparent"/></g>`).join("")}</svg>` +
    "<small>" +
    days[idx].date +
    " · " +
    display(values[idx]) +
    "</small></article>"
  );
}
function briefPage(d) {
  const t = d.totals,
    day = d.days[ownerView.index],
    f = d.forecast;
  return (
    '<article class="briefHero"><div class="biTitle"><div><small>DAILY BUSINESS SUMMARY</small><h2>' +
    esc(s.f.name) +
    '</h2></div><select id="biDay" aria-label="Summary date">' +
    d.days
      .map((x, i) =>
        option(i, i === 29 ? "Today · " + x.date : x.date, ownerView.index),
      )
      .reverse()
      .join("") +
    "</select></div><p>" +
    esc(day.brief) +
    '</p><div class="briefLinks">' +
    biButton("Daily archive", "archive") +
    biButton("Export 30 days ↓", "export") +
    "</div></article>" +
    biMetrics([
      ["Active bookings", rupees(t.booked), t.bookings + " units · all time"],
      ["Net collections", rupees(t.cash), rupees(t.refunds) + " refunded"],
      ["Outstanding", rupees(t.balance), rupees(t.overdue) + " overdue"],
      ["30-day estimate", rupees(f.base), "New booking value"],
    ]) +
    '<div class="biPair">' +
    chart(d) +
    '<article class="biAttention"><h3>Needs attention</h3>' +
    (d.alerts.map((x) => biButton(x.text + " →", "tab", x.tab)).join("") ||
      "<p>No current exceptions.</p>") +
    "</article></div>"
  );
}
function forecastPage(d) {
  const f = d.forecast;
  return (
    biMetrics([
      ["30-day downside", rupees(f.low), "75% of stage weights"],
      ["Base estimate", rupees(f.base), "Weighted booking value"],
      ["30-day upside", rupees(f.high), "125% of stage weights"],
      ["Payments due", rupees(f.due), "Separate from new sales"],
    ]) +
    "<article><h3>Forecast vs actual</h3><p>First report per day compared with new bookings still open at the end of its next 30 days.</p>" +
    (f.history.length
      ? biTable(
          ["As of", "Expected", "Actual", "Difference"],
          f.history.map((r) => [
            stamp(r.at),
            rupees(r.predicted),
            rupees(r.actual),
            rupees(r.error),
          ]),
        )
      : "<p>Results appear once a saved forecast is 30 days old.</p>") +
    "</article>" +
    "<article>" +
    biTitle(
      "Sales pipeline · next 30 days",
      "Editable assumptions. Only open leads with a budget contribute to the estimate.",
      biButton("Edit weights", "weights"),
    ) +
    biTable(
      [
        "Stage",
        "Leads",
        "Missing budget",
        "Budget",
        "Close weight",
        "Weighted value",
      ],
      f.stages.map((x) => [
        x.name,
        x.count,
        x.missing,
        rupees(x.budget),
        biPercent(x.weight),
        rupees(x.expected),
      ]),
    ) +
    "<p>Weighted demand " +
    rupees(f.raw) +
    " · Unsold inventory " +
    rupees(f.capacity) +
    ". Each estimate is capped by inventory value, including temporary holds. No project matching or historical calibration.</p></article>" +
    "<article>" +
    biTitle(
      "Contracted collections",
      "Unpaid balances due in the next 30 days, excluding amounts already overdue.",
    ) +
    biTable(
      ["Window", "Due"],
      f.buckets.map((x) => ["Days " + x.from + "–" + x.to, rupees(x.due)]),
    ) +
    "</article>" +
    "<article>" +
    biTitle("Overdue balances", "Largest unpaid amounts first.") +
    biTable(
      ["Booking", "Project", "Unit", "Due date", "Overdue"],
      d.overdue.map((x) => [
        "#" + x.id,
        x.project,
        x.unit,
        biDate(x.due),
        rupees(x.amount),
      ]),
    ) +
    "</article>"
  );
}
function projectPage(d) {
  return (
    "<article>" +
    biTitle(
      "Project profitability",
      "Cumulative active sales less unit costs, broker commissions, recorded overhead and marketing. Excludes unentered costs and taxes.",
    ) +
    biTable(
      [
        "Project",
        "Sold / units",
        "Booked",
        "Collected",
        "Estimated result",
        "Margin",
      ],
      d.projects.map((x) => [
        x.name,
        x.sales + " / " + x.units,
        rupees(x.booked),
        rupees(x.collected),
        x.profit == null ? x.missing + " costs missing" : rupees(x.profit),
        biPercent(x.margin),
      ]),
    ) +
    "</article>" +
    d.projects
      .map(
        (p) =>
          "<article>" +
          biTitle(
            p.name,
            "#" +
              p.id +
              " · " +
              p.held +
              " units on hold · " +
              rupees(p.booked - p.collected) +
              " outstanding",
            biButton("+ Cost", "add", p.id),
          ) +
          biTable(
            ["Sold unit costs", "Commissions", "Overhead", "Marketing"],
            [
              [
                rupees(p.direct),
                rupees(p.commission),
                rupees(p.overhead),
                rupees(p.spend),
              ],
            ],
          ) +
          (p.missing
            ? "<p>Add cost basis for " +
              p.missing +
              " sold units to calculate the result.</p>"
            : "") +
          "</article>",
      )
      .join("")
  );
}
function teamPage(d) {
  const t = d.totals;
  return (
    biMetrics([
      ["Open leads", t.open, "Current assignments"],
      ["Hot leads", t.hot, "AI score ≥ 65"],
      ["Upcoming visits", t.upcoming, t.completed + " completed"],
      ["Follow-ups overdue", t.late, "Open leads"],
    ]) +
    "<article>" +
    biTitle(
      "Sales performance",
      "Cumulative results by booking-time assignee. Completed visits belong to the host.",
    ) +
    biTable(
      ["Salesperson", "Bookings", "Value", "Collected", "Visits"],
      d.team.map((x) => [
        x.name,
        x.sales,
        rupees(x.booked),
        rupees(x.collected),
        x.completed,
      ]),
    ) +
    (d.legacy
      ? "<p>" +
        d.legacy +
        " earlier sales use the agent and source recorded at Phase 16 migration.</p>"
      : "") +
    "</article>" +
    "<article>" +
    biTitle(
      "Current lead ownership",
      "Conversion is the share of currently assigned leads in Booked stage.",
    ) +
    biTable(
      ["Team member", "Assigned", "Booked", "Conversion", "Follow-ups due"],
      d.team.map((x) => [
        x.name,
        x.assigned,
        x.won,
        biPercent(
          x.assigned ? Math.round((x.won / x.assigned) * 1000) / 10 : null,
        ),
        x.late,
      ]),
    ) +
    "</article>"
  );
}
function marketPage(d) {
  const rows = d.marketing;
  const spend = rows.reduce((total, m) => total + m.spend, 0);
  return (
    "<article>" +
    biTitle(
      "Marketing ROI",
      "All-time channel spend · " + rupees(spend) + " recorded manually",
      biButton("+ Add spend", "spend"),
    ) +
    biTable(
      [
        "Source",
        "Spend",
        "Leads",
        "CPL",
        "Sales",
        "Booked",
        "ROAS",
        "Contribution ROI",
      ],
      rows.map((m) => [
        m.name,
        rupees(m.spend),
        m.leads,
        m.cpl === null ? "—" : rupees(m.cpl),
        m.sales,
        rupees(m.booked),
        m.roas === null ? "—" : m.roas + "×",
        !m.spend ? "No spend" : m.missing ? "Missing costs" : biPercent(m.roi),
      ]),
    ) +
    "<p>ROI uses active booking value less sold unit costs, broker commissions and channel spend, divided by channel spend. Shared overhead is excluded. ROAS uses booking value divided by spend.</p></article>" +
    "<article>" +
    biTitle(
      "Attribution",
      "Lead counts use current CRM source. Sales use source at booking. Repeat ad forms do not create extra conversion credit.",
    ) +
    biTable(
      ["Network", "Ad / campaign", "Lead", "Captured"],
      s.automation.ads.map((x) => [
        x.network,
        x.campaign || "—",
        leadName(x.lead),
        biDate(x.at),
      ]),
    ) +
    "<p>Latest 50 ad events. Cost and ROI are grouped by source, not individual campaign.</p></article>"
  );
}
function costPage(d) {
  return (
    "<article>" +
    biTitle(
      "Cost register",
      "Unit cost applies only after booking. Void an incorrect entry before adding its replacement.",
    ) +
    (d.costs
      .map(
        (c) =>
          '<div class="row"><div><strong>' +
          esc(c.reference) +
          " · " +
          rupees(c.amount) +
          "</strong><p>" +
          esc(titleOf("projects", c.project)) +
          " · " +
          c.kind +
          " · " +
          esc(c.channel || lookup("units", c.unit).label || "General") +
          " · " +
          biDate(c.recorded) +
          "</p></div>" +
          (c.voided
            ? "<small>Voided</small>"
            : biButton("Void", "void", c.id)) +
          "</div>",
      )
      .join("") ||
      "<p>No entries yet. Add unit costs, project overhead and channel spend here.</p>") +
    "</article>"
  );
}
function explorer39() {
  const pick = (name, values) =>
    choose(
      name,
      name,
      values.split(" ").map((v) => [v, v]),
    );
  return (
    '<details><summary>Explore CRM data · filters and comparisons</summary><p>Use the AI planner with a private model or choose fields directly. Comparisons use calendar periods in India. Conversion uses the current booking status of leads created in the period.</p><form id="plan39"><input required maxlength="500" name="question" placeholder="Compare collections by project and source this month"><button>Plan with AI</button></form><form id="fields39">' +
    pick(
      "metric",
      "leads conversion bookings sales collections dues visits noshow stock budget",
    ) +
    pick(
      "group",
      "all project source agent stage month layout status method broker",
    ) +
    pick(
      "split",
      "all project source agent stage month layout status method broker",
    ) +
    pick("aggregate", "sum average min max count") +
    pick(
      "period",
      "all today week month lastMonth quarter year 30days 90days",
    ) +
    pick(
      "filter",
      "all project agent source broker layout method stage status month",
    ) +
    '<input name="value" maxlength="100" placeholder="Exact filter value">' +
    pick("order", "highest lowest") +
    '<label>Rows <input name="limit" type="number" value="10" min="1" max="30"></label><label><input type="checkbox" name="compare"> Compare previous period</label><button>Run report</button></form></details>'
  );
}
document.addEventListener("submit", async (ev) => {
  if (!["plan39", "fields39"].includes(ev.target.id)) return;
  ev.preventDefault();
  const el = ev.target,
    plan = Object.fromEntries(new FormData(el)),
    workspace = s.f.id;
  const q = plan.question || "Custom report";
  plan.limit = Number(plan.limit);
  plan.compare = !!plan.compare;
  const btn = el.querySelector("button");
  btn.disabled = true;
  try {
    const result = await biRequest(
      el.id === "plan39"
        ? { op: "explore", text: q }
        : { op: "aggregate", text: q, plan },
    );
    if (s?.f?.id !== workspace || !el.isConnected) return;
    ownerView.chat.unshift({ ...result, q });
    ownerView.chat.length = Math.min(ownerView.chat.length, 5);
    render();
    const form = document.querySelector("#fields39");
    form.closest("details").open = true;
    for (const [key, v] of Object.entries(result.plan || plan)) {
      const field = form.elements.namedItem(key);
      if (field) {
        if (key === "compare") field.checked = v;
        else field.value = v;
      }
    }
    document.querySelector("#biReply").scrollIntoView({ block: "nearest" });
  } catch (e) {
    msg(e.message);
  } finally {
    btn.disabled = false;
  }
});
function assistantHTML() {
  const prompts = [
    "Workforce status",
    "Run all agents",
    "Aaj ki summary",
    "What is overdue?",
    "30 day forecast",
    "Marketing ROI",
    "Top sales agent",
    "Project profit",
    "Last 7 days summary",
  ];
  return (
    '<article class="ceo"><div class="biTitle"><div><small>ASK YOUR CRM</small><h3>AI CEO Assistant</h3></div><em>Agent commands require confirmation</em></div><form id="biAsk"><input type="text" name="query" autocomplete="off" maxlength="500" required aria-label="Ask the CEO Assistant" placeholder="Ask about collections, leads or profit…"><button>Ask →</button></form><div class="biPrompts">' +
    '<label>Voice question or instruction<input type="file" id="ownerVoice" accept="audio/*" capture="user"></label><small>Review before submitting. Try payments by project, outstanding by agent, or lead 12 ka 30 minute baad follow up.</small>' +
    prompts.map((q) => biButton(q, "prompt", q)).join("") +
    "</div>" +
    explorer39() +
    '<div id="biReply">' +
    ownerView.chat
      .map(
        (x) =>
          '<div class="biAnswer"><strong>' +
          esc(x.q) +
          "</strong><p>" +
          esc(x.result) +
          "</p><small>" +
          esc(x.engine) +
          " · " +
          esc(stamp(x.at)) +
          "</small></div>",
      )
      .join("") +
    "</div></article>"
  );
}
function biModal(title, content, label, onSave) {
  modal.innerHTML =
    '<div class="tools"><h3>' +
    esc(title) +
    "</h3>" +
    biButton("×", "close") +
    "</div><form>" +
    content +
    '<div class="error" role="alert"></div>' +
    (label ? "<button>" + label + "</button>" : "") +
    "</form>";
  modal.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    biBusy(async () => {
      const data = await onSave(Object.fromEntries(new FormData(e.target)));
      modal.close();
      ownerView.report = data;
      render();
      msg("Report updated");
    });
  };
  modal.showModal();
}
async function biBusy(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    if (modal.open) modal.querySelector(".error").textContent = e.message;
    else msg(e.message);
  } finally {
    busy = false;
    const button = document.querySelector("#biAsk button");
    if (button) button.textContent = "Ask →";
  }
}
async function askOwner(text) {
  const q = text
    .trim()
    .replace(/[०-९]/g, (n) => String(n.charCodeAt(0) - 2406))
    .replace(/^लीड नंबर|^लीड|^ਲੀਡ/i, "lead")
    .replace(
      /^(?:remind me to call|schedule follow up for) lead (\d+) in (\d+) (minutes?|hours?|days?)$/i,
      "remind lead $1 in $2 $3",
    )
    .replace(
      /^lead (\d+) (\d+) (ਮਿੰਟ|ਘੰਟੇ|ਦਿਨ) ਬਾਅਦ ਯਾਦ ਕਰਾਓ$/,
      (_, id, n, k) =>
        "remind lead " +
        id +
        " in " +
        n +
        " " +
        (k === "ਮਿੰਟ" ? "minutes" : k === "ਘੰਟੇ" ? "hours" : "days"),
    )
    .replace(
      /^lead (\d+) (?:nu|ਨੂੰ) (?:ਏਜੰਟ|agent) (\d+) (?:ਨੂੰ ਦਿਓ|nu deo)$/i,
      "assign lead $1 to agent $2",
    )
    .replace(/^lead (\d+) (?:ਤੇ ਨੋਟ|te note) (.+)$/i, "note lead $1 $2")
    .replace(
      /^(?:lead)\s*#?(\d+)\s+(?:ko |को )?(?:agent|rep|एजेंट)\s*#?(\d+) (?:ko |को )?(?:assign karo|सौंपो|असाइन करो)$/i,
      "assign lead $1 to agent $2",
    )
    .replace(
      /^lead\s*#?(\d+) (?:ko |को )?(contacted|qualified|negotiation) (?:karo|करो)$/i,
      "move lead $1 to $2",
    )
    .replace(
      /^lead\s*#?(\d+) (?:par |पर )?(?:note|नोट) (.+)$/i,
      "note lead $1 $2",
    )
    .replace(
      /^lead\s*#?(\d+) (?:ka |का )?(\d+) (minute|मिनट|ghante|घंटे|din|दिन) (?:baad|बाद) (?:follow up|याद दिलाओ|reminder lagao)$/i,
      (_, id, n, k) =>
        "remind lead " +
        id +
        " in " +
        n +
        " " +
        (/ghante|घंटे/i.test(k)
          ? "hours"
          : /din|दिन/i.test(k)
            ? "days"
            : "minutes"),
    );
  if (!q) return;
  document.querySelector("#biAsk button").textContent = "Checking…";
  const command = q
    .replace(/[.!?]+$/, "")
    .match(
      /^(?:follow[ -]?up|remind)\s+lead\s*#?(\d+)\s+(?:in|after)\s+(\d+)\s*(minutes?|mins?|hours?|days?)$/i,
    );
  const assign = q.match(
    /^assign lead\s*#?(\d+) to (?:rep|agent)\s*#?(\d+)[.!]?$/i,
  );
  const move = q.match(
    /^move lead\s*#?(\d+) to (contacted|qualified|negotiation)[.!]?$/i,
  );
  const note = q.match(/^note lead\s*#?(\d+)\s+(.+)$/i);
  const matched = command || assign || move || note;
  if (matched) {
    const lead = s.crm.leads.find((x) => x.id === Number(matched[1]));
    if (!lead) throw Error("Unknown lead in this workspace.");
    const b = { lead: lead.id, workspace: s.f.id, rev: lead.rev };
    if (command) {
      b.op = "reminder";
      b.minutes =
        Number(command[2]) *
        (/^hour/i.test(command[3]) ? 60 : /^day/i.test(command[3]) ? 1440 : 1);
    }
    if (assign) {
      b.op = "reassign";
      b.agent = Number(assign[2]);
    }
    if (move) {
      b.op = "stage";
      b.stage = steps.find((x) => x.toLowerCase() === move[2].toLowerCase());
    }
    if (note) {
      b.op = "note";
      b.note = note[2];
    }
    return biModal(
      "Confirm CRM change",
      "<p>" +
        esc(s.f.name) +
        " · " +
        esc(lead.name) +
        " #" +
        lead.id +
        "</p><strong>" +
        esc(q) +
        "</strong><p>" +
        (assign
          ? "New rep · " + esc(agentName(b.agent))
          : command && lead.follow
            ? "Replaces " + esc(stamp(lead.follow))
            : move
              ? "Stage changes can trigger published workflows."
              : "Check the lead and instruction before saving.") +
        "</p>",
      "Confirm change",
      async () => {
        if (s.f.id !== b.workspace) throw Error("Workspace changed.");
        await api("crm", b);
        await refresh();
        return ownerView.report;
      },
    );
  }
  if (await proposeCrewChange(q)) return;
  const answer = await biRequest({ op: "ask", text: q });
  ownerView.chat.unshift({ ...answer, q });
  ownerView.chat.length = Math.min(ownerView.chat.length, 5);
  await loadOwner();
  render();
  document.querySelector("#biReply").scrollIntoView({ block: "nearest" });
}
function unitChoices(project) {
  const el = modal.querySelector("#unitCost");
  el.innerHTML = choose(
    "Unit",
    "unit",
    s.crm.units
      .filter((x) => x.project === Number(project))
      .map((x) => [x.id, x.label]),
  );
  if (!el.querySelector("option"))
    el.innerHTML = "<small>No units for this project.</small>";
}
function costFields() {
  const kind = modal.querySelector("select[name=kind]").value;
  const part = modal.querySelector("#costExtras");
  part.innerHTML =
    kind === "Marketing"
      ? box("Lead source, e.g. Meta or Google", "channel")
      : kind === "Unit"
        ? '<div id="unitCost"></div>'
        : "";
  if (kind === "Unit")
    unitChoices(modal.querySelector("select[name=project]").value);
}
function biAction(action, key) {
  const d = ownerView.report;
  if (action === "tab") {
    ownerView.tab = key;
    render();
    return;
  }
  if (action === "refresh") return refresh();
  if (action === "close") return modal.close();
  if (action === "prompt") return askOwner(key);
  if (action === "day") {
    ownerView.index = Number(key);
    render();
    return;
  }
  if (action === "export") {
    const keys = [
      "date",
      "leads",
      "visits",
      "completed",
      "sales",
      "cancelled",
      "booked",
      "reversed",
      "net",
      "receipts",
      "refunds",
      "cash",
    ];
    const csv = [
      keys.map((k, i) => (i >= 6 ? k + "_INR" : k)).join(","),
      ...d.days.map((day) =>
        keys
          .map((k, i) => (i >= 6 ? (day[k] / 100).toFixed(2) : day[k]))
          .join(","),
      ),
    ].join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = "Pillar-daily-" + d.days.at(-1).date + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 3000);
    return;
  }
  if (action === "archive")
    return biModal(
      "Daily archive",
      d.briefs.map((x) => "<p>" + esc(x.brief) + "</p>").join("") ||
        "<p>Yesterday’s brief will appear after your first IST midnight. Use the date selector for reconstructed activity.</p>",
    );
  if (action === "definitions")
    return biModal(
      "Reading the dashboard",
      "<p>All-time values use active bookings. Collections subtract refunds. Daily booking change subtracts cancellations on the day of cancellation. Visits use slot dates and latest statuses.</p><p>Forecast values are scenarios using lead budgets. Project estimates depend on recorded costs. These figures do not represent accounting revenue or audited profits.</p><p>Owner questions use current CRM records and local intent routing. Answers show scope and time. No data is sent to external assistants.</p>",
    );
  if (action === "weights")
    return biModal(
      "30-day close assumptions",
      Object.entries(d.weights)
        .map(([k, v]) => box(k + " %", k, v, "number"))
        .join("") +
        "<small>Initial assumptions are 5%, 10%, 25%, 40% and 60%. Each represents the chance of closing within 30 days.</small>",
      "Update forecast",
      (data) =>
        biRequest({
          op: "weights",
          weights: Object.fromEntries(
            Object.entries(data).map(([k, v]) => [k, Number(v)]),
          ),
        }),
    );
  if (action === "void")
    return biModal(
      "Void cost entry",
      "<p>Remove this amount from current calculations? The original record stays in the cost register.</p>",
      "Void entry",
      () => biRequest({ op: "void", id: Number(key) }),
    );
  if (action === "add" || action === "spend") {
    if (!d.projects.length) return msg("Create a project in Inventory first.");
    biModal(
      "Record cost",
      choose(
        "Project",
        "project",
        d.projects.map((p) => [p.id, p.name]),
        Number(key),
      ) +
        choose(
          "Cost type",
          "kind",
          ["Unit", "Overhead", "Marketing"],
          action === "spend" ? "Marketing" : "Unit",
        ) +
        '<div id="costExtras"></div>' +
        box("Amount in ₹", "amount", "", "number") +
        box("Unique reference", "reference"),
      "Save cost",
      (data) => biRequest({ ...data, op: "cost" }),
    );
    costFields();
  }
}
document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-bi]");
  if (target) biBusy(() => biAction(target.dataset.bi, target.dataset.param));
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset.bi === "day")
    biAction("day", e.target.dataset.param);
});
document.addEventListener("change", (e) => {
  if (page !== "Command Center" || busy) return;
  const el = e.target;
  if (el.id === "ownerVoice" && el.files[0])
    return biBusy(async () => {
      const workspace = s.f.id;
      const text = await readMedia(el.files[0], "voice");
      if (text.length > 500) throw Error("Use a shorter voice instruction.");
      if (workspace === s.f.id && document.querySelector("#biAsk")) {
        document.querySelector("#biAsk input").value = text;
        msg("Review the transcript, then press Ask.");
      }
      el.value = "";
    });
  if (el.id === "biTrend") {
    ownerView.trend = el.value;
    render();
  }
  if (el.id === "biDay") {
    ownerView.index = Number(el.value);
    render();
  }
  if (modal.open && ["kind", "project"].includes(el.name)) costFields();
});
