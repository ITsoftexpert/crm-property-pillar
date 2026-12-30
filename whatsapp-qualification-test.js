import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes,randomUUID,createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {app} from './server.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {closingOnly} from './whatsapp-qualification.js';
import {redactBuyerText} from './gemini-qualification.js';
const PHONE='919000001234', SID='123456789101112', SECRET='offline-app-secret';
async function fixture(t) {
 const db=new DatabaseSync(':memory:');let time=Date.now(),next={reply:'Location dekh lijiye. Visit karna chahenge?',facts:{},nextAction:'reply',waitingForBuyer:true},fail=false,metaFail=false;
 const prompts=[],sent=[];
 const options={db,mfaKey:randomBytes(32),manualQualification:true,manualBridge:true,manualSocial:true,manualFactory:true,manualRevenue:true,manualConversion:true,manualLeadSources:true,manualFinance:true,classify:async()=>({}),
  geminiClient:{interactions:{create:async(params,request)=>{prompts.push(params);assert.equal(params.store,false);assert.equal(params.model,'gemini-3.5-flash-lite');assert.equal(request.retries.strategy,'none');if(fail)throw Error('simulated timeout');if(typeof next==='function')return await next(params);return {output_text:typeof next==='string'?next:JSON.stringify(next),usage:{total_input_tokens:120,total_output_tokens:24}};}}},
  transport:async(url,request={})=>{const u=new URL(url);assert.equal(u.origin,'https://graph.facebook.com');
   if(u.pathname.endsWith('/phone_numbers'))return Response.json({data:[{id:SID,display_phone_number:'+1 555 000 1234'},{id:'223456789101112',display_phone_number:'+1 555 000 5678'}]});
   if(u.pathname.endsWith('/message_templates')) {const name=u.searchParams.get('name');return Response.json({data:[{name,language:'en_US',status:'APPROVED',category:name==='buyer_code'?'AUTHENTICATION':'UTILITY',components:name==='buyer_code'?[{type:'BODY',text:'Code {{1}}'},{type:'BUTTONS',buttons:[{type:'OTP',otp_type:'COPY_CODE'}]}]:name==='project_welcome'?[{type:'BODY',text:'Hi, thanks for your enquiry about {{1}}. What would you like to know?'}]:[{type:'HEADER',format:'DOCUMENT'},{type:'BODY',text:'{{1}} {{2}}'}]}]});}
   if(u.pathname.endsWith('/messages')){sent.push(JSON.parse(request.body));if(metaFail)throw Error('simulated provider timeout');return Response.json({messages:[{id:'mock-out-'+sent.length}]});}
   assert.fail('Unexpected provider endpoint');
  }};
 const runtime=app(':memory:',()=>time,options);runtime.server.listen(0,'127.0.0.1');await once(runtime.server,'listening');t.after(()=>new Promise(done=>runtime.server.close(done)));
 const origin='http://127.0.0.1:'+runtime.server.address().port;
 function client(){let cookie='';return async(action,data={},expected=200)=>{const r=await fetch(origin+'/api/'+action,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(data)});if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];const value=await r.json();assert.equal(r.status,expected,action+': '+(value.error||''));return value;};}
 const owner=client();await owner('signup',{email:'qualification-owner@example.test',password:'offline-password-for-qualification',company:'Qualification mock',trial:true});const workspace=(await owner('state')).f.id;
 const state=()=>owner('workspacewa',{op:'state',workspace});
 const act=async(op,b={},expected=200)=>owner('workspacewa',{...b,op,workspace,revision:(await state()).revision},expected);
 await act('save',{number:SID,waba:'987654321001122',version:'v24.0',token:'offline-meta-token',secret:SECRET,verify:'offline-verify',otpTemplate:'buyer_code',brochureTemplate:'project_brochure',language:'en_US',allowedPhones:'+'+PHONE});
 await act('check');await act('enable',{flow:'ai'});await act('qualification',{enabled:true,idleMinutes:30,welcomeTemplate:'project_welcome',welcomeLanguage:'en_US'});await act('check');await act('enable',{flow:'welcome'});
 assert.equal(sent.length,0,'Setup never sends');
 async function project(name='Azure mock residence',slug='azure-mock') {const {id}=await owner('crm',{op:'project',workspace,name});await owner('crm',{op:'unit',workspace,project:id,label:'A-101',layout:'2 BHK',price:7000000});await owner('erp',{op:'site',workspace,project:id,slug,summary:'Gardens and a clubhouse',rera:'Offline-101',terms:'Sample',schedule:'By construction',plc:5000,tax:5,rise:2000,lat:30.7,lng:76.7,published:true,brochure:'https://public.example.com/brochure.pdf'});return {id,slug,name};}
 const site=await project(),guest=client();
 const rows=kind=>db.prepare('SELECT * FROM op_records WHERE firm=? AND kind=? ORDER BY id').all(workspace,kind).map(r=>({...r,...JSON.parse(r.body)}));
 async function enquiry(p=site,extra={}){const submission=randomUUID();const result=await guest('portal',{op:'enquiry',slug:p.slug,name:'Offline buyer',phone:'+'+PHONE,submission,...extra});const record=rows('websiteEnquiry').at(-1);return {result,record,submission};}
 let sequence=0;const eventTimes=new Map();
 async function inbound(text,extra={}){const eventId=extra.id||"mock-in-"+(++sequence);if(!eventTimes.has(eventId)&&extra.timestamp==null)time+=1000;const stamp=extra.timestamp??eventTimes.get(eventId)??Math.floor(time/1000);eventTimes.set(eventId,stamp);const body=JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:extra.sender||SID},messages:[{id:eventId,from:extra.phone||PHONE,timestamp:String(stamp),type:'text',text:{body:text},...(extra.context?{context:{id:extra.context}}:{})}]}}]}]});const r=await fetch(origin+'/whatsapp/'+(extra.workspace||workspace),{method:'POST',headers:{'x-hub-signature-256':'sha256='+createHmac('sha256',SECRET).update(body).digest('hex')},body});assert.equal(r.status,extra.expected||200);await r.text();}
 const thread=()=>db.prepare('SELECT * FROM threads WHERE firm=?').get(workspace);
 const turns=()=>db.prepare('SELECT * FROM turns WHERE firm=? ORDER BY id').all(workspace);
 async function run(){await runtime.qualificationTick();await runtime.waTick();}
 return {...runtime,db,workspace,owner,client,site,state,act,project,enquiry,inbound,rows,thread,turns,prompts,sent,run,advance:ms=>time+=ms,providerTime:()=>Math.floor(time/1000),response:value=>next=value,fail:value=>fail=value,metaFail:value=>metaFail=value};
}
test('website enquiry, separate consent, company chat and welcome deduplication',async t=>{
 const x=await fixture(t),e=await x.enquiry(x.site,{whatsappEnquiry:true});assert.equal(e.result.accepted,true);assert.match(e.result.whatsappURL,/^https:\/\/wa.me\/15550001234\?/);assert.match(decodeURIComponent(e.result.whatsappURL),/Azure mock residence/);assert.equal(x.rows('waEnquiryConsent')[0].granted,true);
 await x.run();assert.equal(x.sent.length,1);assert.equal(x.sent[0].template.name,'project_welcome');assert.equal(x.sent[0].to,PHONE);
 const guest=x.client();await guest('portal',{op:'enquiry',slug:x.site.slug,name:'Offline buyer',phone:PHONE,submission:e.submission,whatsappEnquiry:true});await x.run();assert.equal(x.sent.length,1);
 x.advance(61000);await x.enquiry();await x.run();assert.equal(x.sent.length,1);assert.equal(x.rows('waEnquiryWelcome').at(-1).status,'Skipped');assert.equal(x.rows('waEnquiryConsent').at(-1).granted,false);
 assert.equal(x.db.prepare('SELECT WhatsApp FROM audience WHERE firm=?').get(x.workspace)?.WhatsApp||0,0);
});
test('natural multiple facts, corrected answers, deduplicated webhook, private prompt and usage',async t=>{
 const x=await fixture(t),e=await x.enquiry();x.response({reply:'Location: https://www.google.com/maps?q=30.7,76.7 . Visit karna chahenge?',facts:{bhk:{value:'2 BHK',evidence:'2 BHK'},budgetRange:{value:'70 lakh',evidence:'budget 70 lakh'}},nextAction:'reply',waitingForBuyer:true});
 const input='2 BHK chahiye, budget 70 lakh hai. Location bhejo.';await x.inbound(input,{id:'dedupe-first'});await x.inbound(input,{id:'dedupe-first'});await x.run();assert.equal(x.prompts.length,1);assert.equal(x.rows('waQualJob').length,1);assert.equal(x.sent.length,1);
 const facts=x.rows('websiteEnquiry')[0].qualification;assert.equal(facts.bhk.value,'2 BHK');assert.equal(facts.budgetRange.value,'70 lakh');assert.equal(JSON.parse(x.thread().profile).qualification.enquiry,e.record.id);
 const prompt=JSON.parse(x.prompts[0].input);assert.equal(prompt.project.name,x.site.name);assert(!x.prompts[0].input.includes(PHONE));assert(!x.prompts[0].input.includes('offline-meta-token'));assert.equal(prompt.project.units[0].priceINR,7000000);assert.equal(x.rows('waAIUsage')[0].inputTokens,120);
 x.response({reply:'Theek hai, ab 80 lakh budget note kiya.',facts:{budgetRange:{value:'80 lakh',evidence:'budget 80 lakh'}},nextAction:'reply',waitingForBuyer:false});await x.inbound('Correction, budget 80 lakh hai');await x.run();assert.equal(x.rows('websiteEnquiry')[0].qualification.budgetRange.value,'80 lakh');assert.equal(x.rows('websiteEnquiry')[0].qualification.bhk.value,'2 BHK');
 assert.equal(redactBuyerText('Email test@example.test OTP 12345678 phone +91 90000 01234'),'Email [email] [private] phone [private number]');
});
test('two properties require clarification and facts stay in selected enquiry',async t=>{
 const x=await fixture(t);await x.enquiry();const second=await x.project('Other mock gardens','other-mock');await x.enquiry(second);
 await x.inbound('3 BHK chahiye');await x.run();assert.equal(x.prompts.length,0);assert.match(x.turns().at(-1).body,/Which project/);
 x.response({reply:'Other mock gardens ke liye note kiya.',facts:{bhk:{value:'3 BHK',evidence:'3 BHK'}},nextAction:'reply',waitingForBuyer:false});await x.inbound(second.name+' 3 BHK');await x.run();assert.equal(x.prompts.length,1);assert.equal(JSON.parse(x.prompts[0].input).project.name,second.name);const records=x.rows('websiteEnquiry');assert.equal(records[0].qualification,undefined);assert.equal(records[1].qualification.bhk.value,'3 BHK');
 await x.inbound('Azure mock residence location bhejo Ref '+x.rows('websiteEnquiry')[0].chatRef);await x.run();assert.equal(JSON.parse(x.prompts.at(-1).input).project.name,x.site.name);
});
test('thanks closes once, thanks with a question answers, substantive message reopens',async t=>{
 const x=await fixture(t);await x.enquiry();x.response({reply:'Shukriya, yahin pooch lena.',facts:{},nextAction:'close',waitingForBuyer:false});await x.inbound('Thanks');await x.run();assert.equal(x.rows('waQualSession')[0].status,'Buyer closed');const count=x.sent.length;await x.inbound('Thanks');await x.run();await x.inbound('👍');await x.run();assert.equal(x.sent.length,count);assert.equal(x.prompts.length,1);
 x.response({reply:'Published 2 BHK unit ka price INR 70 lakh hai.',facts:{},nextAction:'reply',waitingForBuyer:false});await x.inbound('Thanks, price bhi bata do');await x.run();assert.equal(x.prompts.length,2);assert.equal(x.rows('waQualSession')[0].status,'Open');assert.equal(x.db.prepare('SELECT stage FROM prospects WHERE firm=?').get(x.workspace).stage,'New');assert.equal(closingOnly('Thanks, price bhi bata do'),false);
});
for(const control of ['none','new reply','STOP','staff','follow-up','expired','uncertain'])test('idle closing: '+control,async t=>{
 const x=await fixture(t);await x.enquiry();await x.inbound('Location bhejo');if(control==='uncertain')x.metaFail(true);await x.run();
 if(control==='new reply'){x.response({reply:'Theek hai.',facts:{},nextAction:'reply',waitingForBuyer:false});x.advance(60000);await x.inbound('Abhi visit nahi karna');await x.run();}
 if(control==='STOP')await x.inbound('STOP');
 if(control==='staff')await x.owner('ai',{op:'mode',workspace:x.workspace,thread:x.thread().id,mode:'Human'});
 if(control==='follow-up')x.db.prepare('UPDATE prospects SET follow=? WHERE firm=?').run(Date.now()+86400000,x.workspace);
 x.advance(control==='expired'?25*3600000:31*60000);await x.run();await x.run();const closings=x.turns().filter(r=>r.origin==='Gemini idle closing');assert.equal(closings.length,control==='none'?1:0);if(control==='none'||control==='expired')assert.equal(x.rows('waQualSession')[0].status,'Idle closed');assert.equal(x.db.prepare('SELECT stage FROM prospects WHERE firm=?').get(x.workspace).stage,'New');
});
for(const failure of ['timeout','invalid','ungrounded','unconfirmed'])test('model '+failure+' is review-only with no blind retry',async t=>{
 const x=await fixture(t);await x.enquiry();if(failure==='timeout')x.fail(true);else if(failure==='invalid')x.response('{bad');else x.response({reply:failure==='ungrounded'?'Open https://unrelated.example.com/':'Theek hai',facts:failure==='unconfirmed'?{budgetRange:{value:'90 lakh',evidence:'Not a buyer quote'}}:{},nextAction:'reply',waitingForBuyer:false});await x.inbound('Details bhejo');await x.run();await x.run();assert.equal(x.prompts.length,1);assert.equal(x.sent.length,0);assert.equal(x.rows('waQualJob')[0].status,'Review');assert.equal(x.thread().mode,'Human');assert.equal(x.rows('waAIUsage')[0].outcome,'Review');
});
test('owner checks, tenant isolation and sender checks remain server-side',async t=>{
 const x=await fixture(t);const outsider=x.client();await outsider('signup',{email:'outsider@example.test',password:'offline-outsider-password',company:'Other tenant',trial:true});await outsider('workspacewa',{op:'state',workspace:x.workspace},403);await outsider('workspacewa',{op:'qualification',workspace:x.workspace,enabled:true,idleMinutes:30},403);
 await x.enquiry();await x.inbound('Other tenant information',{sender:'999999999999999',expected:200});await x.run();assert.equal(x.prompts.length,0);assert.equal(x.rows('waQualJob').length,0);
});
test('explicit staff handoff and incoming STOP suppress further AI',async t=>{
 const x=await fixture(t);await x.enquiry();x.response({reply:'Staff aapse yahin baat karenge.',facts:{visitInterest:{value:'Saturday visit',evidence:'Saturday visit'}},nextAction:'handoff',waitingForBuyer:false});await x.inbound('Saturday visit possible hai? Staff se baat karwa do');await x.run();assert.equal(x.thread().mode,'Human');assert.equal(x.rows('websiteEnquiry')[0].qualification.visitInterest.value,'Saturday visit');assert.equal(x.sent.length,1);await x.inbound('STOP');await x.run();assert.equal(x.thread().mode,'Stopped');assert.equal(x.prompts.length,1);
});

test('a linked earlier enquiry remains pinned across a later repeat enquiry',async t=>{
 const x=await fixture(t),first=await x.enquiry();x.advance(61000);const second=await x.enquiry();assert.notEqual(first.record.id,second.record.id);
 const prefill=new URL(first.result.whatsappURL).searchParams.get('text');await x.inbound(prefill);await x.run();assert.equal(x.rows('waQualJob').at(-1).enquiry,first.record.id);
 x.response({reply:'2 BHK note kiya.',facts:{bhk:{value:'2 BHK',evidence:'2 BHK'}},nextAction:'reply',waitingForBuyer:false});await x.inbound('2 BHK chahiye');await x.run();const records=x.rows('websiteEnquiry');assert.equal(records[0].qualification.bhk.value,'2 BHK');assert.equal(records[1].qualification,undefined);
 await x.inbound(new URL(second.result.whatsappURL).searchParams.get('text'));await x.run();assert.equal(x.rows('waQualJob').at(-1).enquiry,second.record.id);
});
test('project clarification retains multiple volunteered facts without repeating questions',async t=>{
 const x=await fixture(t);await x.enquiry();const second=await x.project('Other gardens','other-gardens');await x.enquiry(second);await x.inbound('3 BHK budget 90 lakh, visit Saturday');await x.run();
 x.response({reply:'Other gardens ke liye requirements note kar li.',facts:{bhk:{value:'3 BHK',evidence:'3 BHK'},budgetRange:{value:'90 lakh',evidence:'budget 90 lakh'},visitInterest:{value:'Saturday',evidence:'visit Saturday'}},nextAction:'reply',waitingForBuyer:false});await x.inbound('2');await x.run();const e=x.rows('websiteEnquiry')[1];assert.equal(e.qualification.bhk.value,'3 BHK');assert.equal(e.qualification.budgetRange.value,'90 lakh');assert.equal(e.qualification.visitInterest.value,'Saturday');assert.equal(x.rows('websiteEnquiry')[0].qualification,undefined);
});
test('two workspaces with the same buyer phone cannot mix project prompts or facts',async t=>{
 const x=await fixture(t);await x.enquiry();const other=x.client();await other('signup',{email:'same-phone-other@example.test',password:'offline-other-password',company:'Other workspace',trial:true});const workspace=(await other('state')).f.id;
 const wa=async(op,b={})=>other('workspacewa',{...b,workspace,op,revision:(await other('workspacewa',{op:'state',workspace})).revision});await wa('save',{number:'223456789101112',waba:'987654321001122',version:'v24.0',token:'other-offline-token',secret:SECRET,verify:'other-offline-verify',otpTemplate:'buyer_code',brochureTemplate:'project_brochure',language:'en_US',allowedPhones:PHONE});await wa('check');await wa('enable',{flow:'ai'});await wa('qualification',{enabled:true,idleMinutes:30});
 const {id:project}=await other('crm',{workspace,op:'project',name:'Tenant two private gardens'});await other('erp',{workspace,op:'site',project,slug:'tenant-two',summary:'Only tenant two data',rera:'Offline-202',terms:'Sample',schedule:'By construction',plc:0,tax:5,rise:0,lat:30,lng:76,published:true});const guest=x.client();await guest('portal',{op:'enquiry',slug:'tenant-two',name:'Other tenant buyer',phone:PHONE,submission:randomUUID()});
 x.response({reply:'3 BHK note kar liya.',facts:{bhk:{value:'3 BHK',evidence:'3 BHK'}},nextAction:'reply',waitingForBuyer:false});await x.inbound('3 BHK chahiye',{workspace,sender:'223456789101112'});await x.run();assert.equal(x.prompts.length,1);assert.equal(JSON.parse(x.prompts[0].input).project.name,'Tenant two private gardens');assert(!x.prompts[0].input.includes(x.site.name));assert.equal(x.rows('websiteEnquiry')[0].qualification,undefined);const body=JSON.parse(x.db.prepare("SELECT body FROM op_records WHERE firm=? AND kind='websiteEnquiry'").get(workspace).body);assert.equal(body.qualification.bhk.value,'3 BHK');
});
test('reply context on a welcome selects its exact enquiry even with multiple projects',async t=>{
 const x=await fixture(t),first=await x.enquiry(x.site,{whatsappEnquiry:true});await x.run();const second=await x.project('Second residence','second-residence');await x.enquiry(second);await x.inbound('Location bhejo',{context:'mock-out-1'});await x.run();assert.equal(x.rows('waQualJob').at(-1).enquiry,first.record.id);assert.equal(JSON.parse(x.prompts[0].input).project.name,x.site.name);
});
test('welcome and Gemini provider uncertainty cannot create duplicate sends',async t=>{
 const x=await fixture(t);x.metaFail(true);await x.enquiry(x.site,{whatsappEnquiry:true});await x.run();await x.run();assert.equal(x.sent.length,1);assert.equal(x.rows('waEnquiryWelcome')[0].status,'Review');
 x.metaFail(false);await x.inbound('Location bhejo');x.metaFail(true);await x.run();await x.run();assert.equal(x.sent.length,2);assert.equal(x.turns().filter(r=>r.role==='Assistant')[0].delivery,'Review');assert.equal(x.prompts.length,1);
});
test('queued AI work is suppressed when configuration is disabled before dispatch',async t=>{
 const x=await fixture(t);await x.enquiry();await x.inbound('Location bhejo');await x.act('disable',{flow:'ai'});await x.run();assert.equal(x.prompts.length,0);assert.equal(x.sent.length,0);assert.equal(x.rows('waQualJob')[0].status,'Suppressed');
});

test('disabling Gemini cancels an already generated but unsent reply at final dispatch',async t=>{
 const x=await fixture(t);await x.enquiry();await x.inbound('Location bhejo');await x.qualificationTick();assert.equal(x.prompts.length,1);assert.equal(x.turns().find(r=>r.role==='Assistant').delivery,'Pending');await x.act('qualification',{enabled:false,idleMinutes:30,welcomeTemplate:'project_welcome',welcomeLanguage:'en_US'});await x.waTick();assert.equal(x.sent.length,0);assert.equal(x.turns().find(r=>r.role==='Assistant').delivery,'Suppressed');
});
test('model fact object arrays are rejected and invalid-response token usage is retained',async t=>{
 const x=await fixture(t);await x.enquiry();x.response({reply:'Hello',facts:[],nextAction:'reply',waitingForBuyer:false});await x.inbound('Hello');await x.run();assert.equal(x.rows('waQualJob')[0].status,'Review');assert.equal(x.rows('waAIUsage')[0].inputTokens,120);assert.equal(x.sent.length,0);
});

test('closed idle session absorbs emoji echoes and reopens with saved requirements',async t=>{
 const x=await fixture(t);await x.enquiry();x.response({reply:'Visit kab karna chahenge?',facts:{bhk:{value:'2 BHK',evidence:'2 BHK'}},nextAction:'reply',waitingForBuyer:true});await x.inbound('2 BHK chahiye');await x.run();x.advance(31*60000);await x.run();const before=x.prompts.length;await x.inbound('🙂');await x.run();assert.equal(x.prompts.length,before);x.response({reply:'Location bhej di.',facts:{},nextAction:'reply',waitingForBuyer:false});await x.inbound('Location bhejo');await x.run();assert.equal(x.prompts.length,before+1);assert.equal(JSON.parse(x.prompts.at(-1).input).confirmedFacts.bhk,'2 BHK');assert.equal(x.rows('waQualSession')[0].status,'Open');assert.equal(closingOnly('Thank you for the information!'),true);
});
test('server qualification limits and distinct welcome templates are enforced',async t=>{
 const x=await fixture(t);await x.act('qualification',{enabled:true,idleMinutes:0},400);await x.act('qualification',{enabled:true,idleMinutes:30,welcomeTemplate:'buyer_code'},400);await x.act('qualification',{enabled:true,idleMinutes:30,welcomeTemplate:'project_brochure'},400);assert.equal(x.sent.length,0);
});

test('private buyer data is redacted before Gemini and owner setup renders without secrets',async t=>{
 const x=await fixture(t);await x.enquiry();await x.inbound('Mera email buyer@example.test hai, phone +91 90000 01234. OTP 12345678. Location bhejo');await x.run();const input=x.prompts[0].input;for(const value of ['buyer@example.test',PHONE,'12345678','offline-meta-token',SECRET])assert(!input.includes(value));
 const current=await x.state();const context=vm.createContext({s:{u:{firm:x.workspace}},esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),configuration:current});vm.runInContext(readFileSync(new URL('./public/workspace-whatsapp.js',import.meta.url),'utf8')+';globalThis.html=WorkspaceWA.view(configuration);',context);for(const text of ['Gemini enquiry qualification','Save qualification settings','Enquiry welcome','AI usage','name="idleMinutes"'])assert(context.html.includes(text));assert(!context.html.includes('offline-meta-token'));assert(!context.html.includes(SECRET));
});


const confirmed={reply:'2 BHK, 70 lakh aur Saturday visit interest note kiya. Booking abhi confirm nahi hui hai.',facts:{bhk:{value:'2 BHK',evidence:'2 BHK'},budgetRange:{value:'70 lakh',evidence:'70 lakh'},visitInterest:{value:'Saturday',evidence:'Saturday'}},nextAction:'reply',waitingForBuyer:false};
const requirementText='Mujhe 2 BHK chahiye. Budget ₹70 lakh tak hai. Saturday ko site visit karna chahta hoon.';
async function pair(x,exactIds=false){const old=await x.enquiry();x.advance(61000);const fresh=await x.enquiry();if(exactIds){x.db.prepare('UPDATE op_records SET id=29 WHERE id=?').run(old.record.id);x.db.prepare('UPDATE op_records SET id=52 WHERE id=?').run(fresh.record.id);old.record.id=29;fresh.record.id=52;}return {old,fresh};}
const sendRef=(x,e,extra={})=>x.inbound('Enquiry ke baare mein baat karni hai. Ref '+e.record.chatRef,extra);
function factsOf(x,id){return x.rows('websiteEnquiry').find(r=>r.id===id).qualification;}

test('new enquiry #52 remains authoritative over old #29 including a stale quoted-message context',async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x,true);
 // Represent the previously sent brochure for #29 without invoking any provider.
 const oldJob=x.rows('waBrochure').find(r=>r.enquiry===old.record.id)||x.rows('waBrochure')[0];
 x.db.prepare('UPDATE op_records SET body=json_set(body,\'$.enquiry\',29,\'$.remote\',\'old-brochure-29\') WHERE id=?').run(oldJob.id);
 await sendRef(x,fresh);await x.run();assert.equal(JSON.parse(x.thread().profile).enquiryLink.enquiry,52);
 x.response(confirmed);await x.inbound(requirementText,{id:'new-requirements-52',context:'old-brochure-29'});await x.run();
 assert.equal(factsOf(x,29),undefined);assert.equal(factsOf(x,52).bhk.value,'2 BHK');assert.equal(factsOf(x,52).budgetRange.value,'70 lakh');assert.equal(factsOf(x,52).visitInterest.value,'Saturday');
 const p=JSON.parse(x.thread().profile);assert.equal(p.enquiry,52);assert.equal(p.enquiryLink.enquiry,52);assert.equal(p.qualification.enquiry,52);assert.equal(p.qualification.facts.bhk,'2 BHK');
 const notes=x.db.prepare("SELECT detail FROM history WHERE firm=? AND detail LIKE 'Buyer requirements%'").all(x.workspace);assert.equal(notes.length,1);assert.match(notes[0].detail,/enquiry #52/);assert(!notes[0].detail.includes('#29'));
 assert.equal(x.db.prepare('SELECT COUNT(*) n FROM tours WHERE firm=?').get(x.workspace).n,0,'interest does not book a visit');
 const context=vm.createContext({document:{addEventListener(){}},s:{sales:{threads:[x.thread()],turns:x.turns(),used:0,wallet:0,connected:true,docs:[]},crm:{},f:{credits:100}},esc:value=>String(value??''),btn:label=>label,leadName:()=> 'Offline buyer',fmt:String,stamp:String});vm.runInContext(readFileSync(new URL('./public/sales.js',import.meta.url),'utf8')+';globalThis.html=inbox();',context);assert.match(context.html,/Enquiry #52/);assert(!context.html.includes('Enquiry #29'));
 const jobs=x.rows('waQualJob').length,updates=notes.length,replies=x.sent.length;await x.inbound(requirementText,{id:'new-requirements-52',context:'old-brochure-29'});await x.run();assert.equal(x.rows('waQualJob').length,jobs);assert.equal(x.sent.length,replies);assert.equal(x.db.prepare("SELECT COUNT(*) n FROM history WHERE firm=? AND detail LIKE 'Buyer requirements%'").get(x.workspace).n,updates);
});

test('multiple same-project enquiries without a verified link never choose oldest or latest',async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x);x.response(confirmed);await x.inbound(requirementText);await x.run();assert.equal(x.prompts.length,0);assert.equal(factsOf(x,old.record.id),undefined);assert.equal(factsOf(x,fresh.record.id),undefined);assert.match(x.turns().at(-1).body,/exact Ref/);
 // A legacy cached id alone is not a verified conversation link.
 const p=JSON.parse(x.thread().profile);p.project=x.site.id;p.enquiry=old.record.id;p.geminiContext=true;delete p.enquiryLinkBlocked;x.db.prepare('UPDATE threads SET profile=? WHERE id=?').run(JSON.stringify(p),x.thread().id);
 await x.inbound(requirementText);await x.run();assert.equal(x.prompts.length,0);assert.equal(x.rows('waQualJob').length,0);
});

for(const type of ['malformed','unknown','other buyer','other workspace'])test('invalid Ref has no fallback writes: '+type,async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x);await sendRef(x,fresh);await x.run();const calls=x.prompts.length;
 let ref=type==='malformed'?'invalid-reference':randomUUID();
 if(type==='other buyer'||type==='other workspace') {
   const foreignRef=randomUUID();ref=foreignRef;const firm=type==='other workspace'?999:x.workspace,lead=type==='other buyer'?999:fresh.record.lead;
   if(type==='other workspace')x.db.prepare("INSERT INTO firms(id,name,plan) VALUES(999,'Foreign fixture','Free')").run();
   x.db.prepare("INSERT INTO op_records(firm,kind,ref,lead,project,body,at) VALUES(?,'websiteEnquiry',?,?,?,?,?)").run(firm,'foreign-fixture',lead,x.site.id,JSON.stringify({chatRef:foreignRef}),Date.now());
 }
 x.response(confirmed);await x.inbound(requirementText+' Ref '+ref);await x.run();assert.equal(x.prompts.length,calls);assert.equal(factsOf(x,old.record.id),undefined);assert.deepEqual(factsOf(x,fresh.record.id),{});assert.match(x.turns().at(-1).body,/reference could not be verified/);
 await x.inbound(requirementText);await x.run();assert.equal(x.prompts.length,calls,'must confirm a valid Ref after an invalid reference');
});

test('delayed old Ref and duplicate events cannot reactivate an earlier enquiry or cancel current work',async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x);await sendRef(x,old,{id:'earlier-ref'});await x.run();const oldAt=x.providerTime();await sendRef(x,fresh);await x.run();x.response(confirmed);await x.inbound(requirementText);
 await sendRef(x,old,{id:'delayed-earlier-ref',timestamp:oldAt});await x.run();assert.equal(JSON.parse(x.thread().profile).enquiryLink.enquiry,fresh.record.id);assert.deepEqual(factsOf(x,old.record.id),{});assert.equal(factsOf(x,fresh.record.id).bhk.value,'2 BHK');
 const jobs=x.rows('waQualJob').length;await sendRef(x,old,{id:'earlier-ref',timestamp:oldAt});await x.run();assert.equal(x.rows('waQualJob').length,jobs);assert.equal(JSON.parse(x.thread().profile).enquiry,fresh.record.id);
 // Explicit, genuinely newer Ref can intentionally switch back.
 x.response({reply:'Previous enquiry continue karte hain.',facts:{},nextAction:'reply',waitingForBuyer:false});await sendRef(x,old);await x.run();assert.equal(JSON.parse(x.thread().profile).enquiryLink.enquiry,old.record.id);
});

test('switch during an in-flight Gemini request suppresses its facts and reply',async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x);await sendRef(x,old);await x.run();let release,started;const ready=new Promise(r=>started=r),result=new Promise(r=>release=r);let first=true;
 x.response(async()=>{if(first){first=false;started();return await result;}return {output_text:JSON.stringify({reply:'Nayi enquiry ready hai.',facts:{},nextAction:'reply',waitingForBuyer:false}),usage:{total_input_tokens:1,total_output_tokens:1}};});
 await x.inbound(requirementText);const work=x.qualificationTick();await ready;const generation=JSON.parse(x.thread().profile).enquiryLink.generation;
 await sendRef(x,fresh);assert.notEqual(JSON.parse(x.thread().profile).enquiryLink.generation,generation);release({output_text:JSON.stringify(confirmed),usage:{total_input_tokens:3,total_output_tokens:2}});await work;await x.waTick();
 assert.deepEqual(factsOf(x,old.record.id),{});assert.deepEqual(factsOf(x,fresh.record.id)||{},{});assert.equal(x.rows('waQualJob').find(j=>j.message!=='mock-in-1'&&j.enquiry===old.record.id).status,'Suppressed');assert.equal(JSON.parse(x.thread().profile).qualification.enquiry,fresh.record.id);
});

test('old quoted reply alone cannot select among same-project enquiries without a verified link',async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x);const brochure=x.rows('waBrochure')[0];x.db.prepare("UPDATE op_records SET body=json_set(body,'$.remote','quoted-old-brochure') WHERE id=?").run(brochure.id);x.response(confirmed);await x.inbound(requirementText,{context:'quoted-old-brochure'});await x.run();assert.equal(x.prompts.length,0);assert.equal(factsOf(x,old.record.id),undefined);assert.equal(factsOf(x,fresh.record.id),undefined);assert.match(x.turns().at(-1).body,/exact Ref/);
});
test('same-second reordered Ref cannot replace current verified context',async t=>{
 const x=await fixture(t),{old,fresh}=await pair(x);await sendRef(x,fresh);await x.run();const stamp=x.providerTime(),generation=JSON.parse(x.thread().profile).enquiryLink.generation;await sendRef(x,old,{timestamp:stamp,id:'same-second-old'});await x.run();assert.equal(JSON.parse(x.thread().profile).enquiryLink.enquiry,fresh.record.id);assert.equal(JSON.parse(x.thread().profile).enquiryLink.generation,generation);assert.equal(x.prompts.length,1);
});

test('an unavailable linked project does not fall back to another enquiry without a Ref',async t=>{
 const x=await fixture(t);const first=await x.enquiry();await sendRef(x,first);await x.run();const second=await x.project('Other public residence','other-public-residence');const other=await x.enquiry(second);x.db.prepare("UPDATE op_sites SET details=json_set(details,'$.published',json('false')) WHERE firm=? AND project=?").run(x.workspace,x.site.id);const calls=x.prompts.length;x.response(confirmed);await x.inbound(requirementText);await x.run();assert.equal(x.prompts.length,calls);assert.equal(factsOf(x,other.record.id),undefined);assert.match(x.turns().at(-1).body,/unavailable/);
});
