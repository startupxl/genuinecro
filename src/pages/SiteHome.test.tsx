import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const getRecentAnalysesMock = vi.fn();
const getAllActionItemsMock = vi.fn();
const updateActionItemStatusMock = vi.fn();
const getMonitoringAlertsMock = vi.fn();
const getMonitoringSchedulesMock = vi.fn();
const getSiteSettingsMock = vi.fn();

vi.mock("@/lib/firebase/analyses", () => ({
  getRecentAnalyses: (...args: unknown[]) => getRecentAnalysesMock(...args),
}));
vi.mock("@/lib/firebase/actionItems", () => ({
  getAllActionItems: (...args: unknown[]) => getAllActionItemsMock(...args),
  updateActionItemStatus: (...args: unknown[]) => updateActionItemStatusMock(...args),
}));
vi.mock("@/lib/firebase/monitoringAlerts", () => ({
  getMonitoringAlerts: (...args: unknown[]) => getMonitoringAlertsMock(...args),
}));
vi.mock("@/lib/firebase/monitoringSchedule", () => ({
  getMonitoringSchedules: (...args: unknown[]) => getMonitoringSchedulesMock(...args),
}));
vi.mock("@/lib/firebase/siteSettings", () => ({
  getSiteSettings: (...args: unknown[]) => getSiteSettingsMock(...args),
}));
vi.mock("@/lib/api/variantCopy", () => ({ generateVariantCopy: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { uid: "uid-1" } }) }));
vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: "Free", subscription: null }),
}));

import SiteHome from "./SiteHome";

const audits = [
  { id: "1", url: "https://example.com/", analysisType: "homepage", device: "desktop", conversionScore: 66, createdAt: "2026-12-01T12:00:00.000Z" },
  { id: "2", url: "https://example.com/pricing", analysisType: "pricing", device: "desktop", conversionScore: 62, createdAt: "2026-12-06T12:00:00.000Z" },
];

function issue(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    userId: "uid-1",
    url: "https://example.com/pricing",
    analysisType: "pricing",
    category: "ux-clarity",
    severity: "high",
    title: `Issue ${id}`,
    description: "d",
    fix: `Fix ${id}`,
    impactScore: 80,
    status: "open",
    createdAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sites/:domain" element={<SiteHome />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("SiteHome", () => {
  beforeEach(() => {
    getRecentAnalysesMock.mockReset().mockResolvedValue(audits);
    getAllActionItemsMock.mockReset().mockResolvedValue([issue("a")]);
    updateActionItemStatusMock.mockReset().mockResolvedValue(undefined);
    getMonitoringAlertsMock.mockReset().mockResolvedValue([]);
    getMonitoringSchedulesMock.mockReset().mockResolvedValue({});
    getSiteSettingsMock.mockReset().mockResolvedValue({ monitoringEnabled: true });
  });

  it("shows what changed, top issues and tools prefilled with the site", async () => {
    getMonitoringSchedulesMock.mockResolvedValue({ "example.com": { domain: "example.com", nextRunAt: "2026-12-13T09:00:00.000Z" } });
    renderAt("/sites/example.com");

    await waitFor(() => expect(screen.getByRole("heading", { name: "example.com" })).toBeInTheDocument());
    expect(screen.getByText("What changed since the last check")).toBeInTheDocument();
    expect(screen.getByText("66 → 62")).toBeInTheDocument();
    expect(screen.getByText("Top issues to fix")).toBeInTheDocument();
    expect(screen.getByText("Issue a")).toBeInTheDocument();
    expect(screen.getByText(/Monitoring on · next automatic check Dec 13/)).toBeInTheDocument();

    const deeper = screen.getByRole("region", { name: "Go deeper on this site" });
    const page = encodeURIComponent("https://example.com/pricing");
    expect(within(deeper).getByRole("link", { name: "Map the funnel" })).toHaveAttribute("href", `/funnels?url=${page}`);
    expect(within(deeper).getByRole("link", { name: "Check ad message match" })).toHaveAttribute("href", `/message-match?url=${page}`);
    expect(within(deeper).getByRole("link", { name: "Compare to a competitor" })).toHaveAttribute("href", `/competitor-analysis?url=${page}`);
    expect(within(deeper).getByRole("link", { name: "Full report" })).toHaveAttribute("href", "/sites/example.com/report");
  });

  it("merges duplicate issues and marks every copy done", async () => {
    getAllActionItemsMock.mockResolvedValue([issue("a"), issue("b", { title: "Issue a" })]);
    renderAt("/sites/example.com");

    await waitFor(() => expect(screen.getAllByText("Issue a")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText("Issue a")).not.toBeInTheDocument());
    expect(updateActionItemStatusMock).toHaveBeenCalledWith("a", "resolved");
    expect(updateActionItemStatusMock).toHaveBeenCalledWith("b", "resolved");
    expect(screen.getByText("No open issues on this site. Re-scan to check again.")).toBeInTheDocument();
  });

  it("explains the first audit when there is only one", async () => {
    getRecentAnalysesMock.mockResolvedValue([audits[0]]);
    renderAt("/sites/example.com");
    await waitFor(() =>
      expect(screen.getByText("First audit on Dec 1. Re-scan or turn on monitoring to see what changes.")).toBeInTheDocument()
    );
  });

  it("still renders when the settings read fails", async () => {
    getSiteSettingsMock.mockRejectedValue(new Error("permission-denied"));
    getMonitoringSchedulesMock.mockRejectedValue(new Error("permission-denied"));
    getMonitoringAlertsMock.mockRejectedValue(new Error("permission-denied"));
    renderAt("/sites/example.com");
    await waitFor(() => expect(screen.getByText("Monitoring off")).toBeInTheDocument());
    expect(screen.getByText("Issue a")).toBeInTheDocument();
  });

  it("says when a domain has no audits", async () => {
    renderAt("/sites/nope.com");
    await waitFor(() => expect(screen.getByText("No audits found for nope.com.")).toBeInTheDocument());
  });

  it("handles an odd encoded domain without crashing", async () => {
    renderAt("/sites/shop.example.com%2F");
    await waitFor(() => expect(screen.getByText("No audits found for shop.example.com/.")).toBeInTheDocument());
  });

  it("links to the Action center when there are more than five issues", async () => {
    getAllActionItemsMock.mockResolvedValue(["a", "b", "c", "d", "e", "f"].map((id) => issue(id)));
    renderAt("/sites/example.com");
    await waitFor(() => expect(screen.getByRole("link", { name: "See all 6 issues" })).toHaveAttribute("href", "/action-center?site=example.com"));
    expect(screen.queryByText("Issue f")).toBeNull();
  });

  it("shows an error when the audits can't load", async () => {
    getRecentAnalysesMock.mockRejectedValue(new Error("offline"));
    renderAt("/sites/example.com");
    await waitFor(() => expect(screen.getByText("Couldn't load this site. Refresh to try again.")).toBeInTheDocument());
  });
});
