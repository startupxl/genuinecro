import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PLAN_SITE_LIMITS, EXTRA_SITE_PRICE_USD, SITE_REMOVAL_LOCK_MS, AUDIT_COSTS } from "../../server/config/limits.js";

// The server enforces PLAN_SITE_LIMITS, the $29 extra-site price and the
// 30-day lock on removed sites. The pages that tell people about them must
// say the same thing. (planCopy.test.ts does the same for audit limits.)
const read = (file: string) => readFileSync(path.resolve(__dirname, "..", file), "utf8");
const pages = {
  subscription: read("pages/Subscription.tsx"),
  helpCenter: read("pages/HelpCenter.tsx"),
  terms: read("pages/TermsConditions.tsx"),
};
const lockDays = SITE_REMOVAL_LOCK_MS / 86_400_000;

describe("site limits in user-facing copy", () => {
  it("plan cards state each plan's sites and the extra-site price", () => {
    expect(PLAN_SITE_LIMITS).toMatchObject({ free: 1, pro: 3, agency: 10 });
    expect(pages.subscription).toContain(`"${PLAN_SITE_LIMITS.free} site"`);
    expect(pages.subscription).toContain(`"${PLAN_SITE_LIMITS.pro} sites included"`);
    expect(pages.subscription).toContain(`"${PLAN_SITE_LIMITS.agency} client sites included"`);
    expect(pages.subscription).toContain(`+$${EXTRA_SITE_PRICE_USD}/mo per extra site`);
    expect(pages.subscription).toContain(`$${EXTRA_SITE_PRICE_USD}/mo per additional site beyond ${PLAN_SITE_LIMITS.agency}`);
  });

  it("the Help Center explains the limits, extra sites and the removal lock", () => {
    expect(pages.helpCenter).toContain(`Free includes ${PLAN_SITE_LIMITS.free} site, Pro ${PLAN_SITE_LIMITS.pro} and Agency ${PLAN_SITE_LIMITS.agency}`);
    expect(pages.helpCenter).toContain(`$${EXTRA_SITE_PRICE_USD}/mo`);
    expect(pages.helpCenter).toContain(`${lockDays} days`);
  });

  it("the Terms state the same limits and lock", () => {
    expect(pages.terms).toContain(`Free includes ${PLAN_SITE_LIMITS.free} site, Pro ${PLAN_SITE_LIMITS.pro} and Agency ${PLAN_SITE_LIMITS.agency}`);
    expect(pages.terms).toContain(`$${EXTRA_SITE_PRICE_USD}/mo`);
    expect(pages.terms).toContain(`${lockDays} days`);
  });
});

describe("audit costs in user-facing copy", () => {
  const comparison = AUDIT_COSTS.page + AUDIT_COSTS.competitor;
  it("the Help Center says what each kind of audit uses", () => {
    expect(pages.helpCenter).toContain("desktop + mobile uses 2");
    expect(pages.helpCenter).toContain(`A competitor comparison uses ${comparison}: ${AUDIT_COSTS.page} for your page and ${AUDIT_COSTS.competitor} for the competitor's`);
    expect(pages.helpCenter).toContain(`An App audit uses ${AUDIT_COSTS.appScreen} per screen`);
    expect(pages.helpCenter).toContain(`A message match check uses ${AUDIT_COSTS.messageMatch}`);
  });

  it("the Terms say what a comparison uses", () => {
    expect(pages.terms).toContain(`a competitor comparison uses ${comparison} audits and takes a site slot`);
  });
});
