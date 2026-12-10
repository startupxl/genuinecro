import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Sidebar from "./Sidebar";
import type { AnalysisResult } from "@/lib/mockData";

const baseResult: AnalysisResult = {
  url: "https://example.com",
  timestamp: "2026-06-01T00:00:00.000Z",
  device: "desktop",
  analysisType: "homepage",
  conversionScore: 65,
  frictionPoints: [],
  benchmark: { overallScore: 65, categoryScores: {} },
};

describe("Sidebar — revenue impact settings entry point", () => {
  it("shows a 'Set up' prompt and calls onEditRevenueSettings when no site settings exist yet", () => {
    const onEdit = vi.fn();
    render(<Sidebar result={baseResult} onEditRevenueSettings={onEdit} hasSiteSettings={false} />);
    const button = screen.getByRole("button", { name: /Set up/i });
    fireEvent.click(button);
    expect(onEdit).toHaveBeenCalled();
  });

  it("shows an 'Edit' label once site settings already exist", () => {
    render(<Sidebar result={baseResult} onEditRevenueSettings={() => {}} hasSiteSettings={true} />);
    expect(screen.getByRole("button", { name: /Edit/i })).toBeInTheDocument();
  });

  it("omits the entry point when onEditRevenueSettings isn't provided", () => {
    render(<Sidebar result={baseResult} />);
    expect(screen.queryByRole("button", { name: /Set up|Edit/i })).not.toBeInTheDocument();
  });
});

describe("Sidebar — page screenshot", () => {
  it("hides the screenshot section when the image can't be loaded (an expired link)", () => {
    render(<Sidebar result={{ ...baseResult, screenshotUrl: "https://expired.example/shot.png" }} />);
    fireEvent.error(screen.getByAltText(/desktop screenshot of/i));
    expect(screen.queryByText(/Page screenshot/i)).not.toBeInTheDocument();
  });
});

describe("Sidebar — benchmark comparisons", () => {
  it("shows no average or top-quartile markers on the score", () => {
    render(<Sidebar result={baseResult} />);
    expect(screen.queryByText(/Avg:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Top 25%/)).not.toBeInTheDocument();
  });

  it("ignores placeholder figures stored on older results", () => {
    const legacy = {
      ...baseResult,
      benchmark: { overallScore: 65, industryAvg: 55, topQuartile: 78, categoryScores: { navigation: { score: 60, industryAvg: 55 } } },
    } as unknown as AnalysisResult;
    const { container } = render(<Sidebar result={legacy} />);
    expect(screen.queryByText(/Avg:/)).not.toBeInTheDocument();
    expect(screen.queryByText("+5")).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/-5\b/);
  });

  it("shows a category's delta only against a measured cross-account average", () => {
    render(
      <Sidebar
        result={{ ...baseResult, benchmark: { overallScore: 65, categoryScores: { navigation: { score: 60, accountAvg: 52 } } } }}
      />
    );
    expect(screen.getByText("+8")).toBeInTheDocument();
  });
});
