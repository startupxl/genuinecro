import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const countAnalysesSinceMock = vi.fn();
const recordAnalysisMock = vi.fn();

vi.mock("@/lib/firebase/analyses", () => ({
  countAnalysesSince: (...args: unknown[]) => countAnalysesSinceMock(...args),
  recordAnalysis: (...args: unknown[]) => recordAnalysisMock(...args),
}));

const getServerUsageMock = vi.fn();
vi.mock("@/lib/api/usage", () => ({ getServerUsage: () => getServerUsageMock() }));

const useAuthMock = vi.fn(() => ({ user: { uid: "uid-1" } }));
vi.mock("./useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

const useSubscriptionMock = vi.fn(() => ({ currentPlan: "Pro", subscription: null }));
vi.mock("./useSubscription", () => ({
  useSubscription: () => useSubscriptionMock(),
}));

import { useUsageTracking } from "./useUsageTracking";

describe("useUsageTracking", () => {
  beforeEach(() => {
    countAnalysesSinceMock.mockReset();
    recordAnalysisMock.mockReset();
    getServerUsageMock.mockReset().mockResolvedValue(null); // fall back to counting records
    useAuthMock.mockReturnValue({ user: { uid: "uid-1" } });
    useSubscriptionMock.mockReturnValue({ currentPlan: "Pro", subscription: null });
    localStorage.clear();
  });

  it("shows the server's own count when it can be read", async () => {
    getServerUsageMock.mockResolvedValue({ plan: "pro", used: 40, limit: 250, windowStart: "2026-12-01T00:00:00.000Z", resetsAt: "2026-12-31T00:00:00.000Z" });
    const { result } = renderHook(() => useUsageTracking());
    await waitFor(() => expect(result.current.usage.used).toBe(40));
    expect(result.current.usage).toMatchObject({ limit: 250, periodStart: "2026-12-01T00:00:00.000Z", periodEnd: "2026-12-31T00:00:00.000Z" });
    expect(countAnalysesSinceMock).not.toHaveBeenCalled();
  });

  it("reports usage against the signed-in user's plan limit", async () => {
    countAnalysesSinceMock.mockResolvedValue(12);
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => {
      expect(result.current.usage.used).toBe(12);
    });
    expect(result.current.usage.limit).toBe(250);
    expect(result.current.usage.requiresPaid).toBe(false);
  });

  it("records an analysis for a signed-in user via Firestore", async () => {
    countAnalysesSinceMock.mockResolvedValue(0);
    recordAnalysisMock.mockResolvedValue("doc-1");
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    await result.current.trackAnalysis("https://example.com", "homepage", "desktop", 72);

    expect(recordAnalysisMock).toHaveBeenCalledWith({
      userId: "uid-1",
      url: "https://example.com",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 72,
    });
  });

  it("records a flow's extra audit cost", async () => {
    countAnalysesSinceMock.mockResolvedValue(0);
    recordAnalysisMock.mockResolvedValue("doc-2");
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    await result.current.trackAnalysis("Onboarding", "app-flow", "desktop", 50, undefined, undefined, undefined, 1);

    expect(recordAnalysisMock).toHaveBeenCalledWith(expect.objectContaining({ analysisType: "app-flow", extraAuditCost: 1 }));
  });

  it("returns the new analysis's id for a signed-in user", async () => {
    countAnalysesSinceMock.mockResolvedValue(0);
    recordAnalysisMock.mockResolvedValue("doc-1");
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    const id = await result.current.trackAnalysis("https://example.com", "homepage", "desktop", 72);

    expect(id).toBe("doc-1");
  });

  it("records technicalScore when provided", async () => {
    countAnalysesSinceMock.mockResolvedValue(0);
    recordAnalysisMock.mockResolvedValue("doc-1");
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    await result.current.trackAnalysis("https://example.com", "homepage", "desktop", 72, undefined, 55);

    expect(recordAnalysisMock).toHaveBeenCalledWith(
      expect.objectContaining({ technicalScore: 55 })
    );
  });

  it("records conversionGoal when provided", async () => {
    countAnalysesSinceMock.mockResolvedValue(0);
    recordAnalysisMock.mockResolvedValue("doc-1");
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    await result.current.trackAnalysis(
      "https://example.com", "homepage", "desktop", 72, undefined, undefined,
      { type: "lead_form", isMacro: false }
    );

    expect(recordAnalysisMock).toHaveBeenCalledWith(
      expect.objectContaining({ conversionGoal: { type: "lead_form", isMacro: false } })
    );
  });

  it("returns null for an anonymous scan", async () => {
    useAuthMock.mockReturnValue({ user: null });
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    const id = await result.current.trackAnalysis("https://example.com", "homepage", "desktop", 72);

    expect(id).toBeNull();
    expect(recordAnalysisMock).not.toHaveBeenCalled();
  });

  it("records categoryScores when provided", async () => {
    countAnalysesSinceMock.mockResolvedValue(0);
    recordAnalysisMock.mockResolvedValue(undefined);
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => expect(result.current.usage).toBeDefined());
    await result.current.trackAnalysis("https://example.com", "homepage", "desktop", 72, { "content-hierarchy": 65 });

    expect(recordAnalysisMock).toHaveBeenCalledWith(
      expect.objectContaining({ categoryScores: { "content-hierarchy": 65 } })
    );
  });

  it("limits the agency plan to 800 audits", async () => {
    useSubscriptionMock.mockReturnValue({ currentPlan: "Agency", subscription: null });
    countAnalysesSinceMock.mockResolvedValue(0);
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => {
      expect(countAnalysesSinceMock).toHaveBeenCalled();
    });
    expect(result.current.usage.limit).toBe(800);
  });

  it("gives an enterprise plan the same allowance as agency until custom limits are supported", async () => {
    useSubscriptionMock.mockReturnValue({ currentPlan: "Enterprise", subscription: null });
    countAnalysesSinceMock.mockResolvedValue(0);
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => {
      expect(countAnalysesSinceMock).toHaveBeenCalled();
    });
    expect(result.current.usage.limit).toBe(800);
  });

  it("limits the free signed-in plan to 3 audits", async () => {
    useSubscriptionMock.mockReturnValue({ currentPlan: "Free", subscription: null });
    countAnalysesSinceMock.mockResolvedValue(0);
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => {
      expect(countAnalysesSinceMock).toHaveBeenCalled();
    });
    expect(result.current.usage.limit).toBe(3);
  });

  it("limits anonymous visitors to 1 free scan before requiring auth", async () => {
    useAuthMock.mockReturnValue({ user: null });
    const { result } = renderHook(() => useUsageTracking());

    await waitFor(() => {
      expect(result.current.usage.limit).toBe(1);
      expect(result.current.usage.requiresAuth).toBe(false);
    });

    await result.current.trackAnalysis("https://example.com", "homepage", "desktop", 72);

    await waitFor(() => {
      expect(result.current.usage.used).toBe(1);
      expect(result.current.usage.requiresAuth).toBe(true);
    });
  });
});
