import { describe, it, expect, vi, beforeEach } from "vitest";

// In-memory stand-in for the bits of firebase/firestore the store uses.
const docs = new Map(); // path -> data
let added = [];
vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db, name) => ({ name }),
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  query: (col, ...constraints) => ({ col, constraints }),
  where: (field, op, value) => ({ field, op, value }),
  orderBy: () => ({}),
  limit: () => ({}),
  serverTimestamp: () => "SERVER_TS",
  getDoc: async (ref) => ({ exists: () => docs.has(ref.path), data: () => docs.get(ref.path) }),
  getDocs: async (q) => {
    const name = q.col?.name ?? q.name;
    const rows = [...docs.entries()].filter(([p]) => p.startsWith(`${name}/`)).map(([p, data]) => ({ id: p.split("/")[1], data: () => data }));
    const filtered = (q.constraints ?? []).filter((c) => c.field).reduce(
      (acc, c) => acc.filter((r) => (c.op === "in" ? c.value.includes(r.data()[c.field]) : r.data()[c.field] === c.value)),
      rows,
    );
    return { docs: filtered };
  },
  addDoc: async (col, data) => { added.push([col.name, data]); },
  setDoc: async (ref, data) => { docs.set(ref.path, { ...(docs.get(ref.path) ?? {}), ...data }); },
  runTransaction: async (_db, fn) => {
    const writes = [];
    const out = await fn({
      get: async (ref) => ({ exists: () => docs.has(ref.path), data: () => docs.get(ref.path) }),
      set: (ref, data) => writes.push([ref, data]),
    });
    for (const [ref, data] of writes) docs.set(ref.path, { ...(docs.get(ref.path) ?? {}), ...data });
    return out;
  },
}));

const { createMonitoringStore } = await import("./monitoringStore.js");
const NOW = Date.parse("2026-12-07T06:00:00Z");
const LEASE = 30 * 60 * 1000;

describe("monitoringStore", () => {
  let store;
  beforeEach(() => {
    docs.clear();
    added = [];
    store = createMonitoringStore({});
  });

  it("lists only sites with monitoring on", async () => {
    docs.set("siteSettings/u1_a.example", { userId: "u1", domain: "a.example", monitoringEnabled: true, siteType: "saas" });
    docs.set("siteSettings/u1_b.example", { userId: "u1", domain: "b.example", monitoringEnabled: false });
    expect(await store.listMonitoredSites()).toEqual([{ id: "u1_a.example", userId: "u1", domain: "a.example", siteType: "saas" }]);
  });

  it("claims a due site once; a second claim inside the lease fails", async () => {
    const site = { id: "u1_a.example", userId: "u1", domain: "a.example" };
    expect(await store.claimSite(site, NOW, LEASE)).toBe(true);
    expect(docs.get("monitoringSchedule/u1_a.example")).toMatchObject({ userId: "u1", claimedAt: new Date(NOW).toISOString() });
    expect(await store.claimSite(site, NOW + 1000, LEASE)).toBe(false);
  });

  it("stores times as ISO strings and clears the claim when finished", async () => {
    const site = { id: "u1_a.example", userId: "u1", domain: "a.example" };
    await store.claimSite(site, NOW, LEASE);
    await store.finishSite(site, { lastStatus: "no_change", nextRunAt: NOW + 1000, claimedAt: null, lastEmailStatus: undefined });
    expect(docs.get("monitoringSchedule/u1_a.example")).toEqual({
      userId: "u1", domain: "a.example", claimedAt: null, lastStatus: "no_change", nextRunAt: new Date(NOW + 1000).toISOString(),
    });
  });

  it("finds the newest non-technical audit of the domain", async () => {
    // getDocs returns insertion order here, standing in for createdAt desc.
    docs.set("analyses/1", { userId: "u1", url: "https://other.example", analysisType: "homepage", device: "desktop", conversionScore: 10, createdAt: "2026-12-06T00:00:00Z" });
    docs.set("analyses/2", { userId: "u1", url: "https://www.a.example/x", analysisType: "technical", device: "desktop", conversionScore: 20, createdAt: "2026-12-05T00:00:00Z" });
    docs.set("analyses/3", { userId: "u1", url: "https://www.a.example/", analysisType: "homepage", device: "mobile", conversionScore: 66, createdAt: { toDate: () => new Date("2026-12-01T00:00:00Z") } });
    expect(await store.getLatestAnalysis("u1", "a.example")).toEqual({
      url: "https://www.a.example/", analysisType: "homepage", device: "mobile", conversionScore: 66, conversionGoal: null, createdAt: "2026-12-01T00:00:00.000Z",
    });
    expect(await store.getLatestAnalysis("u1", "none.example")).toBeNull();
  });

  it("writes analyses and action items in the browser's shape, without undefined fields", async () => {
    await store.recordAnalysis({ userId: "u1", url: "https://a.example", conversionScore: 70, technicalScore: undefined, source: "monitoring" });
    await store.createActionItems("u1", "https://a.example", "homepage", [{ category: "c", severity: "high", title: "T", description: "d", fix: "f", impactScore: 5 }]);
    expect(added[0]).toEqual(["analyses", { userId: "u1", url: "https://a.example", conversionScore: 70, source: "monitoring", createdAt: "SERVER_TS" }]);
    expect(added[1]).toEqual(["actionItems", { userId: "u1", url: "https://a.example", analysisType: "homepage", category: "c", severity: "high", title: "T", description: "d", fix: "f", impactScore: 5, status: "open", createdAt: "SERVER_TS" }]);
  });

  it("reads the owner's email from their profile", async () => {
    docs.set("users/u1", { email: "owner@example.com" });
    docs.set("users/u2", { email: null });
    expect(await store.getUserEmail("u1")).toBe("owner@example.com");
    expect(await store.getUserEmail("u2")).toBeNull();
    expect(await store.getUserEmail("u3")).toBeNull();
  });
});
