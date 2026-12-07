import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.unmock("@/hooks/useNavSummary");

const getRecentAnalyses = vi.fn();
const getActiveActionItems = vi.fn();
vi.mock("@/lib/firebase/analyses", () => ({
  getRecentAnalyses: (...a: unknown[]) => getRecentAnalyses(...a),
  groupAnalysesByDomain: (rows: { url: string; conversionScore: number; createdAt: string }[]) =>
    rows.map((r) => ({ domain: new URL(r.url).hostname, latestScore: r.conversionScore, previousScore: null, scoreDelta: null, lastAnalyzedAt: r.createdAt, analysisCount: 1 })),
}));
vi.mock("@/lib/firebase/actionItems", () => ({
  getActiveActionItems: (...a: unknown[]) => getActiveActionItems(...a),
}));

import { useNavSummary, resetNavSummaryCache } from "./useNavSummary";

describe("useNavSummary", () => {
  beforeEach(() => {
    resetNavSummaryCache();
    getRecentAnalyses.mockReset().mockResolvedValue([{ url: "https://a.com/", conversionScore: 70, createdAt: "2026-12-01T00:00:00Z" }]);
    getActiveActionItems.mockReset().mockResolvedValue([]);
  });

  it("returns null and fetches nothing when signed out", () => {
    const { result } = renderHook(() => useNavSummary(undefined));
    expect(result.current).toBeNull();
    expect(getRecentAnalyses).not.toHaveBeenCalled();
  });

  it("loads the user's sites", async () => {
    const { result } = renderHook(() => useNavSummary("u1"));
    await waitFor(() => expect(result.current?.sites).toEqual([{ domain: "a.com", score: 70 }]));
    expect(getRecentAnalyses).toHaveBeenCalledWith("u1");
  });

  it("reuses the last result when another page mounts the nav soon after", async () => {
    const first = renderHook(() => useNavSummary("u1"));
    await waitFor(() => expect(first.result.current).not.toBeNull());
    first.unmount();
    const second = renderHook(() => useNavSummary("u1"));
    expect(second.result.current?.sites[0].domain).toBe("a.com");
    expect(getRecentAnalyses).toHaveBeenCalledTimes(1);
  });

  it("stays null when loading fails, so the nav just leaves the sites out", async () => {
    getRecentAnalyses.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useNavSummary("u1"));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toBeNull();
  });
});
