import { catalog, estimate } from "./estimate.js";
const presets = {
  Custom: [],
  Builder: [0, 1, 2, 3, 5, 7],
  "Channel partner": [0, 1, 2, 5, 6],
  Brokerage: [0, 1, 2, 8, 9, 10],
};
const amount = (q, n) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: q.currency,
  }).format(n / 100);
window.quotePanel = () => {
  const old = s.quote;
  const policy = settings.moduleRates;
  const catalog = policy.rows;
  const select = (name, values) =>
    "<label>" +
    name +
    '<select name="' +
    name +
    '">' +
    values
      .map(
        (v) =>
          "<option " +
          (old?.[name] === v ? "selected" : "") +
          ">" +
          v +
          "</option>",
      )
      .join("") +
    "</select></label>";
  const group = (title, rows) =>
    "<section><h3>" +
    title +
    "</h3>" +
    rows
      .map(
        ([key, label]) =>
          '<label class="check"><input type="checkbox" name="keys" value="' +
          key +
          '" ' +
          (old?.keys.includes(key) ? "checked" : "") +
          ">" +
          label +
          ' <small data-cost="' +
          key +
          '"></small></label>',
      )
      .join("") +
    "</section>";
  queueMicrotask(() => {
    const f = document.getElementById("estimate");
    if (!f) return;
    const recalc = (e) => {
      if (e?.target.name === "preset") {
        const preset = presets[f.elements.preset.value];
        f.querySelectorAll("input").forEach(
          (el, i) => (el.checked = preset.includes(i)),
        );
        f.elements.mode.value = "Native";
      }
      const data = new FormData(f),
        currency = data.get("currency");
      catalog.forEach(
        ([k, , inr, aed]) =>
          (f.querySelector('[data-cost="' + k + '"]').textContent =
            amount({ currency }, 100 * (currency === "INR" ? inr : aed)) +
            "/mo"),
      );
      const output = f.querySelector("output");
      try {
        const q = estimate(
          {
            ...Object.fromEntries(data),
            keys: data.getAll("keys"),
          },
          s.billing.pricing,
          policy,
        );
        output.textContent = [
          (q.ends
            ? "Prorated " + q.remaining + " of " + q.days + " days · "
            : "") +
            "Base " +
            amount(q, q.base),
          "Annual savings " + amount(q, q.annual),
          "Bundle savings " + amount(q, q.bundle),
          "Illustrative tax " + amount(q, q.tax),
          q.cycle + " total " + amount(q, q.total),
        ].join(" · ");
        f.querySelector("button").disabled = false;
        const checkout = document.querySelector(".checkout23");
        if (checkout)
          checkout.hidden = JSON.stringify(q) !== JSON.stringify(old);
      } catch (err) {
        output.textContent = err.message;
        const checkout = document.querySelector(".checkout23");
        if (checkout) checkout.hidden = true;
        f.querySelector("button").disabled = true;
      }
    };
    f.onchange = recalc;
    recalc();
  });
  return (
    "<article><h3>Build a package</h3><p>Save your selection to review checkout. Saving shares an estimate with the platform admin and does not charge you. Annual savings " +
    policy.annualPercent +
    "%, mixed bundle " +
    policy.bundlePercent +
    "% after annual savings. Estimated tax " +
    policy.inrTaxPercent +
    "% INR or " +
    policy.aedTaxPercent +
    '% AED.</p><p>External mode excludes Lite CRM. It does not connect an outside CRM. External CRM sync and portal emails need a separate signed adapter configured in Integrations.</p><form id="estimate" data-a="quote"><div class="grid">' +
    select("preset", Object.keys(presets)) +
    select("mode", ["Native", "External"]) +
    select("currency", ["INR", "AED"]) +
    select("cycle", ["Monthly", "Annual"]) +
    '</div><div class="split">' +
    group("Software", catalog.slice(0, 13)) +
    group("Growth services", catalog.slice(13)) +
    "</div><output></output><button>Save estimate</button></form>" +
    (old ? "<p>Saved estimate · " + amount(old, old.total) + "</p>" : "") +
    "</article>" +
    (old ? packageCheckout(old) : "") +
    window.packageHistory()
  );
};
function packageCheckout(q) {
  const b = s.billing;
  const active = b.packages
    .filter((p) => p.status === "Active")
    .flatMap((p) => p.quote.keys);
  const conflict = active.some((k) => q.keys.includes(k));
  const providers = b.providers.filter(
    (k) => q.currency === "INR" || k === "stripe",
  );
  const selected = q.keys.map((k) => catalog.find((r) => r[0] === k)[1]);
  const pending = b.packages.find((x) =>
    ["Pending", "Creating", "Review"].includes(x.status),
  );
  const service = q.keys.some((k) => k.startsWith("service_"));
  const project = service
    ? '<label>Project for the kickoff brief<select name="project"><option value="">Use first project or create one</option>' +
      s.crm.projects
        .map((p) => '<option value="' + p.id + '">' + esc(p.name) + "</option>")
        .join("") +
      "</select></label>"
    : "";
  const buttons = providers
    .map((provider) =>
      form(
        "checkout",
        '<input type="hidden" name="op" value="package"><input type="hidden" name="provider" value="' +
          provider +
          '"><input type="hidden" name="amount" value="' +
          q.total +
          '">' +
          project +
          (q.ends
            ? ""
            : '<label class="check"><input type="checkbox" name="recurring"> Auto-renew at ' +
              amount(q, q.total) +
              " each " +
              (q.cycle === "Annual" ? "year" : "month") +
              (provider === "razorpay" ? " for up to five years" : "") +
              ". Cancel renewal in Packages.</label>"),
        "Continue with " + (provider === "stripe" ? "Stripe" : "Razorpay"),
      ),
    )
    .join("");
  return (
    '<article class="checkout23"><small>SAVED PACKAGE</small><h2>' +
    amount(q, q.total) +
    "</h2><p>" +
    q.cycle +
    " · " +
    q.currency +
    " · " +
    q.mode +
    " · " +
    selected.length +
    " modules</p><p>" +
    esc(selected.join(" · ")) +
    "</p><p>One payment for " +
    (q.ends
      ? q.remaining + " days through " + date(q.ends)
      : q.cycle === "Annual"
        ? "one year"
        : "one month") +
    ". One-time by default. Activation replaces trial access with the purchased modules and Growth usage limits. Ad spend is separate.</p>" +
    (service
      ? "<p>Payment opens a Growth Hub brief and assigns one agency task per purchased service.</p>"
      : "") +
    (pending
      ? "<p>Checkout " +
        esc(pending.status) +
        " · " +
        esc(pending.ref) +
        ". Reuse the original selection and provider or reconcile before starting another checkout.</p>"
      : "") +
    (conflict
      ? "<p>Some selected modules are already active. Remove those before purchasing a separate service.</p>"
      : b.subscription
        ? "<p>Finish your plan subscription before purchasing this package.</p>"
        : !buttons
          ? "<p>Checkout is offline for this currency. No payment taken or services activated.</p>"
          : '<div class="split">' + buttons + "</div>") +
    "</article>"
  );
}
window.packageHistory = () => {
  const orders = s.billing.packages;
  return orders.length
    ? "<article><h3>Module orders</h3>" +
        orders
          .map(
            (x) =>
              '<section class="pkg23"><small>' +
              esc(x.provider) +
              " · " +
              date(x.created) +
              "</small><h3>" +
              esc(x.status) +
              " · " +
              amount(x.quote, x.amount) +
              "</h3><p>" +
              x.items.map((i) => esc(i.name)).join(" · ") +
              "</p><p>" +
              esc(x.ref) +
              (x.paidto ? " · Through " + date(x.paidto) : "") +
              "</p>" +
              x.tasks
                .map(
                  (t) =>
                    "<p>" +
                    esc(t.title) +
                    " · " +
                    esc(t.status) +
                    " · Deadline " +
                    date(t.due) +
                    "</p>",
                )
                .join("") +
              (x.recurring
                ? "<p>Auto-renewal · " +
                  esc(x.renewal) +
                  " · Paid cycles " +
                  (x.cycles || 0) +
                  "</p>" +
                  (["On", "Past due"].includes(x.renewal)
                    ? form(
                        "checkout",
                        hidden("op", "stopPackage") + hidden("ref", x.ref),
                        "Stop renewal",
                      )
                    : "")
                : "") +
              (x.payments?.length
                ? "<details><summary>Renewal history</summary>" +
                  x.payments
                    .map(
                      (c) =>
                        "<p>" +
                        stamp(c.at) +
                        " · " +
                        amount(x.quote, c.amount) +
                        " · Through " +
                        stamp(c.periodend) +
                        " · " +
                        esc(c.payment) +
                        "</p>",
                    )
                    .join("") +
                  "</details>"
                : "") +
              (x.tasks.length
                ? btn("Review deliveries", "nav", "Deliveries", "ghost")
                : "") +
              (x.activated
                ? btn("Receipt PDF", "packagepdf", x.ref, "ghost")
                : "") +
              (x.campaign && x.status === "Active"
                ? btn("Open Growth Hub", "nav", "Growth Hub")
                : "") +
              "</section>",
          )
          .join("") +
        btn("Refresh orders", "nav", "Packages", "ghost") +
        "</article>"
    : "";
};
const hidden = (n, v) =>
  '<input type="hidden" name="' + n + '" value="' + esc(String(v)) + '">';
const ids = (t) =>
  hidden("id", t.firm || s.u.firm) +
  hidden("ref", t.ref) +
  hidden("version", t.version);
const stamp = (t) =>
  esc(
    new Date(t).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }),
  );
const open = (t) => !["Done", "Cancelled"].includes(t.status);
const summary = (tasks) =>
  '<div class="ops24">' +
  [
    ["Open", tasks.filter(open).length],
    ["Client review", tasks.filter((t) => t.status === "Client review").length],
    ["Overdue", tasks.filter((t) => open(t) && t.level).length],
    ["Completed", tasks.filter((t) => t.status === "Done").length],
  ]
    .map(
      ([label, n]) =>
        "<div><small>" + label + "</small><strong>" + n + "</strong></div>",
    )
    .join("") +
  "</div>";
const title = (t) =>
  "<small>" +
  esc(t.status) +
  (open(t) && t.level
    ? t.level === 2
      ? " · Critical escalation"
      : " · Overdue"
    : "") +
  "</small><h3>" +
  esc(t.title) +
  "</h3><p>Created " +
  stamp(t.created) +
  (open(t)
    ? " · " +
      (t.status === "Client review" ? "Review" : "Delivery") +
      " due " +
      stamp(t.due)
    : "") +
  "</p>";
const output = (t) =>
  (t.note ? "<p><b>Delivery</b> · " + esc(t.note) + "</p>" : "") +
  (t.url
    ? '<a rel="noopener noreferrer" target="_blank" href="' +
      esc(t.url) +
      '">Open delivery · ' +
      esc(new URL(t.url).hostname) +
      "</a>"
    : "") +
  (t.feedback
    ? "<p><b>Client feedback</b> · " + esc(t.feedback) + "</p>"
    : "") +
  (t.history?.length
    ? "<details><summary>Activity</summary>" +
      t.history
        .map(
          (h) =>
            "<p>" +
            stamp(h.at) +
            " · " +
            esc(h.op) +
            " " +
            esc(h.note) +
            "</p>",
        )
        .join("") +
      "</details>"
    : "");
const card24 = (t) =>
  '<section class="pkg23 work24 ' + (open(t) && t.level ? "late24" : "") + '">';
window.deliveries = () => {
  const list = s.billing.packages
    .flatMap((p) =>
      p.tasks.map((t) => ({
        ...t,
        order: p.ref,
        active: p.status === "Active",
      })),
    )
    .sort(
      (a, b) =>
        Number(b.status === "Client review") -
          Number(a.status === "Client review") || b.created - a.created,
    );
  return (
    "<article><h3>Client review</h3><p>Check the work, request changes or approve final delivery.</p>" +
    summary(list) +
    btn("Refresh deliveries", "nav", "Deliveries", "ghost") +
    (list
      .map(
        (t) =>
          card24(t) +
          title(t) +
          "<p>Order " +
          esc(t.order.slice(0, 8)) +
          "</p>" +
          output(t) +
          Manager.asset(t, true) +
          (t.active && t.status === "Client review"
            ? '<div class="split">' +
              form(
                "acceptdelivery",
                ids(t) +
                  hidden("op", "Revise") +
                  '<label>Feedback<textarea name="note" maxlength="2000" required></textarea></label>',
                "Request changes",
              ) +
              form(
                "acceptdelivery",
                ids(t) + hidden("op", "Approve"),
                "Approve delivery",
              ) +
              "</div>"
            : "") +
          "</section>",
      )
      .join("") || "<p>Paid services will appear here.</p>") +
    "</article>"
  );
};
const skillName = (k) => catalog.find((x) => x[0] === k)?.[1] || "All services";
function roster(users) {
  const team = users.filter((a) => !a.admin);
  return (
    "<article><h3>Team capacity</h3><p>Use the account number shown beside the employee’s email. Capacity is the maximum number of open assignments. Zero pauses new work.</p>" +
    form(
      "staff",
      hidden("op", "save") +
        '<label>Account ID<input name="uid" type="number" min="1" required></label><label>Employee email<input name="email" type="email" required></label><label>Service<select name="skill">' +
        [
          "all",
          ...catalog
            .filter((x) => x[0].startsWith("service_"))
            .map((x) => x[0]),
        ]
          .map((k) => '<option value="' + k + '">' + skillName(k) + "</option>")
          .join("") +
        '</select></label><label>Capacity<input name="capacity" type="number" min="0" max="50" value="5" required></label>',
      "Save employee",
    ) +
    team
      .map(
        (a) =>
          '<div class="row"><div><b>' +
          esc(a.email) +
          " · #" +
          a.id +
          "</b><p>" +
          skillName(a.skill) +
          " · " +
          a.load +
          " / " +
          a.capacity +
          ' open</p><progress max="' +
          (a.capacity || 1) +
          '" value="' +
          a.load +
          '"></progress></div>' +
          form(
            "staff",
            hidden("uid", a.id) +
              hidden("email", a.email) +
              hidden("skill", a.skill) +
              hidden("capacity", a.capacity) +
              hidden("op", "remove"),
            "Remove access",
          ) +
          "</div>",
      )
      .join("") +
    "</article>"
  );
}
window.agencyBoard = () => {
  const admin = s.u.admin,
    { users, tasks } = s.agency || s.u.agency;
  const panel = admin ? "Agency tasks" : "My assignments";
  return (
    (admin ? roster(users) : "") +
    "<article><h3>Delivery queue</h3><p>Escalations appear first. Overdue work becomes critical after 24 hours.</p>" +
    summary(tasks) +
    btn("Refresh queue", "nav", panel, "ghost") +
    (tasks
      .map((t) => {
        const b = t.brief,
          person = users.find((a) => a.id === t.assignee);
        const assignment = admin
          ? form(
              "delivery",
              ids(t) +
                hidden("op", "assign") +
                '<select aria-label="Agency assignee" name="assignee">' +
                users
                  .filter(
                    (a) =>
                      a.admin ||
                      a.id === t.assignee ||
                      ((a.skill === "all" || a.skill === t.key) &&
                        a.load < a.capacity),
                  )
                  .map(
                    (a) =>
                      '<option value="' +
                      a.id +
                      '" ' +
                      (t.assignee === a.id ? "selected" : "") +
                      ">" +
                      esc(a.email) +
                      " · " +
                      a.load +
                      (a.admin ? " admin" : "/" + a.capacity) +
                      "</option>",
                  )
                  .join("") +
                "</select>",
              "Assign",
            )
          : "";
        const work =
          t.assignee !== s.u.id
            ? ""
            : t.status === "Assigned"
              ? form("delivery", ids(t) + hidden("op", "Start"), "Start task")
              : t.status === "Client review"
                ? ""
                : form(
                    "delivery",
                    ids(t) +
                      hidden("op", "Submit") +
                      '<label>Delivery summary<textarea name="note" maxlength="2000" required></textarea></label><label>HTTPS link · optional<input name="url" type="url" maxlength="1000"></label>',
                    "Submit for approval",
                  );
        return (
          card24(t) +
          "<p>" +
          esc(t.name) +
          " · " +
          esc(person?.email || "Unassigned queue") +
          "</p>" +
          title(t) +
          "<p>" +
          esc(t.instructions) +
          "</p>" +
          (b
            ? "<details><summary>Onboarding brief</summary><p>" +
              esc(b.goal) +
              " · " +
              esc(b.audience) +
              "</p><p>" +
              esc(b.access || "") +
              " " +
              esc(b.drive || "") +
              "</p></details>"
            : "<p>Awaiting kickoff brief</p>") +
          output(t) +
          Manager.asset(t, false) +
          (open(t)
            ? t.paused
              ? "<p>On hold · Check workspace access and payment.</p>"
              : assignment + work
            : "") +
          "</section>"
        );
      })
      .join("") || "<p>No assignments yet.</p>") +
    "</article>"
  );
};
