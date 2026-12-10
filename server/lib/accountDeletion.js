import fs from "fs/promises";
import path from "path";
import { collection, doc, getDoc, getDocs, query, where, writeBatch } from "firebase/firestore";
import { serverDb, ensureServerSignedIn } from "../firebaseServerAuth.js";
import { UPLOADS_DIR } from "./screenshotStorage.js";

// Everything a customer's account owns in Firestore. Each of these needs a
// matching `isServerUser()` read + delete grant in firestore.rules: the server
// deletes as its service user, clients still can't delete most of it.

// Docs that carry the owner's uid in a `userId` field.
export const USER_ID_COLLECTIONS = [
  "analyses",
  "actionItems",
  "scanJobs",
  "siteSettings",
  "monitoringAlerts",
  "monitoringSchedule",
  "sharedReports",
  "funnels",
  "funnelRuns",
];

// Docs whose ID is the owner's uid. subscriptions goes last, so a run that
// fails partway still has the PayPal link on the retry.
// extraSites (the "Extra sites" add-on) also holds a PayPal link, so it goes
// just before subscriptions for the same reason.
export const UID_KEYED_COLLECTIONS = ["users", "usage", "ga4Connections", "siteRegistry", "extraSites", "subscriptions"];

// Subscription states (ours, from the PayPal webhook) where PayPal won't bill again.
const ENDED_STATUSES = new Set(["cancelled", "expired"]);

// Firestore caps a write batch at 500 operations.
const BATCH_SIZE = 400;

// App Audit screenshots are saved as /uploads/app-audits/<randomUUID>.<ext>
// (see screenshotStorage.js) and the path is copied into actionItems and
// shared report snapshots. The strict pattern is also what makes it safe to
// turn a stored string into a file path: no "..", no slashes.
const SCREENSHOT_PATH = /\/uploads\/app-audits\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp|gif))/gi;

export class SubscriptionCancelError extends Error {
  constructor(message, { cause } = {}) {
    super(message);
    this.name = "SubscriptionCancelError";
    this.code = "subscription_cancel_failed";
    this.cause = cause;
  }
}

export function findScreenshotFiles(value, found = new Set()) {
  if (typeof value === "string") {
    for (const match of value.matchAll(SCREENSHOT_PATH)) found.add(match[1].toLowerCase());
  } else if (Array.isArray(value)) {
    for (const item of value) findScreenshotFiles(item, found);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) findScreenshotFiles(item, found);
  }
  return found;
}

async function removeScreenshotFile(filename, uploadsDir) {
  try {
    await fs.unlink(path.join(uploadsDir, filename));
    return true;
  } catch (err) {
    if (err.code === "ENOENT") return false; // already gone (e.g. a retried deletion)
    throw err;
  }
}

/**
 * Deletes everything stored for `uid`: Firestore docs, App Audit screenshots,
 * and (first) any live PayPal subscription. Also unsubscribes the account's
 * email addresses (`emails` plus the profile's) from the mailing list.
 * `mailingList` in the result is "unsubscribed", "not_subscribed",
 * "not_configured" or "failed": a mailing-list failure doesn't stop the
 * deletion, the caller tells the customer instead. Safe to run again after a partial
 * failure. The Firebase Auth user itself is deleted by the client afterwards:
 * the server has no Admin SDK.
 *
 * Throws SubscriptionCancelError, before deleting anything, if a subscription
 * PayPal could still bill can't be cancelled.
 */
export async function deleteAccountData(
  uid,
  { db = serverDb, cancelSubscription, unsubscribeMailingList, emails = [], uploadsDir = UPLOADS_DIR, signIn = ensureServerSignedIn } = {},
) {
  if (!uid || typeof uid !== "string") throw new Error("deleteAccountData needs a uid");
  await signIn();

  const subSnap = await getDoc(doc(db, "subscriptions", uid));
  const sub = subSnap.exists() ? subSnap.data() : null;
  const addonSnap = await getDoc(doc(db, "extraSites", uid));
  const addon = addonSnap.exists() ? addonSnap.data() : null;

  // 1. Find every doc, and the screenshot files they point at. Reading first
  // means a server that can't see the data (e.g. rules not deployed) fails here,
  // before PayPal is touched.
  const refs = [];
  const deleted = {};
  const screenshots = new Set();
  const owned = USER_ID_COLLECTIONS.map((name) => [name, query(collection(db, name), where("userId", "==", uid))]);
  // Pending GA4 OAuth handshakes are keyed by a random state and store `uid`.
  owned.push(["ga4OAuthStates", query(collection(db, "ga4OAuthStates"), where("uid", "==", uid))]);
  for (const [name, q] of owned) {
    const snap = await getDocs(q);
    deleted[name] = snap.docs.length;
    for (const d of snap.docs) {
      refs.push(d.ref);
      findScreenshotFiles(d.data(), screenshots);
    }
  }
  const addresses = [...emails];
  for (const name of UID_KEYED_COLLECTIONS) {
    const ref = doc(db, name, uid);
    const snap = name === "subscriptions" ? subSnap : name === "extraSites" ? addonSnap : await getDoc(ref);
    deleted[name] = snap.exists() ? 1 : 0;
    if (snap.exists()) refs.push(ref);
    if (name === "users" && snap.exists()) addresses.push(snap.data().email);
  }

  // 2. Stop billing before anything is gone, so a failure here leaves the account intact.
  // That's the live subscription unless it already ended, plus any plan-change
  // checkout still pending (its PayPal status is unknown here; the canceller checks).
  const toCancel = [];
  if (sub?.paypal_subscription_id && !ENDED_STATUSES.has(String(sub.status || "").toLowerCase())) {
    toCancel.push(sub.paypal_subscription_id);
  }
  if (sub?.pending_subscription_id && sub.pending_subscription_id !== sub.paypal_subscription_id) {
    toCancel.push(sub.pending_subscription_id);
  }
  // The "Extra sites" add-on is a PayPal subscription of its own.
  if (addon?.paypal_subscription_id && !ENDED_STATUSES.has(String(addon.status || "").toLowerCase())) {
    toCancel.push(addon.paypal_subscription_id);
  }
  let subscriptionCancelled = false;
  for (const subscriptionId of toCancel) {
    if (!cancelSubscription) throw new SubscriptionCancelError("No way to cancel the PayPal subscription");
    try {
      const { cancelled } = await cancelSubscription(subscriptionId);
      subscriptionCancelled = subscriptionCancelled || cancelled;
    } catch (err) {
      throw new SubscriptionCancelError("Could not cancel the PayPal subscription", { cause: err });
    }
  }

  // 3. Mailing list, while the profile's address is still known.
  let mailingList = "not_configured";
  if (unsubscribeMailingList) {
    try {
      mailingList = await unsubscribeMailingList(addresses);
    } catch (err) {
      console.error(`Mailing-list unsubscribe failed for ${uid}:`, err);
      mailingList = "failed";
    }
  }

  // 4. Files before docs: if a doc delete fails, the retry can still find the paths.
  let screenshotsDeleted = 0;
  for (const filename of screenshots) {
    if (await removeScreenshotFile(filename, uploadsDir)) screenshotsDeleted += 1;
  }

  // 5. Docs, in batches. Order is kept, so subscriptions is in the last batch.
  for (let i = 0; i < refs.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + BATCH_SIZE)) batch.delete(ref);
    await batch.commit();
  }

  return { deleted, screenshotsDeleted, subscriptionCancelled, mailingList };
}
