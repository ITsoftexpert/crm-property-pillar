// Mount these handlers on the authenticated property website backend. The
// website must supply its real session/CSRF and server-side identity mappings.
import { portal } from "./portal38.mjs";
import { createHmac, timingSafeEqual } from "node:crypto";
const signature3 = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");
const equal3 = (a,b) => typeof a === "string" && typeof b === "string" && !!b &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));

export function partnerWebsite({ origin, verifiedSession, resolveWorkspace, connectionFor,
  transport = fetch, now = Date.now }) {
  const exchange = portal({ origin, verifiedSession, resolveWorkspace, transport, now });
  async function connection(request) {
    if (request.method !== "POST" || typeof request.rawBody !== "string" || Buffer.byteLength(request.rawBody) > 50000)
      throw Error("Signed connection request required");
    let body; try { body = JSON.parse(request.rawBody); } catch { throw Error("Invalid request"); }
    if (!Number.isSafeInteger(body.workspace) || body.workspace <= 0 || body.provider !== "ThePropertyPillar" ||
      body.operation !== "connection-test" || typeof body.event !== "string" || !/^[a-f0-9-]{36}$/.test(body.event)) throw Error("Invalid connection request");
    const config = await connectionFor(body.workspace), time = request.headers?.["x-pillar-time"];
    if (!config || config.workspace !== body.workspace || typeof config.secret !== "string" || config.secret.length < 32 ||
      !/^\d{13}$/.test(time || "") || Math.abs(now() - Number(time)) > 300000 ||
      !equal3(request.headers["x-pillar-signature"], signature3(config.secret, time + "\n/api/pillar/connection\n" + request.rawBody)))
      throw Error("Connection verification failed");
    return { event: body.event, workspace: body.workspace, status: "accepted",
      proof: signature3(config.secret, "connection-response\n" + body.workspace + "\n" + body.event) };
  }
  return { exchange, connection };
}
