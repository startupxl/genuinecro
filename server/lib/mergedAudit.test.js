import { describe, it, expect, vi, beforeEach } from "vitest";

// The scheduled job must score and alert exactly like the browser's
// "Check now". These tests run the server copies against the src/ originals.

const analyzePageMock = vi.fn();
const technicalAuditMock = vi.fn();
vi.mock("./pageAudit.js", () => ({ analyzePage: (...a) => analyzePageMock(...a) }));
vi.mock("./technicalAudit.js", () => ({ technicalAudit: (...a) => technicalAuditMock(...a) }));
vi.mock("@/lib/api/analyze", () => ({ analyzeUrl: (url, analysisType, device, siteType) => analyzePageMock({ url, analysisType, device, siteType }) }));
vi.mock("@/lib/api/technical", () => ({ runTechnicalAudit: (url) => technicalAuditMock(url) }));

const server = await import("./mergedAudit.js");
const clientGoals = await import("@/lib/conversionGoals");
const clientMerged = await import("@/lib/mergedAudit");
const clientCheck = await import("@/lib/monitoringCheck");
const { extractCategoryScores: clientExtract } = await import("@/lib/mockData");

const CATEGORY_SCORES = {
  "content-hierarchy": 61, navigation: 72, performance: 44, accessibility: 80, "visual-friction": 55,
  "ux-friction": 67, "trust-credibility": 38, "form-friction": 90, "cta-effectiveness": 49, "checkout-friction": 70,
};

describe("server scoring matches the browser", () => {
  it("uses the same goal weight tables", () => {
    expect(server.DEFAULT_CATEGORY_WEIGHTS).toEqual(clientGoals.DEFAULT_CATEGORY_WEIGHTS);
    expect(server.GOAL_CATEGORY_WEIGHTS).toEqual(clientGoals.GOAL_CATEGORY_WEIGHTS);
  });

  const goals = [null, undefined, ...clientGoals.CONVERSION_GOAL_OPTIONS.map((o) => ({ type: o.type, isMacro: o.isMacro }))];
  it.each(goals.map((g) => [g?.type ?? String(g), g]))("computeGoalWeightedScore agrees for goal %s", (_name, goal) => {
    expect(server.computeGoalWeightedScore(CATEGORY_SCORES, goal)).toBe(clientGoals.computeGoalWeightedScore(CATEGORY_SCORES, goal));
    const partial = { navigation: 30, "form-friction": 95 };
    expect(server.computeGoalWeightedScore(partial, goal)).toBe(clientGoals.computeGoalWeightedScore(partial, goal));
    expect(server.computeGoalWeightedScore({}, goal)).toBe(clientGoals.computeGoalWeightedScore({}, goal));
  });

  it("combineScores and extractCategoryScores agree", () => {
    for (const [t, c] of [[null, 70], [0, 100], [88, 41], [55, 55]]) {
      expect(server.combineScores(t, c)).toBe(clientMerged.combineScores(t, c));
    }
    const benchmark = { overallScore: 60, industryAvg: 55, topQuartile: 78, categoryScores: { navigation: { score: 70 }, performance: null } };
    expect(server.extractCategoryScores(benchmark)).toEqual(clientExtract(benchmark));
    expect(server.extractCategoryScores({})).toEqual({});
  });
});

describe("server alert detection matches src/lib/monitoringCheck.ts", () => {
  const fp = (title, severity = "high", category = "cta-effectiveness") => ({ category, severity, title, description: "", fix: "", impactScore: 50 });
  const known = (title, category = "cta-effectiveness") => ({ category, title });
  const cases = [
    { previousScore: 70, newScore: 70, previousCriticalIssues: [known("A")], newFrictionPoints: [fp("A")] },
    { previousScore: 70, newScore: 85, previousCriticalIssues: [], newFrictionPoints: [] },
    { previousScore: 70, newScore: 66, previousCriticalIssues: [], newFrictionPoints: [] },
    { previousScore: 70, newScore: 65, previousCriticalIssues: [], newFrictionPoints: [] },
    { previousScore: 70, newScore: 72, previousCriticalIssues: [known("A")], newFrictionPoints: [fp("A"), fp("B"), fp("C", "med")] },
    { previousScore: 80, newScore: 50, previousCriticalIssues: [], newFrictionPoints: [fp("X"), fp("Y", "low")] },
    { previousScore: 60, newScore: 64, previousCriticalIssues: [known("Old", "trust-credibility")], newFrictionPoints: [fp("Reworded", "high", "trust-credibility"), fp("New", "high", "form-friction")] },
    { previousScore: 70, newScore: 70, previousCriticalIssues: [{ title: " Same " }], newFrictionPoints: [fp("same")] },
  ];
  it.each(cases.map((c, i) => [i, c]))("case %i", (_i, input) => {
    expect(server.detectMonitoringAlert(input)).toEqual(clientCheck.detectMonitoringAlert(input));
  });

  it("uses the same drop threshold", () => {
    expect(server.SCORE_DROP_THRESHOLD).toBe(clientCheck.SCORE_DROP_THRESHOLD);
  });
});

describe("runMergedAudit", () => {
  beforeEach(() => {
    analyzePageMock.mockReset();
    technicalAuditMock.mockReset();
  });

  const conversion = {
    conversionScore: 64,
    benchmark: { overallScore: 64, industryAvg: 55, topQuartile: 78, categoryScores: { navigation: { score: 70 }, "trust-credibility": { score: 40 } } },
    frictionPoints: [{ category: "trust-credibility", severity: "high", title: "No reviews", description: "", fix: "", impactScore: 80 }],
  };

  it("produces the same score and findings as the browser pipeline", async () => {
    analyzePageMock.mockResolvedValue(conversion);
    technicalAuditMock.mockResolvedValue({ technicalScore: 90, issues: [{ category: "technical-seo", severity: "med", title: "No sitemap", description: "", fix: "", impactScore: 30 }] });
    const goal = { type: "purchase", isMacro: true };

    const ours = await server.runMergedAudit("https://shop.example", "product-page", "desktop", goal, "ecommerce");
    const theirs = await clientMerged.runMergedAudit("https://shop.example", "product-page", "desktop", goal, "ecommerce");

    expect(ours.conversionScore).toBe(theirs.conversionScore);
    expect(ours.technicalScore).toBe(theirs.technicalScore);
    expect(ours.frictionPoints).toEqual(theirs.frictionPoints);
    expect(ours.categoryScores).toEqual({ navigation: 70, "trust-credibility": 40 });
    expect(analyzePageMock).toHaveBeenCalledWith({ url: "https://shop.example", analysisType: "product-page", device: "desktop", siteType: "ecommerce" });
  });

  it("falls back to the conversion score when the technical audit fails", async () => {
    analyzePageMock.mockResolvedValue({ ...conversion, benchmark: { ...conversion.benchmark, categoryScores: {} } });
    technicalAuditMock.mockRejectedValue(new Error("Could not fetch the page"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await server.runMergedAudit("https://a.example", "homepage", "desktop");
    expect(result.conversionScore).toBe(64);
    expect(result.technicalScore).toBeNull();
    expect(result.frictionPoints).toHaveLength(1);
  });
});
