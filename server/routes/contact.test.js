import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createContactRouter, validateContact } from "./contact.js";

const send = vi.fn();
const VALID = { name: "Jane Doe", email: "jane@example.com", subject: "billing", message: "Please help.", website: "" };

function post(body, env = { CONTACT_EMAIL: "support@genuinecro.test" }) {
  const app = express();
  app.use(express.json());
  app.use("/api/contact", createContactRouter({ send, env }));
  return request(app).post("/api/contact").send(body);
}

describe("POST /api/contact", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ sent: true });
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

describe("validateContact", () => {
  it("trims fields and keeps line breaks in the message", () => {
    expect(validateContact({ ...VALID, name: "  Jane  ", message: " line 1\nline 2 " })).toMatchObject({
      name: "Jane",
      message: "line 1\nline 2",
    });
  });
});
