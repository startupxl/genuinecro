import { doc, getDoc, runTransaction, updateDoc, increment } from "firebase/firestore";
import { serverDb, ensureServerSignedIn } from "../firebaseServerAuth.js";
import { PLAN_AUDIT_LIMITS, QUOTA_WINDOW_MS, AUDIT_COSTS } from "../config/limits.js";
import { getPlanForUid } from "./auth.js";

// Server-side enforcement of each plan's audit allowance. The UI already shows
// and checks this, but it counts documents the browser writes — a user who
// calls the API directly (or just doesn't write the record) would never hit it.
//
// One "audit" = one page or screen read and analysed by the AI. What each
// request costs is in AUDIT_COSTS (server/config/limits.js): a desktop or
// mobile page 1 (so desktop + mobile is 2), the competitor's side of a
// comparison 2, each App audit screen 1, a message match 1.
//
// Counter: usage/{uid} = { windowStart, count }, a 30-day window that starts at
// the first audit. A slot is reserved atomically BEFORE the work (so parallel
// requests can't all squeeze past the check) and refunded if the request fails.
//
// If the counter can't be read or written (Firestore outage, rules not yet
// deployed) this fails OPEN and logs, so a bookkeeping problem never takes the
// product down; the daily limiter still caps spend.

const PAID = new Set(["pro", "agency", "enterprise"]);

// `cost` is how many audits this request uses (an App audit flow costs 2).
export async function reserveSlot(uid, limit, now = Date.now(), cost = 1) {
  await ensureServerSignedIn();
  const ref = doc(serverDb, "usage", uid);
  const outcome = await runTransaction(serverDb, async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists() ? snap.data() : null;
    const started = data?.windowStart ? Date.parse(data.windowStart) : NaN;
    const fresh = Number.isNaN(started) || now - started >= QUOTA_WINDOW_MS;
    const windowStart = fresh ? new Date(now).toISOString() : data.windowStart;
    const count = fresh ? 0 : Number(data.count) || 0;

    if (count + cost > limit) {
      return { ok: false, resetsAt: new Date(Date.parse(windowStart) + QUOTA_WINDOW_MS).toISOString() };
    }
    tx.set(ref, { windowStart, count: count + cost, updatedAt: new Date(now).toISOString() });
    return { ok: true };
  });
  return { ...outcome, ref };
}

// Gives back a slot taken by reserveSlot when the audit didn't happen.
export function refundSlot(ref, cost = 1) {
  return updateDoc(ref, { count: increment(-cost) });
}

// The usage/{uid} counter as the app should show it: { used, limit, windowStart, resetsAt }.
export async function readUsage(uid, limit, now = Date.now()) {
  await ensureServerSignedIn();
  const snap = await getDoc(doc(serverDb, "usage", uid));
  const data = snap.exists() ? snap.data() : null;
  const started = data?.windowStart ? Date.parse(data.windowStart) : NaN;
  if (Number.isNaN(started) || now - started >= QUOTA_WINDOW_MS) {
    return { used: 0, limit, windowStart: null, resetsAt: null };
  }
  return {
    used: Math.max(0, Number(data.count) || 0),
    limit,
    windowStart: data.windowStart,
    resetsAt: new Date(started + QUOTA_WINDOW_MS).toISOString(),
  };
}

async function planFor(req) {
  if (req.plan) return req.plan;
  try {
    req.plan = await getPlanForUid(req.user.uid);
  } catch (err) {
    console.error("Audit quota: plan lookup failed (using Free):", err);
    req.plan = "free";
  }
  return req.plan;
}

// Reserves `cost` audits for this request and gives them back if it fails (or
// the visitor never gets the answer: the host's proxy dropped the connection at
// its 120s limit). Returns true to carry on; otherwise it has already answered 429.
export async function chargeAudits(req, res, cost, { what = null } = {}) {
  const plan = await planFor(req);
  const limit = PLAN_AUDIT_LIMITS[plan] ?? PLAN_AUDIT_LIMITS.free;
  let reservation;
  try {
    reservation = await reserveSlot(req.user.uid, limit, Date.now(), cost);
  } catch (err) {
    console.error("Audit quota check failed (allowing request):", err);
    return true;
  }

  if (!reservation.ok) {
    res.status(429).json({
      success: false,
      code: "quota_exceeded",
      error:
        cost > 1
          ? `${what ?? "This"} needs ${cost} audits, and your plan doesn't have that many left this period.`
          : `You've used all ${limit} audits included in your plan for this period.`,
      cost,
      resetsAt: reservation.resetsAt,
    });
    return false;
  }

  let refunded = false;
  const refund = () => {
    if (refunded) return;
    refunded = true;
    refundSlot(reservation.ref, cost).catch((err) => console.error("Quota refund failed:", err));
  };
  res.on("finish", () => {
    if (res.statusCode >= 400) refund();
  });
  res.on("close", () => {
    if (!res.writableEnded) refund();
  });
  return true;
}

// What a page request costs: the competitor's side of a comparison costs more
// than your own page (it's the extra a comparison adds).
export function pageAuditCost(body) {
  return body?.role === "competitor" ? AUDIT_COSTS.competitor : AUDIT_COSTS.page;
}

// `cost(req)` is how many audits the request uses (default: a page audit).
export function auditQuota({ cost = (req) => pageAuditCost(req.body), what } = {}) {
  return async (req, res, next) => {
    if (!req.user) return next(); // anonymous visitors are bounded by the per-IP limits

    if (req.body?.device === "mobile") {
      const plan = await planFor(req);
      if (!PAID.has(plan)) {
        return res.status(403).json({ success: false, code: "plan_required", error: "Mobile analysis requires the Pro plan." });
      }
    }

    if (await chargeAudits(req, res, cost(req), { what })) next();
  };
}
