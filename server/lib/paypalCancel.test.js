import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../routes/paypal.js", () => ({
  PAYPAL_BASE: "https://paypal.test",
  getPayPalAccessToken: async () => "tok",
}));

const fetchMock = vi.fn();
global.fetch = fetchMock;

const { cancelPayPalSubscription } = await import("./paypalCancel.js");

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("cancelPayPalSubscription", () => {
  beforeEach(() => fetchMock.mockReset());

  it("cancels an active subscription", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: "ACTIVE" })).mockResolvedValueOnce({ ok: true, status: 204 });

    await expect(cancelPayPalSubscription("I-1")).resolves.toEqual({ cancelled: true, status: "ACTIVE" });

    expect(fetchMock.mock.calls[0][0]).toBe("https://paypal.test/v1/billing/subscriptions/I-1");
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://paypal.test/v1/billing/subscriptions/I-1/cancel");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body).reason).toMatch(/deleted/);
  });

  it("does nothing for a subscription PayPal already ended", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: "CANCELLED" }));
    await expect(cancelPayPalSubscription("I-1")).resolves.toEqual({ cancelled: false, status: "CANCELLED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats an unknown subscription as nothing to cancel", async () => {
    fetchMock.mockResolvedValueOnce(json(404, {}));
    await expect(cancelPayPalSubscription("I-1")).resolves.toEqual({ cancelled: false, status: "NOT_FOUND" });
  });

  it("throws when a billable subscription isn't cancelled", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: "SUSPENDED" })).mockResolvedValueOnce(json(422, {}));
    await expect(cancelPayPalSubscription("I-1")).rejects.toThrow("cancel failed [422]");
  });

  it("carries on when a never-approved checkout can't be cancelled", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { status: "APPROVAL_PENDING" })).mockResolvedValueOnce(json(422, {}));
    await expect(cancelPayPalSubscription("I-1")).resolves.toEqual({ cancelled: false, status: "APPROVAL_PENDING" });
  });

  it("throws when PayPal can't be asked", async () => {
    fetchMock.mockResolvedValueOnce(json(503, {}));
    await expect(cancelPayPalSubscription("I-1")).rejects.toThrow("lookup failed [503]");
  });

  it("escapes the subscription id in the URL", async () => {
    fetchMock.mockResolvedValueOnce(json(404, {}));
    await cancelPayPalSubscription("I-1/../x");
    expect(fetchMock.mock.calls[0][0]).toBe("https://paypal.test/v1/billing/subscriptions/I-1%2F..%2Fx");
  });
});
