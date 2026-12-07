import { describe, it, expect } from "vitest";
import { groupActionItems, normalizeSiteDomain, shortPagePath } from "./actionCenter";
import type { ActionItem } from "./firebase/actionItems";

function item(overrides: Partial<ActionItem>): ActionItem {
  return {
    id: "id",
    userId: "uid-1",
    url: "https://example.com/",
    analysisType: "homepage",
    category: "ux-clarity",
    severity: "high",
    title: "Weak headline",
    description: "d",
    fix: "f",
    impactScore: 50,
    status: "open",
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("shortPagePath", () => {
  it("shows Homepage for the root", () => {
    expect(shortPagePath("https://www.example.com/")).toBe("Homepage");
    expect(shortPagePath("https://example.com")).toBe("Homepage");
  });

  it("drops query strings and hashes", () => {
    expect(shortPagePath("https://automattic.com/work-with-us/job/director/?gh_src=9bef#top")).toBe("/work-with-us/job/director");
  });

  it("returns the input when it isn't a URL", () => {
    expect(shortPagePath("not a url")).toBe("not a url");
  });
});

describe("groupActionItems", () => {
  it("groups by domain, ignoring www", () => {
    const groups = groupActionItems([
      item({ id: "a", url: "https://www.example.com/" }),
      item({ id: "b", url: "https://example.com/pricing", title: "Other" }),
      item({ id: "c", url: "https://other.com/" }),
    ]);
    expect(groups.map((g) => g.domain).sort()).toEqual(["example.com", "other.com"]);
    expect(groups.find((g) => g.domain === "example.com")!.issues).toHaveLength(2);
  });

  it("merges the same issue on the same page across checks", () => {
    const groups = groupActionItems([
      item({ id: "old", title: "Wall of text", url: "https://a.com/job/?gh_src=1", createdAt: "2026-12-01T00:00:00.000Z" }),
      item({ id: "new", title: "Wall Of Text", url: "https://a.com/job?gh_src=2", createdAt: "2026-12-05T00:00:00.000Z" }),
    ]);
    expect(groups[0].issues).toHaveLength(1);
    const issue = groups[0].issues[0];
    expect(issue.ids.sort()).toEqual(["new", "old"]);
    expect(issue.seenCount).toBe(2);
    expect(issue.item.id).toBe("new"); // newest copy is shown
  });

  it("keeps the same title on different pages separate", () => {
    const groups = groupActionItems([
      item({ id: "a", url: "https://a.com/one" }),
      item({ id: "b", url: "https://a.com/two" }),
    ]);
    expect(groups[0].issues).toHaveLength(2);
  });

  it("shows a merged issue as in progress if any copy is", () => {
    const groups = groupActionItems([
      item({ id: "a", status: "open" }),
      item({ id: "b", status: "in_progress" }),
    ]);
    expect(groups[0].issues[0].item.status).toBe("in_progress");
  });

  it("orders issues by impact and sites by their top issue", () => {
    const groups = groupActionItems([
      item({ id: "a1", url: "https://a.com/", title: "A low", impactScore: 30 }),
      item({ id: "b1", url: "https://b.com/", title: "B top", impactScore: 90 }),
      item({ id: "a2", url: "https://a.com/", title: "A high", impactScore: 70 }),
    ]);
    expect(groups.map((g) => g.domain)).toEqual(["b.com", "a.com"]);
    expect(groups[1].issues.map((i) => i.item.title)).toEqual(["A high", "A low"]);
  });

describe("normalizeSiteDomain", () => {
  it("lowercases, trims and drops www.", () => {
    expect(normalizeSiteDomain(" WWW.Example.com ")).toBe("example.com");
  });
  it("decodes an encoded value and survives a bad one", () => {
    expect(normalizeSiteDomain("example.com%2F")).toBe("example.com/");
    expect(normalizeSiteDomain("bad%E0%A4%A")).toBe("bad%e0%a4%a");
  });
});
});
