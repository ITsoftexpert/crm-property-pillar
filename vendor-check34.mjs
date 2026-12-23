import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { paymentMode } from "./providers.js";
import { preflight } from "./preflight32.js";
export async function probes(b, v, c, transport = fetch) {
  if (paymentMode(b) !== "sandbox") throw Error("Sandbox only");
  const results = {};
  const get = async (url, headers, body) => {
    const r = await transport(url, {
      headers,
      body,
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw Error("Vendor request failed");
    return r;
  };
  async function run(name, config, fn) {
    if (!config) {
      results[name] = "missing";
      return;
    }
    try {
      results[name] = (await fn(config)) ? "verified" : "mismatch";
    } catch {
      results[name] = "failed";
    }
  }
  await run("Stripe", b.stripe, async (s) => {
    const r = await (
      await get("https://api.stripe.com/v1/balance", {
        authorization: "Bearer " + s.key,
      })
    ).json();
    return r.object === "balance" && r.livemode === false;
  });
  await run("Razorpay", b.razorpay, async (r) => {
    const res = await (
      await get("https://api.razorpay.com/v1/payments?count=1", {
        authorization:
          "Basic " + Buffer.from(r.id + ":" + r.key).toString("base64"),
      })
    ).json();
    return res.entity === "collection" && Array.isArray(res.items);
  });
  await run("WhatsApp number", c?.waToken, async (token) => {
    if (!/^v\d+\.\d+$/.test(c.version) || !/^\d+$/.test(c.waNumber))
      return false;
    const r = await (
      await get(
        "https://graph.facebook.com/" +
          c.version +
          "/" +
          c.waNumber +
          "?fields=id",
        { authorization: "Bearer " + token },
      )
    ).json();
    return r.id === c.waNumber;
  });
  await run("Zoho Books", v.zoho, async (z) => {
    if (
      !["in", "com", "eu"].includes(z.region) ||
      !/^\d+$/.test(z.organization) ||
      !z.refreshToken ||
      !z.clientId ||
      !z.clientSecret
    )
      return false;
    const auth = await (
      await get(
        "https://accounts.zoho." + z.region + "/oauth/v2/token",
        {},
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: z.refreshToken,
          client_id: z.clientId,
          client_secret: z.clientSecret,
        }),
      )
    ).json();
    if (!auth.access_token) return false;
    const res = await (
      await get(
        "https://www.zohoapis." + z.region + "/books/v3/organizations",
        { authorization: "Zoho-oauthtoken " + auth.access_token },
      )
    ).json();
    return (
      res.code === 0 &&
      res.organizations.some((x) => x.organization_id === z.organization)
    );
  });
  await run("Tally company", v.tally, async (t) => {
    const u = new URL(t.url);
    if (
      (u.origin !== "http://127.0.0.1:9000" && u.protocol !== "https:") ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !t.company
    )
      return false;
    const body =
      "<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>List of Companies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES></DESC></BODY></ENVELOPE>";
    const xml = await (
      await get(
        u.href,
        {
          "content-type": "text/xml;charset=utf-8",
          ...(t.token ? { authorization: "Bearer " + t.token } : {}),
        },
        body,
      )
    ).text();
    return [...xml.matchAll(/<COMPANY\b[^>]*?\sNAME="([^"]+)"/gi)].some(
      (x) => x[1].replaceAll("&amp;", "&") === t.company,
    );
  });
  return results;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const e = process.env,
      id = process.argv[2];
    if (e.CRM_ENV !== "staging" || !/^\d+$/.test(id)) throw Error();
    preflight();
    const read = (f) => (f ? JSON.parse(readFileSync(f, "utf8")) : {});
    const result = await probes(
      read(e.CRM_BILLING_FILE),
      read(e.CRM_VENDORS_FILE).workspaces?.[id] || {},
      read(".private/channels.json")[id],
    );
    console.log(JSON.stringify(result));
    if (Object.values(result).some((r) => r !== "verified"))
      process.exitCode = 1;
  } catch {
    console.error(
      "Requires staged preflight configuration and workspace ID. No credentials logged.",
    );
    process.exitCode = 2;
  }
}
