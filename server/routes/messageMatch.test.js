import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const buildMessageMatchPromptMock = vi.fn(() => "built-prompt");
const generateHeuristicMessageMatchMock = vi.fn();
const callOpenAIMock = vi.fn();

vi.mock("../lib/messageMatchPrompt.js", () => ({
  buildMessageMatchPrompt: (...args) => buildMessageMatchPromptMock(...args),
}));
vi.mock("../lib/heuristicMessageMatch.js", () => ({
  generateHeuristicMessageMatch: (...args) => generateHeuristicMessageMatchMock(...args),
}));
vi.mock("../lib/openai.js", () => ({
  callOpenAI: (...args) => callOpenAIMock(...args),
  auditModelOptions: () => ({ model: "gpt-5.4-mini", reasoningEffort: "low" }),
}));

const fetchPageMock = vi.fn();
vi.mock("../lib/pageFetcher.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, fetchPage: (...args) => fetchPageMock(...args) };
});
const { PageFetchError } = await import("../lib/pageFetcher.js");

const { default: messageMatchRouter } = await import("./messageMatch.js");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/message-match", messageMatchRouter);
  return app;
}

describe("POST /api/message-match/check", () => {
  beforeEach(() => {
    buildMessageMatchPromptMock.mockClear();
    generateHeuristicMessageMatchMock.mockReset();
    callOpenAIMock.mockReset();
    fetchPageMock.mockReset();
  });

  it("returns 400 when the URL is missing", async () => {
    const res = await request(buildApp()).post("/api/message-match/check").send({ sourceMessage: "Get 50% off" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: "URL is required" });
  });

  it("returns 400 when the source message is missing", async () => {
    const res = await request(buildApp()).post("/api/message-match/check").send({ url: "example.com" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: "Source message is required" });
  });

  it("returns the page fetcher's error when the page can't be read", async () => {
    fetchPageMock.mockRejectedValue(new PageFetchError(422, "Scrape blocked"));

    const res = await request(buildApp())
      .post("/api/message-match/check")
      .send({ url: "example.com", sourceMessage: "Get 50% off" });

    expect(res.status).toBe(422);
    expect(res.body).toEqual({ success: false, error: "Scrape blocked" });
  });

  it("returns AI-analyzed results on the happy path", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# 50% Off Widgets", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockResolvedValue({
      matchScore: 85,
      verdict: "Strong Match",
      pageHeadline: "50% Off Widgets",
      alignedElements: ["Headline matches the offer"],
      misalignedElements: [],
      recommendations: [],
    });

    const res = await request(buildApp())
      .post("/api/message-match/check")
      .send({ url: "example.com", sourceMessage: "Get 50% off widgets" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.matchScore).toBe(85);
    expect(res.body.data.verdict).toBe("Strong Match");
    expect(res.body.data.url).toBe("https://example.com");
    expect(res.body.data.sourceMessage).toBe("Get 50% off widgets");
    expect(generateHeuristicMessageMatchMock).not.toHaveBeenCalled();
  });

  it("falls back to the heuristic checker when the AI call fails", async () => {
    fetchPageMock.mockResolvedValue({ markdown: "# 50% Off Widgets", screenshotUrl: null, provider: "firecrawl" });
    callOpenAIMock.mockRejectedValue(new Error("AI unavailable"));
    generateHeuristicMessageMatchMock.mockReturnValue({
      url: "https://example.com",
      sourceMessage: "Get 50% off widgets",
      matchScore: 60,
      verdict: "Partial Match",
      pageHeadline: "50% Off Widgets",
      alignedElements: [],
      misalignedElements: [],
      recommendations: [],
    });

    const res = await request(buildApp())
      .post("/api/message-match/check")
      .send({ url: "example.com", sourceMessage: "Get 50% off widgets" });

    expect(res.status).toBe(200);
    expect(res.body.data.matchScore).toBe(60);
  });
});

describe("POST /api/message-match/check time budget", () => {
  function appStartedAgo(elapsedMs) {
    const app = express();
    app.use((req, _res, next) => {
      req.receivedAt = Date.now() - elapsedMs;
      next();
    });
    app.use(express.json());
    app.use("/api/message-match", messageMatchRouter);
    return app;
  }
  const body = { url: "example.com", sourceMessage: "Get 50% off" };

  beforeEach(() => {
    callOpenAIMock.mockReset();
    generateHeuristicMessageMatchMock.mockReset();
    fetchPageMock.mockReset();
    fetchPageMock.mockResolvedValue({ markdown: "# Page", screenshotUrl: null, provider: "firecrawl" });
  });

  it("gives the AI only the time left of the 55s budget since the request arrived", async () => {
    callOpenAIMock.mockResolvedValue({ matchScore: 80 });
    await request(appStartedAgo(30_000)).post("/api/message-match/check").send(body);
    const { timeoutMs } = callOpenAIMock.mock.calls[0][1];
    expect(timeoutMs).toBeLessThanOrEqual(25_000);
    expect(timeoutMs).toBeGreaterThan(20_000);
  });

  it("skips the AI and uses the built-in checker when less than 5s is left", async () => {
    generateHeuristicMessageMatchMock.mockReturnValue({ matchScore: 30 });
    const res = await request(appStartedAgo(52_000)).post("/api/message-match/check").send(body);
    expect(res.status).toBe(200);
    expect(callOpenAIMock).not.toHaveBeenCalled();
    expect(res.body.data.matchScore).toBe(30);
  });
});
