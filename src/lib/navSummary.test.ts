import { describe, it, expect } from "vitest";
import { buildNavSummary } from "./navSummary";
import type { SiteSummary } from "@/lib/firebase/analyses";
import type { ActionItem } from "@/lib/firebase/actionItems";

const site = (domain: string, latestScore: number, lastAnalyzedAt: string): SiteSummary => ({
  domain, latestScore, previousScore: null, scoreDelta: null, lastAnalyzedAt, analysisCount: 1,
});

const item = (id: string, url: string, title: string, status: ActionItem["status"] = "open"): ActionItem => ({
  id, userId: "u", url, analysisType: "homepage", category: "cta", severity: "high", title,
  description: "d", fix: "f", impactScore: 50, status, createdAt: "2026-12-01T00:00:00Z",
});

describe("buildNavSummary", () => {
  it("lists the most recently checked sites first, capped at five, and reports the total", () => {
    const sites = ["a", "b", "c", "d", "e", "f"].map((d, i) => site(`${d}.com`, 60 + i, `2026-12-0${i + 1}T00:00:00Z`));
    const summary = buildNavSummary(sites, []);
    expect(summary.sites.map((s) => s.domain)).toEqual(["f.com", "e.com", "d.com", "c.com", "b.com"]);
    expect(summary.sites[0].score).toBe(65);
    expect(summary.totalSites).toBe(6);
  });

  it("counts open issues the way the Action center does: duplicates of one issue count once", () => {
    const items = [
      item("1", "https://a.com/", "Weak headline"),
      item("2", "https://www.a.com/", "Weak headline"),
      item("3", "https://a.com/pricing", "No trust signals", "in_progress"),
    ];
    expect(buildNavSummary([], items).openIssues).toBe(2);
  });

  it("ignores resolved issues", () => {
    expect(buildNavSummary([], [item("1", "https://a.com/", "Done thing", "resolved")]).openIssues).toBe(0);
  });
});
