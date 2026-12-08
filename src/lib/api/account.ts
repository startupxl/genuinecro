export interface AuthorizedUser {
  getIdToken: () => Promise<string>;
}

/** The word typed to confirm; the server checks it too (server/routes/account.js). */
export const DELETE_CONFIRMATION = "DELETE";

export interface AccountDeletionResult {
  deleted: Record<string, number>;
  screenshotsDeleted: number;
  subscriptionCancelled: boolean;
  /** "failed" or "not_configured": the address may still be on the Kit mailing list. */
  mailingList?: "unsubscribed" | "not_subscribed" | "not_configured" | "failed";
}

/**
 * Deletes everything stored for the signed-in user (and cancels a live PayPal
 * subscription first). The Firebase login itself is deleted by the caller
 * afterwards, with firebase/auth's deleteUser.
 */
export async function deleteAccountData(user: AuthorizedUser): Promise<AccountDeletionResult> {
  const token = await user.getIdToken();
  const res = await fetch("/api/account", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirm: DELETE_CONFIRMATION }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Couldn't delete your account. Try again.");
  }
  return data;
}
