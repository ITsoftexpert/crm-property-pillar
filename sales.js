import { permits } from "./monetization.js";
const hour = 3600000,
  day = 24 * hour,
  IST = 5.5 * hour;
const stamp = (t) =>
  new Date(t).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }) + " IST";
const inr = (p) => "₹" + (p / 100).toLocaleString("en-IN");
const month = (t) => new Date(t + IST).toISOString().slice(0, 7);
const normalize = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
const terms = (s) =>
  normalize(s)
    .split(/[^\p{L}\p{M}0-9]+/u)
    .filter(
      (w) =>
        w.length >= 3 &&
        ![
          "the",
          "what",
          "for",
          "kya",
          "hai",
          "and",
          "are",
          "you",
          "with",
          "project",
          "can",
          "please",
          "this",
          "about",
          "details",
        ].includes(w),
    );
function budget(t) {
  const m = t
    .replaceAll(",", "")
    .match(
      /(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lakh|lac|l|k|करोड़|लाख)(?![a-z])/i,
    );
  const n = m
    ? Number(m[1]) *
      (/^(cr|कर)/i.test(m[2]) ? 1e7 : /^k$/i.test(m[2]) ? 1e3 : 1e5)
    : Number(
        t.replaceAll(",", "").match(/(?:₹|rs\.?|budget)\s*(\d{5,10})/i)?.[1],
      );
  return n > 0 && n < 1e11 ? Math.round(n * 100) : 0;
}
export function sales({
  buyerLink,
  qualify,
  allowed = () => true,
  revokeVoice,
  pay,
  db,
  run,
  all,
  one,
  check,
  field,
  now,
  audit,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY,firm INTEGER,project INTEGER,name TEXT,body TEXT,approved INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS threads(id INTEGER PRIMARY KEY,firm INTEGER,lead INTEGER,channel TEXT,mode TEXT DEFAULT 'Auto',score INTEGER DEFAULT 0,profile TEXT DEFAULT '{}',received INTEGER,due INTEGER,consent INTEGER DEFAULT 0,UNIQUE(firm,lead,channel));
 CREATE TABLE IF NOT EXISTS turns(id INTEGER PRIMARY KEY,firm INTEGER,thread INTEGER,role TEXT,body TEXT,at INTEGER,origin TEXT,external TEXT,delivery TEXT,UNIQUE(firm,external));
 CREATE TABLE IF NOT EXISTS meter(firm INTEGER,period TEXT,used INTEGER,PRIMARY KEY(firm,period));
 CREATE INDEX IF NOT EXISTS turnByThread ON turns(firm,thread,id);
 CREATE INDEX IF NOT EXISTS nextMessage ON threads(due);
 `);
  const usage = (f) =>
    one("SELECT used FROM meter WHERE firm=? AND period=?", f, month(now()))
      ?.used || 0;
  function debit(f, limit) {
    if (usage(f) >= limit) return pay.spend(f);
    run(
      "INSERT INTO meter VALUES(?,?,1) ON CONFLICT(firm,period) DO UPDATE SET used=used+1",
      f,
      month(now()),
    );
    return true;
  }
  function turn(t, role, body, origin = "", ext = null) {
    const delivery =
      t.channel === "WhatsApp" && role !== "Buyer" && role !== "System"
        ? "Pending"
        : "Local";
    return run(
      "INSERT INTO turns(firm,thread,role,body,at,origin,external,delivery) VALUES(?,?,?,?,?,?,?,?)",
      t.firm,
      t.id,
      role,
      body,
      now(),
      origin,
      ext,
      delivery,
    ).lastInsertRowid;
  }
  function tick() {
    for (const t of all(
      `SELECT t.*,p.stage,a.credits,f.paused,f.plan FROM threads t JOIN prospects p ON p.id=t.lead AND p.firm=t.firm JOIN firms f ON f.id=t.firm JOIN plans a ON a.name=f.plan WHERE t.due IS NOT NULL`,
    )) {
      const cancel =
        !allowed(t.firm) ||
        t.paused ||
        t.mode !== "Auto" ||
        !t.consent ||
        ["Lost", "Booked"].includes(t.stage) ||
        now() - t.received >= 23 * hour ||
        (t.channel === "WhatsApp" && t.plan === "Free") ||
        one(
          "SELECT id FROM tours WHERE firm=? AND lead=? AND status='Scheduled'",
          t.firm,
          t.lead,
        );
      if (!cancel && t.due > now()) continue;
      run("UPDATE threads SET due=NULL WHERE id=?", t.id);
      if (cancel || !debit(t.firm, t.credits)) continue;
      const p = JSON.parse(t.profile);
      const text =
        t.score >= 65
          ? "Would you like me to check a fresh site visit slot?"
          : p.budget
            ? "Would you like an updated shortlist within " +
              inr(p.budget) +
              "?"
            : "What budget should I use for your shortlist?";
      turn(t, "Follow-up", text + " Reply STOP to opt out.", "Scheduled");
      audit(t.firm, null, "Follow-up created · lead #" + t.lead);
    }
  }
  function workspace(f, u, owner, team, crm) {
    const id = f.id;
    const get = (q, ...v) => one(q, id, ...v),
      list = (q, ...v) => all(q, id, ...v);
    const log = (msg) => audit(id, u.id, msg);
    const project = (k) =>
      !Number.isSafeInteger(Number(k))
        ? null
        : get(
            "SELECT * FROM items WHERE firm=? AND kind='projects' AND id=?",
            Number(k),
          );
    const lead = (k) =>
      get("SELECT * FROM prospects WHERE firm=? AND id=?", Number(k));
    function state() {
      return {
        used: usage(id),
        wallet: pay.balance(id),
        threads: list(
          "SELECT t.* FROM threads t JOIN prospects p ON t.lead=p.id AND t.firm=p.firm WHERE t.firm=? AND (? OR p.agent=?) ORDER BY t.received DESC",
          Number(owner),
          u.id,
        ),
        turns: list(
          "SELECT r.* FROM turns r JOIN threads t ON r.thread=t.id AND r.firm=t.firm JOIN prospects p ON t.lead=p.id AND t.firm=p.firm WHERE t.firm=? AND (? OR p.agent=?) ORDER BY r.id DESC LIMIT 500",
          Number(owner),
          u.id,
        ).reverse(),
        docs: owner
          ? list(
              "SELECT id,name,project,approved FROM library WHERE firm=? ORDER BY id DESC",
            )
          : [],
      };
    }
    function act(
      b,
      model = {},
      external = null,
      sourceChannel = "WhatsApp",
      lang,
    ) {
      if (
        b.op === "document" ||
        b.op === "publish" ||
        b.op === "read" ||
        b.op === "delete"
      ) {
        check(owner);
        if (b.op === "document") {
          const pr = project(b.project);
          check(pr);
          const key = run(
            "INSERT INTO library(firm,project,name,body) VALUES(?,?,?,?)",
            id,
            pr.id,
            field(b.name, 160),
            field(b.body, 60000),
          ).lastInsertRowid;
          log("Knowledge draft #" + key);
          return { id: key };
        }
        const doc = get(
          "SELECT * FROM library WHERE firm=? AND id=?",
          Number(b.doc),
        );
        check(doc);
        if (b.op === "read") return doc;
        if (b.op === "delete")
          run("DELETE FROM library WHERE firm=? AND id=?", id, doc.id);
        else
          run(
            "UPDATE library SET approved=?,body=? WHERE firm=? AND id=?",
            b.approved === true ? 1 : 0,
            field(b.body, 60000),
            id,
            doc.id,
          );
        log("Knowledge " + b.op + " #" + doc.id);
        return {};
      }
      if (b.op === "new") {
        const phone = field(b.phone).replace(/[()+\s-]/g, "");
        const ph = phone.length === 10 ? "91" + phone : phone;
        check(/^\d{7,15}$/.test(ph), "Enter valid phone digits.", 400);
        const key =
          get("SELECT id FROM prospects WHERE firm=? AND phone=?", ph)?.id ||
          crm.act({
            op: "lead",
            phone: ph,
            name: field(b.name),
            source: external ? "WhatsApp" : "Sales lab",
          }).id;
        check(owner || external || lead(key)?.agent === u.id);
        const channel = external ? sourceChannel : "Pilot";
        if (!external)
          check(
            !get(
              "SELECT id FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp'",
              key,
            ),
            "Use a different test number.",
            409,
          );
        run(
          "INSERT OR IGNORE INTO threads(firm,lead,channel,received) VALUES(?,?,?,?)",
          id,
          key,
          channel,
          now(),
        );
        const t = get(
          "SELECT id FROM threads WHERE firm=? AND lead=? AND channel=?",
          key,
          channel,
        );
        if (!external) return t;
        b.thread = t.id;
        b.op = "message";
      }
      const t = get(
        "SELECT * FROM threads WHERE firm=? AND id=?",
        Number(b.thread),
      );
      check(t);
      const l = lead(t.lead);
      check(l && (owner || external || l.agent === u.id));
      if (t.channel === "Pilot")
        check(
          !get(
            "SELECT id FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp'",
            l.id,
          ),
          "This buyer is now managed through WhatsApp.",
          409,
        );
      if (b.op === "mode") {
        check(["Auto", "Human"].includes(b.mode) && t.mode !== "Stopped");
        const state = JSON.parse(t.profile);
        delete state.offer;
        run(
          "UPDATE threads SET mode=?,due=NULL,profile=? WHERE id=?",
          b.mode,
          JSON.stringify(state),
          t.id,
        );
        run(
          "UPDATE turns SET delivery='Suppressed' WHERE thread=? AND delivery='Pending'",
          t.id,
        );
        log(b.mode + " control · lead #" + l.id);
        return {};
      }
      if (b.op === "staff") {
        check(t.mode === "Human");
        turn(t, "Staff", field(b.text, 2000), "Manual");
        return {};
      }
      check(b.op === "message" && (external || t.channel === "Pilot"));
      if (
        external &&
        get("SELECT id FROM turns WHERE firm=? AND external=?", external)
      )
        return { duplicate: true };
      const text = field(b.text, 2000),
        z = normalize(text),
        p = JSON.parse(t.profile),
        time = now();
      if (external && b.geminiManaged && Number.isSafeInteger(b.providerTimestamp)) p.whatsappInbound = {providerAt:b.providerTimestamp,message:external};
      turn(t, "Buyer", text, b.voice ? "Voice" : "Text", external);
      run(
        "UPDATE turns SET delivery='Suppressed' WHERE thread=? AND delivery='Pending'",
        t.id,
      );
      run("UPDATE threads SET received=?,due=NULL WHERE id=?", time, t.id);
      const stop =
        /\b(stop|unsubscribe|opt out|do not contact|dont message|do not message|don.t message|not interested|interest nahi|do not call|don.t call|band karo)\b|बंद करो/i.test(
          z,
        );
      const start =
        !b.voice && /^(start|subscribe|yes follow up|follow up)$/i.test(z);
      const human =
        /\b(human|agent|salesperson|call me|insaan|manager)\b|इंसान/.test(z) ||
        (model.intent === "advisor" &&
          /talk|speak|contact|callback|बात/.test(z)) ||
        b.failed;
      const mode = stop
        ? "Stopped"
        : t.mode === "Stopped" && !start
          ? "Stopped"
          : human
            ? "Human"
            : t.mode === "Stopped"
              ? "Auto"
              : t.mode;
      const consent = stop ? 0 : start && !b.voice ? 1 : t.consent;
      run(
        "UPDATE threads SET mode=?,consent=? WHERE id=?",
        mode,
        consent,
        t.id,
      );
      if (stop) {
        revokeVoice?.(id, l.id);
        run(
          "UPDATE audience SET WhatsApp=0,EmailOK=0,SMS=0,evidence='Buyer opted out',updated=? WHERE firm=? AND lead=?",
          now(),
          id,
          l.id,
        );
        run(
          "UPDATE deliveries SET status='Suppressed' WHERE firm=? AND status='Pending' AND journey IN (SELECT id FROM journeys WHERE firm=? AND lead=?)",
          id,
          id,
          l.id,
        );
        run(
          "UPDATE journeys SET status='Cancelled' WHERE firm=? AND lead=? AND status='Waiting'",
          id,
          l.id,
        );
      }
      if (mode !== "Auto" || ["Booked", "Lost"].includes(l.stage)) {
        delete p.offer;
        run("UPDATE threads SET profile=? WHERE id=?", JSON.stringify(p), t.id);
        if (mode === "Auto")
          run("UPDATE threads SET mode='Human' WHERE id=?", t.id);
        return { id: t.id };
      }
      if (!(external && Array.isArray(b.projectCandidates) && b.geminiManaged) && !debit(id, f.credits)) {
        run("UPDATE threads SET mode='Human' WHERE id=?", t.id);
        turn(t, "System", "Monthly AI allowance reached. Team review needed.");
        return { id: t.id };
      }
      if (external && b.geminiManaged && b.enquiryResolution) {
        const resolution=b.enquiryResolution;
        p.portalScoped=true;
        if(resolution.status!=='linked') {
          p.enquiryLinkBlocked=resolution.reason;
          delete p.offer;delete p.project;delete p.enquiry;delete p.qualification;
          if(resolution.reason!=='multiple-enquiries')delete p.pending;
          if(resolution.reason==='multiple-enquiries') {
            p.awaitingProjects=b.projectCandidates;
            p.pending=text;
          }
          run('UPDATE threads SET profile=?,due=NULL WHERE id=?',JSON.stringify(p),t.id);
          const answer=resolution.reason==='invalid-reference'?'That enquiry reference could not be verified for your number. Please resend the exact Ref from your callback confirmation.':resolution.reason==='confirmation-required'?'Please resend the exact enquiry Ref to confirm which enquiry we should continue.':resolution.reason==='unavailable'?'This enquiry is unavailable. Please ask the project team for help.':'Which project/enquiry do you mean? Please resend its exact Ref from your callback confirmation.'+(b.projectCandidates.length>1?'\n'+b.projectCandidates.map((id,index)=>(index+1)+'. '+project(id)?.name).join('\n'):'');
          turn(t,'Assistant',answer,'Enquiry clarification');
          return {id:t.id,answer};
        }
        const enquiry=get("SELECT id,body FROM op_records WHERE firm=? AND id=? AND lead=? AND project=? AND kind='websiteEnquiry'",resolution.enquiry,l.id,resolution.project);
        check(enquiry,'The enquiry link is unavailable.',409);
        const facts=JSON.parse(enquiry.body).qualification||{};
        if(p.enquiryLink?.generation!==resolution.generation)delete p.offer;
        p.enquiryLink={...resolution};delete p.enquiryLink.status;delete p.enquiryLinkBlocked;
        p.project=resolution.project;p.enquiry=resolution.enquiry;
        p.qualification={enquiry:resolution.enquiry,project:resolution.project,status:'Open',facts:Object.fromEntries(Object.entries(facts).map(([k,v])=>[k,v.value]))};
        delete p.awaitingProjects;
      } else if (external && Array.isArray(b.projectCandidates)) {
        p.portalScoped = true;
        const candidates = b.projectCandidates.map(k => project(k)).filter(r => {
          const site = r && get("SELECT details FROM op_sites WHERE firm=? AND project=?", r.id);
          return site && JSON.parse(site.details).published;
        });
        let selected = ((b.enquiryPinned || !b.geminiManaged) ? candidates.find(r => r.id === b.projectContext) : null) || candidates.find(r => z.includes(normalize(r.name))) || candidates.find(r => r.id === b.projectContext) || (b.geminiManaged && p.geminiContext ? candidates.find(r => r.id === p.project) : null);
        if (!selected && /^[1-9]\d?$/.test(z) && Array.isArray(p.awaitingProjects)) selected = candidates.find(r => r.id === p.awaitingProjects[Number(z) - 1]);
        if (b.projectUnavailable || !candidates.length) {
          run("UPDATE threads SET mode='Human',due=NULL WHERE id=?", t.id);
          turn(t, "System", "Project is unpublished or unavailable. Staff handoff required.", "Project context");
          return { id: t.id };
        }
        if (!selected) {
          delete p.project; delete p.offer;
          p.awaitingProjects = candidates.map(r => r.id);
          p.pending = b.geminiManaged ? text : /visit|tour|appointment/.test(z) ? "visit" : text;
          run("UPDATE threads SET profile=?,due=NULL WHERE id=?", JSON.stringify(p), t.id);
          const answer = "Which project do you mean? Reply with its number or name.\n" + candidates.map((r, i) => (i + 1) + ". " + r.name).join("\n");
          turn(t, "Assistant", answer, "Project clarification");
          return { id: t.id, answer };
        }
        const previousEnquiry = p.project === selected.id ? p.enquiry : null;
        if (p.project !== selected.id) { delete p.offer; delete p.qualification; }
        p.project = selected.id;
        p.enquiry = b.enquiryPinned ? b.enquiryContext : (b.geminiManaged && previousEnquiry) || b.enquiryContexts?.[selected.id] || b.enquiryContext;
        delete p.awaitingProjects;
      }
      if (
        /^(?:book|book unit|book flat|booking link|reserve unit|बुकिंग)[.! ]*$/i.test(
          z,
        ) &&
        !b.voice
      ) {
        delete p.offer;
        let link = buyerLink?.(f, l);
        if (p.portalScoped && link) {
          const site = get("SELECT slug FROM op_sites WHERE firm=? AND project=?", p.project);
          if (!site || !link.endsWith("/p/" + site.slug)) link = null;
        }
        const answer = link
          ? "Open " +
            link +
            " and sign in with your buyer OTP. Review the price and confirm the unit in the portal."
          : "There is no active unit offer. Type AGENT to request a price and a 15-minute hold.";
        run("UPDATE threads SET profile=? WHERE id=?", JSON.stringify(p), t.id);
        turn(t, "Assistant", answer, "Booking desk");
        return { id: t.id, answer };
      }
      if (external && b.geminiManaged && !b.voice && p.portalScoped && qualify && !(p.offer && /^(yes|confirm|cancel)$/i.test(z))) {
        const queued = qualify({ f, t, l, p, b, external });
        if (queued) { run("UPDATE threads SET profile=?,due=NULL WHERE id=?", JSON.stringify(p), t.id); return { id: t.id, ...queued }; }
      }
      const allProjects = list(
        "SELECT * FROM items WHERE firm=? AND kind='projects'",
      ).filter(r => !p.portalScoped || (() => { const s = get("SELECT details FROM op_sites WHERE firm=? AND project=?", r.id); return s && JSON.parse(s.details).published; })());
      const named = allProjects
        .filter((x) => z.includes(normalize(x.name)))
        .sort((a, b) => b.name.length - a.name.length)[0];
      const bhk = z
        .replace(
          /(one|two|three|four)[ -]bedroom/g,
          (_, n) => ({ one: 1, two: 2, three: 3, four: 4 })[n] + " bedroom",
        )
        .match(/([1-9])\s*(?:bhk|bedroom|bed room|बीएचके)/i)?.[1];
      const reset = /^(reset|start over|reset search|naya search)$/.test(z);
      const max = budget(z);
      if (reset) {
        delete p.offer;
        delete p.bhk;
        if (!p.portalScoped) delete p.project;
        delete p.interest;
      }
      if (
        !p.project &&
        allProjects.length > 1 &&
        p.choices &&
        /^[1-9]$/.test(z)
      ) {
        const pick = p.choices[Number(z) - 1];
        if (pick && project(pick)) p.project = pick;
      }
      if (max && l.budget !== max)
        run(
          "UPDATE prospects SET budget=?,rev=rev+1 WHERE firm=? AND id=?",
          max,
          id,
          l.id,
        );
      if (
        (max && max !== p.budget) ||
        (bhk && bhk !== p.bhk) ||
        (named && p.project !== named.id)
      )
        delete p.offer;
      p.project =
        named?.id ||
        p.project ||
        (allProjects.length === 1 ? allProjects[0].id : null);
      p.bhk = bhk || p.bhk;
      p.budget = max || l.budget;
      p.count = (p.count || 0) + 1;
      p.interest = Math.max(p.interest || 0, model.interest || 0);
      const pending = p.project ? p.pending : null;
      if (pending) delete p.pending;
      if (!p.portalScoped && !named && /^(visit|reschedule)$/.test(z)) {
        const recovery = get(
          "SELECT body,at FROM op_records WHERE firm=? AND lead=? AND kind='recovery' ORDER BY id DESC LIMIT 1",
          l.id,
        );
        if (
          recovery &&
          recovery.at > time - 7 * day &&
          JSON.parse(recovery.body).kind === "Missed"
        ) {
          const missed = get(
            "SELECT project,status FROM tours WHERE firm=? AND lead=? ORDER BY at DESC,id DESC LIMIT 1",
            l.id,
          );
          if (missed?.status === "No-show") p.project = missed.project;
        }
      }
      const askVisit =
        pending === "visit" ||
        /\b(visit|tour|dekhna|dikhana|site pe|appointment)\b|विजिट|देखना/.test(
          z,
        ) ||
        (model.intent === "visit" &&
          /see|walk|show|inspect|meet|milna|आना|दिखाओ/.test(z));
      if (p.portalScoped && !askVisit && /brochure|google maps|map|location|pin/.test(z)) {
        const row = get("SELECT details FROM op_sites WHERE firm=? AND project=?", p.project);
        const site = row && JSON.parse(row.details), links = [];
        if (site?.published && site.brochure && /^https:\/\//.test(site.brochure)) links.push(site.name + " brochure: " + site.brochure);
        if (/brochure/.test(z) && !links.length) {
          const delivered = list("SELECT body FROM op_records WHERE firm=? AND kind='waBrochure' AND lead=? AND project=?", l.id, p.project)
            .map(r => JSON.parse(r.body)).some(j => ["Delivered", "Read"].includes(j.status) || (b.contextMessage && j.remote === b.contextMessage));
          if (delivered) links.push("Please check the PDF attached to this project's brochure message. Type AGENT if you cannot find it.");
          else {
            run("UPDATE threads SET mode='Human',due=NULL,profile=? WHERE id=?", JSON.stringify(p), t.id);
            turn(t, "System", "Buyer requested the brochure. No published link or confirmed brochure attachment is available; staff handoff required.", "Project context");
            return { id: t.id };
          }
        }
        if (site?.published && site.coords?.length === 2 && site.coords.every(Number.isFinite)) links.push("Google Maps: https://www.google.com/maps?q=" + site.coords.join(","));
        if (links.length) {
          const answer = links.join("\n");
          run("UPDATE threads SET profile=?,due=NULL WHERE id=?", JSON.stringify(p), t.id);
          turn(t, "Assistant", answer, "Published project");
          return { id: t.id, answer };
        }
      }
      const confirm =
        /^(confirm|yes confirm|confirm visit|haan confirm|पक्का)[.! ]*$/.test(
          z,
        ) && !b.voice;
      const cancel =
        /^(cancel visit|cancel site visit|visit cancel|विजिट रद्द)$/.test(z) &&
        !b.voice;
      const move = /reschedule|change visit|shift visit/.test(z);
      const subject = named ? z.replace(normalize(named.name), "") : z;
      const knowledge =
        Boolean(pending) ||
        (p.portalScoped && !askVisit && /\?|\b(what|how|when|where|why|kya|kab|kaise|kaun)\b/.test(z) &&
          !/\b(price|budget|available|availability|stock|options|bhk|bedroom|visit|tour|slot|loan|emi|finance)\b/.test(z)) ||
        /amenit|club|pool|park|metro|rera|address|location|possession|facilit|स्कूल|सुविधा/.test(
          subject,
        ) ||
        (model.intent === "knowledge" &&
          !bhk &&
          !max &&
          !/price|budget|available|stock|options|start|hello|hi$/.test(z));
      const available = list(
        `SELECT u.*,i.name FROM units u JOIN items i ON i.id=u.project AND i.firm=u.firm WHERE u.firm=? AND u.held IS NULL AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.unit=u.id AND d.closed IS NULL) ORDER BY u.price`,
      ).filter(
        (x) =>
          (!p.project || x.project === p.project) &&
          (!p.budget || x.price <= p.budget) &&
          (!p.bhk ||
            new RegExp("(^|[^0-9])" + p.bhk + "\\s*(bhk|bed)", "i").test(
              x.layout,
            )),
      );
      const more =
        /^(next|more|more options|aur dikhao|aur options)[.! ]*$/.test(z);
      p.offset =
        more && (p.offset || 0) + 3 < available.length
          ? (p.offset || 0) + 3
          : 0;
      const chosen = available[p.offset];
      const pr = project(p.project || chosen?.project);
      const scheduled = get(
        "SELECT * FROM tours WHERE firm=? AND lead=? AND status='Scheduled'" + (p.portalScoped ? " AND project=?" : "") + " ORDER BY at",
        l.id,
        ...(p.portalScoped ? [p.project] : []),
      );
      const hi =
        /\b(hai|chahiye|mujhe|kya|kal|haan|dikhao|batao|lakh|crore|karna)\b|[\u0900-\u097F]/.test(
          z,
        );
      if (lang) p.hi = lang === "hi-IN";
      else if (hi) p.hi = true;
      const tr = (a, b) => (p.hi ? b : a);
      const objections = [
        [
          "Finance",
          /\b(emi|loan|finance|mortgage|guarantee|discount)\b|लोन|कर्ज/,
        ],
        [
          "Price",
          /expensive|too high|over budget|out of budget|costly|meh?e?nga|महंगा|महँगा/,
        ],
        [
          "Timing",
          /not now|need time|(?:contact|message|call) me next month|later please|baad (me|mein)|अभी नहीं|बाद में/,
        ],
        ["Location", /too far|too remote|bahut door|बहुत दूर/],
        ["Trust", /fraud|scam|trust issue|bharosa|भरोसा/],
        [
          "Comparison",
          /competitor|another builder|cheaper elsewhere|dusra builder/,
        ],
      ];
      const objection =
        objections.find(([key, re]) => key === "Timing" && re.test(z))?.[0] ||
        objections.find(([, re]) => re.test(z))?.[0] ||
        (!start &&
        !reset &&
        !max &&
        !bhk &&
        !knowledge &&
        !askVisit &&
        !more &&
        model.objection !== "Timing" &&
        /concern|worried|not sure|hesitant|cannot|can.t|problem|compare|worry|issue|doubt|mushkil|दिक्कत|चिंता/.test(
          z,
        ) &&
        objections.some(([key]) => key === model.objection)
          ? model.objection
          : null);
      if (start) delete p.snooze;
      if (reset || start) delete p.objection;
      if (objection && !confirm && !cancel) {
        p.objection = objection;
        delete p.offer;
        if (objection === "Timing") p.snooze = time + 30 * day;
      }
      let answer = "",
        booked = false;
      const offer = () => {
        delete p.offer;
        if (!pr || !chosen)
          return tr(
            "No matching unit is available. Please share a different project, budget or layout.",
            "Matching unit available nahi hai. Dusra project, budget ya BHK batayein.",
          );
        const tom = /tomorrow|\bkal\b|कल/.test(z);
        const requested = z.match(/\b(1[0-2]|[1-9])(?::00)?\s*(am|pm)\b/);
        const target = requested
          ? (Number(requested[1]) % 12) + (requested[2] === "pm" ? 12 : 0)
          : null;
        const base = Math.floor((time + IST) / day) * day - IST;
        const hosts = team
          .map((m) => m.user)
          .sort((a, b) => Number(b === l.agent) - Number(a === l.agent));
        for (let d = tom ? 1 : 0; d < (tom ? 2 : 7); d++)
          for (let h = 10; h <= 17; h++) {
            if (target !== null && h !== target) continue;
            const at = base + d * day + h * hour;
            if (at < time + hour) continue;
            for (const host of hosts) {
              if (
                get(
                  "SELECT id FROM tours WHERE firm=? AND status='Scheduled' AND id<>? AND (lead=? OR host=?) AND abs(at-?)<?",
                  scheduled?.id || 0,
                  l.id,
                  host,
                  at,
                  hour,
                )
              )
                continue;
              p.offer = {
                host,
                at,
                project: pr.id,
                until: time + 15 * 60000,
                tour: scheduled?.id || null,
              };
              return (
                (scheduled ? "Reschedule · " : "") +
                pr.name +
                " · " +
                stamp(at) +
                tr(
                  ". Type CONFIRM within 15 minutes to book.",
                  ". Booking ke liye 15 minute mein CONFIRM type karein.",
                )
              );
            }
          }
        return "No matching slot. Try another hour between 10 AM and 5 PM IST or request an agent.";
      };
      const choices = allProjects
        .filter((r) => available.some((a) => a.project === r.id))
        .slice(0, 9);
      if (
        !p.project &&
        choices.length > 1 &&
        (knowledge || askVisit) &&
        !confirm &&
        !cancel &&
        !scheduled
      ) {
        p.choices = choices.map((c) => c.id);
        p.pending = askVisit ? "visit" : text;
        answer =
          tr(
            "Which project? Reply with its number.",
            "Kaunsa project? Number bhejein.",
          ) +
          "\n" +
          choices.map((r, i) => i + 1 + ". " + r.name).join("\n");
      } else if (cancel) {
        if (scheduled)
          crm.act({
            op: "visitstatus",
            tour: scheduled.id,
            status: "Cancelled",
          });
        delete p.offer;
        answer = scheduled ? "Site visit cancelled." : "No scheduled visit.";
      } else if (confirm) {
        const o = p.offer;
        if (
          o &&
          o.until > time &&
          o.at > time &&
          available.some((x) => x.project === o.project) &&
          o.tour === (scheduled?.id || null) &&
          team.some((x) => x.user === o.host) &&
          !get(
            "SELECT id FROM tours WHERE firm=? AND status='Scheduled' AND id<>? AND (lead=? OR host=?) AND abs(at-?)<?",
            o.tour || 0,
            l.id,
            o.host,
            o.at,
            hour,
          )
        ) {
          crm.act({ op: "visit", lead: l.id, ...o });
          booked = true;
          answer =
            tr("Visit confirmed", "Visit confirm ho gayi") +
            " · " +
            project(o.project).name +
            " · " +
            stamp(o.at) +
            ".";
          delete p.offer;
        } else
          answer = scheduled
            ? "Current visit · " + stamp(scheduled.at)
            : "No valid offer. " + offer();
      } else if (
        move ||
        (objection !== "Timing" &&
          askVisit &&
          !/no visit|not interested|cancel|don.t want/.test(z))
      ) {
        answer =
          scheduled && !move
            ? "Visit scheduled · " +
              stamp(scheduled.at) +
              ". Type RESCHEDULE or CANCEL VISIT."
            : offer();
      } else if (objection) {
        const lowest = available[0];
        const responses = {
          Price:
            tr(
              "What is your maximum all-in budget? I can compare lower-priced layouts.",
              "Aapka total budget kitna hai? Main lower-priced layouts compare kar sakta hoon.",
            ) +
            (lowest
              ? " " +
                tr("Lowest matching list price", "Matching list price") +
                " · " +
                lowest.name +
                " · " +
                lowest.label +
                " · " +
                inr(lowest.price)
              : ""),
          Finance: tr(
            "A team member must verify financing or concessions. Would you like a cost breakdown? Type AGENT.",
            "Loan ya discount team verify karegi. Cost breakdown ke liye AGENT type karein.",
          ),
          Timing: tr(
            "I will pause sales reminders for 30 days. Reply START to resume sooner.",
            "Main 30 din ke liye sales reminders rok raha hoon. Pehle resume karne ke liye START bhejein.",
          ),
          Location: tr(
            "Which landmark or area would work better? I can check another project without guessing commute times.",
            "Kaunsa area ya landmark convenient hai? Main doosra project check kar sakta hoon.",
          ),
          Trust: tr(
            "Which project should we verify? Ask for its RERA details or type AGENT for document review.",
            "Kaunsa project verify karein? RERA details poochhein ya AGENT type karein.",
          ),
          Comparison: tr(
            "Share the other unit’s carpet area and total cost so the team can compare like for like. Type AGENT.",
            "Doosri unit ka carpet area aur total price bhejein. Comparison ke liye AGENT type karein.",
          ),
        };
        answer = responses[objection];
      } else if (knowledge) {
        const keys = terms(pending || z).filter(
          (k) => !normalize(pr?.name || "").includes(k),
        );
        const lines =
          pr && (p.project || choices.length === 1)
            ? list(
                "SELECT * FROM library WHERE firm=? AND project=? AND approved=1",
                pr.id,
              ).flatMap((doc) => {
                let page = 1;
                return doc.body
                  .split(/\n|(?<=\.)\s+/)
                  .map((v) => {
                    if (/^\[Page \d+\]/.test(v))
                      page = Number(v.match(/\d+/)[0]);
                    const line = v.trim();
                    const rank =
                      keys.filter((k) => normalize(line).includes(k)).length *
                        3 +
                      terms(model.keywords || "").filter((k) =>
                        normalize(line).includes(k),
                      ).length;
                    return { line, rank, name: doc.name, page };
                  })
                  .filter(
                    (r) =>
                      r.rank &&
                      !/₹|\b(price|available|availability|sold|lakh|crore|inr|rs\.)/i.test(
                        r.line,
                      ),
                  );
              })
            : [];
        let best = lines.sort((a, b) => b.rank - a.rank)[0];
        if (!best && p.portalScoped) {
          const row = get("SELECT details FROM op_sites WHERE firm=? AND project=?", p.project);
          const site = row && JSON.parse(row.details);
          if (site?.published && keys.some(k => normalize(site.summary || "").includes(k))) best = { line: site.summary, name: "Published project", page: 1 };
          if (!best) {
            run("UPDATE threads SET mode='Human',due=NULL,profile=? WHERE id=?", JSON.stringify(p), t.id);
            turn(t, "System", "The answer is not supported by published project data. Staff handoff required.", "Project context");
            return { id: t.id };
          }
        }
        answer = best
          ? pr.name +
            " · " +
            best.line.slice(0, 420) +
            " [" +
            best.name +
            " p." +
            best.page +
            "]"
          : tr(
              "I have no verified information on this yet. Type AGENT for help.",
              "Ye detail verify nahi hui hai. Team ke liye AGENT type karein.",
            );
      } else if (
        (model.intent === "financing" &&
          /finance|bank|mortgage|fund/.test(z)) ||
        /loan|emi|discount|guarantee/.test(z)
      ) {
        answer =
          "A team member must verify financing or concessions. Type AGENT for a handover.";
      } else {
        answer = available.length
          ? tr("Current options", "Abhi available options") +
            "\n" +
            available
              .slice(p.offset, p.offset + 3)
              .map(
                (a) =>
                  a.name +
                  " · " +
                  a.label +
                  " · " +
                  a.layout +
                  " · " +
                  inr(a.price),
              )
              .join("\n") +
            "\n" +
            (!p.budget
              ? tr("What is your budget?", "Aapka budget kya hai?")
              : !p.bhk
                ? tr("How many bedrooms?", "Kitne BHK chahiye?")
                : tr(
                    "Type VISIT to see a slot.",
                    "Site visit ke liye VISIT type karein.",
                  ))
          : tr(
              "No matching live inventory. Which project, layout or budget should I check?",
              "Matching unit nahi hai. Kaunsa project, BHK ya budget check karun?",
            );
      }
      p.intent = model.intent || "Rules";
      p.visit = !!(booked || p.offer || (scheduled && !cancel));
      const reasons = {
        budget: p.budget ? 20 : 0,
        layout: p.bhk ? 15 : 0,
        match: chosen ? 15 : 0,
        engagement: Math.min(10, p.count * 5),
        intent: p.interest * 5,
        visit: p.visit ? 30 : 0,
      };
      p.reasons = reasons;
      const score = Object.values(reasons).reduce((a, b) => a + b, 0);
      const due =
        consent && !booked && !scheduled && !(p.snooze > time)
          ? time + (score >= 65 ? 2 : 6) * hour
          : null;
      run(
        "UPDATE threads SET profile=?,score=?,due=? WHERE id=?",
        JSON.stringify(p),
        score,
        due,
        t.id,
      );
      if (score >= 50 && ["New", "Contacted"].includes(l.stage) && !booked)
        run(
          "UPDATE prospects SET stage='Qualified',rev=rev+1 WHERE firm=? AND id=?",
          id,
          l.id,
        );
      if (
        p.project &&
        !b.voice &&
        t.channel !== "Voice" &&
        permits(f, "microsite_costsheet") &&
        !objection &&
        !cancel &&
        !confirm &&
        (p.count === 1 ||
          /brochure|location pin|map link|google maps|ब्रोशर|लोकेशन/.test(z))
      ) {
        const record = get(
          "SELECT details FROM op_sites WHERE firm=? AND project=?",
          p.project,
        );
        const site = record && JSON.parse(record.details);
        if (site?.published && site.brochure && site.coords?.length === 2) {
          const links =
            "\n" +
            site.name +
            " brochure · " +
            site.brochure +
            "\nMap · https://maps.google.com/?q=" +
            site.coords.join(",");
          if (answer.length + links.length < 3600) answer += links;
        }
      }
      if (available.length > p.offset + 3 && answer.includes(" · ₹"))
        answer += "\nType MORE for other matching units.";
      if (
        p.count === 1 &&
        !consent &&
        t.channel !== "Voice" &&
        objection !== "Timing"
      )
        answer += "\nReply START for a follow-up or STOP to opt out.";
      turn(t, "Assistant", answer, model.intent ? "Ollama + CRM" : "CRM rules");
      return { id: t.id, score, answer };
    }
    return { act, state };
  }
  return { workspace, tick, debit };
}
