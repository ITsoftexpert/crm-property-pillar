// Isolated desktop/mobile UI verification. Provider responses are fixtures.
import { app } from "./server.js";
import { paymentAuthenticationChecks } from "./finance-payment-auth-check.mjs";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { TOTP, Secret } from "otpauth";
import { signature3 } from "./finance-adapters.js";
import assert from "node:assert/strict";
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||"playwright");
let clock=Date.now();
const runtime=app(":memory:",()=>clock,{mfaKey:randomBytes(32),integrationKey:randomBytes(32),manualFinance:true,
  manualSocial:true,manualFactory:true,manualBridge:true,manualLeadSources:true,manualRevenue:true,manualConversion:true,
  transport:async url=>{
    if(url.includes("/oauth/v2/token"))return Response.json({access_token:"fixture-token"});
    if(url.includes("/books/v3/organizations"))return Response.json({code:0,organizations:[{organization_id:"123",currency_code:"INR"}]});
    if(url.endsWith("/payments?count=1"))return Response.json({items:[]});
    throw Error("Unexpected provider call in UI fixture");
  }});
runtime.server.listen(0,"127.0.0.1");await once(runtime.server,"listening");
const origin="http://127.0.0.1:"+runtime.server.address().port;
async function readableFinance(page) {
  const failures=await page.locator(".finance3").evaluateAll(roots=>{
    const rgb=value=>value.match(/[\d.]+/g)?.map(Number);
    const luminance=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    return roots.flatMap(root=>Array.from(root.querySelectorAll('h3,p,label,input:not([type="hidden"]),select,textarea,summary,code'))).filter(el=>el.getClientRects().length).flatMap(el=>{
      let parent=el,background;
      while(parent){const color=rgb(getComputedStyle(parent).backgroundColor);if(color&&(color.length===3||color[3]===1)){background=color;break;}parent=parent.parentElement;}
      const a=luminance(rgb(getComputedStyle(el).color)),b=luminance(background||[255,255,255]),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      return ratio<4.5?[el.tagName+": "+(el.textContent||el.name||"").slice(0,70)+" contrast "+ratio.toFixed(2)]:[];
    });
  });
  assert.deepEqual(failures,[],"Finance settings text must remain readable on the effective card background");
}
let browser;
try{
  browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{}),args:["--host-resolver-rules=MAP finance-staging.example.test 127.0.0.1"]});
  const context=await browser.newContext({viewport:{width:1360,height:900}}),page=await context.newPage();
  page.setDefaultTimeout(12000);const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const settled=()=>page.waitForFunction(()=>typeof busy!=="undefined"&&!busy);
  const call=async(action,data={})=>{const r=await context.request.post(origin+"/api/"+action,{headers:{origin},data});assert(r.ok(),await r.text());return r.json();};
  await call("signup",{email:"finance-ui@example.test",company:"Finance UI",password:"finance-ui-test-12345",trial:true});
  const workspace=(await call("state")).f.id,{id:project}=await call("crm",{workspace,op:"project",name:"UI Accounting Project"});
  await page.goto(origin+"/integrations");await page.getByRole("heading",{name:"Finance and partner connections",exact:true}).waitFor();
  const zoho=()=>page.locator("article").filter({has:page.getByRole("heading",{name:"Zoho Books reconciliation",exact:true})});
  await zoho().getByText("Configure connection",{exact:true}).click();
  for(const [name,value]of Object.entries({organization:"123",clientId:"fixture-client",clientSecret:"fixture-secret",refreshToken:"fixture-refresh"}))
    await zoho().locator('[name="'+name+'"]').fill(value);
  await zoho().getByRole("button",{name:"Save connection",exact:true}).click();
  await settled();
  await zoho().getByRole("button",{name:"Test connection",exact:true}).click();await settled();await runtime.financeTick();
  const refresh=async()=>{await page.locator('button[data-a="nav"][data-v="Integrations"]').filter({hasText:"Refresh status"}).click();await settled();};
  await refresh();await zoho().getByText("Connected",{exact:true}).waitFor();
  const custom=()=>page.locator("article").filter({has:page.getByRole("heading",{name:"Approved custom feed",exact:true})});
  await custom().getByText("Configure connection",{exact:true}).click();
  const secret="browser-custom-secret-".repeat(3);
  await custom().locator('[name="secret"]').fill(secret);
  await custom().locator('[name="project"]').selectOption(String(project));
  await readableFinance(page);
  await custom().getByRole("button",{name:"Save connection",exact:true}).click();
  await settled();
  const path="/finance-hooks/"+workspace+"/custom",raw=JSON.stringify({type:"lead.enquiry",event:"ui-event-1",data:{name:"Finance Feed Buyer",phone:"9876543210",email:"buyer@example.test"}}),time=String(clock);
  const response=await context.request.post(origin+path,{headers:{"content-type":"application/json","x-pillar-time":time,
    "x-pillar-signature":signature3(secret,time+"\n"+path+"\n"+raw)},data:raw});assert(response.ok(),await response.text());
  await runtime.financeTick();
  const intake=(await call("finance",{workspace,op:"state"})).jobs.find(j=>j.kind==="custom");
  assert.equal(intake?.status,"Processed",JSON.stringify(intake));
  await refresh();await custom().getByText("Connected",{exact:true}).waitFor();
  assert.equal((await call("state")).crm.leads[0].name,"Finance Feed Buyer");
  mkdirSync(".private/finance-check",{recursive:true});
  await page.screenshot({path:".private/finance-check/workspace-desktop.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Finance mobile layout overflow");
  await page.screenshot({path:".private/finance-check/workspace-mobile.png",fullPage:true});
  const adminContext=await browser.newContext(),adminPage=await adminContext.newPage();adminPage.setDefaultTimeout(12000);
  adminPage.on("pageerror",e=>errors.push(e.message));
  const adminCall=async(action,data)=>{const r=await adminContext.request.post(origin+"/api/"+action,{headers:{origin},data});assert(r.ok(),await r.text());return r.json();};
  await runtime.createAdmin("payment-ui@example.test","finance-ui-test-12345");
  await adminCall("login",{email:"payment-ui@example.test",password:"finance-ui-test-12345"});
  const setup=await adminCall("security",{op:"begin",password:"finance-ui-test-12345"}),factor=new TOTP({secret:Secret.fromBase32(setup.secret)});
  await adminCall("security",{op:"confirm",code:factor.generate({timestamp:clock})});
  await adminPage.goto(origin+"/payment-setup");await adminPage.getByRole("heading",{name:"Platform payment gateway",exact:true}).waitFor();
  await adminPage.getByText("Configure one gateway",{exact:true}).click();
  const settingsForm=adminPage.locator('form[data-a="phase3"]').filter({has:adminPage.locator('input[name="op"][value="save"]')});
  for(const [name,value]of Object.entries({keyId:"rzp_test_ui",key:"fixture-secret",webhook:"fixture-webhook-secret-12345"}))await settingsForm.locator('[name="'+name+'"]').fill(value);
  clock+=31000;await settingsForm.locator('[name="otp"]').fill(factor.generate({timestamp:clock}));
  await settingsForm.getByRole("button",{name:"Save payment settings",exact:true}).click();
  await adminPage.waitForFunction(()=>typeof busy!=="undefined"&&!busy);
  const testForm=adminPage.locator('form[data-a="phase3"]').filter({has:adminPage.locator('input[name="op"][value="test"]')});
  await testForm.waitFor();clock+=31000;await testForm.locator('[name="otp"]').fill(factor.generate({timestamp:clock}));
  await testForm.getByRole("button",{name:"Test provider API access",exact:true}).click();
  await adminPage.waitForFunction(()=>typeof busy!=="undefined"&&!busy);
  await adminPage.getByText("Test accepted",{exact:false}).first().waitFor();
  await adminPage.getByText("Setup required for checkout:",{exact:false}).waitFor();
  assert.equal(await adminPage.getByRole("button",{name:"Enable checkout",exact:true}).count(),0);
  await readableFinance(adminPage);
  await adminPage.screenshot({path:".private/finance-check/payments-desktop.png",fullPage:true});
  await paymentAuthenticationChecks({browser,readableFinance});
  assert.deepEqual(errors,[]);
  console.log("Finance UI checks passed: encrypted settings forms, Zoho verification, custom feed routing, payment setup with MFA, setup-required checkout, readable contrast and mobile layout.");
}finally{await browser?.close();await new Promise(resolve=>runtime.server.close(resolve));}
