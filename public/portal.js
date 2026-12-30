(() => {
  const {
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
    eoiFields,
    kitFields,
    paymentPlan,
    read,
    download,
    pass,
  } = ERP;
  const root = document.querySelector("main"),
    toast = document.querySelector("[role=status]");
  const slug = location.pathname.slice(3),
    cp = new URLSearchParams(location.search).get("cp") || "";
  let ticket = "",
    page,
    home,
    working = false,
    timer;
  let enquiryDraft = { name: "", phone: "", budget: "", whatsappBrochure: false },
    enquiryRequest,
    enquirySent = false,
    enquiryChatURL = "",
    enquiryWorking = false;
  const smsCooldowns = new Map();
  let smsTimer, portalPending = false, portalOperation = "", portalDelivery = "sms";
  const msg = (t) => {
    toast.textContent = t;
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => (toast.hidden = true), 5000);
  };
  async function call(b) {
    const response = await fetch("/api/portal", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      ...(["enquiry", "request"].includes(b.op) ? { signal: AbortSignal.timeout(20000) } : {}),
      body: JSON.stringify({
        ...b,
        slug,
        cp,
        ticket,
        adPlan: new URLSearchParams(location.search).get("pillar_ad"),
      }),
    });
    const data = await response.json();
    if (response.status === 401) {
      home = null;
      ticket = "";
      render();
    }
    if (!response.ok) throw Object.assign(Error(data.error || "Unable to complete your request. Please try again."), { field: data.field, retryAfter: data.retryAfter, status: response.status });
    return data;
  }
  const units = () =>
    page.units.map((x) => [
      x.id,
      [x.label, x.layout, x.tower, x.area && x.area + " sq ft"]
        .filter(Boolean)
        .join(" · "),
    ]);
  const graphic = (x) =>
    x
      ? '<img alt="Partner" src="data:' +
        e(x.mime) +
        ";base64," +
        e(x.download) +
        '">'
      : "";
  function calculator() {
    return card(
      "Plan your budget",
      "Illustrative monthly instalment and gross annual yield.",
      form(
        "estimate",
        number("Home value ₹", "value", 6000000) +
          number("Loan principal ₹", "principal", 4000000) +
          number("Annual rate %", "interest", 8) +
          number("Years", "years", 20) +
          number("Monthly rent ₹", "rent", 20000),
        "Calculate",
      ) + '<output id="estimate"></output>',
    );
  }
  function auth() {
    return card(
      "Access your project",
      "Verify your phone for cost sheets, passes, applications and statements.",
      '<form data-erp="login" class="opform">' +
        select("Portal", "role", ["buyer", "partner"]) +
          '<label for="portal-name">Name<input id="portal-name" name="name" required maxlength="80" autocomplete="name"></label>' +
          '<label for="portal-phone">Phone with country code<input id="portal-phone" name="phone" type="tel" required maxlength="40" autocomplete="tel" placeholder="+91 98765 43210" aria-describedby="portal-phone-error"></label><p id="portal-phone-error" class="portal-error" data-portal-error="phone" role="alert"></p>' +
          '<div data-portal-sms><button type="button" data-do="request" data-args="{}" hidden disabled>Send code</button><p data-portal-sms-help></p></div>' +
          '<div data-portal-whatsapp><button type="button" data-do="request" data-args="{&quot;delivery&quot;:&quot;whatsapp&quot;}" disabled>Send code on WhatsApp</button><p data-portal-whatsapp-help></p></div>' +
          '<label for="portal-code">One-time code<input id="portal-code" name="code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" aria-describedby="portal-code-hint portal-code-error"></label><small id="portal-code-hint">Enter the six-digit code. It expires in five minutes and can be used once.</small><p id="portal-code-error" class="portal-error" data-portal-error="code" role="alert"></p>' +
          '<button type="submit" data-portal-verify>Verify phone</button><p class="portal-error" data-portal-error="action" role="alert"></p><p data-portal-feedback role="status" aria-live="polite"></p></form>',
    );
  }
  function smsKey(form) {
    let phone = form.elements.phone.value.replace(/[\s()+-]/g, "");
    if (phone.length === 10) phone = "91" + phone;
    return form.elements.role.value + "/" + phone;
  }
  function updatePortalSMS() {
    const form = root.querySelector('[data-erp="login"]');
    if (!form) { clearInterval(smsTimer); smsTimer = undefined; return; }
    const buyer = form.elements.role.value === "buyer";
    const available = buyer ? page.buyerSMS?.available ?? page.sms : page.sms;
    const button = form.querySelector('[data-do="request"]');
    const remaining = Math.max(0, Math.ceil(((smsCooldowns.get(smsKey(form)) || 0) - Date.now()) / 1000));
    button.hidden = !available;
    button.disabled = portalPending || remaining > 0;
    button.textContent = portalOperation === "request" && portalDelivery === "sms" ? "Sending…" : remaining > 0 ? "Resend in " + remaining + "s" : "Send code";
    const wa = form.querySelector("[data-portal-whatsapp]");
    wa.hidden = !buyer;
    const waButton = wa.querySelector("button");
    waButton.disabled = portalPending || remaining > 0 || !page.buyerWhatsApp?.available;
    waButton.textContent = portalOperation === "request" && portalDelivery === "whatsapp" ? "Sending on WhatsApp…" : remaining > 0 ? "Resend in " + remaining + "s" : "Send code on WhatsApp";
    wa.querySelector("[data-portal-whatsapp-help]").textContent = page.buyerWhatsApp?.available ? "Request one WhatsApp code for this phone. It will not also send an SMS." : "Setup required: " + (page.buyerWhatsApp?.message || "Ask the workspace owner to set up Buyer WhatsApp OTP.");
    form.querySelector("[data-portal-sms-help]").textContent = available
      ? "Send a code to this phone, then enter it below."
      : buyer ? page.buyerSMS?.message || "SMS codes are unavailable. Get your one-time code privately from the project team." : "Get your one-time code privately from the project team.";
    const verify = form.querySelector("[data-portal-verify]");
    verify.disabled = portalPending;
    verify.textContent = portalOperation === "login" ? "Verifying…" : "Verify phone";
    if (remaining > 0 && !smsTimer) smsTimer = setInterval(updatePortalSMS, 500);
    if (!remaining && smsTimer) { clearInterval(smsTimer); smsTimer = undefined; }
  }
  function callback() {
    const callbackField = (name, label, hint, attrs) =>
      `<label for="callback-${name}">${label}<input id="callback-${name}" name="${name}" value="${e(enquiryDraft[name])}" aria-describedby="callback-${name}-hint callback-${name}-error" ${attrs}><small id="callback-${name}-hint">${hint}</small><span id="callback-${name}-error" data-callback-error="${name}" class="callback-error" role="alert"></span></label>`;
    return card(
      "Request a callback",
      "Enquire about " + page.name + ". The project team will contact you about this request.",
      enquirySent
        ? callbackSuccess()
        : '<form data-erp="enquiry" class="opform callback-form" novalidate>' +
          callbackField("name", "Full name", "How should the team address you?", 'type="text" required maxlength="80" autocomplete="name"') +
          callbackField("phone", "Phone with country code", "For example +91 98765 43210.", 'type="tel" required maxlength="40" autocomplete="tel" placeholder="+91 98765 43210"') +
          callbackField("budget", "Budget (optional, INR)", "Enter an amount in rupees, or leave it blank.", 'type="text" inputmode="decimal" maxlength="14" placeholder="For example 6000000"') +
          `<label class="callback-whatsapp-consent"><input type="checkbox" name="whatsappBrochure" ${enquiryDraft.whatsappBrochure ? "checked" : ""}>Send me this project’s brochure and location on WhatsApp.</label>` +
          `<label class="callback-whatsapp-consent"><input type="checkbox" name="whatsappEnquiry" ${enquiryDraft.whatsappEnquiry ? "checked" : ""}>Start a WhatsApp conversation with the project team about this enquiry. This is separate from marketing consent.</label>` +
          '<p class="callback-privacy">This requests a callback only. It does not sign you up for marketing or unlock private buyer documents.</p>' +
          '<p data-callback-error="action" class="callback-error" role="alert"></p><button type="submit">Request callback</button><p data-callback-status role="status" aria-live="polite"></p></form>',
    );
  }
  function callbackSuccess() {
    return '<div class="callback-success" role="status"><p>Thank you. Your callback request has been received.</p>' +
      (enquiryChatURL ? '<a class="portal-whatsapp-chat" href="' + e(enquiryChatURL) + '" target="_blank" rel="noopener noreferrer">Continue on WhatsApp</a><p>Open the company chat, then tap Send in WhatsApp to start. This does not unlock buyer documents.</p>' : '') + '</div>';
  }
  async function requestCallback(form) {
    if (working || enquiryWorking || enquirySent) return;
    const values = Object.fromEntries(new FormData(form));
    enquiryDraft = { name: values.name.trim(), phone: values.phone.trim(), budget: values.budget.trim(), whatsappBrochure: form.elements.whatsappBrochure.checked, whatsappEnquiry: form.elements.whatsappEnquiry?.checked === true };
    for (const el of form.querySelectorAll("[data-callback-error]")) el.textContent = "";
    for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
    const showError = (name, message) => {
      const field = ["name", "phone", "budget"].includes(name) ? name : "action";
      form.querySelector(`[data-callback-error="${field}"]`).textContent = message;
      const input = form.elements.namedItem(field);
      input?.setAttribute("aria-invalid", "true");
      input?.focus();
    };
    if (!enquiryDraft.name || enquiryDraft.name.length > 80 || /[\u0000-\u001f\u007f]/.test(enquiryDraft.name))
      return showError("name", "Enter your full name, up to 80 characters.");
    if (!/^[1-9]\d{7,14}$/.test(enquiryDraft.phone.replace(/[\s()+-]/g, "")))
      return showError("phone", "Enter a valid phone with country code, for example +91 98765 43210.");
    if (enquiryDraft.budget && (!/^\d{1,11}(\.\d{1,2})?$/.test(enquiryDraft.budget) || Number(enquiryDraft.budget) <= 0))
      return showError("budget", "Enter a positive budget in INR, or leave it blank.");
    const signature = JSON.stringify(enquiryDraft);
    if (enquiryRequest?.signature !== signature) enquiryRequest = { signature, submission: crypto.randomUUID() };
    enquiryWorking = true;
    form.setAttribute("aria-busy", "true");
    const controls = [...form.querySelectorAll("input, button")];
    controls.forEach(el => el.disabled = true);
    const status = form.querySelector("[data-callback-status]");
    const button = form.querySelector("button");
    button.textContent = "Submitting…";
    status.textContent = "Submitting your callback request…";
    try {
      // This action never uses buyer login or creates a portal ticket.
      const accepted = await call({ op: "enquiry", ...enquiryDraft, submission: enquiryRequest.submission });
      try { const url = new URL(accepted.whatsappURL); enquiryChatURL = url.protocol === "https:" && url.hostname === "wa.me" ? url.href : ""; } catch { enquiryChatURL = ""; }
      enquirySent = true;
      enquiryDraft = { name: "", phone: "", budget: "", whatsappBrochure: false, whatsappEnquiry: false };
      form.outerHTML = callbackSuccess();
    } catch (error) {
      status.textContent = "";
      controls.forEach(el => el.disabled = false);
      showError(error.field, ["AbortError", "TimeoutError", "TypeError"].includes(error.name)
        ? "Unable to confirm your request. Please try again."
        : error.message || "Unable to confirm your request. Please try again.");
    } finally {
      enquiryWorking = false;
      if (form.isConnected) {
        form.removeAttribute("aria-busy");
        controls.forEach(el => el.disabled = false);
        button.textContent = "Request callback";
      }
    }
  }
  function buyer() {
    const bookings = home.deals
      .map((d) =>
        row(
          "Booking #" + d.id + " · " + d.label,
          cash(d.collected) +
            " paid · " +
            cash(d.price - d.collected) +
            " outstanding",
          paper("ledger", "", { deal: d.id }) +
            d.receipts
              .map((r) =>
                action("Receipt " + r.reference, "paper", {
                  kind: "receipt",
                  deal: d.id,
                  receipt: r.id,
                }),
              )
              .join(""),
        ),
      )
      .join("");
    const tours = home.tours
      .map((t) => {
        const check = home.checkins.find((x) => x.tour === t.id);
        return row(
          when(t.at),
          t.status + (check?.rating ? " · " + check.rating + "/5" : ""),
          t.status === "Scheduled"
            ? action("Show gate QR", "pass", { tour: t.id })
            : check && !check.rating
              ? form(
                  "rate",
                  h("tour", t.id) +
                    select("Rate your visit", "rating", [5, 4, 3, 2, 1]),
                  "Send feedback",
                )
              : "",
        );
      })
      .join("");
    const demands = home.demands
      .map((x) =>
        row(
          x.title + " · " + x.unit,
          cash(x.dueAmount) + " due",
          paper("demand", x.ref) + x.photos.map(proof).join(""),
        ),
      )
      .join("");
    const loans = home.loans
      .map((r) =>
        more(
          r.bank + " · " + r.stage,
          r.checklist
            .map((k) =>
              row(
                k,
                r.files.includes(k) ? "Received" : "Pending",
                r.stage === "Docs pending"
                  ? form(
                      "document",
                      h("ref", r.ref) +
                        h("document", k) +
                        file("PDF / image · 2 MB"),
                      "Submit file",
                    )
                  : "",
              ),
            )
            .join(""),
        ),
      )
      .join("");
    return (
      (home.bookingOffers || [])
        .map((x) =>
          card(
            "Booking offer · " + x.label,
            "List price " +
              cash(x.price) +
              " · offer expires " +
              when(x.until) +
              " · payment due " +
              when(x.due),
            form(
              "acceptBooking",
              h("ref", x.ref) +
                h("price", x.price) +
                input(
                  "Type BOOK to confirm this unit at the listed price",
                  "confirm",
                ),
              "Confirm unit booking",
            ),
          ),
        )
        .join("") +
      card(
        "Cost sheet",
        "Select an available unit for a personalised PDF.",
        paymentPlan(units(), "") +
          home.quotes
            .map((x) =>
              row("Quote #" + x.id, cash(x.total), paper("quote", x.ref)),
            )
            .join(""),
      ) +
      card("Site visits", "Present the QR at reception.", tours || empty) +
      card(
        "Bookings and receipts",
        "Download your current statement.",
        bookings || empty,
      ) +
      card(
        "Construction updates",
        "Check current balances before remitting.",
        demands || empty,
      ) +
      card(
        "Loan documents",
        "Use synthetic files only in the pilot.",
        loans || empty,
      ) +
      card(
        "Expression of interest",
        "Only use the last four characters of ID.",
        home.queue.length
          ? home.queue
              .map((r) =>
                row(
                  r.priority
                    ? "EOI-" + String(r.priority).padStart(3, "0")
                    : "Application",
                  r.status + " · " + cash(r.amount),
                  ["Verified", "Allotted"].includes(r.status)
                    ? paper("eoi", r.ref)
                    : "",
                ),
              )
              .join("")
          : form("eoi", eoiFields(units()), "Submit EOI"),
      )
    );
  }
  function partner() {
    const k = home.kit;
    return (
      card(
        "Protect a buyer",
        "45 days from registration. Duplicate claims are checked against the CRM.",
        form(
          "register",
          input("Buyer name", "name") + input("Buyer phone", "phone"),
          "Register buyer",
        ) +
          home.claims
            .map((x) =>
              row(
                "#" + x.lead + " · " + x.phone + " · " + x.status,
                "Registered " +
                  when(x.registered) +
                  " · protected until " +
                  when(x.until),
              ),
            )
            .join(""),
      ) +
      card(
        "Apply for a buyer",
        "Use verified buyer instructions.",
        form(
          "eoi",
          select(
            "Registration",
            "lead",
            home.claims.map((x) => [x.lead, x.phone]),
          ) + eoiFields(units()),
          "Submit EOI",
        ),
      ) +
      card(
        "Marketing kit",
        "Create a referral page with a public phone and agency name.",
        form(
          "kit",
          kitFields(k?.agency || home.name, k?.contact || home.phone),
          "Save partner details",
        ) +
          (k
            ? link(
                location.origin + location.pathname + "?cp=" + k.code,
                "Open referral page and posters ↗",
              )
            : ""),
      )
    );
  }
  function render() {
    const p = page,
      k = p.partner;
    root.innerHTML =
      '<div class="projectHero">' +
      graphic(k?.logo) +
      "<div><small>" +
      e(p.brand) +
      " · " +
      e(p.rera) +
      "</small><h1>" +
      e(p.name) +
      "</h1><p>" +
      e(p.summary) +
      "</p>" +
      (k ? "<p>" + e(k.agency) + " · +" + e(k.contact) + "</p>" : "") +
      '<div class="opactions">' +
      link(p.brochure, "Brochure ↗") +
      link(p.floorplan, "Floor plan ↗") +
      link(p.tour, "Virtual tour ↗") +
      '</div></div></div><div class="opgrid"><div>' +
      (home
        ? card(
            home.name,
            home.role + " · 30 minute session",
            action("Sign out", "logout"),
          ) + (home.role === "buyer" ? buyer() : partner())
        : callback() + auth()) +
      "</div><div>" +
      card(
        "Live availability",
        p.units.length + " units · Prices subject to confirmation",
        units()
          .map(([, t]) => row(t, "Available"))
          .join("") + action("Refresh stock", "refresh"),
      ) +
      calculator() +
      (k
        ? card(
            "Share this project",
            "10 branded status designs",
            '<canvas width="1080" height="1920" id="poster"></canvas>' +
              form(
                "poster",
                select(
                  "Design",
                  "design",
                  Array.from({ length: 10 }, (_, i) => [
                    i,
                    "Design " + (i + 1),
                  ]),
                ),
                "Download PNG",
              ) +
              link(
                "https://wa.me/?text=" +
                  encodeURIComponent(p.name + " " + location.href),
                "Share referral link on WhatsApp ↗",
              ),
          )
        : "") +
      card("Project disclosures", p.terms, "") +
      "</div></div>";
    if (k) poster(0);
    updatePortalSMS();
  }
  async function poster(n, save = false) {
    const cv = document.getElementById("poster"),
      c = cv.getContext("2d");
    const hue = (160 + n * 29) % 360;
    c.fillStyle = "hsl(" + hue + ",44%,18%)";
    c.fillRect(0, 0, 1080, 1920);
    c.fillStyle = "hsl(" + hue + ",55%,80%)";
    c.beginPath();
    c.arc(870, 760, 390, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 7; i++) {
      const height = 240 + ((i * 317 + n * 59) % 600);
      c.fillStyle = "hsl(" + hue + ",32%," + (26 + i * 5) + "%)";
      c.fillRect(i * 160, 1320 - height, 154, height);
      c.fillStyle = "#ffedcd";
      for (let y = 1320 - height + 35; y < 1290; y += 63)
        for (let x = 0; x < 3; x++)
          if ((y + x + n) % 4) c.fillRect(i * 160 + 20 + x * 44, y, 22, 27);
    }
    function text(str, y, size) {
      c.fillStyle = "#fff";
      c.font = "bold " + size + "px sans-serif";
      c.fillText(str, 62, y, 946);
    }
    text(page.brand, 130, 56);
    text(page.name, 305, 103);
    text(page.rera, 400, 42);
    text(page.partner.agency, 1490, 69);
    text("+" + page.partner.contact, 1590, 64);
    text(location.host + location.pathname, 1790, 36);
    if (page.partner.logo) {
      const img = new Image();
      img.src =
        "data:" +
        page.partner.logo.mime +
        ";base64," +
        page.partner.logo.download;
      await img.decode();
      c.drawImage(img, 72, 570, 180, 180);
    }
    if (save) {
      const a = document.createElement("a");
      a.download = slug + "-" + (n + 1) + ".png";
      a.href = cv.toDataURL("image/png");
      a.click();
    }
  }
  async function refresh() {
    page = await call({ op: "page" });
    if (ticket) home = await call({ op: "home" });
    render();
  }
  async function act(b) {
    if (working || enquiryWorking) return;
    working = true;
    const portalForm = ["request", "login"].includes(b.op) ? root.querySelector('[data-erp="login"]') : null;
    let portalControls = [];
    try {
      if (
        b.op === "acceptBooking" &&
        !confirm(
          "Confirm this property booking? The unit will be marked booked. No payment is taken here.",
        )
      )
        return;
      if (b.op === "refresh") return await refresh();
      if (b.op === "poster") return await poster(+b.design, true);
      if (b.op === "estimate") {
        const rate = +b.interest / 1200,
          m = +b.years * 12,
          v = +b.value,
          l = +b.principal;
        if (!(m > 0 && v >= l && l > 0 && rate >= 0 && +b.rent >= 0))
          throw Error("Check the amounts and term.");
        const emi = rate ? (l * rate) / (1 - Math.pow(1 + rate, -m)) : l / m;
        document.querySelector("output").textContent =
          "Monthly EMI " +
          cash(Math.round(emi) * 100) +
          " · Gross yield " +
          ((+b.rent * 1200) / v).toFixed(2) +
          "%";
        return;
      }
      if (b.op === "request") {
        const f = portalForm;
        if (!f.elements.phone.reportValidity()) return;
        b.phone = f.elements.phone.value;
        b.role = f.elements.role.value;
      }
      if (portalForm) {
        portalForm.querySelectorAll("[data-portal-error]").forEach(el => el.textContent = "");
        portalForm.querySelectorAll("[aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
        portalPending = true;
        portalOperation = b.op;
        portalDelivery = b.delivery || "sms";
        portalControls = [...portalForm.querySelectorAll("input, select, button")].map(el => [el, el.disabled]);
        portalControls.forEach(([el]) => el.disabled = true);
        portalForm.setAttribute("aria-busy", "true");
        portalForm.querySelector("[data-portal-feedback]").textContent = b.op === "request" ? "Requesting your " + (portalDelivery === "whatsapp" ? "WhatsApp" : "SMS") + " code…" : "Verifying your phone…";
        updatePortalSMS();
      }
      const r = await call(b);
      if (r.download) {
        download(r);
        if (b.op === "quote") await refresh();
        return;
      }
      if (r.qr) return pass(r);
      if (b.op === "request") {
        smsCooldowns.set(smsKey(portalForm), Date.now() + (r.retryAfter || 60) * 1000);
        portalForm.querySelector("[data-portal-feedback]").textContent = r.message || "SMS accepted for delivery. Check your phone for the code.";
        return;
      }
      if (b.op === "logout") {
        ticket = "";
        home = null;
      }
      if (r.ticket) ticket = r.ticket;
      await refresh();
      msg(r.message || "Updated");
    } catch (err) {
      if (portalForm?.isConnected) {
        const name = ["phone", "code"].includes(err.field) ? err.field : "action";
        portalForm.querySelector(`[data-portal-error="${name}"]`).textContent = ["AbortError", "TimeoutError", "TypeError"].includes(err.name) ? "Delivery or verification could not be confirmed. Check your phone before requesting another code." : err.message;
        portalForm.elements.namedItem(name)?.setAttribute("aria-invalid", "true");
        portalForm.querySelector("[data-portal-feedback]").textContent = "";
        if (b.op === "request") {
          if (err.retryAfter || ["AbortError", "TimeoutError", "TypeError"].includes(err.name)) smsCooldowns.set(smsKey(portalForm), Date.now() + (err.retryAfter || 60) * 1000);
          if (b.role === "buyer" && err.status === 409) page[b.delivery === "whatsapp" ? "buyerWhatsApp" : "buyerSMS"] = { available: false, message: err.message };
        }
      } else msg(err.message);
    } finally {
      working = false;
      if (portalForm) {
        portalPending = false;
        portalOperation = "";
        portalForm.removeAttribute("aria-busy");
        portalControls.forEach(([el, disabled]) => el.disabled = disabled);
        updatePortalSMS();
        portalForm.querySelector('[aria-invalid="true"]')?.focus();
      }
    }
  }
  root.onclick = (event) => {
    const el = event.target.closest("[data-do]");
    if (el) act({ op: el.dataset.do, ...JSON.parse(el.dataset.args) });
  };
  root.onsubmit = (event) => {
    event.preventDefault();
    if (event.target.dataset.erp === "enquiry") return requestCallback(event.target);
    read(event.target)
      .then(act)
      .catch((err) => msg(err.message));
  };
  root.onchange = (event) => {
    if (event.target.name === "design") poster(+event.target.value);
    if (event.target.closest('[data-erp="login"]')) updatePortalSMS();
  };
  root.addEventListener("input", event => {
    if (event.target.name === "phone" && event.target.closest('[data-erp="login"]')) updatePortalSMS();
  });
  refresh().catch((err) => (root.textContent = err.message));
})();
