import nodemailer from "nodemailer";
import { createHash } from "node:crypto";

// No owner-controlled SMTP hosts, ports, TLS flags or sender overrides.
export function gmailTransport(config) {
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i.test(config?.address || "") ||
      !/^[a-z0-9]{16}$/i.test(config?.appPassword || ""))
    throw Error("Check Gmail address and Google App Password");
  return nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: config.address, pass: config.appPassword },
    tls: { rejectUnauthorized: true, servername: "smtp.gmail.com", minVersion: "TLSv1.2" },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false,
  });
}
export function gmailSignup(config) {
  const smtp = gmailTransport(config);
  async function send(to, subject, text, ref) {
    try {
      const result = await smtp.sendMail({
        from: config.address, to, subject, text,
        envelope: { from: config.address, to: [to] },
        ...(ref ? { messageId: "<pillar-" + createHash("sha256").update(ref).digest("hex") + "@gmail.com>" } : {}),
      });
      if (!result.accepted?.some(address => address.toLowerCase() === to.toLowerCase()) || result.rejected?.length)
        throw Error("Recipient not accepted");
    } catch (error) {
      // Never expose SMTP dialogues, provider responses, credentials or recipients.
      const definite = error.code === "EAUTH" || (Number(error.responseCode) >= 500 && Number(error.responseCode) < 600);
      throw Object.assign(Error(definite ? "Gmail rejected the email. Check your Gmail address, App Password and Google account settings." : "Delivery uncertain. Check the inbox before requesting another email."), { status: 502, deliveryUncertain: !definite });
    }
  }
  return {
    email: (to, code) => send(to, "Pillar verification code", "Your Pillar code is " + code + ". It expires in five minutes. Never share this code."),
    welcome: (to, subject, text, ref) => send(to, subject, text, "welcome/" + ref),
    test: (to, ref) => send(to, "Pillar platform email test", "This is a test of your platform signup email sender. Provider acceptance and inbox delivery are separate.", "test/" + ref),
  };
}
