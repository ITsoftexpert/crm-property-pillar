import test from "node:test";
import assert from "node:assert/strict";
import { contacts39 } from "./vendor39.mjs";
import { preview40 } from "./feeds40.mjs";
const cfg = {
  key: "housing",
  feed: "https://fixture.example.test/leads",
  token: "fixture",
};
const contact = { id: "A", full_name: "Buyer", phone_number: "9876543210" };
const pages = (second) => async (url) =>
  Response.json(
    url.includes("?") ? second : { rows: [contact], next: "second" },
  );
test("Phase 41 paginated exports deduplicate domestic and international phone formats", async () => {
  const rows = [];
  const n = await contacts39(
    cfg,
    async (_, row) => rows.push(row),
    pages({
      rows: [
        { ...contact, phone_number: "+91 98765 43210" },
        { ...contact, id: "B", phone_number: "9123456789" },
      ],
    }),
  );
  assert.equal(n, 2);
  assert.deepEqual(
    rows.map((x) => x.external),
    ["A", "B"],
  );
});
test("Phase 41 incompatible identities, incomplete and invalid later pages block the entire read", async () => {
  let writes = 0;
  for (const b of [
    { rows: [{ ...contact, phone_number: "9876543211" }] },
    { rows: [{ ...contact, full_name: "z".repeat(81) }] },
    { rows: [], next: "second" },
  ]) {
    await assert.rejects(contacts39(cfg, async () => writes++, pages(b)));
  }
  await assert.rejects(
    contacts39(
      { ...cfg, maxPages: 1 },
      async () => writes++,
      pages({ rows: [] }),
    ),
  );
  await assert.rejects(
    contacts39(
      cfg,
      async () => writes++,
      async (url) =>
        url.includes("?")
          ? new Response(null, { status: 204 })
          : Response.json({ rows: [contact], next: "b" }),
    ),
  );
  assert.equal(writes, 0);
  assert.deepEqual(
    preview40(cfg, { rows: [{ ...contact, full_name: "z".repeat(81) }] })
      .rejected,
    [1],
  );
});
test("Phase 41 Salesforce partial query without continuation cannot forward records", async () => {
  let writes = 0;
  await assert.rejects(
    contacts39(
      {
        key: "salesforce",
        host: "demo.my.salesforce.com",
        version: "v60.0",
        token: "fixture",
      },
      async () => writes++,
      async () =>
        Response.json({
          done: false,
          records: [{ Name: "A", Phone: "9876543210", Id: "1" }],
        }),
    ),
  );
  assert.equal(writes, 0);
});
