import { describe, it, expect } from "vitest";
import { runSignificanceTest } from "./stats/abTestStats";
import {
  DEFAULT_TAU,
  shrinkLift,
  valuePerConversion,
  resolveCac,
  checkValuationReady,
  valueTestResult,
} from "./testValuation";

// The worked example in "Valuing A/B test results": a store with 150,000 visits
// a month, 70,000 / 1,750 vs 70,000 / 1,925, $80 orders at 40% margin.
const example = runSignificanceTest({
  controlVisitors: 70000, controlConversions: 1750,
  variantVisitors: 70000, variantConversions: 1925,
});

describe("shrinkLift", () => {
  it("pulls the worked example's +10% to about +6.8% with τ = 5%", () => {
    expect(DEFAULT_TAU).toBe(0.05);
    expect(shrinkLift(0.1, 0.0342)).toBeCloseTo(0.068, 3);
  });

  it("barely moves a precise result and shrinks a noisy one a lot", () => {
    expect(shrinkLift(0.1, 0.005)).toBeCloseTo(0.099, 3);
    expect(shrinkLift(0.1, 0.2)).toBeLessThan(0.01);
  });

  it("keeps the sign of a losing result", () => {
    expect(shrinkLift(-0.1, 0.0342)).toBeCloseTo(-0.068, 3);
  });

  it("returns the observed lift when the standard error is 0", () => {
    expect(shrinkLift(0.1, 0)).toBe(0.1);
  });
});

describe("valuePerConversion", () => {
  it("is the order value when no margin is set, and says so", () => {
    expect(valuePerConversion({ averageOrderValue: 80 })).toEqual({ value: 80, basis: "revenue", includesRepeatOrders: false });
  });

  it("is order value × contribution margin when a margin is set", () => {
    expect(valuePerConversion({ averageOrderValue: 80, contributionMargin: 40 })).toEqual({
      value: 32,
      basis: "contribution",
      includesRepeatOrders: false,
    });
  });

  it("adds repeat buying from new customers: $32 × (1 + 0.6 × 0.8) = $47.36", () => {
    const v = valuePerConversion({
      averageOrderValue: 80,
      contributionMargin: 40,
      newCustomerShare: 60,
      futureOrdersPerNewCustomer: 0.8,
    });
    expect(v.value).toBeCloseTo(47.36, 6);
    expect(v.includesRepeatOrders).toBe(true);
  });

  it("ignores repeat buying unless both of its inputs are set", () => {
    expect(valuePerConversion({ averageOrderValue: 80, contributionMargin: 40, newCustomerShare: 60 }).value).toBe(32);
    expect(valuePerConversion({ averageOrderValue: 80, contributionMargin: 40, futureOrdersPerNewCustomer: 0.8 }).value).toBe(32);
  });
});

describe("resolveCac", () => {
  it("uses CAC when it is given", () => {
    expect(resolveCac({ monthlyVisitors: 150000, averageOrderValue: 80, cac: 31 }, 0.025)).toBe(31);
  });

  it("derives CAC from ad spend ÷ new customers: $70,000 ÷ 2,250 = $31.11", () => {
    const cac = resolveCac({ monthlyVisitors: 150000, averageOrderValue: 80, newCustomerShare: 60, monthlyAdSpend: 70000 }, 0.025);
    expect(cac).toBeCloseTo(31.11, 2);
  });

  it("is unknown from ad spend alone, without the new-customer share", () => {
    expect(resolveCac({ monthlyVisitors: 150000, averageOrderValue: 80, monthlyAdSpend: 70000 }, 0.025)).toBeNull();
  });
});

describe("checkValuationReady", () => {
  it("is ready when both groups reached the planned size and the split is sound", () => {
    expect(checkValuationReady({ controlVisitors: 70000, variantVisitors: 70000, plannedVisitorsPerGroup: 65000 })).toMatchObject({
      ready: true,
      sampleSizeReached: true,
    });
  });

  it("is not ready without a planned sample size", () => {
    const r = checkValuationReady({ controlVisitors: 70000, variantVisitors: 70000, plannedVisitorsPerGroup: undefined });
    expect(r.ready).toBe(false);
    expect(r.sampleSizeReached).toBe(false);
  });

  it("is not ready before either group reaches the planned size", () => {
    const r = checkValuationReady({ controlVisitors: 70000, variantVisitors: 64000, plannedVisitorsPerGroup: 65000 });
    expect(r.ready).toBe(false);
    expect(r.sampleSizeReached).toBe(false);
  });

  it("is not ready when the sample-ratio check fails (p < 0.001)", () => {
    const r = checkValuationReady({ controlVisitors: 50000, variantVisitors: 51500, plannedVisitorsPerGroup: 40000 });
    expect(r.sampleSizeReached).toBe(true);
    expect(r.sampleRatio.passed).toBe(false);
    expect(r.ready).toBe(false);
  });
});

describe("valueTestResult: the worked example", () => {
  const business = { monthlyVisitors: 150000, averageOrderValue: 80, contributionMargin: 40 };
  const v = valueTestResult(example, business);

  it("labels a randomised test as Measured and the basis as contribution", () => {
    expect(v.label).toBe("Measured");
    expect(v.basis).toBe("contribution");
    expect(v.valuePerConversion).toBe(32);
  });

  it("gives a range of +3.3% to +16.7% and an expected lift of 6.8%", () => {
    expect(v.lifts.conservative).toBeCloseTo(0.033, 3);
    expect(v.lifts.observed).toBeCloseTo(0.1, 6);
    expect(v.lifts.expected).toBeCloseTo(0.068, 3);
    expect(v.lifts.upper).toBeCloseTo(0.167, 3);
  });

  it("values the expected lift at about $98,100 a year, at least $47,500", () => {
    expect(v.extraConversionsPerYear.expected).toBeCloseTo(3070, -1);
    expect(v.yearlyValue.expected).toBeGreaterThan(97500);
    expect(v.yearlyValue.expected).toBeLessThan(98500);
    expect(Math.round(v.yearlyValue.conservative / 100) * 100).toBe(47500);
    expect(Math.round(v.yearlyValue.upper / 500) * 500).toBe(240500);
    expect(v.yearlyValue.observed).toBeCloseTo(144000, -1);
  });

  it("gives no ad-budget figures when no CAC or ad spend is set", () => {
    expect(v.adSpend).toBeNull();
  });

  it("counts repeat buying: about $145,000 expected", () => {
    const withRepeat = valueTestResult(example, { ...business, newCustomerShare: 60, futureOrdersPerNewCustomer: 0.8 });
    expect(withRepeat.valuePerConversion).toBeCloseTo(47.36, 6);
    expect(withRepeat.yearlyValue.expected).toBeGreaterThan(144500);
    expect(withRepeat.yearlyValue.expected).toBeLessThan(145800);
  });

  it("says revenue, not contribution, without a margin", () => {
    const revenue = valueTestResult(example, { monthlyVisitors: 150000, averageOrderValue: 80 });
    expect(revenue.basis).toBe("revenue");
    expect(revenue.valuePerConversion).toBe(80);
  });
});

describe("valueTestResult: acquisition cost, kept apart from the value", () => {
  const business = {
    monthlyVisitors: 150000,
    averageOrderValue: 80,
    contributionMargin: 40,
    newCustomerShare: 60,
    monthlyAdSpend: 70000,
  };
  const v = valueTestResult(example, business);

  it("gives the equivalent ad spend: about 1,840 new customers × $31 ≈ $57,000 a year", () => {
    expect(v.adSpend).not.toBeNull();
    expect(v.adSpend!.extraNewCustomersPerYear).toBeCloseTo(1840, -1);
    expect(v.adSpend!.equivalentAdSpendPerYear).toBeGreaterThan(56500);
    expect(v.adSpend!.equivalentAdSpendPerYear).toBeLessThan(57500);
  });

  it("gives the new CAC as old ÷ (1 + expected lift): $31.11 → about $29.13", () => {
    expect(v.adSpend!.cacBefore).toBeCloseTo(31.11, 2);
    expect(v.adSpend!.cacAfter).toBeCloseTo(29.13, 1);
  });

  it("never adds the ad-spend figure to the value", () => {
    const without = valueTestResult(example, { ...business, monthlyAdSpend: undefined });
    expect(v.yearlyValue).toEqual(without.yearlyValue);
  });

  it("gives the new CAC but no equivalent spend when only CAC is known", () => {
    const cacOnly = valueTestResult(example, { monthlyVisitors: 150000, averageOrderValue: 80, cac: 31 });
    expect(cacOnly.adSpend!.cacAfter).toBeCloseTo(31 / 1.068, 1);
    expect(cacOnly.adSpend!.equivalentAdSpendPerYear).toBeNull();
    expect(cacOnly.adSpend!.extraNewCustomersPerYear).toBeNull();
  });
});

describe("valueTestResult: a losing variant", () => {
  it("reports negative values, the loss avoided by not shipping", () => {
    const losing = runSignificanceTest({
      controlVisitors: 70000, controlConversions: 1925,
      variantVisitors: 70000, variantConversions: 1750,
    });
    const v = valueTestResult(losing, { monthlyVisitors: 150000, averageOrderValue: 80, contributionMargin: 40 });
    expect(v.yearlyValue.expected).toBeLessThan(0);
    expect(v.yearlyValue.upper).toBeLessThan(0);
  });
});
