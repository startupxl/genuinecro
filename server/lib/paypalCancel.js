import { PAYPAL_BASE, getPayPalAccessToken } from "../routes/paypal.js";

// PayPal states where nothing more will be billed.
const ENDED = new Set(["CANCELLED", "EXPIRED"]);

/**
 * Cancels a PayPal subscription when an account is deleted. Asks PayPal for
 * the real status first (ours can lag the webhook), so an already-ended
 * subscription isn't an error.
 *
 * Resolves { cancelled, status }. Throws if a subscription PayPal could still
 * bill (ACTIVE, SUSPENDED, APPROVED) is not cancelled. An APPROVAL_PENDING one
 * the customer never approved has never been billed: we try to cancel it and
 * carry on if PayPal refuses.
 */
export async function cancelPayPalSubscription(subscriptionId, { reason = "Customer deleted their GenuineCRO account" } = {}) {
  const accessToken = await getPayPalAccessToken();
  const url = `${PAYPAL_BASE}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`;
  const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const lookup = await fetch(url, { headers });
  if (lookup.status === 404) return { cancelled: false, status: "NOT_FOUND" };
  if (!lookup.ok) throw new Error(`PayPal subscription lookup failed [${lookup.status}]`);
  const { status } = await lookup.json();
  if (ENDED.has(status)) return { cancelled: false, status };

  const res = await fetch(`${url}/cancel`, { method: "POST", headers, body: JSON.stringify({ reason }) });
  if (res.ok) return { cancelled: true, status };
  if (status === "APPROVAL_PENDING") return { cancelled: false, status };
  throw new Error(`PayPal subscription cancel failed [${res.status}]`);
}
