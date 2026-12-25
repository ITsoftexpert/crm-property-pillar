import { blocked39 } from "./privacy39.js";
// All mutations run inside the caller's BEGIN IMMEDIATE transaction.
export function estate({
  canSell = () => true,
  milestone,
  db,
  run,
  all,
  one,
  now,
  audit,
  check,
  field,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS prospects(id INTEGER PRIMARY KEY REFERENCES items,firm INTEGER,phone TEXT,source TEXT,budget INTEGER,agent INTEGER,stage TEXT,broker INTEGER,follow INTEGER,rev INTEGER DEFAULT 0,UNIQUE(firm,phone));
 CREATE TABLE IF NOT EXISTS first_touch(lead INTEGER PRIMARY KEY REFERENCES prospects,firm INTEGER,due INTEGER);
 CREATE TABLE IF NOT EXISTS routing(firm INTEGER PRIMARY KEY,last INTEGER);
 CREATE TABLE IF NOT EXISTS brokers(id INTEGER PRIMARY KEY,firm INTEGER,name TEXT,phone TEXT,rate INTEGER,active INTEGER DEFAULT 1,UNIQUE(firm,phone));
 CREATE TABLE IF NOT EXISTS units(id INTEGER PRIMARY KEY,firm INTEGER,project INTEGER,label TEXT COLLATE NOCASE,layout TEXT,price INTEGER,held INTEGER,untilAt INTEGER,UNIQUE(project,label));
 CREATE TABLE IF NOT EXISTS tours(id INTEGER PRIMARY KEY,firm INTEGER,lead INTEGER,project INTEGER,host INTEGER,at INTEGER,status TEXT,feedback TEXT);
 CREATE TABLE IF NOT EXISTS deals(id INTEGER PRIMARY KEY,firm INTEGER,lead INTEGER,unit INTEGER,price INTEGER,broker INTEGER,commission INTEGER,paidRef TEXT,created INTEGER,due INTEGER,closed INTEGER);
 CREATE UNIQUE INDEX IF NOT EXISTS one_sale ON deals(unit) WHERE closed IS NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS one_buyer ON deals(lead) WHERE closed IS NULL;
 CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY,firm INTEGER,deal INTEGER,amount INTEGER,reference TEXT COLLATE NOCASE,method TEXT,created INTEGER,actor INTEGER,UNIQUE(firm,reference));
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,firm INTEGER,lead INTEGER,actor INTEGER,at INTEGER,detail TEXT);
 CREATE INDEX IF NOT EXISTS item_by_company ON items(firm,kind);
 CREATE INDEX IF NOT EXISTS money_by_deal ON receipts(firm,deal);
 CREATE INDEX IF NOT EXISTS activity_by_firm ON events(firm,id);
 INSERT OR IGNORE INTO prospects(id,firm,source,budget,agent,stage)
 SELECT i.id,i.firm,'Direct',0,m.user,'New' FROM items i JOIN members m ON i.firm=m.firm AND m.role='Owner' WHERE i.kind='leads';
 `);
  const valid = (x, msg = "Invalid input") => check(x, msg, 400);
  const ok = (x, msg = "Record changed. Refresh and try again.") =>
    check(x, msg, 409);
  const num = (x) => {
    const n = Number(x);
    valid(Number.isSafeInteger(n) && n > 0);
    return n;
  };
  function money(x) {
    valid(
      /^\d{1,11}(\.\d{1,2})?$/.test(String(x)),
      "Enter a positive amount with up to two decimal places.",
    );
    return num(Math.round(Number(x) * 100));
  }
  function phone(x) {
    const p = field(x).replace(/[\s()+-]/g, "");
    valid(/^\d{7,15}$/.test(p), "Use 7–15 phone digits.");
    return p.length === 10 ? "91" + p : p;
  }
  function future(x) {
    const t = num(x);
    valid(
      t > now() && t < now() + 315576000000,
      "Choose a future date within ten years.",
    );
    return t;
  }
  const balance =
    "SELECT d.*,COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.firm=d.firm AND r.deal=d.id),0) collected FROM deals d WHERE d.firm=?";
  const stock =
    "SELECT u.*,d.id sale FROM units u LEFT JOIN deals d ON d.unit=u.id AND d.firm=u.firm AND d.closed IS NULL WHERE u.firm=? ORDER BY u.id DESC";
  function expire() {
    // One automatic handoff. A single-seat workspace gets a visible overdue event.
    for (const x of all(
      `SELECT t.*,p.agent,a.seats FROM first_touch t
      JOIN prospects p ON p.id=t.lead AND p.firm=t.firm
      JOIN firms f ON f.id=t.firm JOIN plans a ON a.name=f.plan
      WHERE t.due<=? AND f.paused=0 AND p.stage='New'`,
      now(),
    )) {
      const agents = all(
        "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
        x.firm,
        x.seats,
      )
        .filter((m) => canSell(x.firm, m.user))
        .map((m) => m.user);
      const next = agents[(agents.indexOf(x.agent) + 1) % agents.length];
      const detail =
        "Lead #" +
        x.lead +
        " untouched for 15 minutes" +
        (next && next !== x.agent
          ? " · reassigned to user #" + next
          : " · follow-up overdue");
      if (next && next !== x.agent)
        run(
          "UPDATE prospects SET agent=?,rev=rev+1 WHERE firm=? AND id=?",
          next,
          x.firm,
          x.lead,
        );
      run(
        "INSERT INTO history(firm,lead,at,detail) VALUES(?,?,?,?)",
        x.firm,
        x.lead,
        now(),
        detail,
      );
      audit(x.firm, null, detail);
      run("DELETE FROM first_touch WHERE lead=?", x.lead);
    }
    for (const x of all("SELECT id,firm FROM units WHERE untilAt<=?", now()))
      audit(x.firm, null, "Hold expired · unit #" + x.id);
    run("UPDATE units SET held=NULL,untilAt=NULL WHERE untilAt<=?", now());
  }
  function workspace(id, u, owner, team, f) {
    const agents = team
      .filter((x) =>
        x.access
          ? !["Finance", "Read only"].includes(x.access)
          : x.role === "Owner" || canSell(id, x.user),
      )
      .map((x) => x.user);
    const q = (sql, ...params) => all(sql, id, ...params);
    const get = (sql, ...params) => one(sql, id, ...params);
    function log(detail, lead = null) {
      run(
        "INSERT INTO history(firm,lead,actor,at,detail) VALUES(?,?,?,?,?)",
        id,
        lead,
        u.id,
        now(),
        detail,
      );
      audit(id, u.id, detail);
    }
    function route(lead, manual = false) {
      const last = get("SELECT last FROM routing WHERE firm=?")?.last;
      const agent = manual
        ? u.id
        : agents[(agents.indexOf(last) + 1) % agents.length];
      run("INSERT OR REPLACE INTO routing VALUES(?,?)", id, agent);
      run(
        "UPDATE prospects SET agent=?,rev=rev+1 WHERE firm=? AND id=?",
        agent,
        id,
        lead,
      );
      log("Lead #" + lead + " assigned to user #" + agent, lead);
    }
    function repair() {
      const slots = agents.map(() => "?").join(",");
      for (const p of q(
        "SELECT id FROM prospects WHERE firm=? AND (agent IS NULL OR agent NOT IN (" +
          slots +
          "))",
        ...agents,
      ))
        route(p.id);
    }
    function visible(table, sort) {
      if (owner) return q("SELECT * FROM " + table + " WHERE firm=? " + sort);
      return q(
        "SELECT r.* FROM " +
          table +
          " r JOIN prospects p ON p.firm=r.firm AND p.id=r.lead WHERE r.firm=? AND p.agent=? " +
          sort,
        u.id,
      );
    }
    function state() {
      return {
        projects: q(
          "SELECT id,name FROM items WHERE firm=? AND kind='projects' ORDER BY id DESC",
        ),
        leads: q(
          "SELECT p.*,i.name,i.created,(SELECT project FROM op_records WHERE firm=p.firm AND lead=p.id AND kind='leadEnquiry' ORDER BY at DESC,id DESC LIMIT 1) intake_project,(SELECT count(*) FROM op_records WHERE firm=p.firm AND lead=p.id AND kind='leadEnquiry') enquiry_count FROM prospects p JOIN items i ON i.id=p.id AND i.firm=p.firm WHERE p.firm=? AND (? OR p.agent=?) ORDER BY p.id DESC",
          Number(owner),
          u.id,
        ),
        brokers: q(
          owner
            ? "SELECT * FROM brokers WHERE firm=? ORDER BY id DESC"
            : "SELECT id,name,active FROM brokers WHERE firm=? ORDER BY id DESC",
        ),
        units: q(stock),
        tours: visible("tours", "ORDER BY at"),
        deals: owner ? q(balance + " ORDER BY d.id DESC") : [],
        receipts: owner
          ? q("SELECT * FROM receipts WHERE firm=? ORDER BY id DESC")
          : [],
        history: visible("history", "ORDER BY id DESC LIMIT 500"),
      };
    }
    function act(b, allotment = false) {
      const op = b.op;
      if (op === "stock") return { units: q(stock) };
      const agent = (x) => {
        const a = num(x);
        valid(agents.includes(a), "Select an active team member.");
        return a;
      };
      function find(table, x) {
        const row = get(
          "SELECT * FROM " + table + " WHERE firm=? AND id=?",
          num(x),
        );
        check(row, "Record unavailable.", 404);
        return row;
      }
      const project = (x) => {
        const p = find("items", x);
        valid(p.kind === "projects");
        return p.id;
      };
      const stage = (lead, value) =>
        run(
          "UPDATE prospects SET stage=?,rev=rev+1 WHERE firm=? AND id=?",
          value,
          id,
          lead,
        );
      if (op === "project" || op === "lead") {
        const kind = op === "project" ? "projects" : "leads";
        ok(
          get("SELECT count(*) n FROM items WHERE firm=? AND kind=?", kind).n <
            f[kind],
          "Plan limit reached. Review plans.",
        );
        const key = run(
          "INSERT INTO items(firm,kind,name,created) VALUES(?,?,?,?)",
          id,
          kind,
          field(b.name),
          now(),
        ).lastInsertRowid;
        if (kind === "projects") {
          log("Project #" + key + " created");
          return { id: key };
        }
        run(
          "INSERT INTO prospects(id,firm,source,budget,stage) VALUES(?,?,'Direct',0,'New')",
          key,
          id,
        );
        route(key, !owner && u.id != null);
        b.lead = key;
      }
      if (
        [
          "lead",
          "update",
          "stage",
          "note",
          "reminder",
          "reassign",
          "visit",
          "hold",
          "book",
        ].includes(op)
      ) {
        const p = find("prospects", b.lead),
          l = p.id;
        check(owner || u.id == null || p.agent === u.id);
        ok(p.source !== "Erased", "Deleted lead.");
        if (op === "lead" || op === "update") {
          if (op === "update") {
            ok(Number(b.rev) === p.rev);
            ok(
              !get(
                "SELECT id FROM op_records WHERE firm=? AND kind='case39' AND ref=?",
                String(l),
              ),
              "Identity under deletion review.",
            );
          }
          const ph = b.legacy ? null : phone(b.phone);
          ok(!blocked39(get, ph), "This contact has a deletion restriction.");
          ok(
            !ph ||
              !get(
                "SELECT id FROM prospects WHERE firm=? AND phone=? AND id<>?",
                ph,
                l,
              ),
            "This phone already belongs to a lead.",
          );
          if (op === "update") {
            const claim = get(
              "SELECT body FROM op_records WHERE firm=? AND kind='claim' AND ref=?",
              String(l),
            );
            if (claim && JSON.parse(claim.body).until > now())
              ok(
                p.phone === ph && Number(b.broker) === p.broker,
                "Protected partner registration.",
              );
            if (ph !== p.phone)
              ok(
                p.stage !== "Booked" &&
                  !get("SELECT id FROM op_records WHERE firm=? AND lead=?", l),
                "Buyer linked to ERP records. Review identity before changing the phone.",
              );
          }
          const broker = b.broker ? find("brokers", b.broker) : null;
          valid(
            !broker || broker.active || broker.id === p.broker,
            "Broker inactive.",
          );
          if (p.stage === "Booked")
            ok(
              p.broker === (broker?.id ?? null),
              "Broker locked for booked leads.",
            );
          const assigned = b.agent ? agent(b.agent) : p.agent;
          if (assigned !== p.agent) check(owner);
          run(
            "UPDATE items SET name=? WHERE firm=? AND id=?",
            field(b.name),
            id,
            l,
          );
          run(
            "UPDATE prospects SET phone=?,source=?,budget=?,agent=?,broker=?,follow=?,rev=rev+1 WHERE firm=? AND id=?",
            ph,
            field(b.source || "Direct"),
            b.budget ? money(b.budget) : 0,
            assigned,
            broker?.id ?? null,
            b.follow ? num(b.follow) : null,
            id,
            l,
          );
          log(
            "Lead #" +
              l +
              " " +
              (op === "lead" ? "created" : "updated") +
              " · user #" +
              assigned,
            l,
          );
          if (op === "lead")
            run("INSERT INTO first_touch VALUES(?,?,?)", l, id, now() + 900000);
          else run("DELETE FROM first_touch WHERE lead=?", l);
          return { id: l };
        }
        if (op === "reminder" || op === "reassign") {
          check(owner);
          ok(
            Number(b.rev) === p.rev && !["Booked", "Lost"].includes(p.stage),
            "Refresh the active lead before continuing.",
          );
          if (op === "reassign") {
            const next = agent(b.agent);
            run(
              "UPDATE prospects SET agent=?,rev=rev+1 WHERE firm=? AND id=?",
              next,
              id,
              l,
            );
            log("Lead #" + l + " assigned to user #" + next, l);
          } else {
            valid(
              Number.isSafeInteger(b.minutes) &&
                b.minutes >= 1 &&
                b.minutes <= 43200,
              "Use 1–43200 minutes.",
            );
            const due = now() + b.minutes * 60000;
            run(
              "UPDATE prospects SET follow=?,rev=rev+1 WHERE firm=? AND id=?",
              due,
              id,
              l,
            );
            log(
              "Lead #" + l + " reminder set for " + new Date(due).toISOString(),
              l,
            );
          }
          return {};
        }
        run("DELETE FROM first_touch WHERE lead=?", l);
        if (op === "note") {
          run(
            "INSERT INTO history(firm,lead,actor,at,detail) VALUES(?,?,?,?,?)",
            id,
            l,
            u.id,
            now(),
            field(b.note, 500),
          );
          audit(id, u.id, "Note added · lead #" + l);
          return {};
        }
        ok(
          p.stage !== "Booked",
          "Cancel the booking before changing this lead.",
        );
        if (op === "stage") {
          ok(Number(b.rev) === p.rev);
          valid(
            [
              "New",
              "Contacted",
              "Qualified",
              "Visit",
              "Negotiation",
              "Lost",
            ].includes(b.stage),
          );
          if (b.stage === "Lost") {
            run(
              "UPDATE units SET held=NULL,untilAt=NULL WHERE firm=? AND held=?",
              id,
              l,
            );
            run(
              "UPDATE tours SET status='Cancelled' WHERE firm=? AND lead=? AND status='Scheduled'",
              id,
              l,
            );
          }
          stage(l, b.stage);
          log("Lead #" + l + " → " + b.stage, l);
          return {};
        }
        ok(p.stage !== "Lost", "Reopen this lead first.");
        if (op === "visit") {
          const at = future(b.at),
            host = agent(b.host),
            pr = project(b.project);
          const old = b.tour ? find("tours", b.tour) : null;
          if (old) ok(old.lead === l && old.status === "Scheduled");
          ok(
            !get(
              "SELECT id FROM tours WHERE firm=? AND status='Scheduled' AND id<>? AND (host=? OR lead=?) AND abs(at-?)<3600000",
              old?.id || 0,
              host,
              l,
              at,
            ),
            "Buyer or host already has a visit in this hour.",
          );
          if (old)
            run(
              "UPDATE tours SET at=?,project=?,host=? WHERE firm=? AND id=?",
              at,
              pr,
              host,
              id,
              old.id,
            );
          else
            run(
              "INSERT INTO tours(firm,lead,project,host,at,status) VALUES(?,?,?,?,?,'Scheduled')",
              id,
              l,
              pr,
              host,
              at,
            );
          stage(l, "Visit");
          log(
            "Site visit " +
              (old ? "rescheduled" : "scheduled") +
              " · project #" +
              pr,
            l,
          );
          return {};
        }
        const unit = find("units", b.unit);
        ok(
          !get(
            "SELECT id FROM deals WHERE firm=? AND unit=? AND closed IS NULL",
            unit.id,
          ),
          "Unit already booked.",
        );
        ok(!unit.held || unit.held === l, "Unit held for another buyer.");
        if (op === "hold") {
          ok(
            !unit.held &&
              !get("SELECT id FROM units WHERE firm=? AND held=?", l),
            "Only one active hold per buyer.",
          );
          run(
            "UPDATE units SET held=?,untilAt=? WHERE firm=? AND id=?",
            l,
            now() + 900000,
            id,
            unit.id,
          );
          log("15-minute hold · unit #" + unit.id, l);
          return {};
        }
        check(owner);
        if (!allotment) {
          const queue = q(
            "SELECT body FROM op_records WHERE firm=? AND kind='eoi' AND project=?",
            unit.project,
          );
          ok(
            !queue.some((x) => JSON.parse(x.body).status === "Verified"),
            "Process the verified EOI queue first.",
          );
        }
        const br = p.broker ? find("brokers", p.broker) : null;
        ok(!br || br.active, "Choose an active broker.");
        ok(money(b.price) === unit.price, "Review the current list price.");
        const fee = Number(
          (BigInt(unit.price) * BigInt(br?.rate || 0) + 5000n) / 10000n,
        );
        const key = run(
          "INSERT INTO deals(firm,lead,unit,price,broker,commission,created,due) VALUES(?,?,?,?,?,?,?,?)",
          id,
          l,
          unit.id,
          unit.price,
          p.broker,
          fee,
          now(),
          future(b.due),
        ).lastInsertRowid;
        stage(l, "Booked");
        milestone(id, l, key, "BookingConfirmed", String(key));
        run(
          "UPDATE units SET held=NULL,untilAt=NULL WHERE firm=? AND held=?",
          id,
          l,
        );
        run(
          "UPDATE tours SET status='Cancelled' WHERE firm=? AND lead=? AND status='Scheduled'",
          id,
          l,
        );
        log("Booking #" + key + " confirmed · unit #" + unit.id, l);
        return { id: key };
      }
      if (op === "visitstatus") {
        const t = find("tours", b.tour);
        check(
          owner || u.id == null || find("prospects", t.lead).agent === u.id,
        );
        ok(t.status === "Scheduled");
        valid(["Completed", "No-show", "Cancelled"].includes(b.status));
        valid(
          b.status === "Cancelled" || t.at <= now(),
          "Visit has not started yet.",
        );
        run(
          "UPDATE tours SET status=?,feedback=? WHERE firm=? AND id=?",
          b.status,
          b.feedback ? field(b.feedback, 500) : "",
          id,
          t.id,
        );
        if (
          b.status === "Completed" &&
          get(
            "SELECT project FROM op_sites WHERE firm=? AND project=?",
            t.project,
          )
        ) {
          ok(
            get(
              "SELECT id FROM op_records WHERE firm=? AND kind='checkin' AND ref=?",
              String(t.id),
            ),
            "Use ERP check-in for configured sites.",
          );
        }
        if (b.status === "Completed") stage(t.lead, "Negotiation");
        log("Visit #" + t.id + " · " + b.status, t.lead);
        return {};
      }
      check(owner);
      if (op === "broker" || op === "editbroker") {
        const ph = phone(b.phone),
          rate = Number(b.rate) === 0 ? 0 : money(b.rate);
        valid(rate <= 10000, "Commission cannot exceed 100%.");
        const old = op === "editbroker" ? find("brokers", b.broker) : null;
        ok(
          !get(
            "SELECT id FROM brokers WHERE firm=? AND phone=? AND id<>?",
            ph,
            old?.id || 0,
          ),
          "Broker phone already registered.",
        );
        if (old)
          run(
            "UPDATE brokers SET name=?,phone=?,rate=?,active=? WHERE firm=? AND id=?",
            field(b.name),
            ph,
            rate,
            b.active === "yes" ? 1 : 0,
            id,
            old.id,
          );
        else
          run(
            "INSERT INTO brokers(firm,name,phone,rate) VALUES(?,?,?,?)",
            id,
            field(b.name),
            ph,
            rate,
          );
        log(old ? "Broker updated" : "Broker registered");
        return {};
      }
      if (op === "unit") {
        const pr = project(b.project),
          label = field(b.label);
        ok(
          !get(
            "SELECT id FROM units WHERE firm=? AND project=? AND lower(label)=lower(?)",
            pr,
            label,
          ),
          "Unit already exists.",
        );
        run(
          "INSERT INTO units(firm,project,label,layout,price) VALUES(?,?,?,?,?)",
          id,
          pr,
          label,
          field(b.layout),
          money(b.price),
        );
        log("Unit added · project #" + pr);
        return {};
      }
      if (op === "release" || op === "price") {
        const unit = find("units", b.unit);
        if (op === "release") {
          ok(unit.held && unit.untilAt === Number(b.untilAt));
          run(
            "UPDATE units SET held=NULL,untilAt=NULL WHERE firm=? AND id=?",
            id,
            unit.id,
          );
        } else {
          ok(
            !unit.held &&
              !get(
                "SELECT id FROM deals WHERE firm=? AND unit=? AND closed IS NULL",
                unit.id,
              ),
          );
          run(
            "UPDATE units SET price=? WHERE firm=? AND id=?",
            money(b.price),
            id,
            unit.id,
          );
        }
        log("Unit #" + unit.id + " · " + op);
        return {};
      }
      const d = get(balance + " AND d.id=?", num(b.deal));
      ok(d && !d.closed, "Booking unavailable.");
      if (op === "cancel" || op === "refund") {
        const splits = get(
          "SELECT body FROM op_records WHERE firm=? AND kind='split' AND ref=?",
          String(d.id),
        );
        ok(
          !splits || JSON.parse(splits.body).status === "Locked",
          "Builder payout cleared. Reconcile staff incentives first.",
        );
        if (op === "cancel")
          ok(
            !q(
              "SELECT body FROM op_records WHERE firm=? AND kind='loan' AND lead=?",
              d.lead,
            ).some((x) => {
              const r = JSON.parse(x.body);
              return r.deal === d.id && r.stage === "Disbursed";
            }),
            "Reconcile disbursed loan before cancellation.",
          );
      }
      if (op === "cancel") {
        ok(
          !d.collected && !d.paidRef,
          "Refund receipts before cancellation. Paid commissions lock cancellation.",
        );
        run("UPDATE deals SET closed=? WHERE firm=? AND id=?", now(), id, d.id);
        stage(d.lead, "Negotiation");
      } else {
        const ref = field(b.reference);
        ok(
          !get(
            "SELECT id FROM receipts WHERE firm=? AND lower(reference)=lower(?)",
            ref,
          ) &&
            !get(
              "SELECT id FROM deals WHERE firm=? AND lower(paidRef)=lower(?)",
              ref,
            ),
          "Reference already recorded.",
        );
        if (op === "payout") {
          ok(
            !d.paidRef && d.commission && d.collected === d.price,
            "Commission requires full collection.",
          );
          run(
            "UPDATE deals SET paidRef=? WHERE firm=? AND id=?",
            ref,
            id,
            d.id,
          );
        } else {
          valid(
            ["payment", "refund"].includes(op) &&
              ["Bank", "UPI", "Cash", "Cheque"].includes(b.method),
          );
          const amount = money(b.amount) * (op === "refund" ? -1 : 1);
          ok(
            !d.paidRef &&
              d.collected + amount >= 0 &&
              d.collected + amount <= d.price,
            "Check balance or settled commission.",
          );
          run(
            "INSERT INTO receipts(firm,deal,amount,reference,method,created,actor) VALUES(?,?,?,?,?,?,?)",
            id,
            d.id,
            amount,
            ref,
            b.method,
            now(),
            u.id,
          );
        }
      }
      if (op === "payment")
        milestone(id, d.lead, d.id, "PaymentReceived", b.reference);
      log("Booking #" + d.id + " · " + op, d.lead);
      return {};
    }
    return { state, act, repair };
  }
  return { expire, workspace };
}
