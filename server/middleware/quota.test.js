import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

// In-memory Firestore stand-in: just enough of doc/runTransaction/updateDoc/increment.
const store = new Map();
let failTransactions = false;
vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  increment: (n) => ({ __inc: n }),
  getDoc: async (ref) => ({ exists: () => store.has(ref.path), data: () => store.get(ref.path) }),
  updateDoc: async (ref, patch) => {
    const cur = store.get(ref.path) ?? {};
    for (const [k, v] of Object.entries(patch)) cur[k] = v?.__inc !== undefined ? (cur[k] ?? 0) + v.__inc : v;
    store.set(ref.path, cur);
  },
  runTransaction: async (_db, fn) => {
    if (failTransactions) throw new Error("PERMISSION_DENIED");
    const writes = [];
    const tx = {
      get: async (ref) => ({ exists: () => store.has(ref.path), data: () => store.get(ref.path) }),
      set: (ref, data) => writes.push([ref, data]),
    };
    const out = await fn(tx);
    writes.forEach(([ref, data]) => store.set(ref.path, data));
    return out;
  },
}));

const { auditQuota, reserveSlot, refundSlot, readUsage } = await import("./quota.js");

function buildApp({ plan = "free", user = { uid: "u1" }, handlerStatus = 200 } = {}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    req.plan = plan;
    next();
  });
  app.post("/analyze", auditQuota(), (req, res) => res.status(handlerStatus).json({ success: handlerStatus < 400 }));
  return app;
}
const post = (app, body = {}) => request(app).post("/analyze").send(body);
const wait = () => new Promise((r) => setTimeout(r, 20)); // let res.on("finish") refunds settle

beforeEach(() => {
  store.clear();
  failTransactions = false;
});

describe("auditQuota", () => {
  it("lets a free user run 3 audits then blocks the 4th with quota_exceeded", async () => {
    const app = buildApp({ plan: "free" });
    for (let i = 0; i < 3; i += 1) expect((await post(app)).status).toBe(200);
    const blocked = await post(app);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ code: "quota_exceeded" });
    expect(blocked.body.error).toMatch(/all 3 audits/);
    expect(new Date(blocked.body.resetsAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("gives paid plans their larger allowance", async () => {
    store.set("usage/u1", { windowStart: new Date().toISOString(), count: 249 });
    const app = buildApp({ plan: "pro" });
    expect((await post(app)).status).toBe(200);
    expect((await post(app)).status).toBe(429);
  });

  it("starts a fresh 30-day window once the old one has expired", async () => {
    store.set("usage/u1", { windowStart: new Date(Date.now() - 31 * 86_400_000).toISOString(), count: 3 });
    expect((await post(buildApp({ plan: "free" }))).status).toBe(200);
    expect(store.get("usage/u1").count).toBe(1);
  });

  it("stops at exactly the limit across a burst of requests", async () => {
    const app = buildApp({ plan: "free" });
    const results = [];
    for (let i = 0; i < 6; i += 1) results.push((await post(app)).status);
    expect(results.filter((s) => s === 200)).toHaveLength(3);
    expect(results.filter((s) => s === 429)).toHaveLength(3);
  });

  it("refunds the slot when the audit itself fails", async () => {
    const app = buildApp({ plan: "free", handlerStatus: 502 });
    await post(app);
    await wait();
    expect(store.get("usage/u1").count).toBe(0);
  });

  it("refunds the slot when the visitor's connection closes before the audit answers", async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { uid: "u1" };
      req.plan = "free";
      next();
    });
    // The host's proxy gives up and drops the connection; the audit never answers in time.
    app.post("/analyze", auditQuota(), (req) => req.socket.destroy());
    await post(app).catch(() => {});
    await wait();
    expect(store.get("usage/u1").count).toBe(0);
  });

  it("doesn't touch the counter for anonymous visitors", async () => {
    expect((await post(buildApp({ user: null }))).status).toBe(200);
    expect(store.size).toBe(0);
  });

  it("requires a paid plan for mobile analysis, and counts it as an audit", async () => {
    const free = await post(buildApp({ plan: "free" }), { device: "mobile" });
    expect(free.status).toBe(403);
    expect(free.body.code).toBe("plan_required");

    expect((await post(buildApp({ plan: "pro" }), { device: "mobile" })).status).toBe(200);
    expect(store.get("usage/u1").count).toBe(1);
  });

  it("counts desktop + mobile ('Compare') as two audits", async () => {
    const app = buildApp({ plan: "pro" });
    await post(app, { device: "desktop" });
    await post(app, { device: "mobile" });
    expect(store.get("usage/u1").count).toBe(2);
  });

  it("charges the competitor's side of a comparison 2 audits (3 for the comparison)", async () => {
    const app = buildApp({ plan: "pro" });
    await post(app, { url: "https://mine.example" });
    await post(app, { url: "https://rival.example", role: "competitor" });
    expect(store.get("usage/u1").count).toBe(3);
  });

  it("says how many audits a request needs when it costs more than one", async () => {
    store.set("usage/u1", { windowStart: new Date().toISOString(), count: 2 });
    const res = await post(buildApp({ plan: "free" }), { url: "https://rival.example", role: "competitor" });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ code: "quota_exceeded", cost: 2 });
    expect(res.body.error).toMatch(/needs 2 audits/);
  });

  it("refunds the whole cost when an expensive request fails", async () => {
    const app = buildApp({ plan: "pro", handlerStatus: 502 });
    await post(app, { url: "https://rival.example", role: "competitor" });
    await wait();
    expect(store.get("usage/u1").count).toBe(0);
  });

  it("fails open (and logs) if the counter can't be read or written", async () => {
    failTransactions = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(buildApp({ plan: "free" }))).status).toBe(200);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("reserveSlot with a cost", () => {
  it("refuses a 2-audit reservation when only 1 audit is left", async () => {
    store.set("usage/u1", { windowStart: new Date().toISOString(), count: 249 });
    const out = await reserveSlot("u1", 250, Date.now(), 2);
    expect(out.ok).toBe(false);
    expect(store.get("usage/u1").count).toBe(249);
  });

  it("takes 2 slots at once when they fit, and refundSlot gives both back", async () => {
    store.set("usage/u1", { windowStart: new Date().toISOString(), count: 248 });
    const out = await reserveSlot("u1", 250, Date.now(), 2);
    expect(out.ok).toBe(true);
    expect(store.get("usage/u1").count).toBe(250);
    await refundSlot(out.ref, 2);
    expect(store.get("usage/u1").count).toBe(248);
  });
});

describe("auditQuota with a custom cost", () => {
  it("charges what cost(req) returns", async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { uid: "u1" };
      req.plan = "pro";
      next();
    });
    app.post("/screens", auditQuota({ cost: (req) => req.body.screens }), (_req, res) => res.json({ success: true }));
    await request(app).post("/screens").send({ screens: 5 });
    expect(store.get("usage/u1").count).toBe(5);
  });
});

describe("readUsage", () => {
  it("reports the current window's count and when it resets", async () => {
    const start = Date.now() - 86_400_000;
    store.set("usage/u1", { windowStart: new Date(start).toISOString(), count: 7 });
    expect(await readUsage("u1", 250)).toEqual({
      used: 7,
      limit: 250,
      windowStart: new Date(start).toISOString(),
      resetsAt: new Date(start + 30 * 86_400_000).toISOString(),
    });
  });

  it("reports 0 when there is no counter or its window has ended", async () => {
    expect((await readUsage("u1", 3)).used).toBe(0);
    store.set("usage/u1", { windowStart: new Date(Date.now() - 31 * 86_400_000).toISOString(), count: 3 });
    expect(await readUsage("u1", 3)).toMatchObject({ used: 0, resetsAt: null });
  });
});
