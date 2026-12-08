import { describe, it, expect } from "vitest";
import { describeAccess, effectivePlan, paidThrough, laterOf, PAYMENT_GRACE_DAYS } from "./subscriptionAccess.js";

const NOW = Date.parse("2026-12-08T00:00:00Z");
const DAY = 86_400_000;

describe("describeAccess", () => {
  it("gives free with no subscription", () => {
    expect(describeAccess(null, NOW)).toEqual({ plan: "free", state: "none", access_until: null });
  });

  it("gives the plan while active", () => {
    expect(describeAccess({ status: "active", plan_name: "Pro" }, NOW)).toEqual({ plan: "pro", state: "active", access_until: null });
  });

  it("keeps a cancelled plan until its period end, then free", () => {
    const end = new Date(NOW + DAY).toISOString();
    expect(describeAccess({ status: "cancelled", plan_name: "agency", current_period_end: end }, NOW)).toEqual({
      plan: "agency",
      state: "cancelling",
      access_until: end,
    });
    expect(effectivePlan({ status: "cancelled", plan_name: "agency", current_period_end: end }, NOW + 2 * DAY)).toBe("free");
    expect(effectivePlan({ status: "cancelled", plan_name: "agency" }, NOW)).toBe("free");
  });

  it(`keeps the plan for ${PAYMENT_GRACE_DAYS} days after the first failed payment`, () => {
    const data = { status: "payment_failed", plan_name: "pro", payment_failed_at: new Date(NOW).toISOString() };
    expect(effectivePlan(data, NOW + (PAYMENT_GRACE_DAYS - 1) * DAY)).toBe("pro");
    expect(describeAccess(data, NOW + (PAYMENT_GRACE_DAYS + 1) * DAY)).toEqual({ plan: "free", state: "payment_failed", access_until: null });
  });

  it("gives free for suspended, expired and pending subscriptions", () => {
    for (const status of ["suspended", "expired", "approval_pending"]) {
      expect(effectivePlan({ status, plan_name: "pro" }, NOW)).toBe("free");
    }
  });
});

describe("paidThrough", () => {
  it("uses next_billing_time while active", () => {
    expect(paidThrough({ status: "ACTIVE", billing_info: { next_billing_time: "2027-01-08T00:00:00Z" } })).toBe("2027-01-08T00:00:00Z");
  });

  it("counts one month from the last payment once cancelled or after a failed renewal", () => {
    const sub = { status: "ACTIVE", billing_info: { next_billing_time: "2026-12-20T00:00:00Z", last_payment: { time: "2026-11-08T00:00:00Z" } } };
    expect(paidThrough(sub, { renewalFailed: true })).toBe("2026-12-08T00:00:00.000Z");
    expect(paidThrough({ ...sub, status: "CANCELLED" })).toBe("2026-12-08T00:00:00.000Z");
    expect(paidThrough({ status: "CANCELLED" })).toBeNull();
  });
});

describe("laterOf", () => {
  it("picks the later time and tolerates missing values", () => {
    expect(laterOf("2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z")).toBe("2026-02-01T00:00:00Z");
    expect(laterOf("2026-03-01T00:00:00Z", null)).toBe("2026-03-01T00:00:00Z");
    expect(laterOf(undefined, null)).toBeNull();
  });
});
