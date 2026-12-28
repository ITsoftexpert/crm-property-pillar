import { request } from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const financeError = (message, status = 409, retry = false) =>
  Object.assign(Error(message), { status, financeSafe: true, retry });
export function publicURL(value) {
  let url;
  try { url = new URL(value); } catch { throw financeError("Enter an approved public HTTPS URL.", 400); }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.search ||
    isIP(url.hostname.replace(/[\[\]]/g, "")) || !url.hostname.includes(".") ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(url.hostname))
    throw financeError("Use a public HTTPS hostname without credentials, query, fragment or custom port.", 400);
  return url;
}
export function publicAddress(address) {
  if (isIP(address) === 4) {
    const [a,b] = address.split(".").map(Number);
    return a !== 0 && a !== 10 && a !== 127 && a < 224 && !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && [0,168].includes(b)) &&
      !(a === 100 && b >= 64 && b <= 127) && !(a === 198 && [18,19].includes(b));
  }
  // Global unicast only. Exclude IPv4 translations, documentation and tunnels.
  return isIP(address) === 6 && /^[23]/i.test(address) && !/^(?:2001:(?:db8|0:|10:|2:)|2002:)/i.test(address);
}
// DNS is resolved once, checked and pinned into the TLS request. Redirects are
// not followed, so a saved partner/relay URL cannot reach private services.
export async function publicRequest(value, options = {}) {
  const url = publicURL(String(value));
  let addresses, timer;
  try { addresses = await Promise.race([lookup(url.hostname, { all: true, verbatim: true }),
    new Promise((_,reject) => { timer = setTimeout(() => reject(Error("DNS timeout")),12000); })]); }
  catch { throw financeError("Relay DNS lookup failed.", 503, true); }
  finally { clearTimeout(timer); }
  if (!addresses.length || addresses.some(a => !publicAddress(a.address)))
    throw financeError("Relay hostname resolves to a restricted network.");
  const pinned = addresses[0];
  return new Promise((resolve, reject) => {
    const req = request(url, { method: options.method || "GET", headers: options.headers,
      servername: url.hostname, lookup: (_host, opts, callback) =>
        opts.all ? callback(null, [pinned]) : callback(null, pinned.address, pinned.family) }, response => {
      const chunks = []; let size = 0;
      response.on("data", chunk => { size += chunk.length; if (size > 2000000) req.destroy(); else chunks.push(chunk); });
      response.on("end", () => {
        try { resolve(new Response([204,205,304].includes(response.statusCode) ? null : Buffer.concat(chunks),
          { status: response.statusCode, headers: response.headers })); }
        catch { reject(financeError("Relay response could not be confirmed.",503,true)); }
      });
      response.on("error", () => reject(financeError("Relay response could not be confirmed.", 503, true)));
    });
    req.setTimeout(12000, () => req.destroy());
    req.on("error", () => reject(financeError("Relay request could not be confirmed.", 503, true)));
    if (options.body) req.write(options.body);
    req.end();
  });
}
export async function providerJSON(transport, url, options = {}) {
  let response;
  try { response = await transport(url, { ...options, redirect: "error", signal: AbortSignal.timeout(12000) }); }
  catch { throw financeError("Provider request could not be confirmed.", 503, true); }
  if (!response.ok) throw financeError([401,403].includes(response.status) ? "Setup required: provider access denied." :
    response.status === 429 ? "Provider rate limited. Retry later." : "Provider rejected the request.",
    503, response.status === 429 || response.status >= 500);
  let raw;
  try { raw = await response.text(); if (Buffer.byteLength(raw) > 2000000) throw Error(); return JSON.parse(raw); }
  catch { throw financeError("Provider response could not be confirmed.", 503, true); }
}
