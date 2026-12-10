import express from "express";
import { getPlanForUid } from "../middleware/auth.js";
import { siteRegistry as defaultRegistry, siteDomain } from "../lib/siteRegistry.js";
import { EXTRA_SITE_PRICE_USD, MAX_EXTRA_SITES, SITE_REMOVAL_LOCK_MS } from "../config/limits.js";
import { extraSitePlanId } from "../lib/extraSites.js";

// The account's sites: GET lists them with the slot maths, DELETE /:domain
// removes one. Mounted behind requireAuth (server/app.js).
export function createSitesRouter({ registry = defaultRegistry, getPlan = getPlanForUid } = {}) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    try {
      const plan = await getPlan(req.user.uid);
      const summary = await registry.summary(req.user.uid, plan);
      res.json({
        success: true,
        ...summary,
        extraSitePrice: EXTRA_SITE_PRICE_USD,
        maxExtraSites: MAX_EXTRA_SITES,
        lockDays: Math.round(SITE_REMOVAL_LOCK_MS / 86_400_000),
        extraSitesAvailable: Boolean(extraSitePlanId()),
      });
    } catch (err) {
      console.error("Sites lookup failed:", err);
      res.status(503).json({ success: false, error: "Couldn't load your sites. Try again shortly." });
    }
  });

  router.delete("/:domain", async (req, res) => {
    const domain = siteDomain(req.params.domain);
    if (!domain) return res.status(400).json({ success: false, error: "That isn't a site address." });
    try {
      const { removed } = await registry.remove(req.user.uid, domain);
      if (!removed) return res.status(404).json({ success: false, error: `${domain} isn't one of your sites.` });
      const unlocksAt = new Date(Date.now() + SITE_REMOVAL_LOCK_MS).toISOString();
      res.json({ success: true, domain, unlocksAt });
    } catch (err) {
      console.error("Site removal failed:", err);
      res.status(503).json({ success: false, error: "Couldn't remove the site. Try again shortly." });
    }
  });

  return router;
}

export default createSitesRouter();
