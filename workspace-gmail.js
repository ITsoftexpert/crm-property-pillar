import { gmailTransport } from "./gmail-signup.js";
import { createHash } from "node:crypto";

// Reuse the fixed Gmail TLS transport; workspace credentials remain tenant-scoped.
export async function workspaceGmail(message) {
  try {
    const smtp = gmailTransport({ address: message.from, appPassword: message.key });
    if (message.canSend && !message.canSend()) return { status: "Suppressed" };
    const result = await smtp.sendMail({
      from: message.from, to: message.to, envelope: { from: message.from, to: [message.to] },
      subject: message.subject, text: message.text,
      messageId: "<pillar-workspace-" + createHash("sha256").update(message.idempotencyKey).digest("hex") + "@gmail.com>",
      ...(message.attachment ? { attachments: [{ filename: message.attachment.name,
        content: message.attachment.download, encoding: "base64", contentType: "application/pdf" }] } : {}),
    });
    return result.accepted?.some(to => to.toLowerCase() === message.to.toLowerCase()) && !result.rejected?.length
      ? { status: "Accepted" }
      : { status: "Review", message: "Delivery uncertain. Check the inbox before trying again." };
  } catch (error) {
    if (error.code === "EAUTH") return { status: "Failed", field: "appPassword", message: "Gmail rejected the credentials. Check your Gmail address and Google App Password." };
    if (Number(error.responseCode) >= 500 && Number(error.responseCode) < 600)
      return { status: "Failed", field: "action", message: "Gmail rejected the email. Check your account's sending permissions and recipient inbox." };
    return { status: "Review", message: "Delivery uncertain. Check the inbox before trying again." };
  }
}
