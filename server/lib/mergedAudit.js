import { analyzePage } from "./pageAudit.js";
import { technicalAudit } from "./technicalAudit.js";

export { detectMonitoringAlert, SCORE_DROP_THRESHOLD } from "./monitoringCheck.js";

// Server-side twin of src/lib/mergedAudit.ts and src/lib/conversionGoals.ts
// (computeGoalWeightedScore), for the scheduled
// monitoring job. The browser runs the same pipeline through the HTTP routes;
// here we call the route's functions directly.
//
// KEEP IN SYNC: server/lib/mergedAudit.test.js runs these against the src/
// versions and fails if the scores or alerts ever differ.

const TECHNICAL_WEIGHT = 0.15;
const CONVERSION_WEIGHT = 0.85;

export const DEFAULT_CATEGORY_WEIGHTS = {
  "content-hierarchy": 0.10,
  navigation: 0.10,
  performance: 0.12,
  accessibility: 0.08,
  "visual-friction": 0.08,
  "ux-friction": 0.12,
  "trust-credibility": 0.15,
  "form-friction": 0.10,
  "cta-effectiveness": 0.10,
  "checkout-friction": 0.05,
};

export const GOAL_CATEGORY_WEIGHTS = {
  purchase: {
    "content-hierarchy": 0.06, navigation: 0.06, performance: 0.10, accessibility: 0.05,
    "visual-friction": 0.06, "ux-friction": 0.10, "trust-credibility": 0.18, "form-friction": 0.06,
    "cta-effectiveness": 0.13, "checkout-friction": 0.20,
  },
  subscription: {
    "content-hierarchy": 0.09, navigation: 0.07, performance: 0.10, accessibility: 0.06,
    "visual-friction": 0.06, "ux-friction": 0.10, "trust-credibility": 0.17, "form-friction": 0.14,
    "cta-effectiveness": 0.15, "checkout-friction": 0.06,
  },
  demo_request: {
    "content-hierarchy": 0.09, navigation: 0.07, performance: 0.08, accessibility: 0.05,
    "visual-friction": 0.05, "ux-friction": 0.09, "trust-credibility": 0.18, "form-friction": 0.17,
    "cta-effectiveness": 0.17, "checkout-friction": 0.05,
  },
  trial_signup: {
    "content-hierarchy": 0.10, navigation: 0.08, performance: 0.09, accessibility: 0.06,
    "visual-friction": 0.06, "ux-friction": 0.10, "trust-credibility": 0.12, "form-friction": 0.16,
    "cta-effectiveness": 0.18, "checkout-friction": 0.05,
  },
  lead_form: {
    "content-hierarchy": 0.08, navigation: 0.07, performance: 0.08, accessibility: 0.05,
    "visual-friction": 0.05, "ux-friction": 0.09, "trust-credibility": 0.19, "form-friction": 0.20,
    "cta-effectiveness": 0.14, "checkout-friction": 0.05,
  },
  newsletter_signup: {
    "content-hierarchy": 0.12, navigation: 0.08, performance: 0.10, accessibility: 0.06,
    "visual-friction": 0.07, "ux-friction": 0.11, "trust-credibility": 0.09, "form-friction": 0.15,
    "cta-effectiveness": 0.16, "checkout-friction": 0.06,
  },
  content_download: {
    "content-hierarchy": 0.17, navigation: 0.08, performance: 0.09, accessibility: 0.06,
    "visual-friction": 0.06, "ux-friction": 0.10, "trust-credibility": 0.08, "form-friction": 0.13,
    "cta-effectiveness": 0.17, "checkout-friction": 0.06,
  },
  webinar_registration: {
    "content-hierarchy": 0.13, navigation: 0.07, performance: 0.08, accessibility: 0.05,
    "visual-friction": 0.06, "ux-friction": 0.09, "trust-credibility": 0.14, "form-friction": 0.16,
    "cta-effectiveness": 0.17, "checkout-friction": 0.05,
  },
};

export function computeGoalWeightedScore(categoryScores, goal) {
  const weights = goal && goal.type !== "custom" ? GOAL_CATEGORY_WEIGHTS[goal.type] : DEFAULT_CATEGORY_WEIGHTS;
  let weightedSum = 0;
  let totalWeight = 0;
  for (const [category, weight] of Object.entries(weights ?? DEFAULT_CATEGORY_WEIGHTS)) {
    const score = categoryScores[category];
    if (score === undefined) continue;
    weightedSum += score * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;
}

export function extractCategoryScores(benchmark) {
  const scores = {};
  if (!benchmark?.categoryScores) return scores;
  for (const [category, categoryScore] of Object.entries(benchmark.categoryScores)) {
    if (categoryScore) scores[category] = categoryScore.score;
  }
  return scores;
}

export function combineScores(technicalScore, conversionScore) {
  if (technicalScore === null) return conversionScore;
  return Math.round(technicalScore * TECHNICAL_WEIGHT + conversionScore * CONVERSION_WEIGHT);
}

// Mirrors runMergedAudit in src/lib/mergedAudit.ts.
export async function runMergedAudit(url, type, device, goal = null, siteType) {
  const conversionResult = await analyzePage({ url, analysisType: type, device, siteType });

  const categoryScores = extractCategoryScores(conversionResult.benchmark);
  const rawConversionScore = conversionResult.conversionScore ?? conversionResult.benchmark.overallScore;
  const conversionScore = Object.keys(categoryScores).length > 0
    ? computeGoalWeightedScore(categoryScores, goal)
    : rawConversionScore;

  let technicalScore = null;
  let technicalIssues = [];
  try {
    const technicalResult = await technicalAudit(url);
    technicalScore = technicalResult.technicalScore;
    technicalIssues = technicalResult.issues;
  } catch (err) {
    console.error("Technical audit failed, using conversion score alone:", err);
  }

  return {
    url,
    analysisType: type,
    device,
    conversionScore: combineScores(technicalScore, conversionScore),
    technicalScore,
    categoryScores,
    benchmark: conversionResult.benchmark,
    frictionPoints: [...conversionResult.frictionPoints, ...technicalIssues],
    conversionGoal: goal,
  };
}
