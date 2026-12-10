import { collection, query, where, limit, getDocs } from "firebase/firestore";
import { describeAccess, paidThrough, laterOf } from "./subscriptionAccess.js";
import { MAX_EXTRA_SITES } from "../config/limits.js";

// The "Extra sites" add-on: a second PayPal subscription, separate from the
// Pro/Agency plan, on a quantity-supported billing plan at $29/mo per unit.
// Its state lives in extraSites/{uid}, written only by the server user:
//
//   paypal_subscription_id  the add-on's PayPal subscription
//   status                  approval_pending | active | payment_failed | suspended | cancelled | expired
//   quantity                extra sites PayPal is billing for (0 until it is active)
//   requested_quantity      what the customer picked at checkout, until PayPal activates it
//   pending_quantity        a quantity change waiting for the customer's approval in PayPal
//   current_period_end      end of the period paid for (PayPal's next_billing_time)
//   payment_failed_at       first failed renewal in the current run
//   cancelled_at, created_at, updated_at
//
// The add-on is independent of the main plan: cancelling or downgrading the
// plan leaves it (and its billing) alone, but extra sites only count on a plan
// that can use them (EXTRA_SITE_PLANS). The Subscription page warns about that.

export const EXTRA_SITES_COLLECTION = "extraSites";

export function extraSitePlanId(env = process.env) {
  return env.PAYPAL_PLAN_ID_EXTRA_SITE || null;
}

// A whole number of extra sites between 1 and MAX_EXTRA_SITES, or null.
export function parseQuantity(raw) {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_EXTRA_SITES) return null;
  return n;
}

// PayPal reports quantity as a string ("3"); missing means 1.
export function paypalQuantity(resource) {
  if (resource?.quantity === undefined || resource?.quantity === null || resource?.quantity === "") return 1;
  const n = Number(resource.quantity);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// Extra sites the add-on gives right now. Same rules as paid plan access
// (subscriptionAccess.js): active counts; a cancelled add-on counts to the end
// of the period paid for; a failed renewal counts through the grace period;
// suspended, expired or never activated counts for nothing.
export function activeExtraSites(addon, now = Date.now()) {
  if (!addon) return 0;
  const quantity = Math.max(0, Math.floor(Number(addon.quantity) || 0));
  if (quantity === 0) return 0;
  const access = describeAccess({ ...addon, plan_name: "extra_sites" }, now);
  return access.plan === "extra_sites" ? quantity : 0;
}

// What the UI shows about the add-on.
export function describeExtraSites(addon, now = Date.now()) {
  if (!addon?.paypal_subscription_id) return null;
  const access = describeAccess({ ...addon, plan_name: "extra_sites" }, now);
  return {
    status: addon.status ?? null,
    state: access.state,
    quantity: Math.max(0, Math.floor(Number(addon.quantity) || 0)),
    active_quantity: activeExtraSites(addon, now),
    pending_quantity: addon.pending_quantity ?? null,
    requested_quantity: addon.requested_quantity ?? null,
    current_period_end: addon.current_period_end ?? null,
    access_until: access.access_until,
  };
}

const LIVE_STATUSES = new Set(["active", "payment_failed", "suspended"]);
const TERMINAL_STATUSES = new Set(["cancelled", "expired"]);

// True when the add-on is still a live PayPal subscription (change its quantity, don't start another).
export function isLiveAddon(addon) {
  return Boolean(addon?.paypal_subscription_id) && LIVE_STATUSES.has(addon.status);
}

export function isEndedAddon(addon) {
  return TERMINAL_STATUSES.has(String(addon?.status || "").toLowerCase());
}

function billingFields(resource) {
  const out = {};
  const last = resource?.billing_info?.last_payment?.time;
  const next = resource?.billing_info?.next_billing_time;
  if (last) out.current_period_start = last;
  if (next) out.current_period_end = next;
  return out;
}

// The patch for extraSites/{uid} when PayPal reports the add-on ACTIVE with
// `resource` (from a webhook, the confirm call or a quantity change). Null
// when it changes nothing (a late event for an add-on that has since ended).
export function activePatch(current, resource, now = new Date().toISOString()) {
  if (isEndedAddon(current)) return null;
  const quantity = paypalQuantity(resource);
  const patch = {
    status: "active",
    payment_failed_at: null,
    updated_at: now,
    ...billingFields(resource),
  };
  if (quantity !== null) {
    patch.quantity = quantity;
    patch.requested_quantity = null;
    // A change the customer approved shows up as the new quantity.
    if (current?.pending_quantity != null && Number(current.pending_quantity) === quantity) patch.pending_quantity = null;
  }
  return patch;
}

// Webhook events about the add-on subscription -> what to store. `status` is
// the event's meaning: active | updated | cancelled | suspended | expired | payment_failed.
export function eventPatch(current, status, resource, now = new Date().toISOString()) {
  if (status === "active") return activePatch(current, resource, now);
  if (status === "updated") {
    // BILLING.SUBSCRIPTION.UPDATED: a quantity change went through (or was
    // made in PayPal). Only an active add-on's quantity is taken from it.
    if (resource?.status !== "ACTIVE" || current?.status !== "active") return null;
    return activePatch(current, resource, now);
  }
  if (status === "cancelled") {
    if (current?.status === "cancelled" && current.cancelled_at) return null;
    return {
      status: "cancelled",
      current_period_end:
        current?.status === "payment_failed"
          ? paidThrough(resource, { renewalFailed: true })
          : laterOf(current?.current_period_end, paidThrough(resource)),
      cancelled_at: current?.cancelled_at || now,
      payment_failed_at: null,
      pending_quantity: null,
      updated_at: now,
    };
  }
  if (status === "payment_failed") {
    if (!["active", "payment_failed"].includes(current?.status)) return null;
    return {
      status: "payment_failed",
      payment_failed_at: (current.status === "payment_failed" && current.payment_failed_at) || now,
      updated_at: now,
    };
  }
  if (status === "suspended" || status === "expired") {
    if (isEndedAddon(current)) return null;
    return { status, pending_quantity: null, updated_at: now, ...billingFields(resource) };
  }
  return null;
}

// The extraSites/{uid} doc that owns a PayPal subscription, or null.
export async function findExtraSitesDoc(db, subscriptionId) {
  const matches = await getDocs(
    query(collection(db, EXTRA_SITES_COLLECTION), where("paypal_subscription_id", "==", subscriptionId), limit(1)),
  );
  if (matches.empty) return null;
  const snap = matches.docs[0];
  return { ref: snap.ref, uid: snap.id, current: snap.data?.() ?? {} };
}
