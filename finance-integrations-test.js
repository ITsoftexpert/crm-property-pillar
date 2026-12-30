import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request } from "node:http";
import { randomBytes, createHmac, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { TOTP, Secret } from "otpauth";
import { app } from "./server.js";
import { postgres } from "./pg-store.js";
import { signature3 } from "./finance-adapters.js";
import { publicURL, publicAddress } from "./finance-http.js";
import { partnerWebsite } from "./partner-website-adapter.mjs";

const pass = "phase3-test-account-12345", shared = "phase3-signed-secret-".repeat(3);
async function fixture(t, options = {}) {
  let clock = Date.now();
  const db = options.db || (process.env.PILLAR_FINANCE_PG_FILE ?
    postgres(JSON.parse(readFileSync(process.env.PILLAR_FINANCE_PG_FILE,"utf8")),true) : new DatabaseSync(":memory:"));
  const runtime = app(":memory:",()=>clock,{ db, mfaKey:randomBytes(32), integrationKey:randomBytes(32),
    manualFinance:true, manualFactory:true, manualSocial:true, manualBridge:true, manualLeadSources:true,
    manualRevenue:true, manualConversion:true, classify:async()=>({}), ...options });
  runtime.server.listen(0,"127.0.0.1"); await once(runtime.server,"listening");
  t.after(()=>new Promise(resolve=>runtime.server.close(resolve)));
  const origin = options.origin || "http://127.0.0.1:"+runtime.server.address().port;
  function client() {
    let cookie="";
    const call = async(action,body={},expected=200,headers={})=>{
      const response=await new Promise((resolve,reject)=>{
        const req=request({hostname:"127.0.0.1",port:runtime.server.address().port,path:action.startsWith("/")?action:"/api/"+action,
          method:"POST",headers:{host:new URL(origin).host,origin,cookie,"content-type":"application/json",...headers}},resolve);
        req.on("error",reject);req.end(typeof body==="string"?body:JSON.stringify(body));
      });
      let raw="";for await(const part of response)raw+=part;
      if(response.headers["set-cookie"])cookie=response.headers["set-cookie"].map(c=>c.split(";")[0]).join("; ");
      assert.equal(response.statusCode,expected,action+": "+raw.slice(0,300));
      return raw==="ok"?raw:JSON.parse(raw);
    };return call;
  }
  const owner=client();await owner("signup",{email:"owner@example.test",company:"Phase Three",password:pass,trial:true});
  const workspace=(await owner("state")).f.id;
  const {id:project}=await owner("crm",{workspace,op:"project",name:"Finance Project"});
  const finance=(body,status)=>owner("finance",{workspace,...body},status);
  const connection=async kind=>(await finance({op:"state"})).connections.find(c=>c.kind===kind);
  const save=async(kind,fields)=>finance({op:"save",kind,revision:(await connection(kind)).revision,...fields});
  const pump=async(n=1)=>{for(let i=0;i<n;i++)await runtime.financeTick();};
  const one=(q,...p)=>db.prepare(q).get(...p),run=(q,...p)=>db.prepare(q).run(...p);
  async function admin() {
    await runtime.createAdmin("admin@example.test",pass);
    const call=client();await call("login",{email:"admin@example.test",password:pass});
    const setup=await call("security",{op:"begin",password:pass});
    const factor=new TOTP({secret:Secret.fromBase32(setup.secret)});
    await call("security",{op:"confirm",code:factor.generate({timestamp:clock})});
    return {call,act:async(body,status)=>{clock+=31000;return call("paymentsetup",{...body,otp:factor.generate({timestamp:clock})},status);}};
  }
  async function receipt() {
    const lead=(await owner("crm",{workspace,op:"lead",name:"ERP Buyer",phone:"9876543210"})).id;
    // A fixture writes the same internal ledger records that the verified ERP
    // booking/receipt service owns. No provider payments are fabricated in app code.
    const unit=run("INSERT INTO items(firm,kind,name,created) VALUES(?,'units','Unit 1',?)",workspace,clock).lastInsertRowid;
    run("INSERT INTO units(id,firm,project,label,layout,price) VALUES(?,?,?,'Unit 1','2 BHK',100000)",unit,workspace,project);
    const deal=run("INSERT INTO deals(firm,lead,unit,price,commission,created,due) VALUES(?,?,?,100000,0,?,?)",workspace,lead,unit,clock,clock+86400000).lastInsertRowid;
    run("INSERT INTO receipts(firm,deal,amount,reference,method,created,actor) VALUES(?,?,10000,'BANK-TEST-1','Bank',?,NULL)",workspace,deal,clock);
    return {lead,deal,id:one("SELECT id FROM receipts WHERE firm=?",workspace).id};
  }
  return {...runtime,origin,db,owner,workspace,project,finance,save,connection,pump,one,run,client,admin,receipt,
    now:()=>clock,advance:n=>{clock+=n;}};
}

test("finance connections encrypt credentials, reject stale/foreign/member access and require setup",async t=>{
  const x=await fixture(t);
  await x.save("zoho",{region:"in",organization:"123",clientId:"client",clientSecret:"secret-value",refreshToken:"refresh-value"});
  const state=await x.finance({op:"state"});assert.equal(state.connections.find(c=>c.kind==="zoho").status,"Setup required");
  assert(!JSON.stringify(state).includes("secret-value"));
  assert(!x.one("SELECT body FROM op_records WHERE kind='finance3Connection'").body.includes("refresh-value"));
  await x.finance({op:"save",kind:"zoho",revision:null,region:"in",organization:"123",clientId:"x",clientSecret:"x",refreshToken:"x"},409);
  const other=x.client();await other("signup",{email:"other@example.test",company:"Other",password:pass,trial:true});
  await other("finance",{workspace:x.workspace,op:"state"},403);
  const {invite}=await x.owner("invite",{workspace:x.workspace,email:"member@example.test"});
  const member=x.client();await member("signup",{email:"member@example.test",password:pass,invite});
  await member("finance",{workspace:x.workspace,op:"state"},403);
});

test("signed custom feed maps only server-side project; duplicate IDs and phone re-enquiries reuse the CRM",async t=>{
  const x=await fixture(t);
  await x.save("custom",{project:x.project,secret:shared,fields:{name:"contact.name",phone:"contact.phone",email:"contact.email"}});
  const setup=await x.finance({op:"test",kind:"custom"});assert.match(setup.message,/Setup required/);
  const send=async(event,phone="9876543210",bad=false,extra={})=>{
    const path="/finance-hooks/"+x.workspace+"/custom",body={type:"lead.enquiry",event,workspace:999,project:999,
      data:{contact:{name:"Custom Buyer",phone,email:"buyer@example.test"}},...extra};
    const raw=JSON.stringify(body),time=String(x.now());
    return x.owner(path,raw,bad?403:200,{"x-pillar-time":time,"x-pillar-signature":bad?"bad":signature3(shared,time+"\n"+path+"\n"+raw)});
  };
  await send("event-1","9876543210",true);assert.equal(x.one("SELECT count(*) n FROM prospects").n,0);
  await send("event-1");await x.pump();
  const lead=x.one("SELECT * FROM prospects");assert.equal(lead.source,"Partner");
  assert.equal(x.one("SELECT project FROM op_records WHERE kind='leadEnquiry'").project,x.project);
  assert.equal((await send("event-1")).duplicate,true);await x.pump();
  await send("event-2","+91 98765 43210");await x.pump();
  assert.equal(x.one("SELECT count(*) n FROM prospects").n,1);
  assert.equal(x.one("SELECT count(*) n FROM ad_events").n,2);
  assert.equal(x.one("SELECT agent FROM prospects").agent,lead.agent);
  const state=await x.finance({op:"state"});assert.equal(state.jobs[0].status,"Processed");
  const c=await x.connection("custom");await x.finance({op:"disconnect",kind:"custom",revision:c.revision});
  await x.owner("/finance-hooks/"+x.workspace+"/custom",{},404);
});

test("managed outbound custom relay requires workspace-bound proof and does not resend an accepted snapshot",async t=>{
  let posts=0,workspace;
  const x=await fixture(t,{transport:async(url,options)=>{
    assert.equal(url,"https://relay.example.com/pillar");
    const body=JSON.parse(options.body);assert.equal(body.workspace,workspace);
    if(body.operation==="connection-test")return Response.json({event:body.event,workspace,status:"accepted",
      proof:signature3(shared,"connection-response\n"+workspace+"\n"+body.event)});
    posts++;
    assert.equal(options.headers["idempotency-key"],body.event);
    return Response.json({event:body.event,workspace,status:"accepted",receipt:"relay-receipt-1",
      proof:signature3(shared,"relay-response\n"+workspace+"\n"+body.event+"\nrelay-receipt-1")});
  }});workspace=x.workspace;
  await x.save("custom",{project:x.project,secret:shared,url:"https://relay.example.com/pillar",fields:{name:"name",phone:"phone"}});
  await x.finance({op:"test",kind:"custom"});await x.pump();await x.finance({op:"enableRelay",kind:"custom"});
  await x.owner("crm",{workspace,op:"lead",name:"Outbound Buyer",phone:"9876543210"});
  await x.bridgeTick();assert.equal(posts,1);await x.bridgeTick();assert.equal(posts,1);
  assert.equal((await x.owner("bridge",{workspace,op:"state"})).jobs.find(j=>j.key==="custom").status,"Accepted");
});

function zohoTransport(fixtureData) {
  return async(url,options={})=>{
    const path=new URL(url).pathname;
    if(path.endsWith("/oauth/v2/token"))return Response.json({access_token:"test-access"});
    if(path.endsWith("/organizations"))return Response.json({code:0,organizations:[{organization_id:"123",currency_code:"INR",is_org_active:true}]});
    if(path.endsWith("/invoices/31"))return Response.json({code:0,invoice:{invoice_id:"31",customer_id:"21",currency_code:"INR",balance:1000,status:"sent"}});
    if(path.endsWith("/customerpayments")&&options.method==="POST"){
      fixtureData.posts++;
      fixtureData.payment={payment_id:"9001",...JSON.parse(options.body),currency_code:"INR"};
      if(fixtureData.loseResponse)throw Error("secret-provider-response");
      return Response.json({code:0,payment:{payment_id:"9001"}});
    }
    if(path.endsWith("/customerpayments/9001"))return Response.json({code:0,payment:fixtureData.mismatch?{...fixtureData.payment,amount:999}:fixtureData.payment});
    if(path.endsWith("/customerpayments"))return Response.json({code:0,customerpayments:fixtureData.payment?[fixtureData.payment]:[],page_context:{has_more_page:false}});
    throw Error("Unexpected fixture request "+path);
  };
}
async function setupZoho(x) {
  await x.save("zoho",{region:"in",organization:"123",clientId:"client",clientSecret:"secret",refreshToken:"refresh"});
  await x.finance({op:"test",kind:"zoho"});await x.pump();
  const r=await x.receipt();await x.finance({op:"mapping",kind:"zoho",deal:r.deal,customer:"21",invoice:"31"});
  return r;
}
test("Zoho receipt is verified by readback, mapped once and never reposted on duplicate/recovery",async t=>{
  const data={posts:0};const x=await fixture(t,{transport:zohoTransport(data)}),r=await setupZoho(x);
  await x.finance({op:"postReceipt",kind:"zoho",receipt:r.id,confirm:"POST"});await x.pump();
  let j=(await x.finance({op:"state"})).jobs.find(j=>j.kind==="receipt");
  assert.equal(j.status,"Matched");assert.equal(j.remote,"9001");assert.equal(data.posts,1);
  await x.finance({op:"postReceipt",kind:"zoho",receipt:r.id,confirm:"POST"});await x.pump();assert.equal(data.posts,1);
  await x.owner("vendor",{workspace:x.workspace,op:"post",target:"zoho",receipt:r.id,confirm:"POST"},409);
});
test("Zoho ambiguous writes recover with a lookup; a mismatched remote amount stays in review",async t=>{
  const data={posts:0,loseResponse:true};const x=await fixture(t,{transport:zohoTransport(data)}),r=await setupZoho(x);
  await x.finance({op:"postReceipt",kind:"zoho",receipt:r.id,confirm:"POST"});await x.pump();
  let j=(await x.finance({op:"state"})).jobs.find(j=>j.kind==="receipt");assert.equal(j.status,"Review");
  assert(!JSON.stringify(j).includes("secret-provider"));
  data.mismatch=true;await x.finance({op:"retry",kind:"zoho",job:j.ref});await x.pump();
  j=(await x.finance({op:"state"})).jobs.find(j=>j.kind==="receipt");assert.equal(j.status,"Review");assert.equal(data.posts,1);
  data.mismatch=false;await x.finance({op:"retry",kind:"zoho",job:j.ref});await x.pump();
  j=(await x.finance({op:"state"})).jobs.find(j=>j.kind==="receipt");assert.equal(j.status,"Matched");assert.equal(data.posts,1);
});

test("an existing native Zoho remote ID is read back with its original reference, never posted again",async t=>{
  const data={posts:0};const x=await fixture(t,{transport:zohoTransport(data)}),r=await setupZoho(x);
  data.payment={payment_id:"9001",customer_id:"21",reference_number:"BANK-TEST-1",currency_code:"INR",amount:100,
    invoices:[{invoice_id:"31",amount_applied:100}]};
  x.run("INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,'post33',?,?,?)",x.workspace,"zoho-"+r.id,
    JSON.stringify({status:"Accepted",remote:"9001"}),x.now());
  await x.finance({op:"postReceipt",kind:"zoho",receipt:r.id,confirm:"POST"});await x.pump();
  assert.equal((await x.finance({op:"state"})).jobs.find(j=>j.kind==="receipt").status,"Matched");assert.equal(data.posts,0);
});

test("invoice email authorization, verified document, delivery status and duplicate protection are separate",async t=>{
  let sends=0;
  const x=await fixture(t,{financeMailTransport:async()=>{sends++;return{status:"Accepted",remote:"mail-test-id"};},transport:async url=>{
    assert(url.endsWith("/emails/mail-test-id"));return Response.json({id:"mail-test-id",last_event:"delivered"});}});
  await x.save("invoice",{provider:"resend",sender:"billing@example.com",key:"re_fixture_key_123456"});
  await x.finance({op:"enableEmail",kind:"invoice"},409);
  await x.finance({op:"test",kind:"invoice",inbox:"owner@example.test"});await x.pump();
  await x.finance({op:"enableEmail",kind:"invoice"});
  // A persisted billing document fixture stands in for the existing verified
  // charges -> invoice32 generator (covered separately by the billing suite).
  x.run("INSERT INTO op_records(firm,kind,ref,body,at) VALUES(?,'invoice32','verified-document',?,?)",x.workspace,
    JSON.stringify({number:"PILLAR-TEST",amount:19900,currency:"INR",item:"100 credits",date:x.now(),customer:"Phase Three",order:"verified-order",provider:"razorpay",tax:null}),x.now());
  await x.finance({op:"sendInvoice",kind:"invoice",document:"missing"},404);
  await x.finance({op:"sendInvoice",kind:"invoice",document:"verified-document"});await x.pump();
  let j=(await x.finance({op:"state"})).jobs.find(j=>j.kind==="invoice");assert.equal(j.status,"Accepted");assert.equal(sends,2);
  await x.finance({op:"sendInvoice",kind:"invoice",document:"verified-document"});await x.pump();assert.equal(sends,2);
  await x.finance({op:"delivery",kind:"invoice",job:j.ref});await x.pump();
  j=(await x.finance({op:"state"})).jobs.find(j=>j.kind==="invoice");assert.equal(j.status,"Delivered");
  assert.equal(x.one("SELECT count(*) n FROM op_records WHERE kind='workspaceEmail'").n,0);
});

test("partner website proves its signed connection; pairing, sign-in grant and unlink use existing authorization",async t=>{
  let x;
  const website=partnerWebsite({origin:"https://crm.example.com",verifiedSession:async()=>({verified:true,csrfValid:true,subject:"website-owner"}),
    resolveWorkspace:async()=>({workspace:x.workspace,secret:shared}),connectionFor:async workspace=>({workspace,secret:shared})});
  x=await fixture(t,{transport:async(url,options)=>Response.json(await website.connection({method:options.method,rawBody:options.body,headers:options.headers}))});
  await x.finance({op:"save",kind:"partner",revision:null,origin:"https://unapproved.example.com",secret:shared},403);
  await x.save("partner",{origin:"https://thepropertypillar.com",secret:shared});
  await x.finance({op:"test",kind:"partner"});await x.pump();
  assert.equal((await x.connection("partner")).status,"Connected");
  await x.finance({op:"enableRelay",kind:"partner"});
  const {linkCode}=await x.owner("bridge",{workspace:x.workspace,op:"partner",confirm:"LINK",sso:"yes"});
  const data={event:randomUUID(),subject:"website-owner",verified:true,code:linkCode},path="/bridge/"+x.workspace+"/pillar",raw=JSON.stringify(data),time=String(x.now());
  await x.owner(path,raw,200,{"x-pillar-time":time,"x-pillar-signature":signature3(shared,time+"\n"+path+"\n"+raw)});
  assert.equal(x.one("SELECT count(*) n FROM partner_links").n,1);
  await x.owner("bridge",{workspace:x.workspace,op:"unlink",confirm:"UNLINK"});assert.equal(x.one("SELECT count(*) n FROM partner_links").n,0);
  await assert.rejects(website.connection({method:"POST",rawBody:JSON.stringify({workspace:x.workspace}),headers:{}}));
});

test("platform gateway setup requires fresh admin MFA and real API test before enabling checkout",async t=>{
  let calls=0;
  const x=await fixture(t,{origin:"https://crm.example.com",transport:async(url,options)=>{calls++;assert(url.endsWith("/payments?count=1"));
    assert.equal(options.headers.authorization,"Basic "+Buffer.from("rzp_test_phase3:secret-phase3").toString("base64"));return Response.json({items:[]});}});
  const a=await x.admin();
  await x.owner("paymentsetup",{op:"state"},403);
  const save={op:"save",provider:"razorpay",mode:"sandbox",revision:null,keyId:"rzp_test_phase3",key:"secret-phase3",webhook:shared};
  await a.call("paymentsetup",save,400);
  let state=await a.act(save);assert.equal(state.status,"Setup required");assert(!JSON.stringify(state).includes("secret-phase3"));
  await a.act({op:"enable",revision:state.revision},409);
  state=await a.act({op:"test",revision:state.revision});assert.equal(state.verified,true);assert.equal(calls,1);
  state=await a.act({op:"enable",revision:state.revision});assert.equal(state.enabled,true);
  assert.deepEqual((await x.owner("state")).billing.providers,["razorpay"]);
  state=await a.act({op:"disconnect",revision:state.revision});assert.equal(state.saved,false);
  assert.deepEqual((await x.owner("state")).billing.providers,[]);
});

test("provider status recovery activates credits once; duplicate webhooks and pending refunds reconcile once",async t=>{
  let ref,remote="plink_fixture3",reads=0,refunds=0,refundReference;
  const x=await fixture(t,{origin:"https://crm.example.com",transport:async(url,options)=>{
    if(url.endsWith("/payments?count=1"))return Response.json({items:[]});
    if(url.endsWith("/payment_links")&&options.method==="POST"){ref=JSON.parse(options.body).reference_id;return Response.json({id:remote,short_url:"https://rzp.io/fixture3"});}
    if(url.endsWith("/payment_links/"+remote)){reads++;return Response.json({id:remote,reference_id:ref,status:"paid",payments:[{payment_id:"pay_fixture3"}]});}
    if(url.endsWith("/payments/pay_fixture3"))return Response.json({id:"pay_fixture3",status:"captured",amount:19900,currency:"INR"});
    if(url.endsWith("/payments/pay_fixture3/refund")){refunds++;refundReference=JSON.parse(options.body).receipt;return Response.json({id:"rfnd_fixture3",payment_id:"pay_fixture3",amount:19900,status:"pending"});}
    if(url.endsWith("/payments/pay_fixture3/refunds?count=100"))return Response.json({items:[{id:"rfnd_fixture3",payment_id:"pay_fixture3",amount:19900,status:"processed",receipt:refundReference}]});
    throw Error("Unexpected request");
  }});
  const a=await x.admin();let state=await a.act({op:"save",provider:"razorpay",mode:"sandbox",revision:null,keyId:"rzp_test_phase3",key:"secret",webhook:shared});
  await a.act({op:"test",revision:state.revision});await a.act({op:"enable",revision:state.revision});
  await x.owner("checkout",{workspace:x.workspace,op:"topup",provider:"razorpay",amount:19900,credits:100});
  await x.owner("paymentrecover",{workspace:x.workspace,ref});assert.equal((await x.owner("state")).billing.balance,100);
  await x.owner("paymentrecover",{workspace:x.workspace,ref});assert.equal((await x.owner("state")).billing.balance,100);assert.equal(reads,2);
  const event={event:"payment_link.paid",payload:{payment_link:{entity:{id:remote,status:"paid",reference_id:ref}},payment:{entity:{id:"pay_fixture3",status:"captured",amount:19900,currency:"INR"}}}};
  const raw=JSON.stringify(event),headers={"x-razorpay-event-id":"event-fixture3","x-razorpay-signature":signature3(shared,raw)};
  await x.owner("/billing/razorpay",raw,200,headers);await x.owner("/billing/razorpay",raw,200,headers);
  assert.equal((await x.owner("state")).billing.balance,100);
  assert.equal(x.one("SELECT status FROM billing_inbox").status,"Processed");
  state=await a.act({op:"refund",payment:"pay_fixture3",confirm:"REFUND",revision:state.revision});
  assert.equal(state.refundRequests[0].status,"Accepted");assert.equal((await x.owner("state")).billing.balance,100);
  state=await a.act({op:"refundStatus",payment:"pay_fixture3"});assert.equal(state.refundRequests[0].status,"Processed");
  assert.equal((await x.owner("state")).billing.balance,0);
  await a.act({op:"refundStatus",payment:"pay_fixture3"});assert.equal((await x.owner("state")).billing.balance,0);assert.equal(refunds,1);
});

test("disconnect during provider validation cancels late success without restoring credentials",async t=>{
  let begin,release;
  const waiting=new Promise(resolve=>{begin=resolve;});
  const x=await fixture(t,{transport:async url=>{
    if(url.endsWith("/oauth/v2/token")){begin();await new Promise(resolve=>{release=resolve;});return Response.json({access_token:"test"});}
    return Response.json({code:0,organizations:[{organization_id:"123",currency_code:"INR"}]});
  }});
  await x.save("zoho",{region:"in",organization:"123",clientId:"client",clientSecret:"secret",refreshToken:"refresh"});
  await x.finance({op:"test",kind:"zoho"});const pending=x.pump();await waiting;
  const c=await x.connection("zoho");await x.finance({op:"disconnect",kind:"zoho",revision:c.revision});release();await pending;
  const state=await x.finance({op:"state"});assert.equal(state.connections.find(c=>c.kind==="zoho").status,"Disconnected");
  assert.equal(state.jobs[0].status,"Cancelled");
});

test("an expired email sending lease never automatically resends an uncertain message",async t=>{
  let sends=0;
  const x=await fixture(t,{financeMailTransport:async()=>{sends++;return{status:"Accepted",remote:"test-mail"};}});
  await x.save("invoice",{provider:"resend",sender:"billing@example.com",key:"re_fixture_key_123456"});
  await x.finance({op:"test",kind:"invoice",inbox:"owner@example.test"});await x.pump();
  const row=x.one("SELECT id,body FROM op_records WHERE kind='finance3Job'");
  const value=JSON.parse(row.body);value.status="Processing";value.phase="Sending";value.lease="old-worker";value.due=x.now()-1;
  x.run("UPDATE op_records SET body=? WHERE id=?",JSON.stringify(value),row.id);
  await x.pump();assert.equal(sends,1);assert.equal((await x.finance({op:"state"})).jobs[0].status,"Review");
});

test("relay endpoint validation rejects private addresses and unsafe URL forms",()=>{
  for(const url of ["http://localhost:9000","https://127.0.0.1","https://user:pass@example.com","https://example.com?a=1","https://service.internal"])
    assert.throws(()=>publicURL(url));
  for(const address of ["127.0.0.1","10.0.0.1","172.16.1.2","192.168.1.1","169.254.169.254","100.64.0.1","::1","fc00::1","::ffff:127.0.0.1"])
    assert.equal(publicAddress(address),false,address);
  assert.equal(publicAddress("8.8.8.8"),true);
});

if(process.env.PILLAR_FINANCE_PG_FILE)test("PostgreSQL finance migration is additive, idempotent and preserves existing users",async()=>{
  const {default:pg}=await import("pg"),{upgrade20}=await import("./upgrade20.js");
  const cfg=JSON.parse(readFileSync(process.env.PILLAR_FINANCE_PG_FILE,"utf8")),schema="finance_upgrade_"+randomUUID().replaceAll("-","");
  const db=new pg.Client(cfg);await db.connect();
  try{
    await db.query("CREATE SCHEMA "+schema);await db.query("SET search_path TO "+schema);
    const old=readFileSync(new URL("./schema20.sql",import.meta.url),"utf8")
      .replace(/CREATE TABLE platform_billing[^;]*;\n/g,"").replace(/CREATE TABLE billing_inbox[^;]*;\n/g,"").replace(/CREATE INDEX billing_inbox_due[^;]*;\n/g,"");
    await db.query(old);await db.query("INSERT INTO users(email) VALUES('preserved@example.test')");
    await upgrade20({...cfg,schema});await upgrade20({...cfg,schema});
    assert.equal((await db.query("SELECT email FROM users")).rows[0].email,"preserved@example.test");
    assert.equal((await db.query("SELECT count(*) FROM billing_inbox")).rows[0].count,"0");
  }finally{await db.query("DROP SCHEMA IF EXISTS "+schema+" CASCADE");await db.end();}
});


function testPasskey(x,uid) {
  // Metadata-only test credential. Browser checks perform actual WebAuthn signing.
  x.run('INSERT INTO platform_passkeys(id,uid,public_key,counter,transports,created) VALUES(?,?,?,?,?,?)',Buffer.from('finance-offline-credential-'+uid).toString('base64url'),uid,'offline-unused-public-key',0,'["internal"]',x.now());
}
test('Payment Setup passkey allowlist accepts every supported payment action only in its own scope',async t=>{
  const x=await fixture(t),a=await x.admin(),uid=x.one("SELECT id FROM users WHERE email='admin@example.test'").id;
  testPasskey(x,uid);
  const local='http://localhost:'+x.server.address().port,headers={host:new URL(local).host,origin:local};
  for(const op of ['save','test','enable','disconnect','recover','retryEvent','closeEvent','refund','refundStatus']) {
    x.advance(61000);
    const challenge=await a.call('passkey',{op:'auth-options',intent:{scope:'paymentsetup',workspace:null,op,revision:null}},200,headers);
    assert.equal(challenge.userVerification,'required');assert.equal(challenge.rpId,'localhost');
  }
  for(const intent of [{scope:'paymentsetup',op:'save-email'},{scope:'signupdelivery',op:'enable'},{scope:'other-screen',op:'save'}]){
    x.advance(61000);await a.call('passkey',{op:'auth-options',intent},400,headers);
  }
  x.advance(61000);await a.call('passkey',{op:'auth-options',intent:{op:'save-email',revision:null}},200,headers);
  assert.equal(x.one('SELECT COUNT(*) n FROM platform_billing').n,0,'approval requests never save or enable a gateway');
});
test('HTTPS staging uses enrolled TOTP even when the admin also has an existing localhost passkey',async t=>{
  let reads=0;
  const x=await fixture(t,{origin:'https://payment-staging.example.test',staging:true,transport:async url=>{reads++;assert(url.endsWith('/payments?count=1'));return Response.json({items:[]});}});
  const a=await x.admin(),uid=x.one("SELECT id FROM users WHERE email='admin@example.test'").id;testPasskey(x,uid);
  let state=await a.act({op:'save',scope:'paymentsetup',workspace:null,provider:'razorpay',mode:'sandbox',revision:null,keyId:'rzp_test_totp',key:'offline-fixture-secret',webhook:'offline-fixture-webhook-secret'});
  assert.equal(state.hasPasskey,true);assert.equal(state.mfa,true);
  state=await a.act({op:'test',scope:'paymentsetup',workspace:null,revision:state.revision});assert.equal(state.status,'Test accepted');assert.equal(reads,1);
  await a.call('passkey',{op:'auth-options',intent:{op:'test',scope:'paymentsetup',workspace:null,revision:state.revision}},403);
  assert.equal(x.one('SELECT COUNT(*) n FROM platform_passkeys WHERE uid=?',uid).n,1);
});
test('an admin password cannot replace payment-action MFA',async t=>{
  const x=await fixture(t);await x.createAdmin('no-factor-admin@example.test',pass);const call=x.client();await call('login',{email:'no-factor-admin@example.test',password:pass});
  await call('paymentsetup',{op:'save',scope:'paymentsetup',workspace:null,provider:'razorpay',mode:'sandbox',revision:null,keyId:'rzp_test_no_factor',key:'offline-fixture-secret',webhook:'offline-fixture-webhook-secret',password:pass},403);
  assert.equal(x.one('SELECT COUNT(*) n FROM platform_billing').n,0);
});
