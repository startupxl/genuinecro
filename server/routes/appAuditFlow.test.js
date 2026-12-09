import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

// Flow + Figma-import routes. Kept apart from appAudit.test.js so that file's
// single-screen mocks stay as they are.

const runFlowAuditMock = vi.fn();
const fetchFigmaFlowMock = vi.fn();
const reserveSlotMock = vi.fn();
const refundSlotMock = vi.fn();
const parseImageDataUrlMock = vi.fn();
class InvalidImageError extends Error {}

vi.mock("../lib/flowAudit.js", () => ({ runFlowAudit: (...a) => runFlowAuditMock(...a) }));
vi.mock("../lib/figma.js", async () => {
  class FigmaError extends Error {
    constructor(status, message, { retryAfter } = {}) {
      super(message);
      this.status = status;
      if (retryAfter !== undefined) this.retryAfter = retryAfter;
    }
  }
  return { fetchFigmaFlow: (...a) => fetchFigmaFlowMock(...a), FigmaError };
});
vi.mock("../middleware/quota.js", () => ({
  reserveSlot: (...a) => reserveSlotMock(...a),
  refundSlot: (...a) => refundSlotMock(...a),
}));
vi.mock("../lib/screenshotStorage.js", () => ({
  saveScreenshot: vi.fn(),
  parseImageDataUrl: (...a) => parseImageDataUrlMock(...a),
  InvalidImageError,
}));

const { default: appAuditRouter } = await import("./appAudit.js");
const { FigmaError } = await import("../lib/figma.js");

function buildApp({ receivedAt } = {}) {
  const app = express();
  app.use((req, _res, next) => {
    if (receivedAt !== undefined) req.receivedAt = receivedAt;
    next();
  });
  app.use(express.json({ limit: "24mb" }));
  app.use((req, _res, next) => {
    req.user = { uid: "u1" };
    req.plan = "pro";
    next();
  });
  app.use("/api/app-audit", appAuditRouter);
  return app;
}

const IMG = "data:image/jpeg;base64,abc";
const steps = (n) => Array.from({ length: n }, (_, i) => ({ label: `Screen ${i + 1}`, imageDataUrl: IMG }));
const wait = () => new Promise((r) => setTimeout(r, 20)); // let res.on("finish") refunds settle
const QUOTA_REF = { path: "usage/u1" };

beforeEach(() => {
  runFlowAuditMock.mockReset().mockResolvedValue({ analysisType: "app-flow", frictionPoints: [] });
  fetchFigmaFlowMock.mockReset();
  reserveSlotMock.mockReset().mockResolvedValue({ ok: true, ref: QUOTA_REF });
  refundSlotMock.mockReset().mockResolvedValue(undefined);
  parseImageDataUrlMock.mockReset().mockReturnValue({ ext: "jpg", buffer: Buffer.alloc(10) });
});

describe("POST /api/app-audit/flow", () => {
  const post = (body) => request(buildApp()).post("/api/app-audit/flow").send(body);

  it("rejects a flow with fewer than 2 screens without reserving quota", async () => {
    const res = await post({ flowName: "Onboarding", steps: steps(1) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/2.*8/);
    expect(reserveSlotMock).not.toHaveBeenCalled();
  });

  it("rejects more than 8 screens", async () => {
    expect((await post({ flowName: "Onboarding", steps: steps(9) })).status).toBe(400);
  });

  it("requires a flow name", async () => {
    expect((await post({ flowName: "  ", steps: steps(2) })).status).toBe(400);
  });

  it("rejects an invalid frame before any AI call", async () => {
    parseImageDataUrlMock.mockImplementationOnce(() => ({ ext: "jpg", buffer: Buffer.alloc(1) })).mockImplementationOnce(() => {
      throw new InvalidImageError("That file isn't a valid image");
    });
    const res = await post({ flowName: "F", steps: steps(2) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Screen 2.*valid image/);
    expect(runFlowAuditMock).not.toHaveBeenCalled();
  });

  it("rejects frames totalling more than 20 MB", async () => {
    parseImageDataUrlMock.mockReturnValue({ ext: "jpg", buffer: Buffer.alloc(7 * 1024 * 1024) });
    const res = await post({ flowName: "F", steps: steps(3) });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/20 MB/);
  });

  it("reserves 2 audits, runs the flow and returns the result", async () => {
    const res = await post({ flowName: " Onboarding ", context: "Create a project", steps: steps(3) });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { analysisType: "app-flow", frictionPoints: [] } });
    expect(reserveSlotMock).toHaveBeenCalledWith("u1", 250, expect.any(Number), 2);
    expect(runFlowAuditMock).toHaveBeenCalledWith({
      flowName: "Onboarding",
      context: "Create a project",
      steps: steps(3),
      source: "live",
      timeoutMs: expect.any(Number),
    });
    await wait();
    expect(refundSlotMock).not.toHaveBeenCalled();
  });

  it("passes a design source through, and treats anything else as live", async () => {
    await post({ flowName: "F", steps: steps(2), source: "design" });
    expect(runFlowAuditMock.mock.calls[0][0].source).toBe("design");
    await post({ flowName: "F", steps: steps(2), source: "bogus" });
    expect(runFlowAuditMock.mock.calls[1][0].source).toBe("live");
  });

  it("gives the AI calls only the time left before the host's cutoff, counted from when the request arrived", async () => {
    await request(buildApp({ receivedAt: Date.now() - 60_000 })).post("/api/app-audit/flow").send({ flowName: "F", steps: steps(2) });
    const { timeoutMs } = runFlowAuditMock.mock.calls[0][0];
    expect(timeoutMs).toBeGreaterThan(48_000);
    expect(timeoutMs).toBeLessThanOrEqual(50_000);
  });

  it("gives the AI calls the full budget when the arrival time isn't known", async () => {
    await post({ flowName: "F", steps: steps(2) });
    expect(runFlowAuditMock.mock.calls[0][0].timeoutMs).toBeGreaterThan(105_000);
  });

  it("gives both audits back when the connection drops before the result is sent", async () => {
    let finish;
    runFlowAuditMock.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await request(buildApp()).post("/api/app-audit/flow").send({ flowName: "F", steps: steps(2) }).timeout(100).catch(() => {});
    await wait();
    finish({ analysisType: "app-flow", frictionPoints: [] });
    await wait();
    expect(refundSlotMock).toHaveBeenCalledTimes(1);
    expect(refundSlotMock).toHaveBeenCalledWith(QUOTA_REF, 2);
  });

  it("refuses with quota_exceeded when fewer than 2 audits are left", async () => {
    reserveSlotMock.mockResolvedValue({ ok: false, resetsAt: "2027-01-01T00:00:00.000Z", ref: QUOTA_REF });
    const res = await post({ flowName: "F", steps: steps(2) });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: "quota_exceeded", resetsAt: "2027-01-01T00:00:00.000Z" });
    expect(res.body.error).toMatch(/2 audits/);
    expect(runFlowAuditMock).not.toHaveBeenCalled();
  });

  it("gives both audits back when the flow audit fails", async () => {
    runFlowAuditMock.mockRejectedValue(new Error("AI unavailable"));
    const res = await post({ flowName: "F", steps: steps(2) });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, error: "AI unavailable" });
    await wait();
    expect(refundSlotMock).toHaveBeenCalledWith(QUOTA_REF, 2);
  });

  it("still runs (fails open) when the quota counter can't be reached", async () => {
    reserveSlotMock.mockRejectedValue(new Error("PERMISSION_DENIED"));
    const res = await post({ flowName: "F", steps: steps(2) });
    expect(res.status).toBe(200);
  });
});

describe("POST /api/app-audit/figma-import", () => {
  const TOKEN = "figd_secret";
  const post = (body, token = TOKEN) => {
    const req = request(buildApp()).post("/api/app-audit/figma-import");
    return (token ? req.set("X-Figma-Token", token) : req).send(body);
  };

  it("requires the token header", async () => {
    const res = await post({ url: "https://www.figma.com/design/K/A" }, null);
    expect(res.status).toBe(400);
    expect(fetchFigmaFlowMock).not.toHaveBeenCalled();
  });

  it("ignores a token sent in the body", async () => {
    const res = await post({ url: "https://www.figma.com/design/K/A", token: TOKEN }, null);
    expect(res.status).toBe(400);
  });

  it("returns the ordered frames", async () => {
    const data = { frames: [{ id: "1:1", name: "Welcome", imageDataUrl: IMG }], orderSource: "prototype", totalFrames: 4 };
    fetchFigmaFlowMock.mockResolvedValue(data);
    const res = await post({ url: "https://www.figma.com/design/K/A" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data });
    expect(fetchFigmaFlowMock).toHaveBeenCalledWith({ url: "https://www.figma.com/design/K/A", token: TOKEN });
  });

  it("passes Figma's rate limit through with Retry-After and never echoes the token", async () => {
    fetchFigmaFlowMock.mockRejectedValue(new FigmaError(429, "Figma's API limit has been reached. Upload the frames instead.", { retryAfter: 3600 }));
    const res = await post({ url: "https://www.figma.com/design/K/A" });
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ success: false, error: "Figma's API limit has been reached. Upload the frames instead.", retryAfterSeconds: 3600 });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });

  it("hides unexpected errors behind a generic message", async () => {
    fetchFigmaFlowMock.mockRejectedValue(new Error(`socket hang up ${TOKEN}`));
    const res = await post({ url: "https://www.figma.com/design/K/A" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });
});
