import { describe, it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
const { createUsageRouter } = await import("./usage.js");

function buildApp(deps) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { uid: "u1" };
    next();
  });
  app.use("/api/usage", createUsageRouter(deps));
  return app;
}

describe("GET /api/usage", () => {
  it("returns the server's count against the plan's limit, and what each kind of audit costs", async () => {
    const readUsage = vi.fn(async (_uid, limit) => ({ used: 12, limit, windowStart: "2026-12-01T00:00:00.000Z", resetsAt: "2026-12-31T00:00:00.000Z" }));
    const res = await request(buildApp({ getPlan: async () => "pro", readUsage })).get("/api/usage");
    expect(res.status).toBe(200);
    expect(readUsage).toHaveBeenCalledWith("u1", 250);
    expect(res.body).toMatchObject({ plan: "pro", used: 12, limit: 250, resetsAt: "2026-12-31T00:00:00.000Z" });
    expect(res.body.costs).toMatchObject({ page: 1, competitor: 2, appScreen: 1, messageMatch: 1 });
  });

  it("answers 503 when the counter can't be read", async () => {
    const res = await request(buildApp({ getPlan: async () => "free", readUsage: async () => Promise.reject(new Error("offline")) })).get("/api/usage");
    expect(res.status).toBe(503);
  });
});
