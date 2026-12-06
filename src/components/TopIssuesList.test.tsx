import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import TopIssuesList from "./TopIssuesList";
import type { ActionItem } from "@/lib/firebase/actionItems";

function buildItem(overrides: Partial<ActionItem> = {}): ActionItem {
  return {
    id: "item-1",
    userId: "uid-1",
    url: "https://example.com",
    analysisType: "homepage",
    category: "ux-clarity",
    severity: "high",
    title: "Weak headline",
    description: "d",
    fix: "Rewrite the hero headline to state the value prop.",
    impactScore: 80,
    status: "open",
    createdAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("TopIssuesList", () => {
  it("renders each issue with title, category, fix, and impact score", () => {
    render(<TopIssuesList items={[buildItem()]} />);
    expect(screen.getByText("Weak headline")).toBeInTheDocument();
    expect(screen.getByText("UX clarity")).toBeInTheDocument();
    expect(screen.getByText("Rewrite the hero headline to state the value prop.")).toBeInTheDocument();
    expect(screen.getByText("80")).toBeInTheDocument();
  });

  it("numbers issues in rank order with pen-red pins for the top three, quiet after, and no severity stripe", () => {
    const items = [1, 2, 3, 4].map((n) => buildItem({ id: `i${n}`, title: `Issue ${n}` }));
    const { container } = render(<TopIssuesList items={items} />);
    const pins = Array.from(container.querySelectorAll(".fix-pin"));
    expect(pins.map((p) => p.textContent)).toEqual(["1", "2", "3", "4"]);
    expect(pins.slice(0, 3).every((p) => !p.classList.contains("fix-pin--quiet"))).toBe(true);
    expect(pins[3]).toHaveClass("fix-pin--quiet");
    expect(container.querySelector("[class*='border-l-']")).toBeNull();
  });

  it("shows an empty state when there are no issues", () => {
    render(<TopIssuesList items={[]} />);
    expect(screen.getByText(/no issues found/i)).toBeInTheDocument();
  });
});
