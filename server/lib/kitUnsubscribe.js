// Removes a deleted account's email addresses from the Kit mailing list
// (src/lib/api/kit.ts adds them when someone turns on email updates).
// Kit API v4 with an account API key: https://developers.kit.com/api-reference
// Kit has no API to erase a subscriber, so this unsubscribes them: Kit keeps
// the record as "cancelled" and stops emailing it.

const KIT_API = "https://api.kit.com/v4";

/**
 * Unsubscribes every active Kit subscriber with one of `emails`.
 * Resolves "unsubscribed", "not_subscribed" or "not_configured" (no
 * KIT_API_KEY). Throws if Kit can't be asked or refuses.
 */
export async function unsubscribeFromKit(emails, { apiKey = process.env.KIT_API_KEY } = {}) {
  const addresses = [...new Set(emails.filter((e) => typeof e === "string" && e.trim()).map((e) => e.trim().toLowerCase()))];
  if (addresses.length === 0) return "not_subscribed";
  if (!apiKey) return "not_configured";

  const headers = { "X-Kit-Api-Key": apiKey, Accept: "application/json" };
  let unsubscribed = false;
  for (const email of addresses) {
    // Only active subscribers are returned by default: an already-cancelled one is done.
    const lookup = await fetch(`${KIT_API}/subscribers?email_address=${encodeURIComponent(email)}`, { headers });
    if (!lookup.ok) throw new Error(`Kit subscriber lookup failed [${lookup.status}]`);
    const { subscribers = [] } = await lookup.json();
    for (const { id } of subscribers) {
      const res = await fetch(`${KIT_API}/subscribers/${encodeURIComponent(id)}/unsubscribe`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: "{}",
      });
      if (res.status === 404) continue;
      if (!res.ok) throw new Error(`Kit unsubscribe failed [${res.status}]`);
      unsubscribed = true;
    }
  }
  return unsubscribed ? "unsubscribed" : "not_subscribed";
}
