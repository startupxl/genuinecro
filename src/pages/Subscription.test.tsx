import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { uid: "uid-1", email: "owner@example.com" } }),
}));

vi.mock("@/hooks/useUsageTracking", () => ({
  useUsageTracking: () => ({ usage: { used: 3, limit: 250, canAnalyze: true, periodStart: null, periodEnd: null } }),
}));

vi.mock("@/components/AppShell", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const cancelSubscriptionMock = vi.fn();
const confirmCheckoutMock = vi.fn();
let subscriptionState: Record<string, unknown> = {};
vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({
    loading: false,
    subscribe: vi.fn(),
    refresh: vi.fn(),
    confirmCheckout: confirmCheckoutMock,
    cancelSubscription: cancelSubscriptionMock,
    ...subscriptionState,
  }),
}));

import Subscription from "./Subscription";

function renderPage(path = "/subscription") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Subscription />
    </MemoryRouter>
  );
}

const activePro = {
  currentPlan: "Pro",
  subscription: { plan_name: "pro", status: "active", current_period_end: "2099-01-15T10:00:00Z" },
  access: { state: "active", accessUntil: null },
};

describe("Subscription page", () => {
  beforeEach(() => {
    cancelSubscriptionMock.mockReset();
    confirmCheckoutMock.mockReset();
    Object.values(toastMock).forEach((fn) => fn.mockReset());
    subscriptionState = activePro;
  });

  it("shows when an active plan renews and lets the customer cancel after confirming", async () => {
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
    subscriptionState = {
      currentPlan: "Pro",
      subscription: { plan_name: "pro", status: "cancelled", current_period_end: "2099-01-15T10:00:00Z" },
      access: { state: "cancelling", accessUntil: "2099-01-15T10:00:00.000Z" },
    };
    renderPage();
    expect(screen.getByText(/Cancels on Jan 15, 2099/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel plan" })).not.toBeInTheDocument();
  });

  it("tells the customer to update payment in PayPal after a failed payment", () => {
    subscriptionState = {
      currentPlan: "Agency",
      subscription: { plan_name: "agency", status: "payment_failed" },
      access: { state: "payment_failed", accessUntil: "2099-01-15T10:00:00.000Z" },
    };
    renderPage();
    expect(screen.getByText(/Payment failed/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Update your payment method in PayPal/ })).toHaveAttribute(
      "href",
      "https://www.paypal.com/myaccount/autopay/"
    );
    expect(screen.getByText(/to keep Agency/)).toBeInTheDocument();
  });

  it("confirms the subscription with the server on return from PayPal", async () => {
    subscriptionState = { currentPlan: "Free", subscription: null, access: { state: "none", accessUntil: null } };
    confirmCheckoutMock.mockResolvedValue("active");
    renderPage("/subscription?success=true&subscription_id=I-123");
    await waitFor(() => expect(confirmCheckoutMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
  });
});
