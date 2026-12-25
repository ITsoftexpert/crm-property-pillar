import { permits } from "./monetization.js";
import { channels } from "./channels.js";
import { blocked39 } from "./privacy39.js";
const send = ["WhatsApp", "Email", "SMS"];
const serviceEvents = [
  "BookingConfirmed",
  "PaymentReceived",
  "CallMissed",
  "CallCompleted",
  "AdvisorNeeded",
  "RecordingAnalyzed",
  "DocumentReceived",
  "QuoteReady",
  "VisitFeedback",
  "DemandIssued",
  "PaymentReminder",
  "EOIVerified",
  "LoanChecklist",
  "LoanOverdue",
];
const sources = [
  ...serviceEvents,
  "Lead",
  "Meta",
  "Google",
  "Stage",
  "Hot",
  "Visit",
  "ReminderDue",
  "Manual",
];
const internal = ["FollowUp", "Assign", "Approval"];
const kinds = [...internal, "Trigger", "Branch", "Delay", "Task", ...send];
const stages = [
  "New",
  "Contacted",
  "Qualified",
  "Visit",
  "Negotiation",
  "Lost",
  "Booked",
];
const json = JSON.stringify;
export function workflows({
  workspaceEmail,
  quotePDF,
  canSell,
  pageToken,
  eligible,
  db,
  all,
  one,
  run,
  tx,
  now,
  firm,
  erp,
  field,
  check,
  audit,
  configs,
  transport,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS flows(id INTEGER PRIMARY KEY,firm INTEGER,name TEXT,graph TEXT,event TEXT,status TEXT,rev INTEGER,live INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS journeys(id INTEGER PRIMARY KEY,firm INTEGER,flow INTEGER,rev INTEGER,lead INTEGER,event TEXT,node INTEGER,due INTEGER,status TEXT,log TEXT,started INTEGER,context INTEGER);
 CREATE INDEX IF NOT EXISTS flow_due ON journeys(status,due);
 CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY,firm INTEGER,journey INTEGER,node INTEGER,channel TEXT,text TEXT,status TEXT,at INTEGER,target TEXT,UNIQUE(journey,node));
 CREATE TABLE IF NOT EXISTS audience(firm INTEGER,lead INTEGER,email TEXT,phone TEXT,WhatsApp INTEGER,EmailOK INTEGER,SMS INTEGER,evidence TEXT,updated INTEGER,PRIMARY KEY(firm,lead));
 CREATE TABLE IF NOT EXISTS ad_events(id INTEGER PRIMARY KEY,firm INTEGER,lead INTEGER,network TEXT,external TEXT,campaign TEXT,at INTEGER,UNIQUE(firm,network,external));
 CREATE TABLE IF NOT EXISTS launches(firm INTEGER,flow INTEGER,batch TEXT,PRIMARY KEY(firm,flow,batch));
 CREATE INDEX IF NOT EXISTS flows_for_event ON flows(firm,event,status);
 `);
  // Keep CRM events and job creation in the same SQLite transaction.
  for (const [event, change, table, when, lead, context] of [
    ["Lead", "INSERT", "prospects", "1", "NEW.id", "NULL"],
    [
      "Stage",
      "UPDATE OF stage",
      "prospects",
      "OLD.stage<>NEW.stage",
      "NEW.id",
      "NULL",
    ],
    [
      "Hot",
      "UPDATE OF score",
      "threads",
      "OLD.score<65 AND NEW.score>=65",
      "NEW.lead",
      "NEW.id",
    ],
    ["Visit", "INSERT", "tours", "1", "NEW.lead", "NEW.id"],
    ["Meta", "INSERT", "ad_events", "NEW.network='Meta'", "NEW.lead", "NEW.id"],
    [
      "Google",
      "INSERT",
      "ad_events",
      "NEW.network='Google'",
      "NEW.lead",
      "NEW.id",
    ],
  ]) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS wf_${event} AFTER ${change} ON ${table} WHEN ${when} BEGIN
 INSERT INTO journeys(firm,flow,rev,lead,event,node,due,status,log,started,context)
 SELECT firm,id,rev,${lead},event,1,0,'Waiting','[]',0,${context} FROM flows WHERE firm=NEW.firm AND event='${event}' AND status='Published';
 END`);
  }
  const valid = (x, m) => check(x, m, 400);
  function validate(nodes, strict) {
    valid(
      Array.isArray(nodes) && nodes.length >= 1 && nodes.length <= 32,
      "Use 1 to 32 steps.",
    );
    const ids = new Set();
    for (const n of nodes) {
      valid(
        n &&
          Number.isSafeInteger(n.id) &&
          n.id > 0 &&
          !ids.has(n.id) &&
          kinds.includes(n.type) &&
          (n.type === "Trigger") === (n.id === 1),
        "Invalid or duplicate step.",
      );
      ids.add(n.id);
      valid(
        [n.x, n.y].every((v) => Number.isInteger(v) && v >= 0 && v <= 5000),
        "Step outside canvas.",
      );
      valid(!n.no || n.type === "Branch", "Only conditions may branch.");
      if (n.type === "Trigger") {
        valid(sources.includes(n.event), "Choose a trigger.");
        if (n.campaign)
          valid(
            ["Meta", "Google"].includes(n.event) &&
              typeof n.campaign === "string" &&
              n.campaign.length <= 120,
            "Check ad filter.",
          );
      }
      if (!strict) continue;
      if (["FollowUp", "Approval"].includes(n.type))
        valid(
          Number.isSafeInteger(n.minutes) &&
            n.minutes >= 1 &&
            n.minutes <= 43200,
          "Choose 1–43200 minutes.",
        );
      if (n.type === "Approval") {
        field(n.text, 300);
        valid(n.next, "Connect the approved path.");
      }
      if (n.type === "Assign")
        valid(
          Number.isSafeInteger(n.agent) && n.agent >= 0,
          "Choose a sales rep.",
        );
      if (send.includes(n.type) || n.type === "Task") field(n.text, 1400);
      if (n.type === "WhatsApp")
        valid(
          typeof n.template === "string" &&
            /^[a-z0-9_]{1,128}$/.test(n.template),
          "Check WhatsApp template name.",
        );
      if (n.type === "Email") field(n.subject, 140);
      if (n.attachment)
        valid(
          ["Email", "WhatsApp"].includes(n.type) &&
            n.attachment === "quote" &&
            nodes.find((k) => k.id === 1)?.event === "QuoteReady",
          "Cost sheet requires a Quote ready trigger.",
        );
      if (n.type === "Delay")
        valid(
          Number.isInteger(n.minutes) &&
            n.minutes >= 1 &&
            n.minutes <= 43200 &&
            n.next,
          "Connect the delay and choose 1–43,200 minutes.",
        );
      if (n.type === "Branch") {
        valid(
          n.next && n.no && n.next !== n.no,
          "Connect both Yes and No to different steps.",
        );
        valid(
          n.rule === "Stage"
            ? stages.includes(n.value)
            : n.rule === "Consent"
              ? send.includes(n.value)
              : n.rule === "Source"
                ? typeof n.value === "string" && n.value.trim()
                : ["Budget", "Score"].includes(n.rule) &&
                  Number.isFinite(n.value) &&
                  n.value >= 0 &&
                  n.value <= (n.rule === "Score" ? 100 : 1e11),
          "Set a valid condition.",
        );
      }
    }
    valid(ids.has(1), "One trigger required.");
    const visited = new Set(),
      stack = new Set();
    function visit(id) {
      valid(
        ids.has(id) && !stack.has(id),
        "Remove loops or invalid connections.",
      );
      if (visited.has(id)) return;
      stack.add(id);
      visited.add(id);
      const n = nodes.find((x) => x.id === id);
      for (const child of [n.next, n.no]) if (child) visit(child);
      stack.delete(id);
    }
    visit(1);
    if (strict)
      valid(
        visited.size === ids.size && nodes.length > 1,
        "Connect every step to the trigger.",
      );
    for (const n of nodes) visit(n.id);
    return nodes.find((n) => n.id === 1).event;
  }
  const adAllowed = (plan, network) =>
    ["Meta", "Sheets"].includes(network) ? plan !== "Free" : ["Growth", "Pro"].includes(plan);
  function ingest(id, network, b, pilot = false, withinTransaction = false) {
    const process = () => {
      const f = firm(id);
      check(f && !f.paused && permits(f, "lead_aggregator", "service_ads"));
      check(
        pilot ||
          (adAllowed(f.plan, network) && (!f.expires || f.expires > now())),
      );
      const ext = field(b.external, 180);
      const previous = one(
          "SELECT id,lead FROM ad_events WHERE firm=? AND network=? AND external=?",
          id,
          network,
          ext,
        );
      if (previous) return { duplicate: true, lead: previous.lead };
      const digits = field(b.phone).replace(/[\s()+-]/g, "");
      valid(/^\d{7,15}$/.test(digits), "A phone number is required.");
      const phone = digits.length === 10 ? "91" + digits : digits;
      check(!blocked39((sql, ...args) => one(sql, id, ...args), phone), "Contact restricted.", 409);
      if (b.projectId != null)
        valid(one("SELECT id FROM items WHERE firm=? AND id=? AND kind='projects'", id, b.projectId), "Project unavailable.");
      const team = all(
        "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
        id,
        f.seats,
      );
      const existing = one("SELECT id,source FROM prospects WHERE firm=? AND phone=?", id, phone);
      check(!existing || !one("SELECT id FROM op_records WHERE firm=? AND kind='case39' AND ref=?", id, String(existing.id)),
        "Contact under deletion review.", 409);
      const lead = existing?.id ||
        erp
          .workspace(id, { id: null }, false, team, f)
          .act({ op: "lead", name: field(b.name), phone, source: network }).id;
      if (b.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email))
        run(
          "INSERT OR IGNORE INTO audience VALUES(?,?,?,?,0,0,0,'',?)",
          id,
          lead,
          field(b.email, 200),
          phone,
          now(),
        );
      run(
        "INSERT INTO ad_events(firm,lead,network,external,campaign,at) VALUES(?,?,?,?,?,?)",
        id,
        lead,
        network,
        ext,
        String(b.campaign || "").slice(0, 120),
        now(),
      );
      // One enquiry per genuine external event, on the existing CRM lead.
      // A repeat never edits source, stage, agent or first-contact deadlines.
      run("INSERT INTO op_records(firm,kind,ref,lead,project,body,at) VALUES(?,?,?,?,?,?,?)",
        id, "leadEnquiry", network + ":" + ext, lead, b.projectId ?? null,
        JSON.stringify({ source: network, externalLeadId: b.externalLeadId || ext,
          campaignId: b.campaign || "", formId: b.formId || "", receivedAt: b.receivedAt || now(),
          repeat: !!existing }), now());
      if (!existing)
        run("INSERT INTO op_records(firm,kind,ref,lead,project,body,at) VALUES(?,?,?,?,?,?,?)",
          id, "leadFirstTouch", String(lead), lead, b.projectId ?? null,
          JSON.stringify({ source: network, externalLeadId: b.externalLeadId || ext,
            campaignId: b.campaign || "", formId: b.formId || "", receivedAt: b.receivedAt || now() }), now());
      if (existing)
        run("INSERT INTO history(firm,lead,actor,at,detail) VALUES(?,?,NULL,?,?)", id, lead, now(),
          "Repeat enquiry via " + network + (b.projectId ? " · project #" + b.projectId : "") +
          (b.campaign ? " · campaign " + String(b.campaign).slice(0, 120) : ""));
      if (
        network === "Google" &&
        typeof b.clickId === "string" &&
        /^[A-Za-z0-9_-]{5,250}$/.test(b.clickId)
      )
        run(
          "INSERT INTO op_records(firm,kind,ref,lead,body,at) VALUES(?,?,?,?,?,?)",
          id,
          "click38",
          ext,
          lead,
          JSON.stringify({ clickId: b.clickId }),
          now(),
        );
      audit(id, null, network + " lead #" + lead);
      return { lead };
    };
    return withinTransaction ? process() : tx(process);
  }
  const provider = channels({ workspaceEmail, pageToken, configs, transport, check, ingest });
  const contact = (id, l) =>
    one(
      `SELECT p.*,i.name,a.email,a.phone agreed,a.WhatsApp,a.EmailOK,a.SMS,
 COALESCE((SELECT max(score) FROM threads WHERE firm=p.firm AND lead=p.id),0) score,
 EXISTS(SELECT 1 FROM threads WHERE firm=p.firm AND lead=p.id AND mode<>'Auto') blocked
 FROM prospects p JOIN items i ON i.id=p.id AND i.firm=p.firm LEFT JOIN audience a ON a.firm=p.firm AND a.lead=p.id WHERE p.firm=? AND p.id=?`,
      id,
      l,
    );
  const matches = (n, p) =>
    n.rule === "Stage"
      ? p.stage === n.value
      : n.rule === "Consent"
        ? !!(
            p.agreed === p.phone &&
            !p.blocked &&
            p[n.value === "Email" ? "EmailOK" : n.value]
          )
        : n.rule === "Source"
          ? p.source.toLowerCase() === n.value.toLowerCase()
          : n.rule === "Score"
            ? p.score >= n.value
            : p.budget >= n.value * 100;
  const format = (text, p) =>
    text.replace(/{{(name|stage|source|budget)}}/g, (_, k) =>
      k === "budget" ? "₹" + (p.budget / 100).toLocaleString("en-IN") : p[k],
    );
  const target = (p, n) => (n.type === "Email" ? p.email : p.phone);
  function denied(p, n, j) {
    if (j.event === "ReminderDue" && p?.follow !== j.context)
      return "Reminder rescheduled";
    const service = serviceEvents.includes(j.event);
    if (service && !eligible(j.firm, j.context))
      return "ERP action no longer due";
    if (
      !p ||
      p.blocked ||
      p.stage === "Lost" ||
      (p.stage === "Booked" && !service)
    )
      return "Inactive or staff-controlled lead";
    if (
      !service &&
      n.type === "WhatsApp" &&
      j.firm &&
      (one(
        "SELECT id FROM op_records WHERE firm=? AND lead=? AND kind='recovery' AND at>?",
        j.firm,
        p.id,
        now() - 86400000,
      ) ||
        all(
          "SELECT profile FROM threads WHERE firm=? AND lead=?",
          j.firm,
          p.id,
        ).some((x) => JSON.parse(x.profile).snooze > now()))
    )
      return "Sales reminder paused";
    if (
      j.event === "Visit" &&
      !one(
        "SELECT id FROM tours WHERE firm=? AND id=? AND status='Scheduled' AND at>?",
        j.firm,
        j.context,
        now(),
      )
    )
      return "Visit no longer upcoming";
    if (
      !target(p, n) ||
      !p[n.type === "Email" ? "EmailOK" : n.type] ||
      p.agreed !== p.phone
    )
      return "No current channel consent";
    return "";
  }
  function sellers(id) {
    return all(
      "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
      id,
      firm(id).seats,
    )
      .filter((x) => canSell(id, x.user))
      .map((x) => x.user);
  }
  function internalStep(n, p, j) {
    if (n.type === "Approval") return format(n.text, p);
    if (p.blocked || ["Lost", "Booked"].includes(p.stage))
      return "Skipped · inactive or staff-controlled lead";
    if (!j)
      return n.type === "FollowUp"
        ? "Follow up in " + n.minutes + " min"
        : n.agent
          ? "Assign to #" + n.agent
          : "Least loaded sales rep";
    if (!permits(firm(j.firm), "native_lite_crm"))
      return "Skipped · CRM module unavailable";
    let detail;
    if (n.type === "FollowUp") {
      const due = now() + n.minutes * 60000;
      if (p.follow && p.follow <= due) return "Kept earlier reminder";
      run(
        "UPDATE prospects SET follow=?,rev=rev+1 WHERE firm=? AND id=?",
        due,
        j.firm,
        p.id,
      );
      p.follow = due;
      detail = "Follow up by " + new Date(due).toISOString();
    } else {
      const roster = sellers(j.firm);
      let agent = n.agent;
      if (!agent) {
        const loads = new Map(
          all(
            "SELECT agent,count(*) AS total FROM prospects WHERE firm=? AND stage NOT IN ('Lost','Booked') AND id<>? GROUP BY agent",
            j.firm,
            p.id,
          ).map((x) => [x.agent, x.total]),
        );
        agent = roster.sort(
          (a, b) => (loads.get(a) || 0) - (loads.get(b) || 0) || a - b,
        )[0];
      }
      if (!roster.includes(agent)) return "Skipped · rep unavailable";
      if (agent === p.agent) return "Already assigned to #" + agent;
      run(
        "UPDATE prospects SET agent=?,rev=rev+1 WHERE firm=? AND id=?",
        agent,
        j.firm,
        p.id,
      );
      p.agent = agent;
      detail = "Assigned to sales rep #" + agent;
    }
    run(
      "INSERT INTO history(firm,lead,at,detail) VALUES(?,?,?,?)",
      j.firm,
      p.id,
      now(),
      "Workflow #" + j.flow + " · " + detail,
    );
    return detail;
  }
  function execute(nodes, p, j) {
    const log = j ? JSON.parse(j.log) : [];
    let id = j?.node || 1;
    while (id) {
      const n = nodes.find((x) => x.id === id);
      let detail = n.event || "",
        next = n.next;
      if (n.type === "Branch") {
        const yes = matches(n, p);
        detail = yes ? "Yes" : "No";
        next = yes ? n.next : n.no;
      } else if (n.type === "Delay") {
        detail = n.minutes + " min";
      } else if (internal.includes(n.type)) {
        detail = internalStep(n, p, j);
        if (n.type === "Approval" && j) {
          log.push({ step: n.id, type: n.type, detail, at: now() });
          run(
            "UPDATE journeys SET node=?,due=?,status='Approval',log=? WHERE id=?",
            n.id,
            now() + n.minutes * 60000,
            json(log),
            j.id,
          );
          return;
        }
      } else if (n.type === "Task") {
        detail = format(n.text, p);
        if (j)
          run(
            "INSERT INTO history(firm,lead,at,detail) VALUES(?,?,?,?)",
            j.firm,
            j.lead,
            now(),
            "Automation · " + detail,
          );
      } else if (send.includes(n.type)) {
        const message = format(n.text, p);
        const reason = denied(p, n, j || {});
        detail = reason ? "Skipped · " + reason : message;
        if (j) {
          const status = reason ? "Suppressed" : j.live ? "Pending" : "Preview";
          const queued = run(
            "INSERT OR IGNORE INTO deliveries(firm,journey,node,channel,text,status,at,target) VALUES(?,?,?,?,?,?,?,?)",
            j.firm,
            j.id,
            n.id,
            n.type,
            message,
            status,
            now(),
            target(p, n) || "",
          );
          if (queued.changes && n.type === "Email") {
            const delivery = one("SELECT id FROM deliveries WHERE journey=? AND node=?", j.id, n.id);
            workspaceEmail?.bindDelivery(j.firm, delivery.id);
          }
        }
      }
      log.push({ step: n.id, type: n.type, detail, at: now() });
      id = next;
      if (n.type === "Delay" && j) {
        run(
          "UPDATE journeys SET node=?,due=?,log=? WHERE id=?",
          next,
          now() + n.minutes * 60000,
          json(log),
          j.id,
        );
        return;
      }
    }
    if (j)
      run(
        "UPDATE journeys SET status='Complete',log=? WHERE id=?",
        json(log),
        j.id,
      );
    return log;
  }
  function tick() {
    run(
      "UPDATE journeys SET status='Expired' WHERE status='Approval' AND due<=?",
      now(),
    );
    run("UPDATE journeys SET started=?,due=? WHERE started=0", now(), now());
    run(
      "UPDATE flows SET status='Paused' WHERE live=1 AND status='Published' AND firm IN (SELECT id FROM firms WHERE plan='Free')",
    );
    run(
      "UPDATE deliveries SET status='Review' WHERE status='Sending' AND at<?",
      now() - 1800000,
    );
    // Downgrade excess workflows to paused. Queued messages cannot escape a pause.
    run(
      `UPDATE flows SET status='Paused' WHERE id IN (SELECT id FROM (SELECT w.id,p.flows cap,row_number() over(partition by w.firm order by w.id) pos FROM flows w JOIN firms f ON w.firm=f.id JOIN plans p ON p.name=f.plan WHERE w.status='Published') WHERE pos>cap)`,
    );
    // Scope each fire to the exact scheduled reminder. Rescheduling creates a new key.
    for (const row of all(
      `SELECT w.firm,w.id,w.rev,p.id AS lead,p.follow FROM flows w JOIN firms f ON f.id=w.firm JOIN prospects p ON p.firm=w.firm WHERE w.status='Published' AND w.event='ReminderDue' AND f.paused=0 AND (f.expires IS NULL OR f.expires>?) AND p.stage NOT IN ('Lost','Booked') AND p.follow BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM launches l WHERE l.firm=w.firm AND l.flow=w.id AND l.batch='due-'||p.id||'-'||p.follow) ORDER BY p.follow,w.id,p.id LIMIT 100`,
      now(),
      now() - 86400000,
      now(),
    )) {
      if (
        run(
          "INSERT OR IGNORE INTO launches VALUES(?,?,?)",
          row.firm,
          row.id,
          "due-" + row.lead + "-" + row.follow,
        ).changes
      )
        run(
          "INSERT INTO journeys(firm,flow,rev,lead,event,node,due,status,log,started,context) VALUES(?,?,?,?,'ReminderDue',1,?,'Waiting','[]',?,?)",
          row.firm,
          row.id,
          row.rev,
          row.lead,
          now(),
          now(),
          row.follow,
        );
    }
    for (const j of all(
      `SELECT j.*,w.graph,w.live FROM journeys j JOIN flows w ON w.id=j.flow AND w.firm=j.firm AND w.rev=j.rev JOIN firms f ON f.id=j.firm WHERE j.status='Waiting' AND j.due<=? AND w.status='Published' AND f.paused=0 AND (f.expires IS NULL OR f.expires>?) ORDER BY j.due,j.id LIMIT 100`,
      now(),
      now(),
    )) {
      if (
        !permits(firm(j.firm), "lead_aggregator") ||
        (serviceEvents.includes(j.event) && !eligible(j.firm, j.context))
      ) {
        run("UPDATE journeys SET status='Cancelled' WHERE id=?", j.id);
        continue;
      }
      const p = contact(j.firm, j.lead);
      const nodes = JSON.parse(j.graph),
        start = nodes.find((n) => n.id === 1);
      if (
        start.campaign &&
        !one(
          "SELECT id FROM ad_events WHERE firm=? AND id=? AND campaign=?",
          j.firm,
          j.context,
          start.campaign,
        )
      ) {
        run(
          "UPDATE journeys SET status='Filtered',log=? WHERE id=?",
          json([
            { step: 1, type: "Trigger", detail: "Different ad or campaign ID" },
          ]),
          j.id,
        );
        continue;
      }
      if (
        p &&
        (j.event !== "ReminderDue" ||
          (p.follow === j.context && !["Lost", "Booked"].includes(p.stage)))
      )
        execute(nodes, p, j);
      else run("UPDATE journeys SET status='Cancelled' WHERE id=?", j.id);
    }
  }
  function cancel(id, key) {
    run(
      "UPDATE journeys SET status='Cancelled' WHERE firm=? AND flow=? AND status IN ('Waiting','Approval')",
      id,
      key,
    );
    run(
      "UPDATE deliveries SET status='Suppressed' WHERE firm=? AND status='Pending' AND journey IN (SELECT id FROM journeys WHERE flow=?)",
      id,
      key,
    );
  }
  let sending = false;
  async function dispatch() {
    if (sending) return;
    const d = one(
      `SELECT d.*,j.event,j.context,j.lead,j.flow,j.rev,w.graph,w.status state,w.live,w.rev=j.rev current FROM deliveries d JOIN journeys j ON j.id=d.journey JOIN flows w ON w.id=j.flow WHERE d.status='Pending' ORDER BY d.id LIMIT 1`,
    );
    if (!d) return;
    const p = contact(d.firm, d.lead),
      f = firm(d.firm),
      n = JSON.parse(d.graph).find((n) => n.id === d.node);
    const ok =
      permits(f, "lead_aggregator") &&
      d.current &&
      n &&
      d.state === "Published" &&
      d.live &&
      !f.paused &&
      f.plan !== "Free" &&
      (!f.expires || f.expires > now()) &&
      now() - d.at < 900000 &&
      !denied(p, n, d) &&
      target(p, n) === d.target;
    if (
      !run(
        "UPDATE deliveries SET status=? WHERE id=? AND status='Pending'",
        ok && provider.allowed(d.firm, n, d) ? "Sending" : "Suppressed",
        d.id,
      ).changes ||
      !ok || !provider.allowed(d.firm, n, d)
    )
      return;
    sending = true;
    try {
      let attachment, canSend;
      if (n.attachment) {
        attachment = await quotePDF(d);
        canSend = () => {
          const current = contact(d.firm, d.lead),
            company = firm(d.firm);
          return !(
            !current ||
            target(current, n) !== d.target ||
            current.agreed !== p.agreed ||
            !attachment ||
            denied(current, n, d) ||
            company.paused ||
            company.plan === "Free" ||
            (company.expires && company.expires <= now()) ||
            !permits(company, "microsite_costsheet") ||
            !permits(company, "lead_aggregator") ||
            !provider.allowed(d.firm, n, d) ||
            !one(
              "SELECT id FROM flows WHERE id=? AND firm=? AND rev=? AND live=1 AND status='Published'",
              d.flow,
              d.firm,
              d.rev,
            )
          );
        };
        if (!canSend()) {
          run("UPDATE deliveries SET status='Suppressed' WHERE id=?", d.id);
          return;
        }
      }
      const status = await provider.deliver(d.firm, n, {
        attachment,
        canSend,
        ...d,
        name: p.name,
        phone: p.phone,
        email: p.email,
      });
      run("UPDATE deliveries SET status=? WHERE id=?", status, d.id);
    } catch {
      run("UPDATE deliveries SET status='Review' WHERE id=?", d.id);
    } finally {
      sending = false;
    }
  }
  function workspace(f, u) {
    const id = f.id;
    const get = (sql, ...v) => one(sql, id, ...v),
      list = (sql, ...v) => all(sql, id, ...v);
    const state = () => ({
      flows: list(
        "SELECT * FROM flows WHERE firm=? AND status<>'Archived' ORDER BY id DESC",
      ),
      runs: list(
        "SELECT * FROM journeys WHERE firm=? ORDER BY id DESC LIMIT 100",
      ),
      deliveries: list(
        "SELECT * FROM deliveries WHERE firm=? ORDER BY id DESC LIMIT 100",
      ),
      approvals: list(
        "SELECT id,flow,rev,node,due,lead,log FROM journeys WHERE firm=? AND status='Approval' ORDER BY due LIMIT 100",
      ),
      reviews: list(
        "SELECT d.id,d.channel,d.at,j.lead FROM deliveries d JOIN journeys j ON d.journey=j.id AND j.firm=d.firm WHERE d.firm=? AND d.status='Review' ORDER BY d.at LIMIT 100",
      ),
      contacts: list("SELECT * FROM audience WHERE firm=?"),
      ads: list(
        "SELECT * FROM ad_events WHERE firm=? ORDER BY id DESC LIMIT 50",
      ),
      channels: provider.status(id),
    });
    function act(b) {
      const op = b.op;
      if (op === "reconcile") {
        valid(
          ["Confirmed", "Not sent"].includes(b.outcome),
          "Select the verified delivery outcome.",
        );
        const note = field(b.note, 160);
        check(
          run(
            "UPDATE deliveries SET status=? WHERE firm=? AND id=? AND status='Review'",
            b.outcome,
            id,
            Number(b.delivery),
          ).changes,
          "Already resolved or unavailable.",
          409,
        );
        audit(
          id,
          u.id,
          "Delivery #" + b.delivery + " · " + b.outcome + " · " + note,
        );
        return {};
      }
      if (op === "decision") {
        const j = get(
          "SELECT j.*,w.graph,w.status AS state FROM journeys j JOIN flows w ON w.id=j.flow AND w.firm=j.firm AND w.rev=j.rev WHERE j.firm=? AND j.id=? AND j.status='Approval'",
          Number(b.run),
        );
        check(
          j &&
            j.node === b.node &&
            j.due > now() &&
            typeof b.approve === "boolean" &&
            (!b.approve || j.state === "Published"),
          "Approval expired, paused or already decided.",
          409,
        );
        const n = JSON.parse(j.graph).find((x) => x.id === j.node);
        check(n?.type === "Approval" && n.next);
        const log = JSON.parse(j.log),
          detail = (b.approve ? "Approved" : "Rejected") + " by #" + u.id;
        log.push({ step: n.id, type: "Decision", detail, at: now() });
        run(
          "UPDATE journeys SET status=?,node=?,due=?,log=? WHERE id=? AND firm=? AND status='Approval'",
          b.approve ? "Waiting" : "Rejected",
          n.next,
          now(),
          json(log),
          j.id,
          id,
        );
        audit(id, u.id, "Run #" + j.id + " " + detail);
        return {};
      }
      if (op === "consent" || op === "test") {
        const p = contact(id, Number(b.lead));
        check(p);
        if (op === "test") {
          validate(b.nodes, true);
          return { log: execute(b.nodes, p) };
        }
        valid(typeof (b.email || "") === "string", "Check email.");
        const email = (b.email || "").trim();
        valid(
          !email ||
            (email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
          "Check email.",
        );
        const bits = [b.WhatsApp === true, b.Email === true, b.SMS === true];
        valid(
          (!bits[1] || email) && (!(bits[0] || bits[2]) || p.phone),
          "Missing email or phone.",
        );
        const evidence = bits.some(Boolean) ? field(b.evidence, 200) : "";
        run(
          "INSERT OR REPLACE INTO audience VALUES(?,?,?,?,?,?,?,?,?)",
          id,
          p.id,
          email,
          p.phone,
          ...bits.map(Number),
          evidence,
          now(),
        );
        audit(
          id,
          u.id,
          "Marketing preferences updated · lead #" +
            p.id +
            " · " +
            bits.map(Number).join(""),
        );
        return {};
      }
      const w = b.id
        ? get("SELECT * FROM flows WHERE firm=? AND id=?", Number(b.id))
        : null;
      if (b.id)
        check(
          w && w.status !== "Archived" && w.rev === b.rev,
          "Workflow unavailable or changed. Refresh.",
          409,
        );
      if (op === "save") {
        const event = validate(b.nodes, false),
          name = field(b.name);
        check(!w || w.status !== "Published", "Pause before editing.", 409);
        if (w) {
          cancel(id, w.id);
          run(
            "UPDATE flows SET graph=?,event=?,name=?,status='Draft',live=0,rev=rev+1 WHERE id=?",
            json(b.nodes),
            event,
            name,
            w.id,
          );
        } else
          check(
            get(
              "SELECT count(*) n FROM flows WHERE firm=? AND status<>'Archived'",
            ).n < 100,
            "Archive unused drafts.",
            409,
          );
        const key =
          w?.id ||
          run(
            "INSERT INTO flows(firm,name,graph,event,status,rev) VALUES(?,?,?,?,'Draft',1)",
            id,
            name,
            json(b.nodes),
            event,
          ).lastInsertRowid;
        audit(id, u.id, "Saved workflow #" + key);
        return { id: key };
      }
      check(w);
      if (op === "publish") {
        const nodes = JSON.parse(w.graph);
        validate(nodes, true);
        if (w.event === "ReminderDue")
          valid(
            !nodes.some((n) => n.type === "FollowUp"),
            "Prevent loops. Use another workflow to schedule reminders.",
          );
        if (nodes.some((n) => internal.includes(n.type))) {
          check(
            b.internal === true,
            "Confirm internal actions before publishing.",
            409,
          );
          for (const n of nodes)
            if (n.type === "Assign" && n.agent)
              valid(sellers(id).includes(n.agent), "Sales rep unavailable.");
          if (nodes.some((n) => ["Assign", "FollowUp"].includes(n.type)))
            check(permits(f, "native_lite_crm"));
        }
        check(
          w.status !== "Published" &&
            get(
              "SELECT count(*) n FROM flows WHERE firm=? AND status='Published'",
            ).n < f.flows,
          "Published workflow limit reached.",
          409,
        );
        const live = b.live === true;
        if (live) {
          check(
            f.plan !== "Free" &&
              nodes
                .filter((n) => send.includes(n.type))
                .every((n) => provider.allowed(id, n)),
            "Live channels unavailable. Publish in preview mode.",
            409,
          );
          for (const n of nodes)
            if (n.type === "WhatsApp")
              valid(
                !/\{\{(?!name}})/.test(n.text),
                "Use approved template variables.",
              );
        }
        if (w.live !== Number(live)) cancel(id, w.id);
        run(
          "UPDATE flows SET status='Published',live=? WHERE id=?",
          Number(live),
          w.id,
        );
      } else if (op === "pause" || op === "archive") {
        if (op === "archive") cancel(id, w.id);
        else
          run(
            "UPDATE deliveries SET status='Suppressed' WHERE firm=? AND status='Pending' AND journey IN (SELECT id FROM journeys WHERE flow=?)",
            id,
            w.id,
          );
        run(
          "UPDATE flows SET status=? WHERE id=?",
          op === "pause" ? "Paused" : "Archived",
          w.id,
        );
      } else if (op === "cancel") {
        const job = get(
          "SELECT * FROM journeys WHERE firm=? AND flow=? AND id=? AND status='Waiting'",
          w.id,
          Number(b.run),
        );
        check(job);
        run("UPDATE journeys SET status='Cancelled' WHERE id=?", job.id);
        run(
          "UPDATE deliveries SET status='Suppressed' WHERE journey=? AND status='Pending'",
          job.id,
        );
      } else if (op === "launch") {
        check(
          w.status === "Published" &&
            w.event === "Manual" &&
            b.live === !!w.live,
        );
        const at = b.at || now();
        valid(
          Number.isSafeInteger(at) &&
            at >= now() - 60000 &&
            at <= now() + 90 * 86400000,
          "Choose a time within the next 90 days.",
        );
        const leads = b.leads;
        valid(
          Array.isArray(leads) &&
            leads.length &&
            leads.length <= 100 &&
            leads.every(Number.isSafeInteger),
          "Choose 1–100 leads.",
        );
        check(
          run(
            "INSERT OR IGNORE INTO launches VALUES(?,?,?)",
            id,
            w.id,
            field(b.batch),
          ).changes,
          "Batch already submitted.",
          409,
        );
        for (const l of new Set(leads)) {
          check(contact(id, l));
          run(
            "INSERT INTO journeys(firm,flow,rev,lead,event,node,due,status,log,started) VALUES(?,?,?,?,'Manual',1,?,'Waiting','[]',?)",
            id,
            w.id,
            w.rev,
            l,
            at,
            now(),
          );
        }
      } else check(false);
      audit(id, u.id, "Workflow #" + w.id + " · " + op);
      return { id: w.id };
    }
    return { state, act };
  }
  return { tick, workspace, dispatch, hook: provider.hook, ingest };
}
