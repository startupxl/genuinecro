import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const getActiveActionItemsMock = vi.fn();
const updateActionItemStatusMock = vi.fn();

vi.mock("@/lib/firebase/actionItems", () => ({
  getActiveActionItems: (...args: unknown[]) => getActiveActionItemsMock(...args),
  updateActionItemStatus: (...args: unknown[]) => updateActionItemStatusMock(...args),
}));

const toastErrorMock = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (...a: unknown[]) => toastErrorMock(...a), success: vi.fn() } }));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { uid: "uid-1" } }),
}));

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: "Free", subscription: null }),
}));

import ActionCenter from "./ActionCenter";

const baseItem = {
  id: "item-1",
  userId: "uid-1",
  url: "https://example.com",
  analysisType: "homepage",
  category: "ux-clarity",
  severity: "high" as const,
  title: "Weak headline",
  description: "Fix this",
  fix: "Do this",
  impactScore: 80,
  createdAt: "2026-06-01T00:00:00.000Z",
};

describe("ActionCenter", () => {
  beforeEach(() => {
    getActiveActionItemsMock.mockReset();
    updateActionItemStatusMock.mockReset().mockResolvedValue(undefined);
  });

  it("shows an empty state when there are no active issues", async () => {
    getActiveActionItemsMock.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("No open issues — you're all caught up.")).toBeInTheDocument();
    });
  });

  it("shows a plain-language expected effect but hides an older stored uplift figure", async () => {
    getActiveActionItemsMock.mockResolvedValue([
      { ...baseItem, status: "open", roiEstimate: "More visitors should reach the signup form" },
      { ...baseItem, id: "item-2", title: "Slow hero image", status: "open", roiEstimate: "Could increase conversion by 20-40%" },
    ]);
    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Slow hero image")).toBeInTheDocument();
    });
    expect(screen.getByText("More visitors should reach the signup form")).toBeInTheDocument();
    expect(screen.queryByText(/Could increase conversion/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\/ month/)).not.toBeInTheDocument();
  });

  it("moves an item to In Progress without removing it from the list", async () => {
    getActiveActionItemsMock.mockResolvedValue([{ ...baseItem, status: "open" }]);

    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Weak headline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("In progress"));

    await waitFor(() => {
      expect(updateActionItemStatusMock).toHaveBeenCalledWith("item-1", "in_progress");
    });
    expect(screen.getByText("Weak headline")).toBeInTheDocument();
  });

  it("removes an item from the list once marked Done", async () => {
    getActiveActionItemsMock.mockResolvedValue([{ ...baseItem, status: "open" }]);

    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Weak headline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Done"));

    await waitFor(() => {
      expect(updateActionItemStatusMock).toHaveBeenCalledWith("item-1", "resolved");
      expect(screen.queryByText("Weak headline")).not.toBeInTheDocument();
    });
  });

  it("highlights the item's current status", async () => {
    getActiveActionItemsMock.mockResolvedValue([{ ...baseItem, status: "in_progress" }]);

    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Weak headline")).toBeInTheDocument();
    });

    expect(screen.getByText("In progress")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("To do")).toHaveAttribute("aria-pressed", "false");
  });

  it("merges the same issue from repeat checks and updates every copy", async () => {
    getActiveActionItemsMock.mockResolvedValue([
      { ...baseItem, id: "old", status: "open", url: "https://example.com/job/?gh_src=1", createdAt: "2026-12-01T00:00:00.000Z" },
      { ...baseItem, id: "new", status: "open", url: "https://example.com/job?gh_src=2", createdAt: "2026-12-05T00:00:00.000Z" },
    ]);

    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText("Weak headline")).toHaveLength(1);
    });
    expect(screen.getByText("Seen in 2 checks")).toBeInTheDocument();
    expect(screen.getByText("/job")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Done"));

    await waitFor(() => {
      expect(updateActionItemStatusMock).toHaveBeenCalledWith("old", "resolved");
      expect(updateActionItemStatusMock).toHaveBeenCalledWith("new", "resolved");
      expect(screen.queryByText("Weak headline")).not.toBeInTheDocument();
    });
  });

  it("shows the fix and groups issues under their site", async () => {
    getActiveActionItemsMock.mockResolvedValue([
      { ...baseItem, id: "a", status: "open" },
      { ...baseItem, id: "b", status: "open", url: "https://other.com/", title: "Slow page" },
    ]);

    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /example\.com/ })).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: /other\.com/ })).toBeInTheDocument();
    expect(screen.getAllByText("Do this").length).toBeGreaterThan(0);
  });

  it("preselects the site from ?site=", async () => {
    getActiveActionItemsMock.mockResolvedValue([
      { ...baseItem, id: "a", status: "open", url: "https://a.com/" },
      { ...baseItem, id: "b", status: "open", url: "https://b.com/", title: "Slow page" },
    ]);
    render(
      <MemoryRouter initialEntries={["/action-center?site=b.com"]}>
        <ActionCenter />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveValue("b.com");
    });
    expect(screen.getByRole("heading", { name: /b\.com/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /^a\.com/ })).not.toBeInTheDocument();
  });

  it("falls back to all sites for an unknown ?site=", async () => {
    getActiveActionItemsMock.mockResolvedValue([
      { ...baseItem, id: "a", status: "open", url: "https://a.com/" },
      { ...baseItem, id: "b", status: "open", url: "https://b.com/", title: "Slow page" },
    ]);
    render(
      <MemoryRouter initialEntries={["/action-center?site=nope.com"]}>
        <ActionCenter />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /b\.com/ })).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: /a\.com/ })).toBeInTheDocument();
  });

  it("matches ?site= with www. or capitals", async () => {
    getActiveActionItemsMock.mockResolvedValue([
      { ...baseItem, id: "a", status: "open", url: "https://a.com/" },
      { ...baseItem, id: "b", status: "open", url: "https://b.com/", title: "Slow page" },
    ]);
    render(
      <MemoryRouter initialEntries={["/action-center?site=WWW.B.com"]}>
        <ActionCenter />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveValue("b.com"));
  });

  it("keeps the issue and says so when a status change fails", async () => {
    getActiveActionItemsMock.mockResolvedValue([{ ...baseItem, id: "a", status: "open" }]);
    updateActionItemStatusMock.mockRejectedValue(new Error("offline"));
    render(
      <MemoryRouter>
        <ActionCenter />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText("Weak headline")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith("Couldn't update the issue. Try again."));
    expect(screen.getByText("Weak headline")).toBeInTheDocument();
  });
});
