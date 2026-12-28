import {
  createHash,
  createHmac,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
import { proof40, equal40 } from "./proof40.js";
import { inbound37, adapter, ingest37 } from "./desk37.js";
import { privacy39, blocked39 } from "./privacy39.js";
import { OAuth2Client } from "google-auth-library";
import { permits } from "./monetization.js";
import { workspaceCalendar } from "./workspace-calendar.js";
const hash = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const mac = (key, raw) => createHmac("sha256", key).update(raw).digest("hex");
const portals = [
  "99acres",
  "magicbricks",
  "housing",
  "propertyfinder",
  "bayut",
  "website",
];
const crms = ["zoho", "salesforce", "sell-do", "leadsquared", "sheets"];
const destinations = [
  "financeops",
  "erasure",
  "conversions",
  ...crms,
  "custom",
  "books",
  "calendar",
  "billingmail",
];
const access = ["Member", "Sales manager", "Finance", "Read only"];
const rolesKey = "workspaceAccess";
const day = 86400000;
const validRoute = /^[a-z0-9-]{1,32}$/;
const trimText = (v) => (typeof v === "string" ? v.trim() : "");
function mapLead(b, c) {
  if (c.fields) {
    const pick = (path) =>
      typeof path === "string"
        ? path
            .split(".")
            .reduce(
              (v, key) => (v && Object.hasOwn(v, key) ? v[key] : undefined),
              b,
            )
        : undefined;
    return {
      name: pick(c.fields.name),
      phone: pick(c.fields.phone),
      budget: pick(c.fields.budget),
    };
  }
  const contact = b.contact || b.lead || b;
  const mail = trimText(b.text);
  const line = (label) =>
    mail
      .match(
        new RegExp("^(?:" + label + ")\\s*[:=]\\s*([^\\r\\n]+)", "im"),
      )?.[1]
      ?.trim();
  return {
    name:
      contact.name ||
      contact.full_name ||
      contact.Name ||
      contact.Last_Name ||
      line("Name|Buyer|Customer Name"),
    phone:
      contact.phone ||
      contact.mobile ||
      contact.Mobile ||
      contact.phone_number ||
      line("Phone|Mobile|Contact|Mobile Number"),
    budget: contact.budget || line("Budget"),
  };
}
export function integrationHub({
  options,
  firm,
  erp,
  one,
  all,
  run,
  now,
  check,
  field,
  ops,
  tx,
  audit,
  deliverable,
}) {
  const settings = options.integrations || {};
  const cases = (f, d) => privacy39({ f, d, one, all, run, now, check });
  const ctx = (f, u = { id: null }) => ops.context(f, u, true, null);
  const role = (id, user) =>
    JSON.parse(
      one(
        "SELECT body FROM op_records WHERE firm=? AND kind='workspaceAccess' AND ref=?",
        id,
        String(user),
      )?.body || "{}",
    ).role || "Member";
  function detach(id, user) {
    for (const r of all(
      "SELECT id,body FROM op_records WHERE firm=? AND kind='report37'",
      id,
    )) {
      const x = JSON.parse(r.body);
      if (x.parent === Number(user) || x.child === Number(user))
        run("DELETE FROM op_records WHERE firm=? AND id=?", id, r.id);
    }
  }
  function clear(id, user) {
    detach(id, user);
    run(
      "DELETE FROM op_records WHERE firm=? AND kind='workspaceAccess' AND ref=?",
      id,
      String(user),
    );
  }
  function allowed(f, k) {
    if (!f || f.paused || (f.expires && f.expires <= now())) return false;
    if (
      ["financeops", "erasure", "settlements", "taxack"].includes(k) ||
      k === "pillar" ||
      k === "billingmail"
    )
      return true;
    if (f.plan === "Free") return false;
    if (k === "calendar") return permits(f, "native_lite_crm", "geo_checkin");
    if (k === "books") return permits(f, "inventory_clp");
    return permits(f, "lead_aggregator");
  }
  function config(id, k) {
    if (k === "billingmail" && options.nativeInvoiceManaged?.(id)) return null;
    const managed = options.integrationConfig?.(id, k);
    if (managed !== undefined) return managed;
    if (k === "calendar" && calendarSetup.managed(id)) return calendarSetup.config(id);
    const c = settings[id]?.[k];
    if (
      !c ||
      !validRoute.test(k) ||
      ![...destinations, ...inbound37, ...portals, "pillar"].includes(k)
    )
      return null;
    if (k === "calendar")
      return typeof c.calendarId === "string" &&
        /^[a-zA-Z0-9_.@-]{3,200}$/.test(c.calendarId) &&
        (c.token || (c.clientId && c.clientSecret && c.refreshToken))
        ? c
        : null;
    if (typeof c.secret !== "string" || c.secret.length < 32) return null;
    if (destinations.includes(k)) {
      try {
        const url = new URL(c.url);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          url.hash ||
          url.search ||
          url.port ||
          !url.hostname.includes(".")
        )
          return null;
      } catch {
        return null;
      }
    }
    return c;
  }
  const fingerprint = (k, c) =>
    hash([
      k,
      c?.calendarId,
      c?.url,
      c?.account,
      c?.version,
      c?.pull === true,
      c?.fields,
      ...(c?.managed ? ["workspace", c.revision] : []),
      ...(c?.sso === true ? ["sso"] : []),
    ]);
  function enabled(f, d, k) {
    const c = config(f.id, k),
      r = d.rec("connector", k);
    return c &&
      allowed(f, k) &&
      r?.enabled &&
      (!options.requireAdminMFA ||
        one("SELECT uid FROM factors WHERE uid=?", r.actor)) &&
      r.binding === fingerprint(k, c) &&
      one(
        "SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'",
        f.id,
        r.actor,
      )
      ? c
      : null;
  }
  const calendarSetup = workspaceCalendar({ options, ops, firm, one, all, now, tx, check,
    eligible: f => allowed(f, "calendar"),
    active: id => !!enabled(firm(id), ctx(firm(id)), "calendar"),
    toggle: (id, u, on) => {
      const f = firm(id), d = ctx(f, u), c = config(id, "calendar");
      check(!on || (allowed(f, "calendar") && c), "Check Calendar setup and workspace plan first.", 409);
      d.save("connector", "calendar", null, null, { binding: fingerprint("calendar", c), enabled: on, actor: u.id, since: now() }, true);
    },
    jobFor: (id, visit) => ctx(firm(id)).rec("bridgeJob", hash(["calendar", fingerprint("calendar", config(id, "calendar")), "visit-" + visit])),
    retry: (id, u, visit) => {
      const ref = hash(["calendar", fingerprint("calendar", config(id, "calendar")), "visit-" + visit]);
      return act(firm(id), u, { op: "retry", ref, confirm: "RETRY" });
    },
  });
  async function receive(req, res, path) {
    const [, prefix, rawId, k, extra] = path.split("/");
    check(
      prefix === "bridge" &&
        extra === undefined &&
        /^[1-9]\d{0,12}$/.test(rawId) &&
        [...portals, ...inbound37, ...crms, "pillar"].includes(k) &&
        req.method === "POST" &&
        req.headers["content-type"]?.split(";")[0] === "application/json",
    );
    const id = Number(rawId),
      c = config(id, k),
      ts = req.headers["x-pillar-time"];
    check(c && /^\d{13}$/.test(ts) && Math.abs(now() - Number(ts)) <= 300000);
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      check(size <= 32768, "Payload too large.", 413);
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const expected = Buffer.from(mac(c.secret, ts + "\n" + path + "\n" + raw));
    const supplied = Buffer.from(req.headers["x-pillar-signature"] || "");
    check(
      supplied.length === expected.length &&
        timingSafeEqual(supplied, expected),
    );
    let b;
    try {
      b = JSON.parse(raw);
    } catch {}
    check(
      b &&
        typeof b === "object" &&
        !Array.isArray(b) &&
        typeof b.event === "string" &&
        /^[A-Za-z0-9_.:-]{1,120}$/.test(b.event),
      "Invalid event.",
      400,
    );
    const result = tx(() => {
      const f = firm(id);
      check(f);
      const d = ctx(f);
      check(enabled(f, d, k));
      const key = hash([k, b.event]),
        old = d.rec("bridgeEvent", key);
      if (old) {
        check(old.digest === hash(b), "Event changed.", 409);
        return { duplicate: true, lead: old.lead };
      }
      const team = all(
        "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
        id,
        f.seats,
      );
      const crm = erp.workspace(id, { id: null }, true, team, f);
      let lead = null;
      if (ingest37(k, b, d, check, field, now)) {
        d.save("bridgeEvent", key, null, null, { source: k, digest: hash(b) });
        return { accepted: true };
      }
      if (k === "pillar") {
        const link = d.rec("partnerRequest", "link");
        if (b.op === "sso") {
          const uid = link?.actor;
          check(
            c.sso === true &&
              link?.sso &&
              link.used &&
              b.verified === true &&
              uid === d.rec("connector", "pillar").actor &&
              one(
                "SELECT user FROM partner_links WHERE provider=? AND subject=? AND user=?",
                "ThePropertyPillar",
                field(b.subject, 150),
                uid,
              ),
          );
          const grant = id + "." + randomUUID();
          d.save(
            "sso37",
            uid,
            null,
            null,
            {
              proof: hash(grant),
              expires: now() + 60000,
              subject: hash(field(b.subject, 150)),
            },
            true,
          );
          d.save("bridgeEvent", key, null, null, {
            source: k,
            digest: hash(b),
          });
          return { grant };
        }
        check(
          link &&
            link.actor === d.rec("connector", "pillar").actor &&
            link.expires > now() &&
            typeof b.code === "string" &&
            link.proof === hash(b.code) &&
            !link.used &&
            b.verified === true,
        );
        check(
          one(
            "SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'",
            id,
            link.actor,
          ),
        );
        const subject = field(b.subject, 150);
        check(
          !one(
            "SELECT user FROM partner_links WHERE provider=? AND (subject=? OR user=?)",
            "ThePropertyPillar",
            subject,
            link.actor,
          ),
          "Already linked.",
          409,
        );
        run(
          "INSERT INTO partner_links(provider,subject,user,linked) VALUES(?,?,?,?)",
          "ThePropertyPillar",
          subject,
          link.actor,
          now(),
        );
        d.update("partnerRequest", link, { used: true, proof: "" });
        run(
          "UPDATE firms SET source=?,campaign=? WHERE id=?",
          "ThePropertyPillar",
          field(b.campaign || "partner"),
          id,
        );
        if (
          link.trial &&
          options.trialDays > 0 &&
          f.plan === "Free" &&
          !one(
            "SELECT firm FROM trial_grants WHERE firm=? OR owner=?",
            id,
            link.actor,
          ) &&
          !one(
            "SELECT ref FROM orders WHERE firm=? AND status IN ('Active','Creating','Pending','Review','Past due','Ending')",
            id,
          )
        ) {
          const start = now(),
            end = start + options.trialDays * day;
          run(
            "INSERT INTO trial_grants VALUES(?,?,?,?)",
            id,
            link.actor,
            start,
            end,
          );
          run(
            "UPDATE firms SET plan='Growth',expires=?,requested=NULL WHERE id=?",
            end,
            id,
          );
          d.note(
            null,
            "Partner trial activated · " + options.trialDays + " days",
          );
        }
        d.note(null, "ThePropertyPillar account linked");
      } else if (b.op === "stage" || b.op === "visit") {
        check(
          crms.includes(k) &&
            Number.isSafeInteger(b.id) &&
            Number.isSafeInteger(b.rev),
        );
        const p = one(
          "SELECT id,rev,stage FROM prospects WHERE firm=? AND id=?",
          id,
          b.id,
        );
        check(
          p && p.rev === b.rev && !["Booked", "Lost"].includes(p.stage),
          "Lead changed.",
          409,
        );
        lead = p.id;
        if (b.op === "stage") {
          check(["Contacted", "Qualified", "Negotiation"].includes(b.stage));
          crm.act({ op: "stage", lead, rev: p.rev, stage: b.stage });
        } else
          crm.act({
            op: "visit",
            lead,
            project: b.project,
            host: b.host,
            at: b.at,
          });
      } else {
        check(!b.op || b.op === "lead", "Unsupported operation.", 400);
        const data = (!c.fields && adapter(k, b)) || mapLead(b, c);
        const digits = field(
          Number.isSafeInteger(data.phone) ? String(data.phone) : data.phone,
        ).replace(/[\s()+-]/g, "");
        check(
          /^[1-9]\d{6,14}$/.test(digits),
          "Use a phone with country code.",
          400,
        );
        const phone = digits.length === 10 ? "91" + digits : digits;
        if (blocked39((sql, ...a) => one(sql, id, ...a), phone))
          return { suppressed: true };
        const p = one(
          "SELECT id FROM prospects WHERE firm=? AND phone=?",
          id,
          phone,
        );
        lead =
          p?.id ||
          crm.act({
            op: "lead",
            name: field(data.name),
            phone,
            source: k,
            budget: data.budget,
          }).id;
        if (d.rec("case39", lead) || d.rec("delete37", lead + "-" + k))
          return { suppressed: true };
        if (p) d.note(lead, "Repeat enquiry via " + k);
      }
      d.save("bridgeEvent", key, lead, null, { source: k, digest: hash(b) });
      return { accepted: true, lead };
    });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result));
  }
  function invoices(f, d) {
    const rows = all(
      "SELECT c.*,o.plan,o.credits FROM charges c JOIN orders o ON o.ref=c.ref WHERE o.firm=? ORDER BY c.at,c.payment",
      f.id,
    );
    for (const x of rows) {
      const ref = hash([x.provider, x.payment]);
      const original = d.rec("invoice32", ref);
      const q = d.rec("package", x.ref)?.quote;
      const amount = x.amount,
        currency = q?.currency || "INR",
        tax = q && q.total === amount ? q.tax : null;
      const doc = {
        number: "INV-" + f.id + "-" + ref.slice(0, 16),
        customer: f.name,
        order: x.ref,
        provider: x.provider,
        amount,
        tax,
        currency,
        date: x.at,
        item: x.plan || (x.credits ? "AI credits" : "Software and services"),
      };
      if (!original) d.save("invoice32", ref, null, null, doc);
      if (x.refunded && !d.rec("invoice32", "credit-" + ref))
        d.save("invoice32", "credit-" + ref, null, null, {
          ...doc,
          number: "CN-" + f.id + "-" + ref.slice(0, 16),
          amount: -amount,
          tax: tax === null ? null : -tax,
          date: now(),
          reversal: doc.number,
        });
    }
    return d.many("invoice32");
  }
  function paper(x) {
    const money = (n) => x.currency + " " + (n / 100).toFixed(2);
    return {
      pdf: {
        brand: "Pillar | Account billing",
        title: x.reversal ? "Credit note" : "Commercial invoice",
        lines: [
          x.number,
          new Date(x.date).toISOString(),
          "Customer " + x.customer,
          "Order " + x.order,
          x.item,
          x.reversal ? "Reverses " + x.reversal : "Paid via " + x.provider,
          ...(x.tax != null
            ? [
                "Before tax " + money(x.amount - x.tax),
                "Tax per order " + money(x.tax),
              ]
            : []),
          "Total " + money(x.amount),
          "Internal commercial record. Statutory invoice requires finance approval.",
        ],
      },
    };
  }
  function privacy(f, d, b) {
    const id = f.id,
      l = Number(b.lead);
    const p = one(
      "SELECT p.*,i.name FROM prospects p JOIN items i ON i.id=p.id AND p.firm=i.firm WHERE p.firm=? AND p.id=?",
      id,
      l,
    );
    check(p, "Lead unavailable.", 404);
    const rows = (table) =>
      all("SELECT * FROM " + table + " WHERE firm=? AND lead=?", id, l);
    if (b.op === "export") {
      d.note(null, "Lead export #" + l);
      return {
        name: "lead-" + l + ".json",
        mime: "application/json",
        download: Buffer.from(
          JSON.stringify(
            {
              profile: p,
              visits: rows("tours"),
              history: rows("history"),
              consent: rows("audience"),
              sales: rows("deals"),
              messages: all(
                "SELECT r.at,r.role,r.body FROM turns r JOIN threads t ON t.firm=r.firm AND t.id=r.thread WHERE t.firm=? AND t.lead=?",
                id,
                l,
              ),
            },
            null,
            2,
          ),
        ).toString("base64"),
      };
    }
    check(
      !cases(f, d).act({ op: "inspect39", lead: l }, {}).targets.length,
      "Recipients found. Use the reviewed deletion workflow.",
      409,
    );
    check(
      !d.rec("case39", l) &&
        !d.rec("hold39", l)?.active &&
        !d
          .many("delete37")
          .some((x) => x.buyer === l && x.status !== "Confirmed") &&
        b.confirm === "ERASE " + l &&
        p.stage === "Lost" &&
        p.rev === Number(b.rev),
      "Check the Lost lead and its revision.",
      409,
    );
    check(
      ![
        "deals",
        "op_files",
        "journeys",
        "crew_jobs",
        "threads",
        "tours",
        "op_alerts",
      ].some((t) => rows(t).length) &&
        rows("op_records").every((r) =>
          ["importContact", "bridgeEvent", "feedback37", "click38"].includes(
            r.kind,
          ),
        ) &&
        !one("SELECT id FROM units WHERE firm=? AND held=?", id, l),
      "Linked records require manual retention review.",
      409,
    );
    cases(f, d).suppress(l);
    for (const t of ["history", "audience", "ad_events", "first_touch"])
      run("DELETE FROM " + t + " WHERE firm=? AND lead=?", id, l);
    run(
      "DELETE FROM op_records WHERE firm=? AND lead=? AND kind IN ('importContact','feedback37','click38')",
      id,
      l,
    );
    run(
      "UPDATE op_records SET lead=NULL WHERE firm=? AND lead=? AND kind='bridgeEvent'",
      id,
      l,
    );
    run("UPDATE items SET name=? WHERE firm=? AND id=?", "Erased #" + l, id, l);
    run(
      "UPDATE prospects SET phone=NULL,budget=0,broker=NULL,follow=NULL,source='Erased',rev=rev+1 WHERE firm=? AND id=?",
      id,
      l,
    );
    d.note(null, "Lost lead personal fields removed #" + l);
    return {};
  }

  function act(f, u, b) {
    const d = ctx(f, u),
      id = f.id,
      k = b.key;
    if (["inspect39", "hold39", "case39"].includes(b.op))
      return cases(f, d).act(b, u);
    const names = [
      ...inbound37,
      "financeops",
      "erasure",
      "conversions",
      ...portals,
      ...crms,
      "books",
      "billingmail",
      "custom",
      "calendar",
      "pillar",
    ];
    if (b.op === "state") {
      const inbox = options.inboxFor(id);
      const recipients = new Map();
      for (const r of d.many("bridgeJob")) {
        if (
          !/^lead-\d+$/.test(r.entity) ||
          ![...crms, "custom"].includes(r.key)
        )
          continue;
        const lead = Number(r.entity.slice(5));
        if (!recipients.has(lead)) recipients.set(lead, new Set());
        recipients.get(lead).add(r.key);
      }
      const days = d.rec("privacy32", "policy")?.days || 0;
      const reviews =
        days && permits(f, "native_lite_crm", "lead_aggregator", "service_ads")
          ? all(
              "SELECT p.id FROM prospects p JOIN items i ON i.id=p.id AND i.firm=p.firm WHERE p.firm=? AND p.stage='Lost' AND p.phone IS NOT NULL AND i.created<=? AND NOT EXISTS(SELECT 1 FROM history h WHERE h.firm=p.firm AND h.lead=p.id AND h.at>?) ORDER BY p.id LIMIT 100",
              id,
              now() - days * day,
              now() - days * day,
            )
          : [];
      return {
        access,
        reviews,
        cases: d.many("case39"),
        holds: d.many("hold39").filter((x) => x.active),
        recipients: [...recipients].map(([lead, keys]) => ({
          lead,
          keys: [...keys],
        })),
        team: all(
          "SELECT m.user,u.email FROM members m JOIN users u ON u.id=m.user WHERE m.firm=? AND m.role='Member'",
          id,
        ).map((x) => ({ ...x, access: role(id, x.user) })),
        inbox: inbox?.number
          ? {
              suffix: String(inbox.number).slice(-4),
              path: options.wa?.firm === id ? "/whatsapp" : "/whatsapp/" + id,
              send: inbox.send === true,
            }
          : null,
        linked:
          d.rec("partnerRequest", "link")?.used === true &&
          !!one(
            "SELECT linked FROM partner_links WHERE provider=? AND user=?",
            "ThePropertyPillar",
            u.id,
          ),
        connectors: names.map((key) => {
          const c = config(id, key),
            r = d.rec("connector", key);
          return {
            key,
            ready: !!c,
            eligible: allowed(f, key),
            active: !!enabled(f, d, key),
            configured: !!r?.enabled,
            host: c?.url
              ? new URL(c.url).hostname
              : key === "calendar"
                ? c?.calendarId
                : null,
            binding: fingerprint(key, c),
          };
        }),
        events: d
          .many("bridgeEvent")
          .slice(-20)
          .reverse()
          .map(({ source, at, lead }) => ({ source, at, lead })),
        jobs: d
          .many("bridgeJob")
          .sort((a, b) => b.updated - a.updated)
          .slice(0, 80)
          .map(({ ref, key, status, entity, updated }) => ({
            ref,
            key,
            status,
            entity,
            updated,
          })),
        requests: d.many("finance37").map((x) => ({
          number: x.number,
          type: x.type,
          status:
            x.status === "Pending" && now() - x.at > 900000
              ? "Review"
              : x.status,
          receipt: x.receipt,
        })),
        invoices: invoices(f, d).reverse().slice(0, 100),
        retention: d.rec("privacy32", "policy")?.days || 0,
      };
    }
    if (b.op === "access") {
      const uid = Number(b.user);
      check(
        access.includes(b.role) &&
          one(
            "SELECT user FROM members WHERE firm=? AND user=? AND role='Member'",
            id,
            uid,
          ),
      );
      if (role(id, uid) !== b.role) detach(id, uid);
      d.save(rolesKey, uid, null, null, { role: b.role }, true);
      d.note(null, "Access #" + uid + " · " + b.role);
      return {};
    }
    if (b.op === "toggle") {
      check(k !== "calendar" || !calendarSetup.managed(id), "Use the Google Calendar setup controls for this connection.", 409);
      if (k === "pillar") revoke(id);
      check(names.includes(k));
      const c = config(id, k),
        on = b.confirm === "ENABLE";
      check(
        b.confirm === "STOP" ||
          (on && allowed(f, k) && c && b.binding === fingerprint(k, c)),
        "Check the private destination and subscription.",
        409,
      );
      d.save(
        "connector",
        k,
        null,
        null,
        { binding: fingerprint(k, c), enabled: on, actor: u.id, since: now() },
        true,
      );
      d.note(null, k + (on ? " integration enabled" : " integration paused"));
      return {};
    }
    if (b.op === "submitfinance") {
      const ref = field(b.ref, 100),
        doc = d.rec("invoice32", ref),
        type = b.type;
      const c = enabled(f, d, "financeops");
      check(
        c &&
          doc &&
          ["refund", "issue"].includes(type) &&
          b.confirm === type.toUpperCase() + " " + doc.number,
      );
      if (type === "issue") check(d.rec("gst33", ref) && !d.rec("taxack", ref));
      else check(doc.amount > 0 && !d.rec("invoice32", "credit-" + ref));
      d.save("finance37", type + "-" + ref, null, null, {
        type,
        invoice: ref,
        number: doc.number,
        binding: fingerprint("financeops", c),
        status: "Pending",
        actor: u.id,
      });
      d.note(null, "Finance request " + type + " " + doc.number);
      return {};
    }
    if (b.op === "partner") {
      check(
        enabled(f, d, "pillar") &&
          b.confirm === "LINK" &&
          !one(
            "SELECT user FROM partner_links WHERE provider=? AND user=?",
            "ThePropertyPillar",
            u.id,
          ),
      );
      const code = randomUUID();
      d.save(
        "partnerRequest",
        "link",
        null,
        null,
        {
          actor: u.id,
          sso: b.sso === "yes" && settings[id]?.pillar?.sso === true,
          trial: options.trialDays > 0 && b.trial === "yes",
          expires: now() + 300000,
          used: false,
          proof: hash(code),
        },
        true,
      );
      return { linkCode: code };
    }
    if (b.op === "unlink") {
      revoke(id);
      run(
        "DELETE FROM op_records WHERE firm=? AND kind='sso37' AND ref=?",
        id,
        String(u.id),
      );
      check(b.confirm === "UNLINK");
      run(
        "DELETE FROM partner_links WHERE provider=? AND user=?",
        "ThePropertyPillar",
        u.id,
      );
      d.save("partnerRequest", "link", null, null, { used: true }, true);
      d.note(null, "ThePropertyPillar account unlinked");
      return {};
    }
    if (b.op === "invoice") {
      const x = d.rec("invoice32", field(b.ref, 100));
      check(x);
      return paper(x);
    }
    if (["erase", "export"].includes(b.op)) {
      check(permits(f, "native_lite_crm", "lead_aggregator", "service_ads"));
      return privacy(f, d, b);
    }
    if (b.op === "retention") {
      const days = Number(b.days);
      check([0, 30, 90, 180, 365].includes(days) && b.confirm === "SAVE");
      d.save("privacy32", "policy", null, null, { days }, true);
      d.note(null, "Lost lead retention review · " + days + " days");
      return {};
    }
    if (b.op === "retry") {
      const job = d.rec("bridgeJob", field(b.ref));
      check(
        job?.status === "Review" &&
          b.confirm === "RETRY" &&
          enabled(f, d, job.key),
      );
      d.update("bridgeJob", job, { status: "Retry", updated: now() });
      d.note(null, "Retry authorized · " + job.entity);
      return {};
    }
    check(false);
  }
  function snapshots(f, d, key) {
    const id = f.id;
    if (key === "financeops")
      return d
        .many("finance37")
        .filter(
          (x) =>
            x.status === "Pending" &&
            x.binding === fingerprint(key, config(id, key)) &&
            now() - x.at <= 900000 &&
            d.rec("connector", key).actor === x.actor &&
            (x.type === "issue"
              ? !d.rec("taxack", x.invoice)
              : !d.rec("invoice32", "credit-" + x.invoice)),
        )
        .map((x) => {
          const doc = d.rec("invoice32", x.invoice);
          return [
            x.ref,
            {
              operation: x.type,
              ref: x.invoice,
              order: doc.order,
              amount: doc.amount,
              currency: doc.currency,
              provider: doc.provider,
              document:
                x.type === "issue" ? d.rec("gst33", x.invoice) : undefined,
            },
          ];
        });
    if (key === "erasure")
      return d
        .many("delete37")
        .filter((x) => x.status === "Pending" && cases(f, d).canDispatch(x))
        .map((x) => [
          "erase-" + x.ref,
          {
            lead: x.buyer,
            provider: x.provider,
            operation: "erase",
            ...(x.managed ? { caseId: d.rec("case39", x.buyer).caseId } : {}),
          },
        ]);
    if (key === "conversions") {
      if (!permits(f, "inventory_clp")) return [];
      const grants = new Map(
        d
          .many("feedback37")
          .filter((x) => x.active)
          .map((x) => [x.lead, x.since]),
      );
      return all(
        "SELECT d.id,d.lead,d.price,d.created,d.closed,p.source FROM deals d JOIN prospects p ON p.id=d.lead AND p.firm=d.firm WHERE d.firm=?",
        id,
      )
        .filter((x) => grants.has(x.lead) && x.created >= grants.get(x.lead))
        .map((x) => [
          "booking-" + x.id,
          {
            ...x,
            attribution: one(
              "SELECT network,external,campaign FROM ad_events WHERE firm=? AND lead=? AND at<=? ORDER BY at DESC,id DESC LIMIT 1",
              id,
              x.lead,
              x.created,
            ),
            clickId: JSON.parse(
              one(
                "SELECT r.body FROM op_records r JOIN ad_events a ON a.firm=r.firm AND a.lead=r.lead AND a.external=r.ref WHERE r.kind='click38' AND a.network='Google' AND a.id=(SELECT id FROM ad_events WHERE firm=? AND lead=? AND at<=? ORDER BY at DESC,id DESC LIMIT 1)",
                id,
                x.lead,
                x.created,
              )?.body || "{}",
            ).clickId,
            priceMinor: x.price,
            price: undefined,
            event: x.closed ? "cancelled" : "booked",
            currency: "INR",
          },
        ]);
    }
    if (key === "billingmail") {
      const route = d.rec("connector", key);
      return d
        .many("invoice32")
        .filter((x) => x.date >= route.since)
        .map((x) => ["invoice-" + x.number, x]);
    }
    if (key === "books")
      return [
        ...d.many("invoice32").map((x) => ["invoice-" + x.number, x]),
        ...all(
          "SELECT id,deal,amount,reference,method,created FROM receipts WHERE firm=? ORDER BY id",
          id,
        ).map((r) => ["receipt-" + r.id, { ...r, currency: "INR" }]),
      ];
    const tours = all(
      "SELECT id,lead,project,at,status FROM tours WHERE firm=? ORDER BY id",
      id,
    );
    if (key === "calendar")
      return tours
        .filter((x) => !d.rec("delete37", x.lead + "-calendar"))
        .filter((x) => !calendarSetup.managed(id) || calendarSetup.included(id, x))
        .map((x) => [
          "visit-" + x.id,
          { id: x.id, project: x.project, at: x.at, status: x.status },
        ]);
    const excluded = new Set(
      d
        .many("delete37")
        .filter((x) => x.provider === key)
        .map((x) => x.buyer),
    );
    const leads = all(
      "SELECT p.id,p.rev,p.stage,p.phone,p.source,p.budget,i.name FROM prospects p JOIN items i ON i.id=p.id AND i.firm=p.firm WHERE p.firm=? ORDER BY p.id",
      id,
    );
    return [
      ...leads
        .filter((x) => !excluded.has(x.id))
        .map((x) => [
          "lead-" + x.id,
          x.source === "Erased"
            ? { id: x.id, erased: true }
            : key === "custom"
              ? { id: x.id, stage: x.stage, rev: x.rev }
              : x,
        ]),
      ...tours
        .filter((x) => !excluded.has(x.lead))
        .map((x) => ["visit-" + x.id, x]),
    ];
  }
  const transport = options.transport || fetch;
  const googleClients = new WeakMap();
  async function googleToken(c) {
    if (c.token) return c.token;
    let client = googleClients.get(c);
    if (!client) {
      client = new OAuth2Client(c.clientId, c.clientSecret);
      client.setCredentials({ refresh_token: c.refreshToken });
      googleClients.set(c, client);
    }
    const result = await client.getAccessToken();
    check(result.token);
    return result.token;
  }
  async function calendar(c, f, item, job, pull = false) {
    if (c.managed) return managedCalendar(c, f, item, job);
    const uid = hash([c.calendarId, f.id, job.entity]);
    const url =
      "https://www.googleapis.com/calendar/v3/calendars/" +
      encodeURIComponent(c.calendarId) +
      "/events";
    const headers = {
      Authorization: "Bearer " + (await googleToken(c)),
      "Content-Type": "application/json",
    };
    const request = (path, method, body, extra = {}) =>
      transport(path, {
        method,
        headers: { ...headers, ...extra },
        body: body && JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
    if (pull) {
      const r = await request(url + "/" + uid, "GET", undefined, {
        "If-None-Match": job.etag,
      });
      if (r.status === 304) return {};
      check(r.ok);
      const v = await r.json();
      check(
        v.id === uid &&
          v.etag &&
          v.status === "confirmed" &&
          v.visibility === "private" &&
          !v.attendees?.length &&
          !v.recurrence,
      );
      const at = Date.parse(v.start?.dateTime);
      check(
        Number.isSafeInteger(at) &&
          Date.parse(v.end?.dateTime) - at === 3600000,
      );
      return tx(() => {
        const current = firm(f.id);
        check(current && enabled(current, ctx(current), "calendar") === c);
        const tour = one(
          "SELECT * FROM tours WHERE firm=? AND id=?",
          f.id,
          item.id,
        );
        check(
          tour &&
            tour.status === "Scheduled" &&
            tour.at === item.at &&
            tour.project === item.project,
        );
        if (at !== item.at) {
          const team = all(
            "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
            f.id,
            current.seats,
          );
          erp.workspace(f.id, { id: null }, true, team, current).act({
            op: "visit",
            lead: tour.lead,
            tour: item.id,
            host: tour.host,
            project: item.project,
            at,
          });
        }
        return { etag: v.etag, version: hash({ ...item, at }) };
      });
    }
    if (item.status !== "Scheduled") {
      if (!job.remote) return { remote: false };
      const r = await request(url + "/" + uid, "DELETE", undefined, {
        "If-Match": job.etag,
      });
      check(r.ok || r.status === 404 || r.status === 410);
      return { remote: false };
    }
    const event = {
      id: uid,
      summary: "Site visit " + item.id + " · project " + item.project,
      visibility: "private",
      start: { dateTime: new Date(item.at).toISOString() },
      end: { dateTime: new Date(item.at + 3600000).toISOString() },
    };
    const r = job.remote
      ? await request(url + "/" + uid, "PUT", event, { "If-Match": job.etag })
      : await request(url, "POST", event);
    check(r.ok);
    const v = await r.json();
    check(v.id === uid && v.etag);
    return { remote: true, etag: v.etag };
  }
  async function managedCalendar(c, f, item, job) {
    const check = (ok, message, status = 409) => {
      if (!ok) throw Object.assign(Error(message), { status, calendarSafe: true });
    };
    // Keep the existing deterministic visit mapping. Never choose a second ID
    // after a timeout or conflict; retries reconcile this exact Google event.
    const uid = hash([c.calendarId, f.id, job.entity]);
    const base = "https://www.googleapis.com/calendar/v3/calendars/" + encodeURIComponent(c.calendarId) + "/events";
    const assertCurrent = () => {
      const current = firm(f.id), cfg = current && enabled(current, ctx(current), "calendar");
      check(cfg?.managed && cfg.revision === c.revision, "Sync paused or connection changed.", 409);
      const visit = one("SELECT id,project,at,status FROM tours WHERE firm=? AND id=?", f.id, item.id);
      check(visit && hash(visit) === hash(item), "Visit changed. Retry to sync the current details.", 409);
      check(!ctx(current).rec("delete37", one("SELECT lead FROM tours WHERE firm=? AND id=?", f.id, item.id)?.lead + "-calendar"), "This visit is excluded by its privacy settings.", 409);
    };
    assertCurrent();
    const token = await googleToken(c);
    const request = async (path, method = "GET", body, etag) => {
      assertCurrent();
      return transport(path, { method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...(etag ? { "If-Match": etag } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error", signal: AbortSignal.timeout(8000) });
    };
    const eventURL = base + "/" + uid;
    const owned = value => value.id === uid && value.extendedProperties?.private?.pillarWorkspace === String(f.id) && value.extendedProperties?.private?.pillarVisit === String(item.id) && !value.attendees?.length && !value.recurrence && value.etag;
    let response = await request(eventURL + "?fields=id,etag,status,attendees,recurrence,extendedProperties");
    let remote = null;
    if (response.ok) {
      remote = await response.json();
      if (item.status !== "Scheduled" && remote.id === uid && remote.status === "cancelled") return { remote: false };
      check(owned(remote), "An event conflict needs review. Pillar did not change the existing event.", 409);
    } else check([404, 410].includes(response.status), "Calendar access failed. Check the connection, then retry sync.", 502);
    if (item.status !== "Scheduled") {
      if (!remote || remote.status === "cancelled") return { remote: false };
      response = await request(eventURL + "?sendUpdates=none", "DELETE", undefined, remote.etag);
      check(response.ok || [404, 410].includes(response.status), "Cancellation conflicted with a Google change. Retry sync.", 409);
      return { remote: false };
    }
    check(remote?.status !== "cancelled", "This Google event was deleted outside Pillar. Review it before reconnecting this visit.", 409);
    const event = { id: uid, summary: "Site visit " + item.id + " · project " + item.project, visibility: "private",
      start: { dateTime: new Date(item.at).toISOString() }, end: { dateTime: new Date(item.at + 3600000).toISOString() },
      reminders: { useDefault: false }, guestsCanInviteOthers: false, guestsCanSeeOtherGuests: false,
      extendedProperties: { private: { pillarWorkspace: String(f.id), pillarVisit: String(item.id) } } };
    response = remote
      ? await request(eventURL + "?sendUpdates=none", "PUT", event, remote.etag)
      : await request(base + "?sendUpdates=none", "POST", event);
    if (!remote && response.status === 409) {
      // An earlier ambiguous create may already have succeeded.
      const found = await request(eventURL);
      check(found.ok, "Event creation is uncertain. Retry sync to reconcile it.", 409);
      remote = await found.json();
      check(owned(remote) && remote.status !== "cancelled", "An event conflict needs review. No duplicate event was created.", 409);
      response = await request(eventURL + "?sendUpdates=none", "PUT", event, remote.etag);
    }
    check(response.ok, "Google did not confirm the update. Check connection and retry sync; Pillar will reuse the same event.", 502);
    const result = await response.json();
    check(result.id === uid && result.etag, "Update outcome uncertain. Retry sync to reconcile it.", 502);
    return { remote: true, etag: result.etag, error: "" };
  }
  async function send(f, d, k, c, job, value) {
    if (k === "calendar") return calendar(c, f, value, job);
    const event = hash([
      f.id,
      k,
      job.ref,
      job.entity,
      job.version,
      job.sequence,
    ]);
    const payload = { event, workspace: f.id, entity: job.entity, data: value };
    if ((k === "books" || k === "billingmail") && value.number)
      payload.document = await deliverable(paper(value));
    if (k === "billingmail") {
      const owner = one(
        "SELECT u.email FROM users u JOIN members m ON u.id=m.user WHERE m.firm=? AND m.role='Owner'",
        f.id,
      );
      check(owner);
      payload.recipient = owner.email;
    }
    const current = firm(f.id);
    check(current && enabled(current, d, k) === c);
    const body = JSON.stringify(payload),
      ts = String(now());
    const r = await (c.phase3 ? options.integrationRelayTransport : transport)(c.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        "content-type": "application/json",
        "x-pillar-time": ts,
        "x-pillar-signature": mac(
          c.secret,
          ts + "\n" + new URL(c.url).pathname + "\n" + body,
        ),
        "idempotency-key": event,
      },
      body,
    });
    check(r.ok);
    if (c.phase3 && k === "custom") {
      const ack = await r.json();
      check(ack.event === event && ack.workspace === f.id && ack.status === "accepted" &&
        typeof ack.receipt === "string" && ack.receipt.length > 0 && ack.receipt.length <= 120 &&
        equal40(ack.proof, mac(c.secret, "relay-response\n" + f.id + "\n" + event + "\n" + ack.receipt)),
        "Relay acknowledgement requires review.", 409);
      return { receipt: ack.receipt };
    }
    if (["financeops", "erasure", "conversions"].includes(k)) {
      const ack = await r.json();
      if (k === "erasure" && ack.event === event && ack.status === "pending")
        return { waiting: true };
      check(
        ack.event === event &&
          ack.status ===
            (k === "erasure"
              ? value.caseId
                ? "purged"
                : "erased"
              : "accepted"),
      );
      const receipt = field(ack.receipt, 120);
      if (k === "erasure" && value.caseId) {
        check(
          equal40(ack.proof, proof40(c.secret, f.id, event, value, receipt)) &&
            d.rec("case39", value.lead)?.caseId === value.caseId &&
            cases(f, d).canDispatch(d.rec("delete37", job.entity.slice(6))),
        );
      }
      if (k === "financeops")
        tx(() =>
          d.update("finance37", d.rec("finance37", job.entity), {
            status: "Submitted",
            receipt,
          }),
        );
      if (k === "erasure")
        tx(() =>
          d.update("delete37", d.rec("delete37", job.entity.slice(6)), {
            status: "Confirmed",
            verifiedCase: value.caseId || null,
            receipt,
          }),
        );
      return { receipt };
    }
    return {};
  }
  let busy = false;
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      for (const { id } of all(
        "SELECT id FROM firms WHERE paused=0 AND (id IN (SELECT firm FROM op_records WHERE kind IN ('connector','case39')) OR id IN (SELECT o.firm FROM orders o JOIN charges c ON c.ref=o.ref)) ORDER BY id",
      )) {
        const f = firm(id),
          d = ctx(f);
        if (!f || f.paused) continue;
        if (
          one(
            "SELECT c.ref FROM charges c JOIN orders o ON c.ref=o.ref WHERE o.firm=? LIMIT 1",
            id,
          )
        )
          tx(() => invoices(f, d));
        if (d.many("case39").length) tx(() => cases(f, d).tick());
        for (const key of destinations) {
          if (!settings[id]?.[key] && !(key === "calendar" && calendarSetup.managed(id)) && !options.integrationConfig?.(id,key)) continue;
          const c = enabled(f, d, key);
          if (!c) continue;
          if (!options.origin && !options.transport && !c.managed && !c.phase3) continue;
          const binding = fingerprint(key, c);
          const jobs = new Map(d.many("bridgeJob").map((x) => [x.ref, x]));
          let pull = null,
            outbound = false;
          for (const [entity, value] of snapshots(f, d, key)) {
            const ref = hash([key, binding, entity]),
              prev = jobs.get(ref),
              version = hash(value);
            if (
              key === "calendar" &&
              c.pull === true &&
              prev?.status === "Accepted" &&
              prev.remote &&
              prev.version === version &&
              value.status === "Scheduled" &&
              value.at > now() &&
              prev.updated <= now() - 300000 &&
              (!pull || prev.updated < pull.job.updated)
            )
              pull = { job: prev, value };
            if (prev?.status === "Sending") {
              if (prev.updated < now() - 300000)
                tx(() =>
                  d.update("bridgeJob", prev, {
                    status: "Review",
                    updated: now(),
                  }),
                );
              continue;
            }
            if (
              (prev?.status === "Waiting" && prev.updated > now() - 300000) ||
              prev?.status === "Review" ||
              (prev?.status === "Accepted" && prev.version === version)
            )
              continue;
            if (!enabled(firm(id), d, key)) break;
            const job = tx(() =>
              d.save(
                "bridgeJob",
                ref,
                null,
                null,
                {
                  key,
                  entity,
                  version,
                  remote: !!prev?.remote,
                  etag: prev?.etag,
                  sequence:
                    (prev?.sequence || 0) + (prev?.version === version ? 0 : 1),
                  updated: now(),
                  status: "Sending",
                },
                true,
              ),
            );
            outbound = true;
            let result;
            try {
              result = await send(f, d, key, c, job, value);
            } catch (error) {
              if (c.managed) result = { failed: true, error: error.calendarSafe ? error.message : "Google did not confirm sync. Check the connection and retry this visit safely." };
            }
            tx(() =>
              d.update("bridgeJob", job, {
                ...result,
                status: result?.failed ? "Review" : result?.waiting
                  ? "Waiting"
                  : result
                    ? "Accepted"
                    : "Review",
                updated: now(),
              }),
            );
            break;
          }
          if (!outbound && pull) {
            let result;
            try {
              result = await calendar(c, f, pull.value, pull.job, true);
            } catch {}
            tx(() =>
              d.update("bridgeJob", pull.job, {
                ...result,
                status: result ? "Accepted" : "Review",
                updated: now(),
              }),
            );
          }
        }
      }
    } finally {
      busy = false;
    }
  }
  function redeem(u, b, consume) {
    const memberships = all(
      "SELECT firm,role FROM members WHERE user=?",
      u.id,
    ).filter((m) => String(m.firm) === String(b.grant).split(".")[0]);
    check(
      memberships.length === 1 && memberships[0].role === "Owner",
      "Partner sign-in unavailable.",
      401,
    );
    const f = firm(memberships[0].firm),
      d = ctx(f),
      link = d.rec("partnerRequest", "link"),
      ticket = d.rec("sso37", u.id),
      partner = one(
        "SELECT subject FROM partner_links WHERE provider=? AND user=?",
        "ThePropertyPillar",
        u.id,
      );
    check(
      enabled(f, d, "pillar")?.sso === true &&
        link?.sso &&
        link.used &&
        link.actor === u.id &&
        partner &&
        ticket?.expires > now() &&
        ticket.subject === hash(partner.subject) &&
        typeof b.grant === "string" &&
        ticket.proof === hash(b.grant),
      "Invalid or expired sign-in.",
      401,
    );
    if (consume) {
      d.update("sso37", ticket, { proof: "", expires: 0 });
      d.note(null, "Partner login with authenticator");
    }
    return f.id;
  }
  function revoke(id) {
    run(
      "DELETE FROM sessions WHERE hash IN (SELECT ref FROM op_records WHERE firm=? AND kind='portalSession38')",
      id,
    );
    run(
      "DELETE FROM op_records WHERE firm=? AND kind IN ('portalSession38','sso37')",
      id,
    );
  }
  function activeSession(f, u) {
    if (!f) return false;
    const d = ctx(f),
      link = d.rec("partnerRequest", "link");
    return (
      link?.actor === u.id &&
      link.used &&
      link.sso &&
      enabled(f, d, "pillar")?.sso === true &&
      !!one(
        "SELECT user FROM partner_links WHERE provider=? AND user=?",
        "ThePropertyPillar",
        u.id,
      )
    );
  }
  return { act, role, clear, receive, tick, redeem, activeSession,
    calendarAct: calendarSetup.act, calendarCallback: calendarSetup.callback };
}
