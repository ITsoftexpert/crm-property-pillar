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
    if (!response.ok) throw Error(data.error);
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
      form(
        "login",
        select("Portal", "role", ["buyer", "partner"]) +
          input("Name", "name") +
          input("Phone", "phone", "", "tel") +
          (page.sms
            ? action("Send code", "request")
            : "<p>Get your one-time code privately from the project team.</p>") +
          input("One-time code", "code"),
        "Verify phone",
      ),
    );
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
        : auth()) +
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
    if (working) return;
    working = true;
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
        const f = root.querySelector('[data-erp="login"]');
        b.phone = f.elements.phone.value;
        b.role = f.elements.role.value;
      }
      const r = await call(b);
      if (r.download) {
        download(r);
        if (b.op === "quote") await refresh();
        return;
      }
      if (r.qr) return pass(r);
      if (b.op === "request") return msg("Check your phone for the code.");
      if (b.op === "logout") {
        ticket = "";
        home = null;
      }
      if (r.ticket) ticket = r.ticket;
      await refresh();
      msg(r.message || "Updated");
    } catch (err) {
      msg(err.message);
    } finally {
      working = false;
    }
  }
  root.onclick = (event) => {
    const el = event.target.closest("[data-do]");
    if (el) act({ op: el.dataset.do, ...JSON.parse(el.dataset.args) });
  };
  root.onsubmit = (event) => {
    event.preventDefault();
    read(event.target)
      .then(act)
      .catch((err) => msg(err.message));
  };
  root.onchange = (event) => {
    if (event.target.name === "design") poster(+event.target.value);
  };
  refresh().catch((err) => (root.textContent = err.message));
})();
