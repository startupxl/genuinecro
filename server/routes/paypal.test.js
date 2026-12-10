import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

const verifyIdTokenMock = vi.fn();
const ensureServerSignedInMock = vi.fn().mockResolvedValue(undefined);
const docMock = vi.fn((..._args) => ({ __doc: true }));
const getDocMock = vi.fn();
const setDocMock = vi.fn();
const collectionMock = vi.fn((..._args) => ({ __collection: true }));
const queryMock = vi.fn((..._args) => ({ __query: true }));
const whereMock = vi.fn((..._args) => ({ __where: true }));
const limitMock = vi.fn((..._args) => ({ __limit: true }));
const getDocsMock = vi.fn();
const updateDocMock = vi.fn();

vi.mock("../firebaseServerAuth.js", () => ({
  verifyIdToken: (...args) => verifyIdTokenMock(...args),
  ensureServerSignedIn: (...args) => ensureServerSignedInMock(...args),
  serverDb: {},
}));

vi.mock("firebase/firestore", () => ({
  doc: (...args) => docMock(...args),
  getDoc: (...args) => getDocMock(...args),
  setDoc: (...args) => setDocMock(...args),
  collection: (...args) => collectionMock(...args),
  query: (...args) => queryMock(...args),
  where: (...args) => whereMock(...args),
  limit: (...args) => limitMock(...args),
  getDocs: (...args) => getDocsMock(...args),
  updateDoc: (...args) => updateDocMock(...args),
}));

const sendMailMock = vi.fn();
vi.mock("../lib/mailer.js", () => ({
  sendMail: (...args) => sendMailMock(...args),
  isMailConfigured: () => true,
}));

const fetchMock = vi.fn();
global.fetch = fetchMock;

const { default: paypalRouter } = await import("./paypal.js");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/paypal", paypalRouter);
  return app;
}

describe("PayPal Express routes", () => {
  beforeEach(() => {
    verifyIdTokenMock.mockReset();
    getDocMock.mockReset();
    setDocMock.mockReset();
    getDocsMock.mockReset();
    updateDocMock.mockReset();
    fetchMock.mockReset();
    sendMailMock.mockReset();
    sendMailMock.mockResolvedValue({ sent: true });
    getDocMock.mockResolvedValue({ exists: () => false });
    process.env.PAYPAL_CLIENT_ID = "test-client-id";
    process.env.PAYPAL_CLIENT_SECRET = "test-secret";
    process.env.PAYPAL_PLAN_ID_PRO = "P-PRO";
    process.env.PAYPAL_PLAN_ID_AGENCY = "P-AGENCY";
    process.env.PAYPAL_WEBHOOK_ID = "WH-1";
    process.env.FRONTEND_URL = "https://app.genuinecro.com";
  });

  it("returns 401 when the Authorization header is missing", async () => {
    verifyIdTokenMock.mockRejectedValue(new Error("Missing Authorization header"));
    const res = await request(buildApp()).get("/api/paypal/subscription-status");
    expect(res.status).toBe(401);
  });

  it("returns free plan when no subscription document exists", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
    getDocMock.mockResolvedValue({ exists: () => false });

    const res = await request(buildApp())
      .get("/api/paypal/subscription-status")
      .set("Authorization", "Bearer test-token");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ subscription: null, plan: "free", state: "none", access_until: null });
  });

  const subscriptionFetches = () =>
    fetchMock
      .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "token-abc" }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "sub-123",
          status: "APPROVAL_PENDING",
          links: [{ rel: "approve", href: "https://paypal.example/approve" }],
        }),
      });

  it("creates a PayPal subscription and stores the plan derived from the plan ID", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
    subscriptionFetches();
    setDocMock.mockResolvedValue(undefined);

    const res = await request(buildApp())
      .post("/api/paypal/create-subscription")
      .set("Authorization", "Bearer test-token")
      .send({ plan_id: "P-PRO" });

    expect(res.status).toBe(200);
    expect(res.body.subscription_id).toBe("sub-123");
    expect(res.body.approve_url).toBe("https://paypal.example/approve");
    expect(setDocMock).toHaveBeenCalledWith(
      { __doc: true },
      expect.objectContaining({ paypal_subscription_id: "sub-123", plan_name: "pro" }),
      { merge: true }
    );
  });

  it("ignores a plan_name sent by the browser (can't buy Pro and be recorded as Agency)", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
    subscriptionFetches();
    setDocMock.mockResolvedValue(undefined);

    await request(buildApp())
      .post("/api/paypal/create-subscription")
      .set("Authorization", "Bearer test-token")
      .send({ plan_id: "P-PRO", plan_name: "agency" });

    expect(setDocMock).toHaveBeenCalledWith({ __doc: true }, expect.objectContaining({ plan_name: "pro" }), { merge: true });
  });

  it("rejects a plan ID that isn't one of ours, without calling PayPal", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
    const res = await request(buildApp())
      .post("/api/paypal/create-subscription")
      .set("Authorization", "Bearer test-token")
      .send({ plan_id: "P-SOMETHING-CHEAP", plan_name: "agency" });

    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it("only sends PayPal return URLs on our own origins", async () => {
    verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
    subscriptionFetches();
    setDocMock.mockResolvedValue(undefined);

    await request(buildApp())
      .post("/api/paypal/create-subscription")
      .set("Authorization", "Bearer test-token")
      .send({ plan_id: "P-AGENCY", return_url: "https://evil.example/phish", cancel_url: "https://app.genuinecro.com/subscription?canceled=true" });

    const sent = JSON.parse(fetchMock.mock.calls[1][1].body).application_context;
    expect(sent.return_url).toBe("https://genuinecro.com/subscription?success=true"); // fell back
    expect(sent.cancel_url).toBe("https://app.genuinecro.com/subscription?canceled=true"); // allowed as-is
  });

  describe("webhook", () => {
    const signedHeaders = {
      "paypal-transmission-id": "tid",
      "paypal-transmission-time": "2026-10-10T00:00:00Z",
      "paypal-cert-url": "https://api.paypal.com/cert.pem",
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": "sig",
    };
    const activated = { event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "sub-123", plan_id: "P-AGENCY" } };
    const verifyResponses = (status) =>
      fetchMock
        .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "token-abc" }) })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ verification_status: status }) });

    it("updates the subscription (status and PayPal's plan) when the signature verifies", async () => {
      verifyResponses("SUCCESS");
      getDocsMock.mockResolvedValue({ empty: false, docs: [{ ref: { __ref: true }, id: "uid-1", data: () => ({ status: "approval_pending" }) }] });
      updateDocMock.mockResolvedValue(undefined);

      const res = await request(buildApp()).post("/api/paypal/webhook").set(signedHeaders).send(activated);

      expect(res.status).toBe(200);
      expect(updateDocMock).toHaveBeenCalledWith({ __ref: true }, expect.objectContaining({ status: "active", plan_name: "agency" }));
      const verifyCall = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(verifyCall).toMatchObject({ webhook_id: "WH-1", transmission_id: "tid", webhook_event: activated });
    });

    it("rejects a forged webhook (no PayPal signature headers) without touching Firestore", async () => {
      const res = await request(buildApp()).post("/api/paypal/webhook").send(activated);
      expect(res.status).toBe(401);
      expect(updateDocMock).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects a webhook PayPal says is not genuine", async () => {
      verifyResponses("FAILURE");
      const res = await request(buildApp()).post("/api/paypal/webhook").set(signedHeaders).send(activated);
      expect(res.status).toBe(401);
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("fails closed (503) when PAYPAL_WEBHOOK_ID isn't configured", async () => {
      delete process.env.PAYPAL_WEBHOOK_ID;
      const res = await request(buildApp()).post("/api/paypal/webhook").set(signedHeaders).send(activated);
      expect(res.status).toBe(503);
      expect(updateDocMock).not.toHaveBeenCalled();
    });
  });

  // ---- lifecycle -----------------------------------------------------------

  const FUTURE = "2099-01-15T10:00:00Z";
  const PAST = "2020-01-15T10:00:00Z";
  const tokenResponse = () => ({ ok: true, json: async () => ({ access_token: "token-abc" }) });
  const json = (body) => ({ ok: true, json: async () => body });
  const stored = (data) => ({ exists: () => true, data: () => data });
  const authed = (r) => r.set("Authorization", "Bearer test-token");

  describe("subscription status", () => {
    beforeEach(() => verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" }));

    it("keeps the paid plan after cancelling, until the paid period ends", async () => {
      getDocMock.mockResolvedValue(stored({ status: "cancelled", plan_name: "pro", current_period_end: FUTURE }));
      const res = await authed(request(buildApp()).get("/api/paypal/subscription-status"));
      expect(res.body).toMatchObject({ plan: "pro", state: "cancelling", access_until: "2099-01-15T10:00:00.000Z" });
    });

    it("drops to free once a cancelled subscription's period is over", async () => {
      getDocMock.mockResolvedValue(stored({ status: "cancelled", plan_name: "pro", current_period_end: PAST }));
      const res = await authed(request(buildApp()).get("/api/paypal/subscription-status"));
      expect(res.body).toMatchObject({ plan: "free", state: "inactive" });
    });

    it("keeps the plan during the grace period after a failed payment", async () => {
      getDocMock.mockResolvedValue(stored({ status: "payment_failed", plan_name: "agency", payment_failed_at: new Date().toISOString() }));
      const res = await authed(request(buildApp()).get("/api/paypal/subscription-status"));
      expect(res.body.plan).toBe("agency");
      expect(res.body.state).toBe("payment_failed");
      expect(Date.parse(res.body.access_until)).toBeGreaterThan(Date.now());
    });

    it("drops to free when the payment grace period has run out", async () => {
      getDocMock.mockResolvedValue(stored({ status: "payment_failed", plan_name: "agency", payment_failed_at: PAST }));
      const res = await authed(request(buildApp()).get("/api/paypal/subscription-status"));
      expect(res.body).toMatchObject({ plan: "free", state: "payment_failed", access_until: null });
    });
  });

  describe("checkout while already paying", () => {
    it("keeps the current plan live and parks the new checkout as pending", async () => {
      verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
      getDocMock.mockResolvedValue(stored({ status: "active", plan_name: "pro", paypal_subscription_id: "sub-old" }));
      subscriptionFetches();
      setDocMock.mockResolvedValue(undefined);

      await authed(request(buildApp()).post("/api/paypal/create-subscription")).send({ plan_id: "P-AGENCY" });

      expect(setDocMock).toHaveBeenCalledWith(
        { __doc: true },
        { pending_subscription_id: "sub-123", pending_plan_name: "agency" },
        { merge: true }
      );
      expect(JSON.parse(fetchMock.mock.calls[1][1].body).custom_id).toBe("uid-1");
    });
  });

  describe("webhook lifecycle events", () => {
    const signedHeaders = {
      "paypal-transmission-id": "tid",
      "paypal-transmission-time": "2026-10-10T00:00:00Z",
      "paypal-cert-url": "https://api.paypal.com/cert.pem",
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": "sig",
    };
    const verified = () => fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json({ verification_status: "SUCCESS" }));
    const docFor = (data) => ({ empty: false, docs: [{ ref: { __ref: true }, id: "uid-1", data: () => data }] });
    const send = (body) => request(buildApp()).post("/api/paypal/webhook").set(signedHeaders).send(body);
    const lastUpdate = () => updateDocMock.mock.calls.at(-1)[1];

    beforeEach(() => updateDocMock.mockResolvedValue(undefined));

    it("CANCELLED keeps the stored period end, since PayPal drops next_billing_time on cancel", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "active", plan_name: "pro", current_period_end: FUTURE }));
      const res = await send({
        event_type: "BILLING.SUBSCRIPTION.CANCELLED",
        resource: { id: "sub-123", plan_id: "P-PRO", status: "CANCELLED", billing_info: { last_payment: { time: "2098-12-15T10:00:00Z" } } },
      });
      expect(res.status).toBe(200);
      expect(lastUpdate()).toMatchObject({ status: "cancelled", current_period_end: FUTURE, payment_failed_at: null });
      expect(lastUpdate().cancelled_at).toBeTruthy();
    });

    it("CANCELLED after a failed renewal only covers the period that was paid for", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "payment_failed", plan_name: "pro", current_period_end: FUTURE }));
      await send({
        event_type: "BILLING.SUBSCRIPTION.CANCELLED",
        resource: { id: "sub-123", status: "CANCELLED", billing_info: { last_payment: { time: "2026-10-01T00:00:00Z" } } },
      });
      expect(lastUpdate().current_period_end).toBe("2026-11-01T00:00:00.000Z");
    });

    it("PAYMENT.FAILED marks the subscription and starts the grace clock", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "active", plan_name: "pro" }));
      await send({ event_type: "BILLING.SUBSCRIPTION.PAYMENT.FAILED", resource: { id: "sub-123", billing_info: { next_billing_time: FUTURE } } });
      expect(lastUpdate().status).toBe("payment_failed");
      expect(lastUpdate().payment_failed_at).toBeTruthy();
      expect(lastUpdate()).not.toHaveProperty("current_period_end");
    });

    it("a repeated PAYMENT.FAILED doesn't restart the grace clock", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "payment_failed", plan_name: "pro", payment_failed_at: "2026-12-01T00:00:00Z" }));
      await send({ event_type: "BILLING.SUBSCRIPTION.PAYMENT.FAILED", resource: { id: "sub-123" } });
      expect(lastUpdate().payment_failed_at).toBe("2026-12-01T00:00:00Z");
    });

    it("a late PAYMENT.FAILED doesn't touch a cancelled subscription", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "cancelled", plan_name: "pro" }));
      await send({ event_type: "BILLING.SUBSCRIPTION.PAYMENT.FAILED", resource: { id: "sub-123" } });
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("PAYMENT.SALE.COMPLETED reads the subscription from PayPal and restores it to active", async () => {
      verified();
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE", plan_id: "P-PRO", billing_info: { next_billing_time: FUTURE, last_payment: { time: "2098-12-15T10:00:00Z" } } }));
      getDocsMock.mockResolvedValue(docFor({ status: "payment_failed", plan_name: "pro", payment_failed_at: "2026-12-01T00:00:00Z" }));

      const res = await send({ event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE-1", billing_agreement_id: "sub-123", state: "completed" } });

      expect(res.status).toBe(200);
      expect(fetchMock.mock.calls[3][0]).toBe("https://api-m.paypal.com/v1/billing/subscriptions/sub-123");
      expect(whereMock).toHaveBeenCalledWith("paypal_subscription_id", "==", "sub-123");
      expect(lastUpdate()).toMatchObject({ status: "active", plan_name: "pro", payment_failed_at: null, current_period_end: FUTURE });
    });

    it("ignores a sale that isn't for a subscription", async () => {
      verified();
      const res = await send({ event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE-1" } });
      expect(res.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(2); // only the signature check
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("answers 500 when the sale's subscription can't be read, so PayPal redelivers", async () => {
      verified();
      fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce({ ok: false, status: 503, text: async () => "down" });
      const res = await send({ event_type: "PAYMENT.SALE.COMPLETED", resource: { id: "SALE-1", billing_agreement_id: "sub-123" } });
      expect(res.status).toBe(500);
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("RE-ACTIVATED restores a suspended subscription", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "suspended", plan_name: "agency", payment_failed_at: "2026-12-01T00:00:00Z" }));
      await send({ event_type: "BILLING.SUBSCRIPTION.RE-ACTIVATED", resource: { id: "sub-123", plan_id: "P-AGENCY", billing_info: { next_billing_time: FUTURE } } });
      expect(lastUpdate()).toMatchObject({ status: "active", plan_name: "agency", payment_failed_at: null, current_period_end: FUTURE });
    });

    it("SUSPENDED ends paid access", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "payment_failed", plan_name: "pro" }));
      await send({ event_type: "BILLING.SUBSCRIPTION.SUSPENDED", resource: { id: "sub-123" } });
      expect(lastUpdate().status).toBe("suspended");
    });

    it("ignores a late ACTIVATED for a subscription that was already cancelled", async () => {
      verified();
      getDocsMock.mockResolvedValue(docFor({ status: "cancelled", plan_name: "pro" }));
      await send({ event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "sub-123", plan_id: "P-PRO" } });
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("activating a pending checkout makes it live and cancels the plan it replaces", async () => {
      verified();
      getDocsMock
        .mockResolvedValueOnce({ empty: true, docs: [] })
        .mockResolvedValueOnce(docFor({ status: "active", plan_name: "pro", paypal_subscription_id: "sub-old", pending_subscription_id: "sub-new", pending_plan_name: "agency" }));
      fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce({ ok: true, status: 204 });

      const res = await send({ event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: { id: "sub-new", plan_id: "P-AGENCY", billing_info: { next_billing_time: FUTURE } } });

      expect(res.status).toBe(200);
      expect(whereMock).toHaveBeenCalledWith("pending_subscription_id", "==", "sub-new");
      expect(lastUpdate()).toMatchObject({
        status: "active",
        plan_name: "agency",
        paypal_subscription_id: "sub-new",
        pending_subscription_id: null,
        pending_plan_name: null,
      });
      expect(fetchMock.mock.calls[3][0]).toBe("https://api-m.paypal.com/v1/billing/subscriptions/sub-old/cancel");
    });
  });

  describe("webhook: Extra sites add-on", () => {
    const signedHeaders = {
      "paypal-transmission-id": "tid",
      "paypal-transmission-time": "2026-10-10T00:00:00Z",
      "paypal-cert-url": "https://api.paypal.com/cert.pem",
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": "sig",
    };
    const verified = () => fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json({ verification_status: "SUCCESS" }));
    const none = { empty: true, docs: [] };
    const addonDoc = (data) => ({ empty: false, docs: [{ ref: { __addon: true }, id: "uid-1", data: () => data }] });
    // Not a plan subscription (both plan lookups miss), then the add-on lookup.
    const addon = (data) => getDocsMock.mockResolvedValueOnce(none).mockResolvedValueOnce(none).mockResolvedValueOnce(addonDoc(data));
    const send = (body) => request(buildApp()).post("/api/paypal/webhook").set(signedHeaders).send(body);
    const lastUpdate = () => updateDocMock.mock.calls.at(-1);
    const resource = (over = {}) => ({ id: "I-ADDON", plan_id: "P-EXTRA", status: "ACTIVE", quantity: "3", billing_info: { next_billing_time: FUTURE }, ...over });

    beforeEach(() => {
      updateDocMock.mockResolvedValue(undefined);
      process.env.PAYPAL_PLAN_ID_EXTRA_SITE = "P-EXTRA";
    });

    it("ACTIVATED makes the add-on active with PayPal's quantity", async () => {
      verified();
      addon({ status: "approval_pending", quantity: 0, requested_quantity: 3 });
      const res = await send({ event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: resource() });
      expect(res.status).toBe(200);
      expect(whereMock).toHaveBeenCalledWith("paypal_subscription_id", "==", "I-ADDON");
      expect(lastUpdate()[0]).toEqual({ __addon: true });
      expect(lastUpdate()[1]).toMatchObject({ status: "active", quantity: 3, requested_quantity: null, current_period_end: FUTURE });
    });

    it("UPDATED follows an approved quantity change", async () => {
      verified();
      addon({ status: "active", quantity: 3, pending_quantity: 5 });
      await send({ event_type: "BILLING.SUBSCRIPTION.UPDATED", resource: resource({ quantity: "5" }) });
      expect(lastUpdate()[1]).toMatchObject({ quantity: 5, pending_quantity: null });
    });

    it("UPDATED for a plan subscription changes nothing", async () => {
      verified();
      getDocsMock.mockResolvedValueOnce({ empty: false, docs: [{ ref: {}, id: "uid-1", data: () => ({ status: "active", plan_name: "pro" }) }] });
      await send({ event_type: "BILLING.SUBSCRIPTION.UPDATED", resource: { id: "sub-123", plan_id: "P-PRO", status: "ACTIVE" } });
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("CANCELLED keeps the extra sites to the end of the paid period", async () => {
      verified();
      addon({ status: "active", quantity: 3, current_period_end: FUTURE });
      await send({ event_type: "BILLING.SUBSCRIPTION.CANCELLED", resource: resource({ status: "CANCELLED", billing_info: {} }) });
      expect(lastUpdate()[1]).toMatchObject({ status: "cancelled", current_period_end: FUTURE });
    });

    it("SUSPENDED stops counting the extra sites", async () => {
      verified();
      addon({ status: "payment_failed", quantity: 3 });
      await send({ event_type: "BILLING.SUBSCRIPTION.SUSPENDED", resource: resource({ status: "SUSPENDED" }) });
      expect(lastUpdate()[1]).toMatchObject({ status: "suspended" });
    });

    it("PAYMENT.FAILED starts the grace period, and a completed sale recovers it", async () => {
      verified();
      addon({ status: "active", quantity: 3 });
      await send({ event_type: "BILLING.SUBSCRIPTION.PAYMENT.FAILED", resource: resource() });
      expect(lastUpdate()[1]).toMatchObject({ status: "payment_failed" });
      expect(lastUpdate()[1].payment_failed_at).toBeTruthy();

      verified();
      fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json(resource()));
      addon({ status: "payment_failed", quantity: 3, payment_failed_at: "2026-12-01T00:00:00Z" });
      await send({ event_type: "PAYMENT.SALE.COMPLETED", resource: { billing_agreement_id: "I-ADDON" } });
      expect(lastUpdate()[1]).toMatchObject({ status: "active", payment_failed_at: null, quantity: 3 });
    });

    it("a late ACTIVATED doesn't revive a cancelled add-on", async () => {
      verified();
      addon({ status: "cancelled", quantity: 3 });
      await send({ event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: resource() });
      expect(updateDocMock).not.toHaveBeenCalled();
    });
  });

  describe("POST /confirm-subscription", () => {
    beforeEach(() => {
      verifyIdTokenMock.mockResolvedValue({ uid: "uid-1" });
      updateDocMock.mockResolvedValue(undefined);
    });
    const confirm = () => authed(request(buildApp()).post("/api/paypal/confirm-subscription")).send({ subscription_id: "sub-someone-else" });

    it("returns 401 without a signed-in user", async () => {
      verifyIdTokenMock.mockRejectedValue(new Error("Missing Authorization header"));
      const res = await request(buildApp()).post("/api/paypal/confirm-subscription");
      expect(res.status).toBe(401);
    });

    it("records an ACTIVE subscription straight from PayPal (the account's own, not the one the browser names)", async () => {
      getDocMock.mockResolvedValue(stored({ status: "approval_pending", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE", plan_id: "P-PRO", custom_id: "uid-1", billing_info: { next_billing_time: FUTURE } }));

      const res = await confirm();

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: "active", plan: "pro" });
      expect(fetchMock.mock.calls[1][0]).toBe("https://api-m.paypal.com/v1/billing/subscriptions/sub-123");
      expect(updateDocMock).toHaveBeenCalledWith({ __doc: true }, expect.objectContaining({ status: "active", plan_name: "pro", current_period_end: FUTURE }));
    });

    it("reports pending while PayPal hasn't activated it yet", async () => {
      getDocMock.mockResolvedValue(stored({ status: "approval_pending", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json({ id: "sub-123", status: "APPROVAL_PENDING", plan_id: "P-PRO" }));
      const res = await confirm();
      expect(res.body.status).toBe("pending");
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("refuses a subscription PayPal says belongs to another account", async () => {
      getDocMock.mockResolvedValue(stored({ status: "approval_pending", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock.mockResolvedValueOnce(tokenResponse()).mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE", plan_id: "P-PRO", custom_id: "uid-2" }));
      const res = await confirm();
      expect(res.status).toBe(403);
      expect(updateDocMock).not.toHaveBeenCalled();
    });

    it("returns 404 when the account never started a checkout", async () => {
      const res = await confirm();
      expect(res.status).toBe(404);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("doesn't call PayPal when the webhook already activated it", async () => {
      getDocMock.mockResolvedValue(stored({ status: "active", plan_name: "agency", paypal_subscription_id: "sub-123" }));
      const res = await confirm();
      expect(res.body).toEqual({ status: "active", plan: "agency" });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("POST /cancel-subscription", () => {
    beforeEach(() => {
      verifyIdTokenMock.mockResolvedValue({ uid: "uid-1", email: "owner@example.com" });
      updateDocMock.mockResolvedValue(undefined);
    });
    const cancel = () => authed(request(buildApp()).post("/api/paypal/cancel-subscription"));

    it("returns 401 without a signed-in user", async () => {
      verifyIdTokenMock.mockRejectedValue(new Error("Invalid or expired token"));
      const res = await request(buildApp()).post("/api/paypal/cancel-subscription");
      expect(res.status).toBe(401);
    });

    it("cancels the caller's own subscription in PayPal, keeps access to the period end and emails a confirmation", async () => {
      getDocMock.mockResolvedValue(stored({ status: "active", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE", billing_info: { next_billing_time: FUTURE } }))
        .mockResolvedValueOnce({ ok: true, status: 204 });

      const res = await cancel();

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: "cancelled", plan: "pro", access_until: "2099-01-15T10:00:00.000Z", email_sent: true });
      const [cancelUrl, cancelInit] = fetchMock.mock.calls[2];
      expect(cancelUrl).toBe("https://api-m.paypal.com/v1/billing/subscriptions/sub-123/cancel");
      expect(cancelInit.method).toBe("POST");
      expect(JSON.parse(cancelInit.body).reason).toBeTruthy();
      expect(updateDocMock).toHaveBeenCalledWith({ __doc: true }, expect.objectContaining({ status: "cancelled", current_period_end: FUTURE }));
      expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@example.com", subject: expect.stringContaining("Pro") }));
      expect(sendMailMock.mock.calls[0][0].text).toContain("January 15, 2099");
    });

    it("still cancels when email isn't set up", async () => {
      sendMailMock.mockResolvedValue({ sent: false, reason: "not_configured" });
      getDocMock.mockResolvedValue(stored({ status: "active", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE", billing_info: { next_billing_time: FUTURE } }))
        .mockResolvedValueOnce({ ok: true, status: 204 });
      const res = await cancel();
      expect(res.status).toBe(200);
      expect(res.body.email_sent).toBe(false);
    });

    it("after a failed renewal, access ends with the period that was actually paid", async () => {
      getDocMock.mockResolvedValue(stored({ status: "payment_failed", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE", billing_info: { next_billing_time: FUTURE, last_payment: { time: "2020-01-01T00:00:00Z" } } }))
        .mockResolvedValueOnce({ ok: true, status: 204 });
      const res = await cancel();
      expect(res.body).toMatchObject({ plan: "free", access_until: null });
      expect(updateDocMock).toHaveBeenCalledWith({ __doc: true }, expect.objectContaining({ current_period_end: "2020-02-01T00:00:00.000Z" }));
    });

    it("returns 409 without calling PayPal when there's nothing to cancel", async () => {
      getDocMock.mockResolvedValue(stored({ status: "cancelled", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      const res = await cancel();
      expect(res.status).toBe(409);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("leaves the subscription alone when PayPal refuses the cancel", async () => {
      getDocMock.mockResolvedValue(stored({ status: "active", plan_name: "pro", paypal_subscription_id: "sub-123" }));
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(json({ id: "sub-123", status: "ACTIVE" }))
        .mockResolvedValueOnce({ ok: false, status: 500, text: async () => "boom" });
      const res = await cancel();
      expect(res.status).toBe(502);
      expect(updateDocMock).not.toHaveBeenCalled();
      expect(sendMailMock).not.toHaveBeenCalled();
    });
  });
});
