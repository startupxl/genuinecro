// What each kind of audit takes from the plan's monthly allowance. The server
// enforces AUDIT_COSTS in server/config/limits.js; auditCosts.test.ts keeps
// these in step. One audit = one page or screen read and analysed.
export const AUDIT_COSTS = {
  page: 1,
  /** Desktop + mobile ("Compare") is two page audits. */
  desktopAndMobile: 2,
  /** The competitor's side of a comparison. */
  competitor: 2,
  appScreen: 1,
  messageMatch: 1,
} as const;

/** A Competitor comparison: your page plus the competitor's side. */
export const COMPARISON_AUDIT_COST = AUDIT_COSTS.page + AUDIT_COSTS.competitor;

export const audits = (n: number) => `${n} ${n === 1 ? "audit" : "audits"}`;
