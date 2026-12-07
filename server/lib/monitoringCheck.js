// Server twin of src/lib/monitoringCheck.ts (kept in sync by
// server/lib/mergedAudit.test.js).

export const SCORE_DROP_THRESHOLD = 5;

// Same rule as src/lib/monitoringCheck.ts: alert when the score falls by at
// least SCORE_DROP_THRESHOLD points, or a high-severity issue appears whose
// title wasn't already among the site's open critical action items.
export function detectMonitoringAlert({ previousScore, newScore, previousCriticalTitles, newFrictionPoints }) {
  const scoreDelta = newScore - previousScore;
  const scoreDropped = scoreDelta <= -SCORE_DROP_THRESHOLD;

  const previousSet = new Set(previousCriticalTitles);
  const newCriticalIssueTitles = newFrictionPoints
    .filter((fp) => fp.severity === "high" && !previousSet.has(fp.title))
    .map((fp) => fp.title);

  if (!scoreDropped && newCriticalIssueTitles.length === 0) return null;
  return { scoreDelta, newCriticalIssueTitles };
}
