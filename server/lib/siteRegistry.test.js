import { describe, it, expect, vi, beforeEach } from "vitest";

// In-memory stand-in for the bits of firebase/firestore the registry uses.
const docs = new Map(); // "collection/id" -> data
vi.mock("../firebaseServerAuth.js", () => ({ serverDb: {}, ensureServerSignedIn: async () => {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db, name) => ({ name }),
  doc: (_db, col, id) => ({ path: `${col}/${id}` }),
  query: (col, ...constraints) => ({ col, constraints }),
  where: (field, op, value) => ({ field, op, value }),
  getDoc: async (ref) => ({ exists: () => docs.has(ref.path), data: () => structuredClone(docs.get(ref.path)) }),
  getDocs: async (q) => ({
    docs: [...docs.entries()]
      .filter(([p]) => p.startsWith(`${q.col.name}/`))
      .filter(([, data]) => q.constraints.every((c) => data[c.field] === c.value))
      .map(([, data]) => ({ data: () => data })),
  }),
  updateDoc: async (ref, patch) => docs.set(ref.path, { ...docs.get(ref.path), ...patch }),
  runTransaction: async (_db, fn) => {
    const writes = [];
    const tx = {
      get: async (ref) => ({ exists: () => docs.has(ref.path), data: () => structuredClone(docs.get(ref.path)) }),
      set: (ref, data) => writes.push([ref.path, data]),
    };
    const out = await fn(tx);
    for (const [p, data] of writes) docs.set(p, data);
    return out;
  },
}));

const {
  siteDomain,
  summarizeSlots,
  planClaim,
  planRemoval,
  domainsFromAnalyses,
  siteLimitError,
  createSiteRegistry,
} = await import("./siteRegistry.js");

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-10T12:00:00Z");
const iso = (ms) => new Date(ms).toISOString();
const sites = (...domains) => domains.map((domain) => ({ domain, addedAt: iso(NOW - 40 * DAY) }));
const activeAddon = (quantity) => ({ paypal_subscription_id: "I-X", status: "active", quantity });

describe("siteDomain", () => {
  it.each([
    ["https://www.Shop.example/cart?x=1", "shop.example"],
    ["http://blog.shop.example", "blog.shop.example"],
    ["shop.example/pricing", "shop.example"],
    ["  https://shop.example  ", "shop.example"],
  ])("%s -> %s", (url, domain) => expect(siteDomain(url)).toBe(domain));

  it.each([undefined, "", "In-app screen", "ftp://shop.example", "javascript:alert(1)", 42])("rejects %s", (url) => {
    expect(siteDomain(url)).toBeNull();
  });
});

describe("slot maths: included + extra sites - locked removals", () => {
  it.each([
    ["free", 1],
    ["pro", 3],
    ["agency", 10],
    ["enterprise", 10],
  ])("%s includes %i sites", (plan, included) => {
    expect(summarizeSlots({ plan, registry: null, addon: null, now: NOW })).toMatchObject({ included, limit: included, used: 0, available: included });
  });

  it("adds active extra sites on Pro and Agency", () => {
    const slots = summarizeSlots({ plan: "pro", registry: { sites: sites("a.example") }, addon: activeAddon(2), now: NOW });
    expect(slots).toMatchObject({ included: 3, extraSites: 2, limit: 5, used: 1, available: 4 });
  });

  it("ignores extra sites below Pro (kept, but useless on Free)", () => {
    const slots = summarizeSlots({ plan: "free", registry: null, addon: activeAddon(4), now: NOW });
    expect(slots).toMatchObject({ limit: 1, extraSites: 0, extraSitesPurchased: 4 });
  });

  it("counts extra sites only while the add-on gives access", () => {
    const at = (addon) => summarizeSlots({ plan: "pro", registry: null, addon, now: NOW }).extraSites;
    expect(at({ ...activeAddon(2), status: "approval_pending" })).toBe(0);
    expect(at({ ...activeAddon(2), status: "suspended" })).toBe(0);
    expect(at({ ...activeAddon(2), status: "expired" })).toBe(0);
    expect(at({ ...activeAddon(2), status: "cancelled", current_period_end: iso(NOW + 5 * DAY) })).toBe(2);
    expect(at({ ...activeAddon(2), status: "cancelled", current_period_end: iso(NOW - DAY) })).toBe(0);
    expect(at({ ...activeAddon(2), status: "payment_failed", payment_failed_at: iso(NOW - 2 * DAY) })).toBe(2);
    expect(at({ ...activeAddon(2), status: "payment_failed", payment_failed_at: iso(NOW - 20 * DAY) })).toBe(0);
  });

  it("keeps a removed site's slot locked for 30 days", () => {
    const registry = {
      sites: sites("a.example"),
      removed: [
        { domain: "b.example", removedAt: iso(NOW - 29 * DAY) },
        { domain: "c.example", removedAt: iso(NOW - 31 * DAY) },
      ],
    };
    const slots = summarizeSlots({ plan: "pro", registry, addon: null, now: NOW });
    expect(slots).toMatchObject({ used: 2, available: 1 });
    expect(slots.locked).toEqual([{ domain: "b.example", removedAt: iso(NOW - 29 * DAY), unlocksAt: iso(NOW + DAY) }]);
  });

  it("reports an account already over its limit without dropping sites", () => {
    const slots = summarizeSlots({ plan: "free", registry: { sites: sites("a.example", "b.example", "c.example") }, addon: null, now: NOW });
    expect(slots).toMatchObject({ used: 3, limit: 1, available: 0, overLimit: true });
    expect(slots.sites).toHaveLength(3);
  });
});

describe("planClaim", () => {
  const claim = (plan, registry, domain, addon = null, options) =>
    planClaim(registry, domain, summarizeSlots({ plan, registry, addon, now: NOW }), { now: NOW, ...options });

  it("passes a site that already holds a slot, even over the limit", () => {
    expect(claim("free", { sites: sites("a.example", "b.example") }, "b.example")).toEqual({ action: "already" });
  });

  it("adds a new site while a slot is free", () => {
    const out = claim("pro", { sites: sites("a.example"), removed: [] }, "b.example");
    expect(out.action).toBe("add");
    expect(out.registry.sites.map((s) => s.domain)).toEqual(["a.example", "b.example"]);
  });

  it("refuses a new site when every slot is used", () => {
    expect(claim("free", { sites: sites("a.example") }, "b.example")).toEqual({ action: "refuse", reason: "limit" });
  });

  it("lets an extra site make room", () => {
    expect(claim("pro", { sites: sites("a.example", "b.example", "c.example") }, "d.example", activeAddon(1)).action).toBe("add");
  });

  it("refuses a new site while a removal still locks the last slot", () => {
    const registry = { sites: sites("a.example", "b.example"), removed: [{ domain: "c.example", removedAt: iso(NOW - DAY) }] };
    expect(claim("pro", registry, "d.example")).toEqual({ action: "refuse", reason: "limit" });
  });

  it("gives a site removed within the lock its own slot back", () => {
    const registry = { sites: sites("a.example", "b.example"), removed: [{ domain: "c.example", removedAt: iso(NOW - DAY) }] };
    const out = claim("pro", registry, "c.example");
    expect(out.action).toBe("add");
    expect(out.registry.removed).toEqual([]);
  });

  it("won't re-add a removed site when allowRemoved is off (scheduled monitoring)", () => {
    const registry = { sites: [], removed: [{ domain: "c.example", removedAt: iso(NOW - DAY) }] };
    expect(claim("pro", registry, "c.example", null, { allowRemoved: false })).toEqual({ action: "refuse", reason: "removed" });
  });
});

describe("planRemoval", () => {
  it("moves the site to removed with the removal time", () => {
    const next = planRemoval({ sites: sites("a.example", "b.example"), removed: [] }, "a.example", NOW);
    expect(next.sites.map((s) => s.domain)).toEqual(["b.example"]);
    expect(next.removed).toEqual([{ domain: "a.example", removedAt: iso(NOW) }]);
  });

  it("drops removals whose lock has ended", () => {
    const next = planRemoval({ sites: sites("a.example"), removed: [{ domain: "old.example", removedAt: iso(NOW - 40 * DAY) }] }, "a.example", NOW);
    expect(next.removed.map((r) => r.domain)).toEqual(["a.example"]);
  });

  it("returns null for a site that isn't active", () => {
    expect(planRemoval({ sites: sites("a.example") }, "z.example", NOW)).toBeNull();
  });
});

describe("domainsFromAnalyses", () => {
  it("lists each audited site once, oldest first, skipping in-app screens", () => {
    const out = domainsFromAnalyses([
      { url: "https://b.example/pricing", createdAt: iso(NOW - DAY) },
      { url: "https://www.a.example/", createdAt: iso(NOW - 3 * DAY) },
      { url: "https://b.example/", createdAt: { toMillis: () => NOW - 2 * DAY } },
      { url: "In-app screen", createdAt: iso(NOW) },
    ]);
    expect(out).toEqual([
      { domain: "a.example", addedAt: iso(NOW - 3 * DAY) },
      { domain: "b.example", addedAt: iso(NOW - 2 * DAY) },
    ]);
  });
});

describe("siteLimitError", () => {
  it("offers Free an upgrade, not extra sites", () => {
    const body = siteLimitError("b.example", summarizeSlots({ plan: "free", registry: { sites: sites("a.example") }, addon: null, now: NOW }));
    expect(body).toMatchObject({ code: "site_limit_reached", domain: "b.example", plan: "free", canBuyExtraSites: false, canUpgrade: true });
    expect(body.error).toMatch(/Upgrade to Pro/);
  });

  it("offers Agency an extra site", () => {
    const body = siteLimitError("k.example", summarizeSlots({ plan: "agency", registry: null, addon: null, now: NOW }));
    expect(body).toMatchObject({ canBuyExtraSites: true, canUpgrade: false, extraSitePrice: 29 });
    expect(body.error).toMatch(/\$29\/mo/);
  });
});

describe("createSiteRegistry (Firestore)", () => {
  let registry;
  let clock;
  beforeEach(() => {
    docs.clear();
    clock = NOW;
    registry = createSiteRegistry({ db: {}, signIn: async () => {}, clock: () => clock });
  });

  it("seeds a new registry from the account's past audits, once", async () => {
    docs.set("analyses/1", { userId: "u1", url: "https://a.example/", createdAt: iso(NOW - 5 * DAY) });
    docs.set("analyses/2", { userId: "u1", url: "https://b.example/", createdAt: iso(NOW - 4 * DAY) });
    docs.set("analyses/3", { userId: "someone-else", url: "https://c.example/" });

    const seeded = await registry.load("u1");
    expect(seeded.sites.map((s) => s.domain)).toEqual(["a.example", "b.example"]);
    expect(seeded.seededAt).toBe(iso(NOW));

    docs.set("analyses/4", { userId: "u1", url: "https://d.example/" });
    expect((await registry.load("u1")).sites).toHaveLength(2);
  });

  it("keeps every past site of an account over its limit, and refuses new ones", async () => {
    docs.set("analyses/1", { userId: "u1", url: "https://a.example/" });
    docs.set("analyses/2", { userId: "u1", url: "https://b.example/" });

    expect(await registry.claim("u1", "a.example", "free")).toMatchObject({ ok: true, added: false });
    expect(await registry.claim("u1", "b.example", "free")).toMatchObject({ ok: true, added: false });
    const refused = await registry.claim("u1", "c.example", "free");
    expect(refused).toMatchObject({ ok: false, reason: "limit" });
    expect(refused.slots).toMatchObject({ used: 2, limit: 1 });
  });

  it("registers a new site at its first audit, and counts extra sites from extraSites/{uid}", async () => {
    docs.set("siteRegistry/u1", { userId: "u1", sites: sites("a.example", "b.example", "c.example"), removed: [] });
    expect(await registry.claim("u1", "d.example", "pro")).toMatchObject({ ok: false, reason: "limit" });

    docs.set("extraSites/u1", activeAddon(1));
    const ok = await registry.claim("u1", "d.example", "pro");
    expect(ok).toMatchObject({ ok: true, added: true, addedAt: iso(NOW) });
    expect(docs.get("siteRegistry/u1").sites.map((s) => s.domain)).toContain("d.example");
  });

  it("release undoes only the claim it was given", async () => {
    docs.set("siteRegistry/u1", { userId: "u1", sites: [], removed: [] });
    const { addedAt } = await registry.claim("u1", "a.example", "pro");
    await registry.release("u1", "a.example", "2000-01-01T00:00:00.000Z");
    expect(docs.get("siteRegistry/u1").sites).toHaveLength(1);
    await registry.release("u1", "a.example", addedAt);
    expect(docs.get("siteRegistry/u1").sites).toHaveLength(0);
  });

  it("remove locks the slot for 30 days and switches the site's monitoring off", async () => {
    docs.set("siteRegistry/u1", { userId: "u1", sites: sites("a.example", "b.example", "c.example"), removed: [] });
    docs.set("siteSettings/u1_a.example", { userId: "u1", domain: "a.example", monitoringEnabled: true });

    expect(await registry.remove("u1", "a.example")).toEqual({ removed: true });
    expect(docs.get("siteSettings/u1_a.example").monitoringEnabled).toBe(false);
    expect(await registry.remove("u1", "a.example")).toEqual({ removed: false });

    // The freed slot can't go to another site until the lock ends...
    expect(await registry.claim("u1", "new.example", "pro")).toMatchObject({ ok: false, reason: "limit" });
    clock = NOW + 30 * DAY;
    expect(await registry.claim("u1", "new.example", "pro")).toMatchObject({ ok: true, added: true });
  });

  it("summary combines the registry, slots and add-on", async () => {
    docs.set("siteRegistry/u1", { userId: "u1", sites: sites("a.example"), removed: [] });
    docs.set("extraSites/u1", { ...activeAddon(2), current_period_end: iso(NOW + 10 * DAY) });
    const summary = await registry.summary("u1", "agency");
    expect(summary).toMatchObject({ limit: 12, used: 1, available: 11, extraSites: 2 });
    expect(summary.addon).toMatchObject({ status: "active", quantity: 2, active_quantity: 2 });
  });
});
