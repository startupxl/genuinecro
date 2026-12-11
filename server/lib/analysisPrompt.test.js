import { describe, it, expect } from "vitest";
import { buildAnalysisPrompt, buildAnalysisPartPrompt, ANALYSIS_PARTS, SCORING_CATEGORIES } from "./analysisPrompt.js";

describe("buildAnalysisPrompt", () => {
  it("asks for a plain-language expected effect, not an uplift percentage", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).not.toMatch(/Could increase [a-z -]+ by \d/);
    expect(prompt).not.toContain("by X%");
    expect(prompt).not.toContain("73% of users");
    expect(prompt).toMatch(/Never put a number on the impact of a fix/);
  });

  it("does not ask the model to invent per-issue industry benchmark figures", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).not.toContain("topPerformers");
    expect(prompt).not.toMatch(/- benchmark:/);
  });

  it("includes the URL, page type label, and device in the prompt", () => {
    const prompt = buildAnalysisPrompt("checkout", "# Some page content", "https://example.com", "desktop");
    expect(prompt).toContain("URL: https://example.com");
    expect(prompt).toContain("Page Type: Checkout");
    expect(prompt).toContain("Device: DESKTOP");
  });

  it("uses mobile-specific guidance for the mobile device", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "mobile");
    expect(prompt).toContain("MOBILE experience");
    expect(prompt).toContain("touch targets (44px min)");
  });

  it("uses desktop-specific guidance for the desktop device", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).toContain("DESKTOP experience");
  });

  it("truncates page content to 14000 characters", () => {
    const longMarkdown = "x".repeat(20000);
    const prompt = buildAnalysisPrompt("homepage", longMarkdown, "https://example.com", "desktop");
    const contentSection = prompt.split("PAGE CONTENT:\n")[1];
    expect(contentSection.length).toBe(14000);
  });

  it("falls back to homepage emphasis for an unrecognized analysis type", () => {
    const prompt = buildAnalysisPrompt("unknown-type", "content", "https://example.com", "desktop");
    expect(prompt).toContain("Homepage is the gateway");
  });

  it("includes the named evidence-based criteria for homepage", () => {
    const prompt = buildAnalysisPrompt("homepage", "# Some content", "https://example.com", "desktop");
    expect(prompt).toContain("NAMED EVIDENCE-BASED CRITERIA");
    expect(prompt).toContain("homepage-001");
    expect(prompt).toContain("Nielsen Norman Group");
  });

  it("includes the named evidence-based criteria for checkout", () => {
    const prompt = buildAnalysisPrompt("checkout", "# Some content", "https://example.com", "desktop");
    expect(prompt).toContain("NAMED EVIDENCE-BASED CRITERIA");
    expect(prompt).toContain("checkout-001");
    expect(prompt).toContain("Baymard Institute");
  });

  it("does not include the evidence-based criteria section for other page types", () => {
    const prompt = buildAnalysisPrompt("product-page", "# Some content", "https://example.com", "desktop");
    expect(prompt).not.toContain("NAMED EVIDENCE-BASED CRITERIA");
  });

  it("defines exactly the 10 new taxonomy categories, weighted to sum to 1", () => {
    const keys = Object.keys(SCORING_CATEGORIES);
    expect(keys).toEqual([
      "content-hierarchy", "navigation", "performance", "accessibility", "visual-friction",
      "ux-friction", "trust-credibility", "form-friction", "cta-effectiveness", "checkout-friction",
    ]);
    const totalWeight = keys.reduce((sum, k) => sum + SCORING_CATEGORIES[k].weight, 0);
    expect(Math.round(totalWeight * 100) / 100).toBe(1);
  });

  it("lists the new category keys in the friction-point category instruction", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).toContain('"content-hierarchy"');
    expect(prompt).toContain('"checkout-friction"');
    expect(prompt).not.toContain('"ux-clarity"');
    expect(prompt).not.toContain('"funnel-health"');
  });

  it("requires a durationRationale grounded in the site's own traffic, not a bare guess", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).toContain("durationRationale");
    expect(prompt).toContain("never give a bare guess");
    expect(prompt).toContain("sample size calculator");
  });

  it("gives the AI no unsourced conversion-rate or abandonment figures to repeat", () => {
    for (const device of ["desktop", "mobile", "tablet"]) {
      const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", device);
      expect(prompt).not.toMatch(/\d+(\.\d+)?\s*%\s*baseline|baseline[^.\n]*\d+(\.\d+)?%/i);
      expect(prompt).not.toMatch(/Global Averages|Cart Abandonment:|Conversion Rate: /);
      expect(prompt).not.toMatch(/conversions per variant at/);
      expect(prompt).not.toMatch(/rate vs benchmark/);
    }
  });

  it("requires an effort and confidence rating on every friction point", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).toContain("effort: \"low\" | \"medium\" | \"high\"");
    expect(prompt).toContain("confidence: \"low\" | \"medium\" | \"high\"");
  });

  it("instructs the AI to check internal message consistency across headline, subheadline, CTA, and value prop", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).toContain("MESSAGE CONSISTENCY");
    expect(prompt).toContain("headline");
    expect(prompt).toContain("subheadline");
    expect(prompt).toContain("value proposition");
  });

  it("includes the business type context when siteType is provided", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop", "ecommerce");
    expect(prompt).toContain("BUSINESS TYPE");
    expect(prompt).toContain("E-commerce");
  });

  it("omits the business type context when siteType is not provided", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).not.toContain("BUSINESS TYPE");
  });

  it("doesn't ask the AI for industry averages or top-quartile figures", () => {
    const prompt = buildAnalysisPrompt("homepage", "content", "https://example.com", "desktop");
    expect(prompt).not.toMatch(/industryAvg|topQuartile/);
  });
});

describe("buildAnalysisPartPrompt", () => {
  const prompt = (part, type = "homepage", device = "desktop") =>
    buildAnalysisPartPrompt(part, type, "# Page", "https://example.com", device, "saas");
  const byId = Object.fromEntries(ANALYSIS_PARTS.map((p) => [p.id, p]));

  it("lists only the part's own rules and categories", () => {
    const text = prompt(byId.trust);
    expect(text).toContain("Trust & Credibility (15 rules)");
    expect(text).toContain('"checkout-friction"');
    expect(text).not.toContain("Navigation (10 rules)");
    expect(text).not.toContain('"navigation"');
  });

  it("keeps the shared rules: no impact numbers, grounded test durations, effort and confidence", () => {
    for (const part of ANALYSIS_PARTS) {
      const text = prompt(part);
      expect(text).toMatch(/Never put a number on the impact of a fix/);
      expect(text).toContain("never give a bare guess");
      expect(text).toContain('effort: "low" | "medium" | "high"');
      expect(text).toContain('confidence: "low" | "medium" | "high"');
      expect(text).toContain("BUSINESS TYPE");
      expect(text).not.toMatch(/industryAvg|topQuartile|Global Averages/);
    }
  });

  it("asks only the messaging part for the message consistency check", () => {
    expect(prompt(byId.messaging)).toContain("MESSAGE CONSISTENCY");
    expect(prompt(byId.trust)).not.toContain("MESSAGE CONSISTENCY");
    expect(prompt(byId.experience)).not.toContain("MESSAGE CONSISTENCY");
  });

  it("gives each part only the named criteria in its categories", () => {
    expect(prompt(byId.messaging)).toContain("homepage-001");
    expect(prompt(byId.trust, "checkout")).toContain("checkout-001");
    expect(prompt(byId.messaging, "checkout")).not.toContain("NAMED EVIDENCE-BASED CRITERIA");
  });

  it("truncates page content to 14000 characters", () => {
    const text = buildAnalysisPartPrompt(byId.trust, "homepage", "x".repeat(20000), "https://example.com", "mobile");
    expect(text.split("PAGE CONTENT:\n")[1]).toHaveLength(14000);
    expect(text).toContain("MOBILE experience");
  });
});
