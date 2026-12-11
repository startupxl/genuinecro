import { ANALYSIS_PARTS, buildAnalysisPartPrompt } from "./analysisPrompt.js";
import { mergeAnalysisParts } from "./mergeAnalysis.js";
import { generateHeuristicAnalysis } from "./heuristicAnalysis.js";
import { callOpenAI, auditModelOptions } from "./openai.js";
import { recordCategoryScores } from "./benchmarks.js";
import { sanitizeExpectedEffect } from "./expectedEffect.js";
import { validateTargetUrl, UnsafeUrlError } from "./ssrf.js";
import { fetchPage, PageFetchError } from "./pageFetcher.js";
import { storePageScreenshot } from "./pageScreenshot.js";
import { AuditError, normalizeUrl } from "./auditError.js";
import { REQUEST_BUDGET_MS, aiTimeLeft } from "./timeBudget.js";

// The audit behind POST /api/analyze/analyze-url, pulled out of the route
// handler so the scheduled monitoring job (server/lib/monitoringJob.js) runs
// exactly the same pipeline as a user's scan. Expected failures throw
// AuditError with the HTTP status and message the route has always returned.

export { AuditError };

// deadline: when the answer must be ready (the route passes the request's
// arrival time + 110s). The AI gets whatever is left after reading the page;
// if that runs out, the audit returns the built-in analysis instead.
export async function analyzePage({ url, analysisType = "homepage", device = "desktop", siteType, deadline } = {}) {
  const startedAt = Date.now();
  const mustFinishBy = deadline ?? startedAt + REQUEST_BUDGET_MS;
  const formattedUrl = normalizeUrl(url);

  try {
    validateTargetUrl(formattedUrl);
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new AuditError(400, "That URL can't be scanned. Use a public http(s) address.");
    }
    throw err;
  }

  let page;
  try {
    page = await fetchPage(formattedUrl, { device, screenshot: true });
  } catch (err) {
    if (err instanceof PageFetchError) throw new AuditError(err.status, err.message);
    throw err;
  }
  const { markdown } = page;
  // Copy the screenshot to our own storage while the AI works: the provider's
  // link expires after a day, and this one is saved with the audit.
  const storedScreenshot = storePageScreenshot(page.screenshotUrl);

  const fetchedAt = Date.now();
  const aiMs = aiTimeLeft(mustFinishBy, fetchedAt);
  let aiData;
  try {
    if (!aiMs) throw new Error("no time left for the AI analysis");
    aiData = await analyzeInParts({ analysisType, markdown, url: formattedUrl, device, siteType, timeoutMs: aiMs });
    logTimings(page.provider, startedAt, fetchedAt, aiData.failedParts.length ? `ok, ${aiData.failedParts.join("+")} failed` : "ok");
  } catch (err) {
    logTimings(page.provider, startedAt, fetchedAt, err.message);
    console.log("AI analysis unavailable, using heuristic analysis:", err.message);
    return generateHeuristicAnalysis(markdown, formattedUrl, analysisType, device, await storedScreenshot);
  }
  const screenshotUrl = await storedScreenshot;

  const frictionPoints = (aiData.frictionPoints || []).map((fp, i) => ({
    id: `fp-${i + 1}`,
    category: fp.category || "ux-clarity",
    severity: fp.severity || "med",
    title: fp.title || "Issue detected",
    description: fp.description || "",
    selector: fp.selector || "body",
    fix: fp.fix || "",
    impactScore: fp.impactScore || 50,
    roiEstimate: sanitizeExpectedEffect(fp.roiEstimate),
    insightCluster: fp.insightCluster || "",
    sourceCitation: fp.sourceCitation || null,
    effort: fp.effort || undefined,
    confidence: fp.confidence || undefined,
    screenshotUrl,
    abTest: fp.abTest || { testName: "", hypothesis: "", control: "", variant: "", metric: "", duration: "", durationRationale: "" },
  }));

  const result = {
    url: formattedUrl,
    timestamp: new Date().toISOString(),
    device,
    analysisType,
    screenshotUrl,
    conversionScore: aiData.conversionScore || aiData.benchmark?.overallScore || 50,
    grade: aiData.grade || "Needs Optimization",
    topIssues: aiData.topIssues || [],
    insightSummary: aiData.insightSummary || {},
    frictionPoints,
    benchmark: {
      overallScore: aiData.conversionScore || aiData.benchmark?.overallScore || 50,
      categoryScores: ownCategoryScores(aiData.categoryScores || aiData.benchmark?.categoryScores),
    },
  };

  if (Object.keys(result.benchmark.categoryScores).length > 0) {
    recordCategoryScores(result.benchmark.categoryScores).catch((err) =>
      console.error("Failed to record benchmark samples:", err)
    );
  }

  return result;
}

// Asks the AI the three parts of the audit at once and merges the answers.
// Throws only when every part failed; a single failed part is filled in from
// the built-in analysis so its categories still appear.
export async function analyzeInParts({ analysisType, markdown, url, device, siteType, timeoutMs }) {
  const options = { timeoutMs, ...auditModelOptions() };
  const settled = await Promise.allSettled(
    ANALYSIS_PARTS.map((part) => callOpenAI(buildAnalysisPartPrompt(part, analysisType, markdown, url, device, siteType), options)),
  );
  const failed = settled.filter((r) => r.status === "rejected");
  if (failed.length === settled.length) throw failed[0].reason;

  let heuristic;
  const fallback = () => (heuristic ??= generateHeuristicAnalysis(markdown, url, analysisType, device, null));
  const merged = mergeAnalysisParts(
    ANALYSIS_PARTS.map((part, i) => ({ part, data: settled[i].status === "fulfilled" ? settled[i].value : null })),
    { fallback },
  );
  const failedParts = ANALYSIS_PARTS.filter((_, i) => settled[i].status === "rejected").map((p) => p.id);
  for (const [i, r] of settled.entries()) {
    if (r.status === "rejected") console.log(`AI analysis part "${ANALYSIS_PARTS[i].id}" failed, using built-in for it:`, r.reason?.message);
  }
  return { ...merged, failedParts };
}

// One line per audit in the server log, so slow steps on the host can be told
// apart (page read vs AI). No URLs or page content.
function logTimings(provider, startedAt, fetchedAt, aiOutcome) {
  const secs = (ms) => (ms / 1000).toFixed(1);
  console.log(
    `Page audit timings: read page ${secs(fetchedAt - startedAt)}s via ${provider || "unknown"}, AI ${secs(Date.now() - fetchedAt)}s (${aiOutcome})`
  );
}

// Keeps only what the audit itself measured for each category. Any "industry
// average" the AI adds is invented, so it never reaches the report.
function ownCategoryScores(raw) {
  const out = {};
  for (const [category, value] of Object.entries(raw || {})) {
    if (typeof value === "number") {
      out[category] = value; // bare scores pass through as they always have
      continue;
    }
    if (typeof value?.score !== "number") continue;
    out[category] = { score: value.score };
    if (typeof value.passed === "number") out[category].passed = value.passed;
    if (typeof value.total === "number") out[category].total = value.total;
  }
  return out;
}
