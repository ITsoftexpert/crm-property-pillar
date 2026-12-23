let crewView;
function clearCrew() {
  crewView = { firm: null, tab: "Queue", role: "All", data: null };
}
clearCrew();
const skillsByRole = {
  Sales: ["Pipeline", "Qualify and schedule follow-ups", "Pipeline"],
  Marketing: ["Automations", "Build opted-in audiences", "Automations"],
  Recovery: ["Payments", "Check overdue balances", "Bookings"],
  Inventory: ["Inventory", "Match available units", "Inventory"],
  Support: ["AI Sales", "Triage human requests", "AI Sales"],
};
const crewCall = (b) => api("crew", { ...b, workspace: s.f.id });
async function loadCrew() {
  const response = await crewCall({ op: "state" });
  crewView.data = response;
  crewView.firm = s.f.id;
}
const crewBtn = (text, op, k = "", style = "ghost") =>
  `<button type="button" class="${style}" data-crew="${op}" data-key="${esc(k)}">${esc(text)}</button>`;
const crewRole = (role) =>
  '<span class="crewBadge ' +
  role +
  '">' +
  icon(skillsByRole[role][0]) +
  "</span>";
function queueCount(d, role, status) {
  return d.summary
    .filter(
      (x) =>
        (!role || x.role === role) &&
        (status ? x.status === status : ["Review", "Open"].includes(x.status)),
    )
    .reduce((s, x) => s + x.n, 0);
}
function crewPage() {
  const d = crewView.data;
  if (!s.owner || crewView.firm !== s.f.id || !d) return "";
  const focus = d.focus === "Balanced" ? d.plan.focus : d.focus;
  const label = !d.enabled
    ? "Off"
    : d.running
      ? "Coordinating"
      : d.bots.some((b) => b.enabled)
        ? "Active"
        : "All agents paused";
  const header = `<article class="crewHead">
 <div class="crewHero"><div><small>AI CEO ASSISTANT</small><h2>${d.enabled ? "Operations briefing" : "Set up your workforce"}</h2></div><span class="crewPower">${label}</span></div>
 <p>${d.enabled ? esc(d.report) : "Five agents can monitor this workspace, schedule follow-ups, match units and prepare drafts for review."}</p>
 <div class="crewActions">${d.enabled ? crewBtn("Pause workforce", "power", "", "halt") + crewBtn("Run all now", "run", "", "mint") : crewBtn("Enable workforce", "enable", "", "mint")}${crewBtn("CEO priorities", "focus", "", "shade")}${crewBtn("Refresh", "refresh", "", "shade")}</div>
 <div class="crewModel">${d.planned ? esc(d.engine) + " · " + (d.focus === "Balanced" ? "CEO priority" : "Owner priority") + " · " + focus + " · Last plan " + stamp(d.planned) : "Local planning · CRM rules available offline"}</div>
 </article>`;
  const cards = d.bots
    .map(
      (a) =>
        `<article class="crewCard"><div class="crewHero">${crewRole(a.role)}<span class="crewState">${d.enabled && a.enabled ? "On" : "Paused"}</span></div><h3>${a.role}</h3><p>${esc(skillsByRole[a.role][1])}</p><strong>${queueCount(d, a.role)} <small>active</small></strong><small>Every ${a.minutes} min</small>${crewBtn("Manage", "manage", a.role)}</article>`,
    )
    .join("");
  const tabs = [
    "Queue",
    "Approvals",
    "Escalations",
    "Handoffs",
    "History",
    "Runs",
  ]
    .map((t) =>
      crewBtn(
        t +
          (t === "Approvals" ? " (" + queueCount(d, null, "Review") + ")" : ""),
        "tab",
        t,
        t === crewView.tab ? "selected" : "ghost",
      ),
    )
    .join("");
  const controls =
    '<div class="crewActions">' +
    tabs +
    '<select id="crewFilter" aria-label="Filter agent">' +
    ["All", ...Object.keys(skillsByRole)]
      .map((k) => option(k, k, crewView.role))
      .join("") +
    "</select></div>";
  return (
    '<div class="workforce">' +
    header +
    '<div class="crewCards">' +
    cards +
    "</div>" +
    controls +
    '<div class="crewList">' +
    crewList(d, focus) +
    '</div><p class="crewFooter">Internal operations only · No automatic customer sends, charges or reservations. Pausing here affects Workforce only.</p></div>'
  );
}
function crewList(d, focus) {
  const { role, tab } = crewView;
  if (tab === "Runs") {
    const rows = d.runs.filter((r) => role === "All" || r.role === role);
    return (
      '<article class="business">' +
      biTable(
        ["When", "Agent", "Decision", "New", "Retired", "Result", "Planner"],
        rows.map((r) => [
          stamp(r.at),
          r.role,
          r.strategy,
          r.created,
          r.retired,
          r.detail,
          r.engine,
        ]),
      ) +
      "</article>"
    );
  }
  const rows = d.jobs.filter((j) => {
    if (role !== "All" && role !== j.role && role !== j.source) return false;
    const active = j.status === "Review" || j.status === "Open";
    if (tab === "History") return !active;
    if (tab === "Escalations") return active && j.priority === 4;
    if (tab === "Approvals") return j.status === "Review";
    if (tab === "Handoffs") return active && j.source !== j.role;
    return active;
  });
  if (tab !== "History")
    rows.sort(
      (a, b) =>
        b.priority - a.priority ||
        Number(b.role === focus) - Number(a.role === focus),
    );
  else rows.sort((a, b) => b.updated - a.updated);
  if (!rows.length)
    return (
      '<article class="crewEmpty"><h3>' +
      (!d.enabled
        ? "Workforce is paused"
        : d.running
          ? "Agents are reviewing the workspace"
          : "No matching work items") +
      "</h3><p>" +
      (!d.enabled
        ? "Enable the team to start internal operations."
        : "The queue uses real leads, visits, consent and inventory. Check Runs for activity.") +
      "</p></article>"
    );
  return rows
    .map((j) => {
      const path = j.role === j.source ? j.role : j.source + " → " + j.role;
      return `<article class="crewRow">${crewRole(j.role)}<div><small>${j.priority === 4 ? "CEO escalation · " : ""}${esc(path)} · #${j.id} · ${stamp(j.created)}</small><h3>${esc(j.title)}</h3><p>${esc(j.result || j.body)}</p></div><span class="crewStatus ${j.status}">${j.status === "Review" ? "Needs approval" : j.status}</span>${crewBtn("View", "view", j.id)}</article>`;
    })
    .join("");
}
function crewDialog(title, body) {
  modal.innerHTML =
    '<div class="tools"><h3>' +
    esc(title) +
    "</h3>" +
    crewBtn("×", "close") +
    '</div><div class="crewDialog">' +
    body +
    '<div class="error" role="alert"></div></div>';
  if (!modal.open) modal.showModal();
}
let proposedCrewChange = null;
async function proposeCrewChange(q) {
  const match = q
    .toLowerCase()
    .trim()
    .match(
      /^(pause|resume|run|prioritize|prioritise|focus on) (?:the )?(sales|marketing|recovery|inventory|support|workforce|all)(?: agent| agents)?(?: now)?[.!]?$/,
    );
  if (!match) return false;
  const [, verb, who] = match;
  const d = await crewCall({ op: "state" });
  const bot = d.bots.find((b) => b.role.toLowerCase() === who);
  const label = bot ? bot.role + " agent" : "workforce";
  const payload =
    verb === "run"
      ? { op: "run", role: bot?.role }
      : ["pause", "resume"].includes(verb)
        ? bot
          ? {
              op: "configure",
              role: bot.role,
              minutes: bot.minutes,
              enabled: verb === "resume",
            }
          : { op: "power", enabled: verb === "resume" }
        : { op: "focus", focus: bot?.role || "Balanced" };
  proposedCrewChange = { ...payload, version: d.version, workspace: s.f.id };
  crewDialog(
    "CEO action preview",
    "<strong>" +
      esc(verb + " " + label) +
      "</strong><p>Workspace · " +
      esc(s.f.name) +
      "</p><p>This changes internal agent operations only. No customer message or payment will be sent.</p>" +
      crewBtn("Confirm action", "confirm", "", "") +
      crewBtn("Cancel", "close"),
  );
  return true;
}
async function crewAction(op, key) {
  if (op === "confirm") {
    const pending = proposedCrewChange;
    if (!pending || s.f.id !== pending.workspace)
      throw Error("Refresh workspace first.");
    await crewCall(pending);
    proposedCrewChange = null;
    modal.close();
    page = "Workforce";
    await refresh();
    msg("CEO instruction applied");
    return;
  }
  if (op === "close") {
    proposedCrewChange = null;
    return modal.close();
  }

  const d = crewView.data;
  const bot = d.bots.find((x) => x.role === key);
  const job = d.jobs.find((x) => x.id === Number(key));
  const roleSelect = (values, current, id) =>
    '<select id="' +
    id +
    '">' +
    values.map((v) => option(v, v, current)).join("") +
    "</select>";

  if (op === "tab") {
    crewView.tab = key;
    return render();
  }
  if (op === "navigate") {
    modal.close();
    if (key.startsWith("AI Sales:")) {
      currentThread = Number(key.split(":")[1]);
      showHot = false;
      key = "AI Sales";
    }
    page = key;
    return refresh();
  }
  if (op === "enable")
    return crewDialog(
      "Enable five agents",
      "<p>Enabled agents run on their own schedules while the local server is running. Sales may set empty follow-up dates and Inventory can add matching notes. Drafts require review. No external delivery.</p>" +
        crewBtn("Start internal operations", "power", "on", ""),
    );
  if (op === "focus")
    return crewDialog(
      "CEO priorities",
      "<p>Balanced lets the CEO choose the first department from current workload. A manual priority moves the department ahead of equally urgent items.</p><label>Priority department" +
        roleSelect(
          ["Balanced", ...Object.keys(skillsByRole)],
          d.focus,
          "crewFocus",
        ) +
        "</label>" +
        crewBtn("Apply priority", "priority", "", "") +
        crewBtn("Ask the CEO Assistant", "navigate", "Command Center"),
    );
  if (op === "manage") {
    return crewDialog(
      key + " agent",
      crewRole(key) +
        "<strong>" +
        esc(skillsByRole[key][1]) +
        "</strong><p>" +
        esc(d.plan[key]) +
        " · " +
        bot.runs +
        " runs · " +
        d.counts[key] +
        " current candidates</p><small>" +
        (bot.last ? "Last run " + stamp(bot.last) : "Not yet run") +
        "</small><label>Schedule in minutes" +
        roleSelect(
          [2, 5, 10, 15, 30, 60, 120, 240],
          bot.minutes,
          "crewMinutes",
        ) +
        "</label>" +
        crewBtn("Save schedule", "schedule", key) +
        crewBtn(
          bot.enabled ? "Pause agent" : "Resume agent",
          "toggle",
          key,
          "",
        ) +
        (d.enabled && bot.enabled ? crewBtn("Run now", "run", key) : "") +
        crewBtn(
          "Open " + skillsByRole[key][2],
          "navigate",
          skillsByRole[key][2],
        ),
    );
  }
  if (op === "view") {
    const j = job,
      c = JSON.parse(j.context);
    const available =
      d.enabled &&
      d.bots
        .filter((x) => [j.source, j.role].includes(x.role))
        .every((x) => x.enabled);
    const active = ["Review", "Open"].includes(j.status);
    const approval =
      j.source === "Marketing"
        ? "Create workflow draft"
        : "Save internal draft";
    const route =
      j.source === "Support"
        ? "AI Sales:" + c.thread
        : skillsByRole[j.source][2];
    return crewDialog(
      j.title,
      "<small>" +
        esc(j.source + " → " + j.role) +
        " · " +
        j.status +
        " · " +
        ["", "Normal", "Important", "Urgent", "CEO escalation"][j.priority] +
        "</small><p>" +
        esc(j.body) +
        "</p>" +
        (j.assigned
          ? "<small>Assigned to " + esc(agentName(j.assigned)) + "</small>"
          : "") +
        (c.due ? "<small>Due " + stamp(c.due) + "</small>" : "") +
        (c.ids
          ? "<details><summary>Eligible recipients (" +
            c.ids.length +
            ")</summary><p>" +
            esc(c.ids.map(leadName).join(", ")) +
            "</p></details>"
          : "") +
        (j.result ? "<p>" + esc(j.result) + "</p>" : "") +
        (j.status === "Review"
          ? "<p>Approval saves a draft only. Nothing is sent.</p>"
          : "") +
        (active && available
          ? crewBtn(
              j.status === "Review" ? approval : "Mark reviewed",
              j.status === "Review" ? "approve" : "done",
              j.id,
              "",
            )
          : "") +
        (active
          ? crewBtn("Dismiss", "dismiss", j.id)
          : j.status === "Dismissed" && available
            ? crewBtn("Reopen", "reopen", j.id)
            : "") +
        crewBtn("Open " + route.split(":")[0], "navigate", route),
    );
  }
  if (op === "refresh") return refresh();
  let payload = { op };
  if (op === "power") {
    payload.enabled = key === "on";
  }
  if (op === "priority")
    payload = {
      op: "focus",
      focus: document.querySelector("#crewFocus").value,
    };
  if (op === "toggle" || op === "schedule")
    payload = {
      op: "configure",
      role: key,
      enabled: op === "toggle" ? !bot.enabled : !!bot.enabled,
      minutes: Number(document.querySelector("#crewMinutes").value),
    };
  if (op === "run" && key) payload.role = key;
  if (job) Object.assign(payload, { job: job.id, revision: job.revision });
  const result = await crewCall({
    ...payload,
    version: op === "power" && !payload.enabled ? undefined : d.version,
  });
  modal.close();
  const item = job && result.jobs.find((j) => j.id === job.id);
  if (item) msg(item.result || item.status);
  crewView.data = result;
  if (
    result.enabled &&
    ["power", "configure", "focus", "run"].includes(payload.op)
  )
    await loadCrew();
  render();
}
document.addEventListener("click", async (e) => {
  const target = e.target.closest("[data-crew]");
  if (!target || busy) return;
  busy = true;
  try {
    await crewAction(target.dataset.crew, target.dataset.key);
  } catch (error) {
    if (modal.open && modal.querySelector(".error"))
      modal.querySelector(".error").textContent = error.message;
    else msg(error.message);
  } finally {
    busy = false;
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "crewFilter") {
    crewView.role = e.target.value;
    render();
  }
});
let crewPolling = false;
setInterval(async () => {
  if (
    document.hidden ||
    page !== "Workforce" ||
    !s?.owner ||
    !crewView.data ||
    busy ||
    modal.open ||
    crewPolling
  )
    return;
  const view = crewView,
    prior = view.data;
  crewPolling = true;
  try {
    const next = await crewCall({ op: "state" });
    if (
      crewView === view &&
      view.data === prior &&
      !busy &&
      !modal.open &&
      page === "Workforce" &&
      JSON.stringify(next) !== JSON.stringify(prior)
    ) {
      view.data = next;
      render();
    }
  } catch {
    if (page === "Workforce" && !busy)
      refresh().catch(() => msg("Workspace unavailable"));
  } finally {
    crewPolling = false;
  }
}, 5000);
