import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  monitoringConfig,
  isDue,
  nextDueAt,
  selectDueSites,
  checkSite,
  runMonitoringBatch,
  domainOf,
} from "./monitoringJob.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-07T06:00:00Z");

const config = {
  intervalMs: 7 * DAY,
  retryMs: DAY,
  batchSize: 1,
  timeBudgetMs: 60_000,
  leaseMs: 30 * 60 * 1000,
  appUrl: "https://app.genuinecro.com",
};

const site = { id: "u1_shop.example", userId: "u1", domain: "shop.example", siteType: "ecommerce" };

function fp(title, severity = "high", category = "trust-credibility") {
  return { category, severity, title, description: "d", fix: "f", impactScore: 70 };
}

function makeStore(overrides = {}) {
  return {
    listMonitoredSites: vi.fn(async () => [site]),
    getSchedules: vi.fn(async () => new Map()),
    claimSite: vi.fn(async () => true),
    finishSite: vi.fn(async () => {}),
    getLatestAnalysis: vi.fn(async () => ({
      url: "https://www.shop.example/",
      analysisType: "homepage",
      device: "desktop",
      conversionScore: 70,
      conversionGoal: { type: "purchase", isMacro: true },
      createdAt: new Date(NOW - 8 * DAY).toISOString(),
    })),
    getActiveActionItems: vi.fn(async () => [{ title: "Old critical", severity: "high", category: "trust-credibility" }, { title: "Old minor", severity: "low", category: "navigation" }]),
    recordAnalysis: vi.fn(async () => {}),
    createActionItems: vi.fn(async () => {}),
    createAlert: vi.fn(async () => {}),
    getUserEmail: vi.fn(async () => "owner@example.com"),
    ...overrides,
  };
}

function makeDeps(overrides = {}) {
  const store = overrides.store ?? makeStore();
  return {
    store,
    getPlan: vi.fn(async () => "pro"),
    reserveQuota: vi.fn(async () => ({ ok: true, ref: { path: "usage/u1" } })),
    refundQuota: vi.fn(async () => {}),
    runAudit: vi.fn(async () => ({ conversionScore: 71, technicalScore: 80, categoryScores: { navigation: 71 }, frictionPoints: [fp("Old critical"), fp("Old minor", "low")] })),
    sendMail: vi.fn(async () => ({ sent: true })),
    isMailConfigured: vi.fn(() => true),
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("monitoringConfig", () => {
  it("defaults to a weekly interval, one site per run", () => {
    const c = monitoringConfig({});
    expect(c.intervalMs).toBe(7 * DAY);
    expect(c.retryMs).toBe(DAY);
    expect(c.batchSize).toBe(1);
    expect(c.timeBudgetMs).toBe(60_000);
  });

  it("reads the interval and batch size from env", () => {
    const c = monitoringConfig({ MONITORING_INTERVAL_DAYS: "1", MONITORING_BATCH_SIZE: "3", FRONTEND_URL: "https://x.test" });
    expect(c.intervalMs).toBe(DAY);
    expect(c.batchSize).toBe(3);
    expect(c.appUrl).toBe("https://x.test");
  });

  it("caps the retry delay at the interval for short intervals", () => {
    expect(monitoringConfig({ MONITORING_INTERVAL_DAYS: "0.25" }).retryMs).toBe(6 * HOUR);
  });

  it("ignores invalid values", () => {
    const c = monitoringConfig({ MONITORING_INTERVAL_DAYS: "weekly", MONITORING_BATCH_SIZE: "-2" });
    expect(c.intervalMs).toBe(7 * DAY);
    expect(c.batchSize).toBe(1);
  });
});

describe("when a site is due", () => {
  it("is due straight away when it has never been scheduled", () => {
    expect(isDue(undefined, NOW, config.leaseMs)).toBe(true);
  });

  it("waits for nextRunAt", () => {
    expect(isDue({ nextRunAt: new Date(NOW + 1000).toISOString() }, NOW, config.leaseMs)).toBe(false);
    expect(isDue({ nextRunAt: new Date(NOW).toISOString() }, NOW, config.leaseMs)).toBe(true);
  });

  it("is not due while another run holds its lease, and is due again once the lease lapses", () => {
    const schedule = { nextRunAt: new Date(NOW - DAY).toISOString(), claimedAt: new Date(NOW - 5 * 60 * 1000).toISOString() };
    expect(isDue(schedule, NOW, config.leaseMs)).toBe(false);
    expect(isDue(schedule, NOW + config.leaseMs, config.leaseMs)).toBe(true);
    expect(isDue({ ...schedule, claimedAt: null }, NOW, config.leaseMs)).toBe(true);
  });

  it("accepts Firestore Timestamps", () => {
    expect(nextDueAt({ nextRunAt: { toMillis: () => NOW + 5 } }, config.leaseMs)).toBe(NOW + 5);
  });

  it("orders due sites longest-waiting first and drops the rest", () => {
    const sites = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
    const schedules = new Map([
      ["a", { nextRunAt: new Date(NOW - HOUR).toISOString() }],
      ["b", { nextRunAt: new Date(NOW + HOUR).toISOString() }],
      ["c", { nextRunAt: new Date(NOW - DAY).toISOString() }],
    ]);
    expect(selectDueSites(sites, schedules, NOW, config.leaseMs).map((s) => s.id)).toEqual(["d", "c", "a"]);
  });

  it("matches domains the way the browser groups sites", () => {
    expect(domainOf("https://www.shop.example/p?x=1")).toBe("shop.example");
    expect(domainOf("not a url")).toBeNull();
  });
});

describe("checkSite", () => {
  it("skips accounts without Pro or Agency, and retries in a day", async () => {
    const deps = makeDeps({ getPlan: vi.fn(async () => "free") });
    const patch = await checkSite(site, deps, config, NOW);
    expect(patch).toMatchObject({ lastStatus: "plan_required", nextRunAt: NOW + DAY });
    expect(deps.runAudit).not.toHaveBeenCalled();
    expect(deps.reserveQuota).not.toHaveBeenCalled();
  });

  it("skips a site with no previous audit", async () => {
    const deps = makeDeps({ store: makeStore({ getLatestAnalysis: vi.fn(async () => null) }) });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "no_baseline", nextRunAt: NOW + DAY });
    expect(deps.runAudit).not.toHaveBeenCalled();
  });

  it("doesn't spend an audit on a site audited within the interval", async () => {
    const auditedAt = NOW - 2 * DAY;
    const store = makeStore({
      getLatestAnalysis: vi.fn(async () => ({ url: "https://shop.example", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: new Date(auditedAt).toISOString() })),
    });
    const deps = makeDeps({ store });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "recently_audited", nextRunAt: auditedAt + 7 * DAY });
    expect(deps.reserveQuota).not.toHaveBeenCalled();
    expect(deps.runAudit).not.toHaveBeenCalled();
  });

  it("re-scans a site that holds a slot, checking it before the quota", async () => {
    const claimSite = vi.fn(async () => ({ ok: true, added: false }));
    const deps = makeDeps({ claimSite });
    await checkSite(site, deps, config, NOW);
    expect(claimSite).toHaveBeenCalledWith("u1", "shop.example", "pro", { allowRemoved: false });
    expect(deps.runAudit).toHaveBeenCalled();
  });

  it("stops scanning a site the owner removed, without using an audit", async () => {
    const deps = makeDeps({ claimSite: vi.fn(async () => ({ ok: false, reason: "removed" })) });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "site_removed", nextRunAt: NOW + 7 * DAY });
    expect(deps.reserveQuota).not.toHaveBeenCalled();
    expect(deps.runAudit).not.toHaveBeenCalled();
  });

  it("skips a site with no slot and tries again tomorrow", async () => {
    const deps = makeDeps({ claimSite: vi.fn(async () => ({ ok: false, reason: "limit" })) });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "site_limit", nextRunAt: NOW + DAY });
    expect(deps.reserveQuota).not.toHaveBeenCalled();
  });

  it("scans anyway when the site registry can't be reached", async () => {
    const deps = makeDeps({ claimSite: vi.fn(async () => Promise.reject(new Error("offline"))) });
    await checkSite(site, deps, config, NOW);
    expect(deps.runAudit).toHaveBeenCalled();
  });

  it("counts against the plan's audit quota", async () => {
    const deps = makeDeps({ getPlan: vi.fn(async () => "agency") });
    await checkSite(site, deps, config, NOW);
    expect(deps.reserveQuota).toHaveBeenCalledWith("u1", 800, NOW);
  });

  it("stops when the quota is used up, until the quota window resets", async () => {
    const resetsAt = NOW + 10 * DAY;
    const deps = makeDeps({ reserveQuota: vi.fn(async () => ({ ok: false, resetsAt: new Date(resetsAt).toISOString() })) });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "quota_exceeded", nextRunAt: resetsAt });
    expect(deps.runAudit).not.toHaveBeenCalled();
  });

  it("refunds the quota and retries tomorrow when the scan fails", async () => {
    const deps = makeDeps({ runAudit: vi.fn(async () => { throw new Error("Scrape failed (502)"); }) });
    const patch = await checkSite(site, deps, config, NOW);
    expect(patch).toMatchObject({ lastStatus: "error", lastError: "Scrape failed (502)", nextRunAt: NOW + DAY });
    expect(deps.refundQuota).toHaveBeenCalledWith({ path: "usage/u1" });
    expect(deps.store.recordAnalysis).not.toHaveBeenCalled();
  });

  it("re-scans the same page with the same settings as the latest audit", async () => {
    const deps = makeDeps();
    await checkSite(site, deps, config, NOW);
    expect(deps.runAudit).toHaveBeenCalledWith("https://www.shop.example/", "homepage", "desktop", { type: "purchase", isMacro: true }, "ecommerce");
  });

  it("records the scan as the site's new score and schedules the next one an interval later", async () => {
    const deps = makeDeps();
    const patch = await checkSite(site, deps, config, NOW);
    expect(patch).toMatchObject({ lastStatus: "no_change", lastRunAt: NOW, lastScore: 71, nextRunAt: NOW + 7 * DAY });
    expect(deps.store.recordAnalysis).toHaveBeenCalledWith(expect.objectContaining({
      userId: "u1", url: "https://www.shop.example/", conversionScore: 71, technicalScore: 80, source: "monitoring",
    }));
    expect(deps.store.createAlert).not.toHaveBeenCalled();
    expect(deps.sendMail).not.toHaveBeenCalled();
  });

  it("adds only findings that aren't already open to the Action Center", async () => {
    const deps = makeDeps({
      runAudit: vi.fn(async () => ({ conversionScore: 70, technicalScore: null, categoryScores: {}, frictionPoints: [fp("Old critical"), fp("Slow hero image", "med")] })),
    });
    await checkSite(site, deps, config, NOW);
    expect(deps.store.createActionItems).toHaveBeenCalledWith("u1", "https://www.shop.example/", "homepage", [fp("Slow hero image", "med")]);
  });

  it("alerts and emails the owner when the score drops", async () => {
    const deps = makeDeps({
      runAudit: vi.fn(async () => ({ conversionScore: 62, technicalScore: 80, categoryScores: {}, frictionPoints: [fp("Old critical")] })),
    });
    const patch = await checkSite(site, deps, config, NOW);
    expect(patch).toMatchObject({ lastStatus: "alert", lastEmailStatus: "sent" });
    expect(deps.store.createAlert).toHaveBeenCalledWith({
      userId: "u1", domain: "shop.example", previousScore: 70, newScore: 62, scoreDelta: -8, newCriticalIssueTitles: [], source: "scheduled",
    });
    expect(deps.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@example.com", subject: "shop.example: conversion score dropped 8 points" }));
  });

  it("alerts on a new critical issue even when the score holds", async () => {
    const deps = makeDeps({
      runAudit: vi.fn(async () => ({ conversionScore: 72, technicalScore: 80, categoryScores: {}, frictionPoints: [fp("Old critical"), fp("Checkout button hidden", "high", "cta-effectiveness")] })),
    });
    await checkSite(site, deps, config, NOW);
    expect(deps.store.createAlert).toHaveBeenCalledWith(expect.objectContaining({ scoreDelta: 2, newCriticalIssueTitles: ["Checkout button hidden"] }));
    expect(deps.sendMail).toHaveBeenCalledWith(expect.objectContaining({ subject: "shop.example: new critical issue found" }));
  });

  it("doesn't alert when a known critical issue comes back reworded", async () => {
    const deps = makeDeps({
      runAudit: vi.fn(async () => ({ conversionScore: 74, technicalScore: 80, categoryScores: {}, frictionPoints: [fp("No trust signals above fold")] })),
    });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "no_change" });
    expect(deps.store.createAlert).not.toHaveBeenCalled();
    expect(deps.sendMail).not.toHaveBeenCalled();
  });

  it("still writes the alert when email isn't set up, or the send fails", async () => {
    const drop = vi.fn(async () => ({ conversionScore: 50, technicalScore: null, categoryScores: {}, frictionPoints: [] }));

    const unconfigured = makeDeps({ runAudit: drop, isMailConfigured: vi.fn(() => false) });
    expect(await checkSite(site, unconfigured, config, NOW)).toMatchObject({ lastStatus: "alert", lastEmailStatus: "not_configured" });
    expect(unconfigured.store.createAlert).toHaveBeenCalled();
    expect(unconfigured.sendMail).not.toHaveBeenCalled();

    const failing = makeDeps({ runAudit: drop, sendMail: vi.fn(async () => { throw new Error("SMTP down"); }) });
    expect(await checkSite(site, failing, config, NOW)).toMatchObject({ lastStatus: "alert", lastEmailStatus: "failed" });
    expect(failing.store.createAlert).toHaveBeenCalled();

    const noAddress = makeDeps({ runAudit: drop, store: makeStore({ getUserEmail: vi.fn(async () => null) }) });
    expect(await checkSite(site, noAddress, config, NOW)).toMatchObject({ lastEmailStatus: "no_address" });
  });

  it("scans anyway if the quota counter can't be reached (same as the analyze route)", async () => {
    const deps = makeDeps({ reserveQuota: vi.fn(async () => { throw new Error("PERMISSION_DENIED"); }) });
    expect(await checkSite(site, deps, config, NOW)).toMatchObject({ lastStatus: "no_change" });
    expect(deps.runAudit).toHaveBeenCalled();
  });
});

describe("runMonitoringBatch", () => {
  const sites = ["a", "b", "c"].map((d) => ({ id: `u1_${d}.example`, userId: "u1", domain: `${d}.example` }));

  it("scans at most batchSize due sites and reports how many are still waiting", async () => {
    const store = makeStore({ listMonitoredSites: vi.fn(async () => sites), getLatestAnalysis: vi.fn(async () => null) });
    const deps = makeDeps({ store });
    const summary = await runMonitoringBatch(deps, { ...config, batchSize: 2 }, () => NOW);
    expect(summary).toEqual({
      monitoredSites: 3,
      dueBefore: 3,
      checked: [{ domain: "a.example", status: "no_baseline" }, { domain: "b.example", status: "no_baseline" }],
      stillDue: 1,
    });
    expect(store.finishSite).toHaveBeenCalledTimes(2);
    expect(store.finishSite).toHaveBeenCalledWith(sites[0], expect.objectContaining({ claimedAt: null, nextRunAt: NOW + DAY }));
  });

  it("skips a site another run already claimed", async () => {
    const store = makeStore({
      listMonitoredSites: vi.fn(async () => sites),
      claimSite: vi.fn(async (s) => s.domain !== "a.example"),
    });
    const summary = await runMonitoringBatch(makeDeps({ store }), config, () => NOW);
    expect(summary.checked.map((c) => c.domain)).toEqual(["b.example"]);
  });

  it("does nothing when no site is due", async () => {
    const store = makeStore({
      getSchedules: vi.fn(async () => new Map([[site.id, { nextRunAt: new Date(NOW + DAY).toISOString() }]])),
    });
    const deps = makeDeps({ store });
    const summary = await runMonitoringBatch(deps, config, () => NOW);
    expect(summary).toMatchObject({ monitoredSites: 1, dueBefore: 0, checked: [], stillDue: 0 });
    expect(store.claimSite).not.toHaveBeenCalled();
  });

  it("stops starting new scans once the time budget is spent", async () => {
    let t = NOW;
    const clock = () => t;
    const deps = makeDeps({
      runAudit: vi.fn(async () => { t += 70_000; return { conversionScore: 70, technicalScore: null, categoryScores: {}, frictionPoints: [] }; }),
      store: makeStore({
        listMonitoredSites: vi.fn(async () => sites),
        getLatestAnalysis: vi.fn(async () => ({ url: "https://a.example", analysisType: "homepage", device: "desktop", conversionScore: 70, createdAt: new Date(NOW - 8 * DAY).toISOString() })),
      }),
    });
    const summary = await runMonitoringBatch(deps, { ...config, batchSize: 5 }, clock);
    expect(summary.checked).toHaveLength(1);
    expect(summary.stillDue).toBe(2);
  });

  it("releases the site and retries later if something unexpected throws", async () => {
    const store = makeStore({ getLatestAnalysis: vi.fn(async () => { throw new Error("index missing"); }) });
    const summary = await runMonitoringBatch(makeDeps({ store }), config, () => NOW);
    expect(summary.checked).toEqual([{ domain: "shop.example", status: "error" }]);
    expect(store.finishSite).toHaveBeenCalledWith(site, expect.objectContaining({ claimedAt: null, lastError: "index missing", nextRunAt: NOW + DAY }));
  });
});
