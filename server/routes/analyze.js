import express from "express";
import { analyzePage, AuditError } from "../lib/pageAudit.js";

const router = express.Router();

router.post("/analyze-url", async (req, res) => {
  try {
    const { url, analysisType = "homepage", device = "desktop", siteType } = req.body;
    const data = await analyzePage({ url, analysisType, device, siteType });
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuditError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error("Analysis error:", error);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Analysis failed" });
  }
});

export default router;
