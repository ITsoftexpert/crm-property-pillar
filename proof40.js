import { createHash, createHmac, timingSafeEqual } from "node:crypto";
export const digest40 = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export function proof40(key, workspace, event, data, receipt) {
  return createHmac("sha256", key)
    .update(
      JSON.stringify([
        "verified-purge-v1",
        workspace,
        event,
        data.provider,
        data.lead,
        data.caseId,
        receipt,
      ]),
    )
    .digest("hex");
}
export function equal40(a, b) {
  return (
    typeof a === "string" &&
    /^[0-9a-f]{64}$/.test(a) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
