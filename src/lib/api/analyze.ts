import type { AnalysisResult, AnalysisType } from '@/lib/mockData';
import type { SiteType } from '@/lib/firebase/siteSettings';
import { apiFetch, readJson } from "./apiFetch";
import { isSiteLimitBody, reportSiteLimit } from "./sites";

/** "competitor": the other side of a Competitor comparison, which doesn't take one of your site slots. */
export type AuditRole = "own" | "competitor";

export async function analyzeUrl(
  url: string,
  analysisType: AnalysisType,
  device: "desktop" | "mobile" = "desktop",
  siteType?: SiteType,
  role: AuditRole = "own"
): Promise<AnalysisResult> {
  const response = await apiFetch('/api/analyze/analyze-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, analysisType, device, siteType, ...(role === "competitor" ? { role } : {}) }),
  });

  const data = await readJson(response, "The audit took too long to finish. Please try again in a minute.");

  if (isSiteLimitBody(data)) throw reportSiteLimit(data);
  if (!response.ok || !data?.success) {
    throw new Error(data?.error || 'Analysis failed');
  }

  return data.data as AnalysisResult;
}
