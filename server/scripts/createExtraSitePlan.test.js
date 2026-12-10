import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildPlanBody, createExtraSitePlan } from "./createExtraSitePlan.js";

const fetchMock = vi.fn();
global.fetch = fetchMock;
const json = (body) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => fetchMock.mockReset());

describe("createExtraSitePlan", () => {
  it("builds a $29/mo monthly plan that supports quantity", () => {
    const body = buildPlanBody("PROD-1");
    expect(body).toMatchObject({ product_id: "PROD-1", quantity_supported: true, status: "ACTIVE" });
    expect(body.billing_cycles[0]).toMatchObject({
      frequency: { interval_unit: "MONTH", interval_count: 1 },
      total_cycles: 0,
      pricing_scheme: { fixed_price: { value: "29.00", currency_code: "USD" } },
    });
  });

  it("creates a product, then the plan, in the sandbox when PAYPAL_ENV=sandbox", async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: "t" })).mockResolvedValueOnce(json({ id: "PROD-NEW" })).mockResolvedValueOnce(json({ id: "P-EXTRA" }));
    const out = await createExtraSitePlan({ env: { PAYPAL_CLIENT_ID: "id", PAYPAL_CLIENT_SECRET: "s", PAYPAL_ENV: "sandbox" } });
    expect(out).toEqual({ productId: "PROD-NEW", planId: "P-EXTRA" });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://api-m.sandbox.paypal.com/v1/oauth2/token",
      "https://api-m.sandbox.paypal.com/v1/catalogs/products",
      "https://api-m.sandbox.paypal.com/v1/billing/plans",
    ]);
  });

  it("reuses an existing product", async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: "t" })).mockResolvedValueOnce(json({ id: "P-EXTRA" }));
    const out = await createExtraSitePlan({ env: { PAYPAL_CLIENT_ID: "id", PAYPAL_CLIENT_SECRET: "s" }, productId: "PROD-OLD" });
    expect(out.planId).toBe("P-EXTRA");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).product_id).toBe("PROD-OLD");
  });

  it("needs credentials", async () => {
    await expect(createExtraSitePlan({ env: {} })).rejects.toThrow(/PAYPAL_CLIENT_ID/);
  });
});
