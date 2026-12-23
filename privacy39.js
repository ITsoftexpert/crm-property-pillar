import { createHmac, randomBytes } from "node:crypto";
const day = 86400000;
const phoneTag = (salt, v) =>
  createHmac("sha256", salt).update(v).digest("hex");
export function blocked39(get, phone) {
  if (!phone) return false;
  const salt = get(
    "SELECT body FROM op_records WHERE firm=? AND kind='salt39' AND ref='key'",
  );
  return (
    !!salt &&
    !!get(
      "SELECT id FROM op_records WHERE firm=? AND kind='suppress39' AND ref=?",
      phoneTag(JSON.parse(salt.body).salt, phone),
    )
  );
}
export function privacy39({ f, d, one, all, run, now, check }) {
  const id = f.id;
  const get = (sql, ...a) => one(sql, id, ...a),
    list = (sql, ...a) => all(sql, id, ...a);
  const parent = (l) =>
    get(
      "SELECT id,rev,stage,phone,source FROM prospects WHERE firm=? AND id=?",
      l,
    );
  function holds(l) {
    const reasons = [];
    if (d.rec("hold39", l)?.active) reasons.push("Owner hold");
    for (const table of ["deals", "op_files", "op_alerts"])
      if (get("SELECT 1 FROM " + table + " WHERE firm=? AND lead=? LIMIT 1", l))
        reasons.push(table);
    if (get("SELECT id FROM units WHERE firm=? AND held=?", l))
      reasons.push("Inventory hold");
    if (
      get(
        "SELECT id FROM tours WHERE firm=? AND lead=? AND status='Scheduled'",
        l,
      )
    )
      reasons.push("Scheduled visit");
    if (
      get(
        "SELECT 1 FROM op_records WHERE firm=? AND lead=? AND kind NOT IN ('bridgeEvent','feedback37','click38','importContact') LIMIT 1",
        l,
      )
    )
      reasons.push("Linked ERP data");
    if (
      get(
        "SELECT 1 FROM deliveries WHERE firm=? AND status IN ('Review','Sending') AND journey IN (SELECT id FROM journeys WHERE firm=? AND lead=?)",
        id,
        l,
      ) ||
      get(
        "SELECT 1 FROM turns WHERE firm=? AND delivery IN ('Review','Sending') AND thread IN (SELECT id FROM threads WHERE firm=? AND lead=?)",
        id,
        l,
      )
    )
      reasons.push("Unresolved delivery");
    return reasons;
  }
  function destinations(l) {
    const targets = new Set(
      d
        .many("delete37")
        .filter((r) => r.buyer === l)
        .map((r) => r.provider),
    );
    const visits = new Set(
      list("SELECT id FROM tours WHERE firm=? AND lead=?", l).map(
        (x) => "visit-" + x.id,
      ),
    );
    for (const j of d.many("bridgeJob"))
      if (j.entity === "lead-" + l || visits.has(j.entity)) targets.add(j.key);
    for (const item of list(
      "SELECT body FROM op_records WHERE firm=? AND kind='bridgeEvent' AND lead=?",
      l,
    ))
      targets.add(JSON.parse(item.body).source);
    for (const item of list(
      "SELECT network FROM ad_events WHERE firm=? AND lead=?",
      l,
    ))
      targets.add(item.network.toLowerCase());
    for (const row of list(
      "SELECT DISTINCT channel FROM deliveries WHERE firm=? AND journey IN (SELECT id FROM journeys WHERE firm=? AND lead=?)",
      id,
      l,
    ))
      targets.add(row.channel.toLowerCase());
    if (
      get(
        "SELECT 1 FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp'",
        l,
      )
    )
      targets.add("whatsapp");
    return [...targets].sort();
  }
  function act(b, u) {
    const l = Number(b.lead);
    check(Number.isSafeInteger(l) && l > 0);
    const p = parent(l);
    check(p && p.phone, "Lead unavailable.", 404);
    if (b.op === "inspect39")
      return { holds: holds(l), targets: destinations(l), rev: p.rev };
    if (b.op === "hold39") {
      const active = b.confirm === "HOLD " + l;
      check(active || b.confirm === "RELEASE " + l);
      d.save("hold39", l, null, null, { buyer: l, actor: u.id, active }, true);
      d.note(
        null,
        (active ? "Retention hold #" : "Retention hold released #") + l,
      );
      return {};
    }
    check(
      p.stage === "Lost" &&
        p.rev === Number(b.rev) &&
        b.confirm === "PURGE " + l,
      "Review the Lost lead and current revision.",
      409,
    );
    const reasons = holds(l);
    check(!reasons.length, "Resolve first · " + reasons.join(", "), 409);
    const targets = destinations(l);
    check(
      targets.join(",") === b.targets,
      "Review recipients first. Expected " + (targets.join(",") || "none"),
      409,
    );
    const existing = d.rec("case39", l);
    check(
      !existing || existing.status === "Review",
      "Case already active.",
      409,
    );
    const issue = now();
    d.save(
      "case39",
      l,
      null,
      null,
      {
        buyer: l,
        actor: u.id,
        rev: p.rev,
        caseId: randomBytes(16).toString("hex"),
        status: "Cooling",
        after: issue + day,
        targets,
      },
      true,
    );
    for (const provider of targets)
      d.save(
        "delete37",
        l + "-" + provider,
        null,
        null,
        {
          buyer: l,
          provider,
          status: "Pending",
          managed: true,
          receipt: null,
          verifiedCase: null,
        },
        true,
      );
    const consent = d.rec("feedback37", l);
    if (consent) d.update("feedback37", consent, { active: false });
    run("DELETE FROM audience WHERE firm=? AND lead=?", id, l);
    run("UPDATE threads SET consent=0,due=NULL WHERE firm=? AND lead=?", id, l);
    run(
      "UPDATE journeys SET status='Cancelled' WHERE firm=? AND lead=? AND status IN ('Waiting','Approval')",
      id,
      l,
    );
    run(
      "UPDATE deliveries SET status='Suppressed' WHERE firm=? AND status='Pending' AND journey IN (SELECT id FROM journeys WHERE firm=? AND lead=?)",
      id,
      id,
      l,
    );
    run(
      "UPDATE turns SET delivery='Suppressed' WHERE firm=? AND delivery='Pending' AND thread IN (SELECT id FROM threads WHERE firm=? AND lead=?)",
      id,
      id,
      l,
    );
    d.note(null, "Reviewed erasure scheduled #" + l);
    return {};
  }
  function ready(c) {
    const p = parent(c.buyer);
    return (
      p?.stage === "Lost" &&
      p.phone &&
      p.rev === c.rev &&
      get(
        "SELECT 1 FROM members WHERE firm=? AND user=? AND role='Owner'",
        c.actor,
      ) &&
      !holds(c.buyer).length &&
      destinations(c.buyer).join(",") === c.targets.join(",")
    );
  }
  function canDispatch(r) {
    if (holds(r.buyer).length || parent(r.buyer)?.stage !== "Lost")
      return false;
    const c = d.rec("case39", r.buyer);
    return !c ? !r.managed : c.status === "Remote" && ready(c);
  }
  function suppress(l) {
    if (!parent(l)?.phone) return;
    const salt =
      d.rec("salt39", "key") ||
      d.save("salt39", "key", null, null, {
        salt: randomBytes(32).toString("hex"),
      });
    d.save(
      "suppress39",
      phoneTag(salt.salt, parent(l).phone),
      null,
      null,
      { blocked: true },
      true,
    );
  }
  function tick() {
    for (const c of d
      .many("case39")
      .filter(
        (x) => ["Cooling", "Remote"].includes(x.status) && x.after <= now(),
      )) {
      const l = c.buyer;
      if (!c.caseId || !ready(c)) {
        d.update("case39", c, { status: "Review" });
        continue;
      }
      if (
        c.targets.some((k) => {
          const row = d.rec("delete37", l + "-" + k);
          return row?.status !== "Confirmed" || row.verifiedCase !== c.caseId;
        })
      ) {
        if (c.status !== "Remote") d.update("case39", c, { status: "Remote" });
        continue;
      }
      suppress(l);
      for (const table of ["turns", "wa_contact"])
        run(
          "DELETE FROM " +
            table +
            " WHERE thread IN (SELECT id FROM threads WHERE firm=? AND lead=?)",
          id,
          l,
        );
      run(
        "DELETE FROM deliveries WHERE firm=? AND journey IN (SELECT id FROM journeys WHERE firm=? AND lead=?)",
        id,
        id,
        l,
      );
      for (const table of [
        "journeys",
        "history",
        "audience",
        "first_touch",
        "ad_events",
        "threads",
        "crew_jobs",
        "tours",
      ])
        run("DELETE FROM " + table + " WHERE firm=? AND lead=?", id, l);
      run("DELETE FROM op_records WHERE firm=? AND lead=?", id, l);
      run(
        "UPDATE items SET kind='retired',name='',created=0 WHERE firm=? AND id=?",
        id,
        l,
      );
      run("DELETE FROM prospects WHERE firm=? AND id=?", id, l);
      d.update("case39", c, { status: "CRM purged", finished: now() });
      d.note(null, "Cleared eligible CRM records #" + l);
    }
  }
  return { act, tick, canDispatch, holds, suppress };
}
