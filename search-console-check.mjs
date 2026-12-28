// Offline browser acceptance: isolated SQLite memory only; Google is fully mocked.
import { app } from "./server.js";
import { OAuth2Client } from "google-auth-library";
import { SEARCH_CONSOLE_SCOPE } from "./workspace-search-console.js";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const SITE = "https://browser-search.example.test/", SECRET = "offline-browser-client-secret";
const CLIENT = "123456-browser-search.apps.googleusercontent.com";
let mode = "success", external = 0, googleReads = 0, queryHold = null, queryHoldReached = false;
const db = new DatabaseSync(":memory:");
const { server } = app(":memory:", () => Date.UTC(2026,11,28,12), { db, mfaKey: randomBytes(32), manualSocial:true, manualBridge:true, manualFactory:true, manualRevenue:true, manualConversion:true, manualLeadSources:true,
  searchConsoleOAuth: (id, secret, redirect) => ({
    generateAuthUrl: opts => { assert.equal(opts.scope[0],SEARCH_CONSOLE_SCOPE); return new OAuth2Client(id,secret,redirect).generateAuthUrl(opts); },
    getToken: async () => ({ tokens: { access_token:"offline-access",refresh_token:"offline-refresh",scope:SEARCH_CONSOLE_SCOPE } }),
    setCredentials: () => {}, getAccessToken: async () => ({token:"offline-access"}),
  }),
  searchConsoleFetch: async (url, request) => {
    assert.equal(new URL(url).origin,"https://www.googleapis.com");
    googleReads++;
    if (url.includes("/searchAnalytics/query") && queryHold) { queryHoldReached = true; await queryHold; }
    if(mode === "failed") return Response.json({error:"offline error"},{status:403});
    if(url.endsWith("/sites")) return Response.json({siteEntry:[{siteUrl:SITE,permissionLevel:"siteOwner"}]});
    assert.equal(JSON.parse(request.body).type,"web");
    return Response.json(mode === "empty" ? {} : {responseAggregationType:"byProperty",rows:[{clicks:13,impressions:1234,ctr:13/1234,position:21.7}]});
  }, transport: async () => { throw Error("Unexpected external provider call"); },
});
server.listen(0,"127.0.0.1"); await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.PILLAR_BROWSER_CHANNEL ? {channel:process.env.PILLAR_BROWSER_CHANNEL} : {})});
const context=await browser.newContext({viewport:{width:1360,height:900}}), errors=[];
await context.route("**/*", route => {
  const url=new URL(route.request().url());
  if(url.origin === origin) return route.continue();
  if(url.origin === "https://accounts.google.com") return route.fulfill({status:303,headers:{location:origin+"/oauth/search-console?code=offline-code&state="+encodeURIComponent(url.searchParams.get("state"))},body:""});
  external++; return route.abort();
});
const page=await context.newPage(); page.on("pageerror",e=>errors.push(e.message)); page.on("dialog",d=>d.accept()); page.setDefaultTimeout(7000);
try {
  const signup=await context.request.post(origin+"/api/signup",{headers:{origin},data:{email:"browser-search-owner@example.test",password:"offline-browser-owner-password",company:"Search Browser Fixture",trial:true}});
  assert.equal(signup.status(),200);
  await page.goto(origin+"/integrations#google-search-console");
  const panel=page.locator("[data-gsc-panel]"); await panel.waitFor();
  await panel.locator("[name=clientId]").fill(CLIENT); await panel.locator("[name=clientSecret]").fill(SECRET);
  await panel.getByRole("button",{name:"Save settings",exact:true}).click();
  await panel.getByText("Settings saved. Connect Google next.",{exact:true}).waitFor();
  assert.equal(await panel.locator("[name=clientSecret]").inputValue(),"");
  await panel.getByRole("button",{name:"Connect Google",exact:true}).click();
  await panel.getByText("Google connected. Select an authorized property.",{exact:true}).waitFor();
  await panel.locator("select[name=property]").selectOption(SITE);
  await panel.getByRole("button",{name:"Use selected property",exact:true}).click();
  await panel.getByText("Property selected. Choose dates and Sync.",{exact:true}).waitFor();
  await panel.getByRole("button",{name:"Check connection",exact:true}).click();
  await panel.getByText("Google access checked. Select a property and Sync.",{exact:true}).waitFor();
  assert.equal(await panel.locator('input[type=date]').count(),0);
  assert.equal(await panel.locator('.gsc-metrics').count(),0);
  const workspaceState=await (await context.request.post(origin+'/api/state',{headers:{origin},data:{}})).json();
  const alpha=workspaceState.u.firm, user=workspaceState.u.id;
  const project=await context.request.post(origin+'/api/crm',{headers:{origin},data:{workspace:alpha,op:'project',name:'Campaign smoke fixture'}});assert.equal(project.status(),200);
  const betaContext=await browser.newContext();
  assert.equal((await betaContext.request.post(origin+'/api/signup',{headers:{origin},data:{email:'browser-other-owner@example.test',password:'offline-browser-owner-password',company:'Other Search Workspace',trial:true}})).status(),200);
  const betaState=await(await betaContext.request.post(origin+'/api/state',{headers:{origin},data:{}})).json(),beta=betaState.u.firm;
  db.prepare("INSERT INTO members(firm,user,role) VALUES(?,?,'Owner')").run(beta,user); await betaContext.close();
  const readsBeforeNavigation=googleReads;
  await panel.getByRole('link',{name:'View SEO report',exact:true}).click();
  await page.getByRole('tab',{name:'SEO',exact:true}).waitFor();
  assert.equal(await page.getByRole('tab',{name:'SEO',exact:true}).getAttribute('aria-selected'),'true');
  assert.equal(new URL(page.url()).hash,'#seo');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE kind='campaign'").get().n,0);
  assert.equal(googleReads,readsBeforeNavigation);
  const fillDates=async(start='2026-12-01',end='2026-12-07')=>{await panel.locator('[name=startDate]').fill(start);await panel.locator('[name=endDate]').fill(end);};
  const sync=()=>panel.getByRole('button',{name:'Sync',exact:true}).click();
  const expected=['13','1,234','1.05%','21.70'];
  await fillDates();await sync();await panel.getByText('Search Console report synced.',{exact:true}).waitFor();
  assert.deepEqual(await panel.locator('.gsc-metrics dd').allTextContents(),expected);
  const savedReads=googleReads;
  await page.reload(); await panel.locator('.gsc-report').waitFor();
  assert.equal(await page.getByRole('tab',{name:'SEO',exact:true}).getAttribute('aria-selected'),'true');
  assert.equal(googleReads,savedReads);assert.deepEqual(await panel.locator('.gsc-metrics dd').allTextContents(),expected);
  await fillDates('2026-12-08','2026-12-14');
  assert.match(await panel.locator('[data-gsc-draft-hint]').textContent(),/not been synced/);
  assert.match(await panel.locator('.gsc-report').textContent(),/2026-12-01 to 2026-12-07/);
  await panel.getByRole('button',{name:'Refresh report',exact:true}).click();
  await panel.locator('.gsc-report').waitFor();assert.equal(await panel.locator('[name=startDate]').inputValue(),'2026-12-08');assert.equal(googleReads,savedReads);
  await fillDates('2026-12-10','2026-12-01');await sync();await panel.locator('[data-gsc-error="startDate"]').getByText('Start date must be on or before End date.',{exact:true}).waitFor();
  assert.equal(await panel.locator('[name=endDate]').inputValue(),'2026-12-01');
  await fillDates();mode='empty';await sync();await panel.getByText('No data returned by Google for this property, Web search and date range.',{exact:true}).waitFor();
  mode='success';await sync();await panel.getByText('Search Console report synced.',{exact:true}).waitFor();
  mode='failed';await fillDates('2026-12-08','2026-12-14');await sync();await panel.getByText('Last successful Google report (retained)',{exact:true}).waitFor();
  assert.deepEqual(await panel.locator('.gsc-metrics dd').allTextContents(),expected);assert.match(await panel.locator('.gsc-report').textContent(),/2026-12-01 to 2026-12-07/);
  mkdirSync('.private/check-search-console',{recursive:true});await page.screenshot({path:'.private/check-search-console/seo-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.private/check-search-console/seo-mobile.png',fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.setViewportSize({width:1360,height:900});
  await page.locator('#workspace').selectOption(String(beta));
  await panel.getByRole('link',{name:'Set up Search Console',exact:true}).waitFor();assert.equal(await panel.locator('.gsc-report').count(),0);
  await panel.getByRole('link',{name:'Set up Search Console',exact:true}).click();await panel.getByRole('heading',{name:'Google Search Console',exact:true}).waitFor();
  assert.equal(await panel.locator('[name=clientId]').inputValue(),'');assert.equal(await panel.locator('.gsc-metrics').count(),0);
  await panel.getByRole('link',{name:'View SEO report',exact:true}).click();await page.getByRole('tab',{name:'SEO',exact:true}).waitFor();
  await page.locator('#workspace').selectOption(String(alpha));await panel.locator('.gsc-report').waitFor();assert.deepEqual(await panel.locator('.gsc-metrics dd').allTextContents(),expected);
  // A workspace transition while a sync is pending must not install that result in another tenant.
  mode='success';let release;queryHold=new Promise(resolve=>{release=resolve;});await fillDates();
  await sync();await panel.getByRole('button',{name:'Syncing…',exact:true}).waitFor();
  for(let i=0;i<100 && !queryHoldReached;i++) await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(queryHoldReached,true);
  const during=googleReads;await panel.locator('[data-workspace-search-console="sync"]').dispatchEvent('submit');assert.equal(googleReads,during);
  await page.locator('#workspace').selectOption(String(beta));await panel.getByRole('link',{name:'Set up Search Console',exact:true}).waitFor();release();queryHold=null;
  await page.locator('#workspace').selectOption(String(alpha));await panel.locator('.gsc-report').waitFor();assert.deepEqual(await panel.locator('.gsc-metrics dd').allTextContents(),expected);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM op_records WHERE firm=? AND kind='searchConsoleReport'").get(beta).n,0);
  // Existing campaign form and the campaign-specific manual SEO sub-tab remain available.
  await page.getByRole('tab',{name:'Campaigns',exact:true}).click();await page.getByRole('heading',{name:'Start a campaign',exact:true}).waitFor();
  assert.equal(new URL(page.url()).hash,'');
  const campaign=page.locator('[data-growth=create]');await campaign.locator('[name=name]').fill('Offline SEO campaign');await campaign.locator('[name=external]').fill('offline-organic-search');await campaign.locator('[name=network]').selectOption('Organic');
  for(const name of ['ads','social','video'])await campaign.locator('[name='+name+']').uncheck();await campaign.getByLabel('Enable seo',{exact:true}).check();
  await campaign.getByRole('button',{name:'Create campaign',exact:true}).click();await page.getByRole('heading',{name:'Offline SEO campaign',exact:true}).waitFor();
  await page.locator('[data-gh=tab]').filter({hasText:/^SEO$/}).click();await page.getByRole('heading',{name:'Local search & Business Profile',exact:true}).waitFor();
  assert.equal(await page.locator('[data-growth=report]').count(),1);
  await page.getByRole('tab',{name:'SEO',exact:true}).click();await panel.locator('.gsc-report').waitFor();
  const rows=await(await context.request.post(origin+'/api/state',{headers:{origin},data:{}})).json();
  db.prepare("UPDATE members SET role='Member' WHERE firm=? AND user=?").run(alpha,rows.u.id);
  await page.reload();await page.getByText('Only this workspace owner can view and sync its Search Console report.',{exact:true}).waitFor();assert.equal(await page.locator('.gsc-metrics').count(),0);
  assert.equal(external,0);assert.deepEqual(errors,[]);
  console.log('PASS: mocked Chrome desktop/mobile; zero-campaign SEO, setup/report separation, direct link/reload, drafts, sync/empty/failure, duplicate-submit guard, workspace switch/in-flight isolation, Owner access and campaign/manual SEO smoke test. Zero external network requests.');
} finally { await browser.close(); await new Promise(resolve=>server.close(resolve)); }
