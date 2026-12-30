const root = document.querySelector("main"),
  toast = document.querySelector("[role=status]");
let s,
  page = "Overview",
  notice,
  invite = "",
  busy = false;
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fmt = (x) => Number(x).toLocaleString("en-IN");
const date = (t) =>
  new Date(t).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const paths = {
  "Command Center": "M3 20h18M5 16v-4M11 16V9M17 16V6M3 8l6-4 4 1 6-3",
  Workforce: "M9 3h6v6H9zM2 15h6v6H2zM16 15h6v6h-6zM12 9v3M5 15v-3h14v3",
  Overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "Growth Hub": "M3 19h18M5 15l5-6 4 3 6-8M14 4h6v6",
  Communication:
    "M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4q0 2-2 2C10 21 3 14 3 5q0-2 2-2",
  "AI Sales": "M3 3h18v14H9l-6 4zM7 8h10M7 12h6",
  Automations: "M3 3h7v6H3zM14 15h7v6h-7zM3 15h7v6H3zM6 9v6M6 12h11v3",
  Pipeline: "M3 4h5v16H3zM10 4h5v10h-5zM17 4h4v6h-4z",
  "Site visits": "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M9 15l2 2 4-4",
  Bookings: "M5 3h14v18l-7-4-7 4zM9 9l2 2 4-4",
  Payments: "M2 5h20v14H2zM2 10h20M6 15h3",
  Brokers: "M3 7h18v13H3zM8 7V4h8v3M3 12h18M12 11v3",
  Records: "M4 21V5l10-2v18M14 9h6v12H2M8 8h2M8 12h2M8 16h2",
  Team: "M15 21v-2a6 6 0 0 0-12 0v2M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M16 6q6 3 0 6M17 15q5 1 4 6",
  Plans: "M2 5h20v14H2zM2 10h20M6 15h3",
  Activity: "M2 12h5l3-8 4 16 3-8h5",
  Integrations:
    "M8 9l5-5a5 5 0 0 1 7 7l-4 4M16 15l-5 5a5 5 0 0 1-7-7l4-4M9 15l6-6",
  Companies: "M3 21V4h12v17M15 10h6v11H2M7 9h4M7 14h4",
  logout: "M10 4H4v16h6M10 12h11l-4-4M21 12l-4 4",
};
const icon = (k) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
  (paths[k] || paths.Records) +
  '"/></svg>';
let logo = "",
  settings;
function trialChoice() {
  return settings.trialDays
    ? '<label class="check"><input type="checkbox" name="trial"> Try Growth free for ' +
        settings.trialDays +
        " days</label>"
    : "";
}
const art = `<svg class="art" viewBox="0 0 490 255" aria-hidden="true">
<defs><pattern id="w" width="13" height="14" patternUnits="userSpaceOnUse"><path d="M1 1h7v9H1z" fill="#132f43" opacity=".58"/></pattern><pattern id="v" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M1 0v8" stroke="#12374a" stroke-width="3"/></pattern></defs>
<circle cx="318" cy="127" r="114" fill="#ffcf88"/><path d="M35 213h34v-54h36v25h36v-78h42v40h50V76h44v100h55v-55h96v42h55v90H35" fill="#549994"/>
<path fill="#8edcd0" d="M92 255V139l60-18 54 22v112M202 255V56l74-31 60 31v199M350 255V106l46-21 73 24v146"/>
<path fill="#215965" d="M152 121l54 22v112h-54M276 25l60 31v199h-60M396 85l73 24v146h-73"/>
<path fill="url(#v)" d="M202 255V56l74-31v230M350 255V106l46-21v170"/>
<path fill="url(#w)" d="M92 255V139l60-18v134M276 25l60 31v199h-60M396 85l73 24v146h-73"/>
<path fill="#113744" d="M0 240l160-70 160 52 110-60 60 24v69H0"/><path fill="#66beaf" d="M0 240l160-70v85H0M320 222l110-60v93H320"/>
<path fill="url(#v)" d="M0 240l160-70v85H0M320 222l110-60v93H320"/></svg>`;
function msg(t) {
  toast.textContent = t;
  toast.hidden = false;
  clearTimeout(notice);
  notice = setTimeout(() => (toast.hidden = true), 4500);
}
async function api(action, data = {}, signal) {
  const r = await fetch("/api/" + action, {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspace: s?.u?.firm, ...data }),
  });
  const j = await r.json();
  if (!r.ok) {
    if (r.status === 401) auth("login");
    throw Error(j.error);
  }
  return j;
}
const btn = (label, a, v = "", css = "") =>
  `<button type="button" class="${css}" data-a="${a}" data-v="${esc(v)}">${label}</button>`;
const input = (label, n, type = "text", extra = "") =>
  `<label>${label}<input name="${n}" type="${type}" required maxlength="80" ${extra}></label>`;
const form = (a, html, label) =>
  `<form data-a="${a}">${html}<button>${label}</button></form>`;
let googleEnabled = false;
function signupPhone(google = false) {
  if (!settings.signupVerification) return "";
  if (settings.signupVerification === "unavailable")
    return "<p>Registration is paused while WhatsApp verification is being configured.</p>";
  return (
    input(
      "WhatsApp number with country code",
      "phone",
      "tel",
      'autocomplete="tel" placeholder="+91 98765 43210"',
    ) +
    (settings.signupVerification === "preview"
      ? ""
      : '<p class="signup-note">' + (google
        ? "We will send a WhatsApp code to verify your number."
        : "Verify your email first, then enter the code sent to your WhatsApp. These codes are for account access only.") + "</p>")
  );
}
function signupChallenge(f, result) {
  const wa = result.channel === "whatsapp";
  const target = wa
    ? "WhatsApp ending " +
      f.elements.phone.value.replace(/[^0-9]/g, "").slice(-4)
    : "your email";
  const submit = f.querySelector("button:not([type=button])");
  let box = f.querySelector(".signup-check");
  if (!box) {
    box = document.createElement("div");
    box.className = "signup-check";
    for (const field of f.querySelectorAll("input")) {
      field.readOnly = true;
      if (field.type === "checkbox") field.onclick = (e) => e.preventDefault();
      field.closest("label")?.setAttribute("hidden", "");
    }
    for (const p of f.querySelectorAll("p:not(.signup-note)")) p.hidden = true;
    submit.before(box);
  }
  const preview = settings.signupVerification === "preview";
  box.innerHTML =
    "<strong>" +
    (wa ? "Email verified · Verify WhatsApp" : "Step 1 of 2 · Verify email") +
    '</strong><p aria-live="polite">' +
    (preview
      ? "Enter your eight-digit verification code."
      : "Enter the code sent to " + esc(target) + ".") +
    ' Valid for 5 minutes. Never share this code.</p><input type="hidden" name="challenge" value="' +
    esc(result.challenge) +
    '"><label>' +
    (wa ? "WhatsApp" : "Email") +
    ' code<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8" placeholder="8 digits"></label><div><button type="button" class="ghost" data-repeat>Resend code</button><button type="button" class="ghost" data-restart>Start over</button></div>';
  submit.textContent = wa ? "Verify WhatsApp & continue" : "Verify email";
  const resend = box.querySelector("[data-repeat]");
  resend.onclick = () =>
    act(f.dataset.a, null, {
      ...Object.fromEntries(new FormData(f)),
      resend: true,
    });
  box.querySelector("[data-restart]").onclick = () => {
    if (!busy) auth(f.elements.invite ? "join" : "signup");
  };
  const until = Date.now() + 60000;
  function update() {
    if (!resend.isConnected) return;
    const left = Math.ceil((until - Date.now()) / 1000);
    resend.disabled = left > 0;
    resend.textContent = left > 0 ? "Resend in " + left + "s" : "Resend code";
    if (left > 0) setTimeout(update, 1000);
  }
  update();
  f.elements.code.focus();
}
function auth(mode) {
  VoiceDesk.stop();
  modal.close();
  currentThread = 0;
  clearCrew();
  resetOwner();
  flowReset();
  s = null;
  invite = "";
  page = "Overview";
  const login = mode === "login",
    join = mode === "join";
  root.innerHTML = `<div class="entry"><section>${logo}<div><small>REAL ESTATE CRM</small><h1>One workspace.<br>Every opportunity.</h1><p>Bring your projects, leads and team together.</p></div>${art}</section><article><div class="tabs">${btn("Sign in", "auth", "login", login ? "active" : "")}${btn("Register", "auth", "signup", !login && !join ? "active" : "")}${btn("Invitation", "auth", "join", join ? "active" : "")}</div>
 <h2>${login ? "Welcome back" : join ? "Join your team" : "Create a workspace"}</h2>
 ${form(login ? "login" : "signup", (login ? "" : join ? input("Invitation code", "invite") : input("Company name", "company")) + input("Email address", "email", "email") + (login ? "" : signupPhone()) + input("Password · 12+ characters", "password", "password", 'minlength="12"') + (login || join ? "" : trialChoice() + (settings.trialDays ? "<p>Start on Free or try Growth. No card required. Trial returns to Free automatically.</p>" : "<p>Start on Free. No card required.</p>")), login ? "Sign in →" : join ? "Accept invitation" : "Create workspace →")}
 ${login && settings.partner ? "<details><summary>ThePropertyPillar sign-in</summary>" + form("partnerlogin", input("Linked email", "portalEmail", "email") + input("One-minute portal code", "grant", "password") + factorField("portalOtp"), "Verify and sign in") + "</details>" : ""}
 ${login && googleEnabled ? btn("Continue with Google", "googlestart", "", "ghost") : ""}
 </article></div>`;
}
function events() {
  return (
    "<h3>Recent activity</h3>" +
    s.events
      .map(
        (x) =>
          `<div class="row"><span>${x.firm ? "#" + x.firm + " · " : ""}${esc(x.msg)}</span><small>${date(x.at)}</small></div>`,
      )
      .join("")
  );
}
const card = (k, title, value, desc) =>
  `<article><div class="label">${icon(k)}${title}</div><h2>${value}</h2>${desc}</article>`;
const trial = () =>
  s.trial && s.f.expires === s.trial.ends && s.f.plan === "Growth";
function actionDesk() {
  if (!s.crm) return "";
  const due = s.crm.leads.filter(
    (x) =>
      x.follow &&
      x.follow <= Date.now() &&
      !["Booked", "Lost"].includes(x.stage),
  );
  const visits = s.crm.tours.filter(
    (x) => x.status === "Scheduled" && x.at < Date.now(),
  );
  const approvals = s.automation?.approvals || [],
    reviews = s.automation?.reviews || [];
  const actions = [];
  if (due.length && featureTab("Pipeline"))
    actions.push(btn(due.length + " overdue follow-ups", "due36", "", "ghost"));
  if (visits.length && featureTab("Site visits"))
    actions.push(
      btn(
        visits.length + " visits awaiting outcome",
        "nav",
        "Site visits",
        "ghost",
      ),
    );
  if (approvals.length || reviews.length)
    actions.push(
      btn(
        approvals.length +
          " approvals · " +
          reviews.length +
          " delivery checks",
        "review36",
        "",
        "ghost",
      ),
    );
  return actions.length
    ? '<article><h3>Needs attention</h3><div class="tools">' +
        actions.join("") +
        "</div></article>"
    : "";
}
function overview() {
  const { f, usage: u } = s;
  const info = trial()
    ? "Trial ends " + date(f.expires) + " · Then Free, no charge"
    : f.expires
      ? "Access until " + date(f.expires)
      : "Free forever · No billing details required";
  const reviews = s.billing?.packages
    ?.filter((x) => x.status === "Active")
    .flatMap((x) => x.tasks)
    .filter((t) => t.status === "Client review").length;
  return (
    (reviews
      ? "<article><h3>" +
        reviews +
        " deliveries awaiting approval</h3>" +
        btn("Review work", "nav", "Deliveries") +
        "</article>"
      : "") +
    `<section class="hero">${art}<div><small>WORKSPACE OVERVIEW</small><h1>${esc(f.name)}</h1><p>${f.features?.length ? "Module package" : f.plan + (trial() ? " trial" : " plan")} &nbsp; / &nbsp; ${info}</p>${btn("View plans →", "nav", "Plans")}</div></section>
 ${summaryBar()}${actionDesk()}<h3>Plan usage</h3><div class="grid">${[
   ["Team", "Team seats", "members", "seats"],
   ["Records", "Projects", "projects", "projects"],
   ["Activity", "Leads", "leads", "leads"],
 ]
   .map(([k, l, a, b]) =>
     card(
       k,
       l,
       fmt(u[a]) + " <small>/ " + fmt(f[b]) + "</small>",
       `<progress max="${f[b]}" value="${u[a]}"></progress>`,
     ),
   )
   .join("")}</div>
 <div class="split"><article><h3>Workspace setup</h3>${[
   ["Create your workspace", true, "Plans"],
   ["Add a project", u.projects, "Inventory"],
   ["Add a lead", u.leads, "Pipeline"],
   ["Invite a teammate", u.members > 1, "Team"],
 ]
   .filter(([, , p]) => featureTab(p))
   .map(([l, d, p]) =>
     btn(
       (d ? "✓ &nbsp; " : "○ &nbsp; ") + l + "<b>→</b>",
       "nav",
       p,
       "task " + (d ? "done" : ""),
     ),
   )
   .join("")}</article><article>${events()}</article></div>`
  );
}
const fields = ["price", "seats", "projects", "leads", "credits", "flows"];
function plans() {
  return `${billingPanel()}<p>Monthly catalogue in INR. Manual requests require platform review. AI replies and follow-ups consume monthly credits. Workflow limits apply to published automations.</p>
 ${!s.u.admin && s.owner && s.f.plan === "Free" && !s.trial && settings.trialDays ? btn("Start " + settings.trialDays + "-day Growth trial", "trial") : ""}
 ${s.f?.requested ? "<p>Pending admin review · " + s.f.requested + "</p>" : ""}
 <div class="grid plans">${s.plans
   .map(
     (p) =>
       `<article><h3>${p.name} ${p.name === s.f?.plan ? "<em>Active</em>" : ""}</h3><h2>₹${fmt(p.price)}</h2>${
         s.u.admin
           ? form(
               "edit",
               '<input type="hidden" name="name" value="' +
                 p.name +
                 '">' +
                 fields
                   .map((k) => input(k, k, "number", 'value="' + p[k] + '"'))
                   .join(""),
               "Save limits",
             )
           : fields
               .slice(1)
               .map((k) => "<p>" + fmt(p[k]) + " " + k + "</p>")
               .join("") +
             (s.owner
               ? p.price
                 ? s.billing.providers.length
                   ? ""
                   : btn("Request " + p.name, "request", p.name)
                 : s.f.plan !== "Free" &&
                     !s.billing.subscription &&
                     !s.f.features?.length
                   ? btn("Switch to Free", "free")
                   : ""
               : "")
       }</article>`,
   )
   .join("")}</div>`;
}
function companies() {
  const overdue = s.agency.tasks.filter(
    (t) => !t.paused && t.level && !["Done", "Cancelled"].includes(t.status),
  );
  return (
    (overdue.length
      ? '<article class="late24"><h3>Agency escalation</h3><p>' +
        overdue.length +
        " overdue · " +
        overdue.filter((t) => t.level === 2).length +
        " critical</p>" +
        btn("Review queue", "nav", "Agency tasks") +
        "</article>"
      : "") +
    `${billingReview()}${s.estimates.length ? "<article><h3>Package estimates</h3>" + s.estimates.map(({ firm, quote: q }) => "<p>#" + firm + " · " + q.mode + " · " + q.cycle + " · " + q.currency + " " + fmt(q.total / 100) + " · " + esc(q.keys.join(", ")) + "</p>").join("") + "</article>" : ""}<div class="grid">${card("Companies", "Companies", s.firms.length, "")}${card("Activity", "Active trials", s.firms.filter((f) => !f.paused && f.expires && f.expires === f.trialEnd).length, "")}${card("Plans", "Plan requests", s.firms.filter((f) => f.requested).length, "")}</div>
 <article><h3>Workspace controls</h3><p>Assigning a plan replaces current access immediately. Paid tiers expire after 30 days.</p>${s.firms.map((f) => `<div class="row"><div><strong>#${f.id} · ${esc(f.name)}</strong><p>${f.paused ? "Suspended · " : ""}${f.plan} · ${f.seatsUsed} seats · ${f.expires ? date(f.expires) : "No expiry"} ${f.requested ? " · Requested " + f.requested : ""}</p></div>${form("assign", '<input type="hidden" name="id" value="' + f.id + '"><select aria-label="Plan" name="plan">' + s.plans.map((p) => "<option " + (p.name === (f.requested || f.plan) ? "selected" : "") + ">" + p.name + "</option>").join("") + "</select>", "Assign")}${btn(f.paused ? "Restore" : "Suspend", "pause", f.id, "ghost")}</div>`).join("") || "No workspaces yet."}</article>`
  );
}
function featureTab(name) {
  if (
    s?.access === "Read only" &&
    !["Overview", "Inventory", "Security", "Team", "Integrations"].includes(
      name,
    )
  )
    return false;
  if (
    s?.access === "Finance" &&
    ![
      "Overview",
      "Bookings",
      "Payments",
      "Security",
      "Team",
      "Integrations",
    ].includes(name)
  )
    return false;
  if (!s?.f?.features) return true;
  const keys = s.f.features;
  if (name === "Real Estate ERP")
    return s.f.erpTabs.some((v, i) => v && (s.owner || [0, 2, 5].includes(i)));
  if (name === "Lead conversion")
    return keys.includes("native_lite_crm") || keys.includes("lead_aggregator");
  if (name === "Performance Ads") return keys.includes("service_ads");
  if (name === "Content Factory")
    return keys.some((k) => ["service_social", "service_video"].includes(k));
  if (name === "Growth Hub") return keys.some((k) => k.startsWith("service_"));
  const rules = {
    "AI Sales": ["whatsapp_ai"],
    "Command Center": ["native_lite_crm"],
    "Sales performance": ["native_lite_crm"],
    Workforce: ["native_lite_crm"],
    Communication: ["call_digest"],
    Automations: ["lead_aggregator"],
    Pipeline: ["lead_aggregator", "native_lite_crm", "service_ads"],
    Inventory: [
      "inventory_clp",
      "whatsapp_ai",
      "microsite_costsheet",
      "eoi_queue",
    ],
    "Site visits": ["geo_checkin", "native_lite_crm"],
    Bookings: ["inventory_clp"],
    Payments: ["inventory_clp"],
    Brokers: ["cp_portal"],
  };
  return !rules[name] || rules[name].some((k) => keys.includes(k));
}
function content() {
  if (page === "Security") return securityPage();
  if (page === "Signup Delivery") return s.u.admin ? PlatformSignup.view(s.platformSignup) : "<article>Platform Super Admin access required.</article>";
  if (page === "Payment Setup") return s.u.admin ? FinanceConnections.payments(s.paymentSetup) : "<article>Platform Super Admin access required.</article>";
  if (page === "My assignments") return window.agencyBoard();
  if (s.locked)
    return "<article>Workspace unavailable. Check your seat or suspension status with the owner.</article>";
  if (page === "Real Estate ERP") return ERP.view();
  if (page === "Sales performance") return Revenue.view();
  if (page === "Lead conversion") return Conversion.view();
  if (page === "Performance Ads") return PerformanceAds.view();
  if (page === "Live channels") return Social.view();
  if (page === "Content Factory") return Factory.view();
  if (page === "AI Agency Manager") return Manager.panel();
  if (page === "Deliveries") return window.deliveries();
  if (page === "Packages") return window.quotePanel();
  if (page === "Agency tasks") return window.agencyBoard();
  if (page === "Companies") return companies();
  if (page === "Activity") return "<article>" + events() + "</article>";
  if (page === "Plans") return plans() + (s.owner ? window.quotePanel() : "");
  if (page === "Workforce") return crewPage();
  if (page === "Command Center") return ownerPanel();
  if (page === "Automations") return workflowPage();
  if (page === "Growth Hub" && s.growth) return GrowthHub.view();
  if (page === "Communication" && s.owner) return VoiceDesk.view();
  if (page === "AI Sales") return inbox();
  if (modules.includes(page)) return salesPage();
  if (page === "Team")
    return `<article><h3>Members</h3>${s.members.map((x) => '<div class="row">' + esc(x.email) + "<em>" + x.role + "</em>" + (s.owner && x.role === "Member" ? btn("Remove", "remove", x.user, "ghost") : "") + "</div>").join("")}</article>${s.owner ? "<article><h3>Invite a teammate</h3><p>Share the one-time code privately. It expires in 24 hours.</p>" + form("invite", input("Work email", "email", "email"), "Generate code") + (invite ? "<code>" + invite + "</code>" : "") + "</article>" : ""}`;
  if (page === "Integrations")
    return s.owner
      ? IntegrationDesk.view(s.bridge)
      : "<article>Managed by the workspace owner.</article>";
  return overview();
}
function render() {
  VoiceDesk.stop();
  const tabs = s.u.admin
    ? ["Companies", "Agency tasks", "Plans", "Activity", "Signup Delivery", "Payment Setup"]
    : [
        "Overview",
        ...(s.owner ? ["Command Center", "Workforce", "Communication"] : []),
        "AI Sales",
        "Sales performance",
        ...(s.owner ? ["Lead conversion"] : []),
        "Growth Hub",
        ...(s.owner
          ? ["Content Factory", "Live channels", "Performance Ads"]
          : []),
        "Real Estate ERP",
        ...(s.owner ? ["Automations"] : []),
        ...modules.filter(
          (name) =>
            s.owner ||
            (s.access === "Finance" &&
              ["Bookings", "Payments"].includes(name)) ||
            !["Bookings", "Payments", "Brokers"].includes(name),
        ),
        "Team",
        ...(s.owner ? ["Packages", "AI Agency Manager", "Deliveries"] : []),
        ...(s.u.agency ? ["My assignments"] : []),
        "Plans",
        "Integrations",
        "Activity",
      ];
  for (let i = tabs.length - 1; i >= 0; i--)
    if (!featureTab(tabs[i])) tabs.splice(i, 1);
  tabs.push("Security");
  if (s.setup && !(s.u.admin && ["Signup Delivery","Payment Setup"].includes(page))) {
    page = "Security";
    root.innerHTML =
      '<div class="wrap"><h2>Secure your admin account</h2>' +
      securityPage() +
      btn("Sign out", "logout") +
      "</div>";
    return;
  }
  if (!tabs.includes(page)) page = tabs[0];
  root.innerHTML = `<aside>${logo}<small>${s.u.admin ? "PLATFORM ADMIN" : "WORKSPACE"}</small><nav>${tabs.map((k) => btn(icon(k) + k, "nav", k, k === page ? "active" : "")).join("")}</nav><footer>${esc(s.u.email)} · #${s.u.id}${btn(icon("logout") + "Sign out", "logout")}</footer></aside>

 <div class="body"><header><h2>${page}</h2>${s.u.admin ? "<em>Super admin</em>" : '<select aria-label="Workspace" id="workspace">' + (s.u.firm ? "" : "<option disabled selected>Select workspace</option>") + s.companies.map((f) => '<option value="' + f.id + '" ' + (s.u.firm === f.id ? "selected" : "") + ">" + esc(f.name) + "</option>").join("") + "</select>"}</header><div class="wrap">${content()}${!s.u.admin && (page === "Team" || s.locked) ? "<article><h3>Join another workspace</h3>" + form("join", input("Invitation code", "invite"), "Join") + "</article>" : ""}</div></div>`;
  Manager.draw();
  if (page === "Growth Hub") GrowthHub.paint();
  const nav = document.querySelector("aside nav");
  const activeTab = nav?.querySelector(".active");
  if (activeTab && nav.scrollWidth > nav.clientWidth)
    nav.scrollLeft = activeTab.offsetLeft - nav.offsetLeft - 12;
  const chatLog = document.querySelector(".messages");
  if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
}
async function refresh() {
  s = await api("state");
  if (page === "Signup Delivery" && s.u.admin)
    s.platformSignup = await api("signupdelivery", { op: "state" });
  if (page === "Payment Setup" && s.u.admin) {
    s.paymentSetup = await api("paymentsetup", { op: "state" });
    s.paymentSetup.passkeyAvailable = await PlatformPasskeys.supported();
  }
  if (!featureTab(page)) page = "Overview";
  if (["Integrations", "Site visits"].includes(page) && s.owner && !s.locked)
    s.calendar = await api("workspacecalendar", { op: "state", workspace: s.u.firm });
  if (settings.workspaceSearchConsole && ["Integrations", "Growth Hub"].includes(page) && s.owner && !s.locked) {
    const workspace = s.u.firm;
    const searchConsole = await api("workspacesearchconsole", { op: "state", workspace });
    if (s?.u?.firm !== workspace) return;
    s.searchConsole = searchConsole; s.searchConsoleWorkspace = workspace;
  } else { s.searchConsole = null; s.searchConsoleWorkspace = null; }
  if (page === "Integrations" && s.owner && !s.locked) {

    s.finance = await api("finance", { op: "state" });
    s.leadSources = await api("leadsources", { op: "state" });
    s.desk = await api("opsdesk", { op: "state" });
    s.bridge = await api("bridge", { op: "state" });
    s.vendor = await api("vendor", { op: "state" });
    s.workspaceEmail = await api("workspaceemail", { op: "state", workspace: s.u.firm });
    s.buyerSMS = await api("buyerportalsms", { op: "state", workspace: s.u.firm });
    s.workspaceWA = await api("workspacewa", { op: "state", workspace: s.u.firm });
    s.localVoice = await api("localvoice", { op: "state", workspace: s.u.firm });
  }
  if (page === "Sales performance" && !s.u.admin && !s.locked)
    s.revenue = await api("revenue", { op: "state" });
  if (page === "Lead conversion" && s.owner && !s.locked)
    s.conversion = await api("conversion", { op: "state" });
  if (page === "Performance Ads" && s.owner && !s.locked)
    s.performance = await api("performance", { op: "state" });
  if (page === "Live channels" && s.owner && !s.locked)
    s.social = await api("social", { op: "state" });
  if (page === "Content Factory" && s.owner)
    s.factory = await api("factory", { op: "state" });
  if (page === "AI Agency Manager" && s.owner) {
    s.manager = [];
    for (const p of s.billing.packages.filter(
      (p) => p.campaign && p.status === "Active",
    )) {
      s.manager.push({
        ref: p.ref,
        ...(await api("manager", { op: "state", ref: p.ref })),
      });
    }
  }
  if (page === "Growth Hub" && s.crm && !s.locked)
    s.growth = await api("growth", { op: "state" });
  if (page === "Communication" && s.owner)
    s.comm = await api("comm", { op: "state" });
  if (page === "Real Estate ERP" && s.crm)
    s.operations = await api("erp", { op: "state" });
  if (!s.owner || page !== "Workforce" || s.u.firm !== crewView.firm)
    clearCrew();
  if (page === "Workforce" && s.owner) await loadCrew();
  if (!s.owner || s.u.firm !== ownerView.firm) resetOwner();
  if (page === "Command Center" && s.owner) await loadOwner();
  resetView();
  render();
}
async function act(a, v, d = {}) {
  if (busy) return;
  busy = true;
  try {
    if (page === "Automations" && ["nav", "switch", "logout"].includes(a)) {
      if (designer?.dirty && !confirm("Discard unsaved workflow changes?"))
        return;
      flowReset();
    }
    if (a === "security" && d.op === "revoke") {
      d.password = d.revokePassword;
      delete d.revokePassword;
    }
    if (a === "calendarfile") return calendarFile(v);
    if (a === "bridge" && ["erase", "case39"].includes(d.op))
      d.rev = s.crm.leads.find((l) => l.id === Number(d.lead))?.rev;
    if (a === "intake") {
      const workspace = s.u.firm;
      const file = d.file;
      if (!file || file.size > 50000) throw Error("Choose a CSV up to 50 KB.");
      const csv = await file.text();
      const preview = await api(a, { workspace, csv, op: "preview" });
      if (!preview.ready)
        return msg("No new leads. Duplicates skipped · " + preview.duplicates);
      if (
        !confirm(
          "Import " +
            preview.ready +
            " leads including " +
            preview.historical +
            " historical contacts? Skip " +
            preview.duplicates +
            " duplicates. No marketing consent will be added.",
        )
      )
        return;
      d = { workspace, csv, op: "import", expected: preview.ready };
    }
    if (a === "open") return openForm(v);
    if (a === "auth") return auth(v);
    if (a === "due36") {
      page = "Pipeline";
      await refresh();
      filter = "due";
      return render();
    }
    if (a === "review36") {
      page = "Automations";
      designer = null;
      flowTab =
        "Review (" +
        (s.automation.approvals.length + s.automation.reviews.length) +
        ")";
      return refresh();
    }
    if (["switch", "logout"].includes(a) && typeof WorkspaceSearchConsole !== "undefined") {
      WorkspaceSearchConsole.reset();
      s.searchConsole = null; s.searchConsoleWorkspace = null;
      const panel = root.querySelector("[data-gsc-panel]");
      if (panel) panel.textContent = a === "switch" ? "Loading the selected workspace…" : "Signing out…";
    }
    if (a === "growthsection") {
      page = "Growth Hub";
      history.replaceState(null, "", v === "SEO" ? "/growth-hub#seo" : "/growth-hub");
      return await refresh();
    }
    if (a === "nav") {
      page = v;
      if (v === "Growth Hub") history.replaceState(null, "", "/growth-hub");
      else if (v === "Integrations") history.replaceState(null, "", "/integrations");
      else if (v === "Signup Delivery") history.replaceState(null, "", "/signup-delivery");
      else if (["/signup-delivery", "/growth-hub", "/integrations"].includes(location.pathname)) history.replaceState(null, "", "/");
      invite = "";
      return await refresh();
    }
    if (
      ["assign", "pause", "free", "edit", "remove"].includes(a) &&
      !confirm("Apply this change immediately?")
    )
      return;
    if (a === "partnerlogin") {
      d.email = d.portalEmail;
      d.otp = d.portalOtp;
    }
    if (["signup", "googlelogin"].includes(a)) d.trial = d.trial === "on";
    if (a === "edit") for (const k of fields) d[k] = Number(d[k]);
    if (a === "request") d.plan = v;
    if (a === "remove") d.user = Number(v);
    if (a === "assign") d.id = Number(d.id);
    if (a === "pause")
      d = {
        id: Number(v),
        paused: !s.firms.find((f) => f.id === Number(v)).paused,
      };
    if (a === "switch") d.id = Number(v);
    if (
      a === "social" &&
      d.op === "disconnect" &&
      !confirm(
        "Disconnect this account and return its scheduled direct posts to preview?",
      )
    )
      return;
    if (a === "conversion" && d.op === "offer") {
      const [unit, price] = d.unit.split("/");
      d.unit = unit;
      d.price = price;
    }
    if (a === "factorycsv") return Factory.csv(v);
    if (a === "factorypreview") return await Factory.download(v, true);
    if (a === "factoryfile") return await Factory.download(v);
    if (a === "factory") {
      d.version = Number(d.version);
      if (
        d.op === "create" &&
        !confirm(
          "Generate this batch with up to 15 AI units? Drafts stay private until review.",
        )
      )
        return;
      if (
        d.op === "arm" &&
        !confirm(
          "Automatically send approved original revisions to the configured publishing relay when due?",
        )
      )
        return;
      if (
        d.op === "stop" &&
        !confirm(
          "Stop pending production? Existing Growth Hub items and schedules are retained.",
        )
      )
        return;
    }
    if (a === "clientreport") return ERP.download(await api("clientreport", d));
    if (
      a === "manager" &&
      d.op !== "pause" &&
      !confirm(
        d.op === "tracking"
          ? "Save the internal budget and tracking ID? A new network link is permanent."
          : d.op === "apply"
            ? "Apply the approved work to this campaign? SEO changes will be public on the project microsite."
            : d.op === "reset"
              ? "Replace the current draft using one AI unit?"
              : "Allow one AI unit per open assignment, including future monthly work and template fallback?",
      )
    )
      return;
    if (a === "packagepdf")
      return ERP.download(await api("packagepdf", { ref: v }));
    if (
      a === "acceptdelivery" &&
      d.op === "Approve" &&
      !confirm("Approve this delivery as complete?")
    )
      return;
    if (
      a === "staff" &&
      !confirm("Update agency access for account #" + d.uid + "?")
    )
      return;
    if (a === "checkout") {
      if (d.op === "package") d.recurring = d.recurring === "on";
      if (d.op === "package") d.quote = s.quote;
      const prompt =
        d.op === "package"
          ? (d.recurring
              ? "Confirm automatic " +
                s.quote.cycle.toLowerCase() +
                " renewal for "
              : "Continue to one-time checkout for ") +
            s.quote.currency +
            " " +
            (s.quote.total / 100).toFixed(2) +
            "? This replaces trial access on payment."
          : d.op === "cancel" || d.op === "stopPackage"
            ? "Cancel renewal at the end of this billing cycle?"
            : d.op === "plan"
              ? "Continue to monthly recurring checkout for " + d.plan + "?"
              : "Continue to one-time credit checkout?";
      if (!confirm(prompt)) return;
      d.amount = Number(d.amount);
      d.credits = Number(d.credits);
    }
    const pendingForm = root.querySelector(".entry form");
    const result = await api(a, d);
    if (result.challenge && result.channel) {
      if (pendingForm?.isConnected) signupChallenge(pendingForm, result);
      return;
    }
    if ((a === "bridge" || a === "vendor") && result.download)
      return IntegrationDesk.download(result);
    if (a === "bridge" && d.op === "inspect39") {
      document.querySelector("#review39").textContent =
        "Lead #" +
        d.lead +
        " · Holds " +
        (result.holds.join(", ") || "none") +
        " · Recipients " +
        (result.targets.join(",") || "none");
      return;
    }
    if (a === "bridge" && result.linkCode) {
      document.querySelector("#link32").textContent = result.linkCode;
      return;
    }
    if (result.url) {
      location.assign(result.url);
      return;
    }
    if (result.factor) return loginPrompt(result);
    if (result.qr) return setupFactor(result);
    if (result.codes) {
      root.innerHTML =
        '<article class="wrap"><h2>Save your recovery codes</h2><p>Store these privately. Each works once. Other sessions were signed out.</p>' +
        result.codes.map((c) => "<code>" + esc(c) + "</code>").join("") +
        btn("I saved my codes", "nav", "Security") +
        "</article>";
      return;
    }
    if (result.challenge) {
      const f = root.querySelector("form");
      for (const el of f.querySelectorAll("input")) el.readOnly = true;
      const button = f.querySelector("button");
      button.insertAdjacentHTML(
        "beforebegin",
        '<input type="hidden" name="challenge" value="' +
          esc(result.challenge) +
          '"><label>Email code · valid for 5 minutes<input name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8"></label>',
      );
      button.textContent = "Verify email";
      f.elements.code.focus();
      return;
    }
    if (a === "logout") return auth("login");
    invite = result.invite || "";
    if (["switch", "join"].includes(a) && !(a === "switch" && page === "Growth Hub" && location.hash === "#seo")) page = "Overview";
    await refresh();
    if (a === "signup" || (a === "googlelogin" && d.company))
      window.PillarHelp?.welcome();
    if (d.challenge && d.phone && ["signup", "googlelogin"].includes(a)) {
      msg(
        settings.signupVerification === "preview"
          ? "Account created. Welcome to " + settings.product + "."
          : "Welcome! Your account is ready.",
      );
      return;
    }
    if (!["signup", "login", "switch"].includes(a))
      msg(result.posting || "Changes saved");
  } catch (e) {
    msg(e.message);
  } finally {
    busy = false;
  }
}
root.onclick = (e) => {
  const localVoiceButton = e.target.closest("[data-lv-action]");
  if (localVoiceButton) return LocalVoiceSetup.click(localVoiceButton);
  const waButton = e.target.closest("[data-ww-action]");
  if (waButton) return WorkspaceWA.click(waButton);
  const buyerSMSButton = e.target.closest("[data-buyer-sms-action]");
  if (buyerSMSButton) return BuyerPortalSMS.click(buyerSMSButton);
  const searchConsoleButton = e.target.closest("[data-gsc-action]");
  if (searchConsoleButton) return WorkspaceSearchConsole.click(searchConsoleButton);
  const calendarButton = e.target.closest("[data-calendar-action]");
  if (calendarButton) return WorkspaceCalendar.click(calendarButton);
  const signupSetup = e.target.closest("[data-platform-setup]");
  if (signupSetup) {
    e.preventDefault();
    const setup = root.querySelector("#signup-verification");
    if (setup.matches("details")) setup.open = true;
    setup.querySelector("summary")?.focus();
    setup.scrollIntoView({ block: "start" });
    return;
  }
  const platformTest = e.target.closest("[data-platform-email-test]");
  if (platformTest) return PlatformSignup.submit(platformTest.closest("form"), "test");
  const platformEmailSave = e.target.closest("[data-platform-email-save]");
  if (platformEmailSave) return PlatformSignup.submit(platformEmailSave.closest("form"), "save-email");
  const emailButton = e.target.closest("[data-email-action]");
  if (emailButton) return WorkspaceEmail.click(emailButton);
  if (e.target.hasAttribute("data-pager29"))
    return Conversion.filter(+e.target.dataset.pager29);
  const exp = e.target.closest("[data-export]");
  if (exp) return Manager.download(exp).catch((e) => msg(e.message));
  const voice = e.target.closest("[data-vtab],[data-say],[data-rec]");
  if (voice) return VoiceDesk.click(voice).catch((e) => msg(e.message));
  const t = e.target.closest("[data-tab]");
  if (
    t &&
    t.tagName === "BUTTON" &&
    !t.dataset.wf &&
    t.closest(".opwrap,.board,.wrap") &&
    t.dataset.tab.match(/^\d+$/)
  )
    return ERP.open(+t.dataset.tab, t.dataset.selection).catch((err) =>
      msg(err.message),
    );
  const action = e.target.closest("[data-do]");
  if (action && action.closest(".opwrap"))
    return ERP.submit({
      op: action.dataset.do,
      ...JSON.parse(action.dataset.args),
    });

  const b = e.target.closest("button[data-a]");
  if (b?.dataset.a === "sales") return salesClick(b.dataset.v);
  if (b) act(b.dataset.a, b.dataset.v);
};
root.onsubmit = (e) => {
  e.preventDefault();
  if (e.target.dataset.a === "phase3") return FinanceConnections.submit(e.target);
  if (e.target.dataset.a === "leadsources") return LeadSources.submit(e.target);
  if (e.target.dataset.platformPasskey) return PlatformPasskeys.enroll(e.target);
  if (e.target.dataset.platformSignup) return PlatformSignup.submit(e.target);
  if (e.target.dataset.workspaceEmail) return WorkspaceEmail.submit(e.target);
  if (e.target.dataset.workspaceSearchConsole) return WorkspaceSearchConsole.submit(e.target);
  if (e.target.dataset.workspaceCalendar) return WorkspaceCalendar.submit(e.target);
  if (e.target.dataset.buyerSms) return BuyerPortalSMS.submit(e.target);
  if (e.target.dataset.workspaceWa) return WorkspaceWA.submit(e.target);
  if (e.target.dataset.localVoice) return LocalVoiceSetup.submit(e.target);
  if (e.target.id === "import31")
    return act("intake", null, {
      file: e.target.querySelector("input").files[0],
    });
  if (e.target.dataset.growth) return GrowthHub.submit(e.target);
  if (e.target.dataset.comm) return VoiceDesk.submit(e.target);
  if (e.target.dataset.erp)
    return ERP.read(e.target)
      .then(ERP.submit)
      .catch((err) => msg(err.message));
  if (e.target.id === "estimate") {
    const data = new FormData(e.target);
    return act("quote", null, {
      ...Object.fromEntries(data),
      keys: data.getAll("keys"),
    });
  }
  if (e.target.id === "biAsk")
    return biBusy(() => askOwner(e.target.elements.query.value));
  if (e.target.dataset.sales) return salesSubmit(e.target);
  if (["fields39", "plan39"].includes(e.target.id)) return;
  act(e.target.dataset.a, null, Object.fromEntries(new FormData(e.target)));
};
root.addEventListener("input", (e) => {
  if (typeof WorkspaceSearchConsole !== "undefined") WorkspaceSearchConsole.captureDraft(e.target);
  if (["query29", "kind29"].includes(e.target.id)) return Conversion.filter();
  if (e.target.id === "vaultfilter")
    for (const x of e.target.parentElement.querySelectorAll(".oprow"))
      x.style.display = x.textContent
        .toLowerCase()
        .includes(e.target.value.toLowerCase())
        ? ""
        : "none";
});
root.addEventListener("input", (e) => {
  if (["gmailAddress", "appPassword"].includes(e.target.name) && e.target.form?.dataset.platformSignup && !e.target.form.dataset.pending)
    PlatformSignup.provider(e.target.form);
});
root.onchange = (e) => {
  if (e.target.name === "provider" && e.target.form?.dataset.workspaceEmail) return WorkspaceEmail.provider(e.target.form);
  if (e.target.name === "provider" && e.target.form?.dataset.platformSignup) return PlatformSignup.provider(e.target.form);
  if (e.target.form?.dataset.a === "performance" && e.target.name === "network")
    for (const el of e.target.form.querySelectorAll("fieldset"))
      el.disabled = el.hidden = el.dataset.network !== e.target.value;
  if (e.target.name === "channel" && e.target.form?.dataset.a === "factory") {
    const format = e.target.form.elements.format,
      shorts = e.target.value === "YouTube";
    if (shorts) format.value = "Reel";
    for (const o of format.options) o.disabled = shorts && o.value !== "Reel";
  }
  if (e.target.hasAttribute("data-scan"))
    ERP.scan(e.target).catch((err) => msg(err.message));
  if (e.target.id === "workspace") act("switch", e.target.value);
};
(async () => {
  const route = location.hash;
  if (["#google-search-console", "#search-console-error", "#calendar-connected", "#calendar-error", "#buyer-portal-sms", "#workspace-whatsapp", "#local-twilio-voice"].includes(route)) page = "Integrations";
  if (route === "#seo" && location.pathname === "/growth-hub") page = "Growth Hub";
  if (route && location.pathname !== "/social" && !(route === "#seo" && location.pathname === "/growth-hub"))
    history.replaceState(null, "", "/");
  settings = await api("features");
  if (settings.workspaceSearchConsole && typeof WorkspaceSearchConsole === "undefined") {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/workspace-search-console.js";
      script.onload = resolve;
      script.onerror = () => reject(Error("Search Console screen could not load. Reload the page."));
      document.head.append(script);
    });
  }
  googleEnabled = settings.google;
  logo = '<div class="logo"><i></i>' + esc(settings.product) + "</div>";
  if (location.pathname === "/integrations") page = "Integrations";
  if (location.pathname === "/payment-setup") page = "Payment Setup";
  if (location.pathname === "/communication") page = "Communication";
  if (location.pathname === "/signup-delivery") page = "Signup Delivery";
  if (location.pathname === "/growth-hub") page = "Growth Hub";
  if (location.pathname === "/revenue") page = "Sales performance";
  if (location.pathname === "/conversion") page = "Lead conversion";
  if (location.pathname === "/performance") page = "Performance Ads";
  if (location.pathname === "/social") page = "Live channels";
  if (location.pathname === "/factory") page = "Content Factory";
  if (location.pathname === "/configure") page = "Packages";
  if (route === "#billing") page = "Plans";
  try {
    await refresh();
  } catch (e) {
    if (!root.innerHTML) throw e;
  }
  if (location.pathname === "/social" && route)
    history.replaceState(null, "", "/social");
  if (route === "#help") window.PillarHelp?.open();
  if (route === "#google") await afterGoogle();
  if (route === "#google-error")
    msg("Google sign-in expired or was cancelled.");
  if (["#google-search-console", "#search-console-error"].includes(route)) {
    document.querySelector("#google-search-console")?.scrollIntoView({ block: "start" });
    msg(route === "#search-console-error" ? "Search Console authorization failed or expired. Review the setup card and connect again." : "Search Console: select an authorized property, check connection and sync your dates.");
  }
  if (route === "#calendar-connected") {
    msg("Google access saved. Check connection, then Enable sync.");
    document.getElementById("google-calendar")?.scrollIntoView({ block: "start" });
  }
  if (route === "#calendar-error") msg("Google Calendar authorization was cancelled or expired. Connect again from Business tools.");
  if (route === "#buyer-portal-sms") document.getElementById("buyer-portal-sms")?.scrollIntoView({ block: "start" });
  if (route === "#workspace-whatsapp") document.getElementById("workspace-whatsapp")?.scrollIntoView({ block: "start" });
  if (route === "#local-twilio-voice") document.getElementById("local-twilio-voice")?.scrollIntoView({ block: "start" });
})().catch((e) => msg(e.message));
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => console.warn("Offline screen unavailable"));
