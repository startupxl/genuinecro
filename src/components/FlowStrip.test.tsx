import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import FlowStrip from "./FlowStrip";

const steps = [
  { step: 1, label: "Welcome", screenshotUrl: "/uploads/app-audits/a.jpg", score: 72 },
  { step: 2, label: "Sign up", screenshotUrl: "/uploads/app-audits/b.jpg", score: null },
  { step: 3, label: "Dashboard", screenshotUrl: "/uploads/app-audits/c.jpg", score: 48 },
];

describe("FlowStrip", () => {
  it("shows each step in order with its frame, name and score", () => {
    render(<FlowStrip steps={steps} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Step 1");
    expect(items[0]).toHaveTextContent("Welcome");
    expect(items[0]).toHaveTextContent("72");
    expect(screen.getByAltText("Step 3: Dashboard")).toHaveAttribute("src", "/uploads/app-audits/c.jpg");
  });

  it("marks a step whose own review didn't run instead of showing a score", () => {
    render(<FlowStrip steps={steps} skippedSteps={[2]} />);
    expect(screen.getAllByRole("listitem")[1]).toHaveTextContent(/not reviewed/i);
  });

  it("says so when the journey review didn't run", () => {
    render(<FlowStrip steps={steps} journeyAnalyzed={false} />);
    expect(screen.getByText(/journey review couldn't run/i)).toBeInTheDocument();
  });

  it("says whether the screens are the live app or a design", () => {
    const { rerender } = render(<FlowStrip steps={steps} source="live" />);
    expect(screen.getByText(/Live app/)).toBeInTheDocument();
    rerender(<FlowStrip steps={steps} source="design" />);
    expect(screen.getByText(/Design frames/)).toBeInTheDocument();
  });
});
