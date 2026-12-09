import type { SiteSettings } from "./firebase/siteSettings";

// An issue's expected effect must be plain language: no uplift percentages,
// multipliers or money figures. Nobody can know those before a test runs.
// Older analyses stored AI-invented ones ("Could increase conversion by
// 20-40%"), so anything carrying a figure is hidden rather than shown as fact.
const NUMERIC_CLAIM = /%|\bper\s?cent\b|\d+(?:\.\d+)?\s*(?:x|times)\b|[$€£]\s*\d/i;

export function displayableExpectedEffect(text: string | undefined | null): string | null {
  const trimmed = text?.trim();
  if (!trimmed || NUMERIC_CLAIM.test(trimmed)) return null;
  return trimmed;
}

/**
 * Monthly revenue if conversion rose by `liftPercent` (relative). The lift is
 * the user's own assumption: GenuineCRO never supplies one.
 */
export function computeRevenueWhatIf(
  settings: SiteSettings | null | undefined,
  liftPercent: number
): number | null {
  if (!settings) return null;
  const { monthlyTraffic, averageOrderValue, baselineConversionRate } = settings;
  if (!monthlyTraffic || !averageOrderValue || !baselineConversionRate) return null;
  if (!Number.isFinite(liftPercent) || liftPercent <= 0) return null;

  const baselineConversions = monthlyTraffic * (baselineConversionRate / 100);
  return Math.round(baselineConversions * (liftPercent / 100) * averageOrderValue);
}

export function hasRevenueInputs(settings: SiteSettings | null | undefined): boolean {
  return !!settings?.monthlyTraffic && !!settings.averageOrderValue && !!settings.baselineConversionRate;
}
