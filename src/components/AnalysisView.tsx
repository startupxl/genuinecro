import { useState, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowDownWideNarrow, Filter, X, PanelLeftOpen, ChevronDown, Download, ClipboardList, Lock, FileText, BarChart3, AlertTriangle } from "lucide-react";
import type { AnalysisResult, FrictionSeverity } from "@/lib/mockData";
import { exportCSV, copyAsJiraTickets, exportPDF } from "@/lib/exportUtils";
import { toast } from "sonner";
import { getCategoryTab } from "@/lib/mergedAudit";
import { getDomain } from "@/lib/dashboardMetrics";
import { getSiteSettings, type SiteSettings } from "@/lib/firebase/siteSettings";
import { createSharedReport } from "@/lib/firebase/sharedReports";
import { getGA4PageMetrics, type GA4PageMetrics } from "@/lib/api/ga4";
import Sidebar from "./Sidebar";
import MetadataBar from "./MetadataBar";
import FrictionCard from "./FrictionCard";
import EvidencePanel from "./EvidencePanel";
import AppShell from "./AppShell";
import SiteSettingsDialog from "./SiteSettingsDialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { usePlanCapabilities, getUpgradeMessage } from "@/hooks/usePlanCapabilities";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate, Link } from "react-router-dom";
import FlowStrip from "./FlowStrip";

type SortOption = "impact-desc" | "impact-asc" | "severity";

const severityOrder: Record<FrictionSeverity, number> = { high: 0, med: 1, low: 2 };

const sortLabels: Record<SortOption, string> = {
  "impact-desc": "Impact ↓",
  "impact-asc": "Impact ↑",
  severity: "Severity",
};

const TABLET_BREAKPOINT = 1024;
// Below this the evidence panel opens as a sheet: inline beside the nav and summary it left the issue list 120-480px wide.
const EVIDENCE_INLINE_BREAKPOINT = 1440;

const CATEGORY_TABS = ["All", "Technical", "Content", "Conversion", "Trust", "Navigation", "Accessibility", "Performance"];

interface AnalysisViewProps {
  result: AnalysisResult;
  onNewAnalysis: (url: string) => void;
  onGoHome?: () => void;
  analysisId?: string;
}

const AnalysisView = ({ result, onNewAnalysis, onGoHome, analysisId }: AnalysisViewProps) => {
  const capabilities = usePlanCapabilities();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(
    result.frictionPoints[0]?.id ?? null
  );
  const [categoryTab, setCategoryTab] = useState<string>("All");
  const [severityFilter, setSeverityFilter] = useState<FrictionSeverity | "all">("all");
  const [sortBy, setSortBy] = useState<SortOption>("impact-desc");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);
  const [revenueSettingsOpen, setRevenueSettingsOpen] = useState(false);
  const [ga4Metrics, setGa4Metrics] = useState<GA4PageMetrics | null>(null);
  const domain = getDomain(result.url);

  useEffect(() => {
    if (!user) return;
    getSiteSettings(user.uid, domain)
      .then(setSiteSettings)
      .catch((err) => console.error("Failed to load site settings:", err));
  }, [user, domain]);

  useEffect(() => {
    if (!user || !capabilities.canGA4Integration) {
      setGa4Metrics(null);
      return;
    }
    getGA4PageMetrics(user, result.url)
      .then(setGa4Metrics)
      .catch((err) => console.error("Failed to load Google Analytics data:", err));
  }, [user, capabilities.canGA4Integration, result.url]);

  const isMobile = useIsMobile();
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? EVIDENCE_INLINE_BREAKPOINT : window.innerWidth,
  );

  useEffect(() => {
    const check = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  const isTablet = viewportWidth >= 768 && viewportWidth < TABLET_BREAKPOINT;

  const filteredPoints = useMemo(() => {
    let pts = result.frictionPoints;
    if (categoryTab !== "All") pts = pts.filter((p) => getCategoryTab(p.category) === categoryTab);
    if (severityFilter !== "all") pts = pts.filter((p) => p.severity === severityFilter);
    return [...pts].sort((a, b) => {
      if (sortBy === "impact-desc") return b.impactScore - a.impactScore;
      if (sortBy === "impact-asc") return a.impactScore - b.impactScore;
      return severityOrder[a.severity] - severityOrder[b.severity];
    });
  }, [result.frictionPoints, categoryTab, severityFilter, sortBy]);

  const selectedPoint =
    result.frictionPoints.find((p) => p.id === selectedId) ?? null;

  const hasFilters = categoryTab !== "All" || severityFilter !== "all";

  const showSidebarInline = !isMobile && !isTablet;
  const showEvidenceInline = !isMobile && viewportWidth >= EVIDENCE_INLINE_BREAKPOINT;

  const handleCardClick = (id: string) => {
    setSelectedId(id);
    if (!showEvidenceInline) {
      setEvidenceOpen(true);
    }
  };

  const canShare = !!user && !!analysisId;

  const handleShare = async () => {
    if (!user || !analysisId) return;
    try {
      const shareId = await createSharedReport(user.uid, analysisId, {
        url: result.url,
        analysisType: result.analysisType,
        device: result.device,
        conversionScore: result.conversionScore ?? result.benchmark.overallScore,
        categoryScores: Object.fromEntries(
          Object.entries(result.benchmark.categoryScores ?? {}).map(([k, v]) => [k, v?.score ?? 0])
        ),
        frictionPoints: result.frictionPoints,
      });
      const link = `${window.location.origin}/reports/shared/${shareId}`;
      await navigator.clipboard.writeText(link);
      toast.success("Share link copied to clipboard");
    } catch (err) {
      toast.error("Couldn't create a share link", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
    }
  };

  return (
    <AppShell onLogoClick={onGoHome}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
        className="flex flex-col h-full bg-background"
      >
      <div className="flex flex-1 min-h-0">
      {/* Left Sidebar - Desktop only */}
      {showSidebarInline && (
        <div className="w-[280px] flex-shrink-0 border-r border-border/30 overflow-y-auto">
          <Sidebar
            result={result}
            onEditRevenueSettings={() => setRevenueSettingsOpen(true)}
            hasSiteSettings={!!siteSettings}
          />
        </div>
      )}

      {/* Sidebar Sheet - Mobile & Tablet */}
      {!showSidebarInline && (
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="left" className="w-[300px] p-0">
            <SheetTitle className="sr-only">Sidebar</SheetTitle>
            <Sidebar
              result={result}
              onEditRevenueSettings={() => setRevenueSettingsOpen(true)}
              hasSiteSettings={!!siteSettings}
            />
          </SheetContent>
        </Sheet>
      )}

      {/* Center */}
      <div className="flex-1 flex flex-col min-w-0">
        <MetadataBar
          url={result.url}
          timestamp={result.timestamp}
          device={result.device}
          issueCount={result.frictionPoints.length}
          analysisType={result.analysisType}
          conversionGoal={result.conversionGoal}
          onNewAnalysis={onNewAnalysis}
          onToggleSidebar={!showSidebarInline ? () => setSidebarOpen(true) : undefined}
          onShare={canShare ? handleShare : undefined}
        />

        {/* GA4 real user behavior */}
        {capabilities.canGA4Integration && ga4Metrics && (
          <div className="border-b border-border/30 px-3 md:px-4 py-2.5 flex items-start gap-2 text-xs">
            <BarChart3 className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
            {!ga4Metrics.connected && !ga4Metrics.tagDetection.hasGA4Tag && (
              <p className="text-muted-foreground flex items-center gap-1.5">
                <AlertTriangle className="h-3 w-3 text-amber-500 shrink-0" />
                No Google Analytics 4 tag detected on this page — you're flying blind on real user behavior here.
              </p>
            )}
            {!ga4Metrics.connected && ga4Metrics.tagDetection.hasGA4Tag && (
              <p className="text-muted-foreground">
                GA4 tag detected ({ga4Metrics.tagDetection.measurementId}).{" "}
                <Link to="/settings" className="text-primary hover:underline">
                  Connect it in Settings
                </Link>{" "}
                to pull bounce rate, engagement, and conversions into this audit.
              </p>
            )}
            {ga4Metrics.connected && ga4Metrics.metricsError && (
              <p className="text-muted-foreground">{ga4Metrics.metricsError}</p>
            )}
            {ga4Metrics.connected && ga4Metrics.behavioral && !ga4Metrics.metricsError && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-muted-foreground">
                  Real data from <span className="text-foreground font-medium">{ga4Metrics.propertyDisplayName}</span> (last 30 days):
                </span>
                <span className="text-foreground">
                  <span className="tabular-nums">{ga4Metrics.behavioral.sessions}</span> sessions
                </span>
                <span className="text-foreground">
                  <span className="tabular-nums">{ga4Metrics.behavioral.bounceRate}%</span> bounce
                </span>
                <span className="text-foreground">
                  <span className="tabular-nums">{ga4Metrics.behavioral.engagementRate}%</span> engaged
                </span>
                <span className="text-foreground">
                  <span className="tabular-nums">{ga4Metrics.behavioral.conversions}</span> conversions
                </span>
                {(ga4Metrics.conversionEventNames?.length ?? 0) === 0 && (
                  <span className="flex items-center gap-1 text-amber-500">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    No conversion events configured in GA4 — you can't measure what you don't track.
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Category tabs */}
        <div className="border-b border-border/30 px-3 md:px-4 py-2 flex items-center gap-1 overflow-x-auto">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setCategoryTab(tab)}
              className={`h-8 px-3.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                categoryTab === tab
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Filter & Sort Bar */}
        <div className="border-b border-border/30 px-3 md:px-4 py-2 flex items-center gap-1.5 md:gap-2 flex-wrap">
          <Filter className="h-3 w-3 text-muted-foreground flex-shrink-0" />

          {/* Severity filter */}
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as FrictionSeverity | "all")}
            className="chip-select min-w-0"
          >
            <option value="all">All severities</option>
            <option value="high">Critical</option>
            <option value="med">Warning</option>
            <option value="low">Info</option>
          </select>

          {hasFilters && (
            <button
              onClick={() => { setCategoryTab("All"); setSeverityFilter("all"); }}
              className="h-7 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 px-1.5 rounded hover:bg-secondary transition-colors"
            >
              <X className="h-3 w-3" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}

          <div className="flex-1" />

          {/* Export buttons */}
          <button
            onClick={() => {
              if (!capabilities.canExport) {
                const msg = getUpgradeMessage("export");
                toast.error(msg.title, {
                  description: msg.description,
                  action: { label: "Upgrade", onClick: () => navigate("/subscription") },
                });
                return;
              }
              const text = copyAsJiraTickets(result, filteredPoints);
              navigator.clipboard.writeText(text);
              toast.success(`${filteredPoints.length} issues copied as Jira tickets`);
            }}
            className="h-7 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 px-2 rounded hover:bg-secondary transition-colors"
            title="Copy as Jira tickets"
          >
            <ClipboardList className="h-3 w-3" />
            <span className="hidden md:inline">Jira</span>
            {!capabilities.canExport && <Lock className="h-2.5 w-2.5 ml-0.5" />}
          </button>
          <button
            onClick={() => {
              if (!capabilities.canExport) {
                const msg = getUpgradeMessage("export");
                toast.error(msg.title, {
                  description: msg.description,
                  action: { label: "Upgrade", onClick: () => navigate("/subscription") },
                });
                return;
              }
              exportCSV(result, filteredPoints);
              toast.success("CSV downloaded");
            }}
            className="h-7 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 px-2 rounded hover:bg-secondary transition-colors"
            title="Download CSV"
          >
            <Download className="h-3 w-3" />
            <span className="hidden md:inline">CSV</span>
            {!capabilities.canExport && <Lock className="h-2.5 w-2.5 ml-0.5" />}
          </button>
          <button
            onClick={() => {
              if (!capabilities.canExport) {
                const msg = getUpgradeMessage("export");
                toast.error(msg.title, {
                  description: msg.description,
                  action: { label: "Upgrade", onClick: () => navigate("/subscription") },
                });
                return;
              }
              exportPDF(result, filteredPoints);
              toast.success("PDF downloaded");
            }}
            className="h-7 text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 px-2 rounded hover:bg-secondary transition-colors"
            title="Download PDF"
          >
            <FileText className="h-3 w-3" />
            <span className="hidden md:inline">PDF</span>
            {!capabilities.canExport && <Lock className="h-2.5 w-2.5 ml-0.5" />}
          </button>

          {/* Sort */}
          <ArrowDownWideNarrow className="h-3 w-3 text-muted-foreground hidden sm:block" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="chip-select min-w-0"
          >
            {(Object.entries(sortLabels) as [SortOption, string][]).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>

          <span className="text-[10px] text-muted-foreground tabular-nums ml-1">
            {filteredPoints.length}/{result.frictionPoints.length}
          </span>
        </div>

        {/* The list pane is a size container: once it can hold two readable cards side by side, the list becomes two columns. */}
        <div className="flex-1 overflow-y-auto p-3 md:p-4 [container-type:inline-size]">
          {result.flowSteps && result.flowSteps.length > 0 && (
            <FlowStrip steps={result.flowSteps} skippedSteps={result.skippedSteps} journeyAnalyzed={result.journeyAnalyzed} source={result.flowSource} />
          )}
          <div
            data-testid="friction-list"
            className="max-w-2xl mx-auto space-y-3 [@container(min-width:54rem)]:max-w-[72rem] [@container(min-width:54rem)]:grid [@container(min-width:54rem)]:grid-cols-2 [@container(min-width:54rem)]:gap-3 [@container(min-width:54rem)]:space-y-0"
          >
            {filteredPoints.length === 0 ? (
              <div className="col-span-full text-center py-12 text-sm text-muted-foreground">
                No issues match the current filters.
              </div>
            ) : (
              filteredPoints.map((point, i) => (
                <FrictionCard
                  key={point.id}
                  point={point}
                  index={i}
                  isSelected={selectedId === point.id}
                  onClick={() => handleCardClick(point.id)}
                />
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Evidence Panel - Desktop only */}
      {showEvidenceInline && (
        <div className="w-[400px] flex-shrink-0 border-l border-border/30 overflow-y-auto">
          <EvidencePanel point={selectedPoint} siteSettings={siteSettings} />
        </div>
      )}

      {/* Evidence Sheet - Mobile & Tablet */}
      {!showEvidenceInline && (
        <Sheet open={evidenceOpen} onOpenChange={setEvidenceOpen}>
          <SheetContent
            side={isMobile ? "bottom" : "right"}
            className={isMobile ? "h-[85svh] rounded-t-xl p-0" : "w-[400px] p-0"}
          >
            <SheetTitle className="sr-only">Evidence & Fix</SheetTitle>
            {isMobile && (
              <div className="flex justify-center py-2">
                <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
              </div>
            )}
            <EvidencePanel point={selectedPoint} siteSettings={siteSettings} />
          </SheetContent>
        </Sheet>
      )}
      </div>
      </motion.div>
      <SiteSettingsDialog
        open={revenueSettingsOpen}
        onOpenChange={setRevenueSettingsOpen}
        domain={domain}
        initialSettings={siteSettings}
        onSaved={setSiteSettings}
      />
    </AppShell>
  );
};

export default AnalysisView;
