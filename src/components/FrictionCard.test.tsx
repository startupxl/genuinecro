import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import FrictionCard from "./FrictionCard";
import type { FrictionPoint } from "@/lib/mockData";

function buildPoint(overrides: Partial<FrictionPoint> = {}): FrictionPoint {
  return {
    id: "fp-1",
    category: "ux-clarity",
    severity: "high",
    title: "Test friction point",
    description: "A description of the issue.",
    selector: ".hero",
    fix: "Do the fix.",
    impactScore: 80,
    roiEstimate: "More visitors should reach the primary CTA",
    insightCluster: "Clarity Gap",
    abTest: { testName: "Test", hypothesis: "H", control: "C", variant: "V", metric: "M", duration: "2 weeks" },
    ...overrides,
  };
}

describe("FrictionCard", () => {
  it("labels severity in words: Critical, Warning, Info", () => {
    for (const [severity, label] of [["high", "Critical"], ["med", "Warning"], ["low", "Info"]] as const) {
      const { unmount } = render(
        <FrictionCard point={buildPoint({ severity })} index={0} isSelected={false} onClick={() => {}} />
      );
      expect(screen.getByText(label)).toBeInTheDocument();
      unmount();
    }
  });

  it("marks its place in the list with a numbered pin, like the homepage's 'What to fix first' notes", () => {
    render(<FrictionCard point={buildPoint()} index={4} isSelected={false} onClick={() => {}} />);
    expect(screen.getByText("5")).toHaveClass("fix-pin");
  });

  it("uses the red pen pin only for the top three, a quiet pin after that", () => {
    const { unmount } = render(<FrictionCard point={buildPoint()} index={2} isSelected={false} onClick={() => {}} />);
    expect(screen.getByText("3")).not.toHaveClass("fix-pin--quiet");
    unmount();
    render(<FrictionCard point={buildPoint()} index={3} isSelected={false} onClick={() => {}} />);
    expect(screen.getByText("4")).toHaveClass("fix-pin--quiet");
  });

  it("drops the coloured left-border stripe", () => {
    const { container } = render(
      <FrictionCard point={buildPoint({ severity: "high" })} index={0} isSelected={false} onClick={() => {}} />
    );
    expect((container.firstChild as HTMLElement).className).not.toMatch(/border-l-/);
  });

  it("shows what the fix is worth as plain text, not a pill", () => {
    render(<FrictionCard point={buildPoint()} index={0} isSelected={false} onClick={() => {}} />);
    const worth = screen.getByText("More visitors should reach the primary CTA");
    expect(worth.className).not.toMatch(/rounded|bg-/);
    expect(worth.parentElement?.className ?? "").not.toMatch(/rounded|bg-/);
    expect(worth).toHaveClass("text-primary");
  });

  it("hides an uplift figure stored by an older analysis", () => {
    render(
      <FrictionCard point={buildPoint({ roiEstimate: "Could increase conversion by 10%" })} index={0} isSelected={false} onClick={() => {}} />
    );
    expect(screen.queryByText(/Could increase conversion/)).not.toBeInTheDocument();
  });

  it("no longer renders a pill-shaped severity badge", () => {
    const { container } = render(
      <FrictionCard point={buildPoint({ severity: "high" })} index={0} isSelected={false} onClick={() => {}} />
    );
    expect(container.querySelector(".badge-high")).toBeNull();
  });

  it("shows an 'Evidence-based' badge when sourceCitation is present", () => {
    render(
      <FrictionCard
        point={buildPoint({ sourceCitation: "Baymard Institute's publicly published checkout usability research" })}
        index={0}
        isSelected={false}
        onClick={() => {}}
      />
    );
    expect(screen.getByText("Evidence-based")).toBeInTheDocument();
  });

  it("does not show the 'Evidence-based' badge when sourceCitation is absent", () => {
    render(
      <FrictionCard point={buildPoint({ sourceCitation: undefined })} index={0} isSelected={false} onClick={() => {}} />
    );
    expect(screen.queryByText("Evidence-based")).not.toBeInTheDocument();
  });

  it("shows an 'Affects N pages' badge when affectedUrls is present (domain-aggregated view)", () => {
    render(
      <FrictionCard
        point={buildPoint({ affectedUrls: ["https://a.com/", "https://a.com/pricing", "https://a.com/checkout"] })}
        index={0}
        isSelected={false}
        onClick={() => {}}
      />
    );
    expect(screen.getByText("Affects 3 pages")).toBeInTheDocument();
  });

  it("does not show the affected-pages badge for a normal single-page friction point", () => {
    render(<FrictionCard point={buildPoint()} index={0} isSelected={false} onClick={() => {}} />);
    expect(screen.queryByText(/Affects \d+ pages?/)).not.toBeInTheDocument();
  });

  it("shows effort and confidence badges when present", () => {
    render(
      <FrictionCard
        point={buildPoint({ effort: "low", confidence: "high" })}
        index={0}
        isSelected={false}
        onClick={() => {}}
      />
    );
    expect(screen.getByText("Low effort")).toBeInTheDocument();
    expect(screen.getByText("High confidence")).toBeInTheDocument();
  });

  it("omits the effort/confidence badges when absent (older records)", () => {
    render(<FrictionCard point={buildPoint()} index={0} isSelected={false} onClick={() => {}} />);
    expect(screen.queryByText(/effort/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/confidence/i)).not.toBeInTheDocument();
  });

  it("shows a 'Noted' badge when userEvidence is present", () => {
    render(
      <FrictionCard
        point={buildPoint({ userEvidence: "Confirmed in user testing session #3." })}
        index={0}
        isSelected={false}
        onClick={() => {}}
      />
    );
    expect(screen.getByText("Noted")).toBeInTheDocument();
  });

  it("does not show the 'Noted' badge when userEvidence is absent", () => {
    render(<FrictionCard point={buildPoint()} index={0} isSelected={false} onClick={() => {}} />);
    expect(screen.queryByText("Noted")).not.toBeInTheDocument();
  });
});
