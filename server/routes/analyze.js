import express from "express";
import { analyzePage, AuditError } from "../lib/pageAudit.js";
import { deadlineFor } from "../lib/timeBudget.js";
import { reportServerError } from "../lib/errorTracking.js";

const router = express.Router();

router.post("/analyze-url", async (req, res) => {
  try {
    const { url, analysisType = "homepage", device = "desktop", siteType } = req.body;
    const data = await analyzePage({ url, analysisType, device, siteType, deadline: deadlineFor(req) });
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuditError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error("Analysis error:", error);
    reportServerError(error, req);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Analysis failed" });
  }
});

export default router;
