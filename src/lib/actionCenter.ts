import type { ActionItem } from "./firebase/actionItems";
import { getDomain } from "./dashboardMetrics";

/** One issue as shown in the Action center: duplicates from repeat checks merged into one. */
export interface MergedIssue {
  /** The newest copy, used for display (status is the most advanced across copies). */
  item: ActionItem;
  /** Every stored copy, so a status change can be applied to all of them. */
  ids: string[];
  seenCount: number;
}

export interface SiteIssues {
  domain: string;
  issues: MergedIssue[];
}

/** "https://a.com/job/?x=1#y" -> "/job"; the root -> "Homepage". */
export function shortPagePath(url: string): string {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    return path === "" ? "Homepage" : path;
  } catch {
    return url;
  }
}

function pageKey(url: string): string {
  return `${getDomain(url)}${shortPagePath(url)}`;
}

/** A site name from a URL path or query: decoded, trimmed, lowercased, without "www.". */
export function normalizeSiteDomain(raw: string): string {
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    // Keep the raw value when it isn't valid percent-encoding.
  }
  return value.trim().toLowerCase().replace(/^www\./, "");
}

/** Same page + same title = the same issue, however many checks saved it. */
export function issueKey(item: Pick<ActionItem, "url" | "title">): string {
  return `${pageKey(item.url)}::${item.title.trim().toLowerCase()}`;
}

const statusRank: Record<ActionItem["status"], number> = { open: 0, in_progress: 1, resolved: 2 };

export function groupActionItems(items: ActionItem[]): SiteIssues[] {
  const merged = new Map<string, { copies: ActionItem[] }>();
  for (const it of items) {
    const key = issueKey(it);
    const entry = merged.get(key);
    if (entry) entry.copies.push(it);
    else merged.set(key, { copies: [it] });
  }

  const bySite = new Map<string, MergedIssue[]>();
  for (const { copies } of merged.values()) {
    const newest = copies.reduce((a, b) => (Date.parse(b.createdAt) > Date.parse(a.createdAt) ? b : a));
    const status = copies.reduce<ActionItem["status"]>(
      (s, c) => (statusRank[c.status] > statusRank[s] ? c.status : s),
      "open"
    );
    const issue: MergedIssue = {
      item: { ...newest, status, impactScore: Math.max(...copies.map((c) => c.impactScore ?? 0)) },
      ids: copies.map((c) => c.id),
      seenCount: copies.length,
    };
    const domain = getDomain(newest.url);
    const list = bySite.get(domain) ?? [];
    list.push(issue);
    bySite.set(domain, list);
  }

  const groups: SiteIssues[] = [...bySite.entries()].map(([domain, issues]) => ({
    domain,
    issues: issues.sort((a, b) => b.item.impactScore - a.item.impactScore),
  }));
  return groups.sort((a, b) => (b.issues[0]?.item.impactScore ?? 0) - (a.issues[0]?.item.impactScore ?? 0));
}
