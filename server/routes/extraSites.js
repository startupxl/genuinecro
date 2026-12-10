import express from "express";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { serverDb, ensureServerSignedIn } from "../firebaseServerAuth.js";
import { getPlanForUid } from "../middleware/auth.js";
import {
  PAYPAL_BASE,
  getPayPalAccessToken,
  fetchPayPalSubscription,
  cancelPayPalSubscription,
  safeReturnUrl,
} from "./paypal.js";
import {
  EXTRA_SITES_COLLECTION,
  extraSitePlanId,
  parseQuantity,
  isLiveAddon,
  activePatch,
  describeExtraSites,
} from "../lib/extraSites.js";
import { canUseExtraSites } from "../lib/siteRegistry.js";
import { paidThrough, laterOf } from "../lib/subscriptionAccess.js";
import { MAX_EXTRA_SITES } from "../config/limits.js";

// The "Extra sites" add-on ($29/mo per site), its own PayPal subscription on a
// quantity-supported plan (PAYPAL_PLAN_ID_EXTRA_SITE). The customer approves
// the subscription, and every quantity change, in PayPal. Webhook events for
// it are handled in routes/paypal.js. Mounted behind requireAuth at
// /api/paypal/extra-sites (server/app.js).

const RETURN_OK = "https://genuinecro.com/subscription?extra_sites=approved";
const RETURN_CANCEL = "https://genuinecro.com/subscription?extra_sites=cancelled";

function applicationContext(body) {
  return {
    brand_name: "GenuineCRO",
    locale: "en-US",
    shipping_preference: "NO_SHIPPING",
    return_url: safeReturnUrl(body?.return_url, RETURN_OK),
    cancel_url: safeReturnUrl(body?.cancel_url, RETURN_CANCEL),
  };
}

async function paypalPost(path, accessToken, body) {
  const res = await fetch(`${PAYPAL_BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal ${path} failed [${res.status}]: ${text}`);
  }
  return res.json();
}

const approveLink = (resource) => resource?.links?.find((l) => l.rel === "approve")?.href ?? null;

export function createExtraSitesRouter({ db = serverDb, signIn = ensureServerSignedIn, getPlan = getPlanForUid } = {}) {
  const router = express.Router();
  const refFor = (uid) => doc(db, EXTRA_SITES_COLLECTION, uid);

  async function load(uid) {
    await signIn();
    const ref = refFor(uid);
    const snap = await getDoc(ref);
    return { ref, current: snap.exists() ? snap.data() : null };
  }

  function notConfigured(res) {
    return res.status(503).json({ success: false, error: "Extra sites aren't available yet. Contact us to add sites." });
  }

  function badQuantity(res) {
    return res.status(400).json({ success: false, error: `Choose between 1 and ${MAX_EXTRA_SITES} extra sites.` });
  }

  // Starts the add-on: a PayPal subscription for `quantity` extra sites.
  router.post("/create", async (req, res) => {
    const planId = extraSitePlanId();
    if (!planId) return notConfigured(res);
    const quantity = parseQuantity(req.body?.quantity);
    if (!quantity) return badQuantity(res);
    const uid = req.user.uid;
    try {
      const plan = await getPlan(uid);
      if (!canUseExtraSites(plan)) {
        return res.status(403).json({ success: false, code: "plan_required", error: "Extra sites need the Pro or Agency plan. Upgrade to add sites." });
      }
      const { ref, current } = await load(uid);
      if (isLiveAddon(current)) {
        return res.status(409).json({ success: false, code: "addon_exists", error: "You already have extra sites. Change how many you have instead." });
      }

      const subscription = await paypalPost("/v1/billing/subscriptions", await getPayPalAccessToken(), {
        plan_id: planId,
        quantity: String(quantity),
        custom_id: uid,
        application_context: { ...applicationContext(req.body), user_action: "SUBSCRIBE_NOW" },
      });
      const now = new Date().toISOString();
      // Replaces an abandoned checkout or an add-on that has ended.
      await setDoc(ref, {
        userId: uid,
        paypal_subscription_id: subscription.id,
        status: String(subscription.status || "approval_pending").toLowerCase(),
        quantity: 0,
        requested_quantity: quantity,
        pending_quantity: null,
        payment_failed_at: null,
        cancelled_at: null,
        current_period_end: null,
        created_at: now,
        updated_at: now,
      });
      res.json({ success: true, subscription_id: subscription.id, approve_url: approveLink(subscription) });
    } catch (err) {
      console.error("Extra sites checkout error:", err);
      res.status(502).json({ success: false, error: "PayPal didn't start the checkout. Try again in a minute." });
    }
  });

  // Called when PayPal sends the customer back: reads the add-on from PayPal
  // so a slow webhook doesn't hold up the sites they just paid for.
  router.post("/confirm", async (req, res) => {
    const uid = req.user.uid;
    try {
      const { ref, current } = await load(uid);
      if (!current?.paypal_subscription_id) return res.status(404).json({ success: false, error: "No extra sites checkout to confirm." });
      const paypalSub = await fetchPayPalSubscription(current.paypal_subscription_id, await getPayPalAccessToken());
      if (paypalSub.custom_id && paypalSub.custom_id !== uid) {
        return res.status(403).json({ success: false, error: "This subscription belongs to another account." });
      }
      if (paypalSub.plan_id && paypalSub.plan_id !== extraSitePlanId()) {
        return res.status(409).json({ success: false, error: "That isn't an extra sites subscription." });
      }
      if (paypalSub.status !== "ACTIVE") {
        return res.json({ success: true, status: "pending", extra_sites: describeExtraSites(current) });
      }
      const patch = activePatch(current, paypalSub);
      const next = patch ? { ...current, ...patch } : current;
      if (patch) await updateDoc(ref, patch);
      res.json({
        success: true,
        status: next.pending_quantity != null ? "pending_change" : next.status,
        extra_sites: describeExtraSites(next),
      });
    } catch (err) {
      console.error("Extra sites confirm error:", err);
      res.status(502).json({ success: false, error: "Couldn't confirm your extra sites with PayPal. Refresh in a minute." });
    }
  });

  // Changes how many extra sites the add-on bills for. PayPal asks the
  // customer to approve the change; it takes effect once they do.
  router.post("/quantity", async (req, res) => {
    const planId = extraSitePlanId();
    if (!planId) return notConfigured(res);
    const quantity = parseQuantity(req.body?.quantity);
    if (!quantity) return badQuantity(res);
    const uid = req.user.uid;
    try {
      const { ref, current } = await load(uid);
      if (current?.status !== "active" || !current.paypal_subscription_id) {
        return res.status(409).json({
          success: false,
          error: current?.status === "payment_failed" || current?.status === "suspended"
            ? "Your last extra sites payment failed. Update your payment method in PayPal first."
            : "You don't have active extra sites to change.",
        });
      }
      if (quantity === Number(current.quantity) && current.pending_quantity == null) {
        return res.json({ success: true, status: "unchanged", extra_sites: describeExtraSites(current) });
      }
      if (quantity > Number(current.quantity)) {
        const plan = await getPlan(uid);
        if (!canUseExtraSites(plan)) {
          return res.status(403).json({ success: false, code: "plan_required", error: "Extra sites need the Pro or Agency plan." });
        }
      }

      const accessToken = await getPayPalAccessToken();
      const revision = await paypalPost(
        `/v1/billing/subscriptions/${encodeURIComponent(current.paypal_subscription_id)}/revise`,
        accessToken,
        { plan_id: planId, quantity: String(quantity), application_context: applicationContext(req.body) },
      );
      const approveUrl = approveLink(revision);
      if (approveUrl) {
        await updateDoc(ref, { pending_quantity: quantity, updated_at: new Date().toISOString() });
        return res.json({ success: true, status: "approval_required", approve_url: approveUrl });
      }
      // No approval needed: PayPal applied it already.
      const paypalSub = await fetchPayPalSubscription(current.paypal_subscription_id, accessToken);
      const patch = activePatch(current, paypalSub) ?? {};
      await updateDoc(ref, { ...patch, pending_quantity: null });
      res.json({ success: true, status: "active", extra_sites: describeExtraSites({ ...current, ...patch, pending_quantity: null }) });
    } catch (err) {
      console.error("Extra sites quantity change error:", err);
      res.status(502).json({ success: false, error: "PayPal didn't accept the change. Try again in a minute." });
    }
  });

  // Cancels the add-on. Extra sites count until the end of the paid period.
  router.post("/cancel", async (req, res) => {
    const uid = req.user.uid;
    try {
      const { ref, current } = await load(uid);
      if (!isLiveAddon(current)) return res.status(409).json({ success: false, error: "You don't have extra sites to cancel." });

      const accessToken = await getPayPalAccessToken();
      const paypalSub = await fetchPayPalSubscription(current.paypal_subscription_id, accessToken);
      if (paypalSub.status === "ACTIVE" || paypalSub.status === "SUSPENDED") {
        await cancelPayPalSubscription(current.paypal_subscription_id, accessToken, "Extra sites cancelled by the customer in GenuineCRO");
      } else if (paypalSub.status !== "CANCELLED") {
        return res.status(409).json({ success: false, error: "These extra sites can't be cancelled right now." });
      }
      const accessUntil =
        current.status === "payment_failed"
          ? paidThrough(paypalSub, { renewalFailed: true })
          : current.status === "suspended"
            ? null
            : laterOf(current.current_period_end, paidThrough(paypalSub));
      const now = new Date().toISOString();
      const patch = {
        status: "cancelled",
        cancelled_at: now,
        current_period_end: accessUntil,
        payment_failed_at: null,
        pending_quantity: null,
        updated_at: now,
      };
      await updateDoc(ref, patch);
      res.json({ success: true, status: "cancelled", extra_sites: describeExtraSites({ ...current, ...patch }) });
    } catch (err) {
      console.error("Extra sites cancel error:", err);
      res.status(502).json({ success: false, error: "PayPal didn't accept the cancellation. Try again, or cancel it in your PayPal account." });
    }
  });

  return router;
}

export default createExtraSitesRouter();
