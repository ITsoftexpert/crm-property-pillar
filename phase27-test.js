import { request } from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, createHmac } from "node:crypto";
import { app } from "./server.js";

const photo = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
const creds = (n) => ({
  email: n + "@example.test",
  password: "phase-22-local-only",
  company: n,
  trial: true,
});

async function setup(t, extra) {
  let time = Date.now();
  const origin = "https://crm.example.test";
  const { server, growthTick, socialTick, performanceTick } = app(
    ":memory:",
    () => time,
    {
      origin,
      ...extra,
      mfaKey: randomBytes(32),
      manualSocial: true,
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  function client() {
    const cookies = new Map();
    const send = async (path, body = {}, status = 200, headers = {}) => {
      const response = await new Promise((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port: server.address().port,
            path: path.startsWith("/") ? path : "/api/" + path,
            method: body === null ? "GET" : "POST",
            headers: {
              host: "crm.example.test",
              origin,
              cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
              "content-type": "application/json",
              ...headers,
            },
          },
          resolve,
        );
        req.on("error", reject);
        req.end(body === null ? undefined : JSON.stringify(body));
      });
      let raw = "";
      for await (const chunk of response) raw += chunk;
      for (const cookie of response.headers["set-cookie"] || []) {
        const [k, v] = cookie.split(";")[0].split("=");
        cookies.set(k, v);
      }
      assert.equal(response.statusCode, status, path + " " + raw.slice(0, 120));
      if (body === null) return response.headers.location;
      return raw === "ok" ? raw : JSON.parse(raw);
    };
    return send;
  }
  const a = client(),
    other = client(),
    guest = client();
  await a("signup", creds("alpha"));
  await other("signup", creds("beta"));
  const state = () => a("state");
  const workspace = (await state()).f.id;
  const crm = (op, b = {}, status) => a("crm", { op, workspace, ...b }, status);
  const act = (op, b = {}, status) => a("erp", { op, workspace, ...b }, status);
  const view = () => act("state");
  const project = (await crm("project", { name: "Blue Park" })).id;
  const create = {
    network: "Meta",
    name: "Park campaign",
    external: "222",
    project,
    editor: (await state()).u.id,
    budget: 5000,
    posts: 5,
    reels: 5,
    ads: true,
    social: true,
    seo: true,
    video: true,
  };
  const { ref: campaign } = await a("growth", {
    workspace,
    op: "create",
    ...create,
  });
  const hub = (op, data = {}, status) =>
    a("growth", { workspace, campaign, op, ...data }, status);
  const { key } = await hub("invite");
  const clientAct = (op, data = {}, status) =>
    guest("review", { op, key, ...data }, status);
  const draft = {
    kind: "Post",
    channel: "Instagram",
    headline: "Find a home",
    caption: "Discover the park",
    cta: "Book a visit",
    theme: "Jade",
    due: time + 120000,
    bytes: photo,
  };
  return {
    a,
    client,
    clientAct,
    guest,
    hub,
    other,
    workspace,
    project,
    campaign,
    crm,
    act,
    state,
    key,
    create,
    draft,
    growthTick,
    socialTick,
    performanceTick,
    origin,
    advance: (n) => (time += n),
    now: () => time,
  };
}
test("Phase 27 OAuth, signed attribution, recurring sync, direct approvals and receipts", async (t) => {
  let asset,
    refreshes = 0,
    uploads = 0;
  const secret = "hidden-page-token";
  const json = (x) => Response.json(x);
  const {
    a,
    other,
    workspace,
    hub,
    clientAct,
    create,
    draft,
    growthTick,
    socialTick,
    advance,
    now,
  } = await setup(t, {
    social: {
      meta: { id: "app", secret: "hidden-secret" },
      google: { id: "google", secret: "hidden-google", developerToken: "dev" },
      publish: true,
    },
    marketing: {
      1: {
        page: "11",
        useOAuth: true,
        verify: "verify",
        version: "v27.0",
        appSecret: "test",
        googleKey: "key",
        googleForm: "2",
      },
    },
    transport: async (url, o) => {
      assert.equal(o.headers.Authorization, "Bearer " + secret);
      return json({
        id: "123",
        form_id: "4",
        ad_id: "222",
        field_data: [{ name: "phone_number", values: ["9876500000"] }],
      });
    },
    socialMedia: async (m) => Buffer.from(m.download, "base64"),
    socialFetch: async (url, o) => {
      const path = new URL(url).pathname;
      if (path.endsWith("/oauth/access_token"))
        return json({ access_token: "hidden-meta" });
      if (path.endsWith("/11"))
        return json({
          id: "11",
          name: "Demo",
          access_token: secret,
          instagram_business_account: { id: "33", username: "demo" },
        });
      if (path.endsWith("/act_22"))
        return json({ account_id: "22", currency: "INR" });
      if (path.endsWith("/insights"))
        return json({
          data: [
            {
              ad_id: "222",
              date_start: new Date(now() + 19800000).toISOString().slice(0, 10),
              impressions: "234",
              clicks: "5",
              spend: "14.50",
            },
          ],
        });
      if (path === "/token") {
        if (o.body.has("refresh_token")) refreshes++;
        else assert(o.body.get("code_verifier"));
        return json({
          access_token: "hidden-google",
          refresh_token: "hidden-refresh",
          expires_in: 3600,
        });
      }
      if (path.endsWith("/channels"))
        return json({ items: [{ id: "channel", snippet: { title: "Demo" } }] });
      if (path.includes("searchStream"))
        return json([
          {
            results: [
              o.body.includes("metrics")
                ? {
                    campaign: { id: "444" },
                    segments: {
                      date: new Date(now() + 19800000)
                        .toISOString()
                        .slice(0, 10),
                    },
                    metrics: { clicks: 3, costMicros: "2500000" },
                  }
                : { customer: { id: "44", currencyCode: "INR" } },
            ],
          },
        ]);
      if (path.endsWith("/33/media") && o.body.has("video_url")) {
        asset = new URL(o.body.get("video_url")).pathname;
        return json({ id: "48" });
      }
      if (path.endsWith("/48")) return json({ status_code: "ERROR" });
      if (path.endsWith("/33/media")) {
        asset = new URL(o.body.get("image_url")).pathname;
        return json({ id: "45" });
      }
      if (path.endsWith("/45")) return json({ status_code: "FINISHED" });
      if (path.endsWith("/media_publish")) {
        uploads++;
        return json({ id: "46" });
      }
      if (path.endsWith("/photos")) {
        assert(o.body.get("source"));
        uploads++;
        return json({ id: "55" });
      }
      if (path.endsWith("/videos")) {
        assert(o.body.includes("#Shorts"));
        uploads++;
        return json({ id: "short", status: { privacyStatus: "private" } });
      }
      if (path.endsWith("/video_reels")) {
        if (o.body.get("upload_phase") === "start")
          return json({ video_id: "67" });
        uploads++;
        return json({ success: true });
      }
      if (path.endsWith("/67")) return json({ success: true });
      throw Error(path);
    },
  });
  const social = (op, b = {}, status) =>
    a("social", { workspace, op, ...b }, status);
  const state = () => social("state");
  await other("social", { workspace, op: "state" }, 403);
  await social("connect", { provider: "meta", page: "wrong" }, 403);
  for (const provider of ["meta", "youtube", "googleads"]) {
    const start = await social("connect", {
      provider,
      page: "11",
      ads: provider === "meta" ? "22" : "44",
    });
    const url = new URL(start.url),
      redirect = new URL(url.searchParams.get("redirect_uri")).pathname;
    assert(!JSON.stringify(start).includes("hidden"));
    assert(!start.cookie);
    const callback =
      redirect + "?code=test&state=" + url.searchParams.get("state");
    assert.equal(await other(callback, null, 303), "/social#connection-error");
    assert.equal(await a(callback, null, 303), "/social#connected");
    assert.equal(await a(callback, null, 303), "/social#connection-error");
  }
  assert((await state()).links.every((l) => l.connected));
  assert(!JSON.stringify(await state()).includes("hidden"));
  assert(
    !(
      await other("social", {
        workspace: (await other("state")).f.id,
        op: "state",
      })
    ).links.some((l) => l.connected),
  );
  await a("growth", {
    workspace,
    op: "create",
    ...create,
    network: "Google",
    external: "444",
  });
  const lead = {
    object: "page",
    entry: [
      {
        id: "11",
        changes: [
          {
            field: "leadgen",
            value: { page_id: "11", leadgen_id: "123", form_id: "4" },
          },
        ],
      },
    ],
  };
  const signature =
    "sha256=" +
    createHmac("sha256", "test").update(JSON.stringify(lead)).digest("hex");
  for (let i = 0; i < 2; i++) {
    await a("/ads/meta", lead, 200, { "x-hub-signature-256": signature });
    await a("/ads/google", {
      google_key: "key",
      form_id: "2",
      lead_id: "test",
      campaign_id: "444",
      user_column_data: [
        { column_id: "PHONE_NUMBER", string_value: "9876500001" },
      ],
    });
    await social("sync", { provider: "meta" });
    await socialTick();
  }
  assert.deepEqual(
    (await state()).reports.map((x) => [
      x.spend,
      x.leads,
      x.windowLeads,
      x.cpl,
    ]),
    [
      [1450, 1, 1, 1450],
      [250, 1, 1, 250],
    ],
  );
  advance(3700000);
  await socialTick();
  assert.equal(refreshes, 1);
  async function arm(channel, kind) {
    const { ref } = await hub("draft", {
      ...draft,
      channel,
      kind,
      due: now() + 120000,
      bytes:
        kind === "Post"
          ? photo
          : Buffer.from("000000186674797069736f6d", "hex").toString("base64"),
    });
    const v = { ref, rev: 1 };
    await hub("submit", v);
    await clientAct("approve", v);
    const x = (await state()).queue.find((x) => x.ref === ref);
    const input = {
      ...v,
      revision: x.revision,
      destination: x.destination,
      confirm: "PUBLISH",
    };
    await social("arm", { ...input, destination: "wrong" }, 403);
    await social("arm", input);
    return input;
  }
  for (const [ch, k] of [
    ["Instagram", "Post"],
    ["Facebook", "Post"],
    ["Facebook", "Reel"],
    ["YouTube", "Reel"],
  ]) {
    await arm(ch, k);
    advance(121000);
    await growthTick();
    await growthTick();
  }
  const q = (await state()).queue;
  assert.deepEqual(
    q.map((x) => x.remote),
    ["short", "67", "55", "46"],
  );
  assert.equal(q[0].visibility, "private");
  assert.equal(uploads, 4);
  assert.equal(refreshes, 2);
  await a(asset, null, 206, { range: "bytes=0-3" });
  const failed = await arm("Instagram", "Reel");
  advance(121000);
  await growthTick();
  await growthTick();
  assert.equal(
    (await state()).queue.find((x) => x.ref === failed.ref).status,
    "Review delivery",
  );
  await a(asset, null, 206, { range: "bytes=0-3" });
  const item = await arm("Instagram", "Post");
  await social("disarm", item);
  await social("arm", item);
  await social("disconnect", { provider: "meta" });
  await a(asset, null, 404);
  advance(121000);
  await growthTick();
  assert.equal(uploads, 4);
  assert(!(await state()).links[0].connected);
});

import { targeting, optimize } from "./performance.js";
test("Phase 28 audience selection, floor, conversion threshold and stale data", () => {
  const samples = ["Prospecting", "Retargeting"].map((group, i) => ({
    group,
    clicks: 150,
    leads: i ? 24 : 2,
    fresh: true,
  }));
  assert.equal(targeting(samples, "Auto", "123").group, "Retargeting");
  assert.equal(targeting(samples, "Auto", "").group, "Prospecting");
  assert.equal(targeting(samples.slice(1), "Auto", "123").group, "Prospecting");
  const p = { created: 0, daily: 10000, floor: 9500, cpl: 1000 };
  const r = {
    fresh: true,
    matched: true,
    synced: 200000000,
    spend: 10000,
    clicks: 110,
    leads: 1,
    collected: 0,
  };
  assert.equal(optimize(p, r, r.synced).amount, 9500);
  for (const patch of [
    { fresh: false },
    { collected: 11000 },
    { leads: 10 },
    { clicks: 99 },
    { synced: 10000 },
  ])
    assert(!optimize(p, { ...r, ...patch }, r.synced).amount);
});
test("Phase 28 owner approvals, paused provider creation, cash ROAS, budget cuts and one daily report", async (t) => {
  let otp;
  let sent = 0,
    mutations = 0,
    reductions = 0,
    fail = false;
  const json = (x) => Response.json(x);
  const {
    a,
    other,
    workspace,
    project,
    crm,
    performanceTick,
    socialTick,
    advance,
    now,
    state,
  } = await setup(t, {
    portalOTP: async (_, code) => {
      otp = code;
    },
    social: {
      meta: { id: "meta", secret: "secret" },
      google: { id: "google", secret: "secret", developerToken: "dev" },
      performance: {
        1: {
          create: true,
          meta: "22",
          googleads: "44",
          optimize: true,
          maxDailyINR: 2000,
        },
      },
    },
    marketing: {
      1: {
        live: true,
        waToken: "test",
        waNumber: "555",
        googleKey: "key",
        googleForm: "2",
        version: "v27.0",
        performanceReport: {
          owner: 1,
          consent: true,
          phone: "919999999999",
          template: "performance",
          language: "en_US",
        },
      },
    },
    transport: async (url, o) => {
      sent++;
      assert.equal(JSON.parse(o.body).template.name, "performance");
      return json({ messages: [{ id: "sent" }] });
    },
    socialFetch: async (url, o) => {
      const path = new URL(url).pathname,
        params = o.body;
      if (path.endsWith("/oauth/access_token"))
        return json({ access_token: "meta-token" });
      if (path.endsWith("/act_22"))
        return json({ account_id: "22", currency: "INR" });
      if (path === "/token")
        return json({
          access_token: "google-token",
          refresh_token: "refresh",
          expires_in: 400000,
        });
      const today = new Date(now() + 19800000).toISOString().slice(0, 10);
      if (path.includes("searchStream"))
        return json([
          {
            results: [
              o.body.includes("metrics")
                ? {
                    campaign: { id: "444" },
                    segments: { date: today },
                    metrics: { costMicros: "1000000000", clicks: "200" },
                  }
                : { customer: { id: "44", currencyCode: "INR" } },
            ],
          },
        ]);
      if (path.endsWith("/insights"))
        return json({
          data: [
            { ad_id: "333", date_start: today, clicks: "200", spend: "1000" },
          ],
        });
      if (path.endsWith("/777") && !params)
        return json({
          account_id: "22",
          campaign_id: "888",
          daily_budget: "100000",
        });
      if (path.endsWith("/777")) {
        assert.equal(params.get("daily_budget"), "90000");
        reductions++;
        return json({ success: true });
      }
      if (path.includes("googleAds:mutate")) {
        const ops = JSON.parse(params).mutateOperations;
        assert.equal(ops[1].campaignOperation.create.status, "PAUSED");
        assert.equal(
          ops[0].campaignBudgetOperation.create.amountMicros,
          "1000000000",
        );
        assert(ops.some((x) => x.adGroupCriterionOperation?.create.userList));
        mutations++;
        return json({
          mutateOperationResponses: [
            {
              campaignBudgetResult: {
                resourceName: "customers/44/campaignBudgets/555",
              },
            },
            { campaignResult: { resourceName: "customers/44/campaigns/444" } },
          ],
        });
      }
      if (path.startsWith("/v27.0/act_22/")) {
        assert.equal(params.get("status"), "PAUSED");
        mutations++;
        if (fail) throw Error("Unknown receipt");
        if (path.endsWith("/campaigns")) {
          assert.equal(params.get("special_ad_categories"), '["HOUSING"]');
          return json({ id: "888" });
        }
        if (path.endsWith("/adsets")) {
          assert.equal(
            JSON.parse(params.get("targeting")).custom_audiences[0].id,
            "42",
          );
          return json({ id: "777" });
        }
        if (path.endsWith("/ads")) return json({ id: "333" });
      }
      throw Error(path);
    },
  });
  const act = (op, b = {}, status = 200) =>
    a("performance", { workspace, op, ...b }, status);
  const view = () => act("state");
  await other("performance", { workspace, op: "state" }, 403);
  for (const provider of ["meta", "googleads"]) {
    const { url } = await a("social", {
      workspace,
      op: "connect",
      provider,
      ads: provider === "meta" ? "22" : "44",
    });
    const params = new URL(url).searchParams;
    if (provider === "meta")
      assert(params.get("scope").includes("ads_management"));
    assert.equal(
      await a(
        "/oauth/social/" + provider + "?code=c&state=" + params.get("state"),
        null,
        303,
      ),
      "/social#connected",
    );
  }
  const base = {
    project,
    network: "Meta",
    creative: "11",
    mode: "Retargeting",
    list: "42",
    name: "Review",
    daily: 1000,
    cpl: 150,
    floor: 800,
  };
  await act("draft", base, 400);
  const draft = {
    ...base,
    consent: "YES",
    city: "Noida",
    h1: "Tour homes",
    h2: "See layouts",
    h3: "Schedule a visit",
    d1: "Explore floor plans",
    d2: "Visit the project",
    url: "https://example.test",
  };
  async function queue(network, daily = 1000, status = 200) {
    const { ref } = await act("draft", { ...draft, daily, network });
    const p = (await view()).plans.find((x) => x.ref === ref);
    const args = {
      ref,
      version: p.version,
      account: p.account,
      revision: p.revision,
      confirm: "CREATE",
    };
    await act("queue", { ...args, account: "stale" }, 403);
    await act("queue", args, status);
    if (status === 200) await act("queue", args, 409);
  }
  await a("erp", {
    workspace,
    op: "site",
    project,
    slug: "blue-park",
    summary: "Gardens",
    rera: "Demo-101",
    terms: "Sample",
    schedule: "By construction",
    lat: 30.7,
    lng: 76.7,
    plc: 5000,
    tax: 5,
    rise: 2000,
    published: true,
  });
  draft.url = "https://crm.example.test/p/blue-park";
  await queue("Meta", 2001, 403);
  await queue("Meta");
  await queue("Google");
  assert.equal(mutations, 0);
  await performanceTick();
  assert.equal(mutations, 4);
  const created = (await view()).plans.filter((x) => x.status === "Created");
  assert.equal(created.length, 2);
  const google = created.find((x) => x.network === "Google");
  assert.equal(new URL(google.url).searchParams.get("pillar_ad"), google.ref);
  const portal = {
    slug: "blue-park",
    role: "buyer",
    phone: "9876512345",
    name: "Visitor",
    adPlan: google.ref,
  };
  await a("portal", { ...portal, op: "request" });
  await a("portal", { ...portal, op: "login", code: otp });
  await socialTick();
  assert.equal(
    (await view()).rows.find((x) => x.network === "Google").leads,
    1,
  );
  await a("/ads/google", {
    google_key: "key",
    form_id: "2",
    lead_id: "lead1",
    campaign_id: "444",
    user_column_data: [
      { column_id: "PHONE_NUMBER", string_value: "9876512345" },
    ],
  });
  await crm("unit", { project, label: "A4", layout: "2BHK", price: 100000 });
  const { crm: data } = await state();
  const deal = (
    await crm("book", {
      unit: data.units[0].id,
      lead: data.leads[0].id,
      price: 100000,
      due: now() + 3600000,
    })
  ).id;
  await crm("payment", {
    deal,
    method: "Bank",
    reference: "r28",
    amount: "5000",
  });
  await a("social", { workspace, op: "sync", provider: "googleads" });
  await socialTick();
  const row = (await view()).rows.find((x) => x.network === "Google");
  assert.equal(row.leads, 1);
  assert.equal(row.cashROAS, 5);
  assert.equal(row.bookedROAS, 100);
  const meta = created.find((x) => x.network === "Meta");
  await act("auto", {
    ref: meta.ref,
    version: meta.version,
    confirm: "REDUCE",
  });
  advance(49 * 3600000);
  await a("login", creds("alpha"));
  await performanceTick();
  assert.equal(reductions, 0);
  await socialTick();
  const hour = new Date(now() + 19800000).getUTCHours();
  await act("digest", { hour, confirm: "REPORT" });
  await performanceTick();
  await performanceTick();
  assert.equal(reductions, 1);
  assert.equal(sent, 1);
  assert.equal((await view()).reports[0].status, "Accepted");
  fail = true;
  await queue("Meta");
  await performanceTick();
  await performanceTick();
  assert.equal(mutations, 5);
  assert.equal((await view()).plans[0].status, "Review");
  await act("digest", { confirm: "STOP" });
  advance(86400000);
  await performanceTick();
  assert.equal(sent, 1);
});

import { advertiser } from "./ad-providers.js";
test("Phase 28 Google budget changes reject shared budgets, stale values, large cuts and missing approval", async () => {
  let writes = 0,
    valid = true;
  const resourceName = "customers/123/campaignBudgets/456";
  const old = {
    resourceName,
    amountMicros: "1000000000",
    referenceCount: "1",
    explicitlyShared: false,
  };
  const api = advertiser(
    {
      social: { google: { developerToken: "dev" } },
      socialFetch: async (url, opts) => {
        if (url.endsWith(":search"))
          return Response.json({ results: [{ campaignBudget: old }] });
        assert(url.endsWith("campaignBudgets:mutate"));
        assert.deepEqual(JSON.parse(opts.body).operations, [
          {
            update: { resourceName, amountMicros: "900000000" },
            updateMask: "amountMicros",
          },
        ]);
        writes++;
        return Response.json({ results: [{ resourceName }] });
      },
    },
    { ads: "123", access: "test" },
    {
      network: "Google",
      remote: { budget: "456", campaign: "789" },
      daily: 100000,
      floor: 50000,
    },
    () => valid,
  );
  await assert.rejects(api.reduce(80000));
  old.explicitlyShared = true;
  await assert.rejects(api.reduce(90000));
  old.explicitlyShared = false;
  old.referenceCount = "2";
  await assert.rejects(api.reduce(90000));
  old.referenceCount = "1";
  old.amountMicros = "800000000";
  await assert.rejects(api.reduce(90000));
  old.amountMicros = "1000000000";
  valid = false;
  await assert.rejects(api.reduce(90000));
  valid = true;
  await api.reduce(90000);
  assert.equal(writes, 1);
});
