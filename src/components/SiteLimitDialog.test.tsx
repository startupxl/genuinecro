import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { reportSiteLimit, type SiteLimitDetails } from "@/lib/api/sites";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

import SiteLimitDialog from "./SiteLimitDialog";

const details = (over: Partial<SiteLimitDetails> = {}): SiteLimitDetails => ({
  code: "site_limit_reached",
  error: "new.example would be a new site.",
  domain: "new.example",
  plan: "pro",
  sites: { used: 3, limit: 3, included: 3, extraSites: 0, locked: 0 },
  canBuyExtraSites: true,
  canUpgrade: true,
  extraSitePrice: 29,
  ...over,
});

function renderDialog() {
  render(
    <MemoryRouter>
      <SiteLimitDialog />
    </MemoryRouter>,
  );
}

beforeEach(() => navigateMock.mockReset());

describe("SiteLimitDialog", () => {
  it("stays hidden until an audit is refused for the site limit", () => {
    renderDialog();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("offers Pro an extra site, an upgrade, or removing a site", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details()));
    expect(await screen.findByText("All 3 sites on your Pro plan are in use")).toBeInTheDocument();
    expect(screen.getByText("new.example")).toBeInTheDocument();
    expect(screen.getByText(/Add an extra site for \$29\/mo, upgrade to Agency/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add an extra site" }));
    expect(navigateMock).toHaveBeenCalledWith("/subscription#sites");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("offers Free an upgrade, not extra sites", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details({ plan: "free", sites: { used: 1, limit: 1, included: 1, extraSites: 0, locked: 0 }, canBuyExtraSites: false })));
    expect(await screen.findByText("Your Free plan includes 1 site")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add an extra site" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));
    expect(navigateMock).toHaveBeenCalledWith("/subscription");
  });

  it("offers Agency an extra site or removing one, with no upgrade", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details({ plan: "agency", canUpgrade: false, sites: { used: 10, limit: 10, included: 10, extraSites: 0, locked: 2 } })));
    expect(await screen.findByText(/2 held by recently removed sites/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /See plans|Upgrade/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove a site" }));
    expect(navigateMock).toHaveBeenCalledWith("/subscription#sites");
  });
});
