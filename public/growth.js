const GrowthHub = (() => {
  const {
    e,
    h,
    cash,
    when,
    input,
    number,
    select,
    card,
    row,
    empty,
    download,
  } = ERP;
  const guest = location.pathname === "/review",
    key = guest ? location.hash.slice(1) : "";
  const root = document.querySelector("main");
  let tab = guest ? "Calendar" : "Performance",
    selected,
    workspace,
    editing,
    working = false,
    c,
    owner = false,
    d,
    toastTimer,
    period;
  const form = (op, body, label) =>
    '<form class="opform" data-growth="' +
    op +
    '">' +
    body +
    "<button>" +
    e(label) +
    "</button></form>";
  const area = (name, label, text = "", max = 600) =>
    '<label class="ghwide">' +
    e(label) +
    '<textarea required rows="3" name="' +
    name +
    '" maxlength="' +
    max +
    '">' +
    e(text) +
    "</textarea></label>";
  const action = (op, label, args = {}, primary = false) =>
    '<button type="button" class="' +
    (primary ? "" : "ghost") +
    '" data-gh="' +
    op +
    '" data-info="' +
    e(JSON.stringify(args)) +
    '">' +
    e(label) +
    "</button>";
  const toggle = (name, label, on) =>
    '<label class="check"><input type="checkbox" name="' +
    name +
    '" ' +
    (on ? "checked" : "") +
    ">" +
    e(label) +
    "</label>";
  const upload = (required = false) =>
    '<label class="ghwide">Media · PNG, JPEG, MP4' +
    (required ? " or PDF" : "") +
    ' · 8 MB<input name="media" type="file" accept="image/jpeg,image/png,video/mp4' +
    (required ? ",application/pdf" : "") +
    '" ' +
    (required ? "required" : "") +
    "></label>";
  const money = (n) => (n == null ? "—" : cash(n));
  const stats = (items) =>
    '<div class="ghstats">' +
    items
      .map(
        ([k, v]) =>
          "<div><small>" + e(k) + "</small><strong>" + e(v) + "</strong></div>",
      )
      .join("") +
    "</div>";
  const cols = (left, right) =>
    '<div class="opgrid"><div>' + left + "</div><div>" + right + "</div></div>";
  const allowed = (k) => c?.services.includes(k);
  const status = (t) => "<em>" + e(t) + "</em>";
  const localDate = (n) =>
    new Date(n - new Date(n).getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  const dated = (n) => new Date(n + 19800000).toISOString().slice(0, 10);
  function tell(text) {
    if (!guest) return msg(text);
    const toast = document.querySelector("[role=status]");
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast.hidden = true), 5000);
  }
  async function send(b) {
    if (!guest) return api("growth", { workspace, campaign: c?.ref, ...b });
    const response = await fetch("/api/review", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...b, key }),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    return data;
  }
  function create() {
    const fields =
      select(
        "Project",
        "project",
        s.crm.projects.map((p) => [p.id, p.name]),
      ) +
      input("Campaign name", "name") +
      select("Attribution", "network", ["Meta", "Google", "Organic"]) +
      input("Exact campaign ID or organic code", "external") +
      select(
        "Assigned editor",
        "editor",
        s.members.slice(0, s.f.seats).map((m) => [m.user, m.email]),
      ) +
      limits() +
      ["ads", "seo", "social", "video"]
        .filter((k) => !s.f.features || s.f.features.includes("service_" + k))
        .map((k) =>
          toggle(
            k,
            "Enable " + k,
            !s.quote?.keys.some((x) => x.startsWith("service_")) ||
              s.quote.keys.includes("service_" + k),
          ),
        )
        .join("");
    return card(
      "Start a campaign",
      "Choose pilot services. Your saved package prefills the checklist. No charge is made.",
      s.crm.projects.length
        ? form("create", fields, "Create campaign")
        : "<p>Add a project to the CRM first.</p>",
    );
  }
  function limits(x) {
    return (
      number("Budget ₹", "budget", x ? x.budget / 100 : 25000) +
      number("Posts / month", "posts", x?.posts ?? 15) +
      number("Reels / month", "reels", x?.reels ?? 12)
    );
  }
  function brief() {
    const x = c.brief || {};
    const fields =
      area("goal", "Campaign objective", x.goal, 450) +
      area("audience", "Target audience", x.audience, 350) +
      input("Footage folder · optional", "drive", x.drive, "url", true) +
      input("Account access status", "access", x.access);
    return cols(
      card(
        "Kickoff brief",
        x.submitted
          ? "Updated " + when(x.submitted)
          : "Add the campaign objective and access status. Never enter passwords or tokens.",
        guest || owner
          ? form("brief", fields, "Save brief")
          : "<p>" +
              e(x.goal) +
              "<br>" +
              e(x.audience) +
              "<br>" +
              e(x.access) +
              "<br>" +
              e(x.drive) +
              "</p>",
      ),
      card(
        "Shared assets",
        "Only upload material intended for everyone with this campaign link.",
        form(
          "asset",
          input("Asset label", "name") + upload(true),
          "Add asset",
        ) +
          c.assets
            .map((x) =>
              row(
                x.name,
                when(x.at),
                action("assetFile", "Download", { ref: x.ref }),
              ),
            )
            .join(""),
      ),
    );
  }
  function overview() {
    const m = c.metrics;
    const summary = m
      ? stats([
          ["Spend", money(m.spend)],
          ["Clicks", m.clicks],
          ["CRM leads", m.leads],
          ["Verified", m.verified],
          ["Visits", m.visits],
          ["Completed", m.completed],
          ["Cost / verified lead", money(m.cpl)],
          ["Cost / visit", money(m.cpv)],
          ["Bookings", m.bookings],
          ["Booked value", money(m.revenue)],
          ["ROAS", m.roas ? m.roas + "×" : "—"],
          ["Budget left", money(c.budget - m.spend)],
        ]) +
        card(
          "Attribution",
          "Matched by network and campaign ID plus verified CRM leads. Visits include upcoming appointments and completed visits. Booking value excludes cancellations.",
          m.spend > c.budget ? "<strong>Budget exceeded</strong>" : "",
        )
      : "";
    const changes = c.cards
      .flatMap((x) => x.history.map((y) => ({ ...y, name: x.headline })))
      .sort((a, b) => b.at - a.at)
      .slice(0, 8);
    const feed =
      (!guest && c.tasks?.length
        ? card(
            "Agency inbox",
            "Assigned campaign updates",
            c.tasks
              .map((x) =>
                row(
                  x.text,
                  when(x.at),
                  action("done", "Mark read", { ref: x.ref }),
                ),
              )
              .join(""),
          )
        : "") +
      card(
        "Delivery activity",
        "Latest decisions and edits",
        changes
          .map((x) =>
            row(
              x.name + " · " + x.status,
              when(x.at) + " · " + x.by + " · " + x.comment,
            ),
          )
          .join("") || empty,
      );
    if (guest || !owner) return summary + feed;
    const billing = m
      ? card(
          "Record promotion spend",
          "Enter a new increment, not the cumulative total. Expense entries also update Command Center.",
          form(
            "spend",
            input("Unique expense reference", "reference") +
              number("Amount ₹", "amount") +
              number("Clicks", "clicks"),
            "Record spend",
          ) +
            form(
              "verify",
              select(
                "Verified CRM lead",
                "lead",
                s.crm.leads
                  .filter((l) => !c.verified.includes(l.id))
                  .map((l) => [l.id, l.name + " #" + l.id]),
              ),
              "Verify attribution",
            ),
        )
      : "";
    return (
      summary +
      cols(
        feed + billing,
        card(
          "Campaign settings",
          c.network + " · " + c.external,
          form("limits", limits(c), "Update limits") +
            action("toggle", c.active ? "Pause campaign" : "Resume campaign"),
        ) +
          card(
            "Client access",
            c.expires
              ? "Link expires " + when(c.expires)
              : "Create a private link valid for seven days. Anyone with it can review this campaign and access shared assets.",
            action(
              "invite",
              c.expires ? "Replace review link" : "Create review link",
              {},
              true,
            ) +
              action("revoke", "Revoke link") +
              '<div id="reviewLink"></div>',
          ),
      )
    );
  }
  function studio() {
    const r = c.cards.find((x) => x.ref === editing) || {};
    const kinds = [
      ...(allowed("social") ? ["Post"] : []),
      ...(allowed("video") ? ["Reel"] : []),
    ];
    const gen =
      select("Format", "kind", kinds, r.kind) +
      select(
        "Channel",
        "channel",
        ["Instagram", "Facebook", "LinkedIn", "YouTube"],
        r.channel,
      ) +
      select("Language", "language", ["English", "Hindi", "Hinglish"]) +
      area(
        "prompt",
        "Creative brief",
        c.brief?.goal || "Introduce the project and invite a visit.",
      ) +
      action("generate", "Generate copy", {}, true) +
      '<p id="ghEngine"></p>';
    const fields =
      h("ref", r.ref || "") +
      h("rev", r.rev || 0) +
      gen +
      input("Headline", "headline", r.headline) +
      area("caption", "Caption or reel script", r.caption, 1800) +
      input("Call to action", "cta", r.cta || "Plan a site visit") +
      select("Palette", "theme", ["Jade", "Clay", "Midnight"], r.theme) +
      input(
        "Publish time · device local",
        "due",
        localDate(r.due > Date.now() ? r.due : Date.now() + dayMs),
        "datetime-local",
      ) +
      upload() +
      (allowed("video")
        ? '<details class="ghwide"><summary>Trim a reel before saving</summary><label><input type="checkbox" name="trim38"> Center crop to portrait and remove audio</label><label>Start in seconds<input type="number" name="from38" value="0" min="0" max="600" step="0.1"></label><label>Length in seconds<input type="number" name="length38" value="10" min="3" max="60"></label></details>'
        : "") +
      (r.file
        ? toggle(
            "replace",
            "Regenerate poster instead of keeping previous media",
            r.kind === "Post",
          )
        : "");
    return cols(
      card(
        r.rev ? "Edit version " + r.rev : "Creative studio",
        "Each generation uses one AI credit. Check all property claims. Reels need an edited MP4 before submission.",
        form("draft", fields, "Save draft") +
          (r.rev ? action("new", "New creative") : ""),
      ),
      card(
        "Poster preview",
        "1080 × 1350 · generated from the headline, project and CTA. Upload an image to replace this artwork.",
        '<canvas id="ghPoster" width="1080" height="1350"></canvas>' +
          action("png", "Download poster PNG"),
      ),
    );
  }
  const dayMs = 86400000;
  function paint() {
    const el = document.querySelector("#ghPoster");
    if (!el) return;
    const get = (n) =>
      document.querySelector("[data-growth=draft] [name=" + n + "]").value;
    const ctx = el.getContext("2d"),
      [dark, light, accent] = {
        Jade: ["#0b3937", "#e7efe3", "#e1bd77"],
        Clay: ["#753726", "#ffedd8", "#ffa970"],
        Midnight: ["#112244", "#e9eff8", "#9bbfff"],
      }[get("theme")];
    const rect = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    const label = (text, x, y, font, color, width = 920) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(text, x, y, width);
    };
    rect(0, 0, 1080, 1350, dark);
    rect(76, 80, 54, 6, accent);
    label(
      c.projectName.toUpperCase(),
      156,
      96,
      "bold 32px sans-serif",
      light,
      820,
    );
    const words = (get("headline") || c.projectName).split(/\s+/);
    let lines = [""];
    ctx.font = "92px Georgia";
    for (const word of words) {
      if (
        lines.at(-1) &&
        ctx.measureText(lines.at(-1) + " " + word).width > 916 &&
        lines.length < 4
      )
        lines.push("");
      lines[lines.length - 1] = (lines.at(-1) + " " + word).trim();
    }
    lines.forEach((l, i) => label(l, 74, 239 + i * 101, "92px Georgia", light));
    ctx.beginPath();
    ctx.arc(get("theme") === "Clay" ? 290 : 820, 750, 170, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    if (get("theme") === "Midnight") {
      for (let i = 0; i < 36; i++)
        rect(75 + i * 26, 610 + ((i * 89) % 185), 4, 4, light);
    }
    const skyline =
      get("theme") === "Clay"
        ? [
            [-10, 991, 380],
            [370, 846, 346],
            [720, 704, 385],
          ]
        : get("theme") === "Midnight"
          ? [
              [-8, 915, 170],
              [190, 750, 182],
              [397, 642, 220],
              [636, 897, 262],
              [920, 953, 200],
            ]
          : [
              [-22, 875, 265],
              [280, 666, 310],
              [585, 805, 255],
              [872, 958, 250],
            ];
    for (const [x, y, w] of skyline) {
      rect(x, y, w, 1120 - y, light);
      rect(x + w * 0.72, y, w * 0.28, 1120 - y, accent);
      for (let k = y + 25; k < 1090; k += 54) {
        rect(x + 14, k, w * 0.65, 32, dark);
        for (let q = x + 44; q < x + w * 0.68; q += 46)
          rect(q, k, 4, 32, light);
      }
    }
    rect(0, 1110, 1080, 240, light);
    label(get("cta"), 75, 1220, "bold 51px sans-serif", dark);
    label(
      c.registration || "Contact the project team for details",
      78,
      1300,
      "29px sans-serif",
      dark,
    );
  }
  function creative(r) {
    const args = { ref: r.ref, rev: r.rev },
      controls = [];
    if (r.file)
      controls.push(
        action("file", "Preview media", args),
        action("download", "Download", args),
      );
    if (
      !guest &&
      [
        "Draft",
        "Awaiting approval",
        "Changes requested",
        "Scheduled",
        "Cancelled",
      ].includes(r.status)
    )
      controls.push(action("edit", "Edit", args));
    if (!guest && r.status === "Draft")
      controls.push(action("submit", "Send for approval", args, true));
    if ((guest || owner) && r.status === "Awaiting approval")
      controls.push(
        action("approve", "Approve & schedule", args, true),
        "<details><summary>Request changes</summary>" +
          form(
            "revise",
            h("ref", r.ref) +
              h("rev", r.rev) +
              input("Revision comment", "comment") +
              input("Time in seconds", "seconds", "", "number", true),
            "Request revision",
          ) +
          "</details>",
      );
    if (
      !guest &&
      ["Draft", "Awaiting approval", "Scheduled", "Changes requested"].includes(
        r.status,
      )
    )
      controls.push(action("cancel", "Cancel", args));
    if (!guest && owner && d.bridge && !r.live && r.status === "Scheduled")
      controls.push(
        form(
          "enable",
          h("ref", r.ref) +
            h("rev", r.rev) +
            input("Type PUBLISH for live relay", "confirm"),
          "Enable relay",
        ),
      );
    if (
      !guest &&
      owner &&
      ["Previewed", "Accepted", "Review delivery"].includes(r.status)
    )
      controls.push(
        form(
          "publish",
          h("ref", r.ref) +
            h("rev", r.rev) +
            input("Published post URL", "permalink", "", "url"),
          "Confirm published",
        ),
      );
    return (
      '<article data-piece="' +
      r.ref +
      '"><small>' +
      e(when(r.due)) +
      " · " +
      e(r.channel) +
      " · " +
      e(r.kind) +
      " · v" +
      r.rev +
      "</small><h3>" +
      e(r.headline) +
      "</h3>" +
      status(r.status) +
      (r.live ? status(r.direct ? "Direct delivery" : "Live relay") : "") +
      '<div class="ghMedia"></div><p class="ghCopy">' +
      e(r.caption) +
      "</p><strong>" +
      e(r.cta) +
      '</strong><div class="ghButtons">' +
      controls.join("") +
      "</div>" +
      r.history
        .slice()
        .reverse()
        .map(
          (x) =>
            '<p class="ghNote">' +
            e(
              x.by +
                " · v" +
                x.rev +
                " · " +
                when(x.at) +
                " · " +
                x.status +
                (x.seconds != null ? " @ " + x.seconds + "s" : "") +
                " " +
                x.comment,
            ) +
            "</p>",
        )
        .join("") +
      "</article>"
    );
  }
  function calendar() {
    const items = c.cards.filter((x) => dated(x.due).startsWith(period || ""));
    const days = [...new Set(items.map((x) => dated(x.due)))];
    return (
      '<div class="ghMonth">' +
      input("Calendar month · IST", "ghMonth", period, "month") +
      action("all", "All dates") +
      "</div>" +
      (period
        ? days
            .map(
              (day) =>
                "<h3>" +
                e(day) +
                '</h3><div class="ghTiles">' +
                items
                  .filter((x) => dated(x.due) === day)
                  .map(creative)
                  .join("") +
                "</div>",
            )
            .join("")
        : '<div class="ghTiles">' + items.map(creative).join("") + "</div>") +
      (!items.length ? empty : "")
    );
  }
  function seo() {
    const x = c.seo,
      m = x.metadata || {};
    const rank = x.records
      .map((r) =>
        row(
          r.period + " · " + r.keyword + " · #" + r.position,
          r.organic +
            " organic visits · " +
            r.calls +
            " calls · " +
            r.directions +
            " directions · " +
            (r.blog ? "Blog ✓ " : "") +
            (r.backlink ? "Backlink ✓" : ""),
        ),
      )
      .join("");
    return cols(
      card(
        "Microsite audit",
        x.slug
          ? "/p/" + x.slug
          : "Publish the project microsite in Real Estate ERP.",
        x.tasks.map(([k, v]) => row((v ? "✓ " : "○ ") + k, "")).join("") +
          (owner && x.slug
            ? form(
                "seo",
                input("Search title", "title", x.title) +
                  area("description", "Meta description", x.description, 220) +
                  input(
                    "Buyer question",
                    "question",
                    m.question || "How can I arrange a visit?",
                  ) +
                  area(
                    "answer",
                    "Public answer",
                    m.answer ||
                      "Contact the project team to arrange a site visit.",
                  ) +
                  action("suggest", "Suggest metadata"),
                "Publish SEO changes",
              )
            : ""),
      ),
      card(
        "Local search & Business Profile",
        "Monthly snapshots. Re-entering the same keyword and month replaces its values.",
        (guest
          ? ""
          : form(
              "report",
              input("Month", "period", c.month, "month") +
                input("Local keyword", "keyword") +
                number("Position", "position", 1) +
                number("Organic visits", "organic") +
                number("Business calls", "calls") +
                number("Directions", "directions") +
                input("Published blog", "blog", "", "url", true) +
                input("Backlink", "backlink", "", "url", true),
              "Save snapshot",
            )) + (rank || empty),
      ),
    );
  }
  function view() {
    if (guest) return campaignView();
    const seo = location.hash === "#seo";
    const tabs = '<div class="growth-sections" role="tablist" aria-label="Growth Hub views">' +
      '<button type="button" role="tab" id="growth-campaigns-tab" aria-controls="growth-section" aria-selected="' + !seo + '" data-a="growthsection" data-v="Campaigns">Campaigns</button>' +
      '<button type="button" role="tab" id="growth-seo-tab" aria-controls="growth-section" aria-selected="' + seo + '" data-a="growthsection" data-v="SEO">SEO</button></div>';
    const body = seo ? typeof WorkspaceSearchConsole === "undefined" ? '<article>Search Console reporting is unavailable. Open Integrations to check setup.</article>' : WorkspaceSearchConsole.reportView(s.searchConsole) : campaignView();
    return '<div class="growth-workspace"><h2>Growth Hub</h2>' + tabs + '<div id="growth-section" role="tabpanel" aria-labelledby="' + (seo ? 'growth-seo-tab' : 'growth-campaigns-tab') + '">' + body + '</div></div>';
  }
  function campaignView() {
    if (!guest) {
      if (workspace !== s.f.id) {
        workspace = s.f.id;
        selected = editing = null;
        tab = "Performance";
        period = "";
      }
      d = s.growth;
      owner = s.owner;
      c = d.campaigns.find((x) => x.ref === selected) || d.campaigns[0];
    }
    if (!c)
      return (
        '<div class="opwrap gh">' +
        (owner
          ? create()
          : card("Growth Hub", "No campaigns assigned yet.", "")) +
        "</div>"
      );
    const creativeAccess = allowed("social") || allowed("video");
    const tabs = [
      "Performance",
      ...(!guest && creativeAccess ? ["Studio"] : []),
      ...(creativeAccess ? ["Calendar"] : []),
      ...(allowed("seo") ? ["SEO"] : []),
      "Brief & assets",
      ...(owner ? ["New campaign"] : []),
    ];
    if (!tabs.includes(tab)) tab = tabs[0];
    const body =
      tab === "Studio"
        ? studio()
        : tab === "Calendar"
          ? calendar()
          : tab === "SEO"
            ? seo()
            : tab === "Brief & assets"
              ? brief()
              : tab === "New campaign"
                ? create()
                : overview();
    return (
      '<div class="opwrap gh"><div class="ghTop"><div><small>' +
      e(guest ? "PILLAR  /  CLIENT REVIEW" : c.projectName.toUpperCase()) +
      "</small><h2>" +
      e(c.name) +
      "</h2><p>" +
      e(c.network) +
      " · " +
      e(c.month) +
      " · " +
      (c.active ? "Active" : "Paused") +
      "</p></div><div>" +
      (guest
        ? ""
        : select(
            "Campaign",
            "ghCampaign",
            d.campaigns.map((x) => [x.ref, x.name]),
            c.ref,
          )) +
      action("refresh", "Refresh") +
      "</div></div>" +
      stats([
        [
          "Awaiting approval",
          c.cards.filter((x) => x.status === "Awaiting approval").length,
        ],
        [
          "Changes requested",
          c.cards.filter((x) => x.status === "Changes requested").length,
        ],
        ["Posts committed", c.usedPosts + " / " + c.posts],
        ["Reels committed", c.usedReels + " / " + c.reels],
      ]) +
      '<div class="opnav">' +
      tabs.map((x) => action("tab", x, { tab: x }, tab === x)).join("") +
      "</div>" +
      body +
      "</div>"
    );
  }
  function show() {
    if (guest) root.innerHTML = view();
    else render();
    paint();
  }
  async function reload() {
    if (guest) {
      c = await send({ op: "state" });
      show();
    } else await refresh();
  }
  const bytes = (file) =>
    new Promise((resolve, reject) => {
      if (file.size > 8388608) return reject(Error("Use a file up to 8 MB."));
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(Error("Cannot read file."));
      reader.readAsDataURL(file);
    });
  async function execute(op, args = {}, el) {
    if (working) return;
    working = true;
    const original = c?.ref,
      ws = workspace;
    try {
      if (["tab", "edit", "new"].includes(op)) {
        tab = args.tab || "Studio";
        editing = op === "edit" ? args.ref : null;
        show();
        return;
      }
      if (op === "all") {
        period = "";
        show();
        return;
      }
      if (op === "refresh") return await reload();
      if (op === "png") {
        const link = document.createElement("a");
        link.download = "campaign.png";
        link.href = document.querySelector("#ghPoster").toDataURL();
        link.click();
        return;
      }
      if (op === "suggest") {
        const f = el.form.elements;
        f.title.value = (
          c.projectName + " | Project details and site visits"
        ).slice(0, 65);
        f.description.value = (
          "Explore " +
          c.projectName +
          ". Check current unit options, project details and request a personalised cost sheet from the project team."
        ).slice(0, 165);
        return;
      }
      if (op === "generate") {
        const form = el.form,
          fields = form.elements;
        document.querySelector("#ghEngine").textContent = "Writing draft…";
        const response = await send({
          op,
          kind: fields.kind.value,
          channel: fields.channel.value,
          language: fields.language.value,
          prompt: fields.prompt.value,
        });
        if (form.isConnected) {
          for (const k of ["headline", "caption", "cta"])
            fields[k].value = response[k];
          if (response.theme) fields.theme.value = response.theme;
          document.querySelector("#ghEngine").textContent =
            response.engine + " · Review before saving";
          paint();
        }
        return;
      }
      if (
        [
          "approve",
          "cancel",
          "revoke",
          "seo",
          "enable",
          "publish",
          "spend",
          "toggle",
          "verify",
        ].includes(op) &&
        !confirm("Confirm " + op + " for this campaign?")
      )
        return;
      if (
        op === "invite" &&
        c.expires &&
        !confirm("Replace the previous client link?")
      )
        return;
      if (el?.tagName === "FORM") {
        const form = new FormData(el);
        args = Object.fromEntries(form);
        for (const k of el.querySelectorAll("input[type=checkbox]"))
          args[k.name] = k.checked;
        if (args.due) args.due = new Date(args.due).getTime();
        if (args.media?.size) args.bytes = await bytes(args.media);
        delete args.media;
        if (args.trim38) {
          if (args.kind !== "Reel" || !args.bytes)
            throw Error("Select Reel and upload an MP4 first.");
          args.bytes = (
            await api("cut", {
              workspace: ws,
              bytes: args.bytes,
              start: args.from38,
              duration: args.length38,
            })
          ).bytes;
        }
        delete args.trim38;
        delete args.from38;
        delete args.length38;
        if (
          op === "draft" &&
          args.kind === "Post" &&
          !args.bytes &&
          (!args.ref ||
            args.replace ||
            !c.cards.find((x) => x.ref === args.ref)?.file)
        )
          args.bytes = document
            .querySelector("#ghPoster")
            .toDataURL()
            .split(",")[1];
      }
      if (ws !== workspace || original !== c?.ref) return;
      const result = await send({
        ...args,
        op: op === "download" ? "file" : op,
      });
      if (ws !== workspace || original !== c?.ref) return;
      if (op === "file") {
        const mount = el.closest("[data-piece]").querySelector(".ghMedia");
        const media = document.createElement(
          result.mime === "video/mp4" ? "video" : "img",
        );
        if (media.tagName === "VIDEO") {
          media.controls = true;
          media.onpause = () => {
            const field = el
              .closest("[data-piece]")
              .querySelector("[name=seconds]");
            if (field) field.value = Math.floor(media.currentTime);
          };
        }
        media.src = "data:" + result.mime + ";base64," + result.download;
        mount.replaceChildren(media);
        return;
      }
      if (result.download) return download(result);
      if (op === "create") {
        selected = result.ref;
        tab = "Performance";
        editing = null;
      }
      if (op === "draft") {
        editing = null;
        tab = "Calendar";
        period = "";
      }
      await reload();
      if (result.key) {
        const container = document.querySelector("#reviewLink");
        const link = location.origin + "/review#" + result.key;
        if (container) {
          container.innerHTML =
            '<label>Private review link<input readonly value="' +
            e(link) +
            '"></label><a target="_blank" rel="noreferrer" href="' +
            e(link) +
            '">Open client review ↗</a>';
          container.querySelector("input").select();
        }
      } else tell(result.status || "Saved");
    } catch (err) {
      tell(err.message);
      const engine = document.querySelector("#ghEngine");
      if (engine) engine.textContent = err.message;
    } finally {
      working = false;
    }
  }
  root.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-gh]");
    if (el) execute(el.dataset.gh, JSON.parse(el.dataset.info), el);
  });
  root.addEventListener("input", (ev) => {
    if (ev.target.closest("[data-growth=draft]")) paint();
  });
  root.addEventListener("change", (ev) => {
    if (ev.target.name === "ghCampaign") {
      selected = ev.target.value;
      editing = null;
      tab = "Performance";
      show();
    }
    if (ev.target.name === "ghMonth") {
      period = ev.target.value;
      show();
    }
  });
  function submit(f) {
    return execute(f.dataset.growth, {}, f);
  }
  if (guest) {
    history.replaceState(null, "", "/review");
    root.onsubmit = (event) => {
      event.preventDefault();
      submit(event.target);
    };
    period = "";
    reload().catch(
      () =>
        (root.textContent =
          "This review is unavailable. Request a fresh campaign link."),
    );
  }
  return { view, submit, paint };
})();
