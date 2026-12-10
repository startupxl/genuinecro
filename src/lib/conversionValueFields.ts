/**
 * Optional per-site inputs for what one extra conversion is worth, used to
 * value A/B test results (testValuation.ts). Kept apart from the Firestore
 * module so UI code and tests can use the list without loading Firebase.
 */
export const CONVERSION_VALUE_FIELDS = [
  "contributionMargin",
  "newCustomerShare",
  "futureOrdersPerNewCustomer",
  "monthlyAdSpend",
  "cac",
] as const;

export type ConversionValueField = (typeof CONVERSION_VALUE_FIELDS)[number];
