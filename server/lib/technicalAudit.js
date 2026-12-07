import { safeFetch, readTextCapped, UnsafeUrlError } from "./ssrf.js";
import { extractCanonical, extractIndexability, extractLinks, checkRobotsTxt, checkSitemap, checkLinks } from "./technicalChecks.js";
import { computeTechnicalScore } from "./technicalScoring.js";
import { AuditError, normalizeUrl } from "./auditError.js";

// The audit behind POST /api/technical/audit, shared with the scheduled
// monitoring job. Expected failures throw AuditError (status + message).

export { AuditError };

export async function technicalAudit(url) {
  const formattedUrl = normalizeUrl(url);

  let pageRes;
  try {
    pageRes = await safeFetch(formattedUrl, { headers: { "User-Agent": "GenuineCRO-TechnicalAudit/1.0" } });
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new AuditError(400, "That URL can't be audited. Use a public http(s) address.");
    }
    throw new AuditError(502, "Could not fetch the page");
  }

  if (!pageRes.ok) throw new AuditError(502, `Could not fetch the page (${pageRes.status})`);

  let html;
  try {
    html = await readTextCapped(pageRes, 2_000_000);
  } catch {
    throw new AuditError(502, "The page is too large to audit");
  }
  const origin = new URL(formattedUrl).origin;

  const canonical = extractCanonical(html);
  const indexability = extractIndexability(html);
  const links = extractLinks(html, formattedUrl);

  const [robotsTxt, sitemap, linkResults] = await Promise.all([
    checkRobotsTxt(origin),
    checkSitemap(origin),
    checkLinks(links),
  ]);

  const { score, issues, linkSummary } = computeTechnicalScore({ canonical, indexability, robotsTxt, sitemap, linkResults });

  return {
    url: formattedUrl,
    technicalScore: score,
    checks: { canonical, indexability, robotsTxt, sitemap, linkSummary },
    issues,
  };
}
