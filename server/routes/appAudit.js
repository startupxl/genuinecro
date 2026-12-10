import express from "express";
import { buildAppAuditPrompt } from "../lib/appAuditPrompt.js";
import { callOpenAIVision } from "../lib/openai.js";
import { sanitizeExpectedEffect } from "../lib/expectedEffect.js";
import { saveScreenshot, parseImageDataUrl, InvalidImageError } from "../lib/screenshotStorage.js";
import { runFlowAudit } from "../lib/flowAudit.js";
import { fetchFigmaFlow, FigmaError } from "../lib/figma.js";
import { reserveSlot, refundSlot } from "../middleware/quota.js";
import { PLAN_AUDIT_LIMITS } from "../config/limits.js";
import { reportServerError } from "../lib/errorTracking.js";

const router = express.Router();

router.post("/analyze", async (req, res) => {
  try {
    const { imageDataUrl, screenLabel, context } = req.body;

    if (!imageDataUrl || typeof imageDataUrl !== "string" || !imageDataUrl.startsWith("data:image/")) {
      return res.status(400).json({ success: false, error: "A screenshot image is required" });
    }

    // Validate the image BEFORE paying for a vision call on it.
    try {
      parseImageDataUrl(imageDataUrl);
    } catch (err) {
      if (err instanceof InvalidImageError) {
        return res.status(400).json({ success: false, error: err.message });
      }
      throw err;
    }

    const prompt = buildAppAuditPrompt(String(screenLabel || "").slice(0, 200), String(context || "").slice(0, 2000));
    const aiData = await callOpenAIVision(prompt, imageDataUrl);
    const screenshotUrl = saveScreenshot(imageDataUrl);

    const frictionPoints = (aiData.frictionPoints || []).map((fp, i) => ({
      id: `fp-${i + 1}`,
      category: fp.category || "ux-clarity",
      severity: fp.severity || "med",
      title: fp.title || "Issue detected",
      description: fp.description || "",
      selector: fp.location || "screenshot",
      fix: fp.fix || "",
      impactScore: fp.impactScore || 50,
      roiEstimate: sanitizeExpectedEffect(fp.roiEstimate),
      insightCluster: "",
      sourceCitation: null,
      screenshotUrl,
      abTest: { testName: "", hypothesis: "", control: "", variant: "", metric: "", duration: "", durationRationale: "" },
    }));

    const result = {
      url: screenLabel || "In-app screen",
      timestamp: new Date().toISOString(),
      device: "desktop",
      analysisType: "app-screen",
      screenshotUrl,
      conversionScore: aiData.conversionScore ?? 50,
      grade: aiData.grade || "Needs Optimization",
      topIssues: aiData.topIssues || [],
      insightSummary: {},
      frictionPoints,
      benchmark: {
        overallScore: aiData.conversionScore ?? 50,
        industryAvg: 55,
        topQuartile: 78,
        categoryScores: {},
      },
    };

    res.json({ success: true, data: result });
  } catch (error) {
    console.error("App audit error:", error);
    reportServerError(error, req);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "App audit failed" });
  }
});

// --- Flow mode -------------------------------------------------------------------

const MIN_FLOW_STEPS = 2;
const MAX_FLOW_STEPS = 8;
const MAX_FLOW_BYTES = 20 * 1024 * 1024;
// A flow makes up to 9 AI calls, so it costs 2 of the plan's monthly audits.
export const FLOW_AUDIT_COST = 2;
// Hostinger ends a request at 120s, counting the upload. The AI calls get
// whatever is left of this budget once the body has arrived (req.receivedAt is
// stamped in server/app.js before the body is read), and never less than 5s.
const FLOW_TIME_BUDGET_MS = 110_000;
const MIN_AI_TIMEOUT_MS = 5_000;

// Returns { flowName, context, steps } or { error }.
function validateFlow(body) {
  const flowName = typeof body?.flowName === "string" ? body.flowName.trim().slice(0, 200) : "";
  if (!flowName) return { error: "Give the flow a name" };
  const rawSteps = Array.isArray(body?.steps) ? body.steps : [];
  if (rawSteps.length < MIN_FLOW_STEPS || rawSteps.length > MAX_FLOW_STEPS) {
    return { error: `A flow needs ${MIN_FLOW_STEPS} to ${MAX_FLOW_STEPS} screens` };
  }

  let totalBytes = 0;
  const steps = [];
  for (const [i, raw] of rawSteps.entries()) {
    const label = (typeof raw?.label === "string" && raw.label.trim().slice(0, 120)) || `Screen ${i + 1}`;
    try {
      totalBytes += parseImageDataUrl(raw?.imageDataUrl).buffer.length;
    } catch (err) {
      if (err instanceof InvalidImageError) return { error: `${label}: ${err.message}` };
      throw err;
    }
    steps.push({ label, imageDataUrl: raw.imageDataUrl });
  }
  if (totalBytes > MAX_FLOW_BYTES) return { error: "The screens add up to more than 20 MB. Use smaller images." };

  const source = body?.source === "design" ? "design" : "live";
  return { flowName, context: typeof body?.context === "string" ? body.context.trim().slice(0, 2000) : "", steps, source };
}

router.post("/flow", async (req, res) => {
  try {
    const input = validateFlow(req.body);
    if (input.error) return res.status(400).json({ success: false, error: input.error });

    // Same counter and fail-open choice as /api/analyze (server/middleware/quota.js).
    const limit = PLAN_AUDIT_LIMITS[req.plan] ?? PLAN_AUDIT_LIMITS.free;
    let reservation = null;
    try {
      reservation = await reserveSlot(req.user.uid, limit, Date.now(), FLOW_AUDIT_COST);
    } catch (err) {
      console.error("Flow audit quota check failed (allowing request):", err);
    }
    if (reservation && !reservation.ok) {
      return res.status(429).json({
        success: false,
        code: "quota_exceeded",
        error: `A flow audit needs ${FLOW_AUDIT_COST} audits, and your plan doesn't have that many left this period.`,
        resetsAt: reservation.resetsAt,
      });
    }
    if (reservation) {
      let refunded = false;
      const refund = () => {
        if (refunded) return;
        refunded = true;
        refundSlot(reservation.ref, FLOW_AUDIT_COST).catch((err) => console.error("Quota refund failed:", err));
      };
      res.on("finish", () => {
        if (res.statusCode >= 400) refund();
      });
      // The connection closed before a response was sent (the host's cutoff,
      // or the user left): they never got a result, so they keep their audits.
      res.on("close", () => {
        if (!res.writableEnded) refund();
      });
    }

    const elapsed = Date.now() - (req.receivedAt ?? Date.now());
    const timeoutMs = Math.max(MIN_AI_TIMEOUT_MS, FLOW_TIME_BUDGET_MS - elapsed);
    const result = await runFlowAudit({ flowName: input.flowName, context: input.context, steps: input.steps, source: input.source, timeoutMs });
    if (res.writableEnded || res.destroyed) return;
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("Flow audit error:", error instanceof Error ? error.message : error);
    reportServerError(error, req);
    res.status(500).json({ success: false, error: error instanceof Error ? error.message : "Flow audit failed" });
  }
});

// Reads a flow out of a Figma file. The user's personal access token comes in
// the X-Figma-Token header only; it's used for this request and never stored,
// logged or returned.
router.post("/figma-import", async (req, res) => {
  const token = req.get("X-Figma-Token");
  const url = typeof req.body?.url === "string" ? req.body.url : "";
  if (!token) return res.status(400).json({ success: false, error: "A Figma personal access token is required" });
  if (!url) return res.status(400).json({ success: false, error: "Paste a link to a Figma file or prototype" });

  try {
    const data = await fetchFigmaFlow({ url, token });
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof FigmaError) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        ...(error.retryAfter ? { retryAfterSeconds: error.retryAfter } : {}),
      });
    }
    // Unexpected errors: log the type only and keep details out of the
    // response, so nothing request-specific (like the token) can leak.
    console.error("Figma import error:", error?.name || "Error");
    reportServerError(new Error(`Figma import error: ${error?.name || "Error"}`), req);
    res.status(500).json({ success: false, error: "Figma import failed. Try again, or upload the frames instead." });
  }
});

export default router;
