import { describe, it, expect, vi, beforeEach } from "vitest";
import { deleteAccountData } from "./account";

const fetchMock = vi.fn();
global.fetch = fetchMock as unknown as typeof fetch;
const user = { getIdToken: async () => "tok" };

describe("deleteAccountData", () => {
  beforeEach(() => fetchMock.mockReset());

  it("sends an authenticated DELETE with the typed confirmation", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, deleted: {}, screenshotsDeleted: 0, subscriptionCancelled: false }) });

    await deleteAccountData(user);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/account");
    expect(init.method).toBe("DELETE");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body)).toEqual({ confirm: "DELETE" });
  });

  it("throws the server's message", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "We couldn't cancel your PayPal subscription" }) });
    await expect(deleteAccountData(user)).rejects.toThrow("We couldn't cancel your PayPal subscription");
  });

  it("throws a plain message when the response isn't JSON", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => { throw new SyntaxError("bad"); } });
    await expect(deleteAccountData(user)).rejects.toThrow("Couldn't delete your account. Try again.");
  });
});
