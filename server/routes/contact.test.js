import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createContactRouter, validateContact } from "./contact.js";
import { TurnstileUnavailableError } from "../lib/turnstile.js";

const send = vi.fn();
const verifyHuman = vi.fn();
const VALID = { name: "Jane Doe", email: "jane@example.com", subject: "billing", message: "Please help.", website: "" };

function post(body, env = { CONTACT_EMAIL: "support@genuinecro.test", TURNSTILE_SECRET_KEY: "secret" }) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api/contact", createContactRouter({ send, verifyHuman, env }));
  return request(app).post("/api/contact").set("X-Forwarded-For", "5.6.7.8").send(body);
}

describe("POST /api/contact", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ sent: true });
    verifyHuman.mockReset();
    verifyHuman.mockResolvedValue({ ok: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("emails the message to our inbox with Reply-To set to the sender", async () => {
    const res = await post(VALID);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(send).toHaveBeenCalledWith({
      to: "support@genuinecro.test",
      replyTo: { name: "Jane Doe", address: "jane@example.com" },
      subject: "[GenuineCRO contact] Billing and subscription: Jane Doe",
      text: "From: Jane Doe <jane@example.com>\nTopic: Billing and subscription\n\nPlease help.\n",
    });
  });

  it("quietly drops a bot that filled the hidden field", async () => {
    const res = await post({ ...VALID, website: "http://spam.example" });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it("can't be used to add email headers through the name", async () => {
    await post({ ...VALID, name: "Jane\r\nBcc: victim@example.com" });
    const { subject, replyTo } = send.mock.calls[0][0];
    expect(subject).not.toMatch(/[\r\n]/);
    expect(replyTo.name).toBe("Jane Bcc: victim@example.com");
  });

  it.each([
    [{ ...VALID, name: "" }, "Please fill in all fields."],
    [{ ...VALID, email: "not-an-email" }, "Enter a valid email address."],
    [{ ...VALID, email: "a@b.com\r\nBcc: x@y.z" }, "Enter a valid email address."],
    [{ ...VALID, subject: "anything" }, "Choose a topic."],
    [{ ...VALID, message: "x".repeat(5001) }, "Keep your message under 5000 characters."],
  ])("rejects bad input %#", async (body, error) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
    expect(send).not.toHaveBeenCalled();
  });

  it("says the form is unavailable when CONTACT_EMAIL isn't set, instead of losing the message silently", async () => {
    const res = await post(VALID, {});
    expect(res.status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });

  it("says the form is unavailable when outgoing email isn't configured", async () => {
    send.mockResolvedValue({ sent: false, reason: "not_configured" });
    const res = await post(VALID);
    expect(res.status).toBe(503);
  });

  it("asks for a retry when the mail server fails, without leaking details", async () => {
    send.mockRejectedValue(new Error("535 Authentication failed for smtp.hostinger.com"));
    const res = await post(VALID);
    expect(res.status).toBe(502);
    expect(res.body.error).not.toMatch(/smtp|535/i);
  });
});

describe("POST /api/contact with Turnstile", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ sent: true });
    verifyHuman.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("checks the visitor's Turnstile token (with their IP) before sending", async () => {
    verifyHuman.mockResolvedValue({ ok: true });
    await post({ ...VALID, turnstileToken: "tok" });
    expect(verifyHuman).toHaveBeenCalledWith("tok", "5.6.7.8", { secret: "secret" });
    expect(send).toHaveBeenCalled();
  });

  it("refuses when the check fails", async () => {
    verifyHuman.mockResolvedValue({ ok: false, codes: ["invalid-input-response"] });
    const res = await post({ ...VALID, turnstileToken: "bad" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("turnstile_failed");
    expect(send).not.toHaveBeenCalled();
  });

  it("asks for a retry when Cloudflare can't be reached, and sends nothing", async () => {
    verifyHuman.mockRejectedValue(new TurnstileUnavailableError("down"));
    const res = await post({ ...VALID, turnstileToken: "tok" });
    expect(res.status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });

  it("doesn't spend the token on input that fails validation", async () => {
    await post({ ...VALID, email: "nope", turnstileToken: "tok" });
    expect(verifyHuman).not.toHaveBeenCalled();
  });

  it("doesn't check bots caught by the hidden field", async () => {
    await post({ ...VALID, website: "spam", turnstileToken: "tok" });
    expect(verifyHuman).not.toHaveBeenCalled();
  });

  it("uses the real verifier by default, skipped when no secret is set", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/contact", createContactRouter({ send, env: { CONTACT_EMAIL: "support@genuinecro.test" } }));
    const res = await request(app).post("/api/contact").send(VALID);
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalled();
  });
});

describe("validateContact", () => {
  it("trims fields and keeps line breaks in the message", () => {
    expect(validateContact({ ...VALID, name: "  Jane  ", message: " line 1\nline 2 " })).toMatchObject({
      name: "Jane",
      message: "line 1\nline 2",
    });
  });
});
