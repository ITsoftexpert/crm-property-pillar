import { indicVoice } from "./indic.js";
import {
  liveInstalled,
  prime,
  phoneReply,
  prompt,
  welcome,
} from "./live-indic.js";
import { validSpeaker, produceSpeech } from "./kokoro.js";
import { permits } from "./monetization.js";
import twilio from "twilio";
import { randomUUID } from "node:crypto";
import { classify, extract } from "./intelligence.js";
import { localVoiceTest } from "./local-voice.js";
const minutes = 60000;
const voices = {
  "en-IN": "Google.en-IN-Standard-A",
  "hi-IN": "Google.hi-IN-Standard-A",
};
const normalize = (t) =>
  t
    .replace(
      /(one|two|three|four)[ -]bedroom/gi,
      (_, n) =>
        ({ one: 1, two: 2, three: 3, four: 4 })[n.toLowerCase()] + " BHK",
    )
    .replace(/[०-९]/g, (x) => String("०१२३४५६७८९".indexOf(x)))
    .replace(/दो (?:बीएचके|बी एच के)/g, "2 BHK")
    .replace(/तीन (?:बीएचके|बी एच के)/g, "3 BHK")
    .replace(/साइट विज़िट|साइट विजिट/g, "visit");
export function analyze(raw) {
  const t = normalize(raw);
  const stop =
    /\b(stop|unsubscribe|do not call|don't call|opt out|band karo)\b|बंद करो|फोन मत|कॉल मत/i.test(
      t,
    );
  const human =
    /\b(manager|agent|human|advisor|callback|call me|insaan)\b|इंसान|मैनेजर/i.test(
      t,
    );
  const visit = /visit|tour|appointment|देखना|विजिट/i.test(t);
  const budget = t.match(
    /[0-9,.]+\s*(?:lakhs?|lacs?|crores?|cr\b|लाख|करोड़)/i,
  )?.[0];
  const layout = t.match(/[1-9]\s*(?:bhk|bedroom|बीएचके)/i)?.[0];
  const objections = [
    ["Price", /expensive|too high|costly|mehenga|महंगा|महँगा/i],
    ["Finance", /loan|emi|लोन|कर्ज/i],
    ["Timing", /later|next month|baad mein|बाद में/i],
    ["Location", /too far|दूर|distance/i],
  ]
    .filter(([, re]) => re.test(t))
    .map(([k]) => k);
  const outcome = stop
    ? "Opt-out"
    : human
      ? "Advisor requested"
      : visit
        ? "Visit interest"
        : budget || layout
          ? "Requirements shared"
          : "Needs review";
  const next = stop
    ? "Suppress outreach"
    : human
      ? "Assign an advisor"
      : visit
        ? "Check site visit confirmation"
        : objections.includes("Finance")
          ? "Review financing options"
          : budget || layout
            ? "Review matching inventory"
            : "Review transcript";
  return {
    outcome,
    next,
    budget,
    layout,
    objections,
    summary: [outcome, layout, budget, ...objections]
      .filter(Boolean)
      .join(" · "),
  };
}
export function classifyFile(text) {
  for (const [name, re] of [
    ["Income proof", /salary slip|payslip|net salary|form 16/i],
    ["Bank statement", /account statement|bank statement|opening balance/i],
    ["Identity", /aadhaar|permanent account number|passport/i],
    ["Payment proof", /transaction id|utr\b|payment receipt|upi ref/i],
    ["Project brochure", /floor plan|amenities|rera/i],
  ])
    if (re.test(text)) return name;
  return "Manual review";
}
const liveStates = ["Dialing", "Accepted", "Ringing", "Connected"];
function communicationCore({
  one,
  all,
  run,
  now,
  check,
  field,
  tx,
  options,
  firm,
  ai,
  erp,
  ops,
}) {
  const cfg = options.voice || {},
    origin = options.localVoiceCallbackOrigin || options.origin;
  const provider = cfg.provider ?? "twilio",
    exotel = provider === "exotel";
  const ready =
    cfg.live === true &&
    !!origin &&
    (exotel
      ? /^[a-zA-Z0-9_-]{1,100}$/.test(cfg.sid || "") &&
        !!cfg.key &&
        /^\+[1-9]\d{6,14}$/.test(cfg.agent) &&
        [undefined, "india", "singapore"].includes(cfg.region)
      : provider === "twilio" && /^AC[a-f0-9]{32}$/i.test(cfg.sid)) &&
    !!cfg.token &&
    /^\+[1-9]\d{6,14}$/.test(cfg.from) &&
    Array.isArray(cfg.allow);
  const client = ready
    ? exotel
      ? {}
      : options.voiceClient ||
        twilio(cfg.sid, cfg.token, { timeout: 12000, autoRetry: false })
    : null;
  function system(id) {
    const f = firm(id);
    check(f);
    const u = { id: null },
      team = all(
        "SELECT user FROM members WHERE firm=? ORDER BY role DESC,user LIMIT ?",
        id,
        f.seats,
      );
    return scope(f, u, team, erp.workspace(id, u, false, team, f));
  }
  function scope(f, u, team, crm) {
    const id = f.id;
    const { save, update, rec, many, alert, note, upload, download, perform } =
      ops.context(f, u, true, crm);
    const get = (l) =>
      one("SELECT * FROM prospects WHERE firm=? AND id=?", id, +l);
    const blocked = (l) =>
      one(
        "SELECT id FROM threads WHERE firm=? AND lead=? AND mode<>'Auto'",
        id,
        l,
      );
    const live =
      permits(f, "call_digest") &&
      !!client &&
      id === cfg.firm &&
      f.plan !== "Free" &&
      !f.paused &&
      (!f.expires || f.expires > now());
    function permitted(r) {
      const p = get(r.lead);
      return (
        p &&
        r.phone === p.phone &&
        !["Lost", "Booked"].includes(p.stage) &&
        !blocked(p.id) &&
        (!r.live ||
          (live &&
            cfg.allow.includes("+" + p.phone) &&
            (!options.localVoiceTest || (!r.record && !r.speaker && r.localVoiceRevision === cfg.localVoiceRevision && options.localVoiceTest.current(r.phone))) &&
            one(
              "SELECT role FROM members WHERE firm=? AND user=? AND role='Owner'",
              id,
              r.actor,
            )))
      );
    }
    function stop(l) {
      run(
        "UPDATE threads SET mode='Stopped',due=NULL,consent=0 WHERE firm=? AND lead=?",
        id,
        l,
      );
      run(
        "UPDATE audience SET WhatsApp=0,EmailOK=0,SMS=0,updated=?,evidence='Voice opt-out' WHERE firm=? AND lead=?",
        now(),
        id,
        l,
      );
      run(
        "UPDATE journeys SET status='Cancelled' WHERE firm=? AND lead=? AND status='Waiting'",
        id,
        l,
      );
      run(
        "UPDATE deliveries SET status='Suppressed' WHERE firm=? AND journey IN (SELECT id FROM journeys WHERE firm=? AND lead=?) AND status='Pending'",
        id,
        id,
        l,
      );
      for (const r of many("voice"))
        if (
          r.lead === l &&
          ["Scheduled", "Practice", ...liveStates].includes(r.status)
        )
          update("voice", r, { status: "Stopped" });
    }
    function finish(r, status, seconds = 0) {
      const analysis = analyze(r.lines.map((x) => x.buyer).join("\n"));
      if (status === "Missed") {
        analysis.next = "Review missed call";
        analysis.summary = "No answer";
      }
      if (status === "Handoff") analysis.next = "Assign an advisor";
      const updated = update("voice", r, {
        status,
        seconds,
        ended: now(),
        analysis,
      });
      note(
        r.lead,
        "Voice · " + status + " · " + seconds + "s · " + analysis.summary,
      );
      if (r.live && ["Missed", "Completed", "Handoff"].includes(status)) {
        const event =
          status === "Missed"
            ? "CallMissed"
            : status === "Handoff"
              ? "AdvisorNeeded"
              : "CallCompleted";
        if (status !== "Completed" || seconds > 45) alert(event, updated);
        if (status !== "Completed" || analysis.outcome === "Visit interest")
          follow(r.lead);
      }
      return updated;
    }
    function follow(l) {
      run(
        "UPDATE prospects SET follow=?,rev=rev+1 WHERE firm=? AND id=? AND stage NOT IN ('Booked','Lost') AND (follow IS NULL OR follow>?)",
        now() + 30 * minutes,
        id,
        l,
        now() + 30 * minutes,
      );
    }
    function speak(r, text, model = {}, digit = false) {
      check(
        permitted(r) && r.lines.length < 12,
        "Call unavailable or under staff control.",
        409,
      );
      if (!r.lines.length) {
        const thread = one(
          "SELECT id,profile FROM threads WHERE firm=? AND lead=? AND channel='Voice'",
          id,
          r.lead,
        );
        if (thread) {
          const profile = JSON.parse(thread.profile);
          delete profile.offer;
          delete profile.pending;
          run(
            "UPDATE threads SET profile=? WHERE id=?",
            JSON.stringify(profile),
            thread.id,
          );
        }
      }
      const message = field(text, 1800),
        a = analyze(message);
      const t =
        a.outcome === "Opt-out"
          ? "STOP"
          : a.outcome === "Advisor requested"
            ? "human"
            : normalize(message);
      const result = ai.workspace(f, u, true, team, crm).act(
        {
          op: "new",
          voice: !digit,
          text: t,
          phone: r.phone,
          name: "Voice buyer",
        },
        model,
        "voice:" + r.ref + ":" + r.lines.length,
        "Voice",
        r.lang,
      );
      const hi = r.lang === "hi-IN";
      const end = !result.answer;
      let answer = end
        ? t === "STOP"
          ? hi
            ? "कॉल बंद कर दी गई है।"
            : "Calls stopped."
          : hi
            ? "हमारी टीम आपकी सहायता करेगी।"
            : "Our team will review your enquiry."
        : result.answer
            .replace(/\nReply START.*/, "")
            .replace(/[^.\n]*CONFIRM[^.\n]*/gi, (match) =>
              match.replace(
                /(type |reply )?CONFIRM( type karein)?/i,
                hi ? "1 दबाएं" : "press 1",
              ),
            );
      if (r.speaker && !end) {
        answer = answer
          .replace(
            /Site visit ke liye VISIT type karein[.]?/gi,
            "साइट देखने का टाइम जानने के लिए, साइट विज़िट बोलिए।",
          )
          .replace(/AGENT type karein/gi, "शून्य दबाइए")
          .replace(
            /Type VISIT to see a slot[.]?/gi,
            "Say site visit to hear the next available time.",
          )
          .replace(/(?:type|reply) AGENT/gi, "press zero");
      }
      const next = update("voice", r, {
        lines: [...r.lines, { buyer: message, answer, at: now() }],
        score: result.score ?? r.score,
        thread: result.id,
      });
      if (t === "STOP") stop(r.lead);
      if (end || next.lines.length >= 12)
        return finish(
          next,
          t === "STOP" ? "Stopped" : end ? "Handoff" : "Completed",
          Math.floor((now() - r.at) / 1000),
        );
      return next;
    }
    function receiveDoc(ext, l, b) {
      if (rec("inboxDoc", ext)) return;
      const file = b.bytes ? upload(b.bytes, "whatsapp", l, null) : null;
      const r = save("inboxDoc", ext, l, null, {
        file,
        label: classifyFile(b.text || ""),
        pages: (b.text?.match(/\[Page \d+\]/g) || []).length,
        status: file ? "Review" : "Unsupported",
      });
      note(l, "WhatsApp file · " + r.label + " · " + r.status);
      alert("DocumentReceived", r);
    }
    function record(l, text, ref = randomUUID(), intent) {
      const analysis = analyze(field(text, 60000));
      const previous = rec("analysis", ref);
      if (previous) return previous;
      if (intent) analysis.intent = intent;
      const privateText = upload(
        Buffer.from(text).toString("base64"),
        "transcript",
        l,
        null,
      );
      const r = save("analysis", ref, l, null, { analysis, privateText });
      note(l, "Recording review · " + analysis.summary);
      alert("RecordingAnalyzed", r);
      return r;
    }
    function act(b, model, flow) {
      const op = b.op;
      if (op === "install") {
        const templates = [
          [
            "Lead",
            "Check source and assign a consultant",
            "Thanks for your enquiry. Which location and budget should we check?",
          ],
          ["Hot", "Review matching units and offer a visit"],
          [
            "CallMissed",
            "Review the missed call within 30 minutes",
            "We missed you. Reply with a convenient time to connect.",
          ],
          [
            "CallCompleted",
            "Review agreed next steps",
            "Thank you for speaking with us. Would you like a cost sheet?",
          ],
          ["AdvisorNeeded", "Assign an advisor before contacting the buyer"],
          [
            "RecordingAnalyzed",
            "Check requirements and objections against the recording",
          ],
          ["QuoteReady", "Check quote delivery and buyer questions"],
          ["Visit", "Review the visit slot and site pass"],
          [
            "VisitFeedback",
            "Check visit feedback",
            "How was your visit? Please rate it in the buyer portal.",
          ],
          ["EOIVerified", "Check priority and notify the allotment team"],
          [
            "BookingConfirmed",
            "Start buyer onboarding",
            "Your booking is confirmed. Please check the buyer portal.",
          ],
          ["DocumentReceived", "Match the received document to the buyer"],
          ["LoanChecklist", "Share the pending document list"],
          ["LoanOverdue", "Escalate incomplete documents to the loan advisor"],
          [
            "DemandIssued",
            "Check the construction milestone and demand letter",
          ],
          [
            "PaymentReminder",
            "Review unpaid balance",
            "Please review the outstanding demand in your buyer portal.",
          ],
          [
            "PaymentReceived",
            "Reconcile receipt and balance",
            "Payment received. Your receipt is available in the buyer portal.",
          ],
        ];
        let created = 0;
        for (const [event, text, copy] of templates) {
          const name = "Journey · " + event;
          if (
            one(
              "SELECT id FROM flows WHERE firm=? AND name=? AND status<>'Archived'",
              id,
              name,
            )
          )
            continue;
          const nodes = [
            { id: 1, type: "Trigger", event, next: 2, x: 40, y: 50 },
            { id: 2, type: "Task", text, x: 300, y: 50 },
          ];
          if (copy) {
            nodes[1].next = 3;
            nodes.push({
              id: 3,
              type: "WhatsApp",
              template: "pillar_" + event.toLowerCase(),
              text: copy,
              x: 560,
              y: 50,
            });
          }
          const draft = flow.act({ op: "save", name, nodes });
          created++;
          if (
            one(
              "SELECT count(*) n FROM flows WHERE firm=? AND status='Published'",
              id,
            ).n < f.flows &&
            !one(
              "SELECT id FROM flows WHERE firm=? AND event=? AND status='Published'",
              id,
              event,
            )
          )
            flow.act({ op: "publish", id: draft.id, rev: 1 });
        }
        return {
          message:
            created +
            " journeys created. Check preview and draft status in Automations.",
        };
      }
      if (op === "state") {
        if (!rec("revenueConfig", "desk"))
          save("revenueConfig", "desk", null, null, {
            actor: u.id,
            hour: 9,
            enabled: false,
            digestOnly: true,
          });
        return {
          provider,
          evenings: many("directorDigest").slice(-7).reverse(),
          live,
          localTest: !!options.localVoiceTest,
          calls: many("voice").reverse().slice(0, 80),
          docs: many("inboxDoc").reverse().slice(0, 80),
          reviews: many("analysis")
            .reverse()
            .slice(0, 40)
            .map((r) => ({
              ...r,
              transcript: Buffer.from(
                download(
                  r.privateText,
                  (x) => x.category === "transcript" && x.lead === r.lead,
                ).download,
                "base64",
              ).toString(),
            })),
          loans: many("loan")
            .filter((x) => x.stage === "Docs pending")
            .map(({ ref, bank, lead, checklist, files }) => ({
              ref,
              bank,
              lead,
              missing: checklist.filter((k) => !files[k]),
            })),
        };
      }
      if (["inspect", "record", "start"].includes(op)) {
        check(Number.isSafeInteger(+b.lead));
        const p = get(b.lead);
        check(p);
        if (op === "inspect") return {};
        if (op === "record") {
          check(b.consent === true && model.transcript);
          return record(p.id, model.transcript, undefined, model.intent);
        }
        const real = b.live === true;
        const due = real && b.due ? Number(b.due) : now();
        const data = {
          phone: p.phone,
          lang: b.lang === "hinglish" ? "hi-IN" : field(b.lang),
          speechMode:
            b.lang === "hinglish" ? "hi" : b.lang === "hi-IN" ? "hindi" : "en",
          speaker: b.speaker ?? "",
          status: real ? "Scheduled" : "Practice",
          lines: [],
          live: real,
          provider,
          due,
          actor: u.id,
          record: real && b.record === true,
          ...(real && options.localVoiceTest ? { localVoiceRevision: cfg.localVoiceRevision, callbackOrigin: origin } : {}),
        };
        if (real && options.localVoiceTest) check(!data.speaker && !data.record,
          "The local Twilio test requires Provider default voice and recording off.", 409);
        if (real && options.localVoiceTest) check(cfg.allow.includes("+" + p.phone),
          "This local test can call only the saved verified +91 recipient. Select or create the buyer with that exact phone.", 409);
        check(
          data.speaker === "" ||
            (!(real && exotel) &&
              (validSpeaker(data.speaker) ||
                (data.lang === "hi-IN" &&
                  indicVoice(data.speaker) &&
                  liveInstalled()))),
          "Choose an installed speaker for a supported call.",
          400,
        );
        check(
          /^\d{7,15}$/.test(p.phone) &&
            Object.hasOwn(voices, data.lang) &&
            permitted({ ...data, lead: p.id }),
          "Check consent controls, phone allowlist and lead status.",
          409,
        );
        check(
          !many("voice").some(
            (r) =>
              r.lead === p.id &&
              ["Practice", "Scheduled", ...liveStates].includes(r.status),
          ),
          "Close the existing call first.",
          409,
        );
        if (real) {
          check(
            !exotel || !data.record,
            "Exotel supports unrecorded agent calls only.",
            409,
          );
          check(
            b.consent === true &&
              b.confirm === "CALL" &&
              Number.isSafeInteger(due) &&
              due >= now() - minutes &&
              due <= now() + 7 * 86400000,
          );
          data.evidence = field(b.evidence, 180);
          check(
            !many("voice").some(
              (r) =>
                r.live &&
                r.phone === p.phone &&
                r.status !== "Cancelled" &&
                r.at > now() - 86400000,
            ),
            "One outbound call per number per day.",
            409,
          );
        }
        const r = save("voice", randomUUID(), p.id, null, data);
        note(
          p.id,
          real ? "Consented call scheduled" : "Local voice session started",
        );
        return r;
      }
      const ref = field(b.ref, 250);
      if (["file", "attach", "dismiss"].includes(op)) {
        const d = rec("inboxDoc", ref);
        check(d && d.status === "Review");
        if (op === "dismiss") {
          update("inboxDoc", d, { status: "Dismissed" });
          note(d.lead, "File dismissed");
          return {};
        }
        const file = download(
          d.file,
          (x) => x.category === "whatsapp" && x.lead === d.lead,
        );
        if (op === "file") return file;
        const loan = rec("loan", field(b.loan));
        check(loan && loan.lead === d.lead && !loan.files[b.document]);
        perform({
          op: "document",
          ref: loan.ref,
          document: b.document,
          proof: file.download,
        });
        update("inboxDoc", d, {
          status: "Attached",
          loan: loan.ref,
          document: b.document,
        });
        return {};
      }
      const r = rec("voice", ref);
      check(r);
      if (op === "inspectTurn") {
        check(r.status === "Practice");
        return {};
      }
      if (op === "end" && ["Practice", "Scheduled"].includes(r.status))
        return finish(r, r.live ? "Cancelled" : "Completed");
      if (op === "turn" && r.status === "Practice")
        return speak(
          r,
          b.text,
          model,
          b.keypad === true && b.text === "CONFIRM",
        );
      check(false, "Session closed.", 409);
    }
    return { act, rec, update, finish, speak, receiveDoc, record, permitted };
  }
  let working = false;
  const route = (r, op) => origin + "/voice/" + r.ref + "/" + op;
  async function audio(s, r) {
    const url =
      "https://api.twilio.com/2010-04-01/Accounts/" +
      cfg.sid +
      "/Recordings/" +
      r.recording +
      ".mp3";
    const result = await (options.voiceFetch || fetch)(url, {
      headers: {
        Authorization:
          "Basic " + Buffer.from(cfg.sid + ":" + cfg.token).toString("base64"),
      },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    check(result.ok);
    let length = 0;
    const chunks = [];
    for await (const chunk of result.body) {
      length += chunk.length;
      check(length <= 8388608);
      chunks.push(chunk);
    }
    const text = await (options.transcribe || extract)(
      "call",
      Buffer.concat(chunks),
    );
    const aiResult = await (options.classify || classify)(text.slice(0, 3000));
    tx(() => {
      const current = s.rec("voice", r.ref);
      check(current.recording === r.recording);
      s.record(r.lead, text, r.ref, aiResult.intent);
      s.update("voice", current, { review: "Analyzed" });
    });
  }
  // Pre-render the disclosure before dialing. Never send a call if speech fails.
  const greetings = new Map(),
    clips = new Map();
  function greeting(r) {
    if (r.lang === "en-IN")
      return (
        (options.localVoiceTest ? "Hello, this is the Pillar property assistant. " : "Hello, this is the AI property assistant. ") +
        (r.record ? "This call is recorded. " : "") +
        "What budget or project do you have in mind? Press zero for an advisor, or nine to stop calls."
      );
    return (
      (options.localVoiceTest ? "Hello, this is Pillar. " : "") +
      "नमस्ते। मैं ए आई प्रॉपर्टी सहायक हूँ। " +
      (r.record ? "यह कॉल रिकॉर्ड हो रही है। " : "") +
      (r.speechMode === "hi"
        ? "आपका बजट क्या है? या कोई प्रोजेक्ट पसंद है? टीम से बात करने के लिए ज़ीरो दबाइए। आगे कॉल नहीं चाहिए, तो नौ दबाइए।"
        : "अपना बजट या प्रोजेक्ट बताइए। सलाहकार के लिए शून्य और कॉल बंद करने के लिए नौ दबाइए।")
    );
  }
  const audioFor = (r, text) =>
    produceSpeech(r.speaker, r.speechMode, text, true);
  function saveAudio(map, key, value, ttl) {
    if (map.size >= 64) map.delete(map.keys().next().value);
    map.set(key, value);
    setTimeout(() => {
      if (map.get(key) === value) map.delete(key);
    }, ttl).unref();
  }
  async function tick() {
    if (!ready || working) return;
    working = true;
    try {
      const s = system(cfg.firm);
      const rows = all(
        "SELECT ref,body FROM op_records WHERE firm=? AND kind='voice' AND at>=? ORDER BY id",
        cfg.firm,
        now() - 9 * 86400000,
      );
      for (const row of rows) {
        const meta = JSON.parse(row.body);
        if (
          !meta.live ||
          (!liveStates.includes(meta.status) &&
            meta.status !== "Scheduled" &&
            meta.review !== "Pending")
        )
          continue;
        const r = s.rec("voice", row.ref);
        if ((r.localVoiceRevision || null) !== (cfg.localVoiceRevision || null)) continue;
        if (r.review === "Pending" && !firm(cfg.firm).paused) {
          try {
            await audio(s, r);
          } catch {
            s.update("voice", s.rec("voice", r.ref), {
              review: "Manual review",
            });
          }
          break;
        }
        if (liveStates.includes(r.status) && now() - r.due > 15 * minutes) {
          tx(() => s.finish(options.localVoiceTest ? { ...r, dialError: r.dialError || "No final signed status callback received. Check Twilio Calls Log, the HTTPS proxy and /voice/{call-reference}/status. No automatic redial." } : r, "Review"));
          continue;
        }
        if (r.status !== "Scheduled" || r.due > now()) continue;
        if (
          (r.provider || "twilio") !== provider ||
          !s.permitted(r) ||
          now() - r.due > 10 * minutes
        ) {
          tx(() => s.finish(r, "Suppressed"));
          continue;
        }
        s.update("voice", r, { status: "Dialing", ...(options.localVoiceTest ? { providerAttempted: true, dialStarted: now() } : {}) });
        try {
          if (exotel) {
            const host =
              cfg.region === "india" ? "api.in.exotel.com" : "api.exotel.com";
            const response = await (options.voiceFetch || fetch)(
              "https://" +
                host +
                "/v1/Accounts/" +
                cfg.sid +
                "/Calls/connect.json",
              {
                method: "POST",
                redirect: "error",
                signal: AbortSignal.timeout(12000),
                headers: {
                  Authorization:
                    "Basic " +
                    Buffer.from(cfg.key + ":" + cfg.token).toString("base64"),
                },
                body: new URLSearchParams({
                  From: cfg.agent,
                  To: "+" + r.phone,
                  CallerId: cfg.from,
                  Record: "false",
                  TimeOut: "25",
                }),
              },
            );
            const sid = response.ok && (await response.json()).Call?.Sid;
            check(
              typeof sid === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(sid),
            );
            const current = s.rec("voice", r.ref);
            if (current?.status === "Dialing")
              s.update("voice", current, { sid, status: "Submitted" });
            break;
          }
          if (r.speaker) {
            if (indicVoice(r.speaker))
              await prime(
                r,
                all(
                  "SELECT u.*,i.name FROM units u JOIN items i ON i.id=u.project AND i.firm=u.firm WHERE u.firm=? AND u.held IS NULL AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.unit=u.id AND d.closed IS NULL) ORDER BY u.price LIMIT 3",
                  cfg.firm,
                ),
              );
            const intro = indicVoice(r.speaker)
              ? welcome(r.speaker, r.record)
              : await audioFor(r, greeting(r));
            const current = s.rec("voice", r.ref);
            if (current?.status !== "Dialing") break;
            if (!s.permitted(current) || now() - r.due > 10 * minutes) {
              tx(() => s.finish(current, "Suppressed"));
              break;
            }
            saveAudio(greetings, r.ref, intro, 90000);
          }
          const latest = s.rec("voice", r.ref);
          if (options.localVoiceTest && (latest.status !== "Dialing" || !s.permitted(latest))) {
            if (latest.status === "Dialing") tx(() => s.finish(latest, "Suppressed"));
            break;
          }
          const call = await client.calls.create({
            to: "+" + r.phone,
            from: cfg.from,
            url: route(r, "answer"),
            method: "POST",
            timeout: 25,
            timeLimit: 300,
            statusCallback: route(r, "status"),
            statusCallbackEvent: options.localVoiceTest ? ["initiated", "ringing", "answered", "completed"] : ["completed"],
            statusCallbackMethod: "POST",
            ...(options.localVoiceTest ? { record: false } : {}),
            ...(r.record
              ? {
                  record: true,
                  recordingStatusCallback: route(r, "recording"),
                  recordingStatusCallbackEvent: ["completed"],
                }
              : {}),
          });
          if (options.localVoiceTest) check(/^CA[0-9a-f]{32}$/i.test(call.sid), "Twilio call acceptance was not confirmed.", 502);
          const current = s.rec("voice", r.ref);
          if (current.status === "Dialing")
            s.update("voice", current, { sid: call.sid, status: options.localVoiceTest ? "Accepted" : "Ringing", ...(options.localVoiceTest ? { providerStatus: call.status || "queued", providerAcceptedAt: now() } : {}) });
        } catch {
          const current = s.rec("voice", r.ref);
          if (current.status === "Dialing")
            tx(() => s.finish(options.localVoiceTest ? { ...current, dialError: "Twilio did not confirm acceptance. No automatic redial. Check Twilio Calls Log and the Voice callback routes." } : current, "Review"));
        }
        break;
      }
    } finally {
      working = false;
    }
  }
  async function hook(req, res) {
    // Per-turn bearer URL. No lead data, transcript or stable asset path.
    const key = req.url.split("?")[0].match(/^\/voice\/clip\/([a-f0-9-]{36})\.wav$/)?.[1];
    if (key) {
      const item = clips.get(key);
      check(
        ready &&
          !exotel &&
          ["GET", "HEAD"].includes(req.method) &&
          item &&
          item.until > now(),
        "Audio unavailable",
        404,
      );
      const s = system(cfg.firm);
      function verified() {
        const r = s.rec("voice", item.ref);
        check(
          item.until > now() &&
            r?.live &&
            r.sid === item.sid &&
            r.status === item.status &&
            r.lines.length === item.turn &&
            (item.closing || s.permitted(r)),
          "Audio unavailable",
          404,
        );
        return r;
      }
      verified();
      if (item.pending) {
        const audio = await item.pending;
        const current = verified();
        if (!audio && !item.bytes) {
          if (!liveStates.includes(current.status))
            return res.writeHead(404).end();
          tx(() => s.finish(current, "Handoff"));
          item.status = "Handoff";
          item.closing = true;
          item.bytes = prompt(current.speaker, "team");
        } else if (audio) item.bytes = audio;
        delete item.pending;
      }
      res.writeHead(200, {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, no-store",
        "Content-Length": item.bytes.length,
        "X-Content-Type-Options": "nosniff",
      });
      return res.end(req.method === "HEAD" ? undefined : item.bytes);
    }
    const match = req.url.split("?")[0].match(
      /^\/voice\/([a-f0-9-]{36})\/(answer|status|recording|\d{1,2})$/,
    );
    check(
      ready &&
        !exotel &&
        match &&
        req.method === "POST" &&
        req.headers["content-type"]?.startsWith(
          "application/x-www-form-urlencoded",
        ),
    );
    let raw = "";
    req.setEncoding("utf8");
    for await (const data of req) {
      raw += data;
      check(raw.length < 32000);
    }
    const params = new URLSearchParams(raw),
      p = Object.fromEntries(params);
    check(
      params.size === Object.keys(p).length &&
        twilio.validateRequest(
          cfg.token,
          req.headers["x-twilio-signature"] || "",
          origin + req.url,
          p,
        ) &&
        p.AccountSid === cfg.sid &&
        /^CA[0-9a-f]{32}$/i.test(p.CallSid),
    );
    const [, ref, action] = match;
    let model = {};
    if (/^\d+$/.test(action) && !p.Digits && p.SpeechResult) {
      const current = system(cfg.firm).rec("voice", ref);
      check(current?.live && current.sid === p.CallSid);
      if (
        current.lines.length === +action &&
        liveStates.includes(current.status)
      ) {
        model = await (options.classify || classify)(
          p.SpeechResult.slice(0, 1800),
          indicVoice(current.speaker) ? 200 : 1800,
        );
      }
    }
    const s = system(cfg.firm);
    const output = tx(() => {
      let r = s.rec("voice", ref);
      check(
        r?.live &&
          (!r.sid || r.sid === p.CallSid) &&
          r.status !== "Scheduled" &&
          now() - r.due < 86400000,
      );
      if (!r.sid) {
        check((r.status === "Dialing" || (options.localVoiceTest && r.status === "Review" && r.providerAttempted)) && p.To === "+" + r.phone);
        r = s.update("voice", r, { sid: p.CallSid });
      }
      if (options.localVoiceTest) {
        check(r.localVoiceRevision === cfg.localVoiceRevision && p.To === "+" + r.phone && p.From === cfg.from, "Voice callback account, recipient or caller mismatch.", 403);
        if (r.status === "Review" && r.providerAttempted && action !== "status" && s.permitted(r)) r = s.update("voice", r, { status: "Dialing" });
      }
      if (action === "recording") {
        check(
          r.record &&
            /^RE[0-9a-f]{32}$/i.test(p.RecordingSid) &&
            p.RecordingStatus === "completed",
        );
        if (!r.recording)
          s.update("voice", r, {
            recording: p.RecordingSid,
            review: "Pending",
          });
        return "";
      }
      if (action === "status") {
        if (r.final) return "";
        if (options.localVoiceTest && ["queued", "initiated", "ringing", "in-progress"].includes(p.CallStatus)) {
          const state = { queued: "Accepted", initiated: "Accepted", ringing: "Ringing", "in-progress": "Connected" }[p.CallStatus];
          const rank = ["Dialing", "Accepted", "Ringing", "Connected"];
          s.update("voice", r, { providerStatus: p.CallStatus, lastStatusAt: now(),
            ...(rank.includes(r.status) && rank.indexOf(state) > rank.indexOf(r.status) ? { status: state } : {}) });
          return "";
        }
        if (options.localVoiceTest) check(["busy", "no-answer", "completed", "failed", "canceled"].includes(p.CallStatus), "Unknown Twilio terminal status.", 400);
        const seconds = Number(p.CallDuration || 0);
        check(Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= 3600);
        if (liveStates.includes(r.status) || (options.localVoiceTest && r.status === "Review" && r.providerAttempted))
          r = s.finish(
            r,
            ["busy", "no-answer"].includes(p.CallStatus)
              ? "Missed"
              : p.CallStatus === "completed"
                ? "Completed"
                : "Failed",
            seconds,
          );
        s.update("voice", r, {
          final: true,
          seconds,
          providerStatus: p.CallStatus,
          ...(options.localVoiceTest ? { lastStatusAt: now() } : {}),
        });
        return "";
      }
      const xml = new twilio.twiml.VoiceResponse();
      if (
        !liveStates.includes(r.status) ||
        !s.permitted(r) ||
        now() - r.due > 12 * minutes
      ) {
        xml.hangup();
        return xml.toString();
      }
      let message = greeting(r);
      if (action === "answer") {
        if (r.lines.length) {
          xml.hangup();
          return xml.toString();
        }
        r = s.update("voice", r, { status: "Connected", ...(options.localVoiceTest ? { answerAt: now() } : {}) });
      } else {
        const i = +action;
        check(i <= r.lines.length);
        if (i === r.lines.length) {
          const text =
            p.Digits === "9"
              ? "STOP"
              : p.Digits === "0"
                ? "human"
                : p.Digits === "1"
                  ? "CONFIRM"
                  : p.SpeechResult;
          if (!text) {
            xml.hangup();
            return xml.toString();
          }
          r = s.speak(r, text, model, p.Digits === "1");
        }
        message = r.lines.at(-1).answer;
      }
      const target = liveStates.includes(r.status)
        ? xml.gather({
            input: "speech dtmf",
            numDigits: 1,
            timeout: 6,
            speechTimeout: "auto",
            language: r.lang,
            action: route(r, r.lines.length),
            method: "POST",
          })
        : xml;
      if (r.speaker) return { xml, target, r, message };
      if (options.localVoiceTest) target.say(message); // Twilio account's Provider default TTS.
      else target.say({ language: r.lang, voice: voices[r.lang] }, message);
      xml.hangup();
      return xml.toString();
    });
    res.setHeader("Content-Type", "text/xml");
    if (typeof output === "object") {
      const { xml, target, r, message } = output;
      const closing = ["Handoff", "Stopped"].includes(r.status);
      let timer;
      try {
        const live = indicVoice(r.speaker);
        let prefix;
        const bytes = live
          ? action === "answer"
            ? greetings.get(r.ref) || welcome(r.speaker, r.record)
            : phoneReply(r, message, (bytes) => {
                prefix = bytes;
              })
          : greetings.get(action === "answer" ? r.ref : "") ||
            (await Promise.race([
              audioFor(
                r,
                closing
                  ? r.lang === "en-IN"
                    ? r.status === "Stopped"
                      ? "Calls stopped."
                      : "Our team will review your enquiry."
                    : r.status === "Stopped"
                      ? "कॉल बंद कर दी गई है।"
                      : "हमारी टीम आपकी सहायता करेगी।"
                  : message,
              ),
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(Error("Voice timeout")), 8500);
              }),
            ]));
        const fresh = s.rec("voice", r.ref);
        if (
          fresh?.sid === r.sid &&
          fresh.status === r.status &&
          fresh.lines.length === r.lines.length &&
          (closing || s.permitted(fresh))
        ) {
          function attach(audio, pending) {
            const token = randomUUID();
            saveAudio(
              clips,
              token,
              {
                ref: r.ref,
                sid: r.sid,
                status: r.status,
                turn: r.lines.length,
                closing,
                bytes: audio,
                pending,
                until: now() + 45000,
              },
              45000,
            );
            target.play(origin + "/voice/clip/" + token + ".wav");
          }
          if (bytes instanceof Promise) {
            attach(prefix || prompt(r.speaker, "hold"));
            const pending = Promise.race([
              bytes.catch(() => null),
              new Promise((resolve) =>
                setTimeout(() => resolve(null), 8000).unref(),
              ),
            ]);
            attach(null, pending);
          } else attach(bytes);
        } else return res.end("<Response><Hangup/></Response>");
      } catch {
        const current = s.rec("voice", ref);
        if (current && liveStates.includes(current.status))
          tx(() => s.finish(current, "Review"));
        return res.end("<Response><Hangup/></Response>");
      } finally {
        clearTimeout(timer);
      }
      xml.hangup();
      return res.end(xml.toString());
    }
    res.end(output);
  }
  function revoke(id, l) {
    const ctx = ops.context({ id }, { id: null }, false, null);
    for (const row of all(
      "SELECT ref FROM op_records WHERE firm=? AND lead=? AND kind='voice'",
      id,
      l,
    )) {
      const r = ctx.rec("voice", row.ref);
      if (r.status === "Scheduled" || liveStates.includes(r.status)) {
        ctx.update("voice", r, { status: "Suppressed", ended: now() });
        ctx.note(l, "Call permission withdrawn");
      }
    }
  }
  return { scope, hook, tick, revoke };
}

// Keep the hosted adapter unchanged. Local tests use immutable connection
// versions so callback validation cannot switch tokens/origins during a call.
export function communication(args) {
  const legacy = communicationCore(args), local = localVoiceTest(args), cores = new Map();
  function core(config) {
    const key = config.firm + "/" + config.localVoiceRevision;
    if (!cores.has(key)) cores.set(key, communicationCore({ ...args, options: {
      ...args.options, voice: config, localVoiceCallbackOrigin: config.callbackOrigin,
      localVoiceTest: { current: phone => local.current(config.firm, config.localVoiceRevision, phone) },
    } }));
    return cores.get(key);
  }
  function scope(f, u, team, crm) {
    const config = local.config(f.id), selected = config ? core(config) : legacy;
    const scope = selected.scope(f, u, team, crm);
    if (!local.runtime) return scope;
    return { ...scope, act(b, ...rest) {
      if (b.op === "start" && b.live === true) args.check(local.state(f.id).available,
        local.state(f.id).reason || "Local Twilio test setup is required.", 409);
      const result = scope.act(b, ...rest);
      if (b.op === "state") {
        const setup = local.state(f.id);
        return { ...result, live: result.live && setup.available, callSetup: setup };
      }
      return result;
    } };
  }
  async function tick() {
    await legacy.tick();
    for (const config of local.active()) await core(config).tick();
  }
  async function hook(req, res, localGateway = false) {
    const ref = /^\/voice\/([a-f0-9-]{36})\//.exec(req.url.split("?")[0])?.[1];
    const row = ref && args.one("SELECT firm,body FROM op_records WHERE kind='voice' AND ref=?", ref);
    const record = row && JSON.parse(row.body);
    if (record?.localVoiceRevision) {
      args.check(local.runtime && localGateway, "Local test callbacks require the Voice-only listener.", 403);
      const config = local.version(row.firm, record.localVoiceRevision);
      args.check(config && config.callbackOrigin === record.callbackOrigin, "Local Voice callback setup unavailable.", 404);
      return core(config).hook(req, res);
    }
    return legacy.hook(req, res);
  }
  return { scope, hook, tick, revoke: legacy.revoke, localVoiceAct: local.act,
    localVoiceRuntime: local.runtime, voiceGateway: local.gateway };
}
