import { SCORING_CATEGORIES, INSIGHT_KEYS } from "./analysisPrompt.js";

// Joins the three parallel answers of a page audit (ANALYSIS_PARTS in
// analysisPrompt.js) into the single shape the audit has always had:
// { conversionScore, grade, topIssues, insightSummary, categoryScores, frictionPoints }.
//
// The overall score is the weighted sum of the category scores (the same
// weights the prompt and the built-in analysis use), so it is worked out here
// rather than guessed by any one part. A part that failed leaves its categories
// to `fallback` (the built-in analysis), so the report never silently drops an
// area.

export const MAX_FRICTION_POINTS = 15;

const SEVERITY_RANK = { high: 3, med: 2, medium: 2, low: 1 };

export function gradeFor(score) {
  if (score >= 90) return "Elite";
  if (score >= 75) return "Strong";
  if (score >= 50) return "Needs Optimization";
  if (score >= 30) return "High Friction";
  return "Broken Experience";
}

function scoreOf(value) {
  if (typeof value === "number") return value;
  if (typeof value?.score === "number") return value.score;
  return null;
}

function titleKey(title) {
  return String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// results: [{ part, data }] in ANALYSIS_PARTS order; data is null for a part
// that failed. fallback: the built-in analysis of the same page, used for the
// failed parts' categories (only read when a part failed).
export function mergeAnalysisParts(results, { fallback = null } = {}) {
  const categoryScores = {};
  const points = [];
  const summaries = {};

  for (const { part, data } of results) {
    const source = data ?? fallback?.();
    if (!source) continue;
    const scores = data ? source.categoryScores : source.benchmark?.categoryScores;
    for (const category of part.categories) {
      const value = scores?.[category];
      if (scoreOf(value) !== null) categoryScores[category] = value;
    }
    for (const fp of source.frictionPoints || []) {
      // The built-in analysis covers every category; take only the failed part's.
      if (!data && !part.categories.includes(fp.category)) continue;
      points.push(fp);
    }
    if (data) {
      for (const key of Object.values(INSIGHT_KEYS)) {
        const text = typeof source.insightSummary?.[key] === "string" ? source.insightSummary[key].trim() : "";
        if (text) (summaries[key] ||= []).push(text);
      }
    }
  }

  let weighted = 0;
  let weights = 0;
  for (const [category, value] of Object.entries(categoryScores)) {
    const weight = SCORING_CATEGORIES[category]?.weight ?? 0;
    weighted += scoreOf(value) * weight;
    weights += weight;
  }
  const conversionScore = weights > 0 ? Math.round(weighted / weights) : 50;

  const seen = new Set();
  const frictionPoints = points
    .filter((fp) => {
      const key = titleKey(fp.title);
      if (!key || seen.has(key)) return !key; // keep untitled ones; drop repeats
      seen.add(key);
      return true;
    })
    .sort(
      (a, b) =>
        (Number(b.impactScore) || 0) - (Number(a.impactScore) || 0) ||
        (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0),
    )
    .slice(0, MAX_FRICTION_POINTS);

  const insightSummary = {};
  for (const [key, texts] of Object.entries(summaries)) insightSummary[key] = [...new Set(texts)].join(" ");

  return {
    conversionScore,
    grade: gradeFor(conversionScore),
    topIssues: frictionPoints.slice(0, 3).map((fp) => fp.title).filter(Boolean),
    insightSummary,
    categoryScores,
    frictionPoints,
  };
}
