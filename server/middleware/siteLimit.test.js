import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
const { siteLimit } = await import("./siteLimit.js");
const { summarizeSlots } = await import("../lib/siteRegistry.js");

function fakeRegistry({ ok = true, added = false, reason = "limit", plan = "free", fail = false } = {}) {
  return {
    claim: vi.fn(async () => {
      if (fail) throw new Error("PERMISSION_DENIED");
      const slots = summarizeSlots({ plan, registry: { sites: [{ domain: "mine.example", addedAt: "2026-01-01T00:00:00Z" }] }, addon: null });
      return ok ? { ok, added, addedAt: added ? "2026-12-10T00:00:00.000Z" : undefined, slots } : { ok, reason, slots };
    }),
    release: vi.fn(async () => {}),
  };
}

// siteLimit, then a stand-in for auditQuota, then the audit itself.
function buildApp({ registry, plan = "free", user = { uid: "u1" }, handlerStatus = 200 }) {
  const quota = vi.fn((_req, _res, next) => next());
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = user;
    req.plan = plan;
    next();
  });
  app.post("/analyze", siteLimit({ registry, getPlan: async () => plan }), quota, (req, res) =>
    res.status(handlerStatus).json({ success: handlerStatus < 400 }),
  );
  return { app, quota };
}
const wait = () => new Promise((r) => setTimeout(r, 20));

describe("siteLimit", () => {
  let registry;
  beforeEach(() => {
    registry = fakeRegistry();
  });

  it("lets an audit of a registered site through", async () => {
    const { app, quota } = buildApp({ registry });
    const res = await request(app).post("/analyze").send({ url: "https://www.mine.example/pricing" });
    expect(res.status).toBe(200);
    expect(registry.claim).toHaveBeenCalledWith("u1", "mine.example", "free");
    expect(quota).toHaveBeenCalled();
  });

  it("refuses a new site over the limit with site_limit_reached, before the quota is touched", async () => {
    registry = fakeRegistry({ ok: false, plan: "free" });
    const { app, quota } = buildApp({ registry });
    const res = await request(app).post("/analyze").send({ url: "https://new.example/" });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      code: "site_limit_reached",
      domain: "new.example",
      plan: "free",
      canBuyExtraSites: false,
      canUpgrade: true,
      sites: { used: 1, limit: 1 },
    });
    expect(quota).not.toHaveBeenCalled();
  });

  it("offers a Pro user an extra site", async () => {
    registry = fakeRegistry({ ok: false, plan: "pro" });
    const { app } = buildApp({ registry, plan: "pro" });
    const res = await request(app).post("/analyze").send({ url: "https://new.example/" });
    expect(res.body).toMatchObject({ canBuyExtraSites: true, canUpgrade: true, extraSitePrice: 29 });
  });

  it("gives the slot back when the audit of a new site fails", async () => {
    registry = fakeRegistry({ added: true });
    const { app } = buildApp({ registry, handlerStatus: 502 });
    await request(app).post("/analyze").send({ url: "https://typo.example/" });
    await wait();
    expect(registry.release).toHaveBeenCalledWith("u1", "typo.example", "2026-12-10T00:00:00.000Z");
  });

  it("keeps the slot when the audit of a new site succeeds", async () => {
    registry = fakeRegistry({ added: true });
    const { app } = buildApp({ registry });
    await request(app).post("/analyze").send({ url: "https://new.example/" });
    await wait();
    expect(registry.release).not.toHaveBeenCalled();
  });

  it("skips anonymous visitors and requests without a usable URL", async () => {
    const anon = buildApp({ registry, user: null });
    expect((await request(anon.app).post("/analyze").send({ url: "https://x.example" })).status).toBe(200);
    const bad = buildApp({ registry });
    expect((await request(bad.app).post("/analyze").send({ url: "not a url" })).status).toBe(200);
    expect(registry.claim).not.toHaveBeenCalled();
  });

  it("doesn't take a slot for the competitor side of a comparison on a paid plan", async () => {
    const { app } = buildApp({ registry, plan: "pro" });
    await request(app).post("/analyze").send({ url: "https://rival.example", role: "competitor" });
    expect(registry.claim).not.toHaveBeenCalled();
  });

  it("still checks a 'competitor' audit on Free, which has no competitor feature", async () => {
    const { app } = buildApp({ registry, plan: "free" });
    await request(app).post("/analyze").send({ url: "https://rival.example", role: "competitor" });
    expect(registry.claim).toHaveBeenCalled();
  });

  it("fails open when the registry can't be reached", async () => {
    registry = fakeRegistry({ fail: true });
    const { app, quota } = buildApp({ registry });
    const res = await request(app).post("/analyze").send({ url: "https://new.example/" });
    expect(res.status).toBe(200);
    expect(quota).toHaveBeenCalled();
  });
});
