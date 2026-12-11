import express from "express";
import crypto from "crypto";
import { runMonitoringBatch, monitoringConfig } from "../lib/monitoringJob.js";
import { runMergedAudit } from "../lib/mergedAudit.js";
import { sendMail, isMailConfigured } from "../lib/mailer.js";
import { getPlanForUid } from "../middleware/auth.js";
import { reserveSlot, refundSlot } from "../middleware/quota.js";
import { createMonitoringStore } from "../lib/monitoringStore.js";
import { reportServerError } from "../lib/errorTracking.js";
import { siteRegistry } from "../lib/siteRegistry.js";

// POST /api/monitoring/run — called by a Hostinger hPanel cron job, not by
// users. Authenticated by MONITORING_CRON_SECRET, sent as
// "Authorization: Bearer <secret>". Each call scans a small batch of the
// monitored sites that are due; see server/lib/monitoringJob.js.

const MIN_SECRET_LENGTH = 32;

function sameSecret(given, expected) {
  // Hash first so the comparison is constant-time whatever the lengths.
  const a = crypto.createHash("sha256").update(String(given)).digest();
  const b = crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

export function requireCronSecret(req, res, next) {
  const expected = process.env.MONITORING_CRON_SECRET;
  if (!expected || expected.length < MIN_SECRET_LENGTH) {
    return res.status(503).json({ success: false, error: "Scheduled monitoring is not configured." });
  }
  const header = req.headers.authorization ?? "";
  const given = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!given || !sameSecret(given, expected)) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
  next();
}

export function createMonitoringRouter({ createStore = createMonitoringStore, deps = {} } = {}) {
  const router = express.Router();
  let running = false;

  router.post("/run", requireCronSecret, async (req, res) => {
    // One batch at a time per process; overlapping calls from other processes
    // are kept apart by the per-site claim in Firestore.
    if (running) return res.status(409).json({ success: false, error: "A monitoring run is already in progress." });
    running = true;
    try {
      const store = createStore();
      const summary = await runMonitoringBatch(
        {
          store,
          getPlan: getPlanForUid,
          claimSite: (uid, domain, plan, options) => siteRegistry.claim(uid, domain, plan, options),
          reserveQuota: reserveSlot,
          refundQuota: refundSlot,
          runAudit: runMergedAudit,
          sendMail,
          isMailConfigured,
          ...deps,
        },
        monitoringConfig(),
      );
      res.json({ success: true, ...summary });
    } catch (err) {
      console.error("Monitoring run failed:", err);
      reportServerError(err, req);
      res.status(500).json({ success: false, error: "Monitoring run failed." });
    } finally {
      running = false;
    }
  });

  return router;
}

export default createMonitoringRouter();
