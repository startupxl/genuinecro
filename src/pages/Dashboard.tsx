import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Globe, TrendingUp, TrendingDown, AlertTriangle, X, FileText, RefreshCw, Search, FlaskConical, CheckCircle2, Clock } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import AppShell from "@/components/AppShell";
import PageContainer from "@/components/PageContainer";
import { getRecentAnalyses, groupAnalysesByDomain, type AnalysisRecord } from "@/lib/firebase/analyses";
import { getAllActionItems, type ActionItem } from "@/lib/firebase/actionItems";
import { getLiveBenchmarks, type LiveBenchmarkStats } from "@/lib/firebase/benchmarks";
import { getActiveScanJobs, type ScanJob } from "@/lib/firebase/scanJobs";
import { getMonitoringAlerts, type MonitoringAlert } from "@/lib/firebase/monitoringAlerts";
import { buildSiteChanges, summarizeSiteChanges } from "@/lib/siteChanges";
import {
  buildScoreTrendData,
  buildSeverityBreakdown,
  buildPageBreakdown,
  buildHeroScoreSummary,
  buildCategoryScoreBreakdown,
  buildIssueMomentum,
  buildKeyMetricsSummary,
  getDomain,
  isAuditDue,
} from "@/lib/dashboardMetrics";
import ScoreTrendChart from "@/components/ScoreTrendChart";
import CategoryBreakdownChart from "@/components/CategoryBreakdownChart";
import CategoryDeltaBar from "@/components/CategoryDeltaBar";
import HeroScoreCard from "@/components/HeroScoreCard";
import TopIssuesList from "@/components/TopIssuesList";
import PageBreakdownTable from "@/components/PageBreakdownTable";
import NewAuditModal from "@/components/NewAuditModal";

const Dashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [records, setRecords] = useState<AnalysisRecord[]>([]);
  const [actionItems, setActionItems] = useState<ActionItem[]>([]);
  const [liveBenchmarks, setLiveBenchmarks] = useState<Record<string, LiveBenchmarkStats>>({});
  const [scanJobs, setScanJobs] = useState<ScanJob[]>([]);
  const [alerts, setAlerts] = useState<MonitoringAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [isNewAuditOpen, setIsNewAuditOpen] = useState(false);

  const uid = user?.uid;

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    Promise.all([
      getRecentAnalyses(uid),
      getAllActionItems(uid),
      getLiveBenchmarks(),
      getActiveScanJobs(uid),
      // Optional: alerts only add critical-issue titles to the change line.
      getMonitoringAlerts(uid).catch(() => [] as MonitoringAlert[]),
    ]).then(([analysisRecords, items, benchmarks, activeScanJobs, monitoringAlerts]) => {
      setRecords(analysisRecords);
      setActionItems(items);
      setLiveBenchmarks(benchmarks);
      setScanJobs(activeScanJobs);
      setAlerts(monitoringAlerts);
      setLoading(false);
    });
  }, [uid]);

  const scanningDomains = new Set(scanJobs.map((job) => getDomain(job.url)));

  const sites = groupAnalysesByDomain(records);
  const criticalCount = sites.filter((s) => s.latestScore < 50).length;
  const displayedSites = criticalOnly ? sites.filter((s) => s.latestScore < 50) : sites;

  const scoreTrendData = buildScoreTrendData(records, null);
  const categoryScoreData = buildCategoryScoreBreakdown(records, null, liveBenchmarks);
  const severityData = buildSeverityBreakdown(actionItems, null);
  const issueMomentum = buildIssueMomentum(actionItems, records, null);
  const heroSummary = buildHeroScoreSummary(sites, records);
  const keyMetrics = buildKeyMetricsSummary(actionItems);
  const pageData = buildPageBreakdown(records, actionItems);
  const topIssues = actionItems
    .filter((i) => i.status !== "resolved")
    .filter((i) => !selectedCategory || i.category === selectedCategory)
    .slice()
    .sort((a, b) => b.impactScore - a.impactScore)
    .slice(0, 5);

  const handleRescan = (e: React.MouseEvent, url: string) => {
    e.stopPropagation();
    navigate("/", { state: { prefillUrl: `https://${url}` } });
  };

  if (!user) {
    return (
      <AppShell>
        <div className="p-6">
          <p className="text-muted-foreground">Sign in to see your dashboard.</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageContainer width="wide">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-[1.75rem] leading-tight font-medium text-foreground font-display">Dashboard</h1>
        <button
          onClick={() => setIsNewAuditOpen(true)}
          className="flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors active:translate-y-px"
        >
          <Plus className="h-4 w-4" />
          New audit
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading your audits…</p>
      ) : sites.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Globe className="h-10 w-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">No audits yet. Use New audit to run your first one.</p>
        </div>
      ) : (
        <>
          {/* Wide screens: score beside the stat tiles instead of a full-width banner above them. */}
          <div className="mb-6 2xl:grid 2xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] 2xl:gap-3 2xl:[&>*]:mb-0">
            <HeroScoreCard summary={heroSummary} />

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-surface border border-border rounded-lg p-4">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-label text-muted-foreground">Sites tracked</p>
                  <div className="h-7 w-7 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                    <Globe className="h-3.5 w-3.5 text-primary" />
                  </div>
                </div>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{sites.length}</p>
              </div>
              <div className="bg-surface border border-border rounded-lg p-4">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-label text-muted-foreground">Pages audited</p>
                  <div className="h-7 w-7 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                    <FileText className="h-3.5 w-3.5 text-primary" />
                  </div>
                </div>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{heroSummary.pagesAudited}</p>
              </div>
              <button
                type="button"
                onClick={() => setCriticalOnly((v) => !v)}
                className={`text-left bg-surface border rounded-lg p-4 transition-colors ${
                  criticalOnly ? "border-destructive ring-1 ring-destructive/30" : "border-border"
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-label text-muted-foreground">Pages scoring under 50</p>
                  <div className={`h-7 w-7 shrink-0 rounded-full flex items-center justify-center ${criticalCount > 0 ? "bg-destructive/10" : "bg-primary/10"}`}>
                    <AlertTriangle className={`h-3.5 w-3.5 ${criticalCount > 0 ? "text-destructive" : "text-primary"}`} />
                  </div>
                </div>
                {/* Pen red only when there is something to fix. */}
                <p className={`font-display text-[1.75rem] leading-none tabular-nums ${criticalCount > 0 ? "text-destructive" : "text-foreground"}`}>{criticalCount}</p>
              </button>
              <div className="bg-surface border border-border rounded-lg p-4">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-label text-muted-foreground">Friction points identified</p>
                  <div className="h-7 w-7 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                    <Search className="h-3.5 w-3.5 text-primary" />
                  </div>
                </div>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{keyMetrics.totalFrictionPoints}</p>
              </div>
              <div className="bg-surface border border-border rounded-lg p-4">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-label text-muted-foreground">A/B tests recommended</p>
                  <div className="h-7 w-7 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                    <FlaskConical className="h-3.5 w-3.5 text-primary" />
                  </div>
                </div>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{keyMetrics.abTestsRecommended}</p>
              </div>
              <div className="bg-surface border border-border rounded-lg p-4">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <p className="text-label text-muted-foreground">Issues resolved</p>
                  <div className="h-7 w-7 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                  </div>
                </div>
                <p className="font-display text-[1.75rem] leading-none tabular-nums text-foreground">{keyMetrics.issuesResolved}</p>
              </div>
            </div>
          </div>

          {/* Wide screens: sites list and score trend side by side. */}
          <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
            <div className="bg-surface border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                <span className="text-label text-muted-foreground">Your sites</span>
                {criticalOnly && (
                  <button
                    onClick={() => setCriticalOnly(false)}
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <X className="h-3 w-3" /> Showing pages under 50
                  </button>
                )}
              </div>
              {displayedSites.map((site) => {
                const worstCategory = buildCategoryScoreBreakdown(records, site.domain, liveBenchmarks)[0];
                const isScanning = scanningDomains.has(site.domain);
                const changeLine = summarizeSiteChanges(buildSiteChanges(site.domain, records, actionItems, alerts));
                return (
                  <div
                    key={site.domain}
                    data-testid="site-row"
                    onClick={() => navigate(`/sites/${encodeURIComponent(site.domain)}`)}
                    className="flex items-center justify-between px-4 py-3 border-b border-border last:border-b-0 cursor-pointer transition-colors hover:bg-secondary/50"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-foreground">{site.domain}</p>
                        {!isScanning && isAuditDue(site.lastAnalyzedAt) && (
                          <span className="flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-friction-med/10 text-friction-med">
                            <Clock className="h-2.5 w-2.5" />
                            Due for re-audit
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {site.analysisCount} audit{site.analysisCount === 1 ? "" : "s"}
                        {worstCategory && <> · Worst: {worstCategory.label}</>}
                      </p>
                      {changeLine && <p className="text-xs text-foreground/80 mt-0.5">{changeLine}</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2">
                        {isScanning ? (
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                            Scanning…
                          </span>
                        ) : (
                          <>
                            <span className="text-lg font-semibold text-foreground">{site.latestScore}</span>
                            {site.scoreDelta !== null && (
                              <span className={`flex items-center gap-0.5 text-xs ${site.scoreDelta >= 0 ? "text-primary" : "text-destructive"}`}>
                                {site.scoreDelta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                                {site.scoreDelta >= 0 ? "+" : ""}{site.scoreDelta}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      <button
                        onClick={(e) => handleRescan(e, site.domain)}
                        disabled={isScanning}
                        className={`flex items-center gap-1 whitespace-nowrap text-[10px] px-2 py-1 rounded transition-colors ${
                          isScanning
                            ? "text-muted-foreground/40 cursor-not-allowed"
                            : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                        }`}
                      >
                        <RefreshCw className="h-3 w-3" /> Re-scan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-surface border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border text-label text-muted-foreground">
                Score trend
              </div>
              <div className="p-4">
                <ScoreTrendChart data={scoreTrendData} />
              </div>
            </div>
          </div>

          {selectedCategory && (
            <div className="flex items-center gap-3 mt-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">
                  Category: {categoryScoreData.find((c) => c.category === selectedCategory)?.label ?? selectedCategory}
                </span>
                <button
                  onClick={() => setSelectedCategory(null)}
                  className="flex items-center gap-0.5 text-xs text-primary hover:text-primary/80 transition-colors"
                >
                  <X className="h-3 w-3" /> Clear
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3 mt-3">
            <div className="bg-surface border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border text-label text-muted-foreground">
                Category scores
              </div>
              <div className="p-4">
                <CategoryDeltaBar
                  data={categoryScoreData}
                  selectedCategory={selectedCategory}
                  onCategoryClick={(cat) => setSelectedCategory((c) => (c === cat ? null : cat))}
                />
              </div>
            </div>

            <div className="bg-surface border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border text-label text-muted-foreground">
                Top issues
              </div>
              <div className="p-4">
                <TopIssuesList items={topIssues} />
              </div>
            </div>

            <div className="bg-surface border border-border rounded-lg overflow-hidden lg:col-span-2 2xl:col-span-1">
              <div className="px-4 py-2.5 border-b border-border text-label text-muted-foreground">
                Issues by severity
              </div>
              <div className="p-4">
                <CategoryBreakdownChart data={severityData} />
                {(issueMomentum.newSinceLastScan > 0 || issueMomentum.resolvedSinceLastScan > 0) && (
                  <p className="text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
                    <span className="text-destructive font-medium">+{issueMomentum.newSinceLastScan} new</span>
                    {" · "}
                    <span className="text-primary font-medium">−{issueMomentum.resolvedSinceLastScan} resolved</span>
                    {" since last scan"}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="bg-surface border border-border rounded-lg overflow-hidden mt-3 mb-6">
            <div className="px-4 py-2.5 border-b border-border text-label text-muted-foreground">
              Page breakdown
            </div>
            <div className="p-4 overflow-x-auto">
              <PageBreakdownTable data={pageData} />
            </div>
          </div>
        </>
      )}
      </PageContainer>
      <NewAuditModal open={isNewAuditOpen} onOpenChange={setIsNewAuditOpen} />
    </AppShell>
  );
};

export default Dashboard;
