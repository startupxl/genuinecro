import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {}, verifyIdToken: async () => ({}) }));
const forgetUserMock = vi.fn();
vi.mock("../middleware/auth.js", () => ({ forgetUser: (...args) => forgetUserMock(...args) }));

const { createAccountRouter } = await import("./account.js");
const { SubscriptionCancelError } = await import("../lib/accountDeletion.js");
const { cancelPayPalSubscription } = await import("../lib/paypalCancel.js");
const { unsubscribeFromKit } = await import("../lib/kitUnsubscribe.js");

const deleteData = vi.fn();

function buildApp(router = createAccountRouter({ deleteData })) {
  const app = express();
  app.use(express.json());
  // Stands in for requireAuth (server/app.js mounts the real one in front).
  app.use((req, res, next) => {
    req.user = { uid: "user-1", email: "person@example.com" };
    next();
  });
  app.use("/api/account", router);
  return app;
}

const del = (body = { confirm: "DELETE" }) => request(buildApp()).delete("/api/account").send(body);

describe("DELETE /api/account", () => {
  beforeEach(() => {
    deleteData.mockReset();
    forgetUserMock.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("deletes the caller's data (never a uid from the request) and returns the summary", async () => {
    deleteData.mockResolvedValue({ deleted: { analyses: 3 }, screenshotsDeleted: 1, subscriptionCancelled: true });

    const res = await del({ confirm: "DELETE", uid: "someone-else" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, deleted: { analyses: 3 }, screenshotsDeleted: 1, subscriptionCancelled: true });
    expect(deleteData).toHaveBeenCalledWith("user-1", {
      cancelSubscription: cancelPayPalSubscription,
      unsubscribeMailingList: unsubscribeFromKit,
      emails: ["person@example.com"],
    });
    expect(forgetUserMock).toHaveBeenCalledWith("user-1");
  });

  it.each([[{}], [{ confirm: "delete" }], [{ confirm: true }]])("refuses without the typed confirmation %j", async (body) => {
    const res = await del(body);
    expect(res.status).toBe(400);
    expect(deleteData).not.toHaveBeenCalled();
  });

  it("says nothing was deleted when the PayPal subscription can't be cancelled", async () => {
    deleteData.mockRejectedValue(new SubscriptionCancelError("nope"));

    const res = await del();

    expect(res.status).toBe(502);
    expect(res.body.code).toBe("subscription_cancel_failed");
    expect(res.body.error).toMatch(/PayPal/);
    expect(res.body.error).toMatch(/nothing has been deleted/);
    expect(forgetUserMock).not.toHaveBeenCalled();
  });

  it("asks for a retry when deletion fails partway, without leaking internals", async () => {
    deleteData.mockRejectedValue(new Error("Missing or insufficient permissions: analyses/abc"));

    const res = await del();

    expect(res.status).toBe(500);
    expect(res.body.error).toMatch(/Try again/);
    expect(res.body.error).not.toMatch(/permissions/);
  });
});
