import { describe, it, expect } from "vitest";
import { buildTestBriefPrefill } from "./testBriefPrefill";
import type { ActionItem } from "./firebase/actionItems";

const item: ActionItem = {
  id: "a",
  userId: "uid-1",
  url: "https://example.com/pricing",
  analysisType: "pricing",
  category: "ux-clarity",
  severity: "high",
  title: "Wall of text",
  description: "d",
  fix: "Cut the intro to two lines",
  impactScore: 80,
  status: "open",
  createdAt: "2026-12-01T00:00:00.000Z",
};

describe("buildTestBriefPrefill", () => {
  it("uses the issue's A/B test when it has one", () => {
    const prefill = buildTestBriefPrefill({
      ...item,
      abTest: { testName: "t", hypothesis: "Shorter intro lifts signups", control: "c", variant: "v", metric: "Signups", duration: "2w" },
    });
    expect(prefill).toEqual({ page: "https://example.com/pricing", hypothesis: "Shorter intro lifts signups", goal: "Signups" });
  });

  it("builds a hypothesis from the fix and title without an A/B test", () => {
    const prefill = buildTestBriefPrefill(item);
    expect(prefill.page).toBe("https://example.com/pricing");
    expect(prefill.hypothesis).toContain("Cut the intro to two lines");
    expect(prefill.hypothesis).toContain("Wall of text");
    expect(prefill.goal).toBe("Conversion rate");
  });

  it("falls back when the A/B test's text is empty", () => {
    const prefill = buildTestBriefPrefill({
      ...item,
      abTest: { testName: "t", hypothesis: " ", control: "c", variant: "v", metric: "", duration: "2w" },
    });
    expect(prefill.hypothesis).toContain("Wall of text");
    expect(prefill.goal).toBe("Conversion rate");
  });
});
