import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac, createHash } from "node:crypto";
import { accept, approve, pull } from "./operator38.mjs";
import { portal } from "./portal38.mjs";
import { joined, cut38 } from "./engine38.js";
const secret = "fixture-only-38".repeat(3);
const origin = "https://crm.example.test";
test("Phase 38 portal requires server verified session, fresh consent and server-selected identity", async () => {
  let logged = false;
  const exchange = portal({
    origin,
    resolveWorkspace: async () => ({ workspace: 3, secret }),
    verifiedSession: async () => ({
      verified: logged,
      csrfValid: true,
      subject: "linked",
    }),
    transport: async (url, r) => {
      assert.equal(url, origin + "/bridge/3/pillar");
      const b = JSON.parse(r.body);
      assert.equal(b.subject, "linked");
      assert.equal(
        r.headers["x-pillar-signature"],
        createHmac("sha256", secret)
          .update(r.headers["x-pillar-time"] + "\n/bridge/3/pillar\n" + r.body)
          .digest("hex"),
      );
      return Response.json(b.op ? { grant: "3.fixture" } : { accepted: true });
    },
  });
  const request = {
    method: "POST",
    body: { intent: "link", code: "fixture", subject: "other" },
  };
  await assert.rejects(exchange(request));
  logged = true;
  await assert.rejects(exchange(request));
  request.body.consent = true;
  assert((await exchange(request)).linked);
  request.body.intent = "login";
  assert.equal((await exchange(request)).grant, "3.fixture");
});
test("Phase 38 project joins, agent collections, returns and date windows", () => {
  const r = {
    leads: [{ id: 3, agent: 7, source: "Google" }],
    deals: [{ id: 6, lead: 3, unit: 1, price: 70000, collected: 29000 }],
    receipts: [
      { deal: 6, amount: 30000, created: 100 },
      { deal: 6, amount: -1000, created: 101 },
    ],
    projects: [{ id: 8, name: "P" }],
    units: [{ id: 1, project: 8 }],
    tours: [{ lead: 3, project: 8, at: 100 }],
  };
  assert.match(
    joined("show payments by project", r, 200).result,
    /P #8 · ₹290/,
  );
  assert.match(joined("project wise outstanding", r, 200).result, /₹410/);
  assert.match(
    joined("payments by agent last 1 day", r, 200).result,
    /7 · ₹290/,
  );
  assert.match(joined("visits by source", r, 200).result, /Google · 1/);
  assert.match(joined("payments by project", {}, 200).result, /permissions/);
});
function fixture(t, key, data) {
  const dir = mkdtempSync(join(tmpdir(), "ops38-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const event = "a".repeat(64),
    raw = JSON.stringify({ event, data, workspace: 2 }),
    time = String(Date.now()),
    path = "/" + key;
  const packet = {
    raw,
    time,
    path,
    signature: createHmac("sha256", secret)
      .update(time + "\n" + path + "\n" + raw)
      .digest("hex"),
  };
  return {
    packet,
    event,
    c: { key, secret, workspace: 2, dir, enabled: true },
    hash: createHash("sha256").update(raw).digest("hex"),
  };
}
for (const provider of ["stripe", "razorpay"])
  test(
    "Phase 38 independent " +
      provider +
      " refund approval and duplicate prevention",
    async (t) => {
      const { packet, event, c, hash } = fixture(t, "financeops", {
        operation: "refund",
        ref: "inv",
        order: "one",
        currency: "INR",
        provider,
        amount: 500,
      });
      const id = provider === "stripe" ? "pi_abc" : "pay_abc";
      Object.assign(c, {
        currency: "INR",
        stripe: "sk_test_fixture",
        razorpay: { id: "rzp_test_fixture", secret },
        payments: { inv: { order: "one", id, amount: 500, provider } },
      });
      assert.equal(accept(c, packet).receipt, hash);
      assert.throws(() => accept(c, { ...packet, signature: "0".repeat(64) }));
      let calls = 0;
      const transport = async (url, o) => {
        calls++;
        assert.equal(o.method, "POST");
        assert(url.includes(provider + ".com/"));
        return Response.json({
          id: "r",
          amount: 500,
          payment_id: id,
          status: "processed",
        });
      };
      await assert.rejects(approve(c, event, "wrong", transport));
      await approve(c, event, hash, transport);
      await assert.rejects(approve(c, event, hash, transport));
      assert.equal(calls, 1);
    },
  );
for (const provider of ["salesforce", "zoho"])
  test(
    "Phase 38 " + provider + " provider deletion waits for matching receipt",
    async (t) => {
      const { packet, event, c, hash } = fixture(t, "erasure", {
        operation: "erase",
        provider,
        lead: 4,
      });
      c[provider] = {
        token: "fixture",
        mapping: { 4: "123456789012345" },
        region: "in",
        version: "v60.0",
        host: "fixture.my.salesforce.com",
      };
      assert.equal(accept(c, packet).status, "pending");
      await approve(c, event, hash, async (url, o) => {
        assert.equal(o.method, "DELETE");
        assert(url.endsWith("123456789012345"));
        return provider === "zoho"
          ? Response.json({
              data: [{ code: "SUCCESS", details: { id: "123456789012345" } }],
            })
          : new Response(null, { status: 204 });
      });
      assert.equal(accept(c, packet).status, "erased");
    },
  );
test("Phase 38 issuer receipt requires matching serial", async (t) => {
  const { packet, event, c, hash } = fixture(t, "financeops", {
    operation: "issue",
    amount: 800,
    document: { serial: "GST1", total: 800 },
  });
  c.issuer = { url: "https://issuer.example.test/submit", token: "fixture" };
  accept(c, packet);
  const r = await approve(c, event, hash, async () =>
    Response.json({ receipt: "ack", number: "GST1", irn: "b".repeat(64) }),
  );
  assert.equal(r.status, "issued");
});
test("Phase 38 Google daily polling forwards normalized signed metrics", async () => {
  for (const key of ["searchconsole", "businessprofile"]) {
    const dest = await pull(
      {
        key,
        workspace: 1,
        origin,
        token: "test",
        site: "https://example.test/",
        location: "123",
        secret,
      },
      "2026-01-02",
      async (url, o) => {
        if (url.startsWith(origin)) {
          assert(o.headers["x-pillar-signature"]);
          return Response.json(JSON.parse(o.body).rows[0]);
        }
        return Response.json(
          key === "searchconsole"
            ? { rows: [{ clicks: 4, impressions: 80 }] }
            : {
                multiDailyMetricTimeSeries: [
                  {
                    dailyMetricTimeSeries: [
                      {
                        dailyMetric: "CALL_CLICKS",
                        timeSeries: {
                          datedValues: [
                            {
                              date: { year: 2026, month: 1, day: 2 },
                              value: "4",
                            },
                          ],
                        },
                      },
                    ],
                  },
                ],
              },
        );
      },
    );
    assert.equal(dest.actions ?? dest.clicks, 4);
  }
});
test("Phase 38 editor rejects malformed input before processing", async () => {
  await assert.rejects(
    cut38({ bytes: "YWFh", start: 1, duration: 10 }, assert),
    /MP4/,
  );
});
import { pullContacts } from "./operator38.mjs";
test("Phase 38 native CRM read and signed scoped forwarding", async () => {
  for (const key of ["zoho", "salesforce"]) {
    let n = 0;
    const total = await pullContacts(
      {
        origin,
        workspace: 2,
        secret,
        key,
        host: "demo.my.salesforce.com",
        version: "v60.0",
        region: "in",
        page: 1,
        token: "fixture",
      },
      async (url, r) => {
        if (url.startsWith(origin)) {
          assert.equal(url, origin + "/bridge/2/" + key);
          assert.equal(JSON.parse(r.body).name, "Guest");
          assert(!r.headers.Authorization);
          n++;
          return Response.json({ accepted: true });
        }
        return Response.json({
          data: [{ id: "1", Mobile: "919000000000", Last_Name: "Guest" }],
          records: [{ Id: "1", Phone: "919000000000", Name: "Guest" }],
        });
      },
    );
    assert.equal(total, 1);
    assert.equal(n, 1);
  }
});
