import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PLAN_AUDIT_LIMITS, QUOTA_WINDOW_MS } from "../../server/config/limits.js";

// The server enforces PLAN_AUDIT_LIMITS over a rolling QUOTA_WINDOW_MS. The
// pages that tell people about their limits must say the same thing.
const read = (file: string) => readFileSync(path.resolve(__dirname, "..", file), "utf8");
const pages = {
  helpCenter: read("pages/HelpCenter.tsx"),
  subscription: read("pages/Subscription.tsx"),
  authPage: read("components/AuthPage.tsx"),
  terms: read("pages/TermsConditions.tsx"),
};

describe("plan limits in user-facing copy", () => {
  it("uses a 30-day window", () => {
    expect(QUOTA_WINDOW_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("states the free allowance as audits every 30 days", () => {
    const free = `${PLAN_AUDIT_LIMITS.free} audits every 30 days`;
    expect(pages.helpCenter).toContain(free);
    expect(pages.authPage).toContain(free);
    expect(pages.subscription).toContain(`${PLAN_AUDIT_LIMITS.free} page audits every 30 days`);
  });

  it("states the paid allowances", () => {
    expect(pages.helpCenter).toContain(`${PLAN_AUDIT_LIMITS.pro} audits a month`);
    expect(pages.helpCenter).toContain(`${PLAN_AUDIT_LIMITS.agency} audits a month`);
    expect(pages.subscription).toContain(`${PLAN_AUDIT_LIMITS.pro} page audits / month`);
    expect(pages.subscription).toContain(`${PLAN_AUDIT_LIMITS.agency} page audits / month`);
  });

  it("never promises unlimited usage", () => {
    for (const [name, source] of Object.entries(pages)) {
      expect(source, name).not.toMatch(/unlimited/i);
    }
  });
});
