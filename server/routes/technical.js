import express from "express";
import { technicalAudit, AuditError } from "../lib/technicalAudit.js";
import { reportServerError } from "../lib/errorTracking.js";

const router = express.Router();

router.post("/audit", async (req, res) => {
  try {
    const data = await technicalAudit(req.body?.url);
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuditError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error("Technical audit error:", error);
    reportServerError(error, req);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Technical audit failed" });
  }
});

export default router;
