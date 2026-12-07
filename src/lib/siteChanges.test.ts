import { describe, it, expect } from "vitest";
import { buildSiteChanges, summarizeSiteChanges } from "./siteChanges";
import type { ActionItem } from "./firebase/actionItems";
import type { AnalysisRecord } from "./firebase/analyses";
import type { MonitoringAlert } from "./firebase/monitoringAlerts";

function audit(url: string, score: number, createdAt: string, analysisType = "homepage"): AnalysisRecord {
  return { url, analysisType, device: "desktop", conversionScore: score, createdAt };
}

function item(overrides: Partial<ActionItem>): ActionItem {
  return {
    id: "id",
    userId: "uid-1",
    url: "https://example.com/",
    analysisType: "homepage",
    category: "ux-clarity",
    severity: "low",
    title: "Weak headline",
    description: "d",
    fix: "f",
    impactScore: 50,
    status: "open",
    createdAt: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
}

function alert(domain: string, createdAt: string, titles: string[]): MonitoringAlert {
  return {
    id: createdAt,
    userId: "uid-1",
    domain,
    previousScore: 66,
    newScore: 62,
    scoreDelta: -4,
    newCriticalIssueTitles: titles,
    createdAt,
  };
}

const PREV = "2026-12-01T00:00:00.000Z";
const LATEST = "2026-12-06T00:00:00.000Z";
const twoAudits = [audit("https://example.com/", 66, PREV), audit("https://example.com/", 62, LATEST)];

describe("buildSiteChanges", () => {
  it("score delta uses latest two non-technical audits of the domain", () => {
    const analyses = [
      ...twoAudits,
      audit("https://example.com/", 90, "2026-12-07T00:00:00.000Z", "technical"),
      audit("https://other.com/", 10, "2026-12-07T00:00:00.000Z"),
    ];
    const c = buildSiteChanges("example.com", analyses, [], []);
    expect(c.latestScore).toBe(62);
    expect(c.previousScore).toBe(66);
    expect(c.scoreDelta).toBe(-4);
    expect(c.lastCheckedAt).toBe(LATEST);
    expect(c.previousCheckedAt).toBe(PREV);
  });

  it("treats www and bare domain as the same site", () => {
    const analyses = [audit("https://www.example.com/", 50, PREV), audit("https://example.com/pricing", 55, LATEST)];
    expect(buildSiteChanges("example.com", analyses, [], []).scoreDelta).toBe(5);
  });

  it("handles a single audit", () => {
    const c = buildSiteChanges("example.com", [audit("https://example.com/", 62, LATEST)], [item({})], []);
    expect(c.previousScore).toBeNull();
    expect(c.scoreDelta).toBeNull();
    expect(c.newIssues).toBe(0);
    expect(c.fixedIssues).toBe(0);
    expect(summarizeSiteChanges(c)).toBe("");
  });

  it("handles no audits", () => {
    const c = buildSiteChanges("example.com", [], [], []);
    expect(c.latestScore).toBeNull();
    expect(c.lastCheckedAt).toBeNull();
  });

  it("counts new, new critical and fixed since the last check", () => {
    const items = [
      item({ id: "a", title: "Wall of text", severity: "high", createdAt: "2026-12-06T00:00:05.000Z" }),
      item({ id: "b", title: "Slow page", severity: "med", createdAt: "2026-12-06T00:00:05.000Z" }),
      item({ id: "c", createdAt: "2026-11-20T00:00:00.000Z" }),
      item({ id: "d", status: "resolved", createdAt: "2026-11-20T00:00:00.000Z", resolvedAt: "2026-12-03T00:00:00.000Z" }),
      item({ id: "e", url: "https://other.com/", severity: "high", createdAt: "2026-12-05T00:00:00.000Z" }),
    ];
    const c = buildSiteChanges("example.com", twoAudits, items, []);
    expect(c.newIssues).toBe(2);
    expect(c.newCritical).toBe(1);
    expect(c.fixedIssues).toBe(1);
  });

  it("lists critical titles only from alerts of the latest check", () => {
    const alerts = [
      alert("example.com", "2026-11-25T00:00:00.000Z", ["Old"]),
      alert("example.com", "2026-12-06T00:00:00.000Z", ["Wall of text", "Wall of text"]),
      alert("other.com", "2026-12-06T00:00:00.000Z", ["Elsewhere"]),
    ];
    expect(buildSiteChanges("example.com", twoAudits, [], alerts).alertCriticalTitles).toEqual(["Wall of text"]);
  });
});

describe("summarizeSiteChanges", () => {
  const base = buildSiteChanges("example.com", twoAudits, [], []);

  it("joins score, new critical and fixed", () => {
    expect(summarizeSiteChanges({ ...base, scoreDelta: -4, newIssues: 1, newCritical: 1, fixedIssues: 2 })).toBe(
      "Score down 4 · 1 new critical · 2 fixed"
    );
  });

  it("says no change when nothing moved", () => {
    expect(summarizeSiteChanges({ ...base, scoreDelta: 0 })).toBe("No change since last check");
  });

  it("uses new issues when none are critical", () => {
    expect(summarizeSiteChanges({ ...base, scoreDelta: 3, newIssues: 2, newCritical: 0 })).toBe("Score up 3 · 2 new issues");
  });
});

describe("buildSiteChanges with the real write order", () => {
  // Each audit saves its record first, then its issues and alert a few seconds later.
  const A = "2026-12-01T10:00:00.000Z";
  const A_ITEMS = "2026-12-01T10:00:05.000Z";
  const A_ALERT = "2026-12-01T10:00:06.000Z";
  const B = "2026-12-06T10:00:00.000Z";
  const B_ITEMS = "2026-12-06T10:00:05.000Z";
  const B_ALERT = "2026-12-06T10:00:06.000Z";
  const analyses = [audit("https://example.com/", 66, A), audit("https://example.com/", 62, B)];

  it("only counts issues the latest audit found for the first time", () => {
    const items = [
      item({ id: "a1", title: "Wall of text", severity: "high", createdAt: A_ITEMS }),
      item({ id: "a2", title: "Weak CTA", severity: "high", createdAt: A_ITEMS }),
      item({ id: "b1", title: "Wall of text", severity: "high", createdAt: B_ITEMS }),
      item({ id: "b2", title: "weak cta ", severity: "high", createdAt: B_ITEMS }),
      item({ id: "b3", title: "No trust signals", severity: "med", createdAt: B_ITEMS }),
    ];
    const c = buildSiteChanges("example.com", analyses, items, []);
    expect(c.newIssues).toBe(1);
    expect(c.newCritical).toBe(0);
  });

  it("only lists alerts from the latest check", () => {
    const alerts = [alert("example.com", A_ALERT, ["Old"]), alert("example.com", B_ALERT, ["Wall of text"])];
    expect(buildSiteChanges("example.com", analyses, [], alerts).alertCriticalTitles).toEqual(["Wall of text"]);
  });
});

