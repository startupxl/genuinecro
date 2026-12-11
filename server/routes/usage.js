import express from "express";
import { getPlanForUid } from "../middleware/auth.js";
import { readUsage as defaultReadUsage } from "../middleware/quota.js";
import { PLAN_AUDIT_LIMITS, AUDIT_COSTS } from "../config/limits.js";

// GET /api/usage: the audit allowance as the server counts it (usage/{uid}),
// so the app shows exactly what is enforced. Mounted behind requireAuth.
export function createUsageRouter({ getPlan = getPlanForUid, readUsage = defaultReadUsage } = {}) {
  const router = express.Router();
  router.get("/", async (req, res) => {
    try {
      const plan = await getPlan(req.user.uid);
      const limit = PLAN_AUDIT_LIMITS[plan] ?? PLAN_AUDIT_LIMITS.free;
      const usage = await readUsage(req.user.uid, limit);
      res.json({ success: true, plan, ...usage, costs: AUDIT_COSTS });
    } catch (err) {
      console.error("Usage lookup failed:", err);
      res.status(503).json({ success: false, error: "Couldn't load your usage. Try again shortly." });
    }
  });
  return router;
}

export default createUsageRouter();
