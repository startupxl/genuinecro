import express from "express";
import { sendMail } from "../lib/mailer.js";
import { verifyTurnstile, TurnstileUnavailableError } from "../lib/turnstile.js";
import { reportServerError } from "../lib/errorTracking.js";

// The Contact Us form. Messages are emailed straight to our own inbox over
// SMTP (server/lib/mailer.js), so no third-party form service keeps a copy.
// Spam protection: a per-IP cap (server/app.js), a hidden "website" field
// that people never see but form-filling bots do, and Cloudflare Turnstile
// (when TURNSTILE_SECRET_KEY is set).

export const TOPICS = {
  general: "General inquiry",
  billing: "Billing and subscription",
  technical: "Technical support",
  feature: "Feature request",
  bug: "Bug report",
};

const LIMITS = { name: 100, email: 254, message: 5000 };
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

// Header values must be one line: a CR/LF in a name could otherwise add headers.
const oneLine = (value) => String(value).replace(/[\r\n\t]+/g, " ").trim();

export function validateContact(body) {
  const name = oneLine(body?.name ?? "");
  const email = oneLine(body?.email ?? "");
  const topic = String(body?.subject ?? "");
  const message = String(body?.message ?? "").trim();
  if (!name || !email || !topic || !message) return { error: "Please fill in all fields." };
  if (name.length > LIMITS.name) return { error: "That name is too long." };
  if (email.length > LIMITS.email || !EMAIL.test(email)) return { error: "Enter a valid email address." };
  if (!Object.hasOwn(TOPICS, topic)) return { error: "Choose a topic." };
  if (message.length > LIMITS.message) return { error: `Keep your message under ${LIMITS.message} characters.` };
  return { name, email, topic, message };
}

export function createContactRouter({ send = sendMail, verifyHuman = verifyTurnstile, env = process.env } = {}) {
  const router = express.Router();

  router.post("/", async (req, res) => {
    // Bots fill every field; pretend it worked so they don't adapt.
    if (req.body?.website) return res.json({ success: true });

    const input = validateContact(req.body);
    if (input.error) return res.status(400).json({ success: false, error: input.error });

    try {
      const check = await verifyHuman(req.body?.turnstileToken, req.ip, { secret: env.TURNSTILE_SECRET_KEY });
      if (!check.ok) {
        return res.status(400).json({ success: false, code: "turnstile_failed", error: "Please complete the security check and try again." });
      }
    } catch (err) {
      if (!(err instanceof TurnstileUnavailableError)) throw err;
      console.error("Contact form:", err.message);
      return res.status(503).json({ success: false, error: "We couldn't run the security check. Please try again in a few minutes." });
    }

    const to = env.CONTACT_EMAIL;
    if (!to) {
      console.error("Contact form message dropped: CONTACT_EMAIL is not set.");
      reportServerError(new Error("Contact form unavailable: CONTACT_EMAIL is not set"), req);
      return res.status(503).json({ success: false, error: "The contact form is unavailable right now. Please try again later." });
    }

    const label = TOPICS[input.topic];
    try {
      const result = await send({
        to,
        replyTo: { name: input.name, address: input.email },
        subject: `[GenuineCRO contact] ${label}: ${input.name}`,
        text: `From: ${input.name} <${input.email}>\nTopic: ${label}\n\n${input.message}\n`,
      });
      if (!result?.sent) {
        console.error("Contact form message dropped: outgoing email is not configured (SMTP_HOST / MAIL_FROM).");
        reportServerError(new Error("Contact form unavailable: SMTP_HOST / MAIL_FROM not set"), req);
        return res.status(503).json({ success: false, error: "The contact form is unavailable right now. Please try again later." });
      }
      res.json({ success: true });
    } catch (err) {
      console.error("Contact form email failed:", err);
      reportServerError(err, req);
      res.status(502).json({ success: false, error: "Couldn't send your message. Please try again in a few minutes." });
    }
  });

  return router;
}

export default createContactRouter();
