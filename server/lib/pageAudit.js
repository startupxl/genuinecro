import { buildAnalysisPrompt } from "./analysisPrompt.js";
import { generateHeuristicAnalysis } from "./heuristicAnalysis.js";
import { callOpenAI } from "./openai.js";
import { recordCategoryScores } from "./benchmarks.js";
import { sanitizeExpectedEffect } from "./expectedEffect.js";
import { validateTargetUrl, UnsafeUrlError } from "./ssrf.js";
import { fetchPage, PageFetchError } from "./pageFetcher.js";
import { storePageScreenshot } from "./pageScreenshot.js";
import { AuditError, normalizeUrl } from "./auditError.js";

// The audit behind POST /api/analyze/analyze-url, pulled out of the route
// handler so the scheduled monitoring job (server/lib/monitoringJob.js) runs
// exactly the same pipeline as a user's scan. Expected failures throw
// AuditError with the HTTP status and message the route has always returned.

export { AuditError };

export async function analyzePage({ url, analysisType = "homepage", device = "desktop", siteType } = {}) {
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

  const prompt = buildAnalysisPrompt(analysisType, markdown, formattedUrl, device, siteType);

  let aiData;
  try {
    aiData = await callOpenAI(prompt);
  } catch (err) {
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
      industryAvg: aiData.benchmark?.industryAvg || 55,
      topQuartile: aiData.benchmark?.topQuartile || 78,
      categoryScores: aiData.categoryScores || aiData.benchmark?.categoryScores || {},
    },
  };

  if (Object.keys(result.benchmark.categoryScores).length > 0) {
    recordCategoryScores(result.benchmark.categoryScores).catch((err) =>
      console.error("Failed to record benchmark samples:", err)
    );
  }

  return result;
}
