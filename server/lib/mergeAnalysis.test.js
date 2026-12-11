import { describe, it, expect } from "vitest";
import { mergeAnalysisParts, gradeFor, MAX_FRICTION_POINTS } from "./mergeAnalysis.js";
import { ANALYSIS_PARTS, SCORING_CATEGORIES } from "./analysisPrompt.js";

const [messaging, trust, experience] = ANALYSIS_PARTS;
const fp = (title, impactScore, extra = {}) => ({ title, impactScore, severity: "med", category: "navigation", ...extra });

describe("ANALYSIS_PARTS", () => {
  it("covers every scoring category exactly once", () => {
    const all = ANALYSIS_PARTS.flatMap((p) => p.categories);
    expect([...all].sort()).toEqual(Object.keys(SCORING_CATEGORIES).sort());
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("mergeAnalysisParts", () => {
  it("weights the category scores into one overall score and grade", () => {
    const merged = mergeAnalysisParts([
      { part: messaging, data: { categoryScores: { "content-hierarchy": 80, navigation: { score: 80, passed: 8, total: 10 }, "cta-effectiveness": 80 } } },
      { part: trust, data: { categoryScores: { "trust-credibility": 40, "form-friction": 40, "checkout-friction": 40 } } },
      { part: experience, data: { categoryScores: { performance: 60, accessibility: 60, "visual-friction": 60, "ux-friction": 60 } } },
    ]);
    // 0.30 × 80 + 0.30 × 40 + 0.40 × 60
    expect(merged.conversionScore).toBe(60);
    expect(merged.grade).toBe("Needs Optimization");
    expect(merged.categoryScores.navigation).toEqual({ score: 80, passed: 8, total: 10 });
  });

  it("ignores a score a part gives outside its own categories", () => {
    const merged = mergeAnalysisParts([
      { part: messaging, data: { categoryScores: { navigation: 90, "trust-credibility": 5 } } },
      { part: trust, data: { categoryScores: { "trust-credibility": 50 } } },
    ]);
    expect(merged.categoryScores["trust-credibility"]).toBe(50);
  });

  it("ranks findings by impact, drops repeated titles and caps the list", () => {
    const many = Array.from({ length: 20 }, (_, i) => fp(`Issue ${i}`, i));
    const merged = mergeAnalysisParts([
      { part: messaging, data: { frictionPoints: [fp("CTA is buried", 70), ...many.slice(0, 10)] } },
      { part: trust, data: { frictionPoints: [fp("cta IS buried!", 65), fp("No reviews", 95, { severity: "high" })] } },
      { part: experience, data: { frictionPoints: many.slice(10) } },
    ]);
    expect(merged.frictionPoints).toHaveLength(MAX_FRICTION_POINTS);
    expect(merged.frictionPoints.slice(0, 2).map((p) => p.title)).toEqual(["No reviews", "CTA is buried"]);
    expect(merged.frictionPoints.filter((p) => /cta is buried/i.test(p.title))).toHaveLength(1);
    expect(merged.topIssues).toEqual(["No reviews", "CTA is buried", "Issue 19"]);
  });

  it("joins the parts' insight summaries by gap", () => {
    const merged = mergeAnalysisParts([
      { part: messaging, data: { insightSummary: { clarityGap: "Headline is vague." } } },
      { part: trust, data: { insightSummary: { trustGap: "No reviews.", clarityGap: "Policies are hard to find." } } },
    ]);
    expect(merged.insightSummary).toEqual({ clarityGap: "Headline is vague. Policies are hard to find.", trustGap: "No reviews." });
  });

  it("fills a failed part from the built-in analysis, only for that part's categories", () => {
    let calls = 0;
    const fallback = () => {
      calls += 1;
      return {
        benchmark: { categoryScores: { "trust-credibility": { score: 30 }, navigation: { score: 1 } } },
        frictionPoints: [fp("Built-in trust", 50, { category: "trust-credibility" }), fp("Built-in nav", 99)],
      };
    };
    const merged = mergeAnalysisParts(
      [
        { part: messaging, data: { categoryScores: { navigation: 70 }, frictionPoints: [fp("AI nav", 60)] } },
        { part: trust, data: null },
      ],
      { fallback },
    );
    expect(calls).toBe(1);
    expect(merged.categoryScores).toEqual({ navigation: 70, "trust-credibility": { score: 30 } });
    expect(merged.frictionPoints.map((p) => p.title)).toEqual(["AI nav", "Built-in trust"]);
  });

  it("doesn't run the built-in analysis when every part answered", () => {
    let calls = 0;
    mergeAnalysisParts([{ part: messaging, data: {} }], { fallback: () => (calls += 1) });
    expect(calls).toBe(0);
  });

  it("uses the same grade bands as the built-in analysis", () => {
    expect([95, 80, 60, 40, 10].map(gradeFor)).toEqual(["Elite", "Strong", "Needs Optimization", "High Friction", "Broken Experience"]);
  });
});
