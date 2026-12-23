import test from "node:test";
import assert from "node:assert/strict";
import { probes } from "./vendor-check34.mjs";
import { preflight } from "./preflight32.js";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("Phase 34 staging requires separate schema and rejects live money and outbound configuration", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pillar34-")) + "/";
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function put(name, v) {
    writeFileSync(dir + name, Buffer.isBuffer(v) ? v : JSON.stringify(v));
    return dir + name;
  }
  const db = { host: "/tmp/test", database: "stage", user: "user" };
  const e = {
    CRM_ENV: "staging",
    CRM_ORIGIN: "https://stage.example.test",
    CRM_PG_FILE: put("pg", db),
    CRM_EMAIL_FILE: put("mail", { key: "test", from: "test@example.test" }),
    CRM_MFA_FILE: put("mfa", Buffer.alloc(32)),
    CRM_BACKUP_KEY_FILE: put("key", Buffer.alloc(32, 1)),
  };
  const check = (x) => preflight({ ...e, ...x }, dir);
  assert.throws(() => check(), /schema/);
  put("pg", { ...db, schema: "pillar_staging" });
  assert.equal(check().workspaces, 0);
  assert.throws(
    () => check({ CRM_BILLING_FILE: put("billing", { mode: "live" }) }),
    /sandbox/,
  );
  assert.throws(() => check({ WA_SEND: "enabled" }), /outbound/);
  assert.throws(
    () =>
      check({
        CRM_VENDORS_FILE: put("v", {
          workspaces: { 1: { tally: { post: true } } },
        }),
      }),
    /ledger/,
  );
  put("channels.json", { 1: { live: true } });
  assert.throws(() => check(), /channel/);
});
test("Phase 34 credential probes verify account identifiers and never create transactions", async () => {
  const b = {
    stripe: { key: "sk_test_a", webhook: "x" },
    razorpay: { id: "rzp_test_b", key: "secret", webhook: "w" },
  };
  const v = {
    tally: { company: "A & B", url: "http://127.0.0.1:9000" },
    zoho: {
      region: "in",
      organization: "23",
      clientId: "test",
      clientSecret: "secret",
      refreshToken: "demo",
    },
  };
  const c = { waNumber: "45", version: "v26.0", waToken: "demo" };
  let calls = 0;
  const transport = async (url, o) => {
    calls++;
    assert.equal(o.redirect, "error");
    if (url.includes("accounts.zoho"))
      return Response.json({ access_token: "fixture" });
    if (url.includes("127.0.0.1")) {
      assert.match(o.body, />Export</);
      return new Response('<COMPANY NAME="A &amp; B"/>');
    }
    assert.equal(o.method, "GET");
    return Response.json({
      object: "balance",
      livemode: false,
      entity: "collection",
      items: [],
      id: "45",
      code: 0,
      organizations: [{ organization_id: "23" }],
    });
  };
  const result = await probes(b, v, c, transport);
  assert.equal(calls, 6);
  assert.deepEqual(Object.values(result), Array(5).fill("verified"));
  await assert.rejects(probes({ mode: "live" }, v, c, transport));
  assert.equal(calls, 6);
  assert.equal(
    (await probes({}, {}, { ...c, waNumber: "99" }, transport))[
      "WhatsApp number"
    ],
    "mismatch",
  );
  assert.equal(
    (
      await probes(b, {}, null, async () => {
        throw Error("secret");
      })
    ).Stripe,
    "failed",
  );
});
