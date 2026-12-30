let currentThread = 0,
  showHot = false;
const aiButton = (label, v, style = "ghost") => btn(label, "sales", v, style);
function inbox() {
  const a = s.sales,
    c = s.crm;
  const rows = a.threads.filter((x) => !showHot || x.score >= 65);
  const t = rows.find((x) => x.id === currentThread) || rows[0];
  currentThread = t?.id || 0;
  const profile = t ? JSON.parse(t.profile) : {};
  const meter =
    '<div class="stats">' +
    [
      ["Conversations", a.threads.length],
      ["Hot leads", a.threads.filter((x) => x.score >= 65).length],
      ["Follow-ups", a.threads.filter((x) => x.due).length],
      ["Human review", a.threads.filter((x) => x.mode === "Human").length],
      ["Monthly credits used", a.used + " / " + s.f.credits],
      ["Wallet", fmt(a.wallet)],
    ]
      .map(
        ([l, v]) =>
          "<div><small>" + l + "</small><strong>" + v + "</strong></div>",
      )
      .join("") +
    "</div>";
  const heading =
    '<div class="tools"><p>' +
    (a.connected
      ? "WhatsApp inbound configured"
      : "Local pilot · No WhatsApp delivery") +
    "</p>" +
    aiButton("Refresh inbox", "refresh") +
    aiButton(showHot ? "All leads" : "Hot only", "filter") +
    aiButton("+ Test chat", "new", "") +
    "</div>";
  const contacts = rows
    .map((x) =>
      aiButton(
        "<div><strong>" +
          esc(leadName(x.lead)) +
          "</strong><small>" +
          x.channel +
          " · " +
          x.mode +
          "</small></div><em>" +
          x.score +
          "</em>",
        "select:" + x.id,
        x.id === currentThread ? "chosen" : "ghost",
      ),
    )
    .join("");
  const library = s.owner
    ? '<article class="kb"><div class="tools"><h3>Project knowledge</h3>' +
      aiButton("+ PDF", "pdf") +
      "</div>" +
      a.docs
        .map((d) =>
          aiButton(
            "<div>" +
              esc(d.name) +
              "<small>" +
              esc(titleOf("projects", d.project)) +
              " · " +
              (d.approved ? "Published" : "Draft") +
              "</small></div>",
            "doc:" + d.id,
          ),
        )
        .join("") +
      "<p>Check PDF text and OCR against the original before publishing. Stock and prices come from Inventory.</p></article>"
    : "";
  const bubbles = t
    ? a.turns
        .filter((x) => x.thread === t.id)
        .map(
          (x) =>
            '<div class="bubble ' +
            x.role +
            '"><small>' +
            esc(x.role) +
            " · " +
            esc(x.origin) +
            " · " +
            stamp(x.at) +
            (x.delivery !== "Local" ? " · " + esc(x.delivery) : "") +
            "</small><div>" +
            esc(x.body) +
            "</div></div>",
        )
        .join("")
    : "";
  const meta = t
    ? '<div class="tools"><strong>' +
      esc(leadName(t.lead)) +
      " · " +
      t.channel +
      "</strong><em>" +
      t.mode +
      "</em>" +
      (t.mode !== "Stopped"
        ? aiButton(
            t.mode === "Human" ? "Resume AI" : "Take over",
            "mode:" + (t.mode === "Human" ? "Auto" : "Human"),
          )
        : "") +
      "</div><details><summary>Score " +
      t.score +
      "/100 · " +
      (t.score >= 65 ? "Hot" : t.score >= 35 ? "Warm" : "Cold") +
      " · " +
      (t.due
        ? "Follow-up " + stamp(t.due)
        : t.consent
          ? "Opted in"
          : "No follow-up scheduled") +
      "</summary><p>" +
      Object.entries(profile.reasons || {})
        .map(([k, v]) => esc(k) + " +" + v)
        .join(" · ") +
      "</p></details>"
    : "";
  const canType = t && (t.channel === "Pilot" || t.mode === "Human");
  const qualification = profile.qualification && (!profile.enquiryLink || (!profile.enquiryLinkBlocked && profile.qualification.enquiry === profile.enquiryLink.enquiry)) ? '<article><h4>Confirmed property enquiry requirements</h4><p>Enquiry #' + esc(profile.qualification.enquiry) + ' · Chat: ' + esc(profile.qualification.status || 'Open') + '</p>' + Object.entries(profile.qualification.facts || {}).map(([field,value]) => '<p><strong>' + esc(({bhk:'BHK',budgetRange:'Budget / range',unitPreference:'Unit preference',purchaseTimeline:'Purchase timeline',visitInterest:'Visit interest'})[field] || field) + ':</strong> ' + esc(value) + '</p>').join('') + '</article>' : '';
  const composer = canType
    ? `<form data-sales="compose"><div class="tools">${t.channel === "Pilot" && t.mode === "Human" ? choose("Send as", "sender", ["Buyer", "Staff"]) : "<small>" + (t.channel === "Pilot" ? "Simulate buyer" : "Staff reply") + "</small>"}${t.channel === "Pilot" ? '<label class="voice">Voice note<input aria-label="Voice note" type="file" accept="audio/*" id="audio-note"></label>' : ""}</div><div class="tools"><input type="text" name="text" maxlength="2000" required autocomplete="off" placeholder="${t.mode === "Stopped" ? "Type START to opt in" : "Ask about a project or request a visit…"}"><button>Send →</button></div></form>`
    : "";
  const empty =
    '<div class="empty"><h2>Try a buyer conversation</h2><p>Create a test chat with a fictional number. Ask for a 2 BHK under 80 lakh, request a visit and type CONFIRM to reserve the offered slot.</p>' +
    aiButton("Start test chat", "new", "") +
    "</div>";
  return (
    meter +
    heading +
    '<div class="inbox"><div><article class="kb"><h3>Inbox</h3>' +
    (contacts || "<p>No conversations yet.</p>") +
    "</article>" +
    library +
    '</div><article class="chat">' +
    (t
      ? meta + qualification +
        '<div class="messages">' +
        (bubbles ||
          "<p>Send a simulated buyer message below. These chats create CRM records in this workspace.</p>") +
        "</div>" +
        composer
      : empty) +
    "</article></div>"
  );
}
function salesDialog(title, body, op, label) {
  modal.innerHTML =
    '<div class="tools"><h3>' +
    title +
    '</h3><button class="ghost" type="button" aria-label="Close">×</button></div><form data-sales="' +
    op +
    '">' +
    body +
    '<div role="alert" class="error"></div><button>' +
    label +
    "</button></form>";
  modal
    .querySelector("[data-a=sales]")
    ?.addEventListener("click", (e) => salesClick(e.currentTarget.dataset.v));
  modal.querySelector("button").onclick = () => modal.close();
  modal.querySelector("form").onsubmit = (e) => {
    e.stopPropagation();
    e.preventDefault();
    salesSubmit(e.target);
  };
  modal.showModal();
}
async function salesTask(fn) {
  if (busy) return;
  busy = true;
  const el = document.querySelector(".chat");
  el?.setAttribute("aria-busy", "true");
  try {
    await fn();
  } catch (e) {
    if (modal.open && modal.querySelector(".error"))
      modal.querySelector(".error").textContent = e.message;
    else msg(e.message);
  } finally {
    busy = false;
    el?.removeAttribute("aria-busy");
  }
}
const aiApi = (b) => api("ai", { ...b, workspace: s.f.id });
async function salesClick(v) {
  return salesTask(async () => {
    const [op, val] = v.split(":");
    if (op === "new")
      return salesDialog(
        "Pilot conversation",
        "<p>Use synthetic data. The pilot creates real records in this workspace. Use a separate test company.</p>" +
          box("Buyer name", "name") +
          box("Test phone", "phone"),
        "new",
        "Open chat",
      );
    if (op === "pdf") {
      if (!s.crm.projects.length)
        return msg("Create a project in Inventory first.");
      return salesDialog(
        "Extract brochure",
        choose(
          "Project",
          "project",
          s.crm.projects.map((x) => [x.id, x.name]),
        ) +
          '<label>PDF · up to 10 scanned pages · max 8 MB<input type="file" required name="pdf" accept="application/pdf"></label>',
        "pdf",
        "Extract to draft",
      );
    }
    if (op === "doc") {
      const doc = await aiApi({ op: "read", doc: val });
      return salesDialog(
        "Review project facts",
        "<strong>" +
          esc(doc.name) +
          "</strong><small>Keep verified public facts only. Remove prices, outdated claims and personal information.</small>" +
          hidden("doc", val) +
          '<textarea name="body" rows="12" required maxlength="60000">' +
          esc(doc.body) +
          '</textarea><label class="check"><input type="checkbox" name="approved" ' +
          (doc.approved ? "checked" : "") +
          "> Publish approved content</label>" +
          aiButton("Delete document", "delete:" + val),
        "publish",
        "Save review",
      );
    }
    if (op === "delete" && confirm("Delete this document?"))
      await aiApi({ op: "delete", doc: val });
    if (op === "mode")
      await aiApi({ op: "mode", mode: val, thread: currentThread });
    if (op === "select") currentThread = Number(val);
    if (op === "filter") showHot = !showHot;
    await refresh();
  });
}
async function readMedia(file, kind) {
  if (!file?.size || file.size > 8388608)
    throw Error("Select a file up to 8 MB.");
  const bytes = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(Error("Could not open file"));
    reader.readAsDataURL(file);
  });
  return (
    await api("media", {
      kind,
      bytes,
      workspace: s.f.id,
      language: window.PillarVoice?.prefs().mic,
    })
  ).text;
}
document.addEventListener("change", (e) => {
  if (e.target.id === "audio-note" && e.target.files[0])
    salesTask(async () => {
      const input = e.target.form.elements.text;
      input.value = await readMedia(e.target.files[0], "voice");
      input.dataset.voice = "yes";
      msg("Check the transcript before sending.");
    });
});
function salesSubmit(form) {
  return salesTask(async () => {
    const d = Object.fromEntries(new FormData(form)),
      op = form.dataset.sales;
    if (op === "new") {
      currentThread = (await aiApi({ ...d, op })).id;
      showHot = false;
    }
    if (op === "pdf") {
      const body = await readMedia(d.pdf, "pdf");
      await aiApi({
        op: "document",
        project: d.project,
        name: d.pdf.name,
        body,
      });
      msg("Draft extracted. Open it to review and publish.");
    }
    if (op === "publish")
      await aiApi({ ...d, op, approved: d.approved === "on" });
    if (op === "compose") {
      const t = s.sales.threads.find((x) => x.id === currentThread);
      const staff = d.sender === "Staff" || t.channel === "WhatsApp";
      await aiApi({
        op: staff ? "staff" : "message",
        thread: t.id,
        text: d.text,
        voice: form.elements.text.dataset.voice === "yes",
      });
    }
    await refresh();
  });
}
