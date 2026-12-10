import express from "express";
import { doc, getDoc, setDoc, collection, query, where, limit, getDocs, updateDoc } from "firebase/firestore";
import { serverDb, ensureServerSignedIn, verifyIdToken } from "../firebaseServerAuth.js";
import { forgetPlan } from "../middleware/auth.js";
import { describeAccess, effectivePlan, paidThrough, laterOf } from "../lib/subscriptionAccess.js";
import { sendMail } from "../lib/mailer.js";
import { buildCancellationEmail } from "../lib/subscriptionEmail.js";
import { findExtraSitesDoc, eventPatch as extraSitesEventPatch } from "../lib/extraSites.js";

const router = express.Router();
// Defaults to LIVE (real payments). Set PAYPAL_ENV=sandbox only for testing, and
// then use sandbox credentials, plan IDs and webhook ID. Live needs live ones.
export const PAYPAL_BASE = process.env.PAYPAL_ENV === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";

// The plan a user gets is decided HERE, from the PayPal plan ID, never from a
// name the browser sends. Set PAYPAL_PLAN_ID_PRO / PAYPAL_PLAN_ID_AGENCY to the
// IDs of your PayPal billing plans.
function planNameForPlanId(planId) {
  const catalog = { pro: process.env.PAYPAL_PLAN_ID_PRO, agency: process.env.PAYPAL_PLAN_ID_AGENCY };
  for (const [name, id] of Object.entries(catalog)) {
    if (id && id === planId) return name;
  }
  return null;
}

// Where PayPal may send the customer back to. Anything else falls back to the
// default, so our checkout can't be used as an open redirect.
function allowedReturnOrigins() {
  const origins = new Set(["https://genuinecro.com", "https://www.genuinecro.com", "https://app.genuinecro.com"]);
  for (const raw of [process.env.FRONTEND_URL, ...(process.env.ALLOWED_RETURN_ORIGINS || "").split(",")]) {
    try {
      if (raw?.trim()) origins.add(new URL(raw.trim()).origin);
    } catch {
      // ignore malformed entries
    }
  }
  return origins;
}

export function safeReturnUrl(candidate, fallback) {
  try {
    const url = new URL(candidate);
    if (allowedReturnOrigins().has(url.origin) && url.pathname.startsWith("/subscription")) return url.toString();
  } catch {
    // fall through
  }
  return fallback;
}

// Asks PayPal to verify that a webhook call really came from PayPal.
// Fails closed: no webhook ID configured, or anything but SUCCESS, means reject.
async function verifyWebhookSignature(req) {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) {
    const err = new Error("PAYPAL_WEBHOOK_ID not configured");
    err.code = "not_configured";
    throw err;
  }
  const h = req.headers;
  const transmissionId = h["paypal-transmission-id"];
  const transmissionTime = h["paypal-transmission-time"];
  const certUrl = h["paypal-cert-url"];
  const authAlgo = h["paypal-auth-algo"];
  const transmissionSig = h["paypal-transmission-sig"];
  if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) return false;

  const accessToken = await getPayPalAccessToken();
  const res = await fetch(`${PAYPAL_BASE}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      auth_algo: authAlgo,
      cert_url: certUrl,
      transmission_id: transmissionId,
      transmission_sig: transmissionSig,
      transmission_time: transmissionTime,
      webhook_id: webhookId,
      webhook_event: req.body,
    }),
  });
  if (!res.ok) return false;
  const data = await res.json();
  return data.verification_status === "SUCCESS";
}

export async function getPayPalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("PayPal credentials not configured");

  const res = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal auth failed [${res.status}]: ${text}`);
  }

  const data = await res.json();
  return data.access_token;
}

export async function fetchPayPalSubscription(subscriptionId, accessToken) {
  const res = await fetch(`${PAYPAL_BASE}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal subscription lookup failed [${res.status}]: ${text}`);
  }
  return res.json();
}

export async function cancelPayPalSubscription(subscriptionId, accessToken, reason) {
  const res = await fetch(`${PAYPAL_BASE}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ reason }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal cancel failed [${res.status}]: ${text}`);
  }
}

function isAuthError(err) {
  return err.message === "Missing Authorization header" || err.message === "Invalid or expired token";
}

// Billing dates from a PayPal subscription. Only what PayPal actually sent, so
// a sparse event never wipes a period end we already know.
function billingFields(resource) {
  const out = {};
  const last = resource?.billing_info?.last_payment?.time;
  const next = resource?.billing_info?.next_billing_time;
  if (last) out.current_period_start = last;
  if (next) out.current_period_end = next;
  return out;
}

// A subscription PayPal has cancelled or expired can never become active again.
const TERMINAL_STATUSES = new Set(["cancelled", "expired"]);

// Finds the subscriptions/{uid} doc a PayPal subscription belongs to: either
// the live one, or one started at checkout while the user still had a paid
// plan (kept as pending so an abandoned checkout can't cost them that plan).
async function findSubscriptionDoc(subscriptionId) {
  for (const field of ["paypal_subscription_id", "pending_subscription_id"]) {
    const matches = await getDocs(
      query(collection(serverDb, "subscriptions"), where(field, "==", subscriptionId), limit(1))
    );
    if (!matches.empty) {
      const snap = matches.docs[0];
      return { ref: snap.ref, uid: snap.id, current: snap.data?.() ?? {}, pending: field === "pending_subscription_id" };
    }
  }
  return null;
}

// Records an ACTIVE PayPal subscription. When it was a pending checkout it
// becomes the live subscription, and the one it replaces is cancelled in
// PayPal so the customer isn't billed for two plans.
async function recordActive({ ref, uid, current, pending }, subscriptionId, paypalSub) {
  const planName = planNameForPlanId(paypalSub.plan_id) || (pending ? current.pending_plan_name : null);
  const update = {
    status: "active",
    ...(planName ? { plan_name: planName } : {}),
    payment_failed_at: null,
    updated_at: new Date().toISOString(),
    ...billingFields(paypalSub),
  };
  if (pending) {
    if (!planName) return false;
    Object.assign(update, {
      paypal_subscription_id: subscriptionId,
      pending_subscription_id: null,
      pending_plan_name: null,
      cancelled_at: null,
    });
  }
  await updateDoc(ref, update);
  forgetPlan(uid);

  const previousId = current.paypal_subscription_id;
  if (pending && previousId && previousId !== subscriptionId && ["active", "payment_failed"].includes(current.status)) {
    try {
      const accessToken = await getPayPalAccessToken();
      await cancelPayPalSubscription(previousId, accessToken, "Switched to another GenuineCRO plan");
    } catch (err) {
      // The new plan is live either way; flag the old one for a manual cancel.
      console.error(`Could not cancel replaced PayPal subscription ${previousId} for ${uid}:`, err.message);
    }
  }
  return true;
}

router.post("/create-subscription", async (req, res) => {
  try {
    const decoded = await verifyIdToken(req.headers.authorization);
    const { plan_id, return_url, cancel_url } = req.body;
    if (!plan_id || typeof plan_id !== "string") {
      return res.status(400).json({ error: "Missing plan_id" });
    }
    // plan_name from the client is ignored on purpose — see planNameForPlanId.
    const plan_name = planNameForPlanId(plan_id);
    if (!plan_name) {
      return res.status(400).json({ error: "Unknown plan" });
    }

    const accessToken = await getPayPalAccessToken();

    const subRes = await fetch(`${PAYPAL_BASE}/v1/billing/subscriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        plan_id,
        custom_id: decoded.uid,
        application_context: {
          brand_name: "GenuineCRO",
          locale: "en-US",
          shipping_preference: "NO_SHIPPING",
          user_action: "SUBSCRIBE_NOW",
          return_url: safeReturnUrl(return_url, "https://genuinecro.com/subscription?success=true"),
          cancel_url: safeReturnUrl(cancel_url, "https://genuinecro.com/subscription?canceled=true"),
        },
      }),
    });

    if (!subRes.ok) {
      const text = await subRes.text();
      throw new Error(`PayPal subscription creation failed [${subRes.status}]: ${text}`);
    }

    const subscription = await subRes.json();

    await ensureServerSignedIn();
    const ref = doc(serverDb, "subscriptions", decoded.uid);
    const existing = await getDoc(ref);
    const current = existing.exists() ? existing.data() : null;
    if (effectivePlan(current) !== "free") {
      // Still on a paid plan (or paid time left after cancelling): keep it
      // until this checkout actually goes through.
      await setDoc(ref, { pending_subscription_id: subscription.id, pending_plan_name: plan_name }, { merge: true });
    } else {
      await setDoc(
        ref,
        {
          paypal_subscription_id: subscription.id,
          plan_name,
          status: (subscription.status || "approval_pending").toLowerCase(),
          pending_subscription_id: null,
          pending_plan_name: null,
        },
        { merge: true }
      );
    }

    const approveLink = subscription.links?.find((l) => l.rel === "approve")?.href;

    res.json({
      subscription_id: subscription.id,
      approve_url: approveLink,
      status: subscription.status,
    });
  } catch (err) {
    console.error("PayPal create subscription error:", err);
    if (isAuthError(err)) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    res.status(500).json({ error: err.message || "Unknown error" });
  }
});

router.get("/subscription-status", async (req, res) => {
  try {
    const decoded = await verifyIdToken(req.headers.authorization);

    await ensureServerSignedIn();
    const snap = await getDoc(doc(serverDb, "subscriptions", decoded.uid));
    const data = snap.exists() ? snap.data() : null;

    const access = describeAccess(data);
    res.json({
      subscription: data || null,
      plan: access.plan,
      state: access.state,
      access_until: access.access_until,
    });
  } catch (err) {
    console.error("Status check error:", err);
    if (isAuthError(err)) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    res.status(500).json({ error: err.message || "Unknown error" });
  }
});

// Called when PayPal sends the customer back after approving. Records the
// subscription straight from PayPal if it is ACTIVE, so a slow or missing
// webhook can't leave a paying customer on Free. Only ever looks at the
// subscription this account started at checkout, never an ID from the browser.
router.post("/confirm-subscription", async (req, res) => {
  try {
    const decoded = await verifyIdToken(req.headers.authorization);
    await ensureServerSignedIn();
    const ref = doc(serverDb, "subscriptions", decoded.uid);
    const snap = await getDoc(ref);
    const current = snap.exists() ? snap.data() : null;
    const subscriptionId = current?.pending_subscription_id || current?.paypal_subscription_id;
    if (!subscriptionId) return res.status(404).json({ error: "No checkout to confirm" });
    const pending = subscriptionId === current.pending_subscription_id;

    if (!pending && current.status === "active") {
      return res.json({ status: "active", plan: effectivePlan(current) });
    }
    if (!pending && TERMINAL_STATUSES.has(current.status)) {
      return res.json({ status: current.status, plan: effectivePlan(current) });
    }

    const paypalSub = await fetchPayPalSubscription(subscriptionId, await getPayPalAccessToken());
    if (paypalSub.custom_id && paypalSub.custom_id !== decoded.uid) {
      return res.status(403).json({ error: "This subscription belongs to another account" });
    }
    if (paypalSub.status !== "ACTIVE") {
      // APPROVAL_PENDING / APPROVED: PayPal hasn't taken the first payment yet.
      return res.json({ status: "pending", plan: effectivePlan(current) });
    }
    const plan = planNameForPlanId(paypalSub.plan_id);
    if (!plan) return res.status(409).json({ error: "Unknown plan" });

    await recordActive({ ref, uid: decoded.uid, current, pending }, subscriptionId, paypalSub);
    res.json({ status: "active", plan });
  } catch (err) {
    console.error("PayPal confirm subscription error:", err);
    if (isAuthError(err)) return res.status(401).json({ error: "Unauthorized" });
    res.status(500).json({ error: "Could not confirm your subscription with PayPal" });
  }
});

// Cancels the caller's own subscription in PayPal. They keep paid features
// until the end of the period they've paid for, then drop to Free.
router.post("/cancel-subscription", async (req, res) => {
  try {
    const decoded = await verifyIdToken(req.headers.authorization);
    await ensureServerSignedIn();
    const ref = doc(serverDb, "subscriptions", decoded.uid);
    const snap = await getDoc(ref);
    const current = snap.exists() ? snap.data() : null;
    const subscriptionId = current?.paypal_subscription_id;
    if (!subscriptionId || !["active", "payment_failed"].includes(current.status)) {
      return res.status(409).json({ error: "You don't have an active subscription to cancel" });
    }

    const accessToken = await getPayPalAccessToken();
    // Read it first: once cancelled, PayPal no longer reports next_billing_time.
    const paypalSub = await fetchPayPalSubscription(subscriptionId, accessToken);
    if (paypalSub.status === "ACTIVE" || paypalSub.status === "SUSPENDED") {
      await cancelPayPalSubscription(subscriptionId, accessToken, "Cancelled by the customer in GenuineCRO");
    } else if (paypalSub.status !== "CANCELLED") {
      return res.status(409).json({ error: "This subscription can't be cancelled right now" });
    }

    const accessUntil =
      current.status === "payment_failed"
        ? paidThrough(paypalSub, { renewalFailed: true })
        : laterOf(current.current_period_end, paidThrough(paypalSub));
    const now = new Date().toISOString();
    await updateDoc(ref, {
      status: "cancelled",
      cancelled_at: now,
      current_period_end: accessUntil,
      payment_failed_at: null,
      updated_at: now,
    });
    forgetPlan(decoded.uid);

    const access = describeAccess({ ...current, status: "cancelled", current_period_end: accessUntil });
    let emailSent = false;
    if (decoded.email) {
      try {
        const email = buildCancellationEmail({
          planName: current.plan_name,
          accessUntil: access.access_until,
          appUrl: process.env.FRONTEND_URL,
        });
        ({ sent: emailSent } = await sendMail({ to: decoded.email, ...email }));
      } catch (err) {
        console.error("Cancellation email failed:", err.message);
      }
    }

    res.json({ status: "cancelled", plan: access.plan, access_until: access.access_until, email_sent: emailSent });
  } catch (err) {
    console.error("PayPal cancel subscription error:", err);
    if (isAuthError(err)) return res.status(401).json({ error: "Unauthorized" });
    res.status(502).json({ error: "PayPal didn't accept the cancellation. Try again, or cancel in your PayPal account." });
  }
});

const SUBSCRIPTION_EVENT_STATUS = {
  "BILLING.SUBSCRIPTION.ACTIVATED": "active",
  "BILLING.SUBSCRIPTION.RE-ACTIVATED": "active",
  "BILLING.SUBSCRIPTION.CANCELLED": "cancelled",
  "BILLING.SUBSCRIPTION.SUSPENDED": "suspended",
  "BILLING.SUBSCRIPTION.EXPIRED": "expired",
  "BILLING.SUBSCRIPTION.PAYMENT.FAILED": "payment_failed",
  // Sent after a quantity change (the Extra sites add-on); plans ignore it.
  "BILLING.SUBSCRIPTION.UPDATED": "updated",
};

router.post("/webhook", async (req, res) => {
  try {
    let verified;
    try {
      verified = await verifyWebhookSignature(req);
    } catch (err) {
      console.error("PayPal webhook verification unavailable:", err.message);
      // Misconfiguration or PayPal outage: reject (PayPal will retry) rather than trust the call.
      return res.status(503).json({ error: "Webhook verification unavailable" });
    }
    if (!verified) {
      return res.status(401).json({ error: "Invalid webhook signature" });
    }

    const event = req.body;
    const eventType = event.event_type;

    let subscriptionId;
    let resource;
    let status;
    if (eventType === "PAYMENT.SALE.COMPLETED") {
      // A renewal (or a successful retry after a failed one). The sale only
      // names its subscription, so ask PayPal for the plan and billing dates.
      // If that lookup fails we answer 500 and PayPal redelivers the event.
      subscriptionId = event.resource?.billing_agreement_id;
      if (!subscriptionId) return res.status(200).json({ received: true });
      resource = await fetchPayPalSubscription(subscriptionId, await getPayPalAccessToken());
      if (resource.status !== "ACTIVE") return res.status(200).json({ received: true });
      status = "active";
    } else if (SUBSCRIPTION_EVENT_STATUS[eventType]) {
      resource = event.resource;
      subscriptionId = resource?.id;
      status = SUBSCRIPTION_EVENT_STATUS[eventType];
    } else {
      return res.status(200).json({ received: true });
    }
    if (!subscriptionId) return res.status(200).json({ received: true });

    await ensureServerSignedIn();
    const found = await findSubscriptionDoc(subscriptionId);
    if (!found) {
      // Not a plan: maybe the "Extra sites" add-on (routes/extraSites.js).
      const addon = await findExtraSitesDoc(serverDb, subscriptionId);
      if (addon) {
        const patch = extraSitesEventPatch(addon.current, status, resource);
        if (patch) await updateDoc(addon.ref, patch);
      }
      return res.status(200).json({ received: true });
    }
    // Quantity changes only matter for the add-on.
    if (status === "updated") return res.status(200).json({ received: true });
    const { ref, uid, current, pending } = found;

    if (status === "active") {
      // Ignore a late activation for a subscription that has since ended.
      if (!pending && TERMINAL_STATUSES.has(current.status)) return res.status(200).json({ received: true });
      await recordActive(found, subscriptionId, resource);
      return res.json({ received: true });
    }
    // Anything else about a checkout that never went live changes nothing.
    if (pending) return res.status(200).json({ received: true });

    const now = new Date().toISOString();
    const verifiedPlan = planNameForPlanId(resource.plan_id);
    const update = {
      status,
      ...(verifiedPlan ? { plan_name: verifiedPlan } : {}),
      updated_at: now,
      ...billingFields(resource),
    };

    if (status === "cancelled") {
      // Paid access runs to the end of the period already paid for. A
      // cancelled subscription has no next_billing_time, so keep the end we
      // stored while it was active (unless its last renewal failed).
      update.current_period_end =
        current.status === "payment_failed"
          ? paidThrough(resource, { renewalFailed: true })
          : laterOf(current.current_period_end, paidThrough(resource));
      update.cancelled_at = current.cancelled_at || now;
      update.payment_failed_at = null;
    } else if (status === "payment_failed") {
      // Only a live subscription can fall behind; a late event mustn't revive
      // a cancelled one. Keep the first failure time so retries don't extend
      // the grace period.
      if (!["active", "payment_failed"].includes(current.status)) return res.status(200).json({ received: true });
      update.payment_failed_at = (current.status === "payment_failed" && current.payment_failed_at) || now;
      delete update.current_period_end; // PayPal moves it to the retry date
    }

    await updateDoc(ref, update);
    forgetPlan(uid);

    res.json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err);
    res.status(500).json({ error: "Webhook processing failed" });
  }
});

export default router;
