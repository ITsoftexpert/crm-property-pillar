// Isolated browser authentication checks. No production settings, credentials or network providers.
import assert from 'node:assert/strict';
import {app} from './server.js';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep,basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createServer as httpsServer} from 'node:https';
import {request as httpRequest} from 'node:http';
import {TOTP,Secret} from 'otpauth';

const password='offline-payment-browser-password',email='payment-passkey@example.test';
const fake={keyId:'rzp_test_browser_auth',key:'offline-browser-api-secret',webhook:'offline-browser-webhook-secret'};
const fingerprint=value=>createHash('sha256').update(JSON.stringify(Object.keys(value).filter(k=>k!=='passkeyProof').sort().map(k=>[k,value[k]]))).digest('hex');
const baseOptions=()=>({mfaKey:randomBytes(32),integrationKey:randomBytes(32),manualFinance:true,manualQualification:true,manualSocial:true,manualFactory:true,manualBridge:true,manualLeadSources:true,manualRevenue:true,manualConversion:true,classify:async()=>({})});
const paymentForm=(page,op)=>page.locator('form[data-a="phase3"]').filter({has:page.locator('input[name="op"][value="'+op+'"]')});
const settled=page=>page.waitForFunction(()=>typeof busy!=='undefined'&&!busy);
async function call(page,action,data={},expected=200) {
  const result=await page.evaluate(async({action,data})=>{
    const r=await fetch('/api/'+action,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
    return {status:r.status,value:await r.json()};
  },{action,data});
  assert.equal(result.status,expected,'Unexpected HTTP status for '+action);
  return result.value;
}
async function login(page,origin,address=email) {
  await page.goto(origin+'/payment-setup');
  const form=page.locator('form[data-a="login"]');await form.waitFor();
  await form.locator('[name="email"]').fill(address);await form.locator('[name="password"]').fill(password);
  await form.getByRole('button',{name:'Sign in →',exact:true}).click();await settled(page);
  await page.goto(origin+'/payment-setup');await page.getByRole('heading',{name:'Platform payment gateway',exact:true}).waitFor();
}
async function saveGateway(page,code) {
  await page.getByText('Configure one gateway',{exact:true}).click();const form=paymentForm(page,'save');
  for(const [name,value] of Object.entries(fake))await form.locator('[name="'+name+'"]').fill(value);
  if(code)await form.locator('[name="otp"]').fill(code);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/paymentsetup')&&r.request().postDataJSON().op==='save');
  await form.getByRole('button',{name:'Save payment settings',exact:true}).click();assert.equal((await response).status(),200,'Browser Save payment settings must authorize its exact final payload');await settled(page);
  assert(await paymentForm(page,'test').isVisible());
}
async function testGateway(page,code) {
  const form=paymentForm(page,'test');if(code)await form.locator('[name="otp"]').fill(code);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/paymentsetup')&&r.request().postDataJSON().op==='test');
  await form.getByRole('button',{name:'Test provider API access',exact:true}).click();assert.equal((await response).status(),200,'Browser gateway test must authorize its own payload');await settled(page);
  await page.getByText('Test accepted',{exact:true}).waitFor();
}
async function closeRuntime(runtime) {if(runtime?.server.listening)await new Promise(done=>runtime.server.close(done));}

export async function paymentAuthenticationChecks({browser,readableFinance}) {
  const scratch=mkdtempSync(join(tmpdir(),'pillar-payment-auth-')),contexts=[],runtimes=[];
  let proxy,phase="local setup";
  const errors=[];
  try {
    let clock=Date.now(),providerReads=0;
    const db=new DatabaseSync(':memory:');
    const runtime=app(':memory:',()=>clock,{...baseOptions(),db,platformSignupPath:join(scratch,'signup-settings.json'),
      transport:async url=>{assert.equal(new URL(url).origin,'https://api.razorpay.com');assert(url.endsWith('/payments?count=1'));providerReads++;return Response.json({items:[]});}});
    runtimes.push(runtime);runtime.server.listen(0,'127.0.0.1');await once(runtime.server,'listening');
    const origin='http://localhost:'+runtime.server.address().port;
    await runtime.createAdmin(email,password);
    const context=await browser.newContext({viewport:{width:1360,height:900}});contexts.push(context);
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',()=>errors.push('local browser script error'));
    const cdp=await context.newCDPSession(page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    await login(page,origin);
    await page.getByText('Configure one gateway',{exact:true}).click();
    assert.equal(await paymentForm(page,'save').getByRole('button',{name:'Save payment settings',exact:true}).isDisabled(),true,'No factor means saving is blocked');
    await page.goto(origin+'/signup-delivery');
    await page.locator('#signup-verification > summary').click();
    const enroll=page.locator('[data-platform-passkey="enroll"]');await enroll.waitFor();await enroll.locator('[name="password"]').fill(password);
    await enroll.getByRole('button',{name:'Set up Windows Hello',exact:true}).click();await page.waitForFunction(()=>s?.platformSignup?.hasPasskey===true);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM platform_passkeys').get().n,1);
    await page.goto(origin+'/payment-setup');await paymentForm(page,'save').waitFor({state:'attached'});
    assert.equal(await paymentForm(page,'save').locator('[name="verificationMethod"]').inputValue(),'passkey');
    const approved=[],submitted=[];
    page.on('request',request=>{
      if(request.method()!=='POST')return;const path=new URL(request.url()).pathname;
      if(path!=='/api/passkey'&&path!=='/api/paymentsetup')return;
      const body=request.postDataJSON();
      if(path==='/api/passkey'&&body.op==='auth-options'&&body.intent?.scope==='paymentsetup')approved.push({op:body.intent.op,hash:fingerprint(body.intent),hasNullWorkspace:body.intent.workspace===null});
      if(path==='/api/paymentsetup'&&body.passkeyProof)submitted.push({op:body.op,hash:fingerprint(body),hasNullWorkspace:body.workspace===null});
    });
    phase="local virtual WebAuthn Save/Test";await saveGateway(page);await testGateway(page);
    assert.equal(providerReads,1);assert.equal(approved.length,2);assert.equal(submitted.length,2);
    for(let i=0;i<2;i++){assert.equal(approved[i].hash===submitted[i].hash,true,'Approval and submit payloads must be identical except for proof');assert.equal(approved[i].hasNullWorkspace,true);assert.equal(submitted[i].hasNullWorkspace,true);}
    const state=await call(page,'paymentsetup',{op:'state'});assert.equal(state.verified,true);assert.equal(state.enabled,false);assert.equal(state.canEnable,false);assert.equal(await page.getByRole('button',{name:'Enable checkout',exact:true}).count(),0);
    assert.equal(JSON.stringify(state).includes(fake.key),false);assert.equal(JSON.stringify(state).includes(fake.webhook),false);
    const intent=()=>({scope:'paymentsetup',workspace:null,op:'test',revision:state.revision});
    async function proof(payload=intent()) {clock+=61000;return page.evaluate(payload=>PlatformPasskeys.verify(payload),payload);}
    phase='proof binding checks';let grant=await proof();await call(page,'paymentsetup',{...intent(),passkeyProof:grant});await call(page,'paymentsetup',{...intent(),passkeyProof:grant},403);
    grant=await proof();await call(page,'paymentsetup',{...intent(),mode:'live',passkeyProof:grant},403);
    grant=await proof({...intent(),amount:19900});await call(page,'paymentsetup',{...intent(),amount:29900,passkeyProof:grant},403);
    grant=await proof();await call(page,'paymentsetup',{...intent(),op:'disconnect',passkeyProof:grant},403);
    grant=await proof();clock+=61000;await call(page,'paymentsetup',{...intent(),passkeyProof:grant},403);
    const other=await browser.newContext();contexts.push(other);const otherPage=await other.newPage();otherPage.setDefaultTimeout(15000);await login(otherPage,origin);
    grant=await proof();await call(otherPage,'paymentsetup',{...intent(),passkeyProof:grant},403);
    await runtime.createAdmin('another-payment-admin@example.test',password);const otherAdmin=await browser.newContext();contexts.push(otherAdmin);const otherAdminPage=await otherAdmin.newPage();otherAdminPage.setDefaultTimeout(15000);await login(otherAdminPage,origin,'another-payment-admin@example.test');
    grant=await proof();await call(otherAdminPage,'paymentsetup',{...intent(),passkeyProof:grant},403);
    grant=await proof();await call(page,'signupdelivery',{...intent(),passkeyProof:grant},403);
    clock+=61000;grant=await page.evaluate(()=>PlatformPasskeys.verify({op:'test',revision:null}));await call(page,'paymentsetup',{op:'test',revision:null,passkeyProof:grant},403);
    const enable={...intent(),op:'enable'};grant=await proof(enable);await call(page,'paymentsetup',{...enable,passkeyProof:grant},409);assert.equal((await call(page,'paymentsetup',{op:'state'})).enabled,false);
    // Existing Signup Delivery uses the same exact-digest passkey service without payment scope.
    phase='Signup Delivery smoke';clock+=61000;await page.goto(origin+'/signup-delivery');const signup=page.locator('#platform-signup-form');await signup.waitFor();await signup.locator('[name="from"]').fill('signup-fixture@example.test');await signup.locator('[name="apiKey"]').fill('re_offline_signup_fixture_key');
    const signupResponse=page.waitForResponse(r=>r.url().endsWith('/api/signupdelivery')&&r.request().postDataJSON().op==='save-email');
    await signup.locator('[data-platform-email-save]').click();assert.equal((await signupResponse).status(),200,'Signup Delivery Windows Hello smoke check');await page.locator('[data-ps-status]').filter({hasText:'Email settings saved'}).waitFor();
    // Both factors remain available on localhost; choosing TOTP must not request a passkey.
    phase='local authenticator selection';const setup=await call(page,'security',{op:'begin',password});const factor=new TOTP({secret:Secret.fromBase32(setup.secret)});await call(page,'security',{op:'confirm',code:factor.generate({timestamp:clock})});
    await page.goto(origin+'/payment-setup');const testForm=paymentForm(page,'test');await testForm.locator('[data-payment-factor]').selectOption('totp');assert.equal(await testForm.locator('[name="otp"]').isVisible(),true);assert.equal(await testForm.locator('[name="otp"]').isEnabled(),true);
    const approvalsBefore=approved.length;clock+=31000;await testGateway(page,factor.generate({timestamp:clock}));assert.equal(approved.length,approvalsBefore);
    assert.equal(await page.locator('input[type="password"]').evaluateAll(inputs=>inputs.every(input=>!input.value)),true,'Do not capture secrets or OTPs in screenshots');
    await readableFinance(page);await page.screenshot({path:'.private/finance-check/payments-passkey-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await readableFinance(page);await page.screenshot({path:'.private/finance-check/payments-passkey-mobile.png',fullPage:true});

    // A real local TLS proxy exercises hosted-origin headers and Secure cookies. It is NOT a deployed staging host.
    phase='HTTPS fixture setup';const openssl=process.env.PILLAR_TEST_OPENSSL||(process.platform==='win32'?'C:\\Program Files\\Git\\usr\\bin\\openssl.exe':'openssl');
    const keyFile=join(scratch,'test-tls.key'),certFile=join(scratch,'test-tls.pem');
    execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=finance-staging.example.test','-addext','subjectAltName=DNS:finance-staging.example.test','-keyout',keyFile,'-out',certFile],{stdio:'ignore',windowsHide:true});
    let staging;proxy=httpsServer({key:readFileSync(keyFile),cert:readFileSync(certFile)},(req,res)=>{
      const upstream=httpRequest({hostname:'127.0.0.1',port:staging.server.address().port,path:req.url,method:req.method,headers:req.headers},answer=>{res.writeHead(answer.statusCode,answer.headers);answer.pipe(res);});upstream.on('error',()=>{res.writeHead(502);res.end('Isolated test proxy unavailable');});req.pipe(upstream);
    });proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
    const stagingOrigin='https://finance-staging.example.test:'+proxy.address().port;let stagingClock=Date.now(),stagingReads=0;
    const stagingDb=new DatabaseSync(':memory:');staging=app(':memory:',()=>stagingClock,{...baseOptions(),db:stagingDb,origin:stagingOrigin,staging:true,transport:async url=>{assert.equal(new URL(url).origin,'https://api.razorpay.com');assert(url.endsWith('/payments?count=1'));stagingReads++;return Response.json({items:[]});}});runtimes.push(staging);staging.server.listen(0,'127.0.0.1');await once(staging.server,'listening');await staging.createAdmin(email,password);
    const publicCredential=db.prepare('SELECT id,public_key,counter,transports,created FROM platform_passkeys LIMIT 1').get(),stagingUid=stagingDb.prepare('SELECT id FROM users WHERE email=?').get(email).id;
    stagingDb.prepare('INSERT INTO platform_passkeys(id,uid,public_key,counter,transports,created) VALUES(?,?,?,?,?,?)').run(publicCredential.id,stagingUid,publicCredential.public_key,publicCredential.counter,publicCredential.transports,publicCredential.created);
    const stagingContext=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1360,height:900}});contexts.push(stagingContext);await stagingContext.route('**/*',route=>new URL(route.request().url()).origin===stagingOrigin?route.continue():route.abort());
    const stagePage=await stagingContext.newPage();stagePage.setDefaultTimeout(15000);stagePage.on('pageerror',()=>errors.push('HTTPS fixture browser script error'));let stagingPasskeys=0;stagePage.on('request',request=>{if(new URL(request.url()).pathname==='/api/passkey')stagingPasskeys++;});await login(stagePage,stagingOrigin);
    await stagePage.getByText('Configure one gateway',{exact:true}).click();
    assert.equal(await paymentForm(stagePage,'save').getByRole('button',{name:'Save payment settings',exact:true}).isDisabled(),true);await stagePage.getByRole('button',{name:'Open Security',exact:true}).first().waitFor();
    const stageSetup=await call(stagePage,'security',{op:'begin',password}),stageFactor=new TOTP({secret:Secret.fromBase32(stageSetup.secret)});await call(stagePage,'security',{op:'confirm',code:stageFactor.generate({timestamp:stagingClock})});
    await stagePage.goto(stagingOrigin+'/payment-setup');assert.equal(await stagePage.evaluate(()=>window.isSecureContext&&location.protocol==='https:'),true);
    const stages=await call(stagePage,'paymentsetup',{op:'state'});assert.equal(stages.hasPasskey,true);assert.equal(stages.mfa,true);assert.equal(await paymentForm(stagePage,'save').locator('[name="verificationMethod"]').inputValue(),'totp');assert.equal(await stagePage.locator('[data-payment-factor]').count(),0);
    phase='HTTPS authenticator Save/Test';stagingClock+=31000;await saveGateway(stagePage,stageFactor.generate({timestamp:stagingClock}));stagingClock+=31000;await testGateway(stagePage,stageFactor.generate({timestamp:stagingClock}));assert.equal(stagingReads,1);assert.equal(stagingPasskeys,0);assert.equal(stagingDb.prepare('SELECT COUNT(*) n FROM platform_passkeys').get().n,1);
    assert.equal(await stagePage.locator('input[type="password"]').evaluateAll(inputs=>inputs.every(input=>!input.value)),true);
    await readableFinance(stagePage);await stagePage.screenshot({path:'.private/finance-check/payments-hosted-totp-desktop.png',fullPage:true});await stagePage.setViewportSize({width:390,height:844});assert(await stagePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await readableFinance(stagePage);await stagePage.screenshot({path:'.private/finance-check/payments-hosted-totp-mobile.png',fullPage:true});
    assert.deepEqual(errors,[]);
    console.log('Payment authentication: localhost virtual WebAuthn Save/Test PASS; exact payload and scope/session/replay/expiry guards PASS; localhost dual-factor selection PASS; Signup Delivery passkey smoke PASS.');
    console.log('Payment authentication: isolated HTTPS hosted-mode TOTP browser fixture PASS (existing passkey retained); actual deployed staging and real gateway sandbox checks NOT RUN.');
  } catch(error) {
    let message=String(error?.message || 'Unknown browser failure');
    for(const secret of [password,fake.key,fake.webhook,'re_offline_signup_fixture_key'])message=message.split(secret).join('[redacted]');
    message=message.replace(/\b[a-f0-9]{48,}\b/gi,'[redacted]').replace(/\b\d{6,}\b/g,'[redacted]');
    throw Error('Isolated payment authentication check ('+phase+'): '+message);
  } finally {
    for(const context of contexts.reverse())await context.close();
    if(proxy?.listening)await new Promise(done=>proxy.close(done));
    for(const runtime of runtimes.reverse())await closeRuntime(runtime);
    const absolute=resolve(scratch);if(absolute.startsWith(resolve(tmpdir())+sep)&&basename(absolute).startsWith('pillar-payment-auth-'))rmSync(absolute,{recursive:true,force:true});
  }
}
