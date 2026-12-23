// Mount on the portal backend after session authentication and CSRF validation.
import { createHmac, randomUUID } from "node:crypto";
export function portal({
  origin,
  resolveWorkspace,
  verifiedSession,
  transport = fetch,
  now = Date.now,
}) {
  if (!origin.startsWith("https://") || new URL(origin).origin !== origin)
    throw Error("Canonical CRM HTTPS origin required");
  return async function exchange(request) {
    const session = await verifiedSession(request);
    const { intent, code, consent } = request.body || {};
    if (
      request.method !== "POST" ||
      session?.verified !== true ||
      session.csrfValid !== true ||
      !session.subject ||
      !["link", "login"].includes(intent)
    )
      throw Error("Verified portal session required");
    const account = await resolveWorkspace(session.subject);
    if (
      !Number.isSafeInteger(account?.workspace) ||
      account.workspace <= 0 ||
      typeof account.secret !== "string" ||
      account.secret.length < 32
    )
      throw Error("Workspace unavailable");
    if (intent === "link" && (!code || consent !== true))
      throw Error("Explicit link consent required");
    const path = "/bridge/" + account.workspace + "/pillar",
      t = String(now());
    const body = JSON.stringify({
      subject: session.subject,
      verified: true,
      event: randomUUID(),
      ...(intent === "link"
        ? { code, campaign: account.campaign || "portal" }
        : { op: "sso" }),
    });
    const r = await transport(origin + path, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        "content-type": "application/json",
        "x-pillar-time": t,
        "x-pillar-signature": createHmac("sha256", account.secret)
          .update(t + "\n" + path + "\n" + body)
          .digest("hex"),
      },
      body,
    });
    if (!r.ok) throw Error("CRM rejected exchange");
    const data = await r.json();
    if (intent === "link" && data.accepted) return { linked: true };
    if (
      intent === "login" &&
      typeof data.grant === "string" &&
      data.grant.startsWith(account.workspace + ".")
    )
      return { grant: data.grant, expiresIn: 60 };
    throw Error("Incomplete response");
  };
}
