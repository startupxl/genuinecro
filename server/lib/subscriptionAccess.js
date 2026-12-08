// Which plan a stored subscription actually grants right now. Used by both the
// status endpoint (what the UI shows) and the auth middleware (what the API
// allows), so the two can never disagree.
//
// subscriptions/{uid} fields this reads:
//   status              active | cancelled | payment_failed | suspended | expired | approval_pending
//   plan_name           pro | agency
//   current_period_end  ISO time the paid period ends (PayPal's next_billing_time)
//   payment_failed_at   ISO time of the first failed renewal in the current run

// PayPal retries a failed renewal (by default once, after 5 days) and sends
// BILLING.SUBSCRIPTION.SUSPENDED when it gives up. Keep paid access for this
// long after the first failure so a card hiccup doesn't lock a customer out;
// suspension, or the window running out, ends it.
export const PAYMENT_GRACE_DAYS = 10;
const DAY_MS = 86_400_000;

function toTime(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
}

// { plan, state, access_until }
//   state: "none" | "active" | "cancelling" | "payment_failed" | "inactive"
//   access_until: when paid access ends for cancelling / payment_failed, else null
export function describeAccess(data, now = Date.now()) {
  const plan = data?.plan_name ? String(data.plan_name).toLowerCase() : null;
  if (!data || !plan) return { plan: "free", state: "none", access_until: null };

  switch (data.status) {
    case "active":
      return { plan, state: "active", access_until: null };
    case "cancelled": {
      // Paid through the end of the period they were last billed for.
      const end = toTime(data.current_period_end);
      if (end && end > now) return { plan, state: "cancelling", access_until: new Date(end).toISOString() };
      return { plan: "free", state: "inactive", access_until: null };
    }
    case "payment_failed": {
      const failedAt = toTime(data.payment_failed_at) ?? toTime(data.updated_at);
      const end = failedAt ? failedAt + PAYMENT_GRACE_DAYS * DAY_MS : null;
      if (end && end > now) return { plan, state: "payment_failed", access_until: new Date(end).toISOString() };
      return { plan: "free", state: "payment_failed", access_until: null };
    }
    default:
      return { plan: "free", state: "inactive", access_until: null };
  }
}

export function effectivePlan(data, now = Date.now()) {
  return describeAccess(data, now).plan;
}

// The end of the period a PayPal subscription has been paid for. While it is
// ACTIVE and renewing normally that's next_billing_time; otherwise (cancelled,
// or a renewal failed and next_billing_time is now a retry date) count one
// monthly cycle on from the last successful payment. All our plans bill monthly.
export function paidThrough(paypalSubscription, { renewalFailed = false } = {}) {
  const info = paypalSubscription?.billing_info;
  if (!renewalFailed && paypalSubscription?.status === "ACTIVE" && info?.next_billing_time) return info.next_billing_time;
  const last = toTime(info?.last_payment?.time);
  if (!last) return null;
  const d = new Date(last);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString();
}

// The later of two ISO times (either may be missing).
export function laterOf(a, b) {
  const ta = toTime(a);
  const tb = toTime(b);
  if (ta === null) return tb === null ? null : b;
  if (tb === null) return a;
  return ta >= tb ? a : b;
}
