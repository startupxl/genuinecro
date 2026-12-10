import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

// In-memory stand-in for the bits of firebase/firestore the module uses.
const docs = new Map(); // "collection/id" -> data
let commits = [];
let failCommitAt = null;
let failReadOf = null; // collection name whose query is refused, like a missing rules grant
vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db, name) => ({ name }),
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  query: (col, ...constraints) => ({ col, constraints }),
  where: (field, op, value) => ({ field, op, value }),
  getDoc: async (ref) => ({ exists: () => docs.has(ref.path), data: () => docs.get(ref.path) }),
  getDocs: async (q) => {
    if (q.col.name === failReadOf) throw Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
    const rows = [...docs.entries()]
      .filter(([p]) => p.startsWith(`${q.col.name}/`))
      .filter(([, data]) => q.constraints.every((c) => data[c.field] === c.value))
      .map(([p, data]) => ({ id: p.split("/")[1], ref: { path: p }, data: () => data }));
    return { docs: rows };
  },
  writeBatch: () => {
    const ops = [];
    return {
      delete: (ref) => ops.push(ref.path),
      commit: async () => {
        if (failCommitAt !== null && commits.length === failCommitAt) throw new Error("network down");
        commits.push(ops);
        for (const p of ops) docs.delete(p);
      },
    };
  },
}));

const { deleteAccountData, findScreenshotFiles, SubscriptionCancelError, USER_ID_COLLECTIONS } = await import("./accountDeletion.js");

const UID = "user-1";
const OTHER = "user-2";
const SHOT_A = "0f8fad5b-d9cb-469f-a165-70867728950e.png";
const SHOT_B = "7c9e6679-7425-40de-944b-e07fc1f90ae7.jpg";
const OTHER_SHOT = "16fd2706-8baf-433b-82eb-8c7fada847da.png";

function seed() {
  for (const name of USER_ID_COLLECTIONS) {
    docs.set(`${name}/${UID}-a`, { userId: UID });
    docs.set(`${name}/${OTHER}-a`, { userId: OTHER });
  }
  docs.set(`actionItems/${UID}-shot`, { userId: UID, screenshotUrl: `/uploads/app-audits/${SHOT_A}` });
  docs.set(`sharedReports/${UID}-shot`, { userId: UID, snapshot: { frictionPoints: [{ screenshotUrl: `/uploads/app-audits/${SHOT_B}` }] } });
  docs.set(`actionItems/${OTHER}-shot`, { userId: OTHER, screenshotUrl: `/uploads/app-audits/${OTHER_SHOT}` });
  docs.set(`ga4OAuthStates/state-1`, { uid: UID });
  docs.set(`ga4OAuthStates/state-2`, { uid: OTHER });
  for (const name of ["users", "usage", "ga4Connections"]) {
    docs.set(`${name}/${UID}`, { any: 1 });
    docs.set(`${name}/${OTHER}`, { any: 1 });
  }
  docs.set(`subscriptions/${OTHER}`, { status: "active", paypal_subscription_id: "I-OTHER" });
}

describe("deleteAccountData", () => {
  let uploadsDir;

  beforeEach(() => {
    docs.clear();
    commits = [];
    failCommitAt = null;
    failReadOf = null;
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "acct-del-"));
    for (const f of [SHOT_A, SHOT_B, OTHER_SHOT]) fs.writeFileSync(path.join(uploadsDir, f), "img");
    seed();
  });

  afterEach(() => fs.rmSync(uploadsDir, { recursive: true, force: true }));

  it("deletes every doc and screenshot the user owns, and nothing of anyone else's", async () => {
    const result = await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {} });

    expect([...docs.keys()].filter((p) => p.includes(UID) || docs.get(p).uid === UID || docs.get(p).userId === UID)).toEqual([]);
    for (const name of USER_ID_COLLECTIONS) expect(docs.has(`${name}/${OTHER}-a`)).toBe(true);
    expect(docs.has(`users/${OTHER}`)).toBe(true);
    expect(docs.has(`subscriptions/${OTHER}`)).toBe(true);
    expect(docs.has(`ga4OAuthStates/state-2`)).toBe(true);

    expect(fs.existsSync(path.join(uploadsDir, SHOT_A))).toBe(false);
    expect(fs.existsSync(path.join(uploadsDir, SHOT_B))).toBe(false);
    expect(fs.existsSync(path.join(uploadsDir, OTHER_SHOT))).toBe(true);

    expect(result.screenshotsDeleted).toBe(2);
    expect(result.subscriptionCancelled).toBe(false);
    expect(result.deleted).toMatchObject({ analyses: 1, actionItems: 2, sharedReports: 2, ga4OAuthStates: 1, users: 1, usage: 1, ga4Connections: 1, subscriptions: 0 });
  });

  it("cancels a live PayPal subscription before deleting anything, and deletes the subscription doc last", async () => {
    docs.set(`subscriptions/${UID}`, { status: "active", paypal_subscription_id: "I-ABC", plan_name: "pro" });
    const cancelSubscription = vi.fn(async () => {
      expect(docs.has(`analyses/${UID}-a`)).toBe(true);
      return { cancelled: true, status: "ACTIVE" };
    });

    const result = await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription });

    expect(cancelSubscription).toHaveBeenCalledWith("I-ABC");
    expect(result.subscriptionCancelled).toBe(true);
    expect(docs.has(`subscriptions/${UID}`)).toBe(false);
    expect(commits.at(-1).at(-1)).toBe(`subscriptions/${UID}`);
  });

  it("deletes nothing when the subscription can't be cancelled", async () => {
    docs.set(`subscriptions/${UID}`, { status: "active", paypal_subscription_id: "I-ABC" });
    const before = new Map(docs);
    const cancelSubscription = vi.fn().mockRejectedValue(new Error("PayPal 500"));

    await expect(deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription })).rejects.toBeInstanceOf(
      SubscriptionCancelError,
    );
    expect(docs).toEqual(before);
    expect(fs.existsSync(path.join(uploadsDir, SHOT_A))).toBe(true);
  });

  it("refuses rather than skipping the cancel when no canceller is wired up", async () => {
    docs.set(`subscriptions/${UID}`, { status: "suspended", paypal_subscription_id: "I-ABC" });
    await expect(deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {} })).rejects.toBeInstanceOf(SubscriptionCancelError);
    expect(docs.has(`users/${UID}`)).toBe(true);
  });

  it("doesn't cancel PayPal when it can't read the account's data first", async () => {
    // e.g. firestore.rules not yet redeployed: the server can't list scanJobs.
    docs.set(`subscriptions/${UID}`, { status: "active", paypal_subscription_id: "I-ABC" });
    failReadOf = "scanJobs";
    const cancelSubscription = vi.fn(async () => ({ cancelled: true, status: "ACTIVE" }));

    await expect(deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription })).rejects.toThrow(
      "insufficient permissions",
    );
    expect(cancelSubscription).not.toHaveBeenCalled();
    expect(docs.has(`subscriptions/${UID}`)).toBe(true);
  });

  it("also cancels a plan-change checkout that is still pending", async () => {
    docs.set(`subscriptions/${UID}`, {
      status: "active",
      paypal_subscription_id: "I-OLD",
      pending_subscription_id: "I-NEW",
      pending_plan_name: "agency",
    });
    const cancelSubscription = vi.fn(async () => ({ cancelled: true, status: "ACTIVE" }));

    await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription });

    expect(cancelSubscription.mock.calls.map(([id]) => id)).toEqual(["I-OLD", "I-NEW"]);
    expect(docs.has(`subscriptions/${UID}`)).toBe(false);
  });

  it("cancels a pending checkout even when the current plan already ended", async () => {
    docs.set(`subscriptions/${UID}`, { status: "cancelled", paypal_subscription_id: "I-OLD", pending_subscription_id: "I-NEW" });
    const cancelSubscription = vi.fn(async () => ({ cancelled: false, status: "APPROVAL_PENDING" }));

    await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription });

    expect(cancelSubscription.mock.calls.map(([id]) => id)).toEqual(["I-NEW"]);
  });

  it("cancels the Extra sites add-on and deletes the site registry", async () => {
    docs.set(`subscriptions/${UID}`, { status: "active", paypal_subscription_id: "I-PLAN", plan_name: "pro" });
    docs.set(`extraSites/${UID}`, { status: "active", paypal_subscription_id: "I-ADDON", quantity: 2 });
    docs.set(`siteRegistry/${UID}`, { userId: UID, sites: [{ domain: "shop.example" }], removed: [] });
    const cancelSubscription = vi.fn(async () => ({ cancelled: true, status: "ACTIVE" }));

    const result = await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription });

    expect(cancelSubscription.mock.calls.map(([id]) => id)).toEqual(["I-PLAN", "I-ADDON"]);
    expect(docs.has(`extraSites/${UID}`)).toBe(false);
    expect(docs.has(`siteRegistry/${UID}`)).toBe(false);
    expect(result.deleted).toMatchObject({ extraSites: 1, siteRegistry: 1 });
    expect(commits.at(-1).at(-1)).toBe(`subscriptions/${UID}`);
  });

  it("doesn't call PayPal for an add-on that already ended", async () => {
    docs.set(`extraSites/${UID}`, { status: "expired", paypal_subscription_id: "I-ADDON" });
    const cancelSubscription = vi.fn();
    await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription });
    expect(cancelSubscription).not.toHaveBeenCalled();
    expect(docs.has(`extraSites/${UID}`)).toBe(false);
  });

  it("doesn't call PayPal for a subscription that already ended", async () => {
    docs.set(`subscriptions/${UID}`, { status: "cancelled", paypal_subscription_id: "I-ABC" });
    const cancelSubscription = vi.fn();

    await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription });

    expect(cancelSubscription).not.toHaveBeenCalled();
    expect(docs.has(`subscriptions/${UID}`)).toBe(false);
  });

  it("can be run again after failing partway", async () => {
    for (let i = 0; i < 500; i++) docs.set(`analyses/${UID}-bulk-${i}`, { userId: UID });
    failCommitAt = 1; // first batch of 400 lands, the second fails

    await expect(deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {} })).rejects.toThrow("network down");
    expect(docs.has(`users/${UID}`)).toBe(true);

    failCommitAt = null;
    await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {} });
    expect([...docs.values()].some((d) => d.userId === UID || d.uid === UID)).toBe(false);
    expect(docs.has(`users/${UID}`)).toBe(false);
  });

  it("unsubscribes the login email and the profile email from the mailing list before deleting docs", async () => {
    docs.set(`users/${UID}`, { email: "Profile@Example.com" });
    const unsubscribeMailingList = vi.fn(async () => {
      expect(docs.has(`analyses/${UID}-a`)).toBe(true);
      return "unsubscribed";
    });

    const result = await deleteAccountData(UID, {
      db: {},
      uploadsDir,
      signIn: async () => {},
      unsubscribeMailingList,
      emails: ["login@example.com"],
    });

    expect(unsubscribeMailingList).toHaveBeenCalledWith(["login@example.com", "Profile@Example.com"]);
    expect(result.mailingList).toBe("unsubscribed");
  });

  it("still deletes everything when the mailing list can't be reached, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unsubscribeMailingList = vi.fn().mockRejectedValue(new Error("Kit 503"));

    const result = await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, unsubscribeMailingList, emails: ["a@b.c"] });

    expect(result.mailingList).toBe("failed");
    expect(docs.has(`users/${UID}`)).toBe(false);
  });

  it("doesn't touch the mailing list when PayPal refuses (nothing is deleted)", async () => {
    docs.set(`subscriptions/${UID}`, { status: "active", paypal_subscription_id: "I-ABC" });
    const unsubscribeMailingList = vi.fn();
    const cancelSubscription = vi.fn().mockRejectedValue(new Error("PayPal 500"));

    await expect(
      deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {}, cancelSubscription, unsubscribeMailingList }),
    ).rejects.toBeInstanceOf(SubscriptionCancelError);
    expect(unsubscribeMailingList).not.toHaveBeenCalled();
  });

  it("reports not_configured when no mailing-list unsubscriber is wired up", async () => {
    const result = await deleteAccountData(UID, { db: {}, uploadsDir, signIn: async () => {} });
    expect(result.mailingList).toBe("not_configured");
  });

  it("requires a uid", async () => {
    await expect(deleteAccountData("", { db: {}, uploadsDir, signIn: async () => {} })).rejects.toThrow("uid");
  });
});

describe("findScreenshotFiles", () => {
  it("finds saved screenshot names anywhere in a doc", () => {
    const found = findScreenshotFiles({
      a: `/uploads/app-audits/${SHOT_A}`,
      b: [{ c: `https://genuinecro.com/uploads/app-audits/${SHOT_B}?x=1` }],
    });
    expect([...found].sort()).toEqual([SHOT_A, SHOT_B].sort());
  });

  it("ignores anything that isn't a saved-screenshot name, so a stored string can't reach other files", () => {
    const found = findScreenshotFiles({
      a: "/uploads/app-audits/../../server.js",
      b: "/uploads/app-audits/not-a-uuid.png",
      c: `/uploads/app-audits/${SHOT_A.replace(".png", ".svg")}`,
      d: 42,
      e: null,
    });
    expect([...found]).toEqual([]);
  });
});
