import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const signOutMock = vi.fn();
let mockUser: { uid: string; email: string; displayName: string | null } | null = null;
let mockProfile: { displayName: string | null } | null = null;

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mockUser, profile: mockProfile, signOut: signOutMock, loading: false }),
}));

let mockPlanStatus = "ready";
vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: "Growth", planStatus: mockPlanStatus, subscription: null }),
}));

let mockSummary: import("@/lib/navSummary").NavSummary | null = null;
vi.mock("@/hooks/useNavSummary", () => ({ useNavSummary: () => mockSummary }));

vi.mock("@/components/NewAuditModal", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div>Audit form open</div> : null),
}));

import WorkspaceNav from "./WorkspaceNav";

describe("WorkspaceNav", () => {
  beforeEach(() => {
    mockUser = null;
    mockProfile = null;
    mockPlanStatus = "ready";
    mockSummary = null;
    signOutMock.mockReset();
  });

  it("shows 'Plan unavailable' instead of a plan name when the subscription check failed", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockProfile = { displayName: "Jane" };
    mockPlanStatus = "error";
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    expect(screen.getByText("Plan unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Growth plan")).not.toBeInTheDocument();
  });

  it("groups the sections: everyday work first, then tools, with no separate Home item", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    const work = screen.getByRole("list", { name: "Workspace" });
    ["Dashboard", "Action center", "Audits", "Monitoring"].forEach((label) =>
      expect(within(work).getByText(label)).toBeInTheDocument()
    );
    const tools = screen.getByRole("list", { name: "Tools" });
    ["Funnels", "Message match", "Competitors", "Experiments", "App audit", "Reports"].forEach((label) =>
      expect(within(tools).getByText(label)).toBeInTheDocument()
    );
    expect(screen.queryByText("Home")).not.toBeInTheDocument();
    expect(screen.getByText("Competitors").closest("a")).toHaveAttribute("href", "/competitor-analysis");
    expect(screen.getByText("Experiments").closest("a")).toHaveAttribute("href", "/workbench");
  });

  it("opens the new audit form from the New audit button", async () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "New audit" }));
    expect(await screen.findByText("Audit form open")).toBeInTheDocument();
  });

  it("lists the user's recent sites with their score, linking to each site's page", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockSummary = { sites: [{ domain: "automattic.com", score: 62 }], totalSites: 1, openIssues: 0 };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    const sites = screen.getByRole("list", { name: "Your sites" });
    const link = within(sites).getByText("automattic.com").closest("a");
    expect(link).toHaveAttribute("href", "/sites/automattic.com");
    expect(within(link as HTMLElement).getByText("62")).toBeInTheDocument();
    expect(screen.queryByText(/All sites/)).not.toBeInTheDocument();
  });

  it("links to all sites when there are more than the nav shows", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockSummary = { sites: [{ domain: "a.com", score: 50 }], totalSites: 8, openIssues: 0 };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    expect(screen.getByText("All 8 sites").closest("a")).toHaveAttribute("href", "/dashboard");
  });

  it("shows how many issues are open next to Action center", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockSummary = { sites: [], totalSites: 0, openIssues: 12 };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    const link = screen.getByText("Action center").closest("a") as HTMLElement;
    expect(within(link).getByText("12")).toBeInTheDocument();
    expect(link).toHaveAccessibleName("Action center, 12 open issues");
  });

  it("leaves the sites list out when the user has no sites yet", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    expect(screen.queryByRole("list", { name: "Your sites" })).not.toBeInTheDocument();
  });

  it("highlights the active section based on the current route", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockProfile = { displayName: "Jane" };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    const dashboardLink = screen.getByText("Dashboard").closest("a");
    expect(dashboardLink).toHaveClass("bg-secondary");
  });

  it("shows a profile row with the account's name (from the Firestore profile) and plan when signed in", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockProfile = { displayName: "Jane" };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    expect(screen.getByText("Jane")).toBeInTheDocument();
    expect(screen.getByText("Growth plan")).toBeInTheDocument();
  });

  it("falls back to the email only while the profile name hasn't been set yet, ignoring any stale Firebase Auth displayName", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: "Stale Auth Name" };
    mockProfile = { displayName: null };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    expect(screen.getByText("user@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Stale Auth Name")).not.toBeInTheDocument();
  });

  it("shows a Sign in button instead of a profile row when signed out", () => {
    mockUser = null;
    const onSignIn = vi.fn();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav onSignIn={onSignIn} />
      </MemoryRouter>
    );

    expect(screen.queryByText("Jane")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Sign in"));
    expect(onSignIn).toHaveBeenCalled();
  });

  it("pins the profile row below the nav sections, in its own bordered footer", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockProfile = { displayName: "Jane" };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    const profileEl = screen.getByText("Jane");
    const lastNavEl = screen.getByText("Reports");
    // eslint-disable-next-line no-bitwise
    expect(lastNavEl.compareDocumentPosition(profileEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const profileButton = profileEl.closest("button");
    expect(profileButton).toHaveClass("border-t");
  });

  it("constrains the profile button to the sidebar's width so a long email truncates instead of overflowing", () => {
    mockUser = { uid: "uid-1", email: "experiments@genuinecro.com", displayName: null };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    const profileButton = screen.getByText("experiments@genuinecro.com").closest("button");
    expect(profileButton).toHaveClass("w-full");
  });

  it("positions the Sign in button below the nav sections when signed out", () => {
    mockUser = null;
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    const signInEl = screen.getByText("Sign in");
    const lastNavEl = screen.getByText("Reports");
    // eslint-disable-next-line no-bitwise
    expect(lastNavEl.compareDocumentPosition(signInEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is off-screen by default on mobile and slides in when isOpen is true", () => {
    const { container, rerender } = render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );
    expect(container.querySelector("nav")).toHaveClass("-translate-x-full");

    rerender(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav isOpen />
      </MemoryRouter>
    );
    expect(container.querySelector("nav")).toHaveClass("translate-x-0");
  });

  it("calls onNavigate when a nav link is clicked, so mobile callers can close the drawer", () => {
    const onNavigate = vi.fn();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav onNavigate={onNavigate} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText("Audits"));
    expect(onNavigate).toHaveBeenCalled();
  });

  it("calls onNavigate in addition to onSignIn when Sign in is clicked", () => {
    mockUser = null;
    const onNavigate = vi.fn();
    const onSignIn = vi.fn();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav onNavigate={onNavigate} onSignIn={onSignIn} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByText("Sign in"));
    expect(onNavigate).toHaveBeenCalled();
    expect(onSignIn).toHaveBeenCalled();
  });

  it("renders a desktop collapse toggle when onToggleCollapse is provided, and calls it on click", () => {
    const onToggleCollapse = vi.fn();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav onToggleCollapse={onToggleCollapse} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(onToggleCollapse).toHaveBeenCalled();
  });

  it("does not render a desktop collapse toggle when onToggleCollapse is absent", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav />
      </MemoryRouter>
    );

    expect(screen.queryByRole("button", { name: "Collapse sidebar" })).not.toBeInTheDocument();
  });

  it("shrinks to an icon rail on desktop when collapsed, keeping every section reachable", () => {
    mockUser = { uid: "uid-1", email: "user@example.com", displayName: null };
    mockSummary = { sites: [{ domain: "a.com", score: 50 }], totalSites: 1, openIssues: 3 };
    const onToggleCollapse = vi.fn();
    const { container } = render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav isCollapsed onToggleCollapse={onToggleCollapse} />
      </MemoryRouter>
    );

    const nav = container.querySelector("nav")!;
    expect(nav).toHaveClass("md:w-14");
    expect(nav).not.toHaveClass("md:hidden");
    expect(screen.getByText("Funnels")).toHaveClass("md:sr-only");
    expect(screen.getByText("Funnels").closest("a")).toHaveAttribute("title", "Funnels");
    expect(screen.getByRole("list", { name: "Your sites" }).closest("div")).toHaveClass("md:hidden");
    expect(screen.queryByRole("button", { name: "Collapse sidebar" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(onToggleCollapse).toHaveBeenCalled();
  });

  it("links to help, contact and every policy page on any screen, signed in or not", () => {
    for (const user of [null, { uid: "uid-1", email: "user@example.com", displayName: null }]) {
      mockUser = user;
      const { unmount } = render(
        <MemoryRouter initialEntries={["/audits"]}>
          <WorkspaceNav />
        </MemoryRouter>
      );
      const links = screen.getByRole("list", { name: "Help and policies" });
      const hrefs = within(links).getAllByRole("link").map((a) => a.getAttribute("href"));
      expect(hrefs).toEqual(["/help", "/contact", "/free-cro-tools", "/privacy", "/terms", "/cancellation", "/delivery"]);
      expect(within(links).getByText("Refunds")).toHaveAttribute("title", "Cancellations and refunds");
      unmount();
    }
  });

  it("closes the mobile menu when a help or policy link is used", () => {
    const onNavigate = vi.fn();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav isOpen onNavigate={onNavigate} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText("Privacy"));
    expect(onNavigate).toHaveBeenCalled();
  });

  it("offers the help and policy pages from one button when the sidebar is collapsed", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <WorkspaceNav isCollapsed onToggleCollapse={() => {}} />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Help and policies" })).toBeInTheDocument();
  });
});
