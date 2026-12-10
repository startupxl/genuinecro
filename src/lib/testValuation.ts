import { checkSampleRatio, type SampleRatioCheckResult, type SignificanceTestResult } from "./stats/abTestStats";

/**
 * Turns an A/B test result into money, following "Valuing A/B test results:
 * measurement, attribution and the maths":
 *
 *   value a year = monthly visitors × 12 × baseline rate × lift × value per conversion
 *
 * for three lifts: the low end of the confidence range (conservative), the
 * observed lift shrunk toward zero for the winner's curse (expected), and the
 * high end (upper). Acquisition cost is never part of the value: it is only a
 * way to restate the same customers in budget terms.
 *
 * Audits do not use this: before a test runs the lift is the owner's
 * assumption, so they keep `computeRevenueWhatIf` (revenueImpact.ts).
 */

/** How widely true effects vary, as a relative lift. An assumption until an account has ~20 finished tests. */
export const DEFAULT_TAU = 0.05;

/** Every money figure says where its lift came from. */
export type EvidenceLabel = "Measured" | "Estimated" | "What-if";

/** "contribution" only when a margin was entered; otherwise it is revenue, before costs. */
export type ValueBasis = "contribution" | "revenue";

/** Business inputs. Percentages are whole numbers (40 for 40%), as in SiteSettings. */
export interface BusinessInputs {
  /** Visitors a month to the tested page. */
  monthlyVisitors: number;
  averageOrderValue: number;
  /** Contribution margin, %: what is kept from an order after goods, shipping, fees and returns. */
  contributionMargin?: number;
  /** Share of orders from new customers, %. */
  newCustomerShare?: number;
  /** Further orders a new customer places. */
  futureOrdersPerNewCustomer?: number;
  /** Cost to acquire a new customer. Takes priority over monthlyAdSpend. */
  cac?: number;
  /** Ad spend a month; with newCustomerShare it gives CAC. */
  monthlyAdSpend?: number;
}

function positive(n: number | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function nonNegative(n: number | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}

/**
 * Shrinks an observed relative lift toward zero by how noisy it is:
 * observed × τ² ÷ (τ² + SE²). Both lift and SE are fractions (0.1 for 10%).
 */
export function shrinkLift(observedLift: number, standardError: number, tau = DEFAULT_TAU): number {
  const tau2 = tau * tau;
  const se2 = standardError * standardError;
  if (tau2 + se2 === 0) return 0;
  return observedLift * (tau2 / (tau2 + se2));
}

export interface ConversionValue {
  value: number;
  basis: ValueBasis;
  includesRepeatOrders: boolean;
}

/** AOV × margin × (1 + new-customer share × future orders per new customer). */
export function valuePerConversion(
  inputs: Pick<BusinessInputs, "averageOrderValue" | "contributionMargin" | "newCustomerShare" | "futureOrdersPerNewCustomer">
): ConversionValue {
  const hasMargin = positive(inputs.contributionMargin) && inputs.contributionMargin <= 100;
  const margin = hasMargin ? inputs.contributionMargin! / 100 : 1;
  const includesRepeatOrders =
    nonNegative(inputs.newCustomerShare) &&
    inputs.newCustomerShare <= 100 &&
    positive(inputs.futureOrdersPerNewCustomer);
  const repeatFactor = includesRepeatOrders ? 1 + (inputs.newCustomerShare! / 100) * inputs.futureOrdersPerNewCustomer! : 1;
  return {
    value: inputs.averageOrderValue * margin * repeatFactor,
    basis: hasMargin ? "contribution" : "revenue",
    includesRepeatOrders,
  };
}

/**
 * CAC as given, or monthly ad spend ÷ new customers a month (visitors ×
 * baseline rate × new-customer share). Null when neither can be worked out.
 */
export function resolveCac(inputs: BusinessInputs, baselineRate: number): number | null {
  if (positive(inputs.cac)) return inputs.cac;
  if (!positive(inputs.monthlyAdSpend) || !positive(inputs.newCustomerShare) || inputs.newCustomerShare > 100) return null;
  const newCustomersPerMonth = inputs.monthlyVisitors * baselineRate * (inputs.newCustomerShare / 100);
  return newCustomersPerMonth > 0 ? inputs.monthlyAdSpend / newCustomersPerMonth : null;
}

export interface ValuationReadiness {
  /** Money may be shown only when this is true. */
  ready: boolean;
  plannedVisitorsPerGroup: number | null;
  sampleSizeReached: boolean;
  sampleRatio: SampleRatioCheckResult;
}

/**
 * No money until the planned sample size was reached in both groups and the
 * group sizes pass the sample-ratio check (chi-square p ≥ 0.001).
 */
export function checkValuationReady(input: {
  controlVisitors: number;
  variantVisitors: number;
  plannedVisitorsPerGroup: number | null | undefined;
  expectedControlShare?: number;
}): ValuationReadiness {
  const planned = positive(input.plannedVisitorsPerGroup ?? undefined) ? input.plannedVisitorsPerGroup! : null;
  const sampleSizeReached =
    planned !== null && input.controlVisitors >= planned && input.variantVisitors >= planned;
  const sampleRatio = checkSampleRatio(input.controlVisitors, input.variantVisitors, input.expectedControlShare);
  return {
    ready: sampleSizeReached && sampleRatio.passed,
    plannedVisitorsPerGroup: planned,
    sampleSizeReached,
    sampleRatio,
  };
}

export interface LiftSet {
  conservative: number;
  expected: number;
  /** The raw lift, before correcting for the winner's curse. Shown only for contrast. */
  observed: number;
  upper: number;
}

export interface AdSpendEquivalent {
  /** Extra new customers a year at the expected lift; null without the new-customer share. */
  extraNewCustomersPerYear: number | null;
  /** What those customers would cost through ads. The same customers as the value: never add the two. */
  equivalentAdSpendPerYear: number | null;
  cacBefore: number;
  /** old CAC ÷ (1 + expected lift): the same spend now brings in more customers. */
  cacAfter: number;
}

export interface TestValuation {
  label: EvidenceLabel;
  basis: ValueBasis;
  valuePerConversion: number;
  includesRepeatOrders: boolean;
  /** The test's control rate, as a fraction. */
  baselineRate: number;
  visitorsPerYear: number;
  tau: number;
  /** Relative lifts, as fractions. */
  lifts: LiftSet;
  extraConversionsPerYear: LiftSet;
  yearlyValue: LiftSet;
  adSpend: AdSpendEquivalent | null;
}

/**
 * Values a randomised test. The baseline rate is the test's own control rate.
 * Readiness (sample size, sample ratio) is checked separately with
 * `checkValuationReady`; callers must not show these figures until it passes.
 */
export function valueTestResult(
  test: Pick<SignificanceTestResult, "controlRate" | "relativeLift" | "relativeLiftInterval" | "unpooledStandardError">,
  business: BusinessInputs,
  options: { tau?: number; label?: EvidenceLabel } = {}
): TestValuation {
  const tau = options.tau ?? DEFAULT_TAU;
  const baselineRate = test.controlRate / 100;
  const relativeSE = baselineRate > 0 ? test.unpooledStandardError / test.controlRate : 0;
  const observed = test.relativeLift / 100;

  const lifts: LiftSet = {
    conservative: test.relativeLiftInterval.low / 100,
    expected: shrinkLift(observed, relativeSE, tau),
    observed,
    upper: test.relativeLiftInterval.high / 100,
  };

  const visitorsPerYear = business.monthlyVisitors * 12;
  const baselineConversionsPerYear = visitorsPerYear * baselineRate;
  const perConversion = valuePerConversion(business);

  const map = (f: (lift: number) => number): LiftSet => ({
    conservative: f(lifts.conservative),
    expected: f(lifts.expected),
    observed: f(lifts.observed),
    upper: f(lifts.upper),
  });
  const extraConversionsPerYear = map((lift) => baselineConversionsPerYear * lift);
  const yearlyValue = map((lift) => baselineConversionsPerYear * lift * perConversion.value);

  let adSpend: AdSpendEquivalent | null = null;
  const cac = resolveCac(business, baselineRate);
  if (cac !== null) {
    const hasShare = nonNegative(business.newCustomerShare) && business.newCustomerShare <= 100;
    const extraNewCustomersPerYear = hasShare
      ? extraConversionsPerYear.expected * (business.newCustomerShare! / 100)
      : null;
    adSpend = {
      extraNewCustomersPerYear,
      equivalentAdSpendPerYear: extraNewCustomersPerYear === null ? null : extraNewCustomersPerYear * cac,
      cacBefore: cac,
      cacAfter: 1 + lifts.expected > 0 ? cac / (1 + lifts.expected) : cac,
    };
  }

  return {
    label: options.label ?? "Measured",
    basis: perConversion.basis,
    valuePerConversion: perConversion.value,
    includesRepeatOrders: perConversion.includesRepeatOrders,
    baselineRate,
    visitorsPerYear,
    tau,
    lifts,
    extraConversionsPerYear,
    yearlyValue,
    adSpend,
  };
}
