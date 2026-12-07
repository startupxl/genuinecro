import type { SiteSummary } from "@/lib/firebase/analyses";
import type { ActionItem } from "@/lib/firebase/actionItems";
import { groupActionItems } from "@/lib/actionCenter";

export interface NavSite {
  domain: string;
  score: number;
}

export interface NavSummary {
  sites: NavSite[];
  totalSites: number;
  openIssues: number;
}

export const NAV_MAX_SITES = 5;

export function buildNavSummary(sites: SiteSummary[], items: ActionItem[]): NavSummary {
  const recent = [...sites].sort((a, b) => Date.parse(b.lastAnalyzedAt) - Date.parse(a.lastAnalyzedAt));
  const openIssues = groupActionItems(items.filter((i) => i.status !== "resolved")).reduce(
    (n, g) => n + g.issues.length,
    0
  );
  return {
    sites: recent.slice(0, NAV_MAX_SITES).map((s) => ({ domain: s.domain, score: s.latestScore })),
    totalSites: sites.length,
    openIssues,
  };
}
