import test from "node:test";
import assert from "node:assert/strict";
import { paymentMode } from "./providers.js";
import { gstSnapshot, tallyVoucher } from "./vendor33.js";
test("Phase 33 sandbox rejects mixed credentials before checkout", () => {
  const stripe = { key: "sk_test_fixture", webhook: "whsec_fixture" };
  const razorpay = { id: "rzp_test_fixture", key: "key", webhook: "test" };
  assert.equal(paymentMode({ stripe, razorpay }), "sandbox");
  assert.throws(() =>
    paymentMode({ stripe, razorpay: { ...razorpay, id: "rzp_live_fixture" } }),
  );
  assert.throws(() => paymentMode({ mode: "live", stripe }));
  assert.throws(() => paymentMode({ mode: "unknown" }));
});
test("Phase 33 domestic GST split, inter-state tax and invalid rate stop", () => {
  const p = {
    name: "Fixture",
    address: "Test",
    gstin: "03ABCDE1234F1Z5",
    state: "03",
    stateName: "Punjab",
  };
  const g = {
    buyer: p,
    seller: p,
    place: { code: "03", name: "Punjab" },
    sac: "998314",
    rate: 18,
  };
  const x = { amount: 11806, tax: 1801, currency: "INR" };
  const local = gstSnapshot(x, g);
  assert.equal(local.cgst + local.sgst, 1801);
  assert.equal(local.igst, 0);
  const remote = gstSnapshot(x, { ...g, place: { name: "Delhi", code: "07" } });
  assert.equal(remote.igst, 1801);
  assert.equal(remote.cgst, 0);
  assert.throws(() => gstSnapshot({ ...x, currency: "AED" }, g));
  assert.throws(() => gstSnapshot({ ...x, tax: 2000 }, g));
});
test("Phase 33 Tally receipt and refund use opposite ledger entries and XML escaping", () => {
  const cfg = {
    company: "A&B",
    parties: { 4: "Party <X>" },
    accounts: { Bank: "Test account" },
  };
  const r = {
    deal: 4,
    id: 2,
    method: "Bank",
    amount: 450050,
    created: Date.now(),
    reference: "A & B",
  };
  const xml = tallyVoucher(3, r, cfg);
  assert(xml.includes("Party &lt;X&gt;"));
  assert(xml.includes("A&amp;B"));
  assert.match(xml, /<VOUCHERTYPENAME>Receipt/);
  assert.match(
    tallyVoucher(3, { ...r, amount: -r.amount }, cfg),
    /<VOUCHERTYPENAME>Payment/,
  );
  const entries = [
    ...xml.matchAll(/<ALLLEDGERENTRIES.LIST>.*?<AMOUNT>(.*?)<\/AMOUNT>/g),
  ];
  assert.deepEqual(
    entries.map((x) => Number(x[1])),
    [-4500.5, 4500.5],
  );
  assert.throws(() => tallyVoucher(3, { ...r, deal: 8 }, cfg));
});
