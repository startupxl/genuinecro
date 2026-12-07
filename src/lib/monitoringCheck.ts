import type { FrictionPointInput } from "./firebase/actionItems";

export const SCORE_DROP_THRESHOLD = 5;

/** An open high-severity issue the site already had before this check. */
export interface KnownCriticalIssue {
  category?: string;
  title: string;
}

export interface MonitoringAlertInput {
  previousScore: number;
  newScore: number;
  previousCriticalIssues: KnownCriticalIssue[];
  newFrictionPoints: FrictionPointInput[];
}

export interface MonitoringAlertResult {
  scoreDelta: number;
  newCriticalIssueTitles: string[];
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase();
}

/**
 * Alert when the score falls by at least SCORE_DROP_THRESHOLD points, or a
 * high-severity issue appears in an area the site had no open critical issue in.
 *
 * Each audit words its findings afresh ("No prominent trust signals" one week,
 * "No trust signals above fold" the next), so exact titles can't tell a new
 * problem from an old one. The category can: a critical finding only counts as
 * new when its category had no open critical issue (or its title matches none).
 */
export function detectMonitoringAlert(input: MonitoringAlertInput): MonitoringAlertResult | null {
  const { previousScore, newScore, previousCriticalIssues, newFrictionPoints } = input;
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
