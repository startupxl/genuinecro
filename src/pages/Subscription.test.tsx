import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const subscribeMock = vi.fn();
const refreshMock = vi.fn();
const cancelSubscriptionMock = vi.fn();
const confirmCheckoutMock = vi.fn();
let mockCurrentPlan = "Free";
let mockSubscription: Record<string, unknown> | null = null;
let mockAccess: { state: string; accessUntil: string | null } = { state: "none", accessUntil: null };

const toastMock = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { uid: "uid-1", email: "user@example.com" } }),
}));

vi.mock("@/hooks/useUsageTracking", () => ({
  useUsageTracking: () => ({
    usage: { used: 1, limit: 3, canAnalyze: true, requiresAuth: false, requiresPaid: false, periodStart: null, periodEnd: null },
  }),
}));

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({
    currentPlan: mockCurrentPlan,
    subscription: mockSubscription,
    access: mockAccess,
    loading: false,
    subscribe: subscribeMock,
    refresh: refreshMock,
    confirmCheckout: confirmCheckoutMock,
    cancelSubscription: cancelSubscriptionMock,
  }),
}));

// The Sites section has its own tests (SitesCard.test.tsx).
vi.mock("@/components/SitesCard", () => ({ default: () => <div data-testid="sites-card" /> }));

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

import Subscription from "./Subscription";

function renderPage(path = "/subscription") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Subscription />
    </MemoryRouter>
  );
}

describe("Subscription", () => {
  beforeEach(() => {
    mockCurrentPlan = "Free";
    mockSubscription = null;
    mockAccess = { state: "none", accessUntil: null };
    cancelSubscriptionMock.mockReset();
    confirmCheckoutMock.mockReset();
    Object.values(toastMock).forEach((fn) => fn.mockReset());
    subscribeMock.mockReset();
    refreshMock.mockReset();
    navigateMock.mockReset();
  });

  it("shows exactly four plans: Free, Pro, Agency, Enterprise", () => {
    renderPage();
    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.getByText("Pro")).toBeInTheDocument();
    expect(screen.getByText("Agency")).toBeInTheDocument();
    expect(screen.getByText("Enterprise")).toBeInTheDocument();
    expect(screen.queryByText("Starter")).not.toBeInTheDocument();
    expect(screen.queryByText("Growth")).not.toBeInTheDocument();
  });

  it("never markets API access or team collaboration anywhere on the page (still unbuilt)", () => {
    renderPage();
    expect(screen.queryByText(/API access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/team collaboration/i)).not.toBeInTheDocument();
  });

  it("markets funnel diagnostics on Pro now that the feature is real", () => {
    renderPage();
    expect(screen.getByText(/funnel diagnostics/i)).toBeInTheDocument();
  });

  it("shows Free at $0/mo with a 3 audit allowance and no subscribe button", () => {
    renderPage();
    expect(screen.getByText("$0")).toBeInTheDocument();
    expect(screen.getByText(/3 page audits total/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Get Free/i })).not.toBeInTheDocument();
  });

  it("shows Agency's per-site add-on pricing beyond the included 10 sites", () => {
    renderPage();
    expect(screen.getByText(/10 client sites included/i)).toBeInTheDocument();
    expect(screen.getByText(/\$29\/mo per additional site/i)).toBeInTheDocument();
  });

  it("shows each plan's sites: Free 1, Pro 3 plus paid extras", () => {
    renderPage();
    expect(screen.getByText("1 site")).toBeInTheDocument();
    expect(screen.getByText("3 sites included")).toBeInTheDocument();
    expect(screen.getByText("+$29/mo per extra site")).toBeInTheDocument();
  });

  it("shows the Sites section to a signed-in user", () => {
    renderPage();
    expect(screen.getByTestId("sites-card")).toBeInTheDocument();
  });

  it("shows Enterprise as Custom pricing with volume tiers and a Contact Sales CTA instead of instant checkout", () => {
    renderPage();
    expect(screen.getByText("Custom")).toBeInTheDocument();
    expect(screen.getByText(/10 \/ 100 \/ 1,000\+ accounts/i)).toBeInTheDocument();

    const contactButton = screen.getByRole("button", { name: /Contact Sales/i });
    fireEvent.click(contactButton);
    expect(navigateMock).toHaveBeenCalledWith("/contact");
    expect(subscribeMock).not.toHaveBeenCalled();
  });

  it("subscribes to Pro via PayPal with the live plan ID when Get Pro is clicked", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Get Pro/i }));
    expect(subscribeMock).toHaveBeenCalledWith("P-90R88089GU5681249NLFFYZQ", "pro");
  });

  it("shows Current Plan and disables the button for the user's active paid plan", () => {
    mockCurrentPlan = "Pro";
    renderPage();
    const button = screen.getByRole("button", { name: /Current Plan/i });
    expect(button).toBeDisabled();
  });

  describe("plan lifecycle", () => {
    const setActivePro = () => {
      mockCurrentPlan = "Pro";
      mockSubscription = { plan_name: "pro", status: "active", current_period_end: "2099-01-15T10:00:00Z" };
      mockAccess = { state: "active", accessUntil: null };
    };

    it("shows when an active plan renews and cancels only after the customer confirms", async () => {
      setActivePro();
      cancelSubscriptionMock.mockResolvedValue({ status: "cancelled", plan: "pro", access_until: "2099-01-15T10:00:00Z", email_sent: true });
      renderPage();

      expect(screen.getByText(/Renews on Jan 15, 2099/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Cancel plan" }));
      expect(await screen.findByText(/Cancel your Pro plan\?/)).toBeInTheDocument();
      expect(cancelSubscriptionMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getAllByRole("button", { name: "Cancel plan" }).at(-1)!);
      await waitFor(() => expect(cancelSubscriptionMock).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith(expect.stringContaining("Jan 15, 2099")));
    });

    it("shows the cancellation date and no cancel button once cancelled", () => {
      mockCurrentPlan = "Pro";
      mockSubscription = { plan_name: "pro", status: "cancelled", current_period_end: "2099-01-15T10:00:00Z" };
      mockAccess = { state: "cancelling", accessUntil: "2099-01-15T10:00:00.000Z" };
      renderPage();
      expect(screen.getByText(/Cancels on Jan 15, 2099/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Cancel plan" })).not.toBeInTheDocument();
    });

    it("tells the customer to update payment in PayPal after a failed payment", () => {
      mockCurrentPlan = "Agency";
      mockSubscription = { plan_name: "agency", status: "payment_failed" };
      mockAccess = { state: "payment_failed", accessUntil: "2099-01-15T10:00:00.000Z" };
      renderPage();
      expect(screen.getByText(/Payment failed/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Update your payment method in PayPal/ })).toHaveAttribute(
        "href",
        "https://www.paypal.com/myaccount/autopay/"
      );
      expect(screen.getByText(/to keep Agency/)).toBeInTheDocument();
    });

    it("confirms the subscription with the server on return from PayPal", async () => {
      confirmCheckoutMock.mockResolvedValue("active");
      renderPage("/subscription?success=true&subscription_id=I-123");
      await waitFor(() => expect(confirmCheckoutMock).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    });
  });
});
