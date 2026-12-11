import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockUser = { uid: "uid-1" };
let mockCanAppAudit = true;
let mockCapabilitiesLoading = false;
let mockUsage = { used: 0, limit: 250, canAnalyze: true, requiresAuth: false, requiresPaid: false, periodStart: null, periodEnd: null };

const trackAnalysisMock = vi.fn();
const createActionItemsMock = vi.fn();
const analyzeAppScreenMock = vi.fn();
const analyzeAppFlowMock = vi.fn();
const importFigmaFlowMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mockUser, profile: null, signOut: vi.fn() }),
}));

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: "Pro", subscription: null }),
}));

vi.mock("@/hooks/usePlanCapabilities", () => ({
  usePlanCapabilities: () => ({ canAppAudit: mockCanAppAudit, isLoading: mockCapabilitiesLoading }),
  getUpgradeMessage: () => ({
    title: "App / product screen audits require Pro plan",
    description: "Upgrade to Pro.",
    requiredPlan: "Pro",
  }),
}));

vi.mock("@/hooks/useUsageTracking", () => ({
  useUsageTracking: () => ({ usage: mockUsage, trackAnalysis: (...args: unknown[]) => trackAnalysisMock(...args) }),
}));

vi.mock("@/lib/api/appAudit", () => ({
  analyzeAppScreen: (...args: unknown[]) => analyzeAppScreenMock(...args),
  analyzeAppFlow: (...args: unknown[]) => analyzeAppFlowMock(...args),
  importFigmaFlow: (...args: unknown[]) => importFigmaFlowMock(...args),
}));

// jsdom can't decode or draw images, so frames pass through unchanged.
vi.mock("@/lib/imageDownscale", () => ({ downscaleImage: (d: string) => Promise.resolve(d) }));

vi.mock("sonner", () => ({ toast: { error: (...args: unknown[]) => toastErrorMock(...args), success: vi.fn() } }));

vi.mock("@/lib/firebase/actionItems", () => ({
  createActionItems: (...args: unknown[]) => createActionItemsMock(...args),
}));

vi.mock("@/lib/firebase/siteSettings", () => ({
  getSiteSettings: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/firebase/sharedReports", () => ({
  createSharedReport: vi.fn(),
}));

import AppAudit from "./AppAudit";

function renderPage() {
  return render(
    <MemoryRouter>
      <AppAudit />
    </MemoryRouter>
  );
}

function makeImageFile(name = "screenshot.png") {
  return new File(["fake-image-bytes"], name, { type: "image/png" });
}

function auditResult() {
  return {
    url: "Dashboard",
    timestamp: "2026-07-10T00:00:00.000Z",
    device: "desktop" as const,
    analysisType: "app-screen" as const,
    conversionScore: 62,
    grade: "Needs Optimization",
    topIssues: ["Empty state gives no next step"],
    frictionPoints: [
      {
        id: "fp-1",
        category: "onboarding-friction" as const,
        severity: "high" as const,
        title: "Empty dashboard gives no next step",
        description: "d",
        selector: "main content area",
        fix: "f",
        impactScore: 85,
        screenshotUrl: "/uploads/app-audits/fixed-uuid.png",
        abTest: { testName: "", hypothesis: "", control: "", variant: "", metric: "", duration: "" },
      },
    ],
    benchmark: { overallScore: 62, categoryScores: {} },
  };
}

describe("AppAudit", () => {
  beforeEach(() => {
    mockCanAppAudit = true;
    mockCapabilitiesLoading = false;
    mockUsage = { used: 0, limit: 250, canAnalyze: true, requiresAuth: false, requiresPaid: false, periodStart: null, periodEnd: null };
    trackAnalysisMock.mockReset().mockResolvedValue("analysis-1");
    createActionItemsMock.mockReset().mockResolvedValue(undefined);
    analyzeAppScreenMock.mockReset();
  });

  it("shows an upgrade message instead of the upload form on a plan without app audit access", () => {
    mockCanAppAudit = false;
    renderPage();
    expect(screen.getByText(/App \/ product screen audits require Pro plan/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Upload screenshot")).not.toBeInTheDocument();
  });

  it("does not flash the upgrade message while the real plan is still loading", () => {
    mockCanAppAudit = false;
    mockCapabilitiesLoading = true;
    renderPage();
    expect(screen.queryByText(/App \/ product screen audits require Pro plan/i)).not.toBeInTheDocument();
  });

  it("keeps Run Audit disabled until both a screenshot and a screen name are provided", () => {
    renderPage();
    const runButton = screen.getByRole("button", { name: /Run Audit/i });
    expect(runButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Upload screenshot"), { target: { files: [makeImageFile()] } });
    expect(runButton).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(/Onboarding — Step 2/i), { target: { value: "Dashboard" } });
    return waitFor(() => expect(runButton).not.toBeDisabled());
  });

  it("runs the audit, persists the saved-file screenshot path, and shows the result", async () => {
    analyzeAppScreenMock.mockResolvedValue(auditResult());
    renderPage();

    fireEvent.change(screen.getByLabelText("Upload screenshot"), { target: { files: [makeImageFile()] } });
    fireEvent.change(screen.getByPlaceholderText(/Onboarding — Step 2/i), { target: { value: "Dashboard" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Run Audit/i })).not.toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: /Run Audit/i }));

    await waitFor(() => expect(analyzeAppScreenMock).toHaveBeenCalled());
    const call = analyzeAppScreenMock.mock.calls[0][0];
    expect(call.screenLabel).toBe("Dashboard");
    expect(call.imageDataUrl).toContain("data:");

    await waitFor(() => expect(trackAnalysisMock).toHaveBeenCalledWith(
      "Dashboard", "app-screen", "desktop", 62, expect.any(Object)
    ));

    await waitFor(() => expect(createActionItemsMock).toHaveBeenCalled());
    const persistedPoints = createActionItemsMock.mock.calls[0][3];
    expect(persistedPoints[0].screenshotUrl).toBe("/uploads/app-audits/fixed-uuid.png");
    expect(persistedPoints[0].title).toBe("Empty dashboard gives no next step");

    await waitFor(() =>
      expect(within(screen.getByTestId("friction-list")).getByText(/Empty dashboard gives no next step/)).toBeInTheDocument()
    );
  });

  it("blocks a run when the usage quota is exhausted", async () => {
    mockUsage = { ...mockUsage, used: 250, limit: 250 };
    renderPage();

    fireEvent.change(screen.getByLabelText("Upload screenshot"), { target: { files: [makeImageFile()] } });
    fireEvent.change(screen.getByPlaceholderText(/Onboarding — Step 2/i), { target: { value: "Dashboard" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Run Audit/i })).not.toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: /Run Audit/i }));

    expect(analyzeAppScreenMock).not.toHaveBeenCalled();
  });

  it("lets the user remove the selected screenshot before running", async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Upload screenshot"), { target: { files: [makeImageFile()] } });
    await waitFor(() => expect(screen.getByAltText("Uploaded screenshot preview")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Remove screenshot" }));
    expect(screen.queryByAltText("Uploaded screenshot preview")).not.toBeInTheDocument();
  });
});

function flowResult() {
  return {
    ...auditResult(),
    url: "Onboarding",
    analysisType: "app-flow" as const,
    conversionScore: 55,
    flowSteps: [
      { step: 1, label: "second.png", screenshotUrl: "/uploads/app-audits/1.jpg", score: 60 },
      { step: 2, label: "first.png", screenshotUrl: "/uploads/app-audits/2.jpg", score: 50 },
    ],
    skippedSteps: [],
    journeyAnalyzed: true,
  };
}

const stepItems = () => within(screen.getByRole("list", { name: "Flow screens to audit" })).queryAllByRole("listitem");

async function openFlowTab() {
  renderPage();
  fireEvent.click(screen.getByRole("tab", { name: /Flow/i }));
}

// Adds files to the flow; `expectedTotal` is how many steps the strip should then show.
async function uploadFlowFiles(names: string[], expectedTotal = Math.min(names.length, 8)) {
  fireEvent.change(screen.getByLabelText("Upload flow screens"), { target: { files: names.map((n) => makeImageFile(n)) } });
  await waitFor(() => expect(stepItems()).toHaveLength(expectedTotal));
}

describe("AppAudit flow mode", () => {
  beforeEach(() => {
    mockCanAppAudit = true;
    mockCapabilitiesLoading = false;
    mockUsage = { used: 0, limit: 250, canAnalyze: true, requiresAuth: false, requiresPaid: false, periodStart: null, periodEnd: null };
    trackAnalysisMock.mockReset().mockResolvedValue("analysis-2");
    createActionItemsMock.mockReset().mockResolvedValue(undefined);
    analyzeAppFlowMock.mockReset();
    importFigmaFlowMock.mockReset();
    toastErrorMock.mockReset();
  });

  it("switches to the flow form, which says a flow costs one audit per screen", async () => {
    await openFlowTab();
    expect(screen.getByText(/Costs 2 audits, one per screen/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Upload screenshot")).not.toBeInTheDocument();
  });

  it("needs at least 2 screens and a flow name before it can run", async () => {
    await openFlowTab();
    const run = screen.getByRole("button", { name: /Run flow audit/i });
    await uploadFlowFiles(["one.png"]);
    fireEvent.change(screen.getByPlaceholderText(/New user onboarding/i), { target: { value: "Onboarding" } });
    expect(run).toBeDisabled();
    await uploadFlowFiles(["two.png"], 2);
    expect(run).not.toBeDisabled();
  });

  it("can't run when the plan has fewer audits left than the flow has screens", async () => {
    mockUsage = { ...mockUsage, used: 248, limit: 250 };
    await openFlowTab();
    await uploadFlowFiles(["one.png", "two.png", "three.png"]);
    fireEvent.change(screen.getByPlaceholderText(/New user onboarding/i), { target: { value: "Onboarding" } });
    expect(screen.getByRole("button", { name: /Run flow audit/i })).toBeDisabled();
    expect(screen.getByText(/Costs 3 audits, one per screen, and you have 2 audits left/i)).toBeInTheDocument();
  });

  it("keeps at most 8 screens", async () => {
    await openFlowTab();
    await uploadFlowFiles(Array.from({ length: 9 }, (_, i) => `s${i}.png`));
    expect(stepItems()).toHaveLength(8);
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringMatching(/8 screens/));
  });

  it("runs the steps in the order shown, records 2 audits and shows the journey strip", async () => {
    analyzeAppFlowMock.mockResolvedValue(flowResult());
    await openFlowTab();
    await uploadFlowFiles(["first.png", "second.png"]);
    fireEvent.click(screen.getByRole("button", { name: "Move step 1 down" }));
    fireEvent.change(screen.getByPlaceholderText(/New user onboarding/i), { target: { value: "Onboarding" } });
    fireEvent.click(screen.getByRole("button", { name: /Run flow audit/i }));

    await waitFor(() => expect(analyzeAppFlowMock).toHaveBeenCalled());
    const call = analyzeAppFlowMock.mock.calls[0][0];
    expect(call.flowName).toBe("Onboarding");
    expect(call.steps.map((s: { label: string }) => s.label)).toEqual(["second", "first"]);

    await waitFor(() =>
      expect(trackAnalysisMock).toHaveBeenCalledWith("Onboarding", "app-flow", "desktop", 55, expect.any(Object), undefined, undefined, 1)
    );
    await waitFor(() => expect(createActionItemsMock).toHaveBeenCalledWith("uid-1", "Onboarding", "app-flow", expect.any(Array)));
    await waitFor(() => expect(screen.getByAltText("Step 2: first.png")).toBeInTheDocument());
  });

  it("imports frames from a Figma link with a token it then forgets", async () => {
    importFigmaFlowMock.mockResolvedValue({
      frames: [
        { id: "1:1", name: "Welcome", imageDataUrl: "data:image/jpeg;base64,a" },
        { id: "1:2", name: "Sign up", imageDataUrl: "data:image/jpeg;base64,b" },
      ],
      orderSource: "canvas",
      totalFrames: 12,
    });
    await openFlowTab();
    fireEvent.change(screen.getByLabelText("Figma link"), { target: { value: "https://www.figma.com/design/K/App?node-id=1-1" } });
    const tokenInput = screen.getByLabelText("Figma personal access token");
    expect(tokenInput).toHaveAttribute("type", "password");
    fireEvent.change(tokenInput, { target: { value: "figd_secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Import frames/i }));

    await waitFor(() => expect(importFigmaFlowMock).toHaveBeenCalledWith("https://www.figma.com/design/K/App?node-id=1-1", "figd_secret"));
    await waitFor(() => expect(stepItems()).toHaveLength(2));
    expect(screen.getByDisplayValue("Welcome")).toBeInTheDocument();
    expect(tokenInput).toHaveValue("");
    expect(screen.getByText(/canvas order/i)).toBeInTheDocument();
    expect(screen.getByText(/2 of 12 frames/i)).toBeInTheDocument();
  });

  it("shows Figma's error, such as its rate limit, and keeps the token for a retry", async () => {
    importFigmaFlowMock.mockRejectedValue(new Error("Figma's API limit has been reached for this token. Export the frames as images and upload them instead."));
    await openFlowTab();
    fireEvent.change(screen.getByLabelText("Figma link"), { target: { value: "https://www.figma.com/design/K/App" } });
    fireEvent.change(screen.getByLabelText("Figma personal access token"), { target: { value: "figd_secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Import frames/i }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith("Figma import failed", expect.objectContaining({ description: expect.stringMatching(/upload them instead/) })));
  });

  it("treats uploaded screens as the live app by default and sends that source", async () => {
    analyzeAppFlowMock.mockResolvedValue(flowResult());
    await openFlowTab();
    expect(screen.getByRole("radio", { name: /Live app/i })).toBeChecked();
    await uploadFlowFiles(["a.png", "b.png"]);
    fireEvent.change(screen.getByPlaceholderText(/New user onboarding/i), { target: { value: "Checkout" } });
    fireEvent.click(screen.getByRole("button", { name: /Run flow audit/i }));
    await waitFor(() => expect(analyzeAppFlowMock).toHaveBeenCalled());
    expect(analyzeAppFlowMock.mock.calls[0][0].source).toBe("live");
  });

  it("switches to Figma design after a Figma import, and the user can switch back", async () => {
    importFigmaFlowMock.mockResolvedValue({
      frames: [{ id: "1:1", name: "A", imageDataUrl: "data:image/jpeg;base64,a" }, { id: "1:2", name: "B", imageDataUrl: "data:image/jpeg;base64,b" }],
      orderSource: "prototype",
      totalFrames: 2,
    });
    await openFlowTab();
    fireEvent.change(screen.getByLabelText("Figma link"), { target: { value: "https://www.figma.com/design/K/App" } });
    fireEvent.change(screen.getByLabelText("Figma personal access token"), { target: { value: "figd_secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Import frames/i }));
    await waitFor(() => expect(screen.getByRole("radio", { name: /Figma design/i })).toBeChecked());
    fireEvent.click(screen.getByRole("radio", { name: /Live app/i }));
    expect(screen.getByRole("radio", { name: /Live app/i })).toBeChecked();
  });
});
