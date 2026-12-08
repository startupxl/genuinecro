import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

const getIdTokenMock = vi.fn().mockResolvedValue("id-token-abc");
const fetchMock = vi.fn();
global.fetch = fetchMock;

// A stable user object, as the real useAuth provides (a new one per render
// would re-run the fetch effect on every render).
const mockUser = { getIdToken: getIdTokenMock };
vi.mock("./useAuth", () => ({
  useAuth: () => ({ user: mockUser }),
}));

import { useSubscription, SUBSCRIPTION_RETRY, CHECKOUT_CONFIRM } from "./useSubscription";

function okResponse(plan: string) {
  return {
    ok: true,
    json: async () => ({ subscription: { plan_name: plan, status: "active" }, plan }),
  };
}

describe("useSubscription", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    getIdTokenMock.mockClear();
    SUBSCRIPTION_RETRY.delayMs = 10;
    CHECKOUT_CONFIRM.delayMs = 5;
  });

  afterEach(() => {
    SUBSCRIPTION_RETRY.delayMs = 3000;
  });

  it("fetches subscription status with a bearer token and reports planStatus ready", async () => {
    fetchMock.mockResolvedValue(okResponse("growth"));

    const { result } = renderHook(() => useSubscription());

    await waitFor(() => expect(result.current.currentPlan).toBe("Growth"));
    expect(result.current.planStatus).toBe("ready");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/paypal/subscription-status",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer id-token-abc" }) })
    );
  });

  it("reports planStatus error instead of silently pretending the plan is Free when the fetch fails", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));

    const { result } = renderHook(() => useSubscription());

    await waitFor(() => expect(result.current.planStatus).toBe("error"));
  });

  it("retries automatically after a failure and recovers the real plan", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down")).mockResolvedValue(okResponse("agency"));

    const { result } = renderHook(() => useSubscription());

    await waitFor(() => expect(result.current.currentPlan).toBe("Agency"));
    expect(result.current.planStatus).toBe("ready");
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the last known plan when a later refresh fails, rather than downgrading to Free", async () => {
    fetchMock.mockResolvedValueOnce(okResponse("agency"));

    const { result } = renderHook(() => useSubscription());
    await waitFor(() => expect(result.current.currentPlan).toBe("Agency"));

    fetchMock.mockRejectedValue(new Error("network down"));
    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.currentPlan).toBe("Agency");
    expect(result.current.planStatus).toBe("error");
  });

  it("exposes the cancelling state and its end date from the server", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        subscription: { plan_name: "pro", status: "cancelled" },
        plan: "pro",
        state: "cancelling",
        access_until: "2099-01-15T10:00:00.000Z",
      }),
    });
    const { result } = renderHook(() => useSubscription());
    await waitFor(() => expect(result.current.access.state).toBe("cancelling"));
    expect(result.current.access.accessUntil).toBe("2099-01-15T10:00:00.000Z");
    expect(result.current.currentPlan).toBe("Pro");
  });

  it("confirmCheckout polls the server until PayPal reports the subscription active", async () => {
    fetchMock.mockImplementation(async (path: string) => {
      if (path === "/api/paypal/confirm-subscription") {
        const calls = fetchMock.mock.calls.filter(([p]) => p === path).length;
        return { ok: true, json: async () => ({ status: calls < 2 ? "pending" : "active" }) };
      }
      return okResponse("pro");
    });
    const { result } = renderHook(() => useSubscription());
    await waitFor(() => expect(result.current.planStatus).toBe("ready"));

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.confirmCheckout();
    });
    expect(outcome).toBe("active");
    expect(fetchMock.mock.calls.filter(([p]) => p === "/api/paypal/confirm-subscription")).toHaveLength(2);
  });

  it("cancelSubscription posts to the cancel endpoint and surfaces the server's error", async () => {
    fetchMock.mockImplementation(async (path: string) =>
      path === "/api/paypal/cancel-subscription"
        ? { ok: false, json: async () => ({ error: "PayPal didn't accept the cancellation." }) }
        : okResponse("pro")
    );
    const { result } = renderHook(() => useSubscription());
    await waitFor(() => expect(result.current.planStatus).toBe("ready"));
    await expect(result.current.cancelSubscription()).rejects.toThrow("PayPal didn't accept the cancellation.");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/paypal/cancel-subscription",
      expect.objectContaining({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer id-token-abc" }) })
    );
  });
});
