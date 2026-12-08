import nodemailer from "nodemailer";

// Outgoing email over SMTP (a Hostinger mailbox works: smtp.hostinger.com,
// port 465). Not configured = emails are skipped and logged, nothing fails.
//
//   SMTP_HOST, SMTP_PORT (465 = TLS, 587 = STARTTLS), SMTP_USER, SMTP_PASS,
//   MAIL_FROM (e.g. "GenuineCRO <alerts@genuinecro.com>")

let transport = null;

export function isMailConfigured(env = process.env) {
  return Boolean(env.SMTP_HOST && env.MAIL_FROM);
}

function getTransport(env = process.env) {
  if (!transport) {
    const port = Number(env.SMTP_PORT ?? 465);
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

// For tests: swap in a fake { sendMail } transport (null resets).
export function setMailTransport(fake) {
  transport = fake;
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  if (!isMailConfigured()) return { sent: false, reason: "not_configured" };
  await getTransport().sendMail({ from: process.env.MAIL_FROM, to, subject, text, html, ...(replyTo ? { replyTo } : {}) });
  return { sent: true };
}
