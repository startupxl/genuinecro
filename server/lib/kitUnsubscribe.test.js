import { describe, it, expect, vi, beforeEach } from "vitest";
import { unsubscribeFromKit } from "./kitUnsubscribe.js";

const fetchMock = vi.fn();
global.fetch = fetchMock;
const json = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("unsubscribeFromKit", () => {
  beforeEach(() => fetchMock.mockReset());

  it("looks the address up and unsubscribes each active subscriber", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { subscribers: [{ id: 13 }] })).mockResolvedValueOnce({ ok: true, status: 204 });

    await expect(unsubscribeFromKit(["Person@Example.com"], { apiKey: "k" })).resolves.toBe("unsubscribed");

    const [lookupUrl, lookupInit] = fetchMock.mock.calls[0];
    expect(lookupUrl).toBe("https://api.kit.com/v4/subscribers?email_address=person%40example.com");
    expect(lookupInit.headers["X-Kit-Api-Key"]).toBe("k");
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://api.kit.com/v4/subscribers/13/unsubscribe");
    expect(init.method).toBe("POST");
    expect(init.headers["X-Kit-Api-Key"]).toBe("k");
  });

  it("asks once per distinct address and skips empty ones", async () => {
    fetchMock.mockResolvedValue(json(200, { subscribers: [] }));
    await expect(unsubscribeFromKit(["a@x.com", "A@X.com ", null, "", "b@x.com"], { apiKey: "k" })).resolves.toBe("not_subscribed");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("is not_configured without an API key, and makes no calls", async () => {
    await expect(unsubscribeFromKit(["a@x.com"], { apiKey: "" })).resolves.toBe("not_configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("has nothing to do without an address", async () => {
    await expect(unsubscribeFromKit([null], { apiKey: "k" })).resolves.toBe("not_subscribed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats a subscriber that vanished as done", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { subscribers: [{ id: 13 }] })).mockResolvedValueOnce(json(404));
    await expect(unsubscribeFromKit(["a@x.com"], { apiKey: "k" })).resolves.toBe("not_subscribed");
  });

  it("throws when Kit refuses the lookup or the unsubscribe", async () => {
    fetchMock.mockResolvedValueOnce(json(401));
    await expect(unsubscribeFromKit(["a@x.com"], { apiKey: "bad" })).rejects.toThrow("lookup failed [401]");

    fetchMock.mockResolvedValueOnce(json(200, { subscribers: [{ id: 13 }] })).mockResolvedValueOnce(json(500));
    await expect(unsubscribeFromKit(["a@x.com"], { apiKey: "k" })).rejects.toThrow("unsubscribe failed [500]");
  });
});
