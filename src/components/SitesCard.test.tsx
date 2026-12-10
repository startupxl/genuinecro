import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SitesSummary } from "@/lib/api/sites";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const api = vi.hoisted(() => ({
  getSites: vi.fn(),
  removeSite: vi.fn(),
  buyExtraSites: vi.fn(),
  changeExtraSites: vi.fn(),
  confirmExtraSites: vi.fn(),
  cancelExtraSites: vi.fn(),
}));
vi.mock("@/lib/api/sites", () => api);

import SitesCard from "./SitesCard";

function summary(over: Partial<SitesSummary> = {}): SitesSummary {
  return {
    plan: "pro",
    included: 3,
    extraSites: 0,
    extraSitesPurchased: 0,
    limit: 3,
    used: 2,
    available: 1,
    overLimit: false,
    sites: [
      { domain: "shop.example", addedAt: "2026-11-01T00:00:00Z" },
      { domain: "client.example", addedAt: "2026-11-05T00:00:00Z" },
    ],
    locked: [],
    addon: null,
    extraSitePrice: 29,
    maxExtraSites: 100,
    lockDays: 30,
    extraSitesAvailable: true,
    ...over,
  };
}

const activeAddon = { status: "active", state: "active", quantity: 2, active_quantity: 2, pending_quantity: null, requested_quantity: null, current_period_end: "2027-01-10T00:00:00Z", access_until: null };

function renderCard(path = "/subscription") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SitesCard />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  Object.values(toastMock).forEach((fn) => fn.mockReset());
});

describe("SitesCard", () => {
  it("shows sites used out of allowed and the site list", async () => {
    api.getSites.mockResolvedValue(summary());
    renderCard();
    expect(await screen.findByTestId("sites-used")).toHaveTextContent("2 / 3");
    expect(screen.getByText("shop.example")).toBeInTheDocument();
    expect(screen.getByText("client.example")).toBeInTheDocument();
    expect(screen.getByText("1 slot free.")).toBeInTheDocument();
  });

  it("explains the 30-day lock and the end of monitoring before removing a site", async () => {
    api.getSites.mockResolvedValue(summary());
    api.removeSite.mockResolvedValue({ domain: "shop.example", unlocksAt: "2027-01-09T00:00:00Z" });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Remove shop.example" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/slot stays taken for 30 days/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Scheduled monitoring of this site stops/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove site" }));

    await waitFor(() => expect(api.removeSite).toHaveBeenCalledWith("shop.example"));
    expect(toastMock.success).toHaveBeenCalledWith(expect.stringMatching(/frees up on Jan 9, 2027/));
    expect(api.getSites).toHaveBeenCalledTimes(2);
  });

  it("lists recently removed sites with when their slot frees up", async () => {
    api.getSites.mockResolvedValue(summary({ locked: [{ domain: "old.example", removedAt: "2026-12-01T00:00:00Z", unlocksAt: "2026-12-31T00:00:00Z" }], used: 3 }));
    renderCard();
    expect(await screen.findByText(/old.example: slot frees up on Dec 31, 2026/)).toBeInTheDocument();
  });

  it("warns an account over its limit that it can't add sites, without dropping any", async () => {
    api.getSites.mockResolvedValue(summary({ plan: "free", included: 1, limit: 1, used: 2, overLimit: true }));
    renderCard();
    expect(await screen.findByText(/more sites than your plan includes/)).toBeInTheDocument();
  });

  it("sends a Pro user to PayPal to buy extra sites", async () => {
    api.getSites.mockResolvedValue(summary());
    api.buyExtraSites.mockResolvedValue({ approve_url: "https://paypal.example/approve" });
    const assign = vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, href: "" } as Location);
    renderCard();
    fireEvent.change(await screen.findByLabelText("Extra sites"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Add for $87/mo" }));
    await waitFor(() => expect(api.buyExtraSites).toHaveBeenCalledWith(3));
    assign.mockRestore();
  });

  it("offers Free an upgrade instead of extra sites", async () => {
    api.getSites.mockResolvedValue(summary({ plan: "free", included: 1, limit: 1, used: 1 }));
    renderCard();
    expect(await screen.findByText(/Extra sites are for Pro and Agency/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add for/ })).not.toBeInTheDocument();
  });

  it("shows the active add-on and changes its quantity through PayPal", async () => {
    api.getSites.mockResolvedValue(summary({ addon: activeAddon, extraSites: 2, extraSitesPurchased: 2, limit: 5 }));
    api.changeExtraSites.mockResolvedValue({ status: "active" });
    renderCard();
    expect(await screen.findByTestId("extra-sites-active")).toHaveTextContent("2 extra sites · $58/mo · renews Jan 10, 2027");
    fireEvent.change(screen.getByLabelText("Extra sites"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Change in PayPal" }));
    await waitFor(() => expect(api.changeExtraSites).toHaveBeenCalledWith(4));
    expect(toastMock.success).toHaveBeenCalledWith("Extra sites updated.");
  });

  it("says a quantity change is waiting for approval in PayPal", async () => {
    api.getSites.mockResolvedValue(summary({ addon: { ...activeAddon, pending_quantity: 4 }, extraSites: 2, limit: 5 }));
    renderCard();
    expect(await screen.findByText(/change to 4 extra sites is waiting for your approval/)).toBeInTheDocument();
  });

  it("cancels the add-on after confirming", async () => {
    api.getSites.mockResolvedValue(summary({ addon: activeAddon, extraSites: 2, limit: 5 }));
    api.cancelExtraSites.mockResolvedValue({ status: "cancelled", extra_sites: { ...activeAddon, access_until: "2027-01-10T00:00:00Z" } });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel extra sites" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel extra sites" }));
    await waitFor(() => expect(api.cancelExtraSites).toHaveBeenCalled());
    expect(toastMock.success).toHaveBeenCalledWith(expect.stringMatching(/keep counting until Jan 10, 2027/));
  });

  it("warns a Free account still paying for extra sites that they don't count", async () => {
    api.getSites.mockResolvedValue(summary({ plan: "free", included: 1, limit: 1, used: 1, addon: activeAddon, extraSitesPurchased: 2 }));
    renderCard();
    expect(await screen.findByText(/only count on Pro or Agency/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel extra sites" })).toBeInTheDocument();
  });

  it("confirms the add-on when PayPal sends the customer back", async () => {
    api.getSites.mockResolvedValue(summary({ addon: activeAddon, extraSites: 2, limit: 5 }));
    api.confirmExtraSites.mockResolvedValue({ status: "active", extra_sites: activeAddon });
    renderCard("/subscription?extra_sites=approved");
    await waitFor(() => expect(api.confirmExtraSites).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith("Your extra sites are ready to use."));
    expect(await screen.findByTestId("extra-sites-active")).toBeInTheDocument();
  });

  it("offers a retry when the sites can't be loaded", async () => {
    api.getSites.mockRejectedValueOnce(new Error("Couldn't load your sites. Try again shortly.")).mockResolvedValue(summary());
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("shop.example")).toBeInTheDocument();
  });
});
