import { modelChat } from "./model36.js";
import { permits } from "./monetization.js";
import { createHash } from "node:crypto";
const MIN = 60000,
  DAY = 86400000;
const escalationMinutes = {
  Sales: 60,
  Marketing: 1440,
  Recovery: 240,
  Inventory: 240,
  Support: 30,
};
const roles = ["Sales", "Marketing", "Recovery", "Inventory", "Support"];
const periods = {
  Sales: 5,
  Marketing: 60,
  Recovery: 30,
  Inventory: 15,
  Support: 2,
};
const focusOptions = ["Balanced", ...roles];
const choices = {
  Sales: ["Hot first", "Overdue first"],
  Marketing: ["Visit invitation", "Preference check"],
  Recovery: ["Oldest first", "Largest first"],
  Inventory: ["Value first", "Closest budget"],
  Support: ["Oldest first", "Escalations first"],
};
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);
const money = (x) => "₹" + (x / 100).toLocaleString("en-IN");
const ist = (t) => new Date(t + 19800000).toISOString().slice(0, 10);
const strategyDefault = () =>
  Object.fromEntries(roles.map((r) => [r, choices[r][0]]));
const fallback = (counts) => ({
  ...strategyDefault(),
  focus: roles.slice().sort((a, b) => counts[b] - counts[a])[0],
});
// Only workload counts and categorical signals go to the local model.
// Generated text can never become SQL, a recipient, an amount or an API call.
export async function planCrew(signals) {
  if (process.env.PILLAR_AI === "off") return null;
  const fields = { focus: roles, ...choices };
  const result = await modelChat({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      model: process.env.PILLAR_MODEL || "qwen2.5:1.5b",
      stream: false,
      options: { temperature: 0, num_predict: 180 },
      format: {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(fields).map(([key, values]) => [
            key,
            { type: "string", enum: values },
          ]),
        ),
        required: Object.keys(fields),
      },
      messages: [
        {
          role: "system",
          content:
            "Coordinate a real estate operations team. Select the most urgent nonempty department and a strategy for each specialist. Prioritize unanswered escalations and overdue accounts. Favor hot leads for visits, preference checks for cold leads, and affordable matches when stock is scarce.",
        },
        { role: "user", content: JSON.stringify(signals) },
      ],
    }),
  });
  return JSON.parse((await result.json()).message.content);
}
export function workforce({
  db,
  all,
  one,
  run,
  tx,
  now,
  check,
  audit,
  firm,
  flow,
  planner = planCrew,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS crew_control(firm INTEGER PRIMARY KEY,enabled INTEGER DEFAULT 0,focus TEXT DEFAULT 'Balanced',version INTEGER DEFAULT 1,plan TEXT,signal TEXT,planned INTEGER,engine TEXT);
 CREATE TABLE IF NOT EXISTS crew_agents(firm INTEGER,role TEXT,enabled INTEGER DEFAULT 1,minutes INTEGER,scheduled INTEGER DEFAULT 0,last INTEGER,runs INTEGER DEFAULT 0,PRIMARY KEY(firm,role));
 CREATE TABLE IF NOT EXISTS crew_jobs(id INTEGER PRIMARY KEY,firm INTEGER,role TEXT,source TEXT,identity TEXT,signature TEXT,title TEXT,body TEXT,lead INTEGER,context TEXT,status TEXT,priority INTEGER,created INTEGER,updated INTEGER,assigned INTEGER,revision INTEGER DEFAULT 1,result TEXT);
 CREATE INDEX IF NOT EXISTS crew_work ON crew_jobs(firm,status,role);
 CREATE INDEX IF NOT EXISTS crew_identity ON crew_jobs(firm,identity,id);
 CREATE TABLE IF NOT EXISTS crew_runs(id INTEGER PRIMARY KEY,firm INTEGER,role TEXT,at INTEGER,engine TEXT,strategy TEXT,created INTEGER,retired INTEGER,detail TEXT);
 CREATE INDEX IF NOT EXISTS crew_recent ON crew_runs(firm,id);
 `);
  const running = new Map();
  const enabled = (f) =>
    f &&
    permits(f, "native_lite_crm") &&
    !f.paused &&
    (!f.expires || f.expires > now());
  const control = (id) => one("SELECT * FROM crew_control WHERE firm=?", id);
  const agents = (id) => all("SELECT * FROM crew_agents WHERE firm=?", id);
  function init(id) {
    run("INSERT OR IGNORE INTO crew_control(firm) VALUES(?)", id);
    for (const role of roles)
      run(
        "INSERT OR IGNORE INTO crew_agents(firm,role,minutes) VALUES(?,?,?)",
        id,
        role,
        periods[role],
      );
  }
  function snapshot(id) {
    const q = (sql, ...p) => all(sql, id, ...p);
    const threads = q(
      "SELECT * FROM threads WHERE firm=? ORDER BY received DESC,id DESC",
    );
    const muted = new Set(
      threads.filter((t) => t.mode === "Stopped").map((t) => t.lead),
    );
    const manual = new Set(
      threads.filter((t) => t.mode === "Human").map((t) => t.lead),
    );
    const byLead = new Map();
    for (const t of threads) if (!byLead.has(t.lead)) byLead.set(t.lead, t);
    const leads = q(
      `SELECT p.*,i.name,a.WhatsApp,a.SMS,a.EmailOK,a.email,a.phone agreed,a.updated accepted FROM prospects p JOIN items i ON i.id=p.id AND i.firm=p.firm LEFT JOIN audience a ON a.firm=p.firm AND a.lead=p.id WHERE p.firm=? ORDER BY p.id`,
    );
    for (const p of leads) {
      const chat = byLead.get(p.id);
      p.score = chat?.score || 0;
      p.profile = JSON.parse(chat?.profile || "{}");
    }
    const open = leads.filter(
      (p) =>
        !muted.has(p.id) &&
        !manual.has(p.id) &&
        !["Lost", "Booked"].includes(p.stage),
    );
    const inventory = q(
      `SELECT u.*,i.name FROM units u JOIN items i ON i.id=u.project AND u.firm=i.firm WHERE u.firm=? AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.firm=u.firm AND d.unit=u.id AND d.closed IS NULL) ORDER BY u.price,u.id`,
    );
    const available = inventory.filter((x) => !x.held);
    const deals = q(
      `SELECT d.*,i.name, d.price-COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.firm=d.firm AND r.deal=d.id),0) balance FROM deals d JOIN items i ON i.id=d.lead AND i.firm=d.firm WHERE d.firm=? AND d.closed IS NULL AND d.due<?`,
      now(),
    ).filter((d) => d.balance > 0 && !muted.has(d.lead));
    const support = q(
      `SELECT t.id,t.lead,t.received,r.id turn,r.body,i.name FROM threads t JOIN items i ON i.id=t.lead AND i.firm=t.firm JOIN turns r ON r.id=(SELECT MAX(z.id) FROM turns z WHERE z.firm=t.firm AND z.thread=t.id AND z.role IN ('Buyer','Staff')) WHERE t.firm=? AND t.mode='Human' AND r.role='Buyer'`,
    ).filter((t) => !muted.has(t.lead));
    for (const t of support)
      t.urgent =
        /complaint|refund|cancel|delay|urgent|wrong|dispute|शिकायत|रिफंड/i.test(
          t.body,
        );
    const bookedVisits = new Set(
      q(
        "SELECT lead FROM tours WHERE firm=? AND status='Scheduled' AND at>=?",
        now(),
      ).map((x) => x.lead),
    );
    const sales = open.filter(
      (p) =>
        !bookedVisits.has(p.id) &&
        (p.score >= 65 ||
          ["Qualified", "Visit", "Negotiation"].includes(p.stage) ||
          (p.follow && p.follow <= now())),
    );
    const marketing = open.filter(
      (p) =>
        !bookedVisits.has(p.id) &&
        p.agreed === p.phone &&
        ((p.EmailOK && p.email) || p.SMS || p.WhatsApp),
    );
    const counts = {
      Sales: sales.length,
      Marketing: marketing.length,
      Recovery: deals.length,
      Inventory: open.filter((p) => p.budget).length,
      Support: support.length,
    };
    return {
      leads,
      open,
      available,
      inventory,
      deals,
      support,
      sales,
      marketing,
      counts,
      signals: {
        counts,
        hot: sales.filter((p) => p.score >= 65).length,
        late: sales.filter((p) => p.follow && p.follow < now()).length,
        escalations: support.filter((t) => t.urgent).length,
        availableUnits: available.length,
        overWeek: deals.filter((d) => now() - d.due > 7 * DAY).length,
      },
    };
  }
  function candidates(data, role, policy) {
    const list = [];
    function add(key, title, body, facts, opts = {}) {
      list.push({
        role,
        source: role,
        identity: role + ":" + key,
        signature: digest(facts),
        title,
        body,
        lead: null,
        priority: 1,
        status: "Open",
        context: {},
        ...opts,
      });
    }
    if (role === "Sales") {
      for (const p of data.sales) {
        const late = p.follow && p.follow <= now();
        const hot = p.score >= 65;
        const schedule = !p.follow;
        const urgent = policy === "Overdue first" ? late : hot;
        add(
          p.id,
          p.name +
            " · " +
            (late ? "Follow-up overdue" : hot ? "Hot lead" : p.stage),
          schedule
            ? "Schedule an internal follow-up for the assigned rep."
            : late
              ? "Review the missed follow-up and update the lead."
              : "Review the buyer’s next step with the assigned rep.",
          [p.id, p.agent, p.stage, p.score, p.follow, !!late],
          {
            lead: p.id,
            assigned: p.agent,
            priority: urgent ? 3 : late || hot ? 2 : 1,
            context: { schedule, score: p.score },
          },
        );
      }
    }
    if (role === "Inventory") {
      const projects = new Map();
      for (const x of data.inventory) {
        if (!projects.has(x.project))
          projects.set(x.project, { name: x.name, free: 0, held: 0 });
        const p = projects.get(x.project);
        if (x.held) p.held++;
        else p.free++;
      }
      for (const [id, p] of projects)
        if (p.free <= 2)
          add(
            "stock:" + id,
            p.name + " · Low stock",
            p.free +
              " available and " +
              p.held +
              " on hold. Check availability before promoting this project.",
            [id, p.free, p.held],
            { priority: p.free ? 1 : 2, context: { project: id } },
          );
      for (const l of data.open) {
        if (!l.budget) continue;
        const bhk = Number(l.profile.bhk);
        const match = data.available.filter(
          (x) =>
            x.price <= l.budget &&
            (!l.profile.project || x.project === l.profile.project) &&
            (!bhk ||
              Number(x.layout.match(/(\d+)\s*(?:bhk|bed)/i)?.[1]) === bhk),
        );
        const unit = policy === "Closest budget" ? match.at(-1) : match[0];
        if (!unit) continue;
        add(
          "match:" + l.id,
          l.name + " · Unit match",
          unit.name +
            " / " +
            unit.label +
            " · " +
            unit.layout +
            " · " +
            money(unit.price) +
            " within " +
            money(l.budget) +
            ". Check with the buyer before any hold.",
          [l.agent, l.budget, unit.id, unit.price],
          {
            lead: l.id,
            role: "Sales",
            assigned: l.agent,
            priority: l.score >= 65 ? 3 : 1,
            context: { unit: unit.id },
          },
        );
      }
    }
    if (role === "Recovery") {
      for (const d of data.deals) {
        const age = Math.max(1, Math.ceil((now() - d.due) / DAY));
        add(
          d.id,
          "Booking #" + d.id + " · " + d.name,
          "Hello " +
            d.name +
            ", our records show " +
            money(d.balance) +
            " outstanding on booking #" +
            d.id +
            ". Please confirm payment status or let us know if the ledger needs review.",
          [d.id, d.balance, d.due, d.name],
          {
            lead: d.lead,
            status: "Review",
            priority: age >= 7 ? 3 : 2,
            context: { deal: d.id, balance: d.balance, due: d.due },
          },
        );
      }
      list.sort((a, b) =>
        policy === "Largest first"
          ? b.context.balance - a.context.balance
          : a.context.due - b.context.due,
      );
    }
    if (role === "Support") {
      for (const t of data.support) {
        const billing = /payment|refund|receipt|invoice|emi|पैसे|भुगतान/i.test(
          t.body,
        );
        const tour = /visit|schedule|appointment/i.test(t.body);
        const destination = billing ? "Recovery" : tour ? "Sales" : "Support";
        const topic = billing
          ? "Billing review"
          : tour
            ? "Visit request"
            : t.urgent
              ? "Escalation"
              : "Human assistance";
        const text = billing
          ? "Our team will check the ledger before confirming any payment or refund."
          : tour
            ? "Please share a preferred day and time so the team can check available slots."
            : "A team member will review your request. Please share any additional details here.";
        add(
          t.id,
          t.name + " · " + topic,
          "Hello " + t.name + ", " + text,
          [t.turn, t.name],
          {
            role: destination,
            lead: t.lead,
            status: "Review",
            priority: t.urgent ? 3 : 2,
            context: { thread: t.id, turn: t.turn, received: t.received },
          },
        );
      }
      list.sort((a, b) => a.context.received - b.context.received);
    }
    if (role === "Marketing") {
      for (const channel of ["Email", "WhatsApp", "SMS"]) {
        const segment = data.marketing.filter((p) =>
          channel === "Email"
            ? p.EmailOK && p.email
            : channel === "WhatsApp"
              ? p.WhatsApp
              : p.SMS,
        );
        if (!segment.length) continue;
        const ids = segment.map((p) => p.id);
        const invite = policy === "Visit invitation" || channel === "WhatsApp";
        const text = invite
          ? "Hi {{name}}, would you like to schedule a site visit?"
          : "Hi {{name}}, which location and budget should we use for your property shortlist?";
        add(
          channel,
          channel + " · " + ids.length + " eligible leads",
          text,
          segment.map((p) => [p.id, p.accepted, p.phone, p.email]),
          { status: "Review", context: { channel, ids, invite } },
        );
      }
    }
    return list;
  }
  function planData(id) {
    const c = control(id);
    const p = c?.plan
      ? JSON.parse(c.plan)
      : { ...strategyDefault(), focus: "Sales" };
    if (c?.focus && c.focus !== "Balanced") p.focus = c.focus;
    return p;
  }
  function note(id, l, text) {
    run(
      "INSERT INTO history(firm,lead,actor,at,detail) VALUES(?,?,NULL,?,?)",
      id,
      l,
      now(),
      text,
    );
  }
  function processRole(id, role, plan, engine, data) {
    const policy = plan[role],
      t = now();
    const tasks = candidates(data, role, policy);
    const current = new Map(tasks.map((x) => [x.identity, x]));
    const active = agents(id)
      .filter((a) => a.enabled)
      .map((a) => a.role);
    let retired = 0,
      created = 0;
    for (const old of all(
      "SELECT * FROM crew_jobs WHERE firm=? AND source=? AND status IN ('Open','Review')",
      id,
      role,
    )) {
      if (current.get(old.identity)?.signature !== old.signature) {
        run(
          "UPDATE crew_jobs SET status='Obsolete',updated=?,revision=revision+1 WHERE id=?",
          t,
          old.id,
        );
        retired++;
      } else if (
        active.includes(old.role) &&
        old.priority !== 4 &&
        t - old.created >= escalationMinutes[role] * MIN
      ) {
        run(
          "UPDATE crew_jobs SET priority=4,updated=?,revision=revision+1 WHERE id=?",
          t,
          old.id,
        );
        audit(id, null, "CEO escalation · " + old.role + " #" + old.id);
      }
    }
    if (!(
      role === "Recovery" ||
      (role === "Support" && policy === "Oldest first")
    ))
      tasks.sort((a, b) => b.priority - a.priority);
    for (const task of tasks) {
      if (created >= 25) break;
      if (!active.includes(task.role)) continue;
      const previous = one(
        "SELECT * FROM crew_jobs WHERE firm=? AND identity=? ORDER BY id DESC LIMIT 1",
        id,
        task.identity,
      );
      if (
        previous &&
        previous.signature === task.signature &&
        previous.status !== "Obsolete"
      )
        continue;
      if (role === "Sales" && task.context.schedule) {
        const next = t + (task.context.score >= 65 ? 15 : 60) * MIN;
        run(
          "UPDATE prospects SET follow=?,rev=rev+1 WHERE firm=? AND id=? AND follow IS NULL",
          next,
          id,
          task.lead,
        );
        const l = data.sales.find((x) => x.id === task.lead);
        l.follow = next;
        task.signature = digest([l.id, l.agent, l.stage, l.score, next, false]);
        task.body =
          "Follow-up scheduled for " +
          new Date(next).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) +
          " IST. No message sent.";
        note(id, task.lead, "Sales agent · " + task.body);
      }
      if (role === "Inventory" && task.lead)
        note(id, task.lead, "Inventory → Sales · " + task.body);
      run(
        "INSERT INTO crew_jobs(firm,role,source,identity,signature,title,body,lead,context,status,priority,created,updated,assigned) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id,
        task.role,
        role,
        task.identity,
        task.signature,
        task.title,
        task.body,
        task.lead,
        JSON.stringify(task.context),
        task.status,
        task.priority,
        t,
        t,
        task.assigned ?? null,
      );
      created++;
    }
    run(
      "UPDATE crew_agents SET scheduled=?+minutes*60000,last=?,runs=runs+1 WHERE firm=? AND role=?",
      t,
      t,
      id,
      role,
    );
    run(
      "INSERT INTO crew_runs(firm,role,at,engine,strategy,created,retired,detail) VALUES(?,?,?,?,?,?,?,?)",
      id,
      role,
      t,
      engine,
      policy,
      created,
      retired,
      tasks.length + " candidates",
    );
    return created;
  }
  function state(id) {
    const c = control(id),
      data = snapshot(id);
    const bots = agents(id);
    const jobs = all(
      "SELECT * FROM crew_jobs WHERE firm=? ORDER BY (status IN ('Open','Review')) DESC,priority DESC,id DESC LIMIT 500",
      id,
    );
    const plan = planData(id);
    const summary = all(
      "SELECT role,status,count(*) n FROM crew_jobs WHERE firm=? GROUP BY role,status",
      id,
    );
    const amount = data.deals.reduce((n, d) => n + d.balance, 0);
    const escalated = one(
      "SELECT count(*) n FROM crew_jobs WHERE firm=? AND priority=4 AND status IN ('Open','Review')",
      id,
    ).n;
    const report = [
      "Sales follow-ups: " + data.sales.length,
      "Support requests: " + data.support.length,
      money(amount) + " overdue for review",
      "Escalated: " + escalated,
    ].join(" · ");
    return {
      escalated,
      version: c?.version || 1,
      enabled: !!c?.enabled,
      focus: c?.focus || "Balanced",
      plan,
      report,
      engine: c?.engine || "Ready",
      planned: c?.planned,
      running: running.has(id),
      bots: roles.map(
        (role) =>
          bots.find((x) => x.role === role) || {
            role,
            enabled: 1,
            minutes: periods[role],
            runs: 0,
          },
      ),
      summary,
      jobs,
      runs: all(
        "SELECT * FROM crew_runs WHERE firm=? ORDER BY id DESC LIMIT 100",
        id,
      ),
      counts: data.counts,
    };
  }
  function active(id, role) {
    return (
      enabled(firm(id)) &&
      control(id)?.enabled &&
      one("SELECT enabled FROM crew_agents WHERE firm=? AND role=?", id, role)
        ?.enabled
    );
  }
  function action(id, u, b) {
    if (b.op === "state") return state(id);
    init(id);
    const c = control(id);
    if (b.version !== undefined)
      check(
        c.version === b.version,
        "Settings changed. Refresh the team.",
        409,
      );
    const verify = (ok, msg) => check(ok, msg, 409);
    if (b.op === "power") {
      check(typeof b.enabled === "boolean");
      run(
        "UPDATE crew_control SET enabled=?,version=version+1 WHERE firm=?",
        Number(b.enabled),
        id,
      );
      if (b.enabled) run("UPDATE crew_agents SET scheduled=0 WHERE firm=?", id);
    } else if (b.op === "configure") {
      check(
        roles.includes(b.role) &&
          typeof b.enabled === "boolean" &&
          [2, 5, 10, 15, 30, 60, 120, 240].includes(b.minutes),
        "Invalid agent settings.",
        400,
      );
      run(
        "UPDATE crew_agents SET enabled=?,minutes=?,scheduled=0 WHERE firm=? AND role=?",
        Number(b.enabled),
        b.minutes,
        id,
        b.role,
      );
      run("UPDATE crew_control SET version=version+1 WHERE firm=?", id);
    } else if (b.op === "focus") {
      check(focusOptions.includes(b.focus));
      run(
        "UPDATE crew_control SET focus=?,version=version+1 WHERE firm=?",
        b.focus,
        id,
      );
      run("UPDATE crew_agents SET scheduled=0 WHERE firm=?", id);
    } else if (b.op === "run") {
      verify(c.enabled, "Enable the workforce first.");
      check(!b.role || active(id, b.role), "Agent is paused.", 409);
      run(
        "UPDATE crew_agents SET scheduled=0 WHERE firm=? AND enabled=1 AND (? IS NULL OR role=?)",
        id,
        b.role || null,
        b.role || null,
      );
    } else {
      const j = one(
        "SELECT * FROM crew_jobs WHERE firm=? AND id=?",
        id,
        Number(b.job),
      );
      verify(
        j &&
          j.revision === b.revision &&
          (b.op === "reopen"
            ? j.status === "Dismissed"
            : ["Open", "Review"].includes(j.status)),
        "Work item changed. Refresh the queue.",
      );
      const ctx = JSON.parse(j.context);
      let status = "Done",
        result = "";
      if (b.op === "dismiss") {
        status = "Dismissed";
      } else {
        verify(
          active(id, j.source) && active(id, j.role),
          "Workforce or agent is paused.",
        );
        const plan = planData(id),
          data = snapshot(id);
        const match = candidates(data, j.source, plan[j.source]).find(
          (x) => x.identity === j.identity,
        );
        if (!match || match.signature !== j.signature) {
          status = "Obsolete";
          result = "Underlying CRM record changed. No action applied.";
        } else if (b.op === "reopen") {
          verify(
            !one(
              "SELECT id FROM crew_jobs WHERE firm=? AND identity=? AND id>?",
              id,
              j.identity,
              j.id,
            ),
            "This task has been superseded.",
          );
          status = match.status;
          result = "";
        } else if (b.op === "approve" && j.status === "Review") {
          if (j.source === "Marketing") {
            const node = {
              id: 2,
              type: ctx.channel,
              text: j.body,
              subject: "Your property enquiry",
              template: "visit_invite",
              x: 200,
              y: 160,
            };
            const draft = flow.workspace(firm(id), u).act({
              op: "save",
              name: "Agent · " + ctx.channel + " · " + ist(now()),
              nodes: [
                {
                  id: 1,
                  type: "Trigger",
                  event: "Manual",
                  next: 2,
                  x: 200,
                  y: 25,
                },
                node,
              ],
            });
            result =
              "Workflow draft #" +
              draft.id +
              " saved. Review recipients in Automations.";
          } else {
            note(id, j.lead, j.role + " · Approved internal draft · " + j.body);
            result = "Saved to lead history. No external delivery.";
          }
        } else if (b.op === "done" && j.status === "Open") {
          result = "Reviewed by owner";
        } else check(false);
      }
      run(
        "UPDATE crew_jobs SET status=?,result=?,updated=?,revision=revision+1 WHERE id=?",
        status,
        result,
        now(),
        j.id,
      );
    }
    audit(
      id,
      u.id,
      "Workforce · " +
        b.op +
        " · " +
        (b.role || b.focus || b.job || String(b.enabled)),
    );
    return state(id);
  }
  async function cycle(id) {
    if (closed || running.has(id)) return;
    const settings = control(id);
    if (!settings?.enabled || !enabled(firm(id))) return;
    const due = agents(id).filter((x) => x.enabled && x.scheduled <= now());
    if (!due.length) return;
    running.set(id, true);
    try {
      const data = snapshot(id),
        signals = data.signals;
      const fingerprint = digest(signals);
      let plan = settings.plan && JSON.parse(settings.plan),
        engine = settings.engine;
      if (
        !plan ||
        fingerprint !== settings.signal ||
        now() - settings.planned >= 3600000
      ) {
        plan = fallback(data.counts);
        engine = "CRM rules";
        if (Object.values(data.counts).some(Boolean)) {
          try {
            const picked = await planner(signals);
            if (
              picked &&
              roles.includes(picked.focus) &&
              roles.every((r) => choices[r].includes(picked[r]))
            ) {
              for (const role of roles) plan[role] = picked[role];
              if (data.counts[picked.focus]) plan.focus = picked.focus;
              engine = "Local AI + CRM";
            }
          } catch {}
        }
      }
      if (closed) return;
      tx(() => {
        const c = control(id);
        if (!enabled(firm(id)) || !c?.enabled || c.version !== settings.version)
          return;
        const ready = agents(id).filter((a) => a.enabled);
        if (!ready.some((a) => a.role === plan.focus))
          plan.focus =
            ready.sort((a, b) => data.counts[b.role] - data.counts[a.role])[0]
              ?.role || "Sales";
        run(
          "UPDATE crew_control SET plan=?,engine=?,signal=?,planned=? WHERE firm=?",
          JSON.stringify(plan),
          engine,
          fingerprint,
          fingerprint === settings.signal && now() - settings.planned < 3600000
            ? settings.planned
            : now(),
          id,
        );
        const policy = planData(id);
        const latest = snapshot(id);
        due.sort(
          (a, b) =>
            Number(b.role === policy.focus) - Number(a.role === policy.focus),
        );
        for (const a of due) {
          if (!active(id, a.role)) continue;
          try {
            txRole(id, a.role, policy, engine, latest);
          } catch {
            run(
              "UPDATE crew_agents SET scheduled=? WHERE firm=? AND role=?",
              now() + MIN,
              id,
              a.role,
            );
            run(
              "INSERT INTO crew_runs(firm,role,at,engine,strategy,created,retired,detail) VALUES(?,?,?,?,'Retry',0,0,'Run failed. Retry in one minute.')",
              id,
              a.role,
              now(),
              engine,
            );
          }
        }
      });
    } finally {
      running.delete(id);
    }
  }
  function txRole(id, role, policy, engine, data) {
    db.exec("SAVEPOINT specialist");
    try {
      processRole(id, role, policy, engine, data);
      db.exec("RELEASE specialist");
    } catch (e) {
      db.exec("ROLLBACK TO specialist; RELEASE specialist");
      throw e;
    }
  }
  let closed = false;
  async function tick() {
    if (closed) return;
    const due = all(
      "SELECT DISTINCT a.firm FROM crew_agents a JOIN crew_control c ON c.firm=a.firm JOIN firms f ON f.id=a.firm WHERE a.enabled=1 AND c.enabled=1 AND a.scheduled<=? AND f.paused=0 ORDER BY a.scheduled",
      now(),
    );
    for (const item of due) {
      if (closed) return;
      await cycle(item.firm);
    }
  }
  return {
    action,
    state,
    cycle,
    tick,
    close: () => {
      closed = true;
    },
  };
}
