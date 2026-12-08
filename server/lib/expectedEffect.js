// Mirrors src/lib/revenueImpact.ts displayableExpectedEffect: an issue's
// expected effect is plain language only. If the model still puts an uplift
// figure in it ("Could increase conversion by 15-25%"), drop it rather than
// present an invented number as a finding.
const NUMERIC_CLAIM = /%|\bper\s?cent\b|\d+(?:\.\d+)?\s*(?:x|times)\b|[$€£]\s*\d/i;

export function sanitizeExpectedEffect(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed || NUMERIC_CLAIM.test(trimmed)) return "";
  return trimmed;
}
