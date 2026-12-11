import { describe, it, expect } from "vitest";
import { AUDIT_COSTS as SERVER } from "../../server/config/limits.js";
import { AUDIT_COSTS, COMPARISON_AUDIT_COST } from "./auditCosts";

describe("audit costs shown in the app", () => {
  it("match what the server charges", () => {
    expect(AUDIT_COSTS.page).toBe(SERVER.page);
    expect(AUDIT_COSTS.desktopAndMobile).toBe(2 * SERVER.page);
    expect(AUDIT_COSTS.competitor).toBe(SERVER.competitor);
    expect(AUDIT_COSTS.appScreen).toBe(SERVER.appScreen);
    expect(AUDIT_COSTS.messageMatch).toBe(SERVER.messageMatch);
    expect(COMPARISON_AUDIT_COST).toBe(3);
  });
});
