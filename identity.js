import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { TOTP, Secret } from "otpauth";
import QRCode from "qrcode";
const random = () => randomBytes(32).toString("hex");
const digest = (value) => createHash("sha256").update(value).digest("hex");
const totp = (secret, email) =>
  new TOTP({
    issuer: "Pillar CRM",
    label: email,
    secret: Secret.fromBase32(secret),
  });
export function identity({ db, run, one, check, now, key, google, origin }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS factors(uid INTEGER PRIMARY KEY REFERENCES users,sealed TEXT,step INTEGER);
 CREATE TABLE IF NOT EXISTS recovery(uid INTEGER REFERENCES users,proof TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS google_ids(subject TEXT PRIMARY KEY,uid INTEGER UNIQUE REFERENCES users);
 `);
  if (key && key.length !== 32) throw Error("MFA key must be 32 bytes");
  if (!key && one("SELECT uid FROM factors LIMIT 1"))
    throw Error("MFA key required");
  const pending = new Map(),
    oauth = new Map(),
    attempts = new Map();
  const factor = (id) => one("SELECT * FROM factors WHERE uid=?", id);
  const linked = (id) => !!one("SELECT uid FROM google_ids WHERE uid=?", id);
  function seal(uid, value) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(String(uid)));
    return Buffer.concat([
      iv,
      c.update(value),
      c.final(),
      c.getAuthTag(),
    ]).toString("base64");
  }
  function open(r) {
    const b = Buffer.from(r.sealed, "base64"),
      d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    d.setAAD(Buffer.from(String(r.uid)));
    d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString();
  }
  function throttle(id) {
    const recent = (attempts.get(id) || []).filter((x) => x > now() - 60000);
    check(recent.length < 8, "Wait a minute and retry.", 429);
    attempts.set(id, [...recent, now()]);
  }
  function verify(u, code) {
    const row = factor(u.id);
    if (!row) return;
    throttle(u.id);
    check(
      typeof code === "string",
      "Enter your authenticator or recovery code.",
      400,
    );
    if (/^[a-f0-9]{24}$/.test(code)) {
      check(
        run("DELETE FROM recovery WHERE uid=? AND proof=?", u.id, digest(code))
          .changes,
        "Invalid recovery code.",
        400,
      );
      return;
    }
    const offset = totp(open(row), u.email).validate({
      token: code,
      timestamp: now(),
      window: 1,
    });
    const step = Math.floor(now() / 30000) + offset;
    check(
      offset !== null &&
        run(
          "UPDATE factors SET step=? WHERE uid=? AND step<?",
          step,
          u.id,
          step,
        ).changes,
      "Invalid or previously used code. Wait for the next code.",
      400,
    );
  }
  function manage(u, h, b) {
    check(key, "MFA not configured.", 503);
    if (b.op === "begin") {
      check(!factor(u.id));
      const secret = new Secret({ size: 20 }).base32;
      pending.set(h, { secret, uid: u.id, until: now() + 600000 });
      return { secret, uri: totp(secret, u.email).toString() };
    }
    if (b.op === "confirm") {
      const p = pending.get(h);
      check(
        p && p.uid === u.id && p.until > now() && !factor(u.id),
        "Restart authenticator setup.",
        409,
      );
      throttle(u.id);
      check(
        typeof b.code === "string" &&
          totp(p.secret, u.email).validate({
            token: b.code,
            timestamp: now(),
            window: 0,
          }) === 0,
        "Incorrect authenticator code.",
        400,
      );
      pending.delete(h);
      run(
        "INSERT INTO factors VALUES(?,?,?)",
        u.id,
        seal(u.id, p.secret),
        Math.floor(now() / 30000),
      );
      const codes = Array.from({ length: 8 }, () =>
        randomBytes(12).toString("hex"),
      );
      for (const c of codes)
        run("INSERT INTO recovery VALUES(?,?)", u.id, digest(c));
      return { codes };
    }
    check(b.op === "disable" && factor(u.id));
    verify(u, b.code);
    run("DELETE FROM factors WHERE uid=?", u.id);
    run("DELETE FROM recovery WHERE uid=?", u.id);
    return {};
  }
  function prune() {
    for (const map of [pending, oauth])
      for (const [k, v] of map) if (v.until <= now()) map.delete(k);
    for (const [k, v] of attempts)
      if (v.at(-1) <= now() - 60000) attempts.delete(k);
  }
  function start(link) {
    prune();
    const base = typeof origin === "function" ? origin() : origin;
    check(google && base, "Google login is not configured.", 503);
    const redirect = base + "/oauth/google";
    const client = new OAuth2Client(google.clientId, google.clientSecret, redirect);
    check(oauth.size < 500, "Try later.", 429);
    const state = random(),
      nonce = random(),
      verifier = random(),
      cookie = random();
    oauth.set(cookie, { state, nonce, verifier, link, redirect, until: now() + 300000 });
    return {
      cookie,
      url: client.generateAuthUrl({
        scope: ["openid", "email"],
        state,
        nonce,
        prompt: "select_account",
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      }),
    };
  }
  async function callback(cookie, params) {
    const record = oauth.get(cookie);
    check(
      record?.state &&
        record.until > now() &&
        record.state === params.get("state") &&
        params.get("code"),
      "Invalid or expired Google request.",
      400,
    );
    oauth.delete(cookie);
    let claims;
    try {
      if (google.testExchange) claims = await google.testExchange(record);
      else {
        const client = new OAuth2Client(google.clientId, google.clientSecret, record.redirect);
        const { tokens } = await client.getToken({
          code: params.get("code"),
          codeVerifier: record.verifier,
        });
        const ticket = await client.verifyIdToken({
          idToken: tokens.id_token,
          audience: google.clientId,
        });
        claims = ticket.getPayload();
      }
    } catch {
      check(false, "Google verification failed.", 400);
    }
    check(
      claims?.nonce === record.nonce &&
        claims.email_verified === true &&
        typeof claims.sub === "string" &&
        claims.sub &&
        typeof claims.email === "string",
      "Google identity could not be verified.",
      400,
    );
    const next = random();
    oauth.set(next, {
      sub: claims.sub,
      email: claims.email.toLowerCase(),
      link: record.link,
      until: now() + 180000,
    });
    return next;
  }
  function ticket(cookie) {
    const r = oauth.get(cookie);
    check(r?.sub && r.until > now(), "Restart Google login.", 400);
    const uid = one("SELECT uid FROM google_ids WHERE subject=?", r.sub)?.uid;
    return { ...r, uid };
  }
  function link(cookie, user, session) {
    const r = ticket(cookie);
    check(
      !r.uid &&
        !linked(user.id) &&
        r.email === user.email &&
        r.link === session,
      "Use the same email and start linking from Security.",
      409,
    );
    run("INSERT INTO google_ids VALUES(?,?)", r.sub, user.id);
    oauth.delete(cookie);
  }
  return {
    factor,
    verify,
    manage,
    linked,
    prune,
    start,
    callback,
    ticket,
    link,
    consume: (c) => oauth.delete(c),
    qr: (uri) => QRCode.toDataURL(uri, { width: 210, margin: 2 }),
  };
}
