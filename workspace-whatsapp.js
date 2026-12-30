import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { workspaceSecretStore } from "./workspace-email.js";
import { whatsappTemplate } from "./channels.js";
import { permits } from "./monetization.js";

export function workspaceWhatsApp({ options, ops, firm, one, all, run, tx, now, check, install, canInstall, canChange, changeInbox, normalize }) {
  const vault = workspaceSecretStore(options.workspaceEmailKey || options.mfaKey, "pillar-workspace-whatsapp");
  const d = id => ops.context(firm(id), { id: null }, true, null);
  const record = id => d(id).rec("workspaceWA", "meta");
  const save = (id, r) => d(id).save("workspaceWA", "meta", null, null, r, true);
  const fail = (message, field = "action", status = 400) => { throw Object.assign(Error(message), { status, workspaceWAField: field }); };
  function secrets(id, r) {
    if (r?.sealed) {
      try { return JSON.parse(vault.open(id, r.sealed)); }
      catch { fail("Saved WhatsApp credentials could not be read. Replace them in Integrations.", "action", 503); }
    }
    const c = options.inboxFor?.(id);
    return { token: c?.token || "", secret: c?.secret || "", verify: c?.verify || "" };
  }
  function allowedOwner(id, actor) {
    const f = firm(id);
    return f && !f.paused && (!f.expires || f.expires > now()) &&
      one("SELECT user FROM members WHERE firm=? AND user=? AND role='Owner'", id, actor) &&
      (!options.requireAdminMFA || one("SELECT uid FROM factors WHERE uid=?", actor));
  }
  function config(id) {
    const r = record(id);
    if (!r || !vault.ready || !allowedOwner(id, r.actor)) return null;
    try { return { ...secrets(id, r), number: r.number, version: r.version, firm: id, revision: r.revision }; }
    catch { return null; }
  }
  const ready = (id, flow) => {
    const r = record(id);
    return !!(config(id) && r.enabled?.[flow] && r.allowed?.length && (flow === "ai" ? r.senderChecked && permits(firm(id), "whatsapp_ai") && firm(id).plan !== "Free" : r.checked?.[flow]));
  };
  const otpSending = new Map();
  const inboxConfig = (id, r, c) => ({ ...c, workspaceManaged: true, send: !!r.enabled?.ai,
    guard: phone => ready(id, "ai") && record(id)?.revision === r.revision && r.allowed.includes(phone) });
  function bind(id) {
    const c = config(id), r = record(id);
    if (!c) return;
    install(id, inboxConfig(id, r, c));
  }
  function state(id, origin) {
    const r = record(id), inherited = options.inboxFor?.(id), c = secrets(id, r);
    return { canChangeSender: !!(r && canChange(id, r.number, r.number, r.revision)), ready: vault.ready, revision: r?.revision || null, number: r?.number || inherited?.number || "", version: r?.version || inherited?.version || "",
      waba: r?.waba || "", otpTemplate: r?.otpTemplate || "", brochureTemplate: r?.brochureTemplate || "", language: r?.language || "en_US", senderChecked: !!r?.senderChecked, displayPhone: r?.displayPhone || "",
      hasToken: !!c.token, hasSecret: !!c.secret, hasVerify: !!c.verify,
      allowedPhones: (r?.allowed || []).map(p => "+" + p).join("\n"), checked: r?.checked || {},
      enabled: r?.enabled || { otp: false, brochure: false, ai: inherited?.send === true },
      readiness: Object.fromEntries(["otp", "brochure", "ai", "welcome"].map(flow => [flow, ready(id, flow)])),
      qualification: { enabled: false, idleMinutes: 30, welcomeTemplate: "", welcomeLanguage: "en_US", ...(r?.qualification || {}) }, geminiReady: !!options.qualification?.ready, geminiModel: options.qualification?.model || "gemini-3.5-flash-lite",
      message: r?.message || "", webhook: new URL("/whatsapp/" + id, origin).href,
      projects: all("SELECT s.project,i.name FROM op_sites s JOIN items i ON i.id=s.project AND i.firm=s.firm WHERE s.firm=? ORDER BY i.name", id).map(p => ({ ...p, uploaded: !!d(id).rec("waBrochureAsset", p.project) })),
      enquiryJobs: ['waEnquiryWelcome','waQualJob','waQualSession'].flatMap(kind=>d(id).many(kind).map(j=>({...j,kind}))).sort((a,b)=>(b.updated||b.at)-(a.updated||a.at)).slice(0,60).map(j=>({kind:j.kind,enquiry:j.enquiry,project:j.project,status:j.status,delivery:j.replyTurn ? one('SELECT delivery FROM turns WHERE firm=? AND id=?',id,j.replyTurn)?.delivery : null,reason:j.reason||'',at:j.updated||j.at})),
      aiUsage: d(id).many('waAIUsage').slice(-40).reverse().map(j=>({model:j.model,enquiry:j.enquiry,outcome:j.outcome,inputTokens:j.inputTokens,outputTokens:j.outputTokens,at:j.at})),
      deliveries: d(id).many("waBrochure").slice(-60).reverse().map(j => ({ ref: j.ref, project: j.project, lead: j.lead, status: j.status, reason: j.reason || "", at: j.at })),
    };
  }
  function act(id, u, b, origin, authorize = () => {}) {
    if (b.op === "state" || b.op === "authorize") return state(id, origin);
    check(allowedOwner(id, u.id), "Current workspace owner verification required.", 403);
    if (!vault.ready) fail("Private workspace credential storage is unavailable.", "action", 503);
    const r = record(id);
    if (b.revision !== (r?.revision || null)) fail("Settings changed. Refresh WhatsApp setup before continuing.", "action", 409);
    const finish = () => state(id, origin);
    if (b.op === "qualification") {
      check(r, "Save the workspace WhatsApp sender first.", 400);
      const idleMinutes = Number(b.idleMinutes), welcomeTemplate = String(b.welcomeTemplate || "").trim(), welcomeLanguage = String(b.welcomeLanguage || "en_US").trim();
      check(Number.isInteger(idleMinutes) && idleMinutes >= 1 && idleMinutes <= 1440, "Idle closing must be 1 to 1440 minutes.", 400);
      check(!welcomeTemplate || ![r.otpTemplate,r.brochureTemplate].includes(welcomeTemplate), 'Use a separate text-only enquiry welcome template, not the OTP or brochure template.', 400);
      check((!welcomeTemplate || /^[a-z0-9_]{1,120}$/.test(welcomeTemplate)) && /^[a-z]{2}(?:_[A-Z]{2})?$/.test(welcomeLanguage), "Check the exact welcome template name and language.", 400);
      check(b.enabled !== true || (options.qualification?.ready && r.senderChecked && r.enabled.ai), "Configure server Gemini settings and enable the authorized AI Sales sender first.", 400);
      const sameTemplate = r.qualification?.welcomeTemplate === welcomeTemplate && r.qualification?.welcomeLanguage === welcomeLanguage;
      save(id, { ...r, qualification: { enabled: b.enabled === true, idleMinutes, welcomeTemplate, welcomeLanguage, epoch: randomUUID() },
        checked: { ...r.checked, welcome: sameTemplate && r.checked?.welcome }, enabled: { ...r.enabled, welcome: sameTemplate && !!r.enabled?.welcome }, message: "Qualification settings saved without sending. Check and enable the welcome template separately." });
      return finish();
    }
    if (b.op === "save" || b.op === "change-sender") {
      const switching = b.op === "change-sender";
      const str = name => typeof b[name] === "string" ? b[name].trim() : "";
      const number = str("number"), waba = str("waba"), version = str("version"), language = str("language");
      if (!/^\d{5,30}$/.test(number)) fail("Enter the Meta Phone Number ID, rather than the public phone number.", "number");
      if (!/^\d{5,30}$/.test(waba)) fail("Enter your WhatsApp Business Account ID.", "waba");
      if (!/^v\d{1,3}\.\d+$/.test(version)) fail("Enter your supported Meta Graph API version, for example vNN.0.", "version");
      if (!/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) fail("Use the exact approved template language, for example en_US.", "language");
      for (const field of ["otpTemplate", "brochureTemplate"]) if (str(field) && !/^[a-z0-9_]{1,100}$/.test(str(field))) fail("Use the exact Meta template name.", field);
      if (str("otpTemplate") && str("otpTemplate") === str("brochureTemplate")) fail("OTP and Brochure + Maps must use separate templates.", "brochureTemplate");
      if (switching) {
        check(r && b.confirm === "CHANGE" && b.currentNumber === r.number, "Confirm the current and proposed sender before changing it.", 409);
        if (number === r.number) fail("Use Save WhatsApp settings to edit the existing sender.", "number");
        if (!str("token")) fail("Enter the access token authorized for the proposed sender.", "token");
        check(canChange(id, r.number, number, r.revision), "The current manual inbox or proposed sender is assigned elsewhere. Refresh and check the connection before changing it.", 409);
      }
      const old = secrets(id, r), credentials = {};
      for (const field of ["token", "secret", "verify"]) {
        credentials[field] = str(field) || old[field];
        if (!credentials[field] || !/^[\x21-\x7e]{8,4096}$/.test(credentials[field])) fail("Enter the required Meta credential, or leave blank to retain the saved value.", field);
      }
      let phones;
      try {
        check(typeof b.allowedPhones === "string" && b.allowedPhones.length <= 2000);
        const rows = b.allowedPhones.split(/[\r\n,;]+/).map(p => p.trim()).filter(Boolean);
        check(rows.length > 0 && rows.length <= 30);
        phones = [...new Set(rows.map(p => { check(p.length <= 40); const v = normalize(p); check(/^[1-9]\d{7,14}$/.test(v)); return v; }))];
      } catch { fail("Enter 1–30 authorized test phones with country code, one per line.", "allowedPhones"); }
      if (switching) return async () => {
        authorize();
        const metadata = async (url, field) => {
          try {
            const response = await (options.transport || fetch)(url, { headers: { Authorization: "Bearer " + credentials.token }, redirect: "error", signal: AbortSignal.timeout(10000) });
            if (!response.ok) fail("Meta could not read the proposed Messaging Account metadata. Check the token's account access and business/template-read permissions.", field);
            const value = await response.json();
            if (!Array.isArray(value.data)) fail("Meta metadata could not be verified. The existing sender has been kept.", field);
            return value.data;
          } catch (error) {
            if (error.workspaceWAField) throw error;
            fail("Meta validation could not complete. The existing sender has been kept; retry after checking access.", "action", 503);
          }
        };
        const base = "https://graph.facebook.com/" + version + "/" + waba;
        const numbers = await metadata(base + "/phone_numbers?fields=id,display_phone_number&limit=100", "waba");
        const sender = numbers.find(value => value?.id === number);
        if (!sender) fail("The proposed Phone Number ID was not found under this Messaging Account. Check both IDs and token access.", "number");
        // Reading templates verifies permission, not approval of any template.
        await metadata(base + "/message_templates?fields=name,language,status,category,components&limit=1", "token");
        authorize();
        const next = { number, waba, version, language, otpTemplate: str("otpTemplate"), brochureTemplate: str("brochureTemplate"), allowed: phones,
          sealed: vault.seal(id, JSON.stringify(credentials)), actor: u.id, revision: randomUUID(), otpEpoch: randomUUID(), checked: {},
          senderChecked: true, displayPhone: typeof sender.display_phone_number === "string" ? sender.display_phone_number.slice(0, 40) : "",
          enabled: { otp: false, brochure: false, ai: false }, message: "Sender changed. Outbound flows are disabled; check templates before enabling. Old queued work was not transferred." };
        changeInbox(id, r.number, r.revision, inboxConfig(id, next, { ...credentials, firm: id, number, version, revision: next.revision }), () => {
          const current = record(id);
          check(allowedOwner(id, u.id) && current?.revision === r.revision && current.number === r.number, "Settings or owner changed during validation. Refresh before trying again.", 409);
          check(!(otpSending.get(id) > 0), "A buyer code is still being sent. Wait for it to finish before changing sender.", 409);
          check(!one("SELECT r.id FROM turns r JOIN threads t ON t.id=r.thread AND t.firm=r.firm WHERE r.firm=? AND t.channel='WhatsApp' AND r.delivery='Sending' LIMIT 1", id) &&
            !d(id).many("waBrochure").some(job => job.number === r.number && job.status === "Sending") &&
            !d(id).many("waEnquiryWelcome").some(job => job.number === r.number && job.status === "Sending"), "An old-sender delivery is in progress. Wait or reconcile its outcome before changing sender.", 409);
          run("UPDATE turns SET delivery='Suppressed' WHERE firm=? AND delivery='Pending' AND thread IN (SELECT t.id FROM threads t JOIN wa_contact c ON c.thread=t.id WHERE t.firm=? AND t.channel='WhatsApp' AND c.number=?)", id, id, r.number);
          for (const job of d(id).many("waBrochure").filter(job => job.number === r.number && job.status === "Queued"))
            d(id).update("waBrochure", job, { status: "Skipped", reason: "Sender changed before dispatch; not transferred to the new sender.", updated: now() });
          for (const job of d(id).many('waEnquiryWelcome').filter(job=>job.number===r.number&&job.status==='Queued')) d(id).update('waEnquiryWelcome',job,{status:'Skipped',reason:'Sender changed; welcome not transferred.',updated:now()});
          save(id, next);
          d(id).note(null, "Changed workspace WhatsApp sender; outbound flows paused and template checks cleared");
        });
        return finish();
      };
      check(canInstall(id, number), "This workspace or phone sender is already assigned to another active inbox. Keep its existing sender or unlink that connection first.", 409);
      save(id, { number, waba, version, language, otpTemplate: str("otpTemplate"), brochureTemplate: str("brochureTemplate"), allowed: phones,
        sealed: vault.seal(id, JSON.stringify(credentials)), actor: u.id, revision: randomUUID(), otpEpoch: randomUUID(), checked: {}, enabled: { otp: false, brochure: false, ai: false }, message: "Saved without sending. Check templates, then enable the required flows." });
      d(id).note(null, "Saved workspace WhatsApp setup; sends paused pending explicit enable");
      return () => { bind(id); return finish(); };
    }
    if (b.op === "brochure") {
      const p = one("SELECT id FROM items WHERE firm=? AND id=? AND kind='projects'", id, Number(b.project));
      if (!p || b.approved !== true) fail("Select the project and confirm this is its approved brochure PDF.");
      const file = d(id).upload(b.pdf, "brochure", null, p.id);
      const media = d(id).download(file, x => x.project === p.id && x.category === "brochure");
      if (media.mime !== "application/pdf") fail("Upload a PDF brochure, up to 2 MB.");
      d(id).save("waBrochureAsset", p.id, null, p.id, { file, approved: true }, true);
      d(id).note(null, "Approved WhatsApp brochure PDF saved for project #" + p.id);
      return finish();
    }
    if (b.op === "reconcile") {
      const job = d(id).rec("waBrochure", String(b.ref));
      check(job && ["Review", "Sending"].includes(job.status) && b.confirm === "CHECKED" && ["Accepted", "Failed", "Delivered"].includes(b.outcome), "Check the uncertain delivery in Meta first.", 409);
      d(id).update("waBrochure", job, { status: b.outcome, reason: "Owner reconciled against Meta; no resend permitted." });
      d(id).note(job.lead, "Brochure delivery reconciled: " + b.outcome + " · enquiry #" + job.ref);
      return finish();
    }
    if (!r) fail("Save the workspace sender first.");
    if (b.op === "enable" || b.op === "disable") {
      if (!["otp", "brochure", "ai", "welcome"].includes(b.flow)) fail("Choose the WhatsApp flow.");
      if (b.op === "enable" && b.flow !== "ai" && !r.checked?.[b.flow]) fail("Check the approved template successfully before enabling this flow.");
      if (b.op === "enable" && b.flow === "ai") check(permits(firm(id), "whatsapp_ai") && firm(id).plan !== "Free", "AI Sales requires an active eligible workspace plan.", 403);
      if (b.op === "enable" && b.flow === "ai" && !r.senderChecked) fail("Check the sender using Check approved templates before enabling AI Sales replies.");
      save(id, { ...r, ...(b.flow === "otp" ? { otpEpoch: randomUUID() } : {}), enabled: { ...r.enabled, [b.flow]: b.op === "enable" } });
      return () => { bind(id); return finish(); };
    }
    if (b.op !== "check") fail("Unknown WhatsApp setup action.");
    return async () => {
      const c = config(id), checked = {}, errors = [];
      authorize();
      let senderValid = false, displayPhone = "";
      try {
        const response = await (options.transport || fetch)("https://graph.facebook.com/" + c.version + "/" + r.waba + "/phone_numbers?fields=id,display_phone_number&limit=100", { headers: { Authorization: "Bearer " + c.token }, redirect: "error", signal: AbortSignal.timeout(10000) });
        const sender = response.ok && (await response.json()).data?.find(p => p.id === r.number);
        senderValid = !!sender;
        displayPhone = typeof sender?.display_phone_number === "string" ? sender.display_phone_number.slice(0, 40) : "";
      } catch {}
      if (!senderValid) errors.push("Sender could not be verified under this Business Account ID; check sender ownership and Meta management-read permissions");
      for (const flow of ["otp", "brochure", "welcome"]) {
        const name = flow === "welcome" ? r.qualification?.welcomeTemplate : r[flow === "otp" ? "otpTemplate" : "brochureTemplate"];
        if (flow === "welcome" && !name) continue;
        if (!name) { errors.push(flow + ": template name missing"); continue; }
        try {
          check(senderValid);
          const response = await (options.transport || fetch)("https://graph.facebook.com/" + c.version + "/" + r.waba + "/message_templates?name=" + encodeURIComponent(name) + "&fields=name,language,status,category,components&limit=100", {
            headers: { Authorization: "Bearer " + c.token }, redirect: "error", signal: AbortSignal.timeout(10000) });
          check(response.ok);
          const template = (await response.json()).data?.find(t => t.name === name && t.language === (flow === "welcome" ? r.qualification?.welcomeLanguage : r.language) && t.status === "APPROVED");
          check(template);
          const components = template.components || [], body = components.find(v => v.type === "BODY"), header = components.find(v => v.type === "HEADER"), buttons = components.find(v => v.type === "BUTTONS")?.buttons || [];
          const params = [...new Set((body?.text?.match(/\{\{\d+\}\}/g) || []))].sort().join(",");
          if (flow === "otp") check(template.category === "AUTHENTICATION" && !header && params === "{{1}}" && buttons.length === 1 &&
            ((buttons[0].type === "OTP" && buttons[0].otp_type === "COPY_CODE") || (buttons[0].type === "URL" && /^https:\/\/www\.whatsapp\.com\/otp\//.test(buttons[0].url || ""))));
          else if (flow === "welcome") check(template.category !== "AUTHENTICATION" && !header && params === "{{1}}" && !buttons.length);
          else check(template.category !== "AUTHENTICATION" && header?.format === "DOCUMENT" && params === "{{1}},{{2}}" && !buttons.length && !components.some(v => v.type === "FOOTER" && /\{\{/.test(v.text || "")));
          checked[flow] = true;
        } catch { errors.push(flow + ": require an approved matching language/template layout and Meta template-read permission"); }
      }
      check(allowedOwner(id, u.id) && record(id)?.revision === r.revision, "Settings or owner session changed. Check again.", 409);
      authorize();
      tx(() => save(id, { ...record(id), checked, senderChecked: senderValid, displayPhone, otpEpoch: randomUUID(), enabled: { ...record(id).enabled, otp: false, brochure: false }, message: errors.length ? errors.join(". ") : "Both templates checked. Enable the flows you need." }));
      return finish();
    };
  }
  function prepareOTP(id, phone) {
    const r = record(id);
    if (!ready(id, "otp")) throw Object.assign(Error("WhatsApp buyer codes need setup or enablement in workspace Integrations."), { status: 409, portalField: "action" });
    if (!r.allowed.includes(phone)) throw Object.assign(Error("This phone is outside the authorized WhatsApp test setup. Ask the project team to add it."), { status: 403, portalField: "phone" });
    return r.revision + ":" + r.otpEpoch;
  }
  const validOTP = (id, phone, revision) => ready(id, "otp") && record(id).revision + ":" + record(id).otpEpoch === revision && record(id).allowed.includes(phone);
  async function sendOTP(id, phone, code, revision) {
    const r = record(id), parameters = [{ type: "text", text: code }];
    otpSending.set(id, (otpSending.get(id) || 0) + 1);
    try {
      return await whatsappTemplate(options.transport || fetch, config(id), { phone, template: r.otpTemplate, language: r.language,
        components: [{ type: "body", parameters }, { type: "button", sub_type: "url", index: "0", parameters }], canSend: () => validOTP(id, phone, revision) });
    } finally { const count = otpSending.get(id) - 1; if (count) otpSending.set(id, count); else otpSending.delete(id); }
  }
  function asset(id, site) {
    const uploaded = d(id).rec("waBrochureAsset", site.project);
    if (uploaded?.approved) return { file: uploaded.file };
    try {
      const url = new URL(site.brochure);
      check(url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash && !isIP(url.hostname) && url.hostname.includes(".") && !/\.(local|localhost|internal|test)$/i.test(url.hostname) && /\.pdf$/i.test(url.pathname));
      return { link: url.href };
    } catch { throw Error("Approved project brochure PDF missing. Upload the approved PDF or save its public HTTPS .pdf URL."); }
  }
  function queue(id, site, enquiry, phone, consent, duplicate) {
    const ctx = d(id), ref = String(enquiry.id);
    if (ctx.rec("waBrochure", ref)) return;
    ctx.save("waConsent", ref, enquiry.lead, site.project, { enquiry: enquiry.id, phone, granted: consent === true, purpose: "One project brochure and location", timestamp: now() });
    let reason = "", media;
    try {
      check(consent === true, "No brochure consent provided.");
      check(!duplicate, "Duplicate callback within the existing one-minute enquiry window; no second brochure queued.");
      check(ready(id, "brochure"), "WhatsApp brochure sender/template is not checked and enabled.");
      check(record(id).allowed.includes(phone), "Phone is outside the authorized WhatsApp test setup.");
      check(!one("SELECT id FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp' AND mode='Stopped'", id, enquiry.lead), "Buyer has opted out on WhatsApp.");
      check(Array.isArray(site.coords) && site.coords.length === 2 && site.coords.every(Number.isFinite) && Math.abs(site.coords[0]) <= 90 && Math.abs(site.coords[1]) <= 180, "Project coordinates are missing or invalid.");
      media = asset(id, site);
    } catch (error) { reason = error.message || "Brochure prerequisites unavailable."; }
    const r = record(id);
    ctx.save("waBrochure", ref, enquiry.lead, site.project, { status: reason ? "Skipped" : "Queued", reason, phone, enquiry: enquiry.id,
      revision: r?.revision || null, number: r?.number || null, media: media || null, coords: site.coords, projectName: site.name, attempted: false, updated: now() });
    ctx.note(enquiry.lead, "WhatsApp Brochure + Maps: " + (reason ? "Skipped · " + reason : "Queued") + " · enquiry #" + ref);
  }
  let dispatching = false;
  async function dispatch(id) {
    if (dispatching) return;
    const ctx = d(id);
    const stale = ctx.many("waBrochure").filter(j => j.status === "Sending" && now() - j.updated > 300000);
    if (stale.length) tx(() => stale.forEach(j => ctx.update("waBrochure", j, { status: "Review", reason: "Interrupted send. Reconcile in Meta; automatic resend blocked." })));
    const job = ctx.many("waBrochure").find(j => j.status === "Queued");
    if (!job) return;
    dispatching = true;
    const eligible = () => {
      try {
      const r = record(id), consent = ctx.rec("waConsent", job.ref), p = one("SELECT phone,source FROM prospects WHERE firm=? AND id=?", id, job.lead);
      const site = one("SELECT details FROM op_sites WHERE firm=? AND project=?", id, job.project);
      const page = site && JSON.parse(site.details), media = page && asset(id, { ...page, project: job.project });
      return ready(id, "brochure") && r.revision === job.revision && r.allowed.includes(job.phone) && p?.phone === job.phone && p.source !== "Erased" &&
        consent?.granted === true && consent.phone === job.phone && page?.published &&
        one("SELECT id FROM items WHERE firm=? AND id=? AND kind='projects'", id, job.project) &&
        media?.file === job.media?.file && media?.link === job.media?.link && JSON.stringify(page.coords) === JSON.stringify(job.coords) &&
        !ctx.rec("case39", job.lead) && !ctx.rec("delete37", job.lead + "-website") &&
        !one("SELECT id FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp' AND mode IN ('Stopped','Human')", id, job.lead);
      } catch { return false; }
    };
    try {
      const claimed = tx(() => {
        const current = ctx.rec("waBrochure", job.ref);
        if (current?.status !== "Queued") return false;
        ctx.update("waBrochure", current, { status: "Sending", updated: now() }); return true;
      });
      if (!claimed) return;
      if (!eligible()) { tx(() => ctx.update("waBrochure", ctx.rec("waBrochure", job.ref), { status: "Skipped", reason: "Consent, sender, test phone, project or buyer control changed before dispatch." })); return; }
      const r = record(id);
      let attachment = { link: job.media?.link, name: "project-brochure.pdf" };
      if (job.media?.file) attachment = { ...ctx.download(job.media.file, x => x.project === job.project && x.category === "brochure"), name: "project-brochure.pdf" };
      const result = await whatsappTemplate(options.transport || fetch, config(id), { phone: job.phone, template: r.brochureTemplate, language: r.language,
        tag: "pillar-brochure-" + id + "-" + job.ref, attachment, canSend: eligible,
        components: [{ type: "body", parameters: [{ type: "text", text: job.projectName }, { type: "text", text: "https://www.google.com/maps?q=" + job.coords.join(",") }] }],
        beforeSend: () => tx(() => { const current = ctx.rec("waBrochure", job.ref); if (current?.attempted || current?.status !== "Sending" || !eligible()) return false; ctx.update("waBrochure", current, { attempted: true }); return true; }),
      });
      if (result.status === "Suppressed") Object.assign(result, { status: "Skipped", reason: "Consent, sender or buyer control changed before message dispatch." });
      tx(() => {
        const current = ctx.rec("waBrochure", job.ref);
        if (["Sent", "Delivered", "Read", "Failed"].includes(current.status)) return;
        ctx.update("waBrochure", current, { ...result, updated: now() });
        ctx.note(job.lead, "WhatsApp Brochure + Maps: " + result.status + " · enquiry #" + job.ref + (result.reason ? " · " + result.reason : ""));
      });
    } catch {
      tx(() => { const current = ctx.rec("waBrochure", job.ref); if (["Sending", "Queued"].includes(current?.status)) ctx.update("waBrochure", current, { status: "Review", reason: "Dispatch could not be confirmed. Reconcile in Meta before any further action." }); });
    } finally { dispatching = false; }
  }
  function status(id, sender, s) {
    const match = /^pillar-brochure-(\d+)-(\d+)$/.exec(s.biz_opaque_callback_data || "");
    const ctx = d(id), job = match && Number(match[1]) === id ? ctx.rec("waBrochure", match[2]) : ctx.many("waBrochure").find(j => j.remote === s.id);
    if (!job || !job.attempted || job.number !== sender || job.phone !== s.recipient_id) return;
    const next = { sent: "Sent", delivered: "Delivered", read: "Read", failed: "Failed" }[s.status];
    if (!next || job.status === next || (["Delivered", "Read"].includes(job.status) && ["Sent", "Failed"].includes(next)) || job.status === "Read") return;
    tx(() => { ctx.update("waBrochure", job, { status: next, remote: s.id, reason: next === "Failed" ? "Meta delivery webhook confirmed failure. No automatic resend." : "Confirmed by signed Meta delivery webhook.", updated: now() }); ctx.note(job.lead, "WhatsApp Brochure + Maps: " + next + " · enquiry #" + job.ref); });
  }
  function inbound(id, phone, messageId) {
    const lead = one("SELECT id FROM prospects WHERE firm=? AND phone=?", id, phone);
    const geminiManaged = record(id)?.qualification?.enabled === true;
    if (!lead) return geminiManaged ? {geminiManaged, projectCandidates: []} : {};
    const ctx = d(id), enquiries = ctx.many("websiteEnquiry").filter(j => j.lead === lead.id);
    if (!enquiries.length) return geminiManaged ? {geminiManaged, projectCandidates: []} : {};
    const active = enquiries.filter(j => { const s = one("SELECT details FROM op_sites WHERE firm=? AND project=?", id, j.project); return s && JSON.parse(s.details).published; });
    const projects = [...new Set(active.map(j => j.project))];
    const contextual = messageId && options.qualification?.context(id, lead.id, messageId);
    const reply = contextual && projects.includes(contextual.project) ? contextual : messageId && ctx.many("waBrochure").find(j => j.remote === messageId && j.lead === lead.id && projects.includes(j.project));
    return { projectContext: reply?.project || (projects.length === 1 ? projects[0] : null), projectCandidates: projects,
      requireProjectChoice: projects.length > 1 && !reply, enquiryPinned: !!reply, projectUnavailable: !projects.length, enquiryContext: reply?.enquiry || (!geminiManaged ? active.at(-1)?.id : null), enquiryContexts: Object.fromEntries(projects.map(project => [project, reply?.project === project ? reply.enquiry : !geminiManaged ? active.filter(e => e.project === project).at(-1)?.id : null])), geminiManaged };
  }
  for (const row of all("SELECT firm FROM op_records WHERE kind='workspaceWA' AND ref='meta'")) bind(row.firm);
  return { qualificationConfig: id => { const r = record(id), c = config(id); return c && { ...c, allowed: r.allowed || [], senderChecked: r.senderChecked, displayPhone: r.displayPhone, qualification: r.qualification || {} }; }, act, state, ready, prepareOTP, sendOTP, validOTP, queue, dispatch, status, inbound,
    managed: id => !!record(id),
    current: (id, number, token) => !record(id) || (config(id)?.number === number && config(id)?.token === token),
    aiAllowed: (id, phone) => !record(id) || (ready(id, "ai") && record(id).allowed.includes(phone)) };
}
