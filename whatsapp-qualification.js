import { randomUUID, createHash } from "node:crypto";
import { geminiQualification, redactBuyerText } from "./gemini-qualification.js";
import { whatsappTemplate } from "./channels.js";
const hour=3600000, key=x=>createHash('sha256').update(String(x)).digest('hex');
// Closed sessions absorb thanks and emoji echoes, but never discard a question.
export const closingOnly = text => {
  const value=String(text).trim();
  if(!value)return false;
  if(/^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\uFE0F\u200D\s.!])+$/u.test(value))return true;
  const words=value.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]/gu,'').trim();
  return /^(?:(?:thanks?(?: for (?:the )?(?:info|information|help))?|thank you(?: for (?:the )?(?:info|information|help))?|thankyou|shukriya|dhanyavad|bye|goodbye|okay|ok|theek hai|main dekh ke bataunga|dekh ke bataunga|got it|that['’]?s all|i['’]?ll get back to you)[\s,.!]*)+$/iu.test(words);
};
export function whatsappQualification({options,ops,firm,one,all,run,tx,now,check}) {
  const model=geminiQualification(options);let busy=false;
  const ctx=id=>ops.context(firm(id),{id:null},true,null), config=id=>options.workspaceWA?.qualificationConfig(id);
  const save=(id,kind,ref,lead,project,body)=>ctx(id).save(kind,ref,lead,project,body,true);
  const rec=(id,kind,ref)=>ctx(id).rec(kind,ref);
  const site=(id,project)=>{const row=one('SELECT details FROM op_sites WHERE firm=? AND project=?',id,project);return row&&JSON.parse(row.details);};
  const active=id=>{const f=firm(id);return f&&!f.paused&&f.plan!=='Free'&&(!f.expires||f.expires>now());};
  const thread=(id,t)=>one('SELECT t.*,p.phone,p.stage,p.follow FROM threads t JOIN prospects p ON p.firm=t.firm AND p.id=t.lead WHERE t.firm=? AND t.id=?',id,t);
  const managed=id=>config(id)?.qualification?.enabled===true;
  function turn(t,body,external,origin='Gemini qualification',role='Assistant') {
    return Number(run('INSERT INTO turns(firm,thread,role,body,at,origin,external,delivery) VALUES(?,?,?,?,?,?,?,?)',t.firm,t.id,role,body,now(),origin,external,role==='System'?'Local':'Pending').lastInsertRowid);
  }
  function link(id,enquiry) {
    const c=config(id),phone=String(c?.displayPhone||'').replace(/\D/g,'');
    if(!c?.senderChecked||!/^\d{7,15}$/.test(phone))return null;
    const project=one("SELECT name FROM items WHERE firm=? AND id=? AND kind='projects'",id,enquiry.project);
    return project?'https://wa.me/'+phone+'?text='+encodeURIComponent('Hi, I would like to know more about '+project.name+(enquiry.chatRef ? '. Ref '+enquiry.chatRef : '.')):null;
  }
  function website(id,site,enquiry,phone,consent,duplicate) {
    const d=ctx(id), ref=String(enquiry.id),c=config(id);
    if(!d.rec('waEnquiryWelcome',ref)) {
      const allowed=consent===true&&!duplicate&&options.workspaceWA?.ready(id,'welcome')&&c?.allowed.includes(phone);
      d.save('waEnquiryConsent',ref,enquiry.lead,site.project,{purpose:'Project enquiry conversation welcome only',granted:consent===true,phone,enquiry:enquiry.id,timestamp:now()});
      d.save('waEnquiryWelcome',ref,enquiry.lead,site.project,{enquiry:enquiry.id,phone,number:c?.number,revision:c?.revision,epoch:c?.qualification?.epoch,template:c?.qualification?.welcomeTemplate,language:c?.qualification?.welcomeLanguage,status:allowed?'Queued':'Skipped',reason:allowed?'':'Welcome consent, template, sender or authorized test setup unavailable; callback retained.',updated:now()});
      d.note(enquiry.lead,'WhatsApp enquiry welcome: '+(allowed?'Queued':'Skipped')+' · enquiry #'+enquiry.id);
    }
    return link(id,enquiry);
  }

  function resolveInbound(id,b,external,sender) {
    if(!managed(id)||b.voice)return null;
    b.geminiManaged=true;
    const lead=one('SELECT id FROM prospects WHERE firm=? AND phone=?',id,b.phone);
    const t=lead&&one("SELECT * FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp'",id,lead.id);
    const p=t?JSON.parse(t.profile):{},d=ctx(id),stamp=b.providerTimestamp;
    const activeEnquiries=lead?d.many('websiteEnquiry').filter(e=>e.lead===lead.id&&site(id,e.project)?.published):[];
    const projects=[...new Set(activeEnquiries.map(e=>e.project))];
    b.projectCandidates=projects;
    const link=p.enquiryLink;
    const watermark=p.whatsappInbound?.providerAt || link?.providerAt || 0;
    const hasRef=/\bref\b/i.test(b.text);
    const stale=()=>{
      if(t&&!one('SELECT id FROM turns WHERE firm=? AND external=?',id,external))run("INSERT INTO turns(firm,thread,role,body,at,origin,external,delivery) VALUES(?,?,'System','Older WhatsApp event ignored; active enquiry unchanged.',?,'Out-of-order WhatsApp',?,'Local')",id,t.id,now(),external);
      return 'stale';
    };
    if(!Number.isSafeInteger(stamp)||stamp<watermark)return stale();
    const matchingLink=link&&link.firm===id&&link.lead===lead?.id&&link.sender===sender&&activeEnquiries.find(e=>e.id===link.enquiry&&e.project===link.project);
    let selected,source;
    const blocked=reason=>{b.enquiryResolution={status:'clarify',reason,providerAt:stamp};b.enquiryPinned=false;b.enquiryContext=null;b.projectContext=null;return 'clarify';};
    if(hasRef){
      const refs=[...b.text.matchAll(/\bRef\s+([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?=$|[\s.,!?])/gi)];
      const directives=b.text.match(/\bref\b/gi)||[];
      if(refs.length!==1||directives.length!==1)return blocked('invalid-reference');
      selected=activeEnquiries.find(e=>String(e.chatRef||'').toLowerCase()===refs[0][1].toLowerCase());
      if(!selected)return blocked('invalid-reference');
      if(link&&selected.id!==link.enquiry&&stamp<=watermark)return stale();
      source='Ref';
    } else if(matchingLink&&!p.enquiryLinkBlocked){ selected=matchingLink;source=link.source; }
    else if(p.enquiryLinkBlocked&&p.enquiryLinkBlocked!=='multiple-enquiries')return blocked('confirmation-required');
    else if(link&&!matchingLink)return blocked('unavailable');
    else {
      // A signed reply to a known sent message can recover an exact conversation context.
      const contextual=b.enquiryPinned&&b.enquiryContext&&activeEnquiries.find(e=>e.id===b.enquiryContext&&e.project===b.projectContext);
      if(contextual&&activeEnquiries.filter(e=>e.project===contextual.project).length===1){selected=contextual;source='Signed reply context';}
      else {
        let matches=activeEnquiries;
        const normalized=b.text.toLowerCase();
        let project=projects.find(project=>{const r=one("SELECT name FROM items WHERE firm=? AND id=? AND kind='projects'",id,project);return r&&normalized.includes(r.name.toLowerCase());});
        if(!project&&/^[1-9]\d?$/.test(b.text.trim())&&Array.isArray(p.awaitingProjects))project=p.awaitingProjects[Number(b.text.trim())-1];
        if(project)matches=matches.filter(e=>e.project===project);
        if(matches.length!==1)return blocked(matches.length?'multiple-enquiries':'unavailable');
        selected=matches[0];source='Unique verified buyer enquiry';
      }
    }
    const unchanged=matchingLink&&selected.id===link.enquiry;
    const next={firm:id,lead:lead.id,sender,enquiry:selected.id,project:selected.project,generation:unchanged?link.generation:randomUUID(),source:hasRef?'Ref':unchanged?link.source:source,providerAt:stamp,message:external};
    b.enquiryResolution={status:'linked',...next};b.enquiryPinned=true;b.enquiryContext=selected.id;b.projectContext=selected.project;
    b.enquiryContexts={[selected.project]:selected.id};
    return 'linked';
  }
  function sameLink(id,t,scope) {
    if(!t||!scope.linkGeneration)return false;
    const p=JSON.parse(t.profile),link=p.enquiryLink;
    return !!(link&&!p.enquiryLinkBlocked&&link.firm===id&&link.lead===t.lead&&link.enquiry===scope.enquiry&&link.project===scope.project&&link.generation===scope.linkGeneration&&p.enquiry===scope.enquiry&&p.project===scope.project);
  }

  function enqueue({f,t,l,p,b,external}) {
    if(!managed(f.id)||b.voice||!p.enquiry)return null;
    const d=ctx(f.id), enquiry=d.many('websiteEnquiry').find(e=>e.id===p.enquiry&&e.lead===l.id&&e.project===p.project);
    if(!enquiry||b.enquiryResolution?.status!=='linked'||!p.enquiryLink||p.enquiryLink.enquiry!==enquiry.id)return null;
    const ref=key(external);if(d.rec('waQualJob',ref))return {};
    const input=one("SELECT id FROM turns WHERE firm=? AND external=? AND role='Buyer'",f.id,external), stateRef=t.id+'-'+enquiry.id,previous=d.rec('waQualSession',stateRef);
    const pending=p.pending && p.pending !== 'visit' ? redactBuyerText(p.pending) : null;
    p.geminiContext=true; delete p.pending;
    if(p.qualification?.enquiry===enquiry.id)p.qualification.status='Open';
    if(previous?.closed&&closingOnly(b.text)) {save(f.id,'waQualSession',stateRef,l.id,p.project,{...previous,lastBuyer:input.id,idleDue:null});return {ignored:true};}
    const c=config(f.id);
    const state={...previous,linkGeneration:p.enquiryLink.generation,revision:c?.revision,epoch:c?.qualification?.epoch,thread:t.id,enquiry:enquiry.id,session:previous?.closed||!previous?randomUUID():previous.session,closed:false,status:'Open',lastBuyer:input.id,received:now(),idleDue:null,awaiting:false};
    save(f.id,'waQualSession',stateRef,l.id,p.project,state);
    save(f.id,'waQualJob',ref,l.id,p.project,{thread:t.id,enquiry:enquiry.id,linkGeneration:p.enquiryLink.generation,input:input.id,pending,message:external,session:state.session,revision:c?.revision,epoch:c?.qualification?.epoch,status:'Queued',updated:now()});
    return {queued:true};
  }
  function valid(id,job) {
    const t=thread(id,job.thread),c=config(id),s=site(id,job.project);
    const latest=one("SELECT MAX(id) id FROM turns WHERE firm=? AND thread=? AND role='Buyer'",id,job.thread)?.id;
    const enquiry=ctx(id).many('websiteEnquiry').find(e=>e.id===job.enquiry&&e.project===job.project&&e.lead===job.lead);
    return active(id)&&managed(id)&&c.revision===job.revision&&c.qualification.epoch===job.epoch&&options.workspaceWA.aiAllowed(id,t?.phone)&&t?.mode==='Auto'&&sameLink(id,t,job)&&!['Lost','Booked'].includes(t.stage)&&s?.published&&enquiry&&latest===job.input&&now()-t.received<24*hour&&t;
  }
  function publicContext(id,job,t) {
    const s=site(id,job.project),enquiry=ctx(id).many('websiteEnquiry').find(e=>e.id===job.enquiry);
    const linked=ctx(id).many('waQualJob').filter(j=>j.thread===job.thread&&j.enquiry===job.enquiry&&j.project===job.project).slice(-10);
    const chat=[];
    for(const j of linked) {if(j.pending)chat.push({role:'buyer',text:redactBuyerText(j.pending)});const buyer=one("SELECT body FROM turns WHERE firm=? AND id=? AND role='Buyer'",id,j.input);if(buyer)chat.push({role:'buyer',text:redactBuyerText(buyer.body)});if(j.replyTurn){const reply=one('SELECT body FROM turns WHERE firm=? AND id=?',id,j.replyTurn);if(reply)chat.push({role:'assistant',text:redactBuyerText(reply.body)});}}
    const units=all('SELECT label,layout,price,held FROM units u WHERE firm=? AND project=? AND NOT EXISTS(SELECT 1 FROM deals d WHERE d.firm=u.firm AND d.unit=u.id AND d.closed IS NULL) ORDER BY u.id LIMIT 40',id,job.project).map(u=>({unit:redactBuyerText(u.label),layout:redactBuyerText(u.layout),priceINR:u.price/100,availability:u.held?'On hold':'Available'}));
    let brochure=null;try{const u=new URL(s.brochure);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&/\.pdf$/i.test(u.pathname))brochure=u.href;}catch{}
    const maps=Array.isArray(s.coords)&&s.coords.length===2&&s.coords.every(Number.isFinite)?'https://www.google.com/maps?q='+s.coords.join(','):null;
    return {project:{name:redactBuyerText(s.name),summary:redactBuyerText(s.summary),location:redactBuyerText(s.location),amenities:redactBuyerText(Array.isArray(s.amenities)?s.amenities.join(', '):s.amenities),possession:redactBuyerText(s.possession),brochure,maps,units},confirmedFacts:{...(enquiry.budget ? {budgetRange:'INR '+enquiry.budget} : {}),...Object.fromEntries(Object.entries(enquiry.qualification||{}).map(([k,v])=>[k,v.value]))},chat};
  }
  function evidenceAmounts(text) {
    return [...text.matchAll(/(?:(₹|INR|Rs\.?)\s*)?(\d+(?:,\d{2,3})*(?:\.\d+)?)\s*(crore|cr\b|lakh|lac|million|thousand|k\b)?/gi)].filter(m=>m[1]||m[3]).map(m=>Number(m[2].replace(/,/g,''))*({crore:1e7,cr:1e7,lakh:1e5,lac:1e5,million:1e6,thousand:1e3,k:1e3}[m[3]?.toLowerCase()]||1));
  }
  function usage(id,job,status,result) {save(id,'waAIUsage',job.ref,job.lead,job.project,{model:model.model,workspace:id,enquiry:job.enquiry,message:job.message,outcome:status,inputTokens:Math.max(0,Math.floor(result?.usage?.inputTokens||0)),outputTokens:Math.max(0,Math.floor(result?.usage?.outputTokens||0)),at:now()});}
  async function work(id,job) {
    if(!valid(id,job)){save(id,'waQualJob',job.ref,job.lead,job.project,{...job,status:'Suppressed',updated:now()});return;}
    tx(()=>save(id,'waQualJob',job.ref,job.lead,job.project,{...job,status:'Processing',updated:now()}));
    let result;
    try {
      const t=thread(id,job.thread),context=publicContext(id,job,t);
      result=await model.generate(context);
      if(!valid(id,job)){tx(()=>{save(id,'waQualJob',job.ref,job.lead,job.project,{...job,status:'Suppressed',updated:now()});usage(id,job,'Superseded',result);});return;}
      if(JSON.stringify(publicContext(id,job,t).project)!==JSON.stringify(context.project))throw Error('Published inventory changed; staff review required');
      const latest=one('SELECT body FROM turns WHERE firm=? AND id=?',id,job.input).body;
      const links=[context.project.brochure,context.project.maps].filter(Boolean);
      if([...result.reply.matchAll(/https?:\/\/[^\s<>]+/g)].some(m=>!links.includes(m[0])))throw Error('Ungrounded link');
      if(/\b(?:otp|password|api key|access token)\b/i.test(result.reply)||/\+?\d[\d ()-]{9,}\d/.test(result.reply.replace(/https?:\/\/[^\s]+/g,'')))throw Error('Private output');
      const prices=[...context.project.units.map(u=>u.priceINR),...evidenceAmounts(context.chat.filter(c=>c.role==='buyer').map(c=>c.text).join(' ')),...evidenceAmounts(Object.values(context.confirmedFacts).join(' '))];
      if(evidenceAmounts(result.reply).some(amount=>!prices.some(price=>Math.abs(price-amount)<1)))throw Error('Unverified price or amount');
      if(result.nextAction==='close'&&!closingOnly(latest))throw Error('Cannot close a question');
      const evidence=[redactBuyerText(latest),job.pending].filter(Boolean);
      for(const [field,fact] of Object.entries(result.facts)){if(!fact.evidence.trim()||!evidence.some(text=>text.includes(fact.evidence))||redactBuyerText(fact.value)!==fact.value)throw Error('Unconfirmed fact');if(field==='bhk'&&!/^[1-9](?:\s*bhk)?$/i.test(fact.value))throw Error('Invalid BHK');}
      tx(()=>{
        check(valid(id,job));const d=ctx(id),enquiry=d.many('websiteEnquiry').find(e=>e.id===job.enquiry),t=thread(id,job.thread),state=d.rec('waQualSession',job.thread+'-'+job.enquiry);
        const facts={...(enquiry.qualification||{})};
        for(const [field,fact] of Object.entries(result.facts))facts[field]={value:fact.value,evidence:fact.evidence,message:job.message,at:now()};
        d.update('websiteEnquiry',enquiry,{qualification:facts,qualificationUpdated:now()});
        if(Object.keys(result.facts).length)d.note(job.lead,'Buyer requirements · '+context.project.name+' · enquiry #'+job.enquiry+' · '+Object.entries(result.facts).map(([field,f])=>field+': '+f.value).join(' · '));
        const profile=JSON.parse(t.profile);profile.qualification={enquiry:job.enquiry,project:job.project,status:result.nextAction==='close'?'Buyer closed':result.nextAction==='handoff'?'Staff handoff':'Open',facts:Object.fromEntries(Object.entries(facts).map(([k,v])=>[k,v.value]))};
        run('UPDATE threads SET profile=?,due=NULL WHERE firm=? AND id=?',JSON.stringify(profile),id,t.id);
        if(result.nextAction==='handoff'){run("UPDATE threads SET mode='Human',due=NULL WHERE firm=? AND id=?",id,t.id);turn(t,'Buyer requested staff or project facts need staff verification.',null,'Gemini handoff','System');d.note(job.lead,'Staff handoff · '+context.project.name+' · enquiry #'+job.enquiry);}
        const intro=!state.introduced?'Automated property assistant for '+context.project.name+': ':'';
        const replyTurn=turn(t,intro+result.reply,'ai-reply:'+job.ref,result.nextAction==='handoff'?'Gemini handoff':'Gemini qualification');
        save(id,'waQualJob',job.ref,job.lead,job.project,{...job,status:'Completed',replyTurn,updated:now()});
        save(id,'waQualSession',state.ref,job.lead,job.project,{...state,introduced:true,lastAssistant:replyTurn,closed:result.nextAction==='close',status:result.nextAction==='close'?'Buyer closed':result.nextAction==='handoff'?'Staff handoff':'Open',awaiting:result.nextAction==='reply'&&result.waitingForBuyer,idleDue:result.nextAction==='reply'&&result.waitingForBuyer?now()+config(id).qualification.idleMinutes*60000:null});
        usage(id,job,'Completed',result);
      });
    }catch(error){
      tx(()=>{save(id,'waQualJob',job.ref,job.lead,job.project,{...job,status:'Review',reason:'Model response unavailable or invalid. Staff review required; no automatic retry.',updated:now()});usage(id,job,'Review',result || error);if(valid(id,job)){const t=thread(id,job.thread);run("UPDATE threads SET mode='Human',due=NULL WHERE firm=? AND id=?",id,t.id);turn(t,'AI response needs staff review. No automatic retry.',null,'Gemini review','System');}});
    }
  }
  function idle(id,state) {
    if(!state.idleDue||state.idleDue>now()||state.closed)return;
    const t=thread(id,state.thread),c=config(id),s=site(id,state.project),p=t&&JSON.parse(t.profile);
    const cancel=!t||!sameLink(id,t,state)||state.revision!==c?.revision||state.epoch!==c?.qualification?.epoch||!managed(id)||!active(id)||t.mode!=='Auto'||t.received!==state.received||one("SELECT MAX(id) id FROM turns WHERE firm=? AND thread=? AND role='Buyer'",id,state.thread)?.id!==state.lastBuyer||p?.enquiry!==state.enquiry||p?.project!==state.project||!s?.published||t.follow>now()||one("SELECT id FROM tours WHERE firm=? AND lead=? AND status='Scheduled'",id,t?.lead)||one("SELECT id FROM turns WHERE firm=? AND thread=? AND role='Staff' AND at>=?",id,state.thread,state.received);
    if(cancel){save(id,'waQualSession',state.ref,state.lead,state.project,{...state,idleDue:null,awaiting:false});return;}
    const outbound=one('SELECT delivery FROM turns WHERE firm=? AND id=?',id,state.lastAssistant);
    if(outbound && ['Pending','Sending'].includes(outbound.delivery))return;
    if(outbound && !['Accepted','Sent','Delivered','Read'].includes(outbound.delivery)){save(id,'waQualSession',state.ref,state.lead,state.project,{...state,idleDue:null,awaiting:false});return;}
    const send=now()-t.received<24*hour&&options.workspaceWA.aiAllowed(id,t.phone);
    const latest=one("SELECT body FROM turns WHERE firm=? AND thread=? AND role='Buyer' ORDER BY id DESC LIMIT 1",id,t.id)?.body||'';
    const closing=/[\u0900-\u097f]|\b(hai|chahiye|bhejo|batao|bata|karna|nahi|kab|kaise|mujhe)\b/i.test(latest)?'Shukriya! '+s.name+' ke baare mein aur kuch poochna ho toh yahin message kar dena.':'Thanks! Message here whenever you have another question about '+s.name+'.';
    if(send)turn(t,closing,'ai-idle:'+state.session,'Gemini idle closing');
    save(id,'waQualSession',state.ref,state.lead,state.project,{...state,closed:true,status:'Idle closed',idleDue:null,awaiting:false,idleSent:send});
    if(p.qualification?.enquiry===state.enquiry){p.qualification.status='Idle closed';run('UPDATE threads SET profile=? WHERE firm=? AND id=?',JSON.stringify(p),id,t.id);}
    ctx(id).note(t.lead,'Chat idle closed · '+s.name+' · enquiry #'+state.enquiry+(send?' · closing queued':' · reply window or delivery unavailable; message skipped'));
  }
  async function welcome(id,j) {
    const c=config(id),d=ctx(id),consent=d.rec('waEnquiryConsent',j.ref),enquiry=d.many('websiteEnquiry').find(e=>e.id===j.enquiry&&e.lead===j.lead),s=site(id,j.project);
    const eligible=()=>{const current=config(id),t=one("SELECT mode FROM threads WHERE firm=? AND lead=? AND channel='WhatsApp'",id,j.lead);return active(id)&&enquiry&&s?.published&&consent?.granted===true&&current?.number===j.number&&current?.revision===j.revision&&current?.qualification?.epoch===j.epoch&&options.workspaceWA.ready(id,'welcome')&&current.allowed.includes(j.phone)&&!['Human','Stopped'].includes(t?.mode);};
    if(!eligible()){d.update('waEnquiryWelcome',j,{status:'Skipped',reason:'Consent, sender or buyer control changed.'});return;}
    d.update('waEnquiryWelcome',j,{status:'Sending',updated:now()});
    const result=await whatsappTemplate(options.transport||fetch,c,{phone:j.phone,template:j.template,language:j.language,tag:'pillar-welcome-'+id+'-'+j.ref,canSend:eligible,components:[{type:'body',parameters:[{type:'text',text:s.name}]}]});
    tx(()=>{const current=d.rec('waEnquiryWelcome',j.ref);if(['Sent','Delivered','Read','Failed'].includes(current?.status))return;d.update('waEnquiryWelcome',j,{...result,updated:now()});d.note(j.lead,'WhatsApp enquiry welcome: '+result.status+' · enquiry #'+j.enquiry);});
  }
  async function tick(){if(busy)return;busy=true;try{for(const {firm:id}of all("SELECT DISTINCT firm FROM op_records WHERE kind IN ('waQualJob','waQualSession','waEnquiryWelcome')")){const d=ctx(id);for(const j of d.many('waQualJob')){if(j.status==='Processing'&&now()-j.updated>60000){d.update('waQualJob',j,{status:'Review',reason:'Interrupted model request; no automatic retry.'});continue;}if(j.status==='Queued')await work(id,j);}for(const state of d.many('waQualSession'))tx(()=>idle(id,state));for(const j of d.many('waEnquiryWelcome')){if(j.status==='Sending'&&now()-j.updated>60000)d.update('waEnquiryWelcome',j,{status:'Review',reason:'Uncertain provider outcome. Reconcile; do not resend.'});if(j.status==='Queued')await welcome(id,j);}}}finally{busy=false;}}
  function status(id,sender,s) {
    const d=ctx(id),match=/^pillar-welcome-(\d+)-(\d+)$/.exec(s.biz_opaque_callback_data||'');
    const j=match&&Number(match[1])===id?d.rec('waEnquiryWelcome',match[2]):d.many('waEnquiryWelcome').find(j=>j.remote===s.id);
    const next={sent:'Sent',delivered:'Delivered',read:'Read',failed:'Failed'}[s.status];
    if(!j||!['Sending','Accepted','Review','Sent','Delivered','Read','Failed'].includes(j.status)||j.number!==sender||j.phone!==s.recipient_id||!next||j.status==='Read'||['Delivered','Read'].includes(j.status)&&['Sent','Failed'].includes(next))return;
    d.update('waEnquiryWelcome',j,{status:next,remote:s.id,reason:next==='Failed'?'Meta confirmed delivery failure; no automatic resend.':'Confirmed by signed Meta receipt.',updated:now()});
  }
  function context(id,lead,message) {
    const d=ctx(id),welcome=d.many('waEnquiryWelcome').find(j=>j.lead===lead&&j.remote===message);
    if(welcome)return welcome;
    const sent=one("SELECT id FROM turns WHERE firm=? AND external=?",id,'out:'+message);
    return sent && d.many('waQualJob').find(j=>j.lead===lead&&j.replyTurn===sent.id);
  }
  function allowTurn(id,r) {
    if(!r.origin?.startsWith('Gemini'))return true;
    const c=config(id);if(!managed(id)||!c)return false;
    const d=ctx(id),job=d.many('waQualJob').find(j=>j.replyTurn===r.id);
    const state=job ? d.rec('waQualSession',r.thread+'-'+job.enquiry) : d.many('waQualSession').find(s=>s.thread===r.thread&&r.external==='ai-idle:'+s.session&&s.status==='Idle closed');
    const scope=job || state,t=thread(id,r.thread),p=t&&JSON.parse(t.profile);
    return !!(scope&&state&&sameLink(id,t,scope)&&scope.revision===c.revision&&scope.epoch===c.qualification?.epoch&&p?.enquiry===scope.enquiry&&p?.project===scope.project&&site(id,scope.project)?.published);
  }
  return {resolveInbound,allowTurn,context,tick,enqueue,website,link,status,ready:model.ready,model:model.model,handles:(id,phone)=>managed(id)&&!!one("SELECT r.id FROM op_records r JOIN prospects p ON p.id=r.lead AND p.firm=r.firm WHERE r.firm=? AND r.kind='websiteEnquiry' AND p.phone=? LIMIT 1",id,phone)};
}
