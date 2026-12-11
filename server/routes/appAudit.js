import express from "express";
import { buildAppAuditPrompt } from "../lib/appAuditPrompt.js";
import { callOpenAIVision } from "../lib/openai.js";
import { sanitizeExpectedEffect } from "../lib/expectedEffect.js";
import { saveScreenshot, parseImageDataUrl, InvalidImageError } from "../lib/screenshotStorage.js";
import { runFlowAudit } from "../lib/flowAudit.js";
import { fetchFigmaFlow, FigmaError } from "../lib/figma.js";
import { chargeAudits } from "../middleware/quota.js";
import { AUDIT_COSTS } from "../config/limits.js";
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

    // One screen = one audit (AUDIT_COSTS.appScreen), charged once the image is known to be valid.
    if (!(await chargeAudits(req, res, AUDIT_COSTS.appScreen, { what: "This screen" }))) return;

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
// A flow costs one audit per screen (AUDIT_COSTS.appScreen), like auditing
// each screen on its own; its whole-journey AI call comes with it.
export function flowAuditCost(stepCount) {
  return stepCount * AUDIT_COSTS.appScreen;
}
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
    const cost = flowAuditCost(input.steps.length);
    if (!(await chargeAudits(req, res, cost, { what: `A ${input.steps.length}-screen flow audit` }))) return;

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
