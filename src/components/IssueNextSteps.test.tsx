import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const generateVariantCopyMock = vi.fn();
vi.mock("@/lib/api/variantCopy", () => ({
  generateVariantCopy: (...args: unknown[]) => generateVariantCopyMock(...args),
}));

const navigateMock = vi.fn();
let mockCanGenerateVariants = true;
vi.mock("@/hooks/usePlanCapabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/usePlanCapabilities")>()),
  usePlanCapabilities: () => ({ canGenerateVariants: mockCanGenerateVariants, isLoading: false }),
}));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navigateMock,
}));

import IssueNextSteps from "./IssueNextSteps";
import type { MergedIssue } from "@/lib/actionCenter";

const issue: MergedIssue = {
  ids: ["a"],
  seenCount: 1,
  item: {
    id: "a",
    userId: "uid-1",
    url: "https://example.com/",
    analysisType: "homepage",
    category: "ux-clarity",
    severity: "high",
    title: "Wall of text",
    description: "Too much copy above the button",
    fix: "Cut it to two lines",
    impactScore: 80,
    status: "open",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
};

function renderSteps() {
  return render(
    <MemoryRouter>
      <IssueNextSteps issue={issue} />
    </MemoryRouter>
  );
}

describe("IssueNextSteps", () => {
  beforeEach(() => {
    generateVariantCopyMock.mockReset();
    navigateMock.mockReset();
    mockCanGenerateVariants = true;
  });

  it("shows the upgrade message instead of Write new copy on plans without it", () => {
    mockCanGenerateVariants = false;
    renderSteps();
    expect(screen.queryByRole("button", { name: "Write new copy" })).toBeNull();
    expect(screen.getByText("Variant copy generation requires Pro plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn into a test" })).toBeInTheDocument();
  });

  it("writes new copy and shows the variants", async () => {
    generateVariantCopyMock.mockResolvedValue({
      variants: [
        { label: "Short", copy: "Apply in 2 minutes", rationale: "r1" },
        { label: "Benefit", copy: "Work from anywhere", rationale: "r2" },
      ],
    });
    renderSteps();
    fireEvent.click(screen.getByRole("button", { name: "Write new copy" }));
    await waitFor(() => expect(screen.getByText("Apply in 2 minutes")).toBeInTheDocument());
    expect(screen.getByText("Work from anywhere")).toBeInTheDocument();
    expect(generateVariantCopyMock).toHaveBeenCalledWith({
      category: "ux-clarity",
      title: "Wall of text",
      description: "Too much copy above the button",
      fix: "Cut it to two lines",
    });
  });

  it("shows an error with a retry when writing copy fails", async () => {
    generateVariantCopyMock.mockRejectedValueOnce(new Error("boom")).mockResolvedValue({
      variants: [{ label: "Short", copy: "Apply in 2 minutes", rationale: "r" }],
    });
    renderSteps();
    fireEvent.click(screen.getByRole("button", { name: "Write new copy" }));
    await waitFor(() => expect(screen.getByText("Couldn't write copy.")).toBeInTheDocument());
    expect(screen.getAllByText(/Try again/)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Apply in 2 minutes")).toBeInTheDocument());
    expect(generateVariantCopyMock).toHaveBeenCalledTimes(2);
  });

  it("turns the issue into a test brief", () => {
    renderSteps();
    fireEvent.click(screen.getByRole("button", { name: "Turn into a test" }));
    expect(navigateMock).toHaveBeenCalledWith("/workbench/test-brief-writer", {
      state: {
        prefill: expect.objectContaining({ page: "https://example.com/", goal: "Conversion rate" }),
      },
    });
  });

  it("says so when no copy comes back", async () => {
    generateVariantCopyMock.mockResolvedValue({});
    renderSteps();
    fireEvent.click(screen.getByRole("button", { name: "Write new copy" }));
    await waitFor(() => expect(screen.getByText("No copy came back.")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
