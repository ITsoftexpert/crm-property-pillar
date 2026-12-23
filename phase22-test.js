import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, createHmac } from "node:crypto";
import { app } from "./server.js";
const day = 86400000;
const proof = Buffer.from("%PDF-1.4\nsynthetic fixture\n%%EOF").toString(
  "base64",
);
const photo = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
const creds = (n) => ({
  email: n + "@example.test",
  password: "phase-22-local-only",
  company: n,
  trial: true,
});
async function setup(t, extra = {}) {
  let time = Date.now(),
    otp;
  const { server, growthTick, factoryTick } = app(":memory:", () => time, {
    ...extra,
    mfaKey: randomBytes(32),
    portalOTP: async (ph, c) => {
      otp = c;
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const origin = "http://127.0.0.1:" + server.address().port;
  function client() {
    let cookie = "";
    return async (op, b = {}, status = 200) => {
      const r = await fetch(origin + "/api/" + op, {
        method: "POST",
        headers: { "content-type": "application/json", origin, cookie },
        body: JSON.stringify(b),
      });
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const data = await r.json();
      assert.equal(
        r.status,
        status,
        op + " " + b.op + " " + (data.error || ""),
      );
      return data;
    };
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
    external: "ad123",
    project,
    editor: (await state()).u.id,
    budget: 5000,
    posts: 1,
    reels: 2,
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
    factoryTick,
    origin,
    advance: (n) => (time += n),
    now: () => time,
  };
}
test("creative approvals are campaign-scoped, revision-bound and preview-only", async (t) => {
  const { hub, clientAct, other, campaign, draft, growthTick, advance } =
    await setup(t);
  const { ref } = await hub("draft", draft);
  const v = { ref, rev: 1 };
  assert.equal((await clientAct("state")).cards.length, 0);
  await clientAct("file", v, 403);
  await other(
    "growth",
    { workspace: (await other("state")).f.id, campaign, op: "invite" },
    403,
  );
  await hub("submit", v);
  assert.equal((await clientAct("file", v)).download, photo);
  await clientAct("revise", {
    ...v,
    comment: "Check registration",
    seconds: 14,
  });
  await hub("draft", { ...draft, ...v });
  await hub("submit", { ref, rev: 2 });
  await clientAct("approve", v, 409);
  await clientAct("approve", { ref, rev: 2 });
  await clientAct("approve", { ref, rev: 2 }, 409);
  assert.equal((await clientAct("state")).cards[0].history[2].seconds, 14);
  const second = await hub("draft", draft);
  await hub("submit", { ...second, rev: 1 });
  await clientAct("approve", { ...second, rev: 1 }, 409);
  advance(121000);
  await growthTick();
  await growthTick();
  const r = (await clientAct("state")).cards.find((x) => x.ref === ref);
  assert.equal(r.status, "Previewed");
  await hub("revoke");
  await clientAct("state", {}, 403);
});
test("AI brief, kickoff, asset vault, access expiry and agency permissions", async (t) => {
  const { hub, a, client, workspace, clientAct, draft, advance, create } =
    await setup(t, { writeCreative: async (x) => ({ headline: x.project }) });
  assert.equal(
    (await hub("generate", { ...draft, language: "English", prompt: "Launch" }))
      .headline,
    "Blue Park",
  );
  await clientAct("brief", {
    audience: "Local families",
    goal: "Visits",
    access: "Pending",
  });
  await clientAct("asset", { name: "Registration", bytes: proof });
  const c = (await hub("state")).campaigns[0];
  assert.equal(c.brief.goal, "Visits");
  assert.equal(
    (await hub("assetFile", { ref: c.assets[0].ref })).download,
    proof,
  );
  assert(!(await clientAct("state")).editor);
  const member = client(),
    invite = (await a("invite", { workspace, email: creds("editor").email }))
      .invite;
  await member("signup", { ...creds("editor"), invite });
  assert.equal(
    (await member("growth", { workspace, op: "state" })).campaigns.length,
    0,
  );
  const editor = (await member("state")).u.id;
  const { ref: campaign } = await hub("create", {
    ...create,
    editor,
    external: "another",
    video: false,
  });
  await member("growth", { workspace, campaign, op: "draft", ...draft });
  await member("growth", { workspace, campaign, op: "invite" }, 403);
  await member(
    "growth",
    { workspace, campaign, op: "draft", ...draft, kind: "Reel" },
    403,
  );
  advance(8 * day);
  await clientAct("state", {}, 403);
});
test("campaign attribution, click and spend reconciliation, SEO, sitemap and FAQ escaping", async (t) => {
  const { hub, crm, project, act, origin, now, state } = await setup(t);
  const { id: lead } = await crm("lead", { name: "Asha", phone: "9999012345" });
  await hub("verify", { lead });
  await hub("verify", { lead }, 409);
  await crm("visit", {
    lead,
    project,
    host: (await state()).u.id,
    at: now() + 2 * day,
  });
  const spend = { amount: 1200, clicks: 44, reference: "ads1" };
  await hub("spend", spend);
  await hub("spend", spend, 409);
  const m = (await hub("state")).campaigns[0].metrics;
  assert.equal(m.verified, 1);
  assert.equal(m.visits, 1);
  assert.equal(m.cpv, 120000);
  assert.equal(m.clicks, 44);
  await act("site", {
    project,
    slug: "blue-park",
    summary: "Gardens",
    rera: "Demo-101",
    terms: "Sample",
    schedule: "By construction",
    lat: 30,
    lng: 76,
    plc: 0,
    tax: 0,
    rise: 0,
    published: true,
  });
  await hub("seo", {
    title: "Blue Park homes and gardens",
    description: 'Sample"><script>invalid</script>',
    question: "Location?",
    answer: "<img src=x>",
  });
  const page = await (await fetch(origin + "/p/blue-park")).text();
  assert(page.includes("Blue Park homes and gardens"));
  assert(!page.includes("<script>invalid"));
  assert(page.includes("&lt;img src=x&gt;"));
  assert(
    (await (await fetch(origin + "/sitemap.xml")).text()).includes(
      "/p/blue-park",
    ),
  );
  await hub("report", {
    keyword: "local",
    period: "2026-11",
    position: 3,
    organic: 123,
    calls: 4,
    directions: 12,
  });
  assert.equal((await hub("state")).campaigns[0].seo.records[0].organic, 123);
});
test("scheduled relay requires explicit opt-in, signed request and no double send", async (t) => {
  let attempts = 0;
  const { hub, clientAct, draft, advance, growthTick } = await setup(t, {
    growth: {
      1: {
        enabled: true,
        endpoint: "https://example.test/relay",
        secret: "x".repeat(32),
      },
    },
    growthFetch: async (url, r) => {
      attempts++;
      assert.equal(
        r.headers["X-Pillar-Signature"],
        "sha256=" +
          createHmac("sha256", "x".repeat(32)).update(r.body).digest("hex"),
      );
      return Response.json({});
    },
  });
  const post = { ...(await hub("draft", draft)), rev: 1 };
  await hub("submit", post);
  await hub("enable", { ...post, confirm: "PUBLISH" }, 409);
  await clientAct("approve", post);
  await hub("enable", { ...post, confirm: "PUBLISH" });
  advance(121000);
  await Promise.all([growthTick(), growthTick()]);
  await growthTick();
  assert.equal(attempts, 1);
  assert.equal((await clientAct("state")).cards[0].status, "Accepted");
});
test("media version changes invalidate approval and pause suppresses a due reel", async (t) => {
  const { hub, draft, clientAct, growthTick, advance } = await setup(t);
  const clip = Buffer.from("000000206674797069736f6d00000200", "hex").toString(
    "base64",
  );
  const { ref } = await hub("draft", { ...draft, kind: "Reel", bytes: clip });
  await hub("submit", { ref, rev: 1 });
  await clientAct("approve", { ref, rev: 1 });
  await hub("draft", {
    ...draft,
    kind: "Reel",
    bytes: clip,
    ref,
    rev: 1,
    caption: "Updated footage",
  });
  await clientAct("file", { ref, rev: 1 }, 403);
  await hub("submit", { ref, rev: 2 });
  assert.equal((await clientAct("file", { ref, rev: 2 })).mime, "video/mp4");
  await clientAct("approve", { ref, rev: 2 });
  await hub("toggle");
  await clientAct("state", {}, 403);
  advance(121000);
  await growthTick();
  const c = (await hub("state")).campaigns[0];
  assert.equal(c.cards[0].status, "Changes requested");
  assert.equal(c.usedReels, 0);
});
test("failed relay enters review without retries, request cannot substitute destinations", async (t) => {
  let count = 0;
  const { hub, draft, clientAct, growthTick, advance } = await setup(t, {
    growth: {
      1: {
        enabled: true,
        endpoint: "https://example.test/relay",
        secret: "y".repeat(32),
      },
    },
    growthFetch: async (url) => {
      count++;
      assert.equal(url, "https://example.test/relay");
      throw Error("timeout");
    },
  });
  const post = {
    ...(await hub("draft", {
      ...draft,
      endpoint: "https://ignored.example.test",
    })),
    rev: 1,
  };
  await hub("submit", post);
  await clientAct("approve", post);
  await hub("enable", { ...post, confirm: "PUBLISH" });
  advance(121000);
  await growthTick();
  await growthTick();
  assert.equal(count, 1);
  assert.equal((await clientAct("state")).cards[0].status, "Review delivery");
  await hub("publish", { ...post, permalink: "javascript:alert(1)" }, 400);
  await hub("publish", { ...post, permalink: "https://example.test/post" });
  assert.equal((await clientAct("state")).cards[0].status, "Published");
});
import { calendar, allocation } from "./factory.js";
const stub26 = async (input) =>
  input.kind === "Post"
    ? photo
    : Buffer.from("000000186674797069736f6d", "hex").toString("base64");
async function factorySetup(t, options = {}, selection = {}) {
  const f = await setup(t, {
    manualFactory: true,
    factoryRender: stub26,
    writeCreative: async () => ({ engine: "Template" }),
    ...options,
  });
  const { a, workspace, create } = f;
  const { ref: campaign } = await a("growth", {
    workspace,
    op: "create",
    ...create,
    name: "Monthly content",
    external: "ads26",
    posts: 15,
    reels: 12,
  });
  const growth = (op, data = {}) =>
    a("growth", { workspace, campaign, op, ...data });
  await growth("brief", {
    goal: "Arrange site visits",
    audience: "Local buyers",
    access: "None",
  });
  const act = (op, b = {}, status = 200) =>
    a("factory", { workspace, campaign, op, ...b }, status);
  const data = {
    channel: "Instagram",
    format: "Both",
    cap: 3000,
    ...selection,
    start: new Date(f.now() + day).toISOString().slice(0, 10),
  };
  const { ref } = await act("create", data);
  const state = async () => (await act("state")).batches[0];
  return { ...f, act, growth, data, ref, state };
}
test("Phase 26 batch produces 15 posts and 12 reels with matching pairs, review, isolated relay and replay protection", async (t) => {
  let calls = 0,
    gens = 0;
  const {
    act,
    growth,
    data,
    ref,
    state,
    workspace,
    other,
    advance,
    now,
    factoryTick,
    growthTick,
  } = await factorySetup(t, {
    writeCreative: async () => {
      gens++;
      return { engine: "Template" };
    },
    growth: {
      1: {
        enabled: true,
        secret: "x".repeat(32),
        endpoint: "https://example.test/relay",
      },
    },
    growthFetch: async (url, r) => {
      assert.equal(url, "https://example.test/relay");
      assert(JSON.parse(r.body).media.download);
      calls++;
      return { ok: true };
    },
  });
  await act("create", data, 409);
  await other(
    "factory",
    { workspace: (await other("state")).f.id, ref, op: "pause" },
    403,
  );
  await act("pause", { ref });
  await factoryTick();
  assert.equal(gens, 0);
  await act("resume", { ref });
  for (let i = 0; i < 28; i++) await factoryTick();
  const b = await state();
  assert.equal(b.status, "Ready");
  assert.equal(b.slots.length, 27);
  assert.equal(b.slots.filter((x) => x.kind === "Reel").length, 12);
  assert.equal(gens, 15);
  for (const x of b.slots.filter((x) => x.arm)) {
    const pair = b.slots.find((y) => x.index === y.index && x.arm !== y.arm);
    assert.equal(x.copy.body, pair.copy.body);
    assert.notEqual(x.copy.cta, pair.copy.cta);
  }
  await act("review", { ref, version: b.version });
  const m = await state();
  assert(m.slots.every((x) => x.stage === "Awaiting approval"));
  await act("arm", { ref, version: m.version, confirm: "PUBLISH" }, 409);
  const item = m.slots[0];
  await growth("approve", { ref: item.creative, rev: 1 });
  await act("arm", { ref, version: m.version }, 403);
  await act("arm", { ref, version: m.version, confirm: "PUBLISH" });
  advance(item.due - now() + 100);
  await growthTick();
  await growthTick();
  assert.equal(calls, 1);
});
test("Phase 26 failed media, retry without duplicate draft, preview measurements and cap", async (t) => {
  let count = 0,
    generated = 0;
  const {
    act,
    ref,
    state,
    factoryTick,
    growth,
    advance,
    now,
    growthTick,
    a,
    workspace,
  } = await factorySetup(t, {
    factoryRender: async (x) => (++count === 1 ? null : stub26(x)),
    writeCreative: async () => {
      generated++;
      return { engine: "Template" };
    },
  });
  await factoryTick();
  assert.equal((await state()).status, "Paused");
  await act("resume", { ref });
  for (let i = 0; i < 27; i++) await factoryTick();
  const b = await state();
  assert.equal(b.status, "Ready");
  assert.equal(generated, 16);
  await act("review", { ref, version: b.version });
  const metrics = { ref, views: 600, clicks: 30, leads: 10, spend: 100 };
  await act("metrics", { ...metrics, day: 1 }, 409);
  for (const x of b.slots.slice(0, 4))
    await growth("approve", { ref: x.creative, rev: 1 });
  for (const x of b.slots.slice(0, 4)) {
    advance(x.due - now() + 100);
    await growthTick();
    await a("login", creds("alpha"));
    await act("metrics", {
      ...metrics,
      day: x.day,
      spend: x.arm === "A" ? 100 : 200,
    });
  }
  const v = await state();
  assert.equal(v.source, "Simulation");
  assert.equal(v.plan.share, 60);
  assert.equal(v.plan.a + v.plan.b, 240000);
  await act("metrics", { ...metrics, day: 1, views: 2 }, 400);
  await act("metrics", { ...metrics, day: 1, views: 500 }, 409);
  assert.equal(allocation({ cap: 0, slots: calendar(now()) }, 100).left, 0);
});
import { buildCopy } from "./factory.js";
test("Factory discards unsupported amenities and contact details", () => {
  const job = { slot: { index: 0 } };
  const render = (caption) => buildCopy(job, { engine: "Local AI", caption });
  assert.equal(
    render("Visit our beautiful park before touring the interiors.").engine,
    "Editorial template",
  );
  assert.equal(
    render("Walk the approach to the property before you tour the interiors.")
      .engine,
    "Local AI",
  );
  assert.equal(
    render("View the property before you call 1234567890.").engine,
    "Editorial template",
  );
});
for (const voice of ["Hindi", "Hinglish"])
  test("Phase 27 " + voice + " YouTube reel calendar", async (t) => {
    const calls = [];
    const { act, data, state, factoryTick } = await factorySetup(
      t,
      {
        factoryRender: async (x) => {
          calls.push(x);
          return stub26(x);
        },
      },
      { channel: "YouTube", format: "Reel", voice },
    );
    await act("create", { ...data, format: "Both" }, 400);
    for (let i = 0; i < 12; i++) await factoryTick();
    const batch = await state();
    assert.equal(batch.voice, voice);
    assert.equal(batch.slots.length, 12);
    assert.equal(calls.length, 12);
    assert(calls.every((x) => x.voice === voice && /[अ-ह]/.test(x.script)));
    assert.equal(batch.status, "Ready");
  });
