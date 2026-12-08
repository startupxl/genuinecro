import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "./useAuth";
import { toast } from "sonner";

interface Subscription {
  paypal_subscription_id: string | null;
  plan_name: string;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancelled_at?: string | null;
  payment_failed_at?: string | null;
}

// Mirrors server/lib/subscriptionAccess.js describeAccess().
//   active          paid and renewing
//   cancelling      cancelled, paid features until accessUntil
//   payment_failed  renewal failed; paid features until accessUntil (grace), or none if it ran out
//   inactive / none no paid plan
export type AccessState = "none" | "active" | "cancelling" | "payment_failed" | "inactive";

export interface SubscriptionAccess {
  state: AccessState;
  accessUntil: string | null;
}

export type CheckoutResult = "active" | "pending" | "error";

interface AuthorizedUser {
  getIdToken: () => Promise<string>;
}

async function authorizedFetch(path: string, options: RequestInit, user: AuthorizedUser) {
  const token = await user.getIdToken();
  return fetch(path, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${token}`,
    },
  });
}

export type PlanStatus = "loading" | "ready" | "error";

// Mutable so tests can shrink the delay instead of faking timers.
export const SUBSCRIPTION_RETRY = { delayMs: 3000, maxAutoRetries: 2 };
// After PayPal sends the customer back: how often to ask the server whether
// PayPal has activated the subscription yet.
export const CHECKOUT_CONFIRM = { delayMs: 3000, attempts: 5 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function useSubscription() {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [currentPlan, setCurrentPlan] = useState("Free");
  const [access, setAccess] = useState<SubscriptionAccess>({ state: "none", accessUntil: null });
  const [planStatus, setPlanStatus] = useState<PlanStatus>("loading");
  const [loading, setLoading] = useState(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptsRef = useRef(0);

  const fetchSubscription = useCallback(async () => {
    if (!user) {
      setSubscription(null);
      setCurrentPlan("Free");
      setAccess({ state: "none", accessUntil: null });
      setPlanStatus("ready");
      return;
    }

    try {
      const res = await authorizedFetch("/api/paypal/subscription-status", { method: "GET" }, user);
      if (!res.ok) throw new Error("Failed to fetch subscription status");
      const data = await res.json();
      setSubscription(data.subscription);
      setCurrentPlan(
        data.plan && data.plan !== "free"
          ? data.plan.charAt(0).toUpperCase() + data.plan.slice(1)
          : "Free"
      );
      setAccess({ state: data.state ?? (data.plan && data.plan !== "free" ? "active" : "none"), accessUntil: data.access_until ?? null });
      retryAttemptsRef.current = 0;
      setPlanStatus("ready");
    } catch (err) {
      // Deliberately does NOT reset currentPlan: a transient failure must not
      // downgrade a known paying plan to "Free" (which also locks features).
      console.error("Failed to fetch subscription:", err);
      setPlanStatus("error");
      if (retryAttemptsRef.current < SUBSCRIPTION_RETRY.maxAutoRetries) {
        retryAttemptsRef.current += 1;
        retryTimerRef.current = setTimeout(fetchSubscription, SUBSCRIPTION_RETRY.delayMs);
      }
    }
  }, [user]);

  useEffect(() => {
    fetchSubscription();
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [fetchSubscription]);

  const subscribe = useCallback(
    async (paypalPlanId: string, planName: string) => {
      if (!user) {
        toast.error("Please sign in to subscribe");
        return;
      }

      setLoading(true);
      try {
        const res = await authorizedFetch(
          "/api/paypal/create-subscription",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              plan_id: paypalPlanId,
              plan_name: planName,
              return_url: `${window.location.origin}/subscription?success=true`,
              cancel_url: `${window.location.origin}/subscription?canceled=true`,
            }),
          },
          user
        );

        if (!res.ok) throw new Error("Failed to create subscription");
        const data = await res.json();

        if (data.approve_url) {
          window.location.href = data.approve_url;
        } else {
          throw new Error("No approval URL returned from PayPal");
        }
      } catch (err: any) {
        console.error("Subscribe error:", err);
        toast.error(err.message || "Failed to create subscription");
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  // Asks the server to check with PayPal directly, so the plan turns on even
  // if PayPal's webhook is slow. Polls briefly while PayPal is still activating.
  const confirmCheckout = useCallback(async (): Promise<CheckoutResult> => {
    if (!user) return "error";
    let result: CheckoutResult = "error";
    for (let attempt = 0; attempt < CHECKOUT_CONFIRM.attempts; attempt++) {
      if (attempt > 0) await sleep(CHECKOUT_CONFIRM.delayMs);
      try {
        const res = await authorizedFetch("/api/paypal/confirm-subscription", { method: "POST" }, user);
        if (!res.ok) {
          result = "error";
          continue;
        }
        const data = await res.json();
        result = data.status === "active" ? "active" : "pending";
        if (result === "active") break;
      } catch {
        result = "error";
      }
    }
    await fetchSubscription();
    return result;
  }, [user, fetchSubscription]);

  const cancelSubscription = useCallback(async () => {
    if (!user) throw new Error("Please sign in first");
    const res = await authorizedFetch("/api/paypal/cancel-subscription", { method: "POST" }, user);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Couldn't cancel your plan. Try again.");
    await fetchSubscription();
    return data as { status: string; plan: string; access_until: string | null; email_sent: boolean };
  }, [user, fetchSubscription]);

  return {
    subscription,
    currentPlan,
    access,
    planStatus,
    loading,
    subscribe,
    confirmCheckout,
    cancelSubscription,
    refresh: fetchSubscription,
  };
}
