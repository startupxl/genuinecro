import type { ActionItem } from "@/lib/firebase/actionItems";
import type { AnalysisRecord } from "@/lib/firebase/analyses";
import type { MonitoringAlert } from "@/lib/firebase/monitoringAlerts";
import { getDomain } from "@/lib/dashboardMetrics";

/** What changed for one site between its latest audit and the one before it. */
export interface SiteChanges {
  latestScore: number | null;
  previousScore: number | null;
  /** latest - previous; null with fewer than two audits. */
  scoreDelta: number | null;
  lastCheckedAt: string | null;
  previousCheckedAt: string | null;
  /** Issues for the site created after the previous audit. */
  newIssues: number;
  /** Of those, severity "high". */
  newCritical: number;
  /** Issues resolved after the previous audit. */
  fixedIssues: number;
  /** New critical issue titles from monitoring alerts newer than the previous audit. */
  alertCriticalTitles: string[];
}

const time = (iso: string) => new Date(iso).getTime();

export function buildSiteChanges(
  domain: string,
  analyses: AnalysisRecord[],
  items: ActionItem[],
  alerts: MonitoringAlert[]
): SiteChanges {
  const audits = analyses
    .filter((a) => a.analysisType !== "technical" && getDomain(a.url) === domain)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt));
  const latest = audits[0] ?? null;
  const previous = audits[1] ?? null;

  const changes: SiteChanges = {
    latestScore: latest?.conversionScore ?? null,
    previousScore: previous?.conversionScore ?? null,
    scoreDelta: latest && previous ? latest.conversionScore - previous.conversionScore : null,
    lastCheckedAt: latest?.createdAt ?? null,
    previousCheckedAt: previous?.createdAt ?? null,
    newIssues: 0,
    newCritical: 0,
    fixedIssues: 0,
    alertCriticalTitles: [],
  };
  if (!previous) return changes;

  const since = time(previous.createdAt);
  const siteItems = items.filter((i) => getDomain(i.url) === domain);
  const created = siteItems.filter((i) => time(i.createdAt) > since);
  changes.newIssues = created.length;
  changes.newCritical = created.filter((i) => i.severity === "high").length;
  changes.fixedIssues = siteItems.filter(
    (i) => i.status === "resolved" && i.resolvedAt && time(i.resolvedAt) > since
  ).length;

  const titles = alerts
    .filter((a) => a.domain === domain && time(a.createdAt) > since)
    .flatMap((a) => a.newCriticalIssueTitles ?? []);
  changes.alertCriticalTitles = [...new Set(titles)];
  return changes;
}

/** One-line summary for the Dashboard's site rows; "" before there are two audits. */
export function summarizeSiteChanges(c: SiteChanges): string {
  if (c.scoreDelta === null) return "";
  const parts: string[] = [];
  if (c.scoreDelta < 0) parts.push(`Score down ${-c.scoreDelta}`);
  if (c.scoreDelta > 0) parts.push(`Score up ${c.scoreDelta}`);
  if (c.newCritical > 0) parts.push(`${c.newCritical} new critical`);
  else if (c.newIssues > 0) parts.push(`${c.newIssues} new issue${c.newIssues === 1 ? "" : "s"}`);
  if (c.fixedIssues > 0) parts.push(`${c.fixedIssues} fixed`);
  return parts.length > 0 ? parts.join(" · ") : "No change since last check";
}
