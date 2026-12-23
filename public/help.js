// Search stays local. Only submitted assistant questions and public guide IDs go to the help service.
(() => {
  const all = window.PillarGuides,
    $ = (q, r = document) => r.querySelector(q),
    main = $("main"),
    formDialog = $("dialog");
  const guest = $(".projectPage")
    ? "Buyer"
    : $(".clientReview")
      ? "Review"
      : $("#start")
        ? "Connect"
        : null;
  const erp = all.filter((g) => g.tab).map((g) => g.tab);
  const opHints = {
    pdf: "Publish project",
    publish: "Publish project",
    new: "Test an AI",
    lead: "Add a lead",
    update: "Move a lead",
    note: "Move a lead",
    project: "Add a project",
    unit: "Add a project",
    price: "Add a project",
    hold: "Hold or",
    release: "Hold or",
    book: "Confirm a booking",
    payment: "Record a receipt",
    refund: "Record a refund",
    cancel: "Record a refund",
    broker: "Manage brokers",
    editbroker: "Manage brokers",
    payout: "Manage brokers",
    visit: "Schedule or",
    visitstatus: "Record attendance",
    slip: "Find and print",
  };
  let lang = "en",
    panel,
    pin,
    identity,
    query = "",
    category = "",
    article;
  try {
    if (localStorage.getItem("pillar.help.language") === "hi") lang = "hi";
  } catch {}
  const t = (a, b) => (lang === "en" ? a : b);
  const paths = {
    help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4 2.83Q12 12.3 12 14M12 17h.01",
    close: "M6 6l12 12M18 6 6 18",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
    next: "M9 6l6 6-6 6",
    back: "M20 12H4m7-7-7 7 7 7",
    book: "M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
    mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8",
    settings:
      "M3 6h5m4 0h9M3 18h9m4 0h5M3 12h11m4 0h3M8 4h4v4H8zM14 10h4v4h-4zM12 16h4v4h-4z",
    sound: "M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14",
    min: "M5 12h14",
  };
  const icon = (k) =>
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    paths[k] +
    '"/></svg>';
  function button(label, run, css = "", symbol, description) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hc-" + css;
    if (symbol) b.innerHTML = icon(symbol);
    b.append(label);
    if (description) {
      b.title = description;
      b.setAttribute("aria-label", description);
    }
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      run();
    };
    return b;
  }
  function el(tag, cls, value) {
    const x = document.createElement(tag);
    x.className = "hc-" + cls;
    if (value) x.textContent = value;
    return x;
  }
  function context() {
    const state = guest || typeof s === "undefined" ? null : s;
    const nav = [...document.querySelectorAll("aside nav [data-a=nav]")];
    const current =
      guest ||
      nav.find((x) => x.classList.contains("active"))?.dataset.v ||
      (state?.u ? "Security" : "Access");
    const available = new Set([current, ...nav.map((b) => b.dataset.v)]);
    const guides = all.filter((g) => {
      if (!available.has(g.screen)) return false;
      if (
        (g.role === "owner" && !state?.owner) ||
        (g.role === "admin" && !state?.u.admin) ||
        (g.role === "tenant" && state?.u.admin)
      )
        return false;
      if (g.tab) {
        const i = erp.indexOf(g.tab);
        return state?.f?.erpTabs?.[i] && (state.owner || [0, 2, 5].includes(i));
      }
      if (
        state?.access === "Read only" &&
        ["Hold or release a unit", "Set up your first sale"].includes(g.title)
      )
        return false;
      if (
        g.screen === "Overview" &&
        !available.has("Pipeline") &&
        g.title.startsWith("Set up")
      )
        return false;
      return true;
    });
    const operation =
      formDialog?.open &&
      ($("form[data-op]", formDialog)?.dataset.op ||
        $("form[data-sales]", formDialog)?.dataset.sales);
    const hint =
      opHints[operation] ||
      { signup: "Register", join: "Accept" }[
        $(".entry .tabs .active")?.dataset.v
      ] ||
      $(".opnav button:not(.ghost)")?.textContent ||
      $(".wfbar .current")?.textContent.split(" (")[0];
    const here = guides.filter((g) => g.screen === current);
    const best =
      hint &&
      here.find(
        (g) =>
          g.title.startsWith(hint) || g.tab === hint || g.tags.includes(hint),
      );
    if (best) here.unshift(...here.splice(here.indexOf(best), 1));
    return {
      guides,
      current,
      here,
      identity: JSON.stringify([
        state?.u?.id,
        state?.u?.firm,
        state?.f?.id,
        state?.f?.features,
        state?.f?.erpTabs,
        state?.access,
        !!state?.owner,
        guest,
      ]),
    };
  }

  // Tour navigation is limited to actual menu entries and visible ERP tabs.
  let tourBox,
    marked,
    tracking,
    stepGuide,
    switching = false,
    chat = [],
    generation = 0;
  const menu = () => [
    ...document.querySelectorAll("aside nav button[data-a=nav]"),
  ];
  const key = () => "pillar.tour.1." + s.u.id + "." + (s.u.firm ?? "platform");
  let tourAccount = null;
  const stepId = (g) => JSON.stringify([g.screen, g.tab]);
  function account() {
    if (guest || typeof s === "undefined" || !s?.u || !menu().length)
      return null;
    const scope = key();
    if (tourAccount?.scope === scope) return tourAccount;
    const old = s.u.tour || { step: null, revision: 0 };
    const a = (tourAccount = {
      scope,
      workspace: s.u.firm ?? null,
      account: s.u.id,
      revision: old.revision,
      step: old.step,
      queue: Promise.resolve(),
      serial: 0,
      invalid: 0,
    });
    // Import the previous browser-only checkpoint once, without replacing a newer remote one.
    try {
      const prior = localStorage.getItem(scope);
      if (
        !old.revision &&
        prior &&
        (prior === "done" || all.some((g) => stepId(g) === prior))
      )
        writeProgress(a, prior, true);
      else localStorage.removeItem(scope);
    } catch {}
    return a;
  }
  function writeProgress(a, step, importing = false) {
    const serial = ++a.serial;
    a.step = step;
    const status = (text) => {
      if (a !== tourAccount || serial !== a.serial) return;
      const label = $(".hc-sync");
      if (label) label.textContent = text;
      else if (text) msg(text);
    };
    a.queue = a.queue
      .then(async () => {
        if (
          serial <= a.invalid ||
          a !== tourAccount ||
          !s?.u ||
          key() !== a.scope
        )
          return;
        const result = await api("tour", {
          account: a.account,
          workspace: a.workspace,
          op: "save",
          step,
          revision: a.revision,
        });
        if (a !== tourAccount) return;
        a.revision = result.revision;
        if (result.conflict) {
          a.step = result.step;
          a.invalid = ++a.serial;
          pause();
          msg(
            t(
              "Progress changed on another device. Resume from Help Centre.",
              "Doosre device par step badla hai. Help Centre se resume karein.",
            ),
          );
          return;
        }
        if (serial === a.serial) {
          a.step = result.step;
          try {
            localStorage.removeItem(a.scope);
          } catch {}
          if (!importing)
            status(t("Saved to account", "Account mein save hua"));
        }
      })
      .catch(() =>
        status(
          t(
            "Not synced. Check your connection and retry this step.",
            "Sync nahi hua. Connection check karke step phir kholein.",
          ),
        ),
      );
  }
  function progress(value) {
    const a = account();
    if (!a) return null;
    if (value !== undefined) writeProgress(a, value);
    return a.step;
  }
  function refreshCheckpoint(a, draw) {
    if (!a) return;
    const serial = a.serial;
    a.queue
      .then(async () => {
        if (a !== tourAccount || serial !== a.serial) return;
        const fresh = await api("tour", {
          op: "read",
          account: a.account,
          workspace: a.workspace,
        });
        if (
          a !== tourAccount ||
          serial !== a.serial ||
          fresh.revision <= a.revision
        )
          return;
        a.step = fresh.step;
        a.revision = fresh.revision;
        draw();
      })
      .catch(() => {});
  }

  const order = [
    "Overview",
    "Team",
    "Inventory",
    "Pipeline",
    "AI Sales",
    "Site visits",
    "Bookings",
    "Payments",
    "Brokers",
    "Real Estate ERP",
    "Communication",
    "Automations",
    "Lead conversion",
    "Sales performance",
    "Command Center",
    "Workforce",
    "Growth Hub",
    "Content Factory",
    "Live channels",
    "Performance Ads",
    "Packages",
    "AI Agency Manager",
    "Deliveries",
    "My assignments",
    "Companies",
    "Agency tasks",
    "Plans",
    "Integrations",
    "Activity",
    "Security",
  ];
  function journey(c) {
    return [...new Set([...order, ...menu().map((x) => x.dataset.v)])].flatMap(
      (screen) => {
        const group = c.guides.filter((g) => g.screen === screen);
        if (!group.length || !menu().some((b) => b.dataset.v === screen))
          return [];
        if (screen === "Real Estate ERP") return group;
        if (screen === "Team" && s.owner) return [group.at(-1)];
        if (screen === "Integrations" && s.owner)
          return [
            group.find((g) => g.title.startsWith("Check provider")) || group[0],
          ];
        return [group[0]];
      },
    );
  }
  function unmark() {
    marked?.classList.remove("hc-highlight");
    marked = null;
  }
  function target(g, i = 0) {
    const dialog = formDialog?.open ? formDialog : null;
    const host = dialog || $(".body .wrap") || main;
    const visible = (x) =>
      x &&
      x.getClientRects().length &&
      !x.closest(".hc-pin,.hc-intro,.hc-shell,.hc-tour") &&
      !x.disabled;
    const find = (q) => [...host.querySelectorAll(q)].find(visible);
    if (!dialog && context().current !== g.screen)
      return menu().find((x) => x.dataset.v === g.screen);
    if (dialog) {
      const f = $("form", dialog);
      if (!f) return $("h3", dialog);
      const inputs = [...f.querySelectorAll("input,select,textarea")].filter(
        visible,
      );
      if (i === 0) return inputs[0] || $("h3", dialog);
      if (/save|confirm|submit/i.test(g.en[i] || "") && i >= 2)
        return find("form button:not([type=button])") || inputs.at(-1);
      return (
        inputs.find((x) => !x.value) ||
        inputs[Math.min(i - 1, inputs.length - 1)]
      );
    }
    if (g.tab)
      return [...host.querySelectorAll(".opnav button")].find(
        (x) => x.textContent.trim() === g.tab,
      );
    const line = normalize(g.en[i] || "");
    const controls = [...host.querySelectorAll("button,summary")]
      .filter(visible)
      .filter((x) => !x.matches(".hc-trigger,[data-a=nav]"));
    const literal = controls
      .filter((x) => {
        const name = normalize(x.textContent);
        return (
          name.length >= 4 && (" " + line + " ").includes(" " + name + " ")
        );
      })
      .sort((a, b) => b.textContent.length - a.textContent.length)[0];
    const primary = {
      Overview: "#workspace",
      Inventory: '[data-v="project-"],#search',
      Pipeline: '[data-v="lead-"]',
      "Site visits": '[data-v="visit-"]',
      Brokers: '[data-v="broker-"]',
      "AI Sales": '[data-a="sales"][data-v="new"]',
      Team: "form[data-a=invite] input,form[data-a=join] input",
      Automations: "[data-wf=new]",
      "Command Center": "[data-bi]",
      Workforce: "button[data-crew]",
      Payments: "#search",
      Bookings: "#search",
      Security: "#factor input,form[data-a=security] input",
      "Growth Hub": "form input:not([type=hidden])",
      Communication: "form select",
      Packages: "#estimate select,#estimate input:not([type=hidden])",
      Plans: ".wallet,article",
      Activity: "article",
      Integrations: "[data-a=nav][data-v=Integrations]",
    };
    if (g.screen === "Overview") return $("#workspace") || $(".body header h2");
    if (
      g.title.startsWith("Confirm a booking") ||
      g.title.startsWith("Hold or release") ||
      g.title.startsWith("Check live availability")
    )
      return find("#search") || $(".body header h2");
    if (g.title.startsWith("Import leads"))
      return (
        find("#import31 input,details:has(#import31) summary") ||
        find("#search")
      );
    if (g.title.startsWith("Publish project knowledge"))
      return find("[data-a=sales][data-v=pdf]") || find(".kb h3");
    if (
      g.title.startsWith("Move a lead") ||
      g.title.startsWith("Record attendance")
    )
      return find("#search") || find("h3");
    if (g.screen === "Bookings" || g.screen === "Payments")
      return find("#search") || find("h3");
    if (g.screen === "Pipeline" && i === 0)
      return find('[data-v="lead-"]') || find("#search");
    return (
      literal ||
      find(primary[g.screen] || "form select,form input:not([type=hidden])") ||
      find("h3,article,h2") ||
      $(".body header h2")
    );
  }
  function light(g, i = 0, scroll = true) {
    unmark();
    const x = target(g, i);
    if (!x) return;
    marked = x;
    x.classList.add("hc-highlight");
    const box = tourBox || pin;
    if (scroll)
      x.scrollIntoView({
        block: "center",
        inline: "center",
        behavior: "instant",
      });
    if (!box || box.classList.contains("hc-inline")) return;
    box.classList.remove("hc-top");
    const r = x.getBoundingClientRect(),
      p = box.getBoundingClientRect();
    if (r.bottom > p.top - 10 && r.right > p.left && r.top > innerHeight / 2)
      box.classList.add("hc-top");
  }
  function pause(done = false) {
    if (tracking) window.PillarVoice?.stop();
    if (tracking && done) progress("done");
    tourBox?.remove();
    tourBox = null;
    tracking = null;
    unmark();
  }
  async function navigate(g) {
    if (switching || formDialog?.open || busy || !context().guides.includes(g))
      return false;
    const entry = menu().find((x) => x.dataset.v === g.screen);
    if (!entry) return false;
    const current = context().current;
    const change =
      current !== g.screen ||
      (g.tab && $(".opnav button:not(.ghost)")?.textContent !== g.tab);
    if (
      change &&
      [
        ...main.querySelectorAll(".wrap input,.wrap textarea,.wrap select"),
      ].some((x) => x.dataset.hcEdited) &&
      !confirm(
        t(
          "Leave this screen? Unsaved edits may be lost.",
          "Screen badlein? Unsaved changes hat sakte hain.",
        ),
      )
    )
      return false;
    switching = true;
    try {
      const id = context().identity;
      if (current !== g.screen) await act("nav", g.screen);
      if (id !== context().identity || context().current !== g.screen)
        return false;
      if (g.tab) {
        const tab = [...document.querySelectorAll(".opnav button")].find(
          (x) => x.textContent.trim() === g.tab,
        );
        if (!tab) return false;
        if (tab.classList.contains("ghost"))
          await ERP.open(Number(tab.dataset.tab));
      }
      return id === context().identity && context().guides.includes(g);
    } catch {
      return false;
    } finally {
      switching = false;
    }
  }
  main.addEventListener("input", (e) => {
    if (e.target.closest(".wrap form")) e.target.dataset.hcEdited = "yes";
  });
  async function tour(g) {
    if (switching || !g) return;
    const path = journey(context()),
      i = path.indexOf(g);
    if (i < 0) return;
    close();
    stop();
    pause();
    $(".hc-intro")?.remove();
    if (!(await navigate(g))) {
      msg(
        t(
          "Tour paused. Resume in Help Centre.",
          "Tour ruk gaya. Help Centre se resume karein.",
        ),
      );
      return;
    }
    tracking = g;
    progress(stepId(g));
    tourBox = el("div", "pin hc-tour");
    tourBox.setAttribute("role", "region");
    tourBox.setAttribute("aria-label", "Workspace tour");
    const bar = el("div", "bar"),
      actions = el("div", "bar");
    bar.append(
      el(
        "strong",
        "kicker",
        t("CRM TOUR", "CRM TOUR") + "  ·  " + (i + 1) + " / " + path.length,
      ),
      button(
        t("Hinglish", "English"),
        () => {
          switchLanguage();
          tour(g);
        },
        "plain",
      ),
      button(t("Pause", "Rokein"), () => pause(), "soft"),
      button("", () => pause(true), "plain", "close", "Skip tour"),
    );
    const meter = el("progress", "meter");
    meter.max = path.length;
    meter.value = i + 1;
    meter.setAttribute("aria-label", "Tour progress");
    const copy = el("div", "tip");
    copy.setAttribute("aria-live", "polite");
    copy.append(
      el("strong", "title", g.tab || g.screen),
      el("div", "copy", g[lang][0]),
    );
    if (i > 0)
      actions.append(
        button(t("Back", "Peechhe"), () => tour(path[i - 1]), "plain"),
      );
    actions.append(
      button(
        t("All steps", "Saare steps"),
        () => {
          pause();
          open(g);
        },
        "soft",
      ),
    );
    actions.append(
      i === path.length - 1
        ? button(
            t("Finish", "Poora hua"),
            () => {
              pause(true);
              msg(
                t(
                  "Tour complete. Replay it in Help Centre.",
                  "Tour poora hua. Help Centre se phir dekhein.",
                ),
              );
            },
            "primary",
          )
        : button(t("Next", "Aage"), () => tour(path[i + 1]), "primary"),
    );
    const syncNote = el("div", "sync", t("Saving…", "Save ho raha hai…"));
    syncNote.setAttribute("aria-live", "polite");
    const audio = el("div", "tourAudio");
    const hint = el("div", "audioHint");
    hint.setAttribute("aria-live", "polite");
    const speech = window.PillarVoice;
    const mode = () =>
      speech.prefs().listen === "auto" ? lang : speech.prefs().listen;
    let reading = false,
      detail = "",
      request = 0;
    const baseText = g[lang][0],
      caption = $(".hc-copy", copy),
      activeBox = tourBox;
    function resetDetail() {
      ++request;
      detail = "";
      caption.textContent = baseText;
      hint.textContent = "";
      more.disabled = false;
      more.textContent = "AI explain";
    }
    const more = button(
      "AI explain",
      async () => {
        speech.stop();
        if (detail) {
          resetDetail();
          narrate();
          return;
        }
        const serial = ++request,
          index = all.indexOf(g);
        more.disabled = true;
        more.textContent = t("Thinking…", "Soch raha…");
        try {
          const out = await api("helpdesk", {
            question:
              "Explain this tour step and tell me the next step from this guide: " +
              g.title,
            language: mode(),
            narration: true,
            ids: [index],
            preferred: index,
          });
          if (
            request !== serial ||
            activeBox !== tourBox ||
            document.hidden ||
            !activeBox.isConnected
          )
            return;
          if (!out.answer || out.guide !== index) throw Error();
          detail = out.answer;
          caption.textContent = detail;
          more.textContent = t("Overview", "Saar");
          narrate();
        } catch {
          if (request === serial && activeBox === tourBox)
            hint.textContent = t(
              "AI unavailable. Select All steps for the full guide.",
              "AI unavailable hai. Saare steps kholein.",
            );
        } finally {
          if (request === serial) {
            more.disabled = false;
            if (!detail) more.textContent = "AI explain";
          }
        }
      },
      "plain",
    );
    const play = button(
      t("Replay", "Phir sunein"),
      () => (reading ? speech.stop() : narrate()),
      "soft",
      "sound",
    );
    const options = button(
      speech.names[mode()],
      () => {
        resetDetail();
        speech.settings(() => {
          options.lastChild.textContent = speech.names[mode()];
          if (speech.prefs().automatic && !speech.prefs().muted) narrate();
        });
      },
      "plain",
      "settings",
      "Tour voice settings",
    );
    function narrate() {
      if (!tourBox?.isConnected || tracking !== g) return;
      speech.stop();
      hint.textContent = "";
      reading = true;
      play.lastChild.textContent = t("Stop audio", "Rokein");
      play.setAttribute("aria-pressed", "true");
      speech.speak(detail || speech.tourText(g, mode()), mode(), (err) => {
        reading = false;
        play.lastChild.textContent = t("Replay", "Phir sunein");
        play.setAttribute("aria-pressed", "false");
        hint.textContent = err;
      });
    }
    audio.append(play, more, options);
    tourBox.append(bar, meter, copy, audio, hint, actions, syncNote);
    document.body.append(tourBox);
    $(".hc-primary", tourBox).focus({ preventScroll: true });
    light(g);
    if (speech.prefs().automatic && !speech.prefs().muted) narrate();
  }
  function welcome() {
    const host = $(".body .wrap");
    if (!host || !menu().length || $(".hc-intro") || progress()) return;
    const path = journey(context());
    if (!path.length) return;

    const panel = el("div", "intro");
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "Welcome tour");
    const words = el("div", "welcome");
    words.append(
      el("div", "over", t("WELCOME TO ", "SWAGAT HAI · ") + settings.product),
      el(
        "strong",
        "hello",
        t("Let’s explore your workspace", "Apna workspace samjhein"),
      ),
      el(
        "div",
        "welcome-note",
        t(
          "Start the guided tour with audio and highlighted controls. Choose Voice to change language or turn narration off.",
          "Voice aur highlighted buttons ke saath seekhein. Awaaz se language badlein ya narration band karein.",
        ),
      ),
    );
    const actions = el("div", "actions");
    actions.append(
      button(
        t("Start tour", "Tour shuru karein"),
        () => tour(path[0]),
        "soft",
        "next",
      ),
      button(
        "Ask AI",
        () => {
          open();
          assistant();
        },
        "soft",
        "book",
      ),
      button(
        t("Skip", "Abhi nahi"),
        () => {
          progress("done");
          panel.remove();
        },
        "plain",
      ),
    );
    actions.insertBefore(
      button(
        t("Voice", "Awaaz"),
        () => window.PillarVoice.settings(),
        "soft",
        "sound",
        "Configure tour voice",
      ),
      actions.lastChild,
    );
    panel.append(words, actions);
    host.prepend(panel);
  }
  function guide(g) {
    if (formDialog?.open && g.screen !== context().current) {
      open(g);
      $(".hc-foot .hc-primary").remove();
      $(".hc-foot .hc-muted").textContent = t(
        "Save or close the current form first. Then reopen this guide to change screens.",
        "Screen badalne se pehle current form save ya close karein, phir guide dobara kholein.",
      );
      return;
    }
    close();
    pause();
    $(".hc-intro")?.remove();
    if (
      guest ||
      formDialog?.open ||
      !menu().length ||
      (context().current === g.screen && !g.tab)
    )
      return follow(g);
    navigate(g).then((ok) => {
      if (ok) follow(g);
      else if (context().guides.includes(g)) open(g);
    });
  }

  function matchGuides(q, c) {
    const synonyms = {
      लीड: "lead",
      लीड्स: "lead",
      ग्राहक: "lead",
      जोड़ें: "add",
      जोड़ना: "add",
      पेमेंट: "payment",
      भुगतान: "payment",
      प्रोजेक्ट: "project",
      फ्लैट: "unit",
      यूनिट: "unit",
      बुकिंग: "booking",
      विजिट: "visit",
      विज़िट: "visit",
      रसीद: "receipt",
      नोट: "note",
      ब्रोकर: "broker",
      डीलर: "broker",
      पासवर्ड: "password",
      टीम: "team",
      रिपोर्ट: "report",
      ऑटोमेशन: "automation",
      व्हाट्सएप: "whatsapp",
      इन्वेंटरी: "inventory",
      leads: "lead",
      payments: "payment",
      visits: "visit",
      customers: "lead",
      units: "unit",
      whatsap: "whatsapp",
      jodu: "add",
      jode: "add",
      jodna: "add",
      naya: "add",
      nayi: "add",
      jodein: "add",
      grahak: "lead",
      paisa: "payment",
      rasid: "receipt",
      mulakat: "visit",
      schedule: "schedule",
      reminders: "reminder",
      flats: "unit",
      agents: "agent",
      followup: "follow",
    };
    const words = [
      ...new Set(
        normalize(q)
          .split(" ")
          .map((w) => synonyms[w] || w)
          .filter(
            (w) =>
              w.length >= 2 &&
              !"the how what is do it where why can my to in this about with for help need from karu karna hain hai kya kaise ko ka ki ke mujhe mere aur se kar sakte karein mein hai par ko kaise kro karo when show me want please that इसमें कैसे है मैं की को क्या हैं और करना मुझे करें"
                .split(" ")
                .includes(w),
          ),
      ),
    ];
    const ranked = c.guides
      .map((g) => {
        const title = normalize(g.title).split(" "),
          tags = normalize([g.screen, g.tab, g.tags].join(" ")).split(" "),
          body = normalize([...g.en, ...g.hi].join(" ")).split(" ");
        let score = 0;
        for (const w of words)
          score += title.includes(w)
            ? 7
            : tags.includes(w)
              ? 5
              : body.includes(w)
                ? 1
                : 0;
        if (score && g.screen === c.current) score += 1;
        if (score && chat.at(-1)?.guide === g) score += 1;
        return { g, score };
      })
      .sort((a, b) => b.score - a.score);
    const first = ranked[0];
    if (
      words.length &&
      words.every((w) =>
        [
          "add",
          "create",
          "open",
          "get",
          "start",
          "use",
          "edit",
          "make",
          "new",
          "show",
          "delete",
        ].includes(w),
      )
    )
      return { best: null, ranked: ranked.map((x) => x.g) };
    const contextual =
      /^(and |then |uske baad|phir |aur |next|उसके बाद|फिर |और )/i.test(q);
    const best =
      first?.score >= 5 ? first.g : contextual ? chat.at(-1)?.guide : null;
    return { best, ranked: ranked.map((x) => x.g) };
  }

  let voiceCleanup;
  function releaseVoice() {
    voiceCleanup?.();
    voiceCleanup = null;
  }
  function setupVoice({ composer, message, send, ticket, c, language }) {
    const strip = el("div", "voicebar");
    const status = el("span", "voiceStatus");
    status.setAttribute("aria-live", "polite");
    let rec,
      stream,
      timer,
      utter,
      playing,
      recording = false,
      disposed = false,
      task = 0;
    const synth = window.speechSynthesis;
    const current = () =>
      !disposed &&
      ticket === generation &&
      composer.isConnected &&
      context().identity === c.identity;
    const hint = t(
      "Speak for up to 30s. Set mic language in Voice.",
      "Voice mein mic language chunein. 30s tak bolein.",
    );
    const normal = t("Record", "Bolein");
    const mic = button(normal, toggle, "soft", "mic", "Record question");
    const cancel = button(
      t("Cancel", "Radd"),
      () => reset(hint),
      "plain",
      null,
      "Cancel recording",
    );
    const upload = el("input", "voiceFile");
    upload.type = "file";
    upload.accept = "audio/*";
    upload.hidden = true;
    upload.setAttribute("aria-label", "Voice question file");
    upload.onchange = () => {
      const file = upload.files?.[0];
      upload.value = "";
      if (file) transcribe(file, ++task);
    };
    strip.append(mic, cancel, status, upload);
    composer.insertBefore(strip, message);
    function stopReading() {
      if (playing && !utter) {
        window.PillarVoice.stop();
        return;
      }
      if (!utter) return;
      utter.onend = utter.onerror = null;
      utter = null;
      if (playing) {
        playing.lastChild.textContent = t("Listen", "Sunein");
        playing.setAttribute("aria-pressed", "false");
      }
      playing = null;
      synth?.cancel();
    }
    function listen(text, mode) {
      const b = button(
        t("Listen", "Sunein"),
        () => {
          if (playing === b) {
            stopReading();
            return;
          }
          if (recording || !current()) return;
          stopReading();
          const language = /[\u0900-\u097f]/.test(text)
            ? "hi-IN"
            : /[\u0a00-\u0a7f]/.test(text)
              ? "pa-IN"
              : /[\u0980-\u09ff]/.test(text)
                ? "bn-IN"
                : /[\u0b80-\u0bff]/.test(text)
                  ? "ta-IN"
                  : /[\u0c00-\u0c7f]/.test(text)
                    ? "te-IN"
                    : /[\u0a80-\u0aff]/.test(text)
                      ? "gu-IN"
                      : "en-IN";

          const choice =
            mode === "hi" || mode === "hindi"
              ? mode
              : language === "hi-IN"
                ? "hindi"
                : language === "en-IN"
                  ? "en"
                  : null;
          if (choice || window.PillarVoice.prefs().muted) {
            playing = b;
            b.lastChild.textContent = t("Stop", "Rokein");
            b.setAttribute("aria-pressed", "true");
            status.textContent = hint;
            window.PillarVoice.speak(text, choice, (err) => {
              playing = null;
              b.lastChild.textContent = t("Listen", "Sunein");
              b.setAttribute("aria-pressed", "false");
              status.textContent = err || hint;
            });
            return;
          }
          if (!synth || !window.SpeechSynthesisUtterance) {
            status.textContent = "Speech unavailable in this browser.";
            return;
          }
          const voices = synth.getVoices().filter((v) => v.localService);
          const voice =
            voices.find((v) => v.lang === language) ||
            voices.find(
              (v) => v.lang.split(/[-_]/)[0] === language.slice(0, 2),
            );
          if (!voice) {
            status.textContent = t(
              "Install a local voice for this language and retry.",
              "Is language ki device voice install karke phir try karein.",
            );
            return;
          }
          const line = new SpeechSynthesisUtterance(text);
          line.lang = voice.lang;
          line.voice = voice;
          line.rate = window.PillarVoice.prefs().rate;
          utter = line;
          playing = b;
          b.lastChild.textContent = t("Stop", "Rokein");
          b.setAttribute("aria-pressed", "true");
          status.textContent = hint;
          line.onend = () => {
            if (utter === line) stopReading();
          };
          line.onerror = () => {
            if (utter === line) {
              stopReading();
              status.textContent = t(
                "Could not play this answer.",
                "Jawab play nahi hua.",
              );
            }
          };
          try {
            synth.speak(line);
          } catch {
            line.onerror();
          }
        },
        "soft",
        "sound",
      );
      b.setAttribute("aria-pressed", "false");
      return b;
    }
    function free() {
      clearInterval(timer);
      if (rec) {
        rec.ondataavailable = rec.onstop = rec.onerror = null;
        if (rec.state === "recording") rec.stop();
        rec = null;
      }
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    function reset(note) {
      task++;
      free();
      recording = false;
      send.disabled = false;
      message.readOnly = false;
      cancel.hidden = true;
      mic.disabled = false;
      mic.lastChild.textContent = normal;
      mic.setAttribute("aria-label", "Record question");
      status.textContent = note;
    }
    async function transcribe(blob, n) {
      if (!current() || n !== task) return;
      free();
      recording = true;
      message.readOnly = true;
      send.disabled = true;
      mic.disabled = true;
      cancel.hidden = false;
      status.textContent = t("Transcribing…", "Text ban raha hai…");
      try {
        if (!blob.size || blob.size > 2000000)
          throw Error(
            t(
              "Record a shorter clip (max 2 MB).",
              "Chhota clip record karein (2 MB tak).",
            ),
          );
        const bytes = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result.split(",")[1]);
          r.onerror = () => reject(Error("Could not read audio."));
          r.readAsDataURL(blob);
        });
        if (!current() || n !== task) return;
        const out = await api("helpvoice", {
          bytes,
          account: s.u.id,
          language: window.PillarVoice.prefs().mic,
        });
        if (!current() || n !== task) return;
        const next = [message.value.trim(), out.text].filter(Boolean).join(" ");
        if (next.length > 400)
          throw Error(
            t(
              "Shorten the draft and try again.",
              "Draft chhota karke phir try karein.",
            ),
          );
        message.value = next;
        reset(
          t(
            "Review the text, then select Ask AI.",
            "Text check karke Poochhein dabayein.",
          ),
        );
        message.focus({ preventScroll: true });
      } catch (e) {
        if (current() && n === task) reset(e.message);
      }
    }
    async function toggle() {
      if (rec?.state === "recording") {
        mic.disabled = true;
        rec.stop();
        return;
      }
      if (recording || send.disabled || !current()) return;
      stopReading();
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        upload.click();
        return;
      }
      const n = ++task;
      recording = true;
      send.disabled = true;
      message.readOnly = true;
      mic.disabled = true;
      cancel.hidden = false;
      status.textContent = t(
        "Allow microphone access…",
        "Mic ki permission dein…",
      );
      try {
        const live = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (n !== task || !current()) {
          live.getTracks().forEach((x) => x.stop());
          return;
        }
        stream = live;
        rec = new MediaRecorder(live, { audioBitsPerSecond: 64000 });
        const chunks = [];
        rec.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        rec.onerror = () =>
          reset(
            t(
              "Recording failed. Try again.",
              "Recording nahi hui. Phir try karein.",
            ),
          );
        rec.onstop = () =>
          transcribe(new Blob(chunks, { type: rec.mimeType }), n);
        rec.start(500);
        mic.disabled = false;
        mic.setAttribute("aria-label", "Stop recording");
        mic.lastChild.textContent = t("Stop", "Rokein");
        const start = Date.now();
        function tick() {
          const left = Math.max(
            0,
            30 - Math.floor((Date.now() - start) / 1000),
          );
          status.textContent = t("Recording · ", "Recording · ") + left + "s";
          if (!left && rec?.state === "recording") rec.stop();
        }
        tick();
        timer = setInterval(tick, 500);
      } catch {
        if (current() && n === task)
          reset(
            t(
              "Mic unavailable. Check permissions or type your question.",
              "Mic permission check karein ya type karein.",
            ),
          );
      }
    }
    reset(hint);
    function hideRecording() {
      if (document.hidden) {
        if (recording)
          reset(
            t(
              "Recording cancelled when you left the tab.",
              "Tab badalne par recording cancel ho gayi.",
            ),
          );
        stopReading();
      }
    }
    document.addEventListener("visibilitychange", hideRecording);
    voiceCleanup = () => {
      document.removeEventListener("visibilitychange", hideRecording);
      disposed = true;
      task++;
      free();
      stopReading();
    };
    return {
      listen,
      stopReading,
      enable: () => {
        mic.disabled = false;
      },
      lock: () => {
        status.textContent = hint;
        stopReading();
        mic.disabled = true;
      },
    };
  }
  window.addEventListener("pagehide", () => {
    if (voiceCleanup) close();
  });

  function assistant() {
    releaseVoice();
    const c = context();
    if (!panel || !menu().length) return;
    article = null;
    const ticket = ++generation;
    const bar = el("div", "bar");
    bar.append(
      button("Help Centre", () => open(), "plain", "back"),
      button(
        t("Clear", "Saaf karein"),
        () => {
          chat = [];
          assistant();
        },
        "soft",
      ),
      button("", close, "plain", "close", "Close help"),
    );
    const hero = el("div", "hero");
    hero.append(
      el("div", "over", settings.product + " / HELP CENTRE"),
      el("h2", "heading", "AI Help Assistant"),
    );
    const log = el("div", "log");
    log.setAttribute("role", "log");
    log.setAttribute("aria-live", "polite");
    const intro = el(
      "div",
      "reply",
      t(
        "Ask in your language. I can explain a task and highlight where to start.",
        "Apni language mein poochhein. Main steps samjha kar button dikha sakta hoon.",
      ),
    );
    log.append(intro);
    const prompts = el("div", "prompts");
    const composer = el("form", "composer");
    const message = el("textarea", "question");
    message.rows = 2;
    message.maxLength = 400;
    message.required = true;
    message.placeholder = t(
      "How do I schedule a visit?",
      "Lead kaise add karun?",
    );
    message.setAttribute("aria-label", "Ask about the CRM");
    const row = el("div", "bar"),
      language = el("select", "language");
    language.setAttribute("aria-label", "Reply language");
    for (const [key, value] of [
      ["auto", "Auto · अपनी भाषा"],
      ["en", "English"],
      ["hi", "Hinglish"],
      ["hindi", "हिन्दी"],
    ])
      language.add(new Option(value, key));
    language.value = window.PillarVoice.prefs().listen;
    bar.insertBefore(
      button(
        "",
        () => {
          if (!send.disabled) {
            voice.stopReading();
            window.PillarVoice.settings((saved) => {
              language.value = saved.listen;
            });
          }
        },
        "plain",
        "settings",
        "Assistant voice settings",
      ),
      bar.lastElementChild,
    );
    const send = button(
      t("Ask AI", "Poochhein"),
      () => composer.requestSubmit(),
      "primary",
      "next",
    );
    row.append(language, send);
    composer.append(
      el(
        "div",
        "muted",
        t(
          "Only ask about CRM features. Omit names, phone numbers, passwords and codes.",
          "Sirf CRM features poochhein. Personal details, password aur OTP na daalein.",
        ),
      ),
      message,
      row,
    );
    panel.replaceChildren(bar, hero, log, composer);
    const voice = setupVoice({ composer, message, send, ticket, c, language });
    function show(x) {
      const g = x.guide;
      log.append(el("div", "questionBubble", x.question));
      const reply = el("div", "reply");
      if (g && c.guides.includes(g)) {
        reply.append(
          el("strong", "title", g.tab || g.screen),
          el("div", "copy", x.answer || g[x.locale][0]),
        );
        const controls = el("div", "actions");
        controls.append(
          button(t("Show me", "Dikhaayein"), () => guide(g), "primary", "next"),
          button(
            t("Read steps", "Steps padhein"),
            () => open(g),
            "soft",
            "book",
          ),
        );
        reply.append(
          controls,
          el("div", "muted", (x.answer ? "AI · " : "Guide match · ") + g.title),
        );
      } else
        reply.append(
          el(
            "div",
            "copy",
            t(
              "I couldn’t match that to an available guide. Try the menu name and action, or check your access with the workspace owner.",
              "Guide nahi mili. Menu ka naam aur action poochhein ya owner se permission check karein.",
            ),
          ),
        );
      const spoken = $(".hc-copy", reply);
      if (spoken)
        ($(".hc-actions", reply) || reply).append(
          voice.listen(spoken.textContent, x.mode),
        );
      log.append(reply);
      log.scrollTop = log.scrollHeight;
    }
    for (const x of chat) show(x);
    if (!chat.length) {
      const suggestions = [
        ...new Set([
          c.here[0],
          ...[
            "Pipeline",
            "Site visits",
            "AI Sales",
            "Inventory",
            "Security",
          ].map((screen) => c.guides.find((x) => x.screen === screen)),
        ]),
      ]
        .filter(Boolean)
        .slice(0, 3);
      for (const g of suggestions)
        prompts.append(
          button(
            g.title,
            () => {
              if (send.disabled) return;
              message.value = g.title;
              composer.requestSubmit();
            },
            "soft",
          ),
        );
      log.append(prompts);
    }
    message.onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        composer.requestSubmit();
      }
    };
    composer.onsubmit = async (e) => {
      e.preventDefault();
      const q = message.value.trim();
      if (!q || send.disabled) return;
      const { best, ranked } = matchGuides(q, c);
      const mode =
        language.value !== "auto"
          ? language.value
          : /[\u0900-\u097F]/.test(q)
            ? "hindi"
            : /\b(kaise|kese|karna|hai|kya|karu|karun|kare|karein|mera|meri|mujhe|chahiye|batao|jodu|kahan)\b/i.test(
                  q,
                )
              ? "hi"
              : "auto";
      const locale =
        mode === "hi" || mode === "hindi" ? "hi" : mode === "en" ? "en" : lang;
      prompts.remove();
      voice.lock();
      send.disabled = true;
      message.value = "";
      const asking = el("div", "questionBubble", q),
        pending = el(
          "div",
          "reply",
          t("Checking your guides…", "Guides dekh raha hoon…"),
        );
      if (best)
        pending.append(
          el("div", "muted", best.title),
          button(t("Show me", "Dikhaayein"), () => guide(best), "soft", "next"),
        );
      log.append(asking, pending);
      log.scrollTop = log.scrollHeight;
      let answer = "",
        g = best;
      try {
        const out = await api("helpdesk", {
          narration:
            mode === "hi" && window.PillarVoice.prefs().listen === "hi",
          question: q,
          language: mode,
          ids: ranked.map((x) => all.indexOf(x)),
          preferred: best ? all.indexOf(best) : null,
        });
        if (ticket !== generation || context().identity !== c.identity) return;
        if (Number.isInteger(out.guide) && c.guides.includes(all[out.guide])) {
          g = all[out.guide];
          answer = out.answer;
        }
      } catch {}
      if (ticket !== generation || context().identity !== c.identity) return;
      const item = { question: q, answer, guide: g, locale, mode };
      chat = [...chat.slice(-5), item];
      pending.remove();
      asking.remove();
      show(item);
      voice.enable();
      send.disabled = false;
    };
    if (innerWidth > 650) message.focus();
  }
  function hubActions(c, body) {
    if (!menu().length || !c.guides.length) return;
    const row = el("div", "launch");
    row.append(button("AI Help Assistant", assistant, "primary", "help"));
    function drawLaunch() {
      if (row.children.length > 1) row.lastElementChild.remove();
      const saved = progress(),
        path = journey(c),
        resume = saved && path.find((g) => stepId(g) === saved);
      if (path.length && !formDialog?.open)
        row.append(
          button(
            resume
              ? t("Resume tour", "Tour jaari rakhein")
              : saved === "done"
                ? t("Replay tour", "Tour phir dekhein")
                : t("Start tour", "Tour shuru karein"),
            () => tour(resume || path[0]),
            "soft",
            "next",
          ),
        );
    }
    drawLaunch();
    body.firstElementChild.after(row);
    refreshCheckpoint(account(), () => {
      if (row.isConnected) drawLaunch();
    });
  }

  function close() {
    releaseVoice();
    generation++;
    panel?.close();
    panel?.remove();
    panel = null;
  }
  function stop() {
    stepGuide = null;
    unmark();
    pin?.remove();
    pin = null;
  }
  function follow(g, pos = 0, mini = false) {
    close();
    stop();
    pin = el("div", "pin");
    pin.setAttribute("role", "region");
    pin.setAttribute("aria-label", "Step guide");
    const bar = el("div", "bar");
    const step = "Step " + (pos + 1) + " / " + g.en.length;
    bar.append(
      button(
        step,
        () => (mini ? follow(g, pos) : open(g)),
        "soft",
        "book",
        mini ? "Expand guide" : "Full guide",
      ),
    );
    if (!mini)
      bar.append(
        button(
          "",
          () => follow(g, pos, true),
          "plain",
          "min",
          "Minimize guide",
        ),
      );
    bar.append(button("", stop, "plain", "close", "Close guide"));
    pin.append(bar);
    if (!mini) {
      const desc = el("div", "tip");
      desc.setAttribute("aria-live", "polite");
      desc.append(
        el("strong", "title", g.tab || g.screen),
        el("div", "copy", g[lang][pos]),
      );
      const controls = el("div", "bar");
      if (pos)
        controls.append(
          button(t("Previous", "Peechhe"), () => follow(g, pos - 1), "soft"),
        );
      controls.append(
        pos + 1 === g.en.length
          ? button(t("Finish", "Poora hua"), stop, "primary")
          : button(t("Next", "Aage"), () => follow(g, pos + 1), "primary"),
      );
      pin.append(desc, controls);
    }
    mountPin();
    if (!mini && !guest && menu().length) {
      stepGuide = { g, pos };
      light(g, pos);
    }
    $("button", pin).focus({ preventScroll: true });
  }
  function mountPin() {
    if (!pin) return;
    const host = formDialog?.open ? formDialog : document.body;
    pin.classList.toggle("hc-inline", host === formDialog);
    if (pin.parentNode !== host) {
      if (host === formDialog && $("form", host)) $("form", host).before(pin);
      else host.append(pin);
    }
  }
  const normalize = (x) =>
    x
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .trim();
  const screenName = (x) =>
    ({
      Access: "Account access",
      Buyer: "Project portal",
      Review: "Client review",
      Connect: "WhatsApp setup",
    })[x] || x;
  function open(initial) {
    releaseVoice();
    generation++;
    if (tracking) pause();
    const c = context();
    if (!c.guides.length) return;
    if (!panel) {
      query = "";
      category = "";
      panel = el("dialog", "shell");
      panel.setAttribute("aria-label", "Help Centre");
      panel.addEventListener("cancel", (e) => {
        e.preventDefault();
        close();
      });
      document.body.append(panel);
    }
    article = c.guides.includes(initial) ? initial : null;
    render(c);
    if (!panel.open) panel.showModal();
  }
  function switchLanguage() {
    lang = t("hi", "en");
    try {
      localStorage.setItem("pillar.help.language", lang);
    } catch {}
  }
  function render(c) {
    const bar = el("div", "bar");
    const toggle = button(
      t("Hinglish", "English"),
      () => {
        switchLanguage();
        render(c);
      },
      "soft",
    );
    bar.append(
      article
        ? button(t("Back", "Wapas"), () => open(), "plain", "back")
        : el("strong", "brand", "Help Centre"),
      toggle,
      button("", close, "plain", "close", "Close help"),
    );
    const body = el("div", "scroll");
    panel.replaceChildren(bar, body);
    if (article) {
      const g = article;
      const hero = el("div", "hero");
      const title = el("h2", "heading", g.title);
      title.tabIndex = -1;
      hero.append(
        el(
          "div",
          "over",
          [screenName(g.screen), g.tab].filter(Boolean).join("  /  "),
        ),
        title,
      );
      const list = el("ol", "steps");
      g[lang].forEach((line, i) => {
        const row = el("li", "step");
        row.append(el("span", "num", String(i + 1)), el("div", "copy", line));
        list.append(row);
      });
      const foot = el("div", "foot");
      foot.append(
        button(
          t("Follow along", "Saath mein steps dekhein"),
          () => guide(g),
          "primary",
          "book",
        ),
        el(
          "div",
          "muted",
          t(
            "Keep steps on screen while you work. You control every action.",
            "Kaam karte waqt steps dikhenge. Har action aap khud karenge.",
          ),
        ),
      );
      body.append(hero, list, foot);
      const related = c.guides.filter((x) => x !== g && x.screen === g.screen);
      if (related.length) {
        const group = el("div", "group");
        group.append(el("div", "label", t("Related guides", "Aur guides")));
        related.forEach((x) => group.append(card(x)));
        body.append(group);
      }
      title.focus();
      return;
    }
    const hero = el("div", "hero");
    const field = el("div", "field");
    field.innerHTML = icon("search");
    const input = el("input", "search");
    input.type = "search";
    input.value = query;
    input.autocomplete = "off";
    input.placeholder = t(
      "Search all available guides…",
      "Kya karna chahte hain?",
    );
    input.setAttribute("aria-label", "Search help");
    field.append(input);
    hero.append(
      el("div", "over", t("Step-by-step guides", "Step-by-step madad")),
      el("h2", "heading", t("How can we help?", "Kaise madad karein?")),
      field,
    );
    const group = el("div", "group"),
      results = el("div", "results");
    const modules = [...new Set(c.guides.map((g) => g.screen))].sort();
    const select = el("select", "filter");
    select.setAttribute("aria-label", "Filter guides");
    select.add(new Option(t("All topics", "Saare topics"), ""));
    modules.forEach((m) => select.add(new Option(screenName(m), m)));
    select.value = category;
    const count = el("span", "muted");
    count.setAttribute("aria-live", "polite");
    const tools = el("div", "bar");
    tools.append(count);
    if (modules.length > 1) tools.append(select);
    group.append(tools, results);
    body.append(hero, group);
    hubActions(c, body);
    function refresh() {
      query = input.value;
      category = select.value;
      const terms = normalize(query)
        .split(" ")
        .filter(
          (x) =>
            ![
              "how",
              "do",
              "i",
              "the",
              "to",
              "kaise",
              "kare",
              "karein",
              "hai",
              "karu",
              "karna",
              "ko",
              "ki",
              "mein",
              "se",
              "a",
            ].includes(x),
        );
      const rank = (g) =>
        terms.reduce(
          (n, w) =>
            n +
            Number(
              normalize([g.title, g.tab, g.screen, g.tags].join(" ")).includes(
                w,
              ),
            ),
          0,
        );
      const matches = c.guides
        .filter((g) => !category || g.screen === category)
        .filter((g) => {
          const words = normalize(
            [g.screen, g.tab, g.title, g.tags, ...g.en, ...g.hi].join(" "),
          );
          return terms.every((w) => words.includes(w));
        })
        .sort((a, b) => rank(b) - rank(a));
      count.textContent =
        matches.length +
        t(matches.length === 1 ? " guide" : " guides", " guides");
      results.replaceChildren();
      if (!matches.length) {
        results.append(
          el("h3", "empty", t("No matching guide", "Guide nahi mili")),
          el(
            "div",
            "muted",
            t(
              "Try a shorter term or check which menus your role can access.",
              "Chhota keyword try karein ya apne role ka menu check karein.",
            ),
          ),
          button(
            t("Reset search", "Search hataayein"),
            () => {
              select.value = input.value = "";
              refresh();
              input.focus();
            },
            "soft",
          ),
        );
        return;
      }
      const home = !query && !category;
      if (home) {
        results.append(
          el(
            "div",
            "label",
            t("On this screen", "Is screen par") +
              " · " +
              screenName(c.current),
          ),
        );
        c.here.forEach((g) => results.append(card(g, true)));
        if (modules.length > 1)
          results.append(
            el("div", "label", t("Browse by topic", "Topic chunein")),
          );
        modules
          .filter((x) => x !== c.current)
          .forEach((m) => {
            const n = c.guides.filter((g) => g.screen === m).length;
            const b = button(
              screenName(m),
              () => {
                select.value = m;
                refresh();
                body.scrollTop = 0;
                select.focus();
              },
              "topic",
              "book",
            );
            b.append(el("span", "badge", String(n)));
            results.append(b);
          });
      } else {
        results.append(
          button(
            t("All topics", "Saare topics"),
            () => {
              select.value = input.value = "";
              refresh();
              input.focus();
            },
            "plain",
            "back",
          ),
        );
        matches.forEach((g) => results.append(card(g)));
      }
    }
    input.oninput = refresh;
    select.onchange = refresh;
    input.onkeydown = (e) => {
      if (e.key === "Enter") $(".hc-card", results)?.click();
    };
    refresh();
    if (panel.open) input.focus();
    else input.autofocus = true;
  }
  function card(g, current = false) {
    const b = button(
      "",
      () => open(g),
      "card" + (current ? " hc-current" : ""),
    );
    const info = el("span", "info");
    info.append(
      el(
        "span",
        "muted",
        [g.tab || screenName(g.screen), g.en.length + " steps"].join(" · "),
      ),
      el("strong", "title", g.title),
    );
    b.append(info);
    b.insertAdjacentHTML("beforeend", icon("next"));
    return b;
  }
  function sync() {
    const c = context();
    if (identity !== c.identity) {
      close();
      stop();
      pause();
      chat = [];
      window.PillarVoice?.cancel();
      if (!menu().length) tourAccount = null;
      identity = c.identity;
    }
    mountPin();
    if (
      !switching &&
      tracking &&
      (formDialog?.open ||
        tracking.screen !== c.current ||
        !tourBox?.isConnected)
    )
      pause();
    if (
      stepGuide &&
      (!marked?.isConnected ||
        !!marked?.closest("dialog") !== !!formDialog?.open)
    )
      light(stepGuide.g, stepGuide.pos);
    function add(host, mode) {
      if (!host || host.querySelector(".hc-trigger")) return;
      const b = button(
        "Help Centre",
        () => open(),
        "trigger",
        "help",
        "Help Centre",
      );
      b.setAttribute("aria-keyshortcuts", "?");
      b.title = "Help Centre (?)";
      if (mode === "header") host.firstElementChild.after(b);
      else if (mode === "dialog" || mode === "auth") host.append(b);
      else host.prepend(b);
    }
    const header = $(".body > header"),
      auth = $(".entry article");
    if (header) {
      add(header, "header");
      if (!$(".pv-trigger", header)) {
        const control = button(
          "",
          () =>
            tracking
              ? $(".hc-tourAudio button:last-child", tourBox)?.click()
              : window.PillarVoice.settings(),
          "trigger pv-trigger",
          "sound",
          "Voice settings",
        );
        $(".hc-trigger", header).before(control);
      }
      account();
    } else if (auth) add(auth, "auth");
    else if (guest || main.firstElementChild)
      add(guest ? document.body : main, "standalone");
    if (formDialog?.open) add($(".tools", formDialog) || formDialog, "dialog");
  }
  const observer = new MutationObserver(sync);
  observer.observe(main, { childList: true });
  if (formDialog)
    observer.observe(formDialog, {
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "?" &&
      !$(".pv-sheet") &&
      !e.defaultPrevented &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !panel &&
      !e.target.isContentEditable &&
      !e.target.closest("input,textarea,select")
    ) {
      e.preventDefault();
      open();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel && !formDialog?.open && !$(".pv-sheet")) {
      if (tracking) pause();
      else if (pin) stop();
    }
  });
  window.PillarHelp = { open, sync, welcome };
  window.addEventListener("hashchange", () => {
    if (!guest && location.hash === "#help") {
      history.replaceState(null, "", location.pathname + location.search);
      open();
    }
  });
  sync();
})();
