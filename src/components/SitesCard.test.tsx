import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { SitesSummary } from "@/lib/api/sites";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const navigateMock = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const api = vi.hoisted(() => ({
  getSites: vi.fn(),
  removeSite: vi.fn(),
}));
vi.mock("@/lib/api/sites", () => api);

import SitesCard from "./SitesCard";

function summary(over: Partial<SitesSummary> = {}): SitesSummary {
  return {
    plan: "pro",
    included: 3,
    limit: 3,
    used: 2,
    available: 1,
    overLimit: false,
    sites: [
      { domain: "shop.example", addedAt: "2026-11-01T00:00:00Z" },
      { domain: "client.example", addedAt: "2026-11-05T00:00:00Z" },
    ],
    locked: [],
    upgrade: { action: "upgrade", plan: "agency", sites: 10 },
    lockDays: 30,
    ...over,
  };
}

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
  navigateMock.mockReset();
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

  it("sends Pro to Agency for more sites, with no way to buy extra sites", async () => {
    api.getSites.mockResolvedValue(summary());
    renderCard();
    expect(await screen.findByTestId("more-sites")).toHaveTextContent("Need more sites? Agency includes 10.");
    const plans = document.createElement("div");
    plans.id = "plans";
    plans.scrollIntoView = vi.fn();
    document.body.appendChild(plans);
    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Agency" }));
    expect(plans.scrollIntoView).toHaveBeenCalled();
    plans.remove();
    expect(document.body.textContent).not.toMatch(/extra site|add-on|\/mo/i);
  });

  it("sends Free to Pro's 3 sites", async () => {
    api.getSites.mockResolvedValue(summary({ plan: "free", included: 1, limit: 1, used: 1, available: 0, upgrade: { action: "upgrade", plan: "pro", sites: 3 } }));
    renderCard();
    expect(await screen.findByTestId("more-sites")).toHaveTextContent("Need more sites? Pro includes 3.");
    expect(screen.getByText(/Every slot is in use. To audit a new site, upgrade or remove a site./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upgrade to Pro" })).toBeInTheDocument();
  });

  it("asks Agency to contact us for more than 10 sites", async () => {
    api.getSites.mockResolvedValue(summary({ plan: "agency", included: 10, limit: 10, used: 10, available: 0, upgrade: { action: "contact", plan: null, sites: null } }));
    renderCard();
    expect(await screen.findByTestId("more-sites")).toHaveTextContent("Need more than 10 sites? Contact us about a plan that fits.");
    fireEvent.click(screen.getByRole("button", { name: "Contact us" }));
    expect(navigateMock).toHaveBeenCalledWith("/contact");
    expect(screen.queryByRole("button", { name: /Upgrade/ })).not.toBeInTheDocument();
  });

  it("offers a retry when the sites can't be loaded", async () => {
    api.getSites.mockRejectedValueOnce(new Error("Couldn't load your sites. Try again shortly.")).mockResolvedValue(summary());
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("shop.example")).toBeInTheDocument();
  });
});
