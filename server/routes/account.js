import express from "express";
import { deleteAccountData, SubscriptionCancelError } from "../lib/accountDeletion.js";
import { cancelPayPalSubscription } from "../lib/paypalCancel.js";
import { unsubscribeFromKit } from "../lib/kitUnsubscribe.js";
import { forgetUser } from "../middleware/auth.js";
import { reportServerError } from "../lib/errorTracking.js";

// The word the customer types on the Account page; sent along so a stray call
// can't wipe an account by accident.
export const DELETE_CONFIRMATION = "DELETE";

// Mounted behind requireAuth (server/app.js): req.user.uid is the caller.
export function createAccountRouter({
  deleteData = deleteAccountData,
  cancelSubscription = cancelPayPalSubscription,
  unsubscribeMailingList = unsubscribeFromKit,
} = {}) {
  const router = express.Router();

  router.delete("/", async (req, res) => {
    if (req.body?.confirm !== DELETE_CONFIRMATION) {
      return res.status(400).json({ success: false, error: `Type ${DELETE_CONFIRMATION} to confirm.` });
    }
    const { uid, email } = req.user;
    try {
      const result = await deleteData(uid, { cancelSubscription, unsubscribeMailingList, emails: [email] });
      if (result.mailingList === "not_configured") {
        console.warn(`Account ${uid} deleted without a mailing-list unsubscribe: KIT_API_KEY is not set.`);
      }
      forgetUser(uid);
      console.log(`Account data deleted for ${uid}:`, JSON.stringify(result));
      res.json({ success: true, ...result });
    } catch (err) {
      if (err instanceof SubscriptionCancelError) {
        console.error(`Account deletion for ${uid} stopped: subscription not cancelled:`, err.cause || err);
        reportServerError(err, req);
        return res.status(502).json({
          success: false,
          code: err.code,
          error:
            "We couldn't cancel your PayPal subscription, so nothing has been deleted. Try again in a few minutes, or cancel it in your PayPal account first.",
        });
      }
      console.error(`Account deletion for ${uid} failed:`, err);
      reportServerError(err, req);
      res.status(500).json({
        success: false,
        error: "Deleting your data didn't finish. Try again: anything already removed stays removed.",
      });
    }
  });

  return router;
}

export default createAccountRouter();
