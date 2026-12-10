import { collection, doc, getDoc, getDocs, query, where, runTransaction, updateDoc } from "firebase/firestore";
import { serverDb, ensureServerSignedIn } from "../firebaseServerAuth.js";
import { PLAN_SITE_LIMITS, EXTRA_SITE_PLANS, EXTRA_SITE_PRICE_USD, SITE_REMOVAL_LOCK_MS } from "../config/limits.js";
import { EXTRA_SITES_COLLECTION, activeExtraSites, describeExtraSites } from "./extraSites.js";

// Which sites (domains) an account audits, and how many it may.
//
// siteRegistry/{uid}, written only by the server user:
//   userId
//   sites     [{ domain, addedAt }]     sites holding a slot
//   removed   [{ domain, removedAt }]   sites removed in the app; each keeps its
//                                       slot locked for SITE_REMOVAL_LOCK_MS
//   seededAt  when the doc was built from the account's past audits
//   updatedAt
//
// Slots = the plan's included sites + active extra sites (Pro and up only).
// A site takes a slot at its first audit and keeps it; removing it frees the
// slot only after the lock, so slots can't be rotated between clients. Re-adding
// a site removed within the lock takes back its own locked slot.
//
// Accounts that already audited more sites than their plan allows keep all of
// them; they just can't add another until they are under the limit.

export const SITE_REGISTRY_COLLECTION = "siteRegistry";
const MAX_REMOVED_KEPT = 200;

function toMs(value) {
  if (value == null) return NaN;
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  return Date.parse(value);
}

// The site a URL belongs to: its host, lowercased, without "www.". Same as
// getDomain in src/lib/dashboardMetrics.ts and domainOf in monitoringJob.js.
export function siteDomain(url) {
  if (typeof url !== "string" || !url.trim()) return null;
  const raw = url.trim();
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    return host.includes(".") || host === "localhost" ? host : null;
  } catch {
    return null;
  }
}

export function includedSites(plan) {
  return PLAN_SITE_LIMITS[plan] ?? PLAN_SITE_LIMITS.free;
}

export function canUseExtraSites(plan) {
  return EXTRA_SITE_PLANS.includes(plan);
}

// Removals still inside their lock, newest first.
export function lockedRemovals(registry, now = Date.now()) {
  const active = new Set((registry?.sites ?? []).map((s) => s.domain));
  return (registry?.removed ?? [])
    .filter((r) => {
      const at = toMs(r.removedAt);
      return !active.has(r.domain) && !Number.isNaN(at) && now - at < SITE_REMOVAL_LOCK_MS;
    })
    .map((r) => ({ domain: r.domain, removedAt: r.removedAt, unlocksAt: new Date(toMs(r.removedAt) + SITE_REMOVAL_LOCK_MS).toISOString() }))
    .sort((a, b) => toMs(b.removedAt) - toMs(a.removedAt));
}

// The slot maths. `addon` is extraSites/{uid} (or null).
export function summarizeSlots({ plan, registry, addon, now = Date.now() }) {
  const included = includedSites(plan);
  const purchased = activeExtraSites(addon, now);
  const extraSites = canUseExtraSites(plan) ? purchased : 0;
  const sites = [...(registry?.sites ?? [])].sort((a, b) => toMs(a.addedAt) - toMs(b.addedAt));
  const locked = lockedRemovals(registry, now);
  const limit = included + extraSites;
  const used = sites.length + locked.length;
  return {
    plan,
    included,
    extraSites,
    extraSitesPurchased: purchased,
    limit,
    used,
    available: Math.max(0, limit - used),
    overLimit: used > limit,
    sites,
    locked,
  };
}

// Decides what registering `domain` does. Pure; the caller writes `registry`.
//   { action: "already" }                       holds a slot already
//   { action: "add", registry }                 takes a free slot (or its own locked one back)
//   { action: "refuse", reason: "limit" }       no free slot
//   { action: "refuse", reason: "removed" }     removed in the app, and allowRemoved is false
export function planClaim(registry, domain, slots, { now = Date.now(), allowRemoved = true } = {}) {
  const sites = registry?.sites ?? [];
  if (sites.some((s) => s.domain === domain)) return { action: "already" };
  const removed = registry?.removed ?? [];
  const wasRemoved = removed.some((r) => r.domain === domain);
  if (wasRemoved && !allowRemoved) return { action: "refuse", reason: "removed" };
  const ownLock = slots.locked.some((l) => l.domain === domain);
  if (!ownLock && slots.available < 1) return { action: "refuse", reason: "limit" };
  return {
    action: "add",
    registry: {
      ...registry,
      sites: [...sites, { domain, addedAt: new Date(now).toISOString() }],
      removed: removed.filter((r) => r.domain !== domain),
      updatedAt: new Date(now).toISOString(),
    },
  };
}

// Removes `domain` from the active sites and starts its lock. Null if it isn't active.
export function planRemoval(registry, domain, now = Date.now()) {
  const sites = registry?.sites ?? [];
  if (!sites.some((s) => s.domain === domain)) return null;
  const at = new Date(now).toISOString();
  // Drop removals whose lock ended long ago, so the doc can't grow without bound.
  const removed = (registry?.removed ?? [])
    .filter((r) => r.domain !== domain && now - toMs(r.removedAt) < SITE_REMOVAL_LOCK_MS)
    .slice(-MAX_REMOVED_KEPT);
  return {
    ...registry,
    sites: sites.filter((s) => s.domain !== domain),
    removed: [...removed, { domain, removedAt: at }],
    updatedAt: at,
  };
}

// The sites in an account's past audits, each with its first audit time.
export function domainsFromAnalyses(analyses) {
  const first = new Map();
  for (const a of analyses) {
    const domain = siteDomain(a?.url);
    if (!domain) continue;
    const at = toMs(a.createdAt);
    const prev = first.get(domain);
    if (prev === undefined || (!Number.isNaN(at) && (Number.isNaN(prev) || at < prev))) first.set(domain, at);
  }
  return [...first.entries()]
    .sort((a, b) => (Number.isNaN(a[1]) ? Infinity : a[1]) - (Number.isNaN(b[1]) ? Infinity : b[1]))
    .map(([domain, at]) => ({ domain, addedAt: Number.isNaN(at) ? null : new Date(at).toISOString() }));
}

// The registry error the API returns when an audit would need another site.
export function siteLimitError(domain, slots) {
  const extrasAllowed = canUseExtraSites(slots.plan);
  const planLabel = slots.plan.charAt(0).toUpperCase() + slots.plan.slice(1);
  const count = `${slots.limit} ${slots.limit === 1 ? "site" : "sites"}`;
  const next = extrasAllowed
    ? `Add an extra site for $${EXTRA_SITE_PRICE_USD}/mo, or remove a site you no longer audit.`
    : "Upgrade to Pro to audit more sites, or remove the site you have.";
  return {
    success: false,
    code: "site_limit_reached",
    error: `${domain} would be a new site, and your ${planLabel} plan's ${count} ${slots.limit === 1 ? "is" : "are"} in use. ${next}`,
    domain,
    plan: slots.plan,
    sites: { used: slots.used, limit: slots.limit, included: slots.included, extraSites: slots.extraSites, locked: slots.locked.length },
    canBuyExtraSites: extrasAllowed,
    canUpgrade: slots.plan === "free" || slots.plan === "pro",
    extraSitePrice: EXTRA_SITE_PRICE_USD,
  };
}

export function createSiteRegistry({ db = serverDb, signIn = ensureServerSignedIn, clock = Date.now } = {}) {
  const registryRef = (uid) => doc(db, SITE_REGISTRY_COLLECTION, uid);
  const addonRef = (uid) => doc(db, EXTRA_SITES_COLLECTION, uid);

  // The account's registry, built from its past audits the first time.
  async function load(uid) {
    await signIn();
    const ref = registryRef(uid);
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data();

    const past = await getDocs(query(collection(db, "analyses"), where("userId", "==", uid)));
    const sites = domainsFromAnalyses(past.docs.map((d) => d.data()));
    const now = new Date(clock()).toISOString();
    return runTransaction(db, async (tx) => {
      const again = await tx.get(ref);
      if (again.exists()) return again.data();
      const seeded = {
        userId: uid,
        sites: sites.map((s) => ({ domain: s.domain, addedAt: s.addedAt ?? now })),
        removed: [],
        seededAt: now,
        updatedAt: now,
      };
      tx.set(ref, seeded);
      return seeded;
    });
  }

  async function getAddon(uid) {
    const snap = await getDoc(addonRef(uid));
    return snap.exists() ? snap.data() : null;
  }

  return {
    load,

    async summary(uid, plan) {
      const registry = await load(uid);
      const addon = await getAddon(uid);
      const now = clock();
      return { ...summarizeSlots({ plan, registry, addon, now }), addon: describeExtraSites(addon, now) };
    },

    // Registers `domain` for an audit if it has (or can take) a slot.
    // Resolves { ok, added, addedAt, reason, slots }.
    async claim(uid, domain, plan, { allowRemoved = true } = {}) {
      await load(uid);
      const ref = registryRef(uid);
      return runTransaction(db, async (tx) => {
        const regSnap = await tx.get(ref);
        const addonSnap = await tx.get(addonRef(uid));
        const registry = regSnap.exists() ? regSnap.data() : { userId: uid, sites: [], removed: [] };
        const addon = addonSnap.exists() ? addonSnap.data() : null;
        const now = clock();
        const slots = summarizeSlots({ plan, registry, addon, now });
        const decision = planClaim(registry, domain, slots, { now, allowRemoved });
        if (decision.action === "already") return { ok: true, added: false, slots };
        if (decision.action === "refuse") return { ok: false, added: false, reason: decision.reason, slots };
        tx.set(ref, { ...decision.registry, userId: uid });
        const addedAt = decision.registry.sites.at(-1).addedAt;
        return { ok: true, added: true, addedAt, slots: summarizeSlots({ plan, registry: decision.registry, addon, now }) };
      });
    },

    // Undoes a claim whose audit failed, so a typo'd or unreachable URL doesn't
    // take a slot. Only removes the entry this claim added.
    async release(uid, domain, addedAt) {
      await signIn();
      const ref = registryRef(uid);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const registry = snap.data();
        const sites = registry.sites ?? [];
        if (!sites.some((s) => s.domain === domain && s.addedAt === addedAt)) return;
        tx.set(ref, { ...registry, sites: sites.filter((s) => !(s.domain === domain && s.addedAt === addedAt)), updatedAt: new Date(clock()).toISOString() });
      });
    },

    // Removes a site in the app: its slot stays locked for SITE_REMOVAL_LOCK_MS
    // and its scheduled monitoring stops. Its audit history stays.
    // Resolves { removed: boolean }.
    async remove(uid, domain) {
      await load(uid);
      const ref = registryRef(uid);
      const removed = await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const next = planRemoval(snap.exists() ? snap.data() : null, domain, clock());
        if (!next) return false;
        tx.set(ref, { ...next, userId: uid });
        return true;
      });
      if (removed) {
        try {
          const settingsRef = doc(db, "siteSettings", `${uid}_${domain}`);
          const settings = await getDoc(settingsRef);
          if (settings.exists() && settings.data().monitoringEnabled) await updateDoc(settingsRef, { monitoringEnabled: false });
        } catch (err) {
          // The monitoring job also skips removed sites, so this only tidies the toggle.
          console.error(`Could not switch off monitoring for removed site ${domain}:`, err);
        }
      }
      return { removed };
    },
  };
}

export const siteRegistry = createSiteRegistry();
