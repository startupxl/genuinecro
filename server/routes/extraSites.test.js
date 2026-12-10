import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

// In-memory Firestore and a mocked PayPal API.
const docs = new Map();
vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {}, verifyIdToken: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  collection: (_db, name) => ({ name }),
  query: (col, ...constraints) => ({ col, constraints }),
  where: (field, op, value) => ({ field, op, value }),
  limit: (n) => ({ limit: n }),
  getDoc: async (ref) => ({ exists: () => docs.has(ref.path), data: () => docs.get(ref.path) }),
  getDocs: async () => ({ empty: true, docs: [] }),
  setDoc: async (ref, data) => docs.set(ref.path, data),
  updateDoc: async (ref, patch) => docs.set(ref.path, { ...docs.get(ref.path), ...patch }),
}));
vi.mock("../lib/mailer.js", () => ({ sendMail: vi.fn(), isMailConfigured: () => false }));

const fetchMock = vi.fn();
global.fetch = fetchMock;

const { createExtraSitesRouter } = await import("./extraSites.js");

let plan = "pro";
function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { uid: "u1" };
    next();
  });
  app.use("/x", createExtraSitesRouter({ db: {}, signIn: async () => {}, getPlan: async () => plan }));
  return app;
}

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const token = () => json({ access_token: "tok" });
const parse = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return body ?? null;
  }
};
const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url, method: init?.method ?? "GET", body: parse(init?.body) }));
const paypalSub = (over = {}) => ({
  id: "I-ADDON",
  status: "ACTIVE",
  plan_id: "P-EXTRA",
  custom_id: "u1",
  quantity: "2",
  billing_info: { next_billing_time: "2027-01-10T00:00:00Z", last_payment: { time: "2026-12-10T00:00:00Z" } },
  ...over,
});

beforeEach(() => {
  docs.clear();
  fetchMock.mockReset();
  plan = "pro";
  process.env.PAYPAL_CLIENT_ID = "id";
  process.env.PAYPAL_CLIENT_SECRET = "secret";
  process.env.PAYPAL_PLAN_ID_EXTRA_SITE = "P-EXTRA";
  process.env.FRONTEND_URL = "https://app.genuinecro.com";
});

describe("POST /create", () => {
  it("creates a PayPal subscription with the chosen quantity and stores it as pending", async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(
      json({ id: "I-ADDON", status: "APPROVAL_PENDING", links: [{ rel: "approve", href: "https://paypal.example/approve" }] }),
    );
    const res = await request(buildApp())
      .post("/x/create")
      .send({ quantity: 2, return_url: "https://app.genuinecro.com/subscription?extra_sites=approved" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ approve_url: "https://paypal.example/approve", subscription_id: "I-ADDON" });
    const create = calls()[1];
    expect(create.url).toMatch(/\/v1\/billing\/subscriptions$/);
    expect(create.body).toMatchObject({ plan_id: "P-EXTRA", quantity: "2", custom_id: "u1" });
    expect(create.body.application_context.return_url).toBe("https://app.genuinecro.com/subscription?extra_sites=approved");
    expect(docs.get("extraSites/u1")).toMatchObject({ paypal_subscription_id: "I-ADDON", status: "approval_pending", quantity: 0, requested_quantity: 2 });
  });

  it("refuses Free: extra sites need Pro or Agency", async () => {
    plan = "free";
    const res = await request(buildApp()).post("/x/create").send({ quantity: 1 });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("plan_required");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, "abc", 101, undefined])("rejects quantity %s", async (quantity) => {
    expect((await request(buildApp()).post("/x/create").send({ quantity })).status).toBe(400);
  });

  it("refuses a second add-on while one is live", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-OLD", status: "active", quantity: 1 });
    const res = await request(buildApp()).post("/x/create").send({ quantity: 1 });
    expect(res.status).toBe(409);
  });

  it("says so when the add-on plan isn't configured", async () => {
    delete process.env.PAYPAL_PLAN_ID_EXTRA_SITE;
    expect((await request(buildApp()).post("/x/create").send({ quantity: 1 })).status).toBe(503);
  });
});

describe("POST /confirm", () => {
  it("records the add-on as active with PayPal's quantity", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "approval_pending", quantity: 0, requested_quantity: 2 });
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(paypalSub()));
    const res = await request(buildApp()).post("/x/confirm").send({});
    expect(res.body).toMatchObject({ status: "active", extra_sites: { quantity: 2, active_quantity: 2 } });
    expect(docs.get("extraSites/u1")).toMatchObject({ status: "active", quantity: 2, requested_quantity: null, current_period_end: "2027-01-10T00:00:00Z" });
  });

  it("stays pending while PayPal hasn't activated it", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "approval_pending", quantity: 0 });
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(paypalSub({ status: "APPROVAL_PENDING" })));
    const res = await request(buildApp()).post("/x/confirm").send({});
    expect(res.body.status).toBe("pending");
    expect(docs.get("extraSites/u1").status).toBe("approval_pending");
  });

  it("refuses a subscription that belongs to someone else", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "approval_pending" });
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(paypalSub({ custom_id: "u2" })));
    expect((await request(buildApp()).post("/x/confirm").send({})).status).toBe(403);
  });

  it("applies an approved quantity change", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "active", quantity: 2, pending_quantity: 5 });
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(paypalSub({ quantity: "5" })));
    const res = await request(buildApp()).post("/x/confirm").send({});
    expect(res.body.status).toBe("active");
    expect(docs.get("extraSites/u1")).toMatchObject({ quantity: 5, pending_quantity: null });
  });
});

describe("POST /quantity", () => {
  beforeEach(() => docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "active", quantity: 2 }));

  it("revises the subscription and returns PayPal's approval link", async () => {
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(
      json({ plan_id: "P-EXTRA", quantity: "4", links: [{ rel: "approve", href: "https://paypal.example/revise" }] }),
    );
    const res = await request(buildApp()).post("/x/quantity").send({ quantity: 4 });
    expect(res.body).toMatchObject({ status: "approval_required", approve_url: "https://paypal.example/revise" });
    const revise = calls()[1];
    expect(revise.url).toMatch(/\/v1\/billing\/subscriptions\/I-ADDON\/revise$/);
    expect(revise.body).toMatchObject({ plan_id: "P-EXTRA", quantity: "4" });
    // Nothing changes until the customer approves.
    expect(docs.get("extraSites/u1")).toMatchObject({ quantity: 2, pending_quantity: 4 });
  });

  it("applies a change PayPal accepts without approval", async () => {
    fetchMock
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(json({ plan_id: "P-EXTRA", quantity: "1", links: [] }))
      .mockResolvedValueOnce(json(paypalSub({ quantity: "1" })));
    const res = await request(buildApp()).post("/x/quantity").send({ quantity: 1 });
    expect(res.body.status).toBe("active");
    expect(docs.get("extraSites/u1")).toMatchObject({ quantity: 1, pending_quantity: null });
  });

  it("lets a reduction through after the plan drops below Pro, but not an increase", async () => {
    plan = "free";
    expect((await request(buildApp()).post("/x/quantity").send({ quantity: 3 })).status).toBe(403);
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json({ links: [{ rel: "approve", href: "https://paypal.example/r" }] }));
    expect((await request(buildApp()).post("/x/quantity").send({ quantity: 1 })).status).toBe(200);
  });

  it("does nothing when the quantity is unchanged", async () => {
    const res = await request(buildApp()).post("/x/quantity").send({ quantity: 2 });
    expect(res.body.status).toBe("unchanged");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses while a payment has failed", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "payment_failed", quantity: 2 });
    const res = await request(buildApp()).post("/x/quantity").send({ quantity: 3 });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/payment failed/i);
  });
});

describe("POST /cancel", () => {
  it("cancels in PayPal and keeps the extra sites to the end of the paid period", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "active", quantity: 2, current_period_end: "2027-01-10T00:00:00Z" });
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(paypalSub())).mockResolvedValueOnce({ ok: true, status: 204 });
    const res = await request(buildApp()).post("/x/cancel").send({});
    expect(res.body).toMatchObject({ status: "cancelled", extra_sites: { access_until: "2027-01-10T00:00:00.000Z" } });
    expect(calls()[2].url).toMatch(/I-ADDON\/cancel$/);
    expect(docs.get("extraSites/u1")).toMatchObject({ status: "cancelled", quantity: 2, current_period_end: "2027-01-10T00:00:00Z" });
  });

  it("refuses when there's nothing live to cancel", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "cancelled" });
    expect((await request(buildApp()).post("/x/cancel").send({})).status).toBe(409);
  });

  it("reports PayPal refusing the cancel and changes nothing", async () => {
    docs.set("extraSites/u1", { paypal_subscription_id: "I-ADDON", status: "active", quantity: 2 });
    fetchMock.mockResolvedValueOnce(token()).mockResolvedValueOnce(json(paypalSub())).mockResolvedValueOnce(json({ name: "boom" }, 500));
    expect((await request(buildApp()).post("/x/cancel").send({})).status).toBe(502);
    expect(docs.get("extraSites/u1").status).toBe("active");
  });
});
