import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import EvidencePanel from "./EvidencePanel";
import type { FrictionPoint } from "@/lib/mockData";

const updateActionItemEvidenceMock = vi.fn();
vi.mock("@/lib/firebase/actionItems", () => ({
  updateActionItemEvidence: (...args: unknown[]) => updateActionItemEvidenceMock(...args),
}));

const generateVariantCopyMock = vi.fn();
vi.mock("@/lib/api/variantCopy", () => ({
  generateVariantCopy: (...args: unknown[]) => generateVariantCopyMock(...args),
}));

let mockCanGenerateVariants = true;
vi.mock("@/hooks/usePlanCapabilities", () => ({
  usePlanCapabilities: () => ({ canGenerateVariants: mockCanGenerateVariants }),
  getUpgradeMessage: () => ({
    title: "Variant copy generation requires Pro plan",
    description: "Upgrade to Pro ($199/mo) to generate ready-to-test copy variants for any friction point.",
    requiredPlan: "Pro",
  }),
}));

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
    abTest: { testName: "Test", hypothesis: "H", control: "C", variant: "V", metric: "M", duration: "2 weeks" },
    ...overrides,
  };
}

describe("EvidencePanel", () => {
  it("shows the Evidence Base section and citation text when sourceCitation is present", () => {
    render(
      <EvidencePanel
        point={buildPoint({ sourceCitation: "Baymard Institute's publicly published checkout usability research" })}
      />
    );
    expect(screen.getByText("Evidence base")).toBeInTheDocument();
    expect(
      screen.getByText("Baymard Institute's publicly published checkout usability research")
    ).toBeInTheDocument();
  });

  it("does not show the Evidence Base section when sourceCitation is absent", () => {
    render(<EvidencePanel point={buildPoint({ sourceCitation: undefined })} />);
    expect(screen.queryByText("Evidence base")).not.toBeInTheDocument();
  });

  it("never shows a per-issue industry benchmark, even when an older saved analysis still carries one", () => {
    // Older analyses in Firestore still hold the AI-invented { industryAvg, topPerformers, label } field.
    const stalePoint = {
      ...buildPoint(),
      benchmark: { industryAvg: 62, topPerformers: 91, label: "CTA Visibility Score" },
    } as FrictionPoint;
    render(<EvidencePanel point={stalePoint} />);
    expect(screen.queryByText(/Industry benchmark/i)).not.toBeInTheDocument();
    expect(screen.queryByText("CTA Visibility Score")).not.toBeInTheDocument();
    expect(screen.queryByText("62%")).not.toBeInTheDocument();
    expect(screen.queryByText("91%")).not.toBeInTheDocument();
    expect(screen.queryByText(/of sites/)).not.toBeInTheDocument();
  });

  it("shows the empty-state prompt when no point is selected", () => {
    render(<EvidencePanel point={null} />);
    expect(
      screen.getByText("Select a friction point to view evidence and fix recommendations.")
    ).toBeInTheDocument();
  });

  it("lists affected pages when affectedUrls is present (domain-aggregated view)", () => {
    render(
      <EvidencePanel
        point={buildPoint({ affectedUrls: ["https://a.com/", "https://a.com/pricing"] })}
      />
    );
    expect(screen.getByText("Affected pages (2)")).toBeInTheDocument();
    expect(screen.getByText("https://a.com/")).toBeInTheDocument();
    expect(screen.getByText("https://a.com/pricing")).toBeInTheDocument();
  });

  it("does not show the Affected Pages section for a normal single-page friction point", () => {
    render(<EvidencePanel point={buildPoint()} />);
    expect(screen.queryByText(/Affected Pages/)).not.toBeInTheDocument();
  });

  it("shows the duration rationale when the A/B test recommendation carries one", () => {
    render(
      <EvidencePanel
        point={buildPoint({
          abTest: {
            testName: "Test", hypothesis: "H", control: "C", variant: "V", metric: "M", duration: "2 weeks",
            durationRationale: "Run for at least two full weeks, and until each variant reaches the sample size for your own conversion rate.",
          },
        })}
      />
    );
    expect(screen.getByText("Why this duration?")).toBeInTheDocument();
    expect(screen.getByText(/until each variant reaches the sample size/)).toBeInTheDocument();
  });

  it("hides the A/B test card when the finding has no test idea (e.g. an app audit of design frames)", () => {
    render(<EvidencePanel point={buildPoint({ abTest: { testName: "", hypothesis: "", control: "", variant: "", metric: "", duration: "" } })} />);
    expect(screen.queryByText(/A\/B test recommendation/i)).not.toBeInTheDocument();
  });

  it("leaves out the Duration row when a test idea has no duration (we don't estimate one for app flows)", () => {
    render(<EvidencePanel point={buildPoint({ abTest: { testName: "Back link", hypothesis: "H", control: "C", variant: "V", metric: "Completion", duration: "" } })} />);
    expect(screen.getByText(/A\/B test recommendation/i)).toBeInTheDocument();
    expect(screen.queryByText("Duration")).not.toBeInTheDocument();
  });

  it("omits the duration rationale line when the A/B test recommendation doesn't carry one", () => {
    render(<EvidencePanel point={buildPoint()} />);
    expect(screen.queryByText("Why this duration?")).not.toBeInTheDocument();
  });

  it("shows the effort and confidence ratings when present", () => {
    render(<EvidencePanel point={buildPoint({ effort: "medium", confidence: "high" })} />);
    expect(screen.getByText("Effort to fix")).toBeInTheDocument();
    expect(screen.getByText("Medium")).toBeInTheDocument();
    expect(screen.getByText("Confidence")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
  });

  it("omits the effort/confidence section for older records that predate this field", () => {
    render(<EvidencePanel point={buildPoint()} />);
    expect(screen.queryByText("Effort to fix")).not.toBeInTheDocument();
    expect(screen.queryByText("Confidence")).not.toBeInTheDocument();
  });

  const revenueSettings = { monthlyTraffic: 100000, averageOrderValue: 80, baselineConversionRate: 2.5 };

  it("never turns a stored uplift claim into a revenue figure", () => {
    render(
      <EvidencePanel point={buildPoint({ roiEstimate: "Could increase conversion by 15-30%" })} siteSettings={revenueSettings} />
    );
    expect(screen.queryByText(/Estimated revenue impact/)).not.toBeInTheDocument();
    expect(screen.queryByText(/30,000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\/ month/)).not.toBeInTheDocument();
  });

  it("shows a revenue what-if only for a lift the user enters", () => {
    render(<EvidencePanel point={buildPoint()} siteSettings={revenueSettings} />);
    expect(screen.getByText("Revenue what-if")).toBeInTheDocument();
    expect(screen.queryByText(/\/ month/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/If fixing this lifts conversion by/), { target: { value: "5" } });

    expect(screen.getByText("≈ $10,000 / month")).toBeInTheDocument();
    expect(screen.getByText(/The lift is your assumption, not a prediction/)).toBeInTheDocument();
  });

  it("omits the revenue what-if when site settings lack the revenue inputs", () => {
    render(<EvidencePanel point={buildPoint()} siteSettings={null} />);
    expect(screen.queryByText("Revenue what-if")).not.toBeInTheDocument();
  });

  describe("Your supporting evidence", () => {
    beforeEach(() => {
      updateActionItemEvidenceMock.mockReset();
      updateActionItemEvidenceMock.mockResolvedValue(undefined);
    });

    it("pre-fills the textarea with existing userEvidence", () => {
      render(<EvidencePanel point={buildPoint({ userEvidence: "Confirmed in user testing session #3." })} />);
      expect(screen.getByLabelText(/Your Supporting Evidence/i)).toHaveValue("Confirmed in user testing session #3.");
    });

    it("starts blank when there is no existing userEvidence", () => {
      render(<EvidencePanel point={buildPoint()} />);
      expect(screen.getByLabelText(/Your Supporting Evidence/i)).toHaveValue("");
    });

    it("saves the edited note by calling updateActionItemEvidence with the point's id", async () => {
      render(<EvidencePanel point={buildPoint({ id: "item-42" })} />);
      fireEvent.change(screen.getByLabelText(/Your Supporting Evidence/i), {
        target: { value: "Client's analytics confirm this drop-off." },
      });
      fireEvent.click(screen.getByRole("button", { name: /Save note/i }));

      await waitFor(() => {
        expect(updateActionItemEvidenceMock).toHaveBeenCalledWith("item-42", "Client's analytics confirm this drop-off.");
      });
    });
  });

  describe("Test copy variant generator", () => {
    beforeEach(() => {
      generateVariantCopyMock.mockReset();
      mockCanGenerateVariants = true;
    });

    it("generates and displays copy variants for a Pro-plan user", async () => {
      generateVariantCopyMock.mockResolvedValue({
        variants: [
          { label: "Variant A", copy: "Get started free", rationale: "Lowers perceived risk" },
          { label: "Variant B", copy: "Start your trial", rationale: "Implies urgency" },
        ],
      });

      render(<EvidencePanel point={buildPoint({ category: "cta-effectiveness", title: "Weak CTA", fix: "Use a stronger verb" })} />);
      fireEvent.click(screen.getByRole("button", { name: /Generate Test Copy/i }));

      await waitFor(() => {
        expect(screen.getByText("Get started free")).toBeInTheDocument();
      });
      expect(screen.getByText("Start your trial")).toBeInTheDocument();
      expect(screen.getByText("Lowers perceived risk")).toBeInTheDocument();
      expect(generateVariantCopyMock).toHaveBeenCalledWith({
        category: "cta-effectiveness",
        title: "Weak CTA",
        description: "A description of the issue.",
        fix: "Use a stronger verb",
      });
    });

    it("shows an upgrade prompt instead of the generator for a non-Pro plan, without calling the API", () => {
      mockCanGenerateVariants = false;
      render(<EvidencePanel point={buildPoint()} />);

      expect(screen.getByText(/Variant copy generation requires Pro plan/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Generate Test Copy/i })).not.toBeInTheDocument();
      expect(generateVariantCopyMock).not.toHaveBeenCalled();
    });
  });

  it("hides the visual evidence when the screenshot can't be loaded (an expired link)", () => {
    render(<EvidencePanel point={buildPoint({ screenshotUrl: "https://expired.example/shot.png" })} />);
    fireEvent.error(screen.getByAltText(/Visual evidence for/i));
    expect(screen.queryByText("Visual evidence")).not.toBeInTheDocument();
  });
});
