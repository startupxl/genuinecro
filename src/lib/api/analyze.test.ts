import { describe, it, expect, vi, beforeEach } from "vitest";
import { analyzeUrl } from "./analyze";
import { SiteLimitError, onSiteLimit } from "./sites";

const fetchMock = vi.fn();
global.fetch = fetchMock as unknown as typeof fetch;

describe("analyzeUrl", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("posts to the analyze-url route and returns the result data", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { conversionScore: 65 } }),
    });

    const result = await analyzeUrl("https://example.com", "homepage", "desktop");

    expect(result).toEqual({ conversionScore: 65 });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/analyze/analyze-url",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ url: "https://example.com", analysisType: "homepage", device: "desktop" }),
      })
    );
  });

  it("includes siteType in the request body when provided", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { conversionScore: 65 } }),
    });

    await analyzeUrl("https://example.com", "homepage", "desktop", "ecommerce");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/analyze/analyze-url",
      expect.objectContaining({
        body: JSON.stringify({ url: "https://example.com", analysisType: "homepage", device: "desktop", siteType: "ecommerce" }),
      })
    );
  });

  it("sends role only for the competitor side of a comparison", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: {} }) });
    await analyzeUrl("https://rival.example", "homepage", "desktop", undefined, "competitor");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ role: "competitor" });
  });

  it("turns a site-limit refusal into a SiteLimitError and tells the site-limit prompt", async () => {
    const details = {
      success: false,
      code: "site_limit_reached",
      error: "new.example would be a new site, and your Pro plan's 3 sites are in use.",
      domain: "new.example",
      plan: "pro",
      sites: { used: 3, limit: 3, included: 3, extraSites: 0, locked: 0 },
      canBuyExtraSites: true,
      canUpgrade: true,
      extraSitePrice: 29,
    };
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => details });
    const heard = vi.fn();
    const stop = onSiteLimit(heard);

    const err = await analyzeUrl("https://new.example", "homepage", "desktop").catch((e) => e);

    stop();
    expect(err).toBeInstanceOf(SiteLimitError);
    expect(err.message).toMatch(/would be a new site/);
    expect(err.details.domain).toBe("new.example");
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ domain: "new.example", canBuyExtraSites: true }));
  });

  it("throws when the response is not ok", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "Scrape failed" }) });
    await expect(analyzeUrl("https://example.com", "homepage", "desktop")).rejects.toThrow("Scrape failed");
  });

  it("throws when success is false even with a 200 status", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: false, error: "No content extracted" }) });
    await expect(analyzeUrl("https://example.com", "homepage", "desktop")).rejects.toThrow("No content extracted");
  });
});

describe("analyzeUrl when the host times out", () => {
  it("turns the host's HTML timeout page into a message the user can act on", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: false,
      status: 504,
      json: async () => {
        throw new SyntaxError("Unexpected token '<', \"<html>\" is not valid JSON");
      },
    });
    await expect(analyzeUrl("https://example.com", "homepage", "desktop")).rejects.toThrow(
      "The audit took too long to finish. Please try again in a minute."
    );
  });
});
