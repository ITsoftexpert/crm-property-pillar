import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  utimesSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { report39, parse39 } from "./analytics39.js";
import { retention39 } from "./retention39.mjs";
import { conversion39, contacts39 } from "./vendor39.mjs";
import { approve, accept } from "./operator38.mjs";
const temporary = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pillar39-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const t0 = Date.parse("2026-12-22T10:00:00Z");
const crm = {
  leads: [
    { id: 1, agent: 1, source: "Google", created: t0 },
    { id: 2, agent: 1, source: "Google", created: t0 },
  ],
  projects: [{ id: 7, name: "Lake" }],
  units: [{ id: 4, project: 7, sale: 31 }],
  tours: [
    { lead: 1, status: "No-show", at: t0 },
    { lead: 2, status: "Completed", at: t0 },
  ],
  deals: [
    { id: 31, lead: 1, unit: 4, created: t0, price: 100000, collected: 30000 },
  ],
  receipts: [
    { deal: 31, amount: 45000, created: t0 },
    { deal: 31, amount: -15000, created: t0 },
    { deal: 31, amount: 12000, created: t0 - 30 * 86400000 },
  ],
};
test("Phase 39 comparisons and net two-dimensional joins", () => {
  const plan = parse39("compare collections by project and source this month");
  assert.match(
    report39(plan, crm, [], t0).result,
    /Lake #7 \/ Google · ₹300 vs ₹120/,
  );
  assert.match(
    report39(parse39("lead conversion by source"), crm, [], t0).result,
    /50%/,
  );
  assert.match(
    report39(parse39("no show by source"), crm, [], t0).result,
    /50%/,
  );
  assert.match(
    report39(parse39("इस महीने वसूली प्रोजेक्ट"), crm, [], t0).result,
    /₹300/,
  );
  assert.match(
    report39({ ...plan, filter: "source", value: "Meta" }, crm, [], t0).result,
    /No matching/,
  );
  assert.match(
    report39({ ...plan, group: "unsupported" }, crm, [], t0).engine,
    /validation/,
  );
});
const secret = "test-only-repeated-39".repeat(2);
function envelope(key, data, event = "c".repeat(64)) {
  const raw = JSON.stringify({ workspace: 1, event, data }),
    time = String(Date.now()),
    path = "/" + key;
  return {
    raw,
    time,
    path,
    signature: createHmac("sha256", secret)
      .update(time + "\n" + path + "\n" + raw)
      .digest("hex"),
  };
}
for (const network of ["Google", "Meta"])
  test(
    "Phase 39 " + network + " booking, cancellation and duplicate suppression",
    async (t) => {
      const c = {
        secret,
        workspace: 1,
        key: "conversions",
        enabled: true,
        dir: temporary(t),
        google: {
          token: "fixture",
          customer: "1234567890",
          action: "777",
          developerToken: "fixture",
          version: "v22",
        },
        meta: { token: "fixture", dataset: "777", version: "v24.0" },
      };
      const data = {
        event: "booked",
        priceMinor: 12300,
        id: 22,
        currency: "INR",
        created: t0,
        clickId: "fixtureclick",
        attribution: { network, external: "12345" },
      };
      const calls = [];
      const mock = async (url, o) => {
        calls.push(JSON.parse(o.body));
        return Response.json({
          requestId: "ref",
          results: [{}],
          events_received: 1,
        });
      };
      const p = envelope(c.key, data);
      await assert.rejects(conversion39({ ...c, workspace: 2 }, p, mock));
      await conversion39(c, p, mock);
      await conversion39(c, p, mock);
      await conversion39(
        c,
        envelope(
          c.key,
          { ...data, event: "cancelled", closed: t0 + 20000 },
          "e".repeat(64),
        ),
        mock,
      );
      assert.equal(calls.length, 2);
      if (network === "Google") {
        assert.equal(calls[0].events[0].conversionValue, 123);
        assert.equal(
          calls[1].conversionAdjustments[0].adjustmentType,
          "RETRACTION",
        );
      } else assert.equal(calls[1].data[0].event_name, "BookingCancelled");
    },
  );
test("Phase 39 OAuth refresh and bounded same-origin cursor polling", async () => {
  const cfg = {
    key: "salesforce",
    host: "demo.my.salesforce.com",
    version: "v60.0",
    oauth: { clientId: "test", clientSecret: "test", refreshToken: "test" },
  };
  let n = 0;
  const transport = async (url) => {
    if (url.endsWith("token"))
      return Response.json({ access_token: "fixture" });
    return Response.json({
      records: [{ Name: "Synthetic", Phone: "910000000000" }],
      nextRecordsUrl: n++ === 0 ? "/services/data/v60.0/query/cursor" : null,
    });
  };
  assert.equal(
    await contacts39(
      cfg,
      async (c) => assert.equal(c.token, "fixture"),
      transport,
    ),
    2,
  );
  await assert.rejects(
    contacts39(
      { ...cfg, oauth: null, token: "fixture" },
      async () => {},
      async () =>
        Response.json({
          records: [],
          nextRecordsUrl: "https://different.example.test",
        }),
    ),
  );
});
test("Phase 39 approved processor purge requires exact receipt", async (t) => {
  const c = {
    dir: temporary(t),
    key: "erasure",
    secret,
    workspace: 1,
    enabled: true,
    processors: {
      housing: {
        token: "fixture",
        url: "https://processor.example.test/remove",
        mapping: { 12: "private-id" },
      },
    },
  };
  const packet = envelope("erasure", {
    operation: "erase",
    provider: "housing",
    lead: 12,
  });
  const ack = accept(c, packet);
  assert.equal(ack.status, "pending");
  await approve(c, ack.event, ack.receipt, async (url, o) => {
    const b = JSON.parse(o.body);
    assert.equal(b.remote, "private-id");
    return Response.json({
      event: b.event,
      status: "purged",
      receipt: "receipt39",
    });
  });
  assert.equal(accept(c, packet).receipt, "receipt39");
});
test("Phase 39 backup dry run, retained restore point and hold", (t) => {
  const dir = temporary(t),
    dates = ["2025-01-01", "2025-01-02", "2026-12-19", "2026-12-20"];
  const files = dates.map((d) => "postgres-" + d + ".enc");
  for (const [i, n] of files.entries()) {
    const path = join(dir, n);
    writeFileSync(path, "x".repeat(80));
    utimesSync(path, new Date(dates[i]), new Date(dates[i]));
  }
  const policy = { days: 30, keep: 2, prefix: "postgres", holds: [files[1]] };
  assert.deepEqual(retention39(dir, policy, t0), [files[0]]);
  assert.throws(() => retention39(dir, { ...policy, enabled: true }, t0));
  assert(existsSync(join(dir, files[0])));
  retention39(
    dir,
    {
      ...policy,
      enabled: true,
      verified: {
        name: files[3],
        sha256: createHash("sha256").update("x".repeat(80)).digest("hex"),
      },
    },
    t0,
  );
  assert(!existsSync(join(dir, files[0])));
  assert(existsSync(join(dir, files[1])));
});
test("Phase 39 signed feed mapping for property and call sources", async () => {
  for (const [key, record] of [
    ["99acres", { NAME: "Buyer", MOBILE: "9876543210" }],
    ["exotel", { CallerName: "Buyer", From: "9876543210" }],
  ]) {
    const rows = [];
    await contacts39(
      { key, token: "fixture", feed: "https://intake.example.test/daily" },
      async (c, row) => rows.push(row),
      async () => Response.json({ rows: [record] }),
    );
    assert.equal(rows[0].name, "Buyer");
    assert.equal(rows[0].phone, "9876543210");
  }
});
