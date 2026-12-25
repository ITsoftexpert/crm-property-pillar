const VoiceDesk = (() => {
  const e = (x) => esc(x ?? ""),
    when = (t) =>
      new Date(t).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      });
  const hide = (k, v) =>
    '<input type="hidden" name="' + k + '" value="' + e(v) + '">';
  const form = (op, fields, label) =>
    '<form class="opform" data-comm="' +
    op +
    '">' +
    fields +
    "<button>" +
    e(label) +
    "</button></form>";
  const check = (name, label) =>
    '<label class="check"><input type="checkbox" name="' +
    name +
    '" ' +
    (name === "consent" ? "required" : "") +
    ">" +
    label +
    "</label>";
  const card = (title, body) =>
    "<article><h3>" + e(title) + "</h3>" + body + "</article>";
  const badge = (x) => "<em>" + e(x) + "</em>";
  const empty = (x) => '<p class="vc-empty">' + e(x) + "</p>";
  const report = (a) =>
    a
      ? "<p><strong>" +
        e(a.summary) +
        "</strong><br>" +
        e(a.next) +
        (a.intent ? " · Local model suggested " + e(a.intent) : "") +
        "</p>"
      : "";
  const tabs = ["Calls", "Recording analysis", "WhatsApp files", "Journeys"];
  const stages = [
    ["Enquiry", "Lead", "Hot"],
    [
      "Conversation",
      "CallMissed",
      "CallCompleted",
      "AdvisorNeeded",
      "RecordingAnalyzed",
    ],
    ["Visit and offer", "QuoteReady", "Visit", "VisitFeedback", "EOIVerified"],
    [
      "Onboarding",
      "BookingConfirmed",
      "DocumentReceived",
      "LoanChecklist",
      "LoanOverdue",
    ],
    ["Collections", "DemandIssued", "PaymentReminder", "PaymentReceived"],
  ];
  let tab = 0,
    workspace,
    working = false,
    recorder,
    stream;
  function stop() {
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
    }
    stream?.getTracks().forEach((t) => t.stop());
    stream = recorder = null;
  }
  function view() {
    if (workspace !== s.f.id) {
      workspace = s.f.id;
      tab = 0;
    }
    const d = s.comm;
    const lead = (id) =>
      e(s.crm.leads.find((x) => x.id === id)?.name || "Buyer") + " #" + id;
    const people =
      '<label>CRM buyer<select required name="lead">' +
      s.crm.leads
        .map((l) => '<option value="' + l.id + '">' + lead(l.id) + "</option>")
        .join("") +
      "</select></label>";
    const language =
      '<label>Voice language<select name="lang"><option value="en-IN">English · India</option><option value="hi-IN">Hindi</option><option value="hinglish">Hinglish</option></select></label>';
    const realPeople = d.localTest
      ? '<label>Verified test buyer<select required name="lead"><option value="">Choose the test buyer</option>' +
        s.crm.leads.filter(l => "+" + l.phone === d.callSetup?.recipient).map(l => '<option value="' + l.id + '">' + lead(l.id) + " · +" + e(l.phone) + "</option>").join("") + "</select></label>"
      : people;
    const sessionLanguage = ["hi", "hindi"].includes(
      window.PillarVoice?.prefs().listen,
    )
      ? language.replace(
          window.PillarVoice.prefs().listen === "hi"
            ? 'value="hinglish"'
            : 'value="hi-IN"',
          (v) => v + " selected",
        )
      : language;
    const left =
      "<p>Local sessions use real CRM data, credits and workflows. Use a test lead. No number is dialled.</p>" +
      form(
        "start",
        people +
          sessionLanguage +
          window.PillarVoice.picker(
            "Practice voice",
            "My voice settings",
            window.PillarVoice.prefs().listen === "auto"
              ? "en"
              : window.PillarVoice.prefs().listen,
          ),
        "Start local session",
      );
    const dial = d.live
      ? card(
          d.provider === "exotel"
            ? "Schedule Exotel agent call"
            : "Schedule outbound call",
          "<p>Only allowlisted numbers. One call per day. Time uses this device’s time zone.</p>" +
            (d.localTest ? "<p>Local test · From " + e(d.callSetup.from) + " → " + e(d.callSetup.recipient) + ". Provider default voice, recording off. Readiness does not verify the public forward.</p>" +
              (!s.crm.leads.some(l => "+" + l.phone === d.callSetup.recipient) ? "<p>Create the CRM test lead with the saved verified +91 number before authorizing.</p>" : "") : "") +
            form(
              "start",
              hide("live", "yes") +
                realPeople +
                language +
                (d.localTest
                  ? '<label>Customer call voice<select name="speaker"><option value="">Provider default</option></select></label>'
                  : d.provider === "exotel"
                  ? ""
                  : window.PillarVoice.picker(
                      "Customer call voice",
                      "Provider default",
                    )) +
                '<label>When · blank calls now<input name="due" type="datetime-local"></label><label>Permission reference<input name="evidence" maxlength="180" required></label>' +
                (d.localTest
                  ? "<p>Recording off for the local Twilio test.</p>"
                  : d.provider === "exotel"
                  ? ""
                  : check("record", "Record this call with prior permission")) +
                check(
                  "consent",
                  "Permission for this call and any recording is documented",
                ) +
                '<label>Type CALL to authorize<input name="confirm" pattern="CALL" required></label>',
              "Authorize call",
            ),
        )
      : card(
          "Outbound calls",
          "<p>" + e(d.callSetup?.reason || "Live calls require a verified number, private provider configuration, an allowlist and buyer permission.") + "</p>" +
            (d.callSetup?.runtime ? '<a href="/integrations#local-twilio-voice">Open local Twilio Voice setup</a>' : ""),
        );
    const calls = d.calls
      .map((r) => {
        const practice = r.status === "Practice";
        const key = hide("ref", r.ref);
        const rows = r.lines
          .map(
            (x) =>
              '<div class="vc-turn"><small>BUYER</small><p>' +
              e(x.buyer) +
              "</p><small>ASSISTANT</small><p>" +
              e(x.answer) +
              "</p></div>",
          )
          .join("");
        return (
          "<details " +
          (practice ? "open" : "") +
          "><summary>" +
          lead(r.lead) +
          " " +
          badge(r.status) +
          "</summary><p>" +
          when(r.due) +
          " · " +
          e(r.speechMode === "hi" ? "Hinglish" : r.lang) +
          (r.speaker
            ? " · " + e(window.PillarVoice.speakerName(r.speaker))
            : "") +
          (r.live
            ? r.provider === "exotel"
              ? " · Exotel"
              : " · Twilio"
            : " · Local") +
          " · " +
          (r.seconds ?? 0) +
          "s · Score " +
          (r.score ?? "—") +
          " " +
          e(r.review) +
          "</p>" +
          (r.localVoiceRevision ? '<div class="vc-provider-status"><p>Provider acceptance: ' + (r.sid ? "Accepted" : "Unconfirmed") + (r.sid ? " · Call SID: " + e(r.sid) : "") + '</p><p>Answer callback: ' + (r.answerAt ? e(when(r.answerAt)) : "Not received") + " · Final status callback: " + (r.final ? e(r.providerStatus || "Received") : "Pending") + (r.lastStatusAt ? " · Last callback " + e(when(r.lastStatusAt)) : "") + '</p><p>Voice callback origin: ' + e(r.callbackOrigin) + '</p>' + (r.dialError ? '<p class="vc-error">' + e(r.dialError) + '</p>' : "") + (r.sid && !r.final ? '<p>Acceptance does not mean the call completed. If Twilio shows Completed, check its Call SID → Request Inspector/webhook errors, your Voice-only HTTPS forward, and the status callback path. Refresh here after callbacks arrive.</p>' : "") + '</div>' : "") +
          rows +
          report(r.analysis) +
          (practice
            ? form(
                "turn",
                key +
                  '<label>Buyer reply<input name="text" required maxlength="1800" placeholder="2 BHK under 60 lakh"></label><button class="ghost" type="button" data-rec>Record reply</button>',
                "Send reply",
              ) +
              '<div class="vc-options">' +
              (r.lines.length
                ? '<button type="button" class="ghost" data-say="' +
                  r.ref +
                  '">Listen to reply</button>'
                : "") +
              (/press 1|1 दबाएं/.test(r.lines.at(-1)?.answer || "")
                ? form(
                    "turn",
                    key + hide("keypad", "yes") + hide("text", "CONFIRM"),
                    "Press 1 · confirm visit",
                  )
                : "") +
              "</div>"
            : "") +
          (practice || r.status === "Scheduled"
            ? form("end", key, practice ? "End session" : "Cancel call")
            : "") +
          "</details>"
        );
      })
      .join("");
    const uploads = d.docs
      .map((r) => {
        const key = hide("ref", r.ref);
        const candidates = d.loans.filter(
          (l) => l.lead === r.lead && l.missing.length,
        );
        return (
          "<details><summary>" +
          lead(r.lead) +
          " · " +
          e(r.label) +
          " " +
          badge(r.status) +
          "</summary><p>" +
          when(r.at) +
          " · " +
          r.pages +
          " text pages</p>" +
          (r.status === "Review"
            ? '<div class="vc-options">' +
              form("file", key, "Download for review") +
              form("dismiss", key, "Dismiss") +
              "</div>" +
              candidates
                .map((l) =>
                  form(
                    "attach",
                    key +
                      hide("loan", l.ref) +
                      "<label>" +
                      e(l.bank) +
                      '<select name="document">' +
                      l.missing
                        .map((x) => "<option>" + e(x) + "</option>")
                        .join("") +
                      "</select></label>",
                    "Attach to checklist",
                  ),
                )
                .join("")
            : "") +
          "</details>"
        );
      })
      .join("");
    const reviews = d.reviews
      .map(
        (r) =>
          "<details><summary>" +
          lead(r.lead) +
          " · " +
          when(r.at) +
          "</summary>" +
          report(r.analysis) +
          '<p class="vc-transcript">' +
          e(r.transcript) +
          "</p></details>",
      )
      .join("");
    const flows = s.automation.flows;
    const stageRows = stages
      .map(([name, ...events]) =>
        card(
          name,
          events
            .map((k) => {
              const w = flows.find((x) => x.name === "Journey · " + k);
              return (
                '<div class="vc-event">' +
                e(k) +
                badge(
                  w
                    ? w.status === "Published"
                      ? w.live
                        ? "Live"
                        : "Preview"
                      : w.status
                    : "Available",
                ) +
                "</div>"
              );
            })
            .join(""),
        ),
      )
      .join("");
    let body;
    if (tab === 0)
      body =
        "<div>" +
        card("Voice assistant", left) +
        card(
          "Director digest · 8 pm IST",
          d.evenings.map((r) => "<p>" + e(r.text) + "</p>").join("") ||
            "<p>Internal summary will appear after the next evening check.</p>",
        ) +
        dial +
        "</div>" +
        card(
          "Conversation history",
          calls || empty("Choose a buyer to begin."),
        );
    if (tab === 1)
      body =
        card(
          "Analyze a call",
          "<p>Whisper transcribes locally. Review the transcript before acting. Audio up to 10 minutes and 8 MB.</p>" +
            form(
              "record",
              people +
                '<label>Recording<input type="file" name="audio" required accept="audio/*"></label>' +
                check(
                  "consent",
                  "Permission to analyze this recording is documented",
                ),
              "Analyze recording",
            ),
        ) +
        card(
          "Transcripts and next steps",
          reviews || empty("Reviewed calls appear here."),
        );
    if (tab === 2)
      body =
        card("Document inbox", uploads || empty("No incoming files yet.")) +
        card(
          "Review policy",
          "<p>PDFs and images are held for owner review. Scan downloaded files before opening. Check the buyer and loan manually. Attaching a document does not verify identity or payment.</p>",
        );
    if (tab === 3)
      body =
        "<div>" +
        card(
          "Customer journey",
          "<p>Create 17 editable workflows. Internal tasks run in preview. Messages stay in preview. Existing triggers and plan limits leave extra templates in draft.</p>" +
            form("install", "", "Set up preview journeys") +
            btn("Open Automations", "nav", "Automations", "ghost"),
        ) +
        card(
          "Recent activity",
          s.automation.runs
            .filter((x) => stages.some((g) => g.includes(x.event)))
            .slice(0, 12)
            .map(
              (x) =>
                '<div class="vc-event">' +
                lead(x.lead) +
                " · " +
                e(x.event) +
                badge(x.status) +
                "</div>",
            )
            .join("") || empty("New events appear here."),
        ) +
        "</div><div>" +
        stageRows +
        "</div>";
    return (
      '<div class="opwrap vc"><div class="opbar"><div><small>SALES COMMUNICATION</small><h2>' +
      tabs[tab] +
      "</h2></div>" +
      btn("Refresh", "nav", "Communication", "ghost") +
      '</div><div class="opnav">' +
      tabs
        .map(
          (x, i) =>
            '<button type="button" data-vtab="' +
            i +
            '" class="' +
            (i === tab ? "" : "ghost") +
            '">' +
            x +
            "</button>",
        )
        .join("") +
      '</div><div class="opgrid">' +
      body +
      "</div></div>"
    );
  }
  function bytes(file) {
    if (!file.size || file.size > 8388608)
      throw Error("Choose audio up to 8 MB.");
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result.split(",")[1]);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }
  async function submit(f) {
    if (working) return;
    const data = new FormData(f),
      b = { op: f.dataset.comm, ...Object.fromEntries(data), workspace };
    if (
      ["install", "attach", "dismiss"].includes(b.op) &&
      !confirm("Confirm this change to the workspace?")
    )
      return;
    working = true;
    f.setAttribute("aria-busy", "true");
    const buttons = [...f.querySelectorAll("button")].map(button => [button, button.disabled, button.textContent]);
    buttons.forEach(([button]) => button.disabled = true);
    const button = f.querySelector('button:not([type="button"])');
    if (button) button.textContent = b.live ? "Authorizing once…" : "Saving…";
    try {
      for (const k of ["live", "record", "consent", "keypad"]) b[k] = !!b[k];
      if (b.due) b.due = new Date(b.due).getTime();
      if (b.audio) {
        msg("Transcribing locally…");
        b.bytes = await bytes(b.audio);
        delete b.audio;
      }
      const r = await api("comm", b);
      if (r.download) return ERP.download(r);
      await refresh();
      if (r.message) msg(r.message);
    } catch (err) {
      msg(err.message);
    } finally {
      working = false;
      f.removeAttribute("aria-busy");
      buttons.forEach(([button, disabled, label]) => { button.disabled = disabled; button.textContent = label; });
    }
  }
  async function click(el) {
    if (el.dataset.vtab !== undefined) {
      stop();
      tab = Number(el.dataset.vtab);
      render();
      return;
    }
    if (el.dataset.say) {
      const r = s.comm.calls.find((x) => x.ref === el.dataset.say);
      const voice = window.PillarVoice;
      const lang =
        r.speechMode ||
        (r.lang.startsWith("hi")
          ? voice.prefs().listen === "hi"
            ? "hi"
            : "hindi"
          : "en");
      voice.speak(
        r.lines.at(-1).answer,
        lang,
        (err) => {
          if (err) msg(err);
        },
        r.speaker
          ? {
              ...voice.prefs(),
              rate: 1,
              phone: true,
              speakers: {
                [lang]: r.speaker.startsWith("indic:")
                  ? r.speaker
                  : "kokoro:" + r.speaker,
              },
            }
          : voice.prefs(),
      );
      return;
    }
    if (recorder) {
      if (recorder.state === "recording") recorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !window.MediaRecorder)
      throw Error("Microphone unavailable.");
    const f = el.form,
      w = workspace;
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!f.isConnected) {
      stop();
      return;
    }
    const parts = [];
    recorder = new MediaRecorder(stream);
    const current = recorder;
    current.ondataavailable = (e) => parts.push(e.data);
    current.onstop = async () => {
      stop();
      el.textContent = "Record reply";
      if (!f.isConnected) return;
      try {
        msg("Transcribing…");
        const r = await api("media", {
          workspace: w,
          kind: "voice",
          language: window.PillarVoice?.prefs().mic,
          bytes: await bytes(new Blob(parts)),
        });
        f.elements.text.value = r.text;
        msg("Review the text before sending.");
      } catch (e) {
        msg(e.message);
      }
    };
    current.start();
    el.textContent = "Stop and transcribe";
    setTimeout(() => {
      if (recorder === current && current.state === "recording") current.stop();
    }, 110000);
  }
  window.addEventListener("pagehide", stop);
  return { view, submit, click, stop };
})();
