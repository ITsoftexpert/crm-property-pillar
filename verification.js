import { writeFileSync } from "node:fs";
import { gmailSignup } from "./gmail-signup.js";
import {
  randomInt,
  randomBytes,
  createHash,
  timingSafeEqual,
} from "node:crypto";

const fingerprint = (value) => createHash("sha256").update(value).digest();
export function verification(send, now, check) {
  const pending = new Map();
  return async function verify(action, email, body) {
    const account = action + "|" + email;
    for (const [id, item] of pending)
      if (item.until <= now()) pending.delete(id);
    const current = pending.get(account);
    if (body.challenge || body.code) {
      check(
        current &&
          current.id === body.challenge &&
          typeof body.code === "string" &&
          /^\d{8}$/.test(body.code),
        "Invalid or expired code. Restart sign-in if needed.",
        400,
      );
      current.left--;
      if (!current.left) pending.delete(account);
      check(
        timingSafeEqual(current.hash, fingerprint(current.id + body.code)),
        "Incorrect code. Try again or restart.",
        400,
      );
      pending.delete(account);
      return null;
    }
    check(
      !current || now() - current.sent >= 60000,
      "Wait one minute before requesting a new code.",
      429,
    );
    check(pending.size < 500, "Verification busy. Try later.", 429);
    const id = randomBytes(24).toString("hex");
    const code = randomInt(0, 100000000).toString().padStart(8, "0");
    const item = {
      id,
      hash: fingerprint(id + code),
      until: now() + 300000,
      sent: now(),
      left: 5,
    };
    pending.set(account, item);
    try {
      await send(email, code);
    } catch {
      if (pending.get(account) === item) pending.delete(account);
      check(false, "Verification unavailable. Please try later.", 503);
    }
    return { challenge: id };
  };
}
export function emailSender(config, transport = fetch) {
  if (config?.provider === "gmail") return gmailSignup(config.gmail).email;
  const { key, from } = config;
  if (!key || !from) throw Error("Missing platform email settings");
  return async (email, code) => {
    const result = await transport("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "Pillar verification code",
        text:
          "Your Pillar code is " +
          code +
          ". It expires in five minutes. Never share this code.",
      }),
    });
    if (!result.ok || !(await result.json()).id)
      throw Error("Verification was not accepted");
  };
}

// Platform credentials are independent of any workspace marketing sender.
export function platformDelivery(config, transport = fetch, emailAdapter = null) {
  emailAdapter ||= config.provider === "gmail" ? gmailSignup(config.gmail) : null;
  const { key, from, whatsapp: w } = config;
  if (
    (!emailAdapter && (!key || !from)) ||
    !w?.token ||
    !/^\d+$/.test(w.numberId) ||
    !/^v\d+\.\d+$/.test(w.version) ||
    !/^[a-z0-9_]+$/.test(w.template || "") ||
    !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(w.language || "")
  )
    throw Error("Check CRM_EMAIL_FILE whatsapp authentication settings");
  if (
    w.testOnly &&
    (!Array.isArray(w.allowedPhones) || !w.allowedPhones.length)
  )
    throw Error("Test recipient allowlist required");
  return {
    email: emailAdapter ? emailAdapter.email : emailSender(config, transport),
    async whatsapp(phone, code) {
      if (w.testOnly && !w.allowedPhones?.includes(phone))
        throw Error("Test destination not allowed");
      const parameters = [{ type: "text", text: code }];
      const r = await transport(
        "https://graph.facebook.com/" +
          w.version +
          "/" +
          w.numberId +
          "/messages",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + w.token,
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: phone.slice(1),
            type: "template",
            template: {
              name: w.template,
              language: { code: w.language },
              components: [
                { type: "body", parameters },
                { type: "button", sub_type: "url", index: "0", parameters },
              ],
            },
          }),
        },
      );
      const result = r.ok && (await r.json());
      if (
        !result?.messages?.[0]?.id ||
        result.messages[0].message_status === "rejected"
      )
        throw Error("WhatsApp not accepted");
    },
    welcome: emailAdapter ? emailAdapter.welcome : async function(email, subject, text, ref) {
      const r = await transport("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
          "Idempotency-Key": "signup/" + ref,
        },
        body: JSON.stringify({ from, to: [email], subject, text }),
      });
      if (!r.ok || !(await r.json()).id) throw Error("Welcome not accepted");
    },
  };
}

export function registration({ send, now, check, run, one, product, origin }) {
  const pending = new Map(),
    rates = new Map();
  const preview = !!send.preview;
  check(!preview || !origin, "Local preview cannot verify hosted accounts.");
  for (const k of ["email", "whatsapp", "welcome"])
    if (typeof send[k] !== "function")
      throw Error("Incomplete signup delivery");
  const minute = 60000;
  function sweep() {
    const t = now();
    for (const [key, p] of pending) if (p.until <= t) pending.delete(key);
    for (const [key, times] of rates)
      if (times.at(-1) <= t - 3600000) rates.delete(key);
  }
  async function issue(email, binding, phone, channel, old) {
    const t = now(),
      dest = channel === "email" ? email : phone;
    const key = channel + ":" + dest;
    const times = (rates.get(key) || []).filter((x) => x > t - 3600000);
    check(
      !times.length || times.at(-1) <= t - minute,
      "Wait one minute before requesting a new code.",
      429,
    );
    check(
      times.length < 5 && rates.size < 3000 && (old || pending.size < 500),
      "Verification limit reached. Try later.",
      429,
    );
    rates.set(key, [...times, t]);
    const id = randomBytes(24).toString("hex"),
      code = randomInt(100000000).toString().padStart(8, "0");
    const item = {
      id,
      binding,
      channel,
      until: t + 5 * minute,
      hash: fingerprint(id + code),
      left: 5,
      busy: true,
    };
    pending.set(email, item);
    try {
      await send[channel](dest, code);
    } catch {
      if (pending.get(email) === item) {
        if (old && old.until > now() && old.left > 0) pending.set(email, old);
        else pending.delete(email);
      }
      check(
        false,
        (channel === "email" ? "Email" : "WhatsApp") +
          " code could not be sent. Wait one minute and try again.",
        503,
      );
    }
    item.busy = false;
    return { challenge: id, channel, expires: 300 };
  }
  async function verify(email, b, google) {
    sweep();
    const phone =
      typeof b.phone === "string" ? b.phone.replace(/[ ()-]/g, "") : "";
    check(
      /^\+[1-9]\d{7,14}$/.test(phone) &&
        (!phone.startsWith("+91") || /^\+91[6-9]\d{9}$/.test(phone)),
      "Enter your WhatsApp number with country code, for example +91 followed by 10 digits.",
      400,
    );
    const binding = fingerprint(
      JSON.stringify([
        email,
        phone,
        b.company,
        b.invite,
        b.trial === true,
        b.password,
        google?.sub,
      ]),
    );
    const old = pending.get(email);
    check(!old?.busy, "Verification in progress.", 429);
    if (!b.challenge && !b.code && !b.resend) {
      return issue(email, binding, phone, google ? "whatsapp" : "email", old);
    }
    check(
      old && old.id === b.challenge && timingSafeEqual(binding, old.binding),
      "Code expired or registration changed. Restart registration.",
      400,
    );
    if (b.resend === true)
      return issue(email, binding, phone, old.channel, old);
    if (
      typeof b.code !== "string" ||
      !/^\d{8}$/.test(b.code) ||
      !timingSafeEqual(old.hash, fingerprint(old.id + b.code))
    ) {
      if (--old.left === 0) pending.delete(email);
      check(
        false,
        old.left
          ? "Incorrect code. Try again."
          : "Too many incorrect codes. Restart registration.",
        400,
      );
    }
    if (old.channel === "email")
      return issue(email, binding, phone, "whatsapp", old);
    pending.delete(email);
    return { phone };
  }
  function record(uid, phone) {
    check(
      !one("SELECT uid FROM signup_contacts WHERE phone=?", phone),
      "This WhatsApp number is already linked. Sign in or contact support.",
      409,
    );
    run(
      "INSERT INTO signup_contacts(uid,phone,verified,mode,ref,tries,due,status) VALUES(?,?,?,?,?,0,?,?)",
      uid,
      phone,
      now(),
      preview ? "preview" : "live",
      randomBytes(20).toString("hex"),
      now(),
      "pending",
    );
  }
  let sending = false;
  async function flush() {
    sweep();
    if (sending) return;
    sending = true;
    try {
      for (let i = 0; i < 10; i++) {
        const row = one(
          "SELECT c.*,u.email FROM signup_contacts c JOIN users u ON u.id=c.uid WHERE c.mode=? AND c.status='pending' AND c.due<=? ORDER BY c.due LIMIT 1",
          preview ? "preview" : "live",
          now(),
        );
        if (!row) return;
        const attempt = row.tries + 1;
        run(
          "UPDATE signup_contacts SET tries=?,due=? WHERE uid=?",
          attempt,
          now() + minute * 2 ** Math.min(attempt - 1, 6),
          row.uid,
        );
        let status = "accepted";
        try {
          if (row.tries && now() - row.verified >= 23 * 3600000)
            throw Error("Retry window elapsed");
          await send.welcome(
            row.email,
            "Welcome to " + product,
            "Welcome to " +
              product +
              "!\n\nYour account is ready. " +
              (preview
                ? "This is a local simulation."
                : "Your email and WhatsApp number have been verified.") +
              "\n\nOpen your workspace and select Help Centre for step-by-step guides." +
              (origin ? "\n" + origin + "/#help" : "") +
              "\n\nNever share a verification code. If you did not sign up, contact your platform administrator.",
            row.ref,
          );
        } catch (error) {
          status = error?.deliveryUncertain ? "uncertain" :
            attempt >= 6 || now() - row.verified >= 23 * 3600000
              ? "failed"
              : "pending";
        }
        run("UPDATE signup_contacts SET status=? WHERE uid=?", status, row.uid);
      }
    } finally {
      sending = false;
    }
  }
  return { verify, record, flush };
}

// Loopback-only simulator. Nothing is returned in API responses or sent to vendors.
export function previewDelivery(file) {
  let revision = 0;
  function write(text, expires = false) {
    const seq = ++revision;
    writeFileSync(file, "LOCAL TEST ONLY • No message sent\n" + text + "\n", {
      mode: 0o600,
    });
    if (expires)
      setTimeout(() => {
        if (seq === revision)
          try {
            write("Code expired.");
          } catch {}
      }, 300000).unref();
  }
  write("Start a test registration to see the latest message here.");
  return {
    preview: true,
    email: async (_, code) => write("Email test code · 5 min\n" + code, true),
    whatsapp: async (_, code) =>
      write("WhatsApp test code · 5 min\n" + code, true),
    welcome: async (_, subject, text) => write(subject + "\n" + text),
  };
}
