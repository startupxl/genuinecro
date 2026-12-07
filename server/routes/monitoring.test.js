import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
const runMonitoringBatchMock = vi.fn();
vi.mock("../lib/monitoringJob.js", async (orig) => ({
  ...(await orig()),
  runMonitoringBatch: (...args) => runMonitoringBatchMock(...args),
}));

const { createMonitoringRouter } = await import("./monitoring.js");

const SECRET = "s".repeat(40);
const store = { fake: true };

function buildApp() {
  const app = express();
  app.use("/api/monitoring", createMonitoringRouter({ createStore: () => store }));
  return app;
}

describe("POST /api/monitoring/run", () => {
  beforeEach(() => {
    process.env.MONITORING_CRON_SECRET = SECRET;
    delete process.env.MONITORING_INTERVAL_DAYS;
    runMonitoringBatchMock.mockReset();
    runMonitoringBatchMock.mockResolvedValue({ monitoredSites: 2, dueBefore: 1, checked: [{ domain: "a.example", status: "no_change" }], stillDue: 0 });
  });

  it("is switched off (503) until a long enough secret is configured", async () => {
    delete process.env.MONITORING_CRON_SECRET;
    expect((await request(buildApp()).post("/api/monitoring/run")).status).toBe(503);
    process.env.MONITORING_CRON_SECRET = "short";
    expect((await request(buildApp()).post("/api/monitoring/run").set("Authorization", "Bearer short")).status).toBe(503);
    expect(runMonitoringBatchMock).not.toHaveBeenCalled();
  });

  it("rejects a missing or wrong secret", async () => {
    expect((await request(buildApp()).post("/api/monitoring/run")).status).toBe(401);
    expect((await request(buildApp()).post("/api/monitoring/run").set("Authorization", `Bearer ${SECRET}x`)).status).toBe(401);
    expect((await request(buildApp()).post("/api/monitoring/run").set("Authorization", SECRET)).status).toBe(401);
    expect(runMonitoringBatchMock).not.toHaveBeenCalled();
  });

  it("runs one batch with the configured interval and returns its summary", async () => {
    process.env.MONITORING_INTERVAL_DAYS = "3";
    const res = await request(buildApp()).post("/api/monitoring/run").set("Authorization", `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, monitoredSites: 2, dueBefore: 1, checked: [{ domain: "a.example", status: "no_change" }], stillDue: 0 });
    const [deps, config] = runMonitoringBatchMock.mock.calls[0];
    expect(deps.store).toBe(store);
    expect(typeof deps.runAudit).toBe("function");
    expect(config.intervalMs).toBe(3 * 24 * 60 * 60 * 1000);
  });

  it("refuses to start a second batch while one is running", async () => {
    let finish;
    runMonitoringBatchMock.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const app = buildApp();
    const first = request(app).post("/api/monitoring/run").set("Authorization", `Bearer ${SECRET}`).then((r) => r);
    await vi.waitFor(() => expect(runMonitoringBatchMock).toHaveBeenCalledTimes(1));
    const second = await request(app).post("/api/monitoring/run").set("Authorization", `Bearer ${SECRET}`);
    expect(second.status).toBe(409);
    finish({ monitoredSites: 0, dueBefore: 0, checked: [], stillDue: 0 });
    expect((await first).status).toBe(200);
  });

  it("returns a clean 500 when the run fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    runMonitoringBatchMock.mockRejectedValue(new Error("Firestore unavailable"));
    const res = await request(buildApp()).post("/api/monitoring/run").set("Authorization", `Bearer ${SECRET}`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, error: "Monitoring run failed." });
  });
});
