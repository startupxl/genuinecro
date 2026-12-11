import { useState } from "react";
import { useLocation } from "react-router-dom";
import { parsePrefillUrl } from "@/lib/prefillUrl";
import { RefreshCw, Swords, TrendingUp, TrendingDown } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { detectPageType, categoryLabels } from "@/lib/mockData";
import { runMergedAudit, type MergedAuditResult } from "@/lib/mergedAudit";
import { buildCategoryComparison, summarizeGaps } from "@/lib/competitorComparison";
import AppShell from "@/components/AppShell";
import AuthPage from "@/components/AuthPage";
import { toast } from "sonner";
import { AUDIT_COSTS, COMPARISON_AUDIT_COST, audits } from "@/lib/auditCosts";

function formatUrl(raw: string): string {
  let formatted = raw.trim();
  if (!formatted.startsWith("http://") && !formatted.startsWith("https://")) {
    formatted = `https://${formatted}`;
  }
  return formatted;
}

const CompetitorComparison = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [yourUrl, setYourUrl] = useState(() => parsePrefillUrl(location.search) ?? "");
  const [competitorUrl, setCompetitorUrl] = useState("");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [isRunning, setIsRunning] = useState(false);
  const [yourResult, setYourResult] = useState<MergedAuditResult | null>(null);
  const [competitorResult, setCompetitorResult] = useState<MergedAuditResult | null>(null);
  const [showAuth, setShowAuth] = useState(false);

  const handleCompare = async () => {
    if (!yourUrl.trim() || !competitorUrl.trim()) return;
    if (!user) {
      setShowAuth(true);
      return;
    }

    const yours = formatUrl(yourUrl);
    const theirs = formatUrl(competitorUrl);

    setIsRunning(true);
    setYourResult(null);
    setCompetitorResult(null);
    try {
      const [yourAudit, competitorAudit] = await Promise.all([
        runMergedAudit(yours, detectPageType(yours), device),
        // The competitor's side costs more audits (AUDIT_COSTS.competitor) and takes a site slot too.
        runMergedAudit(theirs, detectPageType(theirs), device, null, undefined, "competitor"),
      ]);
      setYourResult(yourAudit);
      setCompetitorResult(competitorAudit);
    } catch (err) {
      toast.error("Comparison failed", {
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setIsRunning(false);
    }
  };

  if (showAuth && !user) {
    return <AuthPage onBack={() => setShowAuth(false)} message="Create an account to run competitor comparisons." />;
  }

  const comparisonRows =
    yourResult && competitorResult
      ? buildCategoryComparison(yourResult.benchmark.categoryScores, competitorResult.benchmark.categoryScores)
      : [];
  const { ahead, behind } = summarizeGaps(comparisonRows);

  return (
    <AppShell>
      <div className="p-6 max-w-3xl">
        <h1 className="text-[1.75rem] leading-tight font-medium text-foreground font-display mb-1">Competitor comparison</h1>
        <p className="text-sm text-muted-foreground mb-6">
          See how your page's conversion score stacks up against a competitor's, category by category.
        </p>
        <p className="text-xs text-muted-foreground -mt-4 mb-6" data-testid="comparison-cost">
          A comparison uses {audits(COMPARISON_AUDIT_COST)}: {audits(AUDIT_COSTS.page)} for your page and {audits(AUDIT_COSTS.competitor)} for the
          competitor's. Each site, the competitor's included, takes one of your site slots.
        </p>

        <div className="space-y-3 mb-6">
          <div>
            <label className="text-[13px] font-medium text-foreground block mb-1.5">Your page URL</label>
            <input
              type="text"
              value={yourUrl}
              onChange={(e) => setYourUrl(e.target.value)}
              placeholder="yoursite.com/page"
              className="field w-full"
              disabled={isRunning}
            />
          </div>
          <div>
            <label className="text-[13px] font-medium text-foreground block mb-1.5">Competitor's page URL</label>
            <input
              type="text"
              value={competitorUrl}
              onChange={(e) => setCompetitorUrl(e.target.value)}
              placeholder="competitor.com/page"
              className="field w-full"
              disabled={isRunning}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setDevice("desktop")}
              disabled={isRunning}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                device === "desktop" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}
            >
              Desktop
            </button>
            <button
              onClick={() => setDevice("mobile")}
              disabled={isRunning}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                device === "mobile" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}
            >
              Mobile
            </button>
          </div>
          <button
            onClick={handleCompare}
            disabled={isRunning || !yourUrl.trim() || !competitorUrl.trim()}
            className="flex items-center gap-1.5 h-10 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors active:translate-y-px disabled:opacity-50"
          >
            {isRunning ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
            {isRunning ? "Comparing…" : "Compare"}
          </button>
        </div>

        {yourResult && competitorResult && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-surface border border-border rounded-lg p-4">
                <p className="text-label text-muted-foreground mb-1">Your score</p>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{yourResult.conversionScore}/100</p>
              </div>
              <div className="bg-surface border border-border rounded-lg p-4">
                <p className="text-label text-muted-foreground mb-1">Competitor score</p>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{competitorResult.conversionScore}/100</p>
              </div>
            </div>

            {ahead.length > 0 && (
              <div className="bg-surface border border-border rounded-lg p-4">
                <p className="text-label text-primary mb-2">Where you're ahead</p>
                <ul className="space-y-1.5">
                  {ahead.map((row) => (
                    <li key={row.category} className="text-sm text-foreground flex items-center gap-1.5">
                      <TrendingUp className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                      {categoryLabels[row.category] || row.category}: {row.yourScore} vs {row.competitorScore} (+{row.delta})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {behind.length > 0 && (
              <div className="bg-surface border border-border rounded-lg p-4">
                <p className="text-label text-friction-high mb-2">Where they're ahead</p>
                <ul className="space-y-1.5">
                  {behind.map((row) => (
                    <li key={row.category} className="text-sm text-foreground flex items-center gap-1.5">
                      <TrendingDown className="h-3.5 w-3.5 text-friction-high flex-shrink-0" />
                      {categoryLabels[row.category] || row.category}: {row.yourScore} vs {row.competitorScore} ({row.delta})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="bg-surface border border-border rounded-lg p-4">
              <p className="text-label text-muted-foreground mb-2">Full category breakdown</p>
              <div className="space-y-2">
                {comparisonRows.map((row) => (
                  <div key={row.category} className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{categoryLabels[row.category] || row.category}</span>
                    <span className="tabular-nums text-foreground">
                      {row.yourScore} <span className="text-muted-foreground">vs</span> {row.competitorScore}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
};

export default CompetitorComparison;
