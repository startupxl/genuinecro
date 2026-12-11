import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const buildAnalysisPartPromptMock = vi.fn((part) => `prompt-${part.id}`);
const generateHeuristicAnalysisMock = vi.fn();
const callOpenAIMock = vi.fn();
const recordCategoryScoresMock = vi.fn().mockResolvedValue(undefined);

vi.mock("../lib/analysisPrompt.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, buildAnalysisPartPrompt: (...args) => buildAnalysisPartPromptMock(...args) };
});
vi.mock("../lib/heuristicAnalysis.js", () => ({
  generateHeuristicAnalysis: (...args) => generateHeuristicAnalysisMock(...args),
}));
vi.mock("../lib/openai.js", () => ({
  callOpenAI: (...args) => callOpenAIMock(...args),
  auditModelOptions: () => ({ model: "gpt-5.4-mini", reasoningEffort: "low" }),
}));
vi.mock("../lib/benchmarks.js", () => ({
  recordCategoryScores: (...args) => recordCategoryScoresMock(...args),
}));

const storePageScreenshotMock = vi.fn(async (url) => (url ? "/uploads/app-audits/stored.png" : null));
vi.mock("../lib/pageScreenshot.js", () => ({
  storePageScreenshot: (...args) => storePageScreenshotMock(...args),
}));

const fetchPageMock = vi.fn();
vi.mock("../lib/pageFetcher.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, fetchPage: (...args) => fetchPageMock(...args) };
});
const { PageFetchError } = await import("../lib/pageFetcher.js");

const { default: analyzeRouter } = await import("./analyze.js");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/analyze", analyzeRouter);
  return app;
}

describe("POST /api/analyze/analyze-url", () => {
  beforeEach(() => {
    buildAnalysisPartPromptMock.mockClear();
    generateHeuristicAnalysisMock.mockReset();
    callOpenAIMock.mockReset();
    recordCategoryScoresMock.mockClear();
    fetchPageMock.mockReset();
  });

  it("returns 400 when the URL is missing", async () => {
    const res = await request(buildApp()).post("/api/analyze/analyze-url").send({});
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: "URL is required" });
  });

  it("returns the page fetcher's error when the page can't be read", async () => {
    fetchPageMock.mockRejectedValue(new PageFetchError(422, "Scrape blocked"));

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com" });

    expect(res.status).toBe(422);
    expect(res.body).toEqual({ success: false, error: "Scrape blocked" });
  });

  it("returns AI-analyzed results on the happy path", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      insightSummary: {},
      categoryScores: { navigation: { score: 72, passed: 7, total: 10 }, "trust-credibility": 72 },
      frictionPoints: [{ category: "navigation", severity: "high", title: "Test issue", impactScore: 80 }],
    });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.conversionScore).toBe(72);
    expect(res.body.data.grade).toBe("Needs Optimization");
    expect(res.body.data.topIssues).toEqual(["Test issue"]);
    expect(res.body.data.screenshotUrl).toBe("/uploads/app-audits/stored.png");
    expect(res.body.data.frictionPoints[0].screenshotUrl).toBe("/uploads/app-audits/stored.png");
    expect(storePageScreenshotMock).toHaveBeenCalledWith("https://shot.example/a.png");
    expect(generateHeuristicAnalysisMock).not.toHaveBeenCalled();
  });

  it("stores the screenshot for the heuristic fallback too", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    callOpenAIMock.mockRejectedValue(new Error("AI unavailable"));
    generateHeuristicAnalysisMock.mockReturnValue({ conversionScore: 40, frictionPoints: [] });

    await request(buildApp()).post("/api/analyze/analyze-url").send({ url: "example.com" });

    expect(generateHeuristicAnalysisMock.mock.calls[0][4]).toBe("/uploads/app-audits/stored.png");
  });

  it("asks the page fetcher for a screenshot on the requested device", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "direct" });
    callOpenAIMock.mockResolvedValue({ frictionPoints: [] });

    await request(buildApp()).post("/api/analyze/analyze-url").send({ url: "example.com", device: "mobile" });

    expect(fetchPageMock).toHaveBeenCalledWith("https://example.com", { device: "mobile", screenshot: true });
  });

  it("refuses internal addresses without fetching them", async () => {
    const res = await request(buildApp()).post("/api/analyze/analyze-url").send({ url: "http://127.0.0.1/admin" });

    expect(res.status).toBe(400);
    expect(fetchPageMock).not.toHaveBeenCalled();
  });

  it("drops a per-issue benchmark if the AI still returns one", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      grade: "Strong",
      topIssues: [],
      insightSummary: {},
      categoryScores: {},
      frictionPoints: [
        {
          category: "cta-effectiveness",
          severity: "high",
          title: "Test issue",
          impactScore: 80,
          benchmark: { industryAvg: 60, topPerformers: 90, label: "CTA Visibility Score" },
        },
      ],
    });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body.data.frictionPoints[0]).not.toHaveProperty("benchmark");
  });

  it("drops an uplift percentage if the AI still puts one in roiEstimate", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      grade: "Strong",
      topIssues: [],
      insightSummary: {},
      categoryScores: {},
      frictionPoints: [
        { category: "cta-effectiveness", severity: "high", title: "A", impactScore: 80, roiEstimate: "Could increase conversion by 15-25%" },
        { category: "cta-effectiveness", severity: "med", title: "B", impactScore: 60, roiEstimate: "More visitors should see the CTA" },
      ],
    });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body.data.frictionPoints.map((p) => p.roiEstimate)).toEqual(["", "More visitors should see the CTA"]);
  });

  it("passes through a sourceCitation when the AI includes one", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      grade: "Strong",
      topIssues: ["Issue A"],
      insightSummary: {},
      categoryScores: {},
      frictionPoints: [
        {
          category: "friction-effort",
          severity: "high",
          title: "Forced account creation",
          impactScore: 90,
          sourceCitation: "Baymard Institute's publicly published checkout usability research",
        },
      ],
    });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "checkout", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body.data.frictionPoints[0].sourceCitation).toBe(
      "Baymard Institute's publicly published checkout usability research"
    );
  });

  it("defaults sourceCitation to null when the AI omits one", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      grade: "Strong",
      topIssues: ["Issue A"],
      insightSummary: {},
      categoryScores: {},
      frictionPoints: [{ category: "ux-clarity", severity: "high", title: "Test issue", impactScore: 80 }],
    });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body.data.frictionPoints[0].sourceCitation).toBeNull();
  });

  it("passes the siteType through to each part's prompt when provided", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72, grade: "Strong", topIssues: [], insightSummary: {}, categoryScores: {}, frictionPoints: [],
    });

    await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop", siteType: "ecommerce" });

    expect(buildAnalysisPartPromptMock).toHaveBeenCalledTimes(3);
    for (const call of buildAnalysisPartPromptMock.mock.calls) {
      expect(call.slice(1)).toEqual(["homepage", "# Page content", "https://example.com", "desktop", "ecommerce"]);
    }
  });

  it("asks the three parts at once, on the audit model", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({ categoryScores: {}, frictionPoints: [] });

    await request(buildApp()).post("/api/analyze/analyze-url").send({ url: "example.com" });

    expect(callOpenAIMock.mock.calls.map((c) => c[0])).toEqual(["prompt-messaging", "prompt-trust", "prompt-experience"]);
    for (const [, options] of callOpenAIMock.mock.calls) {
      expect(options).toMatchObject({ model: "gpt-5.4-mini", reasoningEffort: "low" });
    }
  });

  it("fills a failed part's categories from the built-in analysis and keeps the AI's answer", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockImplementation(async (prompt) => {
      if (prompt === "prompt-trust") throw new Error("AI analysis timed out");
      return {
        categoryScores: { navigation: 80, performance: 80 },
        frictionPoints: [{ category: prompt === "prompt-messaging" ? "navigation" : "performance", title: prompt, impactScore: 70 }],
      };
    });
    generateHeuristicAnalysisMock.mockReturnValue({
      conversionScore: 40,
      benchmark: { categoryScores: { navigation: { score: 10 }, "trust-credibility": { score: 40, passed: 6, total: 15 } } },
      frictionPoints: [
        { category: "trust-credibility", title: "No reviews", impactScore: 90 },
        { category: "navigation", title: "Built-in nav note", impactScore: 95 },
      ],
    });

    const res = await request(buildApp()).post("/api/analyze/analyze-url").send({ url: "example.com" });

    expect(res.status).toBe(200);
    expect(res.body.data.frictionPoints.map((p) => p.title)).toEqual(["No reviews", "prompt-messaging", "prompt-experience"]);
    expect(res.body.data.benchmark.categoryScores).toEqual({
      navigation: 80,
      performance: 80,
      "trust-credibility": { score: 40, passed: 6, total: 15 },
    });
  });

  it("passes through effort and confidence when the AI includes them", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      grade: "Strong",
      topIssues: ["Issue A"],
      insightSummary: {},
      categoryScores: {},
      frictionPoints: [
        { category: "ux-clarity", severity: "high", title: "Test issue", impactScore: 80, effort: "low", confidence: "high" },
      ],
    });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body.data.frictionPoints[0].effort).toBe("low");
    expect(res.body.data.frictionPoints[0].confidence).toBe("high");
  });

  it("falls back to the heuristic analysis when the AI call fails", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockRejectedValue(new Error("AI unavailable"));
    generateHeuristicAnalysisMock.mockReturnValue({ conversionScore: 40, frictionPoints: [] });

    const res = await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { conversionScore: 40, frictionPoints: [] } });
  });

  it("records category scores for cross-account benchmarks on the AI happy path", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      grade: "Strong",
      topIssues: ["Issue A"],
      insightSummary: {},
      categoryScores: { navigation: 65, performance: 70 },
      frictionPoints: [{ category: "navigation", severity: "high", title: "Test issue", impactScore: 80 }],
    });

    await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });
    await new Promise((r) => setImmediate(r));

    expect(recordCategoryScoresMock).toHaveBeenCalledWith({ navigation: 65, performance: 70 });
  });

  it("does not record benchmark samples on the heuristic fallback path", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockRejectedValue(new Error("AI unavailable"));
    generateHeuristicAnalysisMock.mockReturnValue({ conversionScore: 40, frictionPoints: [] });

    await request(buildApp())
      .post("/api/analyze/analyze-url")
      .send({ url: "example.com", analysisType: "homepage", device: "desktop" });
    await new Promise((r) => setImmediate(r));

    expect(recordCategoryScoresMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/analyze/analyze-url time budget", () => {
  // Hostinger's CDN cuts a request off at 60s, so the AI calls only get what
  // is left of REQUEST_BUDGET_MS (55s) since the request arrived.
  function appStartedAgo(elapsedMs) {
    const app = express();
    app.use((req, _res, next) => {
      req.receivedAt = Date.now() - elapsedMs;
      next();
    });
    app.use(express.json());
    app.use("/api/analyze", analyzeRouter);
    return app;
  }
  const aiResult = { conversionScore: 70, frictionPoints: [], categoryScores: {} };

  beforeEach(() => {
    callOpenAIMock.mockReset();
    generateHeuristicAnalysisMock.mockReset();
    fetchPageMock.mockReset();
    fetchPageMock.mockResolvedValue({ markdown: "# Page", screenshotUrl: null, provider: "firecrawl" });
  });

  it("gives the AI only the time left of the 55s budget since the request arrived", async () => {
    callOpenAIMock.mockResolvedValue(aiResult);
    const res = await request(appStartedAgo(30_000)).post("/api/analyze/analyze-url").send({ url: "example.com" });
    expect(res.status).toBe(200);
    expect(callOpenAIMock).toHaveBeenCalledTimes(3);
    for (const [, { timeoutMs }] of callOpenAIMock.mock.calls) {
      expect(timeoutMs).toBeLessThanOrEqual(25_000);
      expect(timeoutMs).toBeGreaterThan(20_000);
    }
  });

  it("returns the built-in analysis instead of waiting when the AI times out", async () => {
    callOpenAIMock.mockRejectedValue(new Error("AI analysis timed out"));
    generateHeuristicAnalysisMock.mockReturnValue({ conversionScore: 40, frictionPoints: [] });
    const res = await request(appStartedAgo(0)).post("/api/analyze/analyze-url").send({ url: "example.com" });
    expect(res.status).toBe(200);
    expect(res.body.data.conversionScore).toBe(40);
  });

  it("skips the AI entirely when less than 5s of the budget is left", async () => {
    generateHeuristicAnalysisMock.mockReturnValue({ conversionScore: 40, frictionPoints: [] });
    const res = await request(appStartedAgo(52_000)).post("/api/analyze/analyze-url").send({ url: "example.com" });
    expect(res.status).toBe(200);
    expect(callOpenAIMock).not.toHaveBeenCalled();
    expect(generateHeuristicAnalysisMock).toHaveBeenCalled();
  });

  it("drops industry averages and top-quartile figures the AI invents", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# Page content", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      conversionScore: 72,
      categoryScores: { navigation: { score: 60, passed: 6, total: 10, industryAvg: 55 } },
      benchmark: { overallScore: 72, industryAvg: 55, topQuartile: 78 },
      frictionPoints: [],
    });

    const res = await request(buildApp()).post("/api/analyze/analyze-url").send({ url: "example.com" });

    expect(res.body.data.benchmark).toEqual({
      overallScore: 60,
      categoryScores: { navigation: { score: 60, passed: 6, total: 10 } },
    });
  });
});
