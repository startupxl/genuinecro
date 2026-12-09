import { describe, it, expect } from "vitest";
import { displayableExpectedEffect, computeRevenueWhatIf, hasRevenueInputs } from "./revenueImpact";

describe("displayableExpectedEffect", () => {
  it("returns a plain-language effect unchanged", () => {
    expect(displayableExpectedEffect("More visitors should see the primary CTA without scrolling")).toBe(
      "More visitors should see the primary CTA without scrolling"
    );
  });

  it.each([
    "Could increase conversion by 15-30%",
    "May reduce bounce by 15%",
    "Could lift signups by 12 percent",
    "Up to 2x more clicks",
    "Worth $4,000 a month",
  ])("hides a stored uplift figure: %s", (text) => {
    expect(displayableExpectedEffect(text)).toBeNull();
  });

  it("allows ordinary numbers that aren't uplift claims", () => {
    expect(displayableExpectedEffect("Checkout should fit in 3 steps")).toBe("Checkout should fit in 3 steps");
  });

  it("returns null for empty or missing text", () => {
    expect(displayableExpectedEffect(undefined)).toBeNull();
    expect(displayableExpectedEffect("   ")).toBeNull();
  });
});

describe("computeRevenueWhatIf", () => {
  const settings = { monthlyTraffic: 100000, averageOrderValue: 80, baselineConversionRate: 2.5 };

  it("computes monthly revenue for the user's assumed lift", () => {
    // baseline conversions = 100000 * 0.025 = 2500/month; 2500 * 0.05 * $80 = $10,000
    expect(computeRevenueWhatIf(settings, 5)).toBe(10000);
  });

  it.each([0, -5, Number.NaN])("returns null for a lift of %s", (lift) => {
    expect(computeRevenueWhatIf(settings, lift)).toBeNull();
  });

  it("returns null when any revenue input is missing", () => {
    expect(computeRevenueWhatIf({ averageOrderValue: 80, baselineConversionRate: 2.5 }, 5)).toBeNull();
    expect(computeRevenueWhatIf({ monthlyTraffic: 100000, baselineConversionRate: 2.5 }, 5)).toBeNull();
    expect(computeRevenueWhatIf({ monthlyTraffic: 100000, averageOrderValue: 80 }, 5)).toBeNull();
    expect(computeRevenueWhatIf(null, 5)).toBeNull();
  });
});

describe("hasRevenueInputs", () => {
  it("is true only when traffic, order value and conversion rate are all set", () => {
    expect(hasRevenueInputs({ monthlyTraffic: 1, averageOrderValue: 1, baselineConversionRate: 1 })).toBe(true);
    expect(hasRevenueInputs({ monthlyTraffic: 1, averageOrderValue: 1 })).toBe(false);
    expect(hasRevenueInputs(null)).toBe(false);
  });
});
