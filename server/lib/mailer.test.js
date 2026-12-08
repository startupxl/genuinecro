import { describe, it, expect, vi, afterEach } from "vitest";
import { sendMail, setMailTransport } from "./mailer.js";

describe("sendMail", () => {
  afterEach(() => {
    setMailTransport(null);
    vi.unstubAllEnvs();
  });

  it("passes Reply-To through only when given", async () => {
    vi.stubEnv("SMTP_HOST", "smtp.test");
    vi.stubEnv("MAIL_FROM", "GenuineCRO <alerts@genuinecro.test>");
    const fake = { sendMail: vi.fn().mockResolvedValue({}) };
    setMailTransport(fake);

    await sendMail({ to: "a@x.test", subject: "s", text: "t", replyTo: "b@x.test" });
    await sendMail({ to: "a@x.test", subject: "s", text: "t" });

    expect(fake.sendMail.mock.calls[0][0]).toMatchObject({ from: "GenuineCRO <alerts@genuinecro.test>", replyTo: "b@x.test" });
    expect(fake.sendMail.mock.calls[1][0]).not.toHaveProperty("replyTo");
  });

  it("does nothing when outgoing email isn't configured", async () => {
    vi.stubEnv("SMTP_HOST", "");
    await expect(sendMail({ to: "a@x.test", subject: "s", text: "t" })).resolves.toEqual({ sent: false, reason: "not_configured" });
  });
});
