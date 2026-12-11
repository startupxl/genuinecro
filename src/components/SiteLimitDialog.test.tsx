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
  sites: { used: 3, limit: 3, locked: 0 },
  upgrade: { action: "upgrade", plan: "agency", sites: 10 },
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

  it("offers Pro an upgrade to Agency's 10 sites, or removing a site", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details()));
    expect(await screen.findByText("All 3 sites on your Pro plan are in use")).toBeInTheDocument();
    expect(screen.getByText("new.example")).toBeInTheDocument();
    expect(screen.getByText("Upgrade to Agency for 10 sites, or remove a site you no longer audit.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Agency" }));
    expect(navigateMock).toHaveBeenCalledWith("/subscription#plans");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("offers Free an upgrade to Pro's 3 sites", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details({ plan: "free", sites: { used: 1, limit: 1, locked: 0 }, upgrade: { action: "upgrade", plan: "pro", sites: 3 } })));
    expect(await screen.findByText("Your Free plan includes 1 site")).toBeInTheDocument();
    expect(screen.getByText(/Upgrade to Pro for 3 sites/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Pro" }));
    expect(navigateMock).toHaveBeenCalledWith("/subscription#plans");
  });

  it("asks Agency to contact us for more than 10 sites", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details({ plan: "agency", sites: { used: 10, limit: 10, locked: 2 }, upgrade: { action: "contact", plan: null, sites: null } })));
    expect(await screen.findByText(/2 held by recently removed sites/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Upgrade/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Contact us" }));
    expect(navigateMock).toHaveBeenCalledWith("/contact");
  });

  it("never mentions buying extra sites", async () => {
    renderDialog();
    act(() => void reportSiteLimit(details()));
    await screen.findByRole("alertdialog");
    expect(screen.getByRole("alertdialog").textContent).not.toMatch(/extra site|add-on|\$\d/i);
  });
});
