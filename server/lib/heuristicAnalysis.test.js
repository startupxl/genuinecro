import { describe, it, expect } from "vitest";
import { generateHeuristicAnalysis } from "./heuristicAnalysis.js";

describe("generateHeuristicAnalysis", () => {
  it("flags weak content hierarchy when there are fewer than 3 headings", () => {
    const result = generateHeuristicAnalysis("Just some plain text with no headings at all.", "https://example.com", "homepage", "desktop", null);
    const titles = result.frictionPoints.map((p) => p.title);
    expect(titles).toContain("Weak content hierarchy");
  });

  it("flags missing pricing on a paid landing page", () => {
    const markdown = "# Welcome\nGet started today with our amazing product for everyone.";
    const result = generateHeuristicAnalysis(markdown, "https://example.com", "landing-paid-media", "desktop", null);
    const titles = result.frictionPoints.map((p) => p.title);
    expect(titles).toContain("Paid landing page lacks pricing");
  });

  it("adds mobile-specific tap-target findings on mobile", () => {
    const result = generateHeuristicAnalysis("# Heading\n## Sub\n### Sub2\nGet started now.", "https://example.com", "homepage", "mobile", null);
    const titles = result.frictionPoints.map((p) => p.title);
    expect(titles).toContain("Mobile tap targets need review");
  });

  it("computes a conversion score, grade, and sorted friction points", () => {
    const result = generateHeuristicAnalysis("content with no structure", "https://example.com", "homepage", "desktop", "https://shot.example/img.png");
    expect(typeof result.conversionScore).toBe("number");
    expect(result.grade).toBeTruthy();
    expect(result.screenshotUrl).toBe("https://shot.example/img.png");
    for (let i = 1; i < result.frictionPoints.length; i++) {
      expect(result.frictionPoints[i - 1].impactScore).toBeGreaterThanOrEqual(result.frictionPoints[i].impactScore);
    }
  });

  it("uses the new taxonomy's category keys, not the retired ones", () => {
    const result = generateHeuristicAnalysis("Just some plain text with no headings at all.", "https://example.com", "homepage", "mobile", null);
    const categories = result.frictionPoints.map((p) => p.category);
    expect(categories).toContain("content-hierarchy");
    expect(categories).toContain("accessibility");
    expect(categories).not.toContain("ux-clarity");
    expect(categories).not.toContain("friction-effort");
  });

  it("computes category score totals from the taxonomy's weights (out of 100)", () => {
    const result = generateHeuristicAnalysis("content", "https://example.com", "homepage", "desktop", null);
    expect(result.benchmark.categoryScores["checkout-friction"].total).toBe(5);
    expect(result.benchmark.categoryScores["trust-credibility"].total).toBe(15);
  });

  it("includes a duration rationale on every A/B test recommendation, not a bare guess", () => {
    const result = generateHeuristicAnalysis("Just some plain text with no headings at all.", "https://example.com", "homepage", "desktop", null);
    expect(result.frictionPoints.length).toBeGreaterThan(0);
    for (const point of result.frictionPoints) {
      expect(point.abTest.durationRationale).toBeTruthy();
      expect(point.abTest.durationRationale).not.toMatch(/\d+(\.\d+)?%/);
    }
  });

  it("never attaches a per-issue benchmark derived from the issue's own score", () => {
    const result = generateHeuristicAnalysis("Just some plain text with no headings at all.", "https://example.com", "homepage", "mobile", null);
    expect(result.frictionPoints.length).toBeGreaterThan(0);
    for (const point of result.frictionPoints) {
      expect(point).not.toHaveProperty("benchmark");
    }
  });

  it("describes each fix's expected effect without an invented uplift figure", () => {
    const result = generateHeuristicAnalysis("Just some plain text with no headings at all. input email name phone", "https://example.com", "product-page", "mobile", null);
    expect(result.frictionPoints.length).toBeGreaterThan(0);
    for (const point of result.frictionPoints) {
      expect(point.roiEstimate).toBeTruthy();
      expect(point.roiEstimate).not.toMatch(/\d|%/);
    }
  });

  it("states no unsourced statistics in issue descriptions or fixes", () => {
    const formHeavy = "input form submit email password name phone address ".repeat(3);
    const pages = [
      generateHeuristicAnalysis(`Plain text. ${formHeavy}`, "https://example.com", "product-page", "mobile", null),
      generateHeuristicAnalysis(`Plain text. ${formHeavy}`, "https://example.com", "landing-paid-media", "desktop", null),
    ];
    const points = pages.flatMap((r) => r.frictionPoints);
    const titles = points.map((p) => p.title);
    // Make sure the rules that used to quote statistics actually ran.
    expect(titles).toEqual(expect.arrayContaining([
      "No customer reviews or ratings",
      "No social proof indicators",
      "Form appears overly complex",
      "Mobile performance critical",
    ]));
    for (const point of points) {
      for (const text of [point.description, point.fix]) {
        expect(text).not.toMatch(/%|#1\b|\d[\d,]*\+\s*customers/);
      }
    }
  });

  it("assigns a valid effort and confidence rating to every friction point", () => {
    const result = generateHeuristicAnalysis("Just some plain text with no headings at all.", "https://example.com", "homepage", "desktop", null);
    expect(result.frictionPoints.length).toBeGreaterThan(0);
    for (const point of result.frictionPoints) {
      expect(["low", "medium", "high"]).toContain(point.effort);
      expect(["low", "medium", "high"]).toContain(point.confidence);
    }
  });

  it("carries no placeholder average or top-quartile figures", () => {
    const result = generateHeuristicAnalysis("# Title\nSome text", "https://example.com", "homepage", "desktop", null);
    expect(result.benchmark).not.toHaveProperty("industryAvg");
    expect(result.benchmark).not.toHaveProperty("topQuartile");
    for (const category of Object.values(result.benchmark.categoryScores)) {
      expect(category).not.toHaveProperty("industryAvg");
    }
  });
});
