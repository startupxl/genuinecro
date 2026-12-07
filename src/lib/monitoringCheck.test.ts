import { describe, it, expect } from "vitest";
import { detectMonitoringAlert, SCORE_DROP_THRESHOLD } from "./monitoringCheck";
import type { FrictionPointInput } from "./firebase/actionItems";

function fp(
  title: string,
  severity: "high" | "med" | "low" = "high",
  category = "cta-effectiveness"
): FrictionPointInput {
  return {
    category,
    severity,
    title,
    description: "d",
    fix: "f",
    impactScore: 80,
  };
}

describe("detectMonitoringAlert", () => {
  it("returns null when the score is unchanged and there are no new critical issues", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70,
      previousCriticalIssues: [{ category: "cta-effectiveness", title: "Weak call-to-action" }],
      newFrictionPoints: [fp("Weak call-to-action")],
    });
    expect(result).toBeNull();
  });

  it("returns null when the score improves", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 85,
      previousCriticalIssues: [],
      newFrictionPoints: [],
    });
    expect(result).toBeNull();
  });

  it(`returns an alert when the score drops by at least ${SCORE_DROP_THRESHOLD} points`, () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70 - SCORE_DROP_THRESHOLD,
      previousCriticalIssues: [],
      newFrictionPoints: [],
    });
    expect(result).not.toBeNull();
    expect(result?.scoreDelta).toBe(-SCORE_DROP_THRESHOLD);
    expect(result?.newCriticalIssueTitles).toEqual([]);
  });

  it("does not alert on a drop smaller than the threshold", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70 - (SCORE_DROP_THRESHOLD - 1),
      previousCriticalIssues: [],
      newFrictionPoints: [],
    });
    expect(result).toBeNull();
  });

  it("returns an alert when a new high-severity issue appears, even if the score is flat", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70,
      previousCriticalIssues: [{ category: "cta-effectiveness", title: "Weak call-to-action" }],
      newFrictionPoints: [fp("Weak call-to-action"), fp("Slow page load", "high", "performance")],
    });
    expect(result).not.toBeNull();
    expect(result?.scoreDelta).toBe(0);
    expect(result?.newCriticalIssueTitles).toEqual(["Slow page load"]);
  });

  it("ignores medium/low severity issues when checking for new critical issues", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70,
      previousCriticalIssues: [],
      newFrictionPoints: [fp("Minor copy tweak", "med"), fp("Small spacing issue", "low")],
    });
    expect(result).toBeNull();
  });

  it("doesn't count a reworded issue in an area that already has an open critical issue as new", () => {
    // Real case: the weekly scan reworded three open critical issues and raised a false alarm.
    const result = detectMonitoringAlert({
      previousScore: 60,
      newScore: 64,
      previousCriticalIssues: [
        { category: "trust-credibility", title: "No prominent trust signals" },
        { category: "cta-effectiveness", title: "Primary CTA lacks urgency/clarity" },
        { category: "content-hierarchy", title: "No pricing or packages shown" },
      ],
      newFrictionPoints: [
        fp("No trust signals above fold", "high", "trust-credibility"),
        fp("Competing primary CTAs above fold", "high", "cta-effectiveness"),
        fp("Dense hero copy slows scanning", "high", "content-hierarchy"),
      ],
    });
    expect(result).toBeNull();
  });

  it("flags a critical issue in an area that only had lower-severity issues", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70,
      previousCriticalIssues: [{ category: "trust-credibility", title: "No reviews" }],
      newFrictionPoints: [fp("No reviews shown", "high", "trust-credibility"), fp("Checkout form errors", "high", "form-friction")],
    });
    expect(result?.newCriticalIssueTitles).toEqual(["Checkout form errors"]);
  });

  it("matches titles case- and whitespace-insensitively when a category is missing", () => {
    const result = detectMonitoringAlert({
      previousScore: 70,
      newScore: 70,
      previousCriticalIssues: [{ title: "Weak call-to-action " }],
      newFrictionPoints: [fp("weak Call-to-action")],
    });
    expect(result).toBeNull();
  });
});
