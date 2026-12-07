// Server twin of src/lib/monitoringCheck.ts (kept in sync by
// server/lib/mergedAudit.test.js).

export const SCORE_DROP_THRESHOLD = 5;

function normalizeTitle(title) {
  return title.trim().toLowerCase();
}

// Same rule as src/lib/monitoringCheck.ts: alert when the score falls by at
// least SCORE_DROP_THRESHOLD points, or a high-severity issue appears in a
// category with no open critical issue (and whose title matches none of them).
// Audits word findings differently each run, so titles alone cause false alarms.
export function detectMonitoringAlert({ previousScore, newScore, previousCriticalIssues, newFrictionPoints }) {
  const scoreDelta = newScore - previousScore;
  const scoreDropped = scoreDelta <= -SCORE_DROP_THRESHOLD;

  const knownCategories = new Set(previousCriticalIssues.map((i) => i.category).filter(Boolean));
  const knownTitles = new Set(previousCriticalIssues.map((i) => normalizeTitle(i.title)));
  const newCriticalIssueTitles = newFrictionPoints
    .filter(
      (fp) =>
        fp.severity === "high" &&
        !knownCategories.has(fp.category) &&
        !knownTitles.has(normalizeTitle(fp.title))
    )
    .map((fp) => fp.title);

  if (!scoreDropped && newCriticalIssueTitles.length === 0) return null;
  return { scoreDelta, newCriticalIssueTitles };
}
