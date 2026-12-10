import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
const { createSitesRouter } = await import("./sites.js");

let registry;
function buildApp(plan = "pro") {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { uid: "u1" };
    next();
  });
  app.use("/api/sites", createSitesRouter({ registry, getPlan: async () => plan }));
  return app;
}

beforeEach(() => {
  delete process.env.PAYPAL_PLAN_ID_EXTRA_SITE;
  registry = {
    summary: vi.fn(async (_uid, plan) => ({ plan, included: 3, extraSites: 0, limit: 3, used: 1, available: 2, sites: [{ domain: "a.example" }], locked: [], addon: null })),
    remove: vi.fn(async (_uid, domain) => ({ removed: domain === "a.example" })),
  };
});

describe("/api/sites", () => {
  it("GET returns the slot summary with the add-on's price and the lock length", async () => {
    const res = await request(buildApp("pro")).get("/api/sites");
    expect(res.status).toBe(200);
    expect(registry.summary).toHaveBeenCalledWith("u1", "pro");
    expect(res.body).toMatchObject({ success: true, plan: "pro", limit: 3, used: 1, extraSitePrice: 29, lockDays: 30, extraSitesAvailable: false });
  });

  it("GET says when the add-on is set up", async () => {
    process.env.PAYPAL_PLAN_ID_EXTRA_SITE = "P-EXTRA";
    expect((await request(buildApp()).get("/api/sites")).body.extraSitesAvailable).toBe(true);
  });

  it("DELETE removes a site and says when its slot unlocks", async () => {
    const res = await request(buildApp()).delete("/api/sites/www.a.example");
    expect(res.status).toBe(200);
    expect(registry.remove).toHaveBeenCalledWith("u1", "a.example");
    expect(Date.parse(res.body.unlocksAt) - Date.now()).toBeGreaterThan(29 * 86_400_000);
  });

  it("DELETE answers 404 for a site that isn't active", async () => {
    expect((await request(buildApp()).delete("/api/sites/z.example")).status).toBe(404);
  });

  it("GET answers 503 when the registry can't be read", async () => {
    registry.summary.mockRejectedValue(new Error("offline"));
    expect((await request(buildApp()).get("/api/sites")).status).toBe(503);
  });
});
