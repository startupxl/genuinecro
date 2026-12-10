import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const authState: { user: { uid: string } | null } = { user: null };
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => authState,
}));

const listSiteSettingsMock = vi.fn();
vi.mock("@/lib/firebase/siteSettings", () => ({
  listSiteSettings: (...args: unknown[]) => listSiteSettingsMock(...args),
}));

import SignificanceCalculator from "./SignificanceCalculator";

function renderPage() {
  return render(
    <MemoryRouter>
      <SignificanceCalculator />
    </MemoryRouter>
  );
}

function fillAndSubmit(values: { controlVisitors: string; controlConversions: string; variantVisitors: string; variantConversions: string }) {
  fireEvent.change(screen.getByLabelText(/Control visitors/i), { target: { value: values.controlVisitors } });
  fireEvent.change(screen.getByLabelText(/Control conversions/i), { target: { value: values.controlConversions } });
  fireEvent.change(screen.getByLabelText(/Variant visitors/i), { target: { value: values.variantVisitors } });
  fireEvent.change(screen.getByLabelText(/Variant conversions/i), { target: { value: values.variantConversions } });
  fireEvent.click(screen.getByRole("button", { name: /Calculate/i }));
}

describe("SignificanceCalculator", () => {
  it("declares a clear win as significant", () => {
    renderPage();
    fillAndSubmit({ controlVisitors: "10000", controlConversions: "300", variantVisitors: "10000", variantConversions: "400" });

    expect(screen.getByText(/Significant/i)).toBeInTheDocument();
    expect(screen.getByText("3.00%")).toBeInTheDocument();
    expect(screen.getByText("4.00%")).toBeInTheDocument();
  });

  it("declares a noisy small-sample difference as not significant", () => {
    renderPage();
    fillAndSubmit({ controlVisitors: "50", controlConversions: "5", variantVisitors: "50", variantConversions: "6" });

    expect(screen.getByText(/Not significant/i)).toBeInTheDocument();
  });

  it("does not require sign-in or show any gated app navigation", () => {
    renderPage();
    expect(screen.queryByText("Dashboard")).not.toBeInTheDocument();
  });
});

// The worked example in "Valuing A/B test results".
const EXAMPLE = { controlVisitors: "70000", controlConversions: "1750", variantVisitors: "70000", variantConversions: "1925" };

function setField(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("SignificanceCalculator: valuing the result", () => {
  beforeEach(() => {
    authState.user = null;
    listSiteSettingsMock.mockReset().mockResolvedValue([]);
  });

  it("always shows the 95% range of the lift", () => {
    renderPage();
    fillAndSubmit(EXAMPLE);
    expect(screen.getByText(/95% range of the lift: \+3\.3% to \+16\.7%/)).toBeInTheDocument();
  });

  it("shows no money until the planned sample size is entered", () => {
    renderPage();
    fillAndSubmit(EXAMPLE);
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");
    expect(screen.getByText(/Enter the planned visitors per group/i)).toBeInTheDocument();
    expect(screen.queryByText(/in extra/i)).not.toBeInTheDocument();
  });

  it("shows no money before the planned sample size is reached", () => {
    renderPage();
    fillAndSubmit(EXAMPLE);
    setField(/Planned visitors per group/i, "80000");
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");
    expect(screen.getByText(/No value shown yet: the test planned 80,000 visitors per group/i)).toBeInTheDocument();
    expect(screen.queryByText(/in extra/i)).not.toBeInTheDocument();
  });

  it("shows no money when the sample-ratio check fails", () => {
    renderPage();
    fillAndSubmit({ controlVisitors: "50000", controlConversions: "1250", variantVisitors: "51500", variantConversions: "1420" });
    setField(/Planned visitors per group/i, "40000");
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");
    expect(screen.getByText(/further apart than a 50\/50 split allows/i)).toBeInTheDocument();
    expect(screen.queryByText(/in extra/i)).not.toBeInTheDocument();
  });

  it("values the worked example as Measured contribution, with its range", () => {
    renderPage();
    fillAndSubmit(EXAMPLE);
    setField(/Planned visitors per group/i, "65000");
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");
    setField(/Contribution margin/i, "40");

    expect(screen.getByText("Measured")).toBeInTheDocument();
    expect(screen.getByText("$98,100 a year")).toBeInTheDocument();
    expect(screen.getByText(/in extra contribution/i)).toBeInTheDocument();
    expect(screen.getByText(/\$47,500 to \$240,500 a year/)).toBeInTheDocument();
    expect(screen.queryByText(/In ad-budget terms/i)).not.toBeInTheDocument();
  });

  it("says revenue, before costs, when no margin is entered", () => {
    renderPage();
    fillAndSubmit(EXAMPLE);
    setField(/Planned visitors per group/i, "65000");
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");

    expect(screen.getByText(/in extra revenue, before costs/i)).toBeInTheDocument();
    expect(screen.queryByText(/extra contribution/i)).not.toBeInTheDocument();
  });

  it("shows equivalent ad spend and the new CAC apart from the value", () => {
    renderPage();
    fillAndSubmit(EXAMPLE);
    setField(/Planned visitors per group/i, "65000");
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");
    setField(/Contribution margin/i, "40");
    setField(/Share of orders from new customers/i, "60");
    setField(/Ad spend a month/i, "70000");

    expect(screen.getByText(/In ad-budget terms/i)).toBeInTheDocument();
    expect(screen.getByText("$57,200")).toBeInTheDocument();
    expect(screen.getByText("$29.13")).toBeInTheDocument();
    // The headline value is unchanged by the ad-spend inputs.
    expect(screen.getByText("$98,100 a year")).toBeInTheDocument();
  });

  it("fills the business inputs from a signed-in user's site settings", async () => {
    authState.user = { uid: "uid-1" };
    listSiteSettingsMock.mockResolvedValue([
      { domain: "shop.example", settings: { monthlyTraffic: 150000, averageOrderValue: 80, contributionMargin: 40 } },
    ]);
    renderPage();
    fillAndSubmit(EXAMPLE);
    await waitFor(() => expect(screen.getByLabelText(/Fill from a site/i)).toBeInTheDocument());
    expect(listSiteSettingsMock).toHaveBeenCalledWith("uid-1");

    fireEvent.change(screen.getByLabelText(/Fill from a site/i), { target: { value: "shop.example" } });
    expect(screen.getByLabelText(/Visitors a month to the tested page/i)).toHaveValue(150000);
    expect(screen.getByLabelText(/Contribution margin/i)).toHaveValue(40);

    setField(/Planned visitors per group/i, "65000");
    expect(screen.getByText("$98,100 a year")).toBeInTheDocument();
  });

  it("reports a losing variant as the loss avoided", () => {
    renderPage();
    fillAndSubmit({ controlVisitors: "70000", controlConversions: "1925", variantVisitors: "70000", variantConversions: "1750" });
    setField(/Planned visitors per group/i, "65000");
    setField(/Visitors a month to the tested page/i, "150000");
    setField(/Average order value/i, "80");
    setField(/Contribution margin/i, "40");
    expect(screen.getByText(/Not shipping it avoids that loss/i)).toBeInTheDocument();
  });
});
