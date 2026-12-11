// Central place for abuse limits. Windows in ms.
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const LIMITS = {
  // Anonymous visitors get one free scan client-side; the server backstops it.
  anonPerIpPerDay: Number(process.env.LIMIT_ANON_PER_IP_PER_DAY ?? 12),
  // Hard ceiling on ALL anonymous traffic combined — caps worst-case API spend.
  anonGlobalPerDay: Number(process.env.LIMIT_ANON_GLOBAL_PER_DAY ?? 400),
  // Signed-in analyze/technical calls, per user per day, by plan.
  userPerDay: {
    free: Number(process.env.LIMIT_FREE_PER_DAY ?? 12),
    pro: Number(process.env.LIMIT_PRO_PER_DAY ?? 80),
    agency: Number(process.env.LIMIT_AGENCY_PER_DAY ?? 200),
  },
  // Pro-gated AI routes (variants, workbench, funnels, app audit), per user per hour.
  aiPerUserPerHour: Number(process.env.LIMIT_AI_PER_USER_PER_HOUR ?? 60),
  // App Audit uploads are heavy (images), keep them tighter.
  appAuditPerUserPerHour: Number(process.env.LIMIT_APP_AUDIT_PER_USER_PER_HOUR ?? 30),
  HOUR,
  DAY,
};

// Audits included per plan per QUOTA_WINDOW_MS. Keep in sync with PLAN_LIMITS in
// src/hooks/useUsageTracking.ts (what the UI shows); THIS is what is enforced.
export const PLAN_AUDIT_LIMITS = { free: 3, pro: 250, agency: 800, enterprise: 800 };
export const QUOTA_WINDOW_MS = 30 * DAY;

export const MAX_JSON_BODY = "100kb";
// Fits an App audit flow: up to 8 downscaled frames as base64 (server caps decoded bytes at 20 MB).
export const MAX_APP_AUDIT_BODY = "24mb";
export const MAX_AUDIT_LINKS = 100;

// Sites (distinct domains) each plan may audit. A site takes a slot at its
// first audit (server/lib/siteRegistry.js). Enterprise is a custom deal: set
// SITE_LIMIT_ENTERPRISE for it (defaults to Agency's 10). Keep the copy in
// src/pages/Subscription.tsx in step (src/lib/siteLimitCopy.test.ts checks it).
export const PLAN_SITE_LIMITS = {
  free: 1,
  pro: 3,
  agency: 10,
  enterprise: Number(process.env.SITE_LIMIT_ENTERPRISE) > 0 ? Math.floor(Number(process.env.SITE_LIMIT_ENTERPRISE)) : 10,
};
// Plans that can buy, and use, the "Extra sites" add-on.
export const EXTRA_SITE_PLANS = ["pro", "agency", "enterprise"];
export const EXTRA_SITE_PRICE_USD = 29;
// Most extra sites one add-on subscription can carry (the PayPal quantity).
export const MAX_EXTRA_SITES = 100;
// A removed site's slot stays taken this long, so slots can't be rotated between clients.
export const SITE_REMOVAL_LOCK_MS = 30 * DAY;

// What each request takes from the plan's audit allowance (PLAN_AUDIT_LIMITS).
// One audit = one page or screen read and analysed by the AI. Keep in step
// with src/lib/auditCosts.ts (what the app tells people; auditCosts.test.ts checks).
export const AUDIT_COSTS = {
  page: 1, // one page audit, desktop or mobile ("Compare" desktop + mobile = 2)
  // The competitor's side of a Competitor comparison: a page read plus the
  // comparison itself, so a comparison uses page + competitor = 3.
  competitor: Number(process.env.COMPETITOR_AUDIT_COST) > 0 ? Math.floor(Number(process.env.COMPETITOR_AUDIT_COST)) : 2,
  appScreen: 1, // per screen, single or in a flow
  messageMatch: 1,
};
