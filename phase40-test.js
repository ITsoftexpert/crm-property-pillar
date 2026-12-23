import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview40, feed40 } from "./feeds40.mjs";
import { proof40 } from "./proof40.js";
import { accept, approve, poll40 } from "./operator38.mjs";
import { contacts39 } from "./vendor39.mjs";
const n = "9876543210";
for (const [key, batch] of Object.entries({
  exotel: { Calls: [{ From: n, CallerName: "A", Sid: "1" }] },
  myoperator: {
    data: {
      calls: [{ caller: { number: n }, contact: { name: "A" }, uuid: "1" }],
    },
  },
  knowlarity: {
    objects: [{ customer: { phone: n, name: "A" }, call_id: "1" }],
  },
  "99acres": { leads: [{ BUYER_MOBILE: n, BUYER_NAME: "A", QUERY_ID: "1" }] },
  magicbricks: {
    responses: [{ contact: { mobile: n, name: "A" }, response_id: "1" }],
  },
  housing: {
    data: { leads: [{ user: { phone: n, name: "A" }, lead_id: "1" }] },
  },
  bayut: { results: [{ name: "A", mobile: n, reference: "1" }] },
  propertyfinder: {
    data: [{ attributes: { name: "A", phone: n }, lead_id: "1" }],
  },
  "sell-do": { data: { leads: [{ lead: { phone: n, name: "A" }, _id: "1" }] } },
  leadsquared: { Prospects: [{ Phone: n, FirstName: "A", ProspectID: "1" }] },
  sheets: {
    values: [
      ["Full Name", "Mobile", "Lead ID"],
      ["A", n, 1],
    ],
  },
}))
  test("Phase 40 export " + key, async () => {
    const cfg = {
      key,
      token: "test",
      ...(key === "sheets"
        ? { spreadsheet: "exampleSheetID", range: "Leads!A1:C20" }
        : { feed: "https://fixture.example.test/v1" }),
    };
    const received = [];
    await contacts39(
      cfg,
      async (_, row) => received.push(row),
      async (url) => {
        if (key === "sheets")
          assert.equal(new URL(url).host, "sheets.googleapis.com");
        return Response.json(batch);
      },
    );
    assert.deepEqual(received, [
      { op: "lead", name: "A", phone: n, external: "1" },
    ]);
  });
test("Phase 40 invalid feed cannot partially commit its page or expose customer values in preview", async () => {
  const c = {
    key: "housing",
    token: "test",
    feed: "https://example.test/leads",
    rowsField: "response.list",
    phoneField: "number",
    idField: "key",
  };
  const row = { key: "same", number: n },
    batch = {
      response: {
        list: [
          row,
          row,
          { key: "same", number: "9123456789" },
          { number: "bad" },
        ],
      },
    };
  assert.deepEqual(preview40(c, batch), {
    accepted: 1,
    duplicates: 1,
    rejected: [3, 4],
    missingId: 0,
  });
  let calls = 0;
  await assert.rejects(
    contacts39(
      c,
      async () => calls++,
      async () => Response.json(batch),
    ),
  );
  assert.equal(calls, 0);
  assert.throws(() =>
    feed40({ ...c, rowsField: "constructor.prototype" }, batch),
  );
  assert.throws(() =>
    feed40({ key: "sheets" }, { values: [["Phone", "Phone"]] }),
  );
});
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "pillar40-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const event = "a".repeat(64),
    secret = "s".repeat(40),
    workspace = 1;
  const data = {
    operation: "erase",
    provider: "zoho",
    lead: 7,
    caseId: "b".repeat(32),
  };
  const packet = () => {
    const time = String(Date.now()),
      path = "/erasure",
      raw = JSON.stringify({ event, workspace, data });
    return {
      time,
      path,
      raw,
      signature: createHmac("sha256", secret)
        .update([time, path, raw].join("\n"))
        .digest("hex"),
    };
  };
  const route = {
    token: "write",
    verifyToken: "read",
    url: "https://test.example/delete",
    verifyUrl: "https://test.example/check",
    mapping: { 7: "remote" },
  };
  const c = {
    key: "erasure",
    secret,
    workspace,
    dir,
    enabled: true,
    processors: { zoho: route },
  };
  const { receipt: hash } = accept(c, packet());
  return { event, packet, c, hash, route, data };
}
test("Phase 40 recoverable receipt stays pending, verify poll is read-only and proof is bound to case", async (t) => {
  const { event, packet, c, hash, route, data } = setup(t);
  let writes = 0,
    recoverable = true;
  const fetcher = async (url, o) => {
    const b = JSON.parse(o.body);
    if (url === route.url) {
      writes++;
      return Response.json({ event, status: "purged", receipt: "initial" });
    }
    assert.equal(o.headers.Authorization, "Bearer read");
    return Response.json({
      ...b,
      status: "purged",
      recoverable,
      receipt: "verified-1",
    });
  };
  assert.equal((await approve(c, event, hash, fetcher)).status, "pending");
  recoverable = false;
  const ack = await poll40(c, packet(), fetcher);
  assert.equal(ack.status, "purged");
  assert.equal(ack.proof, proof40(c.secret, 1, event, data, ack.receipt));
  assert.notEqual(ack.proof, proof40(c.secret, 2, event, data, ack.receipt));
  assert.deepEqual(await poll40(c, packet(), fetcher), ack);
  await assert.rejects(approve(c, event, hash, fetcher));
  assert.equal(writes, 1);
});
test("Phase 40 disallows soft fallback, stale approvals, mixed tenants and changed remote mapping", async (t) => {
  const { event, packet, c, hash, route } = setup(t);
  let writes = 0;
  const fetcher = async (url, o) => {
    if (url === route.url) writes++;
    return Response.json({
      ...JSON.parse(o.body),
      workspace: 99,
      status: "purged",
      recoverable: false,
      receipt: "bad",
    });
  };
  await assert.rejects(approve({ ...c, processors: {} }, event, hash, fetcher));
  await assert.rejects(approve(c, event, hash, fetcher, Date.now() + 310000));
  assert.equal(writes, 0);
  await assert.rejects(approve(c, event, hash, fetcher));
  assert.equal(writes, 1);
  route.mapping[7] = "different";
  await assert.rejects(poll40(c, packet(), fetcher));
  assert.equal(accept(c, packet()).status, "pending");
});
