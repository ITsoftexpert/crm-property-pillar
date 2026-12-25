import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { createHash, randomBytes } from "node:crypto";

export function platformPasskeys({ db, all, one, run, tx, now, check }) {
  db.exec(`CREATE TABLE IF NOT EXISTS platform_passkeys(id TEXT PRIMARY KEY,uid INTEGER NOT NULL REFERENCES users,public_key TEXT NOT NULL,counter INTEGER NOT NULL,transports TEXT NOT NULL,created INTEGER NOT NULL);`);
  const challenges = new Map(), grants = new Map(), rates = new Map();
  const list = uid => all("SELECT * FROM platform_passkeys WHERE uid=? ORDER BY created", uid);
  const digest = b => createHash("sha256").update(JSON.stringify(Object.keys(b).filter(k => !["otp", "passkeyProof"].includes(k)).sort().map(k => [k, b[k]]))).digest("hex");
  function prune() {
    for (const map of [challenges, grants, rates]) for (const [k, v] of map) if (v.until <= now()) map.delete(k);
  }
  function throttle(session) {
    prune();
    const rate = rates.get(session) || { count: 0, until: now() + 60000 };
    check(rate.count++ < 10 && rates.size < 500, "Wait a minute before trying Windows Hello again.", 429);
    rates.set(session, rate);
  }
  const state = uid => ({ hasPasskey: list(uid).length > 0 });
  function take(session, uid, type) {
    prune(); const c = challenges.get(session); challenges.delete(session);
    check(c && c.uid === uid && c.type === type, "Windows Hello request expired. Start again.", 400);
    return c;
  }
  function consume(session, uid, proof, intent) {
    prune(); const grant = grants.get(proof); grants.delete(proof);
    check(grant && grant.session === session && grant.uid === uid && grant.digest === digest(intent), "Verify this action with Windows Hello again.", 403);
  }
  async function options(session, u, b, origin, authorize) {
    throttle(session); authorize();
    check(/^http:\/\/localhost:\d+$/.test(origin), "Open Signup Delivery on localhost to use this laptop's Windows Hello.", 400);
    const keys = list(u.id);
    const enrolling = b.op === "enroll-options";
    if (enrolling) check(keys.length < 5, "This admin already has five passkeys.", 409);
    else check(keys.length, "Set up Windows Hello first.", 409);
    const opts = enrolling
      ? await generateRegistrationOptions({ rpName: "Pillar Platform Admin", rpID: "localhost", userName: u.email, supportedAlgorithmIDs: [-7, -257],
          userID: new Uint8Array(createHash("sha256").update("pillar-admin/" + u.id).digest()),
          attestationType: "none", timeout: 60000,
          authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
          excludeCredentials: keys.map(k => ({ id: k.id, transports: ["internal"] })) })
      : await generateAuthenticationOptions({ rpID: "localhost", userVerification: "required", timeout: 60000,
          allowCredentials: keys.map(k => ({ id: k.id, transports: ["internal"] })) });
    authorize();
    challenges.set(session, { uid: u.id, type: enrolling ? "enroll" : "verify", until: now() + 120000,
      challenge: opts.challenge, origin, digest: enrolling ? null : digest(b.intent), count: keys.length });
    return opts;
  }
  async function finish(session, u, b, authorize) {
    throttle(session); authorize();
    const enrolling = b.op === "enroll-finish", c = take(session, u.id, enrolling ? "enroll" : "verify");
    check(b.credential?.type === "public-key", "Windows Hello did not return a passkey.", 400);
    let result;
    try {
      if (enrolling) result = await verifyRegistrationResponse({ response: b.credential, expectedChallenge: c.challenge,
        expectedOrigin: c.origin, expectedRPID: "localhost", requireUserVerification: true });
      else {
        const k = one("SELECT * FROM platform_passkeys WHERE id=? AND uid=?", b.credential.id, u.id);
        check(k, "This passkey does not belong to your admin account.", 403);
        result = await verifyAuthenticationResponse({ response: b.credential, expectedChallenge: c.challenge,
          expectedOrigin: c.origin, expectedRPID: "localhost", requireUserVerification: true,
          credential: { id: k.id, publicKey: new Uint8Array(Buffer.from(k.public_key, "base64")), counter: k.counter, transports: ["internal"] } });
        if (result.verified) tx(() => {
          authorize();
          check(run("UPDATE platform_passkeys SET counter=? WHERE id=? AND uid=? AND counter=?", result.authenticationInfo.newCounter, k.id, u.id, k.counter).changes === 1,
            "Passkey changed. Verify again.", 409);
        });
      }
    } catch { check(false, "Windows Hello could not be verified. Start again.", 400); }
    check(result.verified, "Windows Hello verification failed.", 403);
    authorize();
    if (enrolling) {
      const k = result.registrationInfo.credential;
      tx(() => {
        check(list(u.id).length === c.count && !one("SELECT id FROM platform_passkeys WHERE id=?", k.id), "Passkeys changed. Start setup again.", 409);
        run("INSERT INTO platform_passkeys(id,uid,public_key,counter,transports,created) VALUES(?,?,?,?,?,?)", k.id, u.id, Buffer.from(k.publicKey).toString("base64"), k.counter, JSON.stringify(["internal"]), now());
      });
      return state(u.id);
    }
    const proof = randomBytes(32).toString("hex");
    grants.set(proof, { session, uid: u.id, digest: c.digest, until: now() + 60000 });
    return { proof };
  }
  return { state, options, finish, consume };
}
