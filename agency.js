import { editDraft, inspect } from "./fulfilment.js";
// Platform staff profiles are global. Delivery records always belong to one client.
const day = 86400000;
const days = {
  service_ads: 2,
  service_seo: 3,
  service_social: 3,
  service_video: 5,
};
const open = (t) => !["Done", "Cancelled"].includes(t.status);
export function agency({
  all,
  one,
  run,
  now,
  check,
  read,
  write,
  audit,
  options,
}) {
  const roster = () =>
    all(
      "SELECT u.id,u.email,r.body FROM op_records r JOIN users u ON r.ref=CAST(u.id AS TEXT) WHERE r.firm IS NULL AND r.kind='employee' AND u.admin=0 ORDER BY u.id",
    ).map(({ body, ...u }) => ({ ...u, ...JSON.parse(body) }));
  const employee = (id) =>
    one(
      "SELECT ref FROM op_records WHERE firm IS NULL AND kind='employee' AND ref=?",
      String(id),
    );
  function tasks() {
    const active = new Set(
      all(
        "SELECT ref FROM orders WHERE credits=0 AND plan IS NULL AND status='Active' AND paidto>?",
        now(),
      ).map((x) => x.ref),
    );

    return all(
      "SELECT r.ref,r.firm,r.body,f.name,f.paused FROM op_records r JOIN firms f ON f.id=r.firm WHERE r.kind='deliveryTask' ORDER BY r.id DESC",
    ).map(({ body, ...x }) => {
      const t = JSON.parse(body);
      return { ...x, ...t, paused: !!x.paused || !active.has(t.order) };
    });
  }
  function pool(list) {
    const users = all(
      "SELECT id,email FROM users WHERE admin=1 ORDER BY id",
    ).map((u) => ({ ...u, admin: true }));
    return [...users, ...roster()].map((u) => ({
      ...u,
      load: list.filter((t) => open(t) && !t.paused && t.assignee === u.id)
        .length,
    }));
  }
  const eligible = (a, k) =>
    a.admin || ((a.skill === k || a.skill === "all") && a.load < a.capacity);
  const member = (firm, user) =>
    one("SELECT firm FROM members WHERE firm=? AND user=?", firm, user);
  function pick(key, firm, list = tasks()) {
    const users = pool(list);
    const trained = users.filter(
      (a) => !a.admin && (a.skill === key || a.skill === "all"),
    );
    const allowed = options.billing?.agency?.[key];
    const candidates = trained.length
      ? trained.filter((a) => eligible(a, key) && !member(firm, a.id))
      : users.filter(
          (a) =>
            a.admin && (!Array.isArray(allowed) || allowed.includes(a.email)),
        );
    return (
      candidates.sort(
        (a, b) =>
          a.load / (a.capacity || 1) - b.load / (b.capacity || 1) ||
          a.id - b.id,
      )[0]?.id || null
    );
  }
  function put(t, patch, actor, msg) {
    const { name, paused, firm, ref, ...body } = t;
    write(firm, "deliveryTask", ref, {
      ...body,
      ...patch,
      updated: now(),
      version: t.version + 1,
    });
    audit(firm, actor, t.title + " · " + msg);
  }
  function profile(u, b) {
    check(["save", "remove"].includes(b.op));
    const x = one(
      "SELECT id FROM users WHERE admin=0 AND email=?",
      String(b.email).trim().toLowerCase(),
    );
    check(
      x && x.id === Number(b.uid),
      "Confirm the employee account ID and email.",
      400,
    );
    const capacity = Number(b.capacity),
      skill = b.skill;
    check(
      ["all", ...Object.keys(days)].includes(skill) &&
        Number.isInteger(capacity) &&
        capacity >= 0 &&
        capacity <= 50,
      "Check service and capacity.",
      400,
    );
    const prev = roster().find((a) => a.id === x.id);
    check(
      !prev?.skill ||
        skill === prev.skill ||
        !tasks().some((t) => open(t) && t.assignee === x.id),
      "Reassign current tasks before changing service.",
      409,
    );
    run(
      "DELETE FROM op_records WHERE firm IS NULL AND kind='employee' AND ref=?",
      String(x.id),
    );
    if (b.op !== "remove")
      run(
        "INSERT INTO op_records(firm,kind,ref,body,at) VALUES(NULL,'employee',?,?,?)",
        String(x.id),
        JSON.stringify({ capacity, skill }),
        now(),
      );
    else
      for (const t of tasks().filter((t) => t.assignee === x.id && open(t)))
        put(t, { assignee: null }, u.id, "employee removed");
    audit(
      null,
      u.id,
      "Agency staff #" +
        x.id +
        " · " +
        (b.op === "remove" ? "removed" : skill + " capacity " + capacity),
    );
    rebalance();
    return {};
  }
  function rebalance() {
    const list = tasks();
    for (const t of list
      .filter((t) => open(t) && !t.paused && !t.assignee)
      .reverse()) {
      const id = pick(t.key, t.firm, list);
      if (id) {
        put(t, { assignee: id }, null, "routed to #" + id);
        t.assignee = id;
      }
    }
  }
  function tick() {
    for (const t of tasks()) {
      if (t.paused || !open(t) || t.due > now()) continue;
      const level = now() - t.due >= day ? 2 : 1;
      if ((t.level || 0) >= level) continue;
      put(
        t,
        { level, escalated: now() },
        null,
        (level === 2 ? "Critical" : "Overdue") + " · " + t.status,
      );
    }
  }
  function board(user) {
    const list = tasks(),
      admin = !user || !!user.admin;
    const visible = list
      .filter(
        (t) =>
          admin ||
          (!t.paused && t.assignee === user.id && !member(t.firm, user.id)),
      )
      .map((t) => {
        const b = read(t.firm, "campaign", t.campaign)?.brief;
        return {
          ...t,
          brief: admin
            ? b
            : b
              ? { goal: b.goal, audience: b.audience, drive: b.drive }
              : null,
        };
      })
      .sort(
        (a, b) =>
          Number(open(b)) - Number(open(a)) ||
          (b.level || 0) - (a.level || 0) ||
          a.due - b.due,
      );
    return {
      users: pool(list).filter((a) => admin || a.id === user.id),
      tasks: visible,
    };
  }
  function manage(u, b, owner = false) {
    const id = Number(b.id),
      ref = String(b.ref),
      t = read(id, "deliveryTask", ref);
    check(
      t && (owner || u.admin || (t.assignee === u.id && !member(id, u.id))),
    );
    check(
      open(t) && t.version === Number(b.version),
      "Task changed. Refresh.",
      409,
    );
    check(
      one(
        "SELECT ref FROM orders WHERE firm=? AND ref=? AND status='Active' AND paidto>?",
        id,
        t.order,
        now(),
      ) && !one("SELECT id FROM firms WHERE id=? AND paused=1", id),
    );
    const task = { ...t, firm: id, ref },
      text = String(b.note || "").trim();
    check(text.length <= 2000, "Use up to 2000 characters.", 400);
    let patch = {};
    if (owner) {
      check(
        t.status === "Client review" &&
          t.submittedBy !== u.id &&
          ["Approve", "Revise"].includes(b.op),
      );
      if (t.delivery && b.op === "Approve")
        check(
          t.delivery.briefAt ===
            read(id, "campaign", t.campaign)?.brief?.submitted,
          "Brief changed. Request changes first.",
          409,
        );
      check(b.op === "Approve" || text, "Add revision instructions.", 400);
      patch = {
        status: b.op === "Approve" ? "Done" : "Changes requested",
        feedback: text,
        decisionAt: now(),
        due: now() + day,
        level: 0,
        escalated: null,
      };
    } else if (b.op === "assign") {
      check(u.admin);
      const a = pool(tasks()).find((x) => x.id === Number(b.assignee));
      check(
        a &&
          (a.admin || !member(id, a.id)) &&
          (a.id === t.assignee || eligible(a, t.key)),
        "Employee unavailable or at capacity.",
        409,
      );
      patch = { assignee: a.id };
    } else {
      check(t.assignee === u.id);
      if (b.op === "Edit") {
        check(
          t.draft &&
            ["In progress", "Changes requested", "Assigned"].includes(t.status),
        );
        patch = { draft: editDraft(t.draft, b, check) };
      } else if (b.op === "Start") {
        check(t.status === "Assigned");
        patch = { status: "In progress" };
      } else {
        check(
          b.op === "Submit" &&
            ["In progress", "Changes requested"].includes(t.status),
        );
        const config = read(id, "manager", t.order);
        check(
          !config?.enabled || t.draft,
          "Wait for production or pause automation first.",
          409,
        );
        if (t.draft) {
          check(
            !inspect(t.draft).length &&
              !inspect({ ...t.draft, caption: text }).some((x) =>
                x.startsWith("Remove"),
              ),
            "Resolve quality flags before submission.",
            409,
          );
          check(
            t.draft.briefAt ===
              read(id, "campaign", t.campaign)?.brief?.submitted,
            "Brief changed. Refresh the draft.",
            409,
          );
        }
        check(text, "Describe the delivery.", 400);
        const url = String(b.url || "").trim();
        check(
          !url ||
            (url.length <= 1000 &&
              URL.canParse(url) &&
              new URL(url).protocol === "https:" &&
              !new URL(url).username &&
              !new URL(url).password),
          "Use an HTTPS delivery URL.",
          400,
        );
        patch = {
          status: "Client review",
          delivery: t.draft || null,
          note: text,
          url,
          submittedBy: u.id,
          submitted: now(),
          due: now() + 2 * day,
          level: 0,
          escalated: null,
          feedback: "",
        };
      }
    }
    const history = [
      ...(t.history || []),
      { op: b.op, at: now(), note: text, url: patch.url || "" },
    ].slice(-30);
    put(task, { ...patch, history }, u.id, b.op);
    if (patch.status === "Done" || b.op === "assign") rebalance();
    return {};
  }
  return {
    employee,
    profile,
    pick,
    tick,
    board,
    manage,
    rebalance,
    deadline: (key, at = now()) => at + days[key] * day,
  };
}
