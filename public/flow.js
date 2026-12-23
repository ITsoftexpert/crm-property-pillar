let wire = null,
  designer = null,
  flowTab = "Workflows",
  dragStep = null;
const flowReset = () => {
  wire = null;
  designer = null;
  flowTab = "Workflows";
  dragStep = null;
};
const flowLabels = {
  ReminderDue: "Follow-up due (past 24h)",
  BookingConfirmed: "Booking confirmed",
  PaymentReceived: "Payment received",
  CallMissed: "Missed voice call",
  CallCompleted: "Call exceeded 45 seconds",
  AdvisorNeeded: "Voice advisor requested",
  RecordingAnalyzed: "Recording analyzed",
  DocumentReceived: "WhatsApp file for review",
  Lead: "New CRM lead",
  Meta: "Meta Lead Ads",
  Google: "Google Ads form",
  Stage: "Stage changed",
  Hot: "Score reaches 65",
  Visit: "Visit scheduled",
  Manual: "Manual campaign",
  QuoteReady: "Cost sheet created",
  VisitFeedback: "Verified visit feedback",
  DemandIssued: "CLP demand issued",
  PaymentReminder: "CLP reminder due",
  EOIVerified: "EOI token verified",
  LoanChecklist: "Loan checklist created",
  LoanOverdue: "Loan documents overdue",
};
const flowKinds = {
  Trigger: ["#185d71", "M5 12l7-10v8h7L10 22v-9H5Z"],
  Branch: ["#9060bd", "M12 21V12M12 12L5 5M12 12L19 5M5 10V5H10M14 5H19V10"],
  Delay: ["#bd7729", "M12 3a9 9 0 1 0 .01 0M12 7v5l4 2"],
  WhatsApp: ["#138766", "M5 18a9 9 0 1 1 4 2L3 21Z M8 8q0 7 8 8"],
  Email: ["#376acd", "M2 5h20v14H2z M2 5l10 8L22 5"],
  SMS: ["#7654bc", "M3 4h18v13H9l-6 4z M7 9h10 M7 13h6"],
  FollowUp: ["#17716a", "M3 5h18v15H3z M8 2v6m8-6v6 M3 10h18"],
  Assign: [
    "#365eb0",
    "M9 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8 M2 21v-3q7-8 14 0v3 M19 6v8m-4-4h8",
  ],
  Approval: ["#9248ad", "M4 3h16v18H4z M7 12l4 4 6-8"],
  Task: ["#c35661", "M4 3h16v18H4z M8 11l3 3 5-6"],
};
const actionNames = {
  Branch: "Condition",
  Delay: "Wait",
  FollowUp: "Follow-up",
  Assign: "Assign rep",
  Approval: "Owner approval",
  Task: "CRM note",
  WhatsApp: "WhatsApp",
  Email: "Email",
  SMS: "SMS",
};
const wfBtn = (title, op, value = "", css = "ghost") =>
  `<button type="button" data-wf="${op}" data-key="${esc(value)}" class="${css}">${title}</button>`;
const wfIcon = (type) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path stroke="' +
  flowKinds[type][0] +
  '" d="' +
  flowKinds[type][1] +
  '"/></svg>';
const flowTemplates = {
  Meta: "Meta lead nurture",
  Google: "Google Ads welcome",
  Visit: "Visit reminder",
  Hot: "Hot lead handoff",
  Manual: "Audience campaign",
  ReminderDue: "Escalate overdue follow-ups",
  QuoteReady: "Email buyer cost sheet",
  AdvisorNeeded: "Assign advisor and set reminder",
  Lead: "Blank workflow",
};
function stepDefaults(type, id, x, y) {
  return {
    type,
    id,
    x,
    y,
    next: 0,
    ...{
      Trigger: { event: "Lead" },
      Branch: { rule: "Budget", value: 5000000, no: 0 },
      Delay: { minutes: 30 },
      FollowUp: { minutes: 60 },
      Assign: { agent: 0 },
      Approval: { minutes: 1440, text: "Review {{name}} before continuing" },
      Task: { text: "Contact {{name}} about their property enquiry." },
      WhatsApp: {
        text: "Hi {{name}}, would you like to schedule a site visit?",
        template: "visit_invite",
      },
      Email: {
        subject: "Your property enquiry",
        text: "Hi {{name}}, what type of property are you looking for?",
      },
      SMS: { text: "Hi {{name}}, reply to discuss your property enquiry." },
    }[type],
  };
}
function newDesigner(source) {
  const nodes = [{ ...stepDefaults("Trigger", 1, 211, 30), event: source }];
  if (["QuoteReady", "ReminderDue", "AdvisorNeeded"].includes(source)) {
    const sequence =
      source === "QuoteReady"
        ? ["Approval", "Email"]
        : source === "ReminderDue"
          ? ["Approval", "Assign", "Task"]
          : ["Assign", "FollowUp"];
    for (const type of sequence) {
      const id = nodes.length + 1;
      nodes.at(-1).next = id;
      const n = stepDefaults(type, id, 211, 30 + 122 * (id - 1));
      if (type === "Email")
        Object.assign(n, {
          subject: "Your requested cost sheet",
          text: "Hi {{name}}, your requested estimate is attached. Please review the terms with your advisor.",
          attachment: "quote",
        });
      if (type === "Approval")
        n.text =
          source === "QuoteReady"
            ? "Approve sending the requested cost sheet to {{name}}"
            : "Check overdue follow-up before routing {{name}}";
      if (type === "FollowUp") n.minutes = 15;
      nodes.push(n);
    }
  } else if (source === "Meta" || source === "Google") {
    nodes.push(
      stepDefaults("Branch", 2, 211, 153),
      stepDefaults("WhatsApp", 3, 68, 293),
      stepDefaults("Email", 4, 355, 293),
      stepDefaults("Delay", 5, 68, 413),
      stepDefaults("SMS", 6, 68, 533),
    );
    nodes[0].next = 2;
    nodes[1].next = 3;
    nodes[1].no = 4;
    nodes[2].next = 5;
    nodes[4].next = 6;
  } else if (source !== "Lead") {
    nodes[0].next = 2;
    nodes.push(
      stepDefaults(
        source === "Manual" ? "Email" : source === "Visit" ? "SMS" : "Task",
        2,
        211,
        165,
      ),
    );
    if (source === "Visit")
      nodes[1].text =
        "Hi {{name}}, your site visit is scheduled. Reply if your plans change.";
  }
  return {
    workspace: s.f.id,
    name: flowTemplates[source],
    nodes,
    selected: 1,
    dirty: true,
    status: "Draft",
    zoom: 1,
  };
}
const wfApi = (b) => api("flow", { ...b, workspace: s.f.id });
function workflowPage() {
  if (!s.automation) return "";
  if (designer?.workspace !== s.f.id) designer = null;
  if (designer) return editor();
  const a = s.automation;
  const tabs = [
    "Workflows",
    "Review (" + (a.approvals.length + a.reviews.length) + ")",
    "Audience",
    "Run history",
    "Channels",
  ];
  const header =
    '<div class="wf"><div class="wfbar">' +
    tabs
      .map((k) => wfBtn(k, "tab", k, flowTab === k ? "current" : "ghost"))
      .join("") +
    wfBtn("↻ Refresh", "refresh") +
    "</div>";
  const end = "</div>";
  if (flowTab.startsWith("Review"))
    return (
      header +
      "<h3>Owner approvals</h3>" +
      (a.approvals
        .map((j) => {
          const flow = a.flows.find((w) => w.id === j.flow);
          return (
            '<article class="line"><div><strong>' +
            esc(flow?.name || "Workflow") +
            " · " +
            esc(leadName(j.lead)) +
            "</strong><p>" +
            esc(JSON.parse(j.log).at(-1).detail) +
            "</p><small>Expires " +
            stamp(j.due) +
            "</small></div>" +
            (flow?.status === "Published"
              ? wfBtn("Approve", "approve", j.id, "")
              : "Paused") +
            wfBtn("Reject", "reject", j.id) +
            "</article>"
          );
        })
        .join("") || "<p>No pending approvals.</p>") +
      "<h3>Delivery reconciliation</h3><p>Check provider records first. Resolving a delivery never resends it.</p>" +
      (a.reviews
        .map(
          (r) =>
            '<article class="line"><div>' +
            esc(leadName(r.lead)) +
            " · " +
            esc(r.channel) +
            " #" +
            r.id +
            " · " +
            stamp(r.at) +
            "</div>" +
            wfBtn("Resolve", "reconcile", r.id) +
            "</article>",
        )
        .join("") || "<p>No uncertain deliveries.</p>") +
      end
    );
  if (flowTab === "Channels")
    return (
      header +
      "<p>Workspace #" +
      s.f.id +
      " · " +
      (a.channels.live
        ? "Live publishing enabled by operator"
        : "Local previews only. No external messages.") +
      "</p>" +
      [
        ["Meta", "Lead form webhook · /ads/meta"],
        ["Google", "Lead form webhook · /ads/google"],
        ["WhatsApp", "Approved Cloud API templates"],
        ["Email", "Resend sender"],
        ["SMS", "Twilio sender"],
      ]
        .map(
          ([k, d]) =>
            '<article class="line"><div><strong>' +
            k +
            "</strong><p>" +
            d +
            "</p></div><em>" +
            (a.channels[k] ? "Configured" : "Not connected") +
            "</em></article>",
        )
        .join("") +
      "<h3>Recent ad leads</h3>" +
      a.ads
        .map(
          (x) =>
            '<article class="line">' +
            esc(leadName(x.lead)) +
            " · " +
            x.network +
            " · " +
            esc(x.campaign) +
            " · " +
            stamp(x.at) +
            "</article>",
        )
        .join("") +
      end
    );
  if (flowTab === "Audience")
    return (
      header +
      '<p>Record opt-in separately for each channel. A lead form alone does not grant marketing consent.</p><input id="wfsearch" placeholder="Search leads" aria-label="Search leads">' +
      (s.crm.leads
        .map((p) => {
          const c = a.contacts.find((x) => x.lead === p.id);
          return (
            '<article class="line audience"><div><strong>' +
            esc(p.name) +
            "</strong><p>" +
            esc(p.phone || "No phone") +
            " · " +
            esc(c?.email || "No email") +
            "</p></div><span>" +
            (["WhatsApp", "EmailOK", "SMS"]
              .filter((k) => c?.[k] && p.phone === c.phone)
              .join(" · ")
              .replace("EmailOK", "Email") || "No consent") +
            "</span>" +
            wfBtn("Preferences", "preferences", p.id) +
            "</article>"
          );
        })
        .join("") || "<p>Add leads in Pipeline first.</p>") +
      end
    );
  if (flowTab === "Run history")
    return (
      header +
      "<p>Most recent 100 runs. Complete means the steps finished. Check delivery status separately.</p>" +
      (a.runs
        .map((j) => {
          const w = a.flows.find((f) => f.id === j.flow);
          return (
            '<article class="line"><div><strong>' +
            esc(w?.name || "Archived workflow") +
            " · v" +
            j.rev +
            "</strong><p>" +
            esc(leadName(j.lead)) +
            " · " +
            stamp(j.started) +
            (j.status === "Waiting" ? " · Due " + stamp(j.due) : "") +
            "</p></div><em>" +
            j.status +
            "</em>" +
            wfBtn("View steps", "trace", j.id) +
            (j.status === "Waiting"
              ? wfBtn("Cancel run", "cancel", j.id)
              : "") +
            "</article>"
          );
        })
        .join("") ||
        "<article>No runs yet. Publish a workflow and trigger its event.</article>") +
      end
    );
  const count = a.flows.filter((w) => w.status === "Published").length;
  return (
    header +
    '<div class="wfintro"><div><small>AUTOMATION STUDIO</small><h2>Build a customer journey</h2><p>' +
    count +
    " of " +
    s.f.flows +
    " workflows published · " +
    (a.channels.live ? "Live publishing available" : "Preview mode") +
    "</p></div>" +
    wfBtn("+ New workflow", "new", "Lead", "") +
    '</div><h3>Start from a template</h3><div class="wfcards">' +
    Object.entries(flowTemplates)
      .filter(([k]) => k !== "Lead")
      .map(([k, v]) =>
        wfBtn(
          wfIcon(
            k === "Visit"
              ? "SMS"
              : k === "Manual"
                ? "Email"
                : k === "Hot"
                  ? "Task"
                  : "Branch",
          ) +
            "<b>" +
            v +
            "</b><small>" +
            flowLabels[k] +
            " →</small>",
          "new",
          k,
          "tpl",
        ),
      )
      .join("") +
    "</div><h3>My workflows</h3>" +
    (a.flows
      .map(
        (w) =>
          '<article class="line"><div><strong>' +
          esc(w.name) +
          "</strong><p>" +
          flowLabels[w.event] +
          " · " +
          JSON.parse(w.graph).length +
          " steps · v" +
          w.rev +
          "</p></div><em>" +
          w.status +
          (w.live ? " · Live" : " · Preview") +
          "</em>" +
          wfBtn("Open", "open", w.id) +
          wfBtn("Duplicate", "clone", w.id) +
          (w.status === "Published"
            ? wfBtn("Pause", "pause", w.id) +
              (w.event === "Manual" ? wfBtn("Launch", "launch", w.id, "") : "")
            : wfBtn("Publish", "publish", w.id, "")) +
          wfBtn("Archive", "archive", w.id) +
          "</article>",
      )
      .join("") ||
      "<article>Choose a template or create your first workflow.</article>") +
    end
  );
}
const getNode = (id) => designer.nodes.find((n) => n.id === Number(id));
const stepName = (n) =>
  n.type === "Trigger" ? flowLabels[n.event] : actionNames[n.type];
const subtitle = (n) =>
  n.type === "Trigger"
    ? "Trigger"
    : n.type === "Branch"
      ? n.rule +
        (["Budget", "Score"].includes(n.rule) ? " ≥ " : " = ") +
        (n.rule === "Budget" ? "₹" + fmt(n.value) : n.value)
      : n.type === "Assign"
        ? n.agent
          ? agentName(n.agent)
          : "Least loaded rep"
        : ["Delay", "FollowUp"].includes(n.type)
          ? n.minutes + " minutes"
          : n.type === "Email"
            ? n.subject
            : n.text;
function diagram() {
  const d = designer;
  const width = Math.max(632, ...d.nodes.map((n) => n.x + 242)),
    height = Math.max(630, ...d.nodes.map((n) => n.y + 122));
  let wires = "",
    blocks = "";
  for (const n of d.nodes) {
    for (const prop of ["next", "no"]) {
      const target = getNode(n[prop]);
      if (!target) continue;
      const x =
          n.x + (n.type === "Branch" ? (prop === "next" ? 50 : 160) : 105),
        y = n.y + 78,
        ex = target.x + 105,
        ey = target.y;
      const mid = Math.max(30, Math.abs(ey - y) * 0.48);
      wires +=
        '<path d="M' +
        x +
        " " +
        y +
        " C" +
        x +
        " " +
        (y + mid) +
        " " +
        ex +
        " " +
        (ey - mid) +
        " " +
        ex +
        " " +
        ey +
        '" stroke="' +
        (prop === "no" ? "#d68954" : "#5b9f94") +
        '" fill="none" stroke-width="2" marker-end="url(#arrow)"/>';
    }
    const [color, path] = flowKinds[n.type],
      sub = String(subtitle(n));
    blocks += `<g data-node="${n.id}" transform="translate(${n.x} ${n.y})" tabindex="0" role="button" aria-label="${esc(stepName(n))} step ${n.id}"><rect x="0" y="3" width="210" height="78" rx="13" fill="#17374b0d"/><rect width="210" height="78" rx="13" fill="white" stroke="${d.selected === n.id ? "#108674" : "#d4dfe4"}" stroke-width="${d.selected === n.id ? 2.3 : 1}"/><rect x="12" y="17" width="36" height="36" rx="10" fill="${color}18"/><path transform="translate(19 24) scale(.9)" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke="${color}" d="${path}"/><text class="stepname" x="57" y="31">${esc(stepName(n))}</text><text x="57" y="49">${esc(sub.slice(0, 21))}${sub.length > 21 ? "…" : ""}</text><text x="185" y="16">#${n.id}</text>${n.type === "Branch" ? '<text x="41" y="70">Yes</text><text x="153" y="70">No</text><circle data-port="next" cx="50" cy="78" r="6" fill="#108674"/><circle data-port="no" cx="160" cy="78" r="6" fill="#d68954"/>' : '<circle data-port="next" cx="105" cy="78" r="6" fill="#108674"/>'}</g>`;
  }
  return `<svg class="art workflowSVG" width="${width * d.zoom}" height="${height * d.zoom}" viewBox="0 0 ${width} ${height}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path fill="#579487" d="M0 0L10 5L0 10Z"/></marker></defs>${wires + blocks}</svg>`;
}
function inspector() {
  const d = designer,
    n = getNode(d.selected);
  const select = (label, k, values) =>
    "<label>" +
    label +
    '<select data-field="' +
    k +
    '">' +
    values.map((v) => option(v[0], v[1], n[k])).join("") +
    "</select></label>";
  const input = (label, k, num = false) =>
    "<label>" +
    label +
    '<input data-field="' +
    k +
    '" type="' +
    (num ? "number" : "text") +
    '" value="' +
    esc(n[k] ?? "") +
    '"></label>';
  const links = [
    [0, "End workflow"],
    ...d.nodes
      .filter((x) => x.id !== n.id && x.id !== 1)
      .map((x) => [x.id, "#" + x.id + " " + stepName(x)]),
  ];
  let body = "";
  if (n.type === "Trigger")
    body =
      select("Start when", "event", Object.entries(flowLabels)) +
      (["Meta", "Google"].includes(n.event)
        ? input(
            n.event === "Meta" ? "Ad ID (optional)" : "Campaign ID (optional)",
            "campaign",
          )
        : "");
  else if (n.type === "Branch")
    body =
      select("Check", "rule", [
        ["Budget", "Budget at least (₹)"],
        ["Score", "AI score at least"],
        ["Stage", "Stage equals"],
        ["Source", "Source equals"],
        ["Consent", "Active consent for"],
      ]) +
      (n.rule === "Consent"
        ? select(
            "Channel",
            "value",
            ["WhatsApp", "Email", "SMS"].map((v) => [v, v]),
          )
        : n.rule === "Stage"
          ? select(
              "Pipeline stage",
              "value",
              steps.map((x) => [x, x]),
            )
          : input("Value", "value", n.rule !== "Source"));
  else if (n.type === "FollowUp")
    body =
      input("Due in minutes", "minutes", true) +
      "<p>Keep any earlier reminder.</p>";
  else if (n.type === "Approval")
    body =
      input("Review request", "text") +
      input("Expire after minutes", "minutes", true) +
      "<p>Only an owner can release the next step.</p>";
  else if (n.type === "Assign")
    body = select("Sales rep", "agent", [
      [0, "Least loaded rep"],
      ...s.members
        .filter((m) => !["Read only", "Finance"].includes(m.access))
        .map((m) => [m.user, m.email]),
    ]);
  else if (n.type === "Delay") body = input("Wait in minutes", "minutes", true);
  else
    body =
      (["Email", "WhatsApp"].includes(n.type)
        ? (n.type === "Email"
            ? input("Subject", "subject")
            : input("Approved template ID", "template")) +
          (getNode(1).event === "QuoteReady"
            ? select("PDF attachment", "attachment", [
                ["", "None"],
                ["quote", "This buyer’s cost sheet"],
              ])
            : "")
        : "") +
      "<label>" +
      (n.type === "Task" ? "Lead note" : "Message") +
      '<textarea data-field="text" maxlength="1400" rows="5">' +
      esc(n.text) +
      '</textarea></label><small>Insert a lead field</small><div class="tags">' +
      (n.type === "WhatsApp" ? ["name"] : ["name", "budget", "stage", "source"])
        .map((k) => wfBtn("+ " + k, "tag", k))
        .join("") +
      "</div>";
  return (
    "<fieldset " +
    (d.status === "Published" ? "disabled" : "") +
    "><small>STEP " +
    n.id +
    "</small><h3>" +
    stepName(n) +
    "</h3>" +
    body +
    select(n.type === "Branch" ? "Yes →" : "Next step", "next", links) +
    (n.type === "Branch" ? select("No →", "no", links) : "") +
    (n.id === 1 ? "" : wfBtn("Remove step", "remove")) +
    "</fieldset>"
  );
}
function editor() {
  const d = designer,
    locked = d.status === "Published";
  return (
    '<div class="wf"><div class="wfbar">' +
    wfBtn("← Back", "back") +
    '<input aria-label="Workflow name" id="wfname" maxlength="80" value="' +
    esc(d.name) +
    '" ' +
    (locked ? "disabled" : "") +
    '><em id="wfstate">' +
    (d.dirty ? "Unsaved" : d.status) +
    "</em>" +
    wfBtn("Test path", "test") +
    (locked
      ? wfBtn("Pause to edit", "pause", d.id)
      : wfBtn("Save draft", "save") +
        wfBtn("Publish", "publish", d.id || 0, "")) +
    '</div><div class="studio"><div class="boardpane"><div class="palette">' +
    Object.keys(actionNames)
      .map(
        (k) =>
          '<button type="button" draggable="true" data-wf="add" data-key="' +
          k +
          '" ' +
          (locked ? "disabled" : "") +
          ">" +
          wfIcon(k) +
          actionNames[k] +
          "</button>",
      )
      .join("") +
    '</div><div class="canvas" id="wfcanvas">' +
    diagram() +
    '</div><div class="wfzoom">' +
    wfBtn("−", "zoom", -1) +
    '<span id="zoom">' +
    Math.round(d.zoom * 100) +
    "%</span>" +
    wfBtn("+", "zoom", 1) +
    '<small>Drag a dot to connect steps, or choose the next step.</small></div></div><div class="inspect" id="inspect">' +
    inspector() +
    "</div></div></div>"
  );
}
function repaint(panel = true) {
  const c = document.querySelector("#wfcanvas");
  if (!c) return;
  c.innerHTML = diagram();
  document.querySelector("#zoom").textContent =
    Math.round(designer.zoom * 100) + "%";
  document.querySelector("#wfstate").textContent = designer.dirty
    ? "Unsaved"
    : designer.status;
  if (panel) document.querySelector("#inspect").innerHTML = inspector();
}
const snap = (x) => Math.max(0, Math.min(5000, Math.round(x / 5) * 5));
function addNode(type, x, y) {
  const d = designer;
  if (d.status === "Published" || d.nodes.length >= 32)
    return msg("Pause to edit. Maximum 32 steps.");
  const parent = getNode(d.selected),
    id = Math.max(...d.nodes.map((n) => n.id)) + 1;
  const n = stepDefaults(
    type,
    id,
    snap(x ?? parent.x),
    snap(y ?? parent.y + 122),
  );
  while (
    d.nodes.some(
      (p) => Math.abs(p.x - n.x) < 214 && Math.abs(p.y - n.y) < 85,
    ) &&
    n.y < 4870
  )
    n.y += 115;
  if (!parent.next) parent.next = id;
  else if (parent.type === "Branch" && !parent.no) parent.no = id;
  d.nodes.push(n);
  d.selected = id;
  d.dirty = true;
  repaint();
  if (x === undefined)
    document
      .querySelector('[data-node="' + id + '"]')
      .scrollIntoView({ block: "nearest", inline: "nearest" });
}
function point(e) {
  const svg = document.querySelector(".workflowSVG");
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(
    svg.getScreenCTM().inverse(),
  );
}
document.addEventListener("dragstart", (e) => {
  const b = e.target.closest('[data-wf="add"]');
  if (b) e.dataTransfer.setData("application/x-pillar", b.dataset.key);
});
document.addEventListener("dragover", (e) => {
  if (e.target.closest("#wfcanvas")) e.preventDefault();
});
document.addEventListener("drop", (e) => {
  if (!e.target.closest("#wfcanvas")) return;
  e.preventDefault();
  const type = e.dataTransfer.getData("application/x-pillar");
  if (!Object.hasOwn(actionNames, type)) return;
  const p = point(e);
  addNode(type, p.x - 105, p.y - 39);
});
document.addEventListener("pointerdown", (e) => {
  const block = e.target.closest("[data-node]");
  if (!block || !designer) return;
  const n = getNode(block.dataset.node);
  designer.selected = n.id;
  const p = point(e);
  if (e.target.dataset.port && designer.status !== "Published") {
    wire = { n, prop: e.target.dataset.port, x: p.x, y: p.y };
    document.querySelector("#wfcanvas").setPointerCapture(e.pointerId);
    return;
  }
  document.querySelector("#wfcanvas").setPointerCapture(e.pointerId);
  dragStep = { n, dx: p.x - n.x, dy: p.y - n.y };
  repaint();
});
document.addEventListener("pointermove", (e) => {
  if (wire && designer) {
    const p = point(e);
    const svg = document.querySelector(".workflowSVG");
    let path = svg.querySelector("#wire");
    if (!path) {
      path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.id = "wire";
      svg.appendChild(path);
    }
    path.setAttribute(
      "d",
      "M" + wire.x + " " + wire.y + " L" + p.x + " " + p.y,
    );
    return;
  }
  if (!dragStep || !designer || designer.status === "Published") return;
  const p = point(e),
    { n, dx, dy } = dragStep;
  n.x = snap(p.x - dx);
  n.y = snap(p.y - dy);
  designer.dirty = true;
  repaint(false);
});
for (const event of ["pointerup", "pointercancel"])
  document.addEventListener(event, (e) => {
    dragStep = null;
    if (!wire) return;
    const target = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-node]");
    const id = Number(target?.dataset.node);
    if (event === "pointerup" && designer && id > 1 && id !== wire.n.id) {
      wire.n[wire.prop] = id;
      designer.dirty = true;
    }
    wire = null;
    if (designer) repaint();
  });
document.addEventListener("keydown", (e) => {
  if (e.target.dataset.node && e.key === "Enter") {
    designer.selected = Number(e.target.dataset.node);
    repaint();
  }
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.name === "stage" && el.closest("dialog"))
    for (const row of modal.querySelectorAll("[data-stage-filter]")) {
      row.hidden = el.value !== "all" && el.value !== row.dataset.stageFilter;
      if (row.hidden) row.querySelector("input").checked = false;
    }
  if (el.id === "wfsearch")
    for (const row of document.querySelectorAll(".audience"))
      row.hidden = !row.textContent
        .toLowerCase()
        .includes(el.value.toLowerCase());
  if (!designer) return;
  if (el.id === "wfname") {
    designer.name = el.value;
    designer.dirty = true;
    repaint(false);
  }
  const k = el.dataset.field;
  if (!k) return;
  const n = getNode(designer.selected);
  n[k] =
    el.type === "number" || ["no", "next", "agent"].includes(k)
      ? Number(el.value)
      : el.value;
  if (k === "event") {
    delete n.campaign;
    if (n.event !== "QuoteReady")
      for (const step of designer.nodes) delete step.attachment;
  }
  if (k === "rule")
    n.value =
      el.value === "Consent"
        ? "WhatsApp"
        : el.value === "Stage"
          ? "New"
          : el.value === "Source"
            ? "Meta"
            : 0;
  designer.dirty = true;
  repaint(k === "rule" || k === "event");
});
function workflowModal(title, body, submit, fn) {
  modal.innerHTML =
    '<div class="tools"><h3>' +
    title +
    "</h3>" +
    wfBtn("×", "close") +
    "</div><form>" +
    body +
    '<div class="error" role="alert"></div>' +
    (submit ? "<button>" + submit + "</button>" : "") +
    "</form>";
  modal.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    runStudio(() => fn(new FormData(e.target)));
  };
  if (!modal.open) modal.showModal();
}
const showSteps = (log) =>
  log
    .map(
      (x) =>
        '<div class="trace"><b>#' +
        x.step +
        " · " +
        x.type +
        "</b><p>" +
        esc(x.detail) +
        "</p></div>",
    )
    .join("");
async function runStudio(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    if (modal.open) modal.querySelector(".error").textContent = e.message;
    else msg(e.message);
  } finally {
    busy = false;
  }
}
const openDesigner = (w) => {
  designer = {
    workspace: s.f.id,
    id: w.id,
    name: w.name,
    nodes: JSON.parse(w.graph),
    rev: w.rev,
    status: w.status,
    selected: 1,
    zoom: 1,
  };
  render();
};
async function saveDesigner() {
  const d = designer;
  const r = await wfApi({
    op: "save",
    id: d.id,
    rev: d.rev,
    name: d.name,
    nodes: d.nodes,
  });
  d.id = r.id;
  d.rev = (d.rev || 0) + 1;
  d.dirty = false;
  d.status = "Draft";
}
async function studioClick(op, key) {
  const a = s.automation,
    d = designer,
    w = a.flows.find((x) => x.id === Number(key));
  const change = (action, extra = {}) =>
    wfApi({ op: action, id: w.id, rev: w.rev, ...extra });
  if (op === "approve" || op === "reject") {
    const j = a.approvals.find((x) => x.id === Number(key));
    if (
      !j ||
      !confirm(
        op === "approve"
          ? "Continue this workflow, including any enabled sends?"
          : "Reject and stop this run?",
      )
    )
      return;
    await wfApi({
      op: "decision",
      run: j.id,
      node: j.node,
      approve: op === "approve",
    });
    return refresh();
  }
  if (op === "reconcile")
    return workflowModal(
      "Resolve delivery #" + Number(key),
      '<label>Verified outcome<select name="outcome"><option>Confirmed</option><option>Not sent</option></select></label><label>Provider evidence reference<input name="note" required maxlength="160"></label>',
      "Record outcome",
      async (data) => {
        await wfApi({
          op,
          delivery: Number(key),
          outcome: data.get("outcome"),
          note: data.get("note"),
        });
        await refresh();
      },
    );
  if (op === "close") return modal.close();
  if (op === "back") {
    if (d.dirty && !confirm("Discard unsaved changes?")) return;
    designer = null;
    return refresh();
  }
  if (op === "new") {
    designer = newDesigner(key);
    return render();
  }
  if (op === "clone") {
    const copy = await wfApi({
      op: "save",
      name: ("Copy of " + w.name).slice(0, 80),
      nodes: JSON.parse(w.graph),
    });
    await refresh();
    return openDesigner(s.automation.flows.find((x) => x.id === copy.id));
  }
  if (op === "open") return openDesigner(w);
  if (op === "tab") {
    flowTab = key;
    return refresh();
  }
  if (op === "refresh") return refresh();
  if (op === "add") return addNode(key);
  if (op === "zoom") {
    d.zoom = Math.min(
      1.5,
      Math.max(0.5, Math.round((d.zoom + Number(key) * 0.1) * 10) / 10),
    );
    return repaint(false);
  }
  if (op === "remove") {
    d.nodes = d.nodes.filter((n) => n.id !== d.selected);
    for (const n of d.nodes) {
      if (n.next === d.selected) n.next = 0;
      if (n.no === d.selected) n.no = 0;
    }
    d.selected = 1;
    d.dirty = true;
    return repaint();
  }
  if (op === "tag") {
    const box = document.querySelector("#inspect textarea");
    box.setRangeText(
      "{{" + key + "}}",
      box.selectionStart,
      box.selectionEnd,
      "end",
    );
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    return;
  }
  if (op === "save") {
    await saveDesigner();
    await refresh();
    return msg("Draft saved");
  }
  if (op === "pause") {
    await change("pause");
    designer = null;
    await refresh();
    if (d) openDesigner(s.automation.flows.find((x) => x.id === w.id));
    return;
  }
  if (op === "archive") {
    if (!confirm("Archive this workflow and cancel its waiting runs?")) return;
    await change("archive");
    return refresh();
  }
  if (op === "publish") {
    const source = d || w;
    const live = a.channels.live && s.f.plan !== "Free";
    return workflowModal(
      "Publish workflow",
      "<p>Published workflows process CRM events. Message preview keeps external sends off. Internal notes still run.</p>" +
        ((d?.nodes || JSON.parse(w.graph)).some((n) =>
          ["FollowUp", "Assign", "Approval"].includes(n.type),
        )
          ? '<label class="check"><input type="checkbox" required name="internal">Activate internal actions on real leads, including in message preview</label>'
          : "") +
        (live
          ? '<label class="check"><input type="checkbox" name="live">Enable external delivery for this workflow</label>'
          : "<em>Preview only · no external delivery</em>"),
      "Confirm publish",
      async (data) => {
        if (d && d.dirty) await saveDesigner();
        await wfApi({
          op: "publish",
          id: source.id,
          rev: source.rev,
          internal: data.has("internal"),
          live: data.has("live"),
        });
        designer = null;
        await refresh();
        msg("Workflow published");
      },
    );
  }
  if (op === "preferences") {
    const p = lookup("leads", Number(key)),
      c = a.contacts.find((x) => x.lead === p.id);
    return workflowModal(
      "Marketing preferences",
      "<strong>" +
        esc(p.name) +
        "</strong>" +
        box("Email address", "email", c?.email || "", "email", false) +
        ["WhatsApp", "Email", "SMS"]
          .map(
            (k) =>
              '<label class="check"><input name="' +
              k +
              '" type="checkbox" ' +
              (c?.phone === p.phone && c?.[k === "Email" ? "EmailOK" : k]
                ? "checked"
                : "") +
              ">" +
              k +
              " opt-in</label>",
          )
          .join("") +
        box(
          "Consent record or reference",
          "evidence",
          c?.evidence || "",
          "text",
          false,
        ) +
        "<small>Only tick verified permissions. Uncheck to revoke access.</small>",
      "Save preferences",
      async (data) => {
        await wfApi({
          op: "consent",
          lead: p.id,
          email: data.get("email"),
          WhatsApp: data.has("WhatsApp"),
          Email: data.has("Email"),
          SMS: data.has("SMS"),
          evidence: data.get("evidence"),
        });
        await refresh();
      },
    );
  }
  if (op === "test") {
    if (!s.crm.leads.length)
      return msg("Create a test lead in Pipeline first.");
    return workflowModal(
      "Test workflow",
      choose(
        "Simulate with",
        "lead",
        s.crm.leads.map((p) => [p.id, p.name + " #" + p.id]),
      ) +
        "<small>Delays are skipped. No records change or messages leave the CRM.</small>",
      "Run test",
      async (data) => {
        const result = await wfApi({
          op: "test",
          nodes: d.nodes,
          lead: Number(data.get("lead")),
        });
        workflowModal("Test results", showSteps(result.log));
      },
    );
  }
  if (op === "launch") {
    const batch = crypto.randomUUID();
    return workflowModal(
      "Launch campaign",
      "<p>" +
        (w.live ? "Live delivery enabled." : "Local preview only.") +
        " Select up to 100 recipients.</p>" +
        box(
          "Schedule in local time (optional)",
          "at",
          "",
          "datetime-local",
          false,
        ) +
        choose("Filter by stage", "stage", [
          ["all", "All stages"],
          ...steps.map((k) => [k, k]),
        ]) +
        '<div class="choices">' +
        s.crm.leads
          .map(
            (p) =>
              '<label class="check" data-stage-filter="' +
              esc(p.stage) +
              '"><input type="checkbox" name="lead"  value="' +
              p.id +
              '">' +
              esc(p.name) +
              " · " +
              esc(p.stage) +
              "</label>",
          )
          .join("") +
        "</div>",
      w.live ? "Launch live campaign" : "Create previews",
      async (data) => {
        await change("launch", {
          leads: data.getAll("lead").map(Number),
          at: data.get("at") ? new Date(data.get("at")).getTime() : null,
          batch,
          live: !!w.live,
        });
        flowTab = "Run history";
        await refresh();
      },
    );
  }
  if (op === "trace" || op === "cancel") {
    const j = a.runs.find((x) => x.id === Number(key));
    if (op === "cancel") {
      const parent = a.flows.find((x) => x.id === j.flow);
      await wfApi({ op: "cancel", id: parent.id, rev: parent.rev, run: j.id });
      return refresh();
    }
    return workflowModal(
      "Run #" + j.id,
      showSteps(JSON.parse(j.log)) +
        a.deliveries
          .filter((r) => r.journey === j.id)
          .map((r) => "<em>" + r.channel + " · " + r.status + "</em>")
          .join(" "),
    );
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-wf]");
  if (b) runStudio(() => studioClick(b.dataset.wf, b.dataset.key));
});
