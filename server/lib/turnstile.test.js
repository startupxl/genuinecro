import { describe, it, expect, vi, beforeEach } from "vitest";
import { verifyTurnstile, TurnstileUnavailableError } from "./turnstile.js";

const fetchMock = vi.fn();
global.fetch = fetchMock;
const reply = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("verifyTurnstile", () => {
  beforeEach(() => fetchMock.mockReset());

  it("asks Cloudflare with the secret, the token and the visitor's IP", async () => {
    fetchMock.mockResolvedValue(reply(200, { success: true }));

    await expect(verifyTurnstile("tok", "1.2.3.4", { secret: "s" })).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init.method).toBe("POST");
    expect(Object.fromEntries(init.body)).toEqual({ secret: "s", response: "tok", remoteip: "1.2.3.4" });
  });

  it("rejects a token Cloudflare says is bad", async () => {
    fetchMock.mockResolvedValue(reply(200, { success: false, "error-codes": ["timeout-or-duplicate"] }));
    await expect(verifyTurnstile("tok", null, { secret: "s" })).resolves.toEqual({ ok: false, codes: ["timeout-or-duplicate"] });
  });

  it.each([undefined, "", 42, "x".repeat(2049)])("rejects a missing or malformed token (%#) without calling Cloudflare", async (token) => {
    await expect(verifyTurnstile(token, null, { secret: "s" })).resolves.toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is skipped when no secret is configured", async () => {
    await expect(verifyTurnstile(undefined, null, { secret: "" })).resolves.toEqual({ ok: true, skipped: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws TurnstileUnavailableError when Cloudflare can't be reached or errors", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(verifyTurnstile("tok", null, { secret: "s" })).rejects.toBeInstanceOf(TurnstileUnavailableError);
    fetchMock.mockResolvedValueOnce(reply(500));
    await expect(verifyTurnstile("tok", null, { secret: "s" })).rejects.toBeInstanceOf(TurnstileUnavailableError);
  });
});
