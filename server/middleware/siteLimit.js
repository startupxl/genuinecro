import { getPlanForUid } from "./auth.js";
import { siteRegistry as defaultRegistry, siteDomain, siteLimitError } from "../lib/siteRegistry.js";

// Enforces each plan's site limit on an audit request (POST body { url }).
// Mounted after the per-user limiter (which sets req.plan) and BEFORE
// auditQuota, so an audit refused for its site never uses an audit.
//
// A new site is registered when the request starts; if the audit then fails
// (or the visitor never gets the answer) the registration is undone, so a
// typo'd URL doesn't take a slot.
//
// Every site an account reads takes a slot, a competitor's included (the
// comparison also costs more audits: AUDIT_COSTS.competitor).
//
// Like the audit quota, a registry outage fails OPEN (logged): a bookkeeping
// problem shouldn't stop audits; the daily limiter still caps spend.

export function siteLimit({ registry = defaultRegistry, getPlan = getPlanForUid } = {}) {
  return async (req, res, next) => {
    if (!req.user) return next(); // anonymous free scans are bounded per IP
    const domain = siteDomain(req.body?.url);
    if (!domain) return next(); // the route rejects a bad URL itself

    let plan = req.plan;
    try {
      plan = plan ?? (await getPlan(req.user.uid));
      req.plan = plan;
    } catch (err) {
      console.error("Site limit: plan lookup failed (allowing request):", err);
      return next();
    }

    let result;
    try {
      result = await registry.claim(req.user.uid, domain, plan);
    } catch (err) {
      console.error("Site limit check failed (allowing request):", err);
      return next();
    }
    if (!result.ok) return res.status(403).json(siteLimitError(domain, result.slots));

    if (result.added) {
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        registry.release(req.user.uid, domain, result.addedAt).catch((err) => console.error("Site release failed:", err));
      };
      res.on("finish", () => {
        if (res.statusCode >= 400) release();
      });
      res.on("close", () => {
        if (!res.writableEnded) release();
      });
    }
    next();
  };
}
