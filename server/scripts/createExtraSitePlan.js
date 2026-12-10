#!/usr/bin/env node
// Creates the PayPal billing plan behind the "Extra sites" add-on: $29/mo per
// site, quantity-supported (the customer picks how many sites; PayPal bills
// quantity x $29). Prints the plan ID to put in PAYPAL_PLAN_ID_EXTRA_SITE.
//
// Run it once per PayPal environment, with that environment's credentials:
//   PAYPAL_ENV=sandbox node server/scripts/createExtraSitePlan.js
//   node server/scripts/createExtraSitePlan.js --product PROD-XXXX
//
// --product reuses an existing PayPal catalog product (e.g. the one your
// Pro/Agency plans belong to); without it a "GenuineCRO Extra sites" product
// is created first. Reads PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET / PAYPAL_ENV
// from the environment or .env. Nothing in the app changes until you set the
// env var and restart.
import { pathToFileURL } from "url";
import { EXTRA_SITE_PRICE_USD } from "../config/limits.js";

export function paypalBase(env = process.env) {
  return env.PAYPAL_ENV === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
}

export const PRODUCT_BODY = {
  name: "GenuineCRO Extra sites",
  description: "Extra client sites on a GenuineCRO Pro or Agency plan",
  type: "SERVICE",
  category: "SOFTWARE",
};

export function buildPlanBody(productId) {
  return {
    product_id: productId,
    name: "Extra sites",
    description: `$${EXTRA_SITE_PRICE_USD}/mo per extra site on GenuineCRO Pro or Agency`,
    status: "ACTIVE",
    // The customer chooses how many extra sites; PayPal bills quantity x price.
    quantity_supported: true,
    billing_cycles: [
      {
        frequency: { interval_unit: "MONTH", interval_count: 1 },
        tenure_type: "REGULAR",
        sequence: 1,
        total_cycles: 0, // renews until cancelled
        pricing_scheme: { fixed_price: { value: EXTRA_SITE_PRICE_USD.toFixed(2), currency_code: "USD" } },
      },
    ],
    payment_preferences: {
      auto_bill_outstanding: true,
      setup_fee_failure_action: "CANCEL",
      // One retry after a failed renewal, then BILLING.SUBSCRIPTION.SUSPENDED.
      // Match whatever your Pro/Agency plans use.
      payment_failure_threshold: 2,
    },
  };
}

async function call(base, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`PayPal ${path} failed [${res.status}]: ${JSON.stringify(data)}`);
  return data;
}

export async function createExtraSitePlan({ env = process.env, productId = null } = {}) {
  const { PAYPAL_CLIENT_ID: id, PAYPAL_CLIENT_SECRET: secret } = env;
  if (!id || !secret) throw new Error("Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET first.");
  const base = paypalBase(env);

  const auth = await fetch(`${base}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!auth.ok) throw new Error(`PayPal auth failed [${auth.status}]`);
  const { access_token: token } = await auth.json();

  const product = productId ?? (await call(base, "/v1/catalogs/products", token, PRODUCT_BODY)).id;
  const plan = await call(base, "/v1/billing/plans", token, buildPlanBody(product));
  return { productId: product, planId: plan.id };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await import("dotenv/config");
  const flag = process.argv.indexOf("--product");
  const productId = flag > -1 ? process.argv[flag + 1] : null;
  createExtraSitePlan({ productId })
    .then(({ productId: product, planId }) => {
      console.log(`Created in ${process.env.PAYPAL_ENV === "sandbox" ? "SANDBOX" : "LIVE"} PayPal:`);
      console.log(`  product: ${product}`);
      console.log(`  plan:    ${planId}`);
      console.log(`\nSet PAYPAL_PLAN_ID_EXTRA_SITE=${planId} and restart the app.`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
