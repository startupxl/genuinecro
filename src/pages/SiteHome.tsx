import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FileText, GitBranch, Megaphone, RefreshCw, Swords, TrendingDown, TrendingUp } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import AppShell from "@/components/AppShell";
import PageContainer from "@/components/PageContainer";
import ActionItemCard from "@/components/ActionItemCard";
import { cardGridClass } from "@/lib/layout";
import IssueNextSteps from "@/components/IssueNextSteps";
import { getRecentAnalyses, type AnalysisRecord } from "@/lib/firebase/analyses";
import { getAllActionItems, updateActionItemStatus, type ActionItem } from "@/lib/firebase/actionItems";
import { getMonitoringAlerts, type MonitoringAlert } from "@/lib/firebase/monitoringAlerts";
import { getMonitoringSchedules, type MonitoringSchedule } from "@/lib/firebase/monitoringSchedule";
import { getSiteSettings, type SiteSettings } from "@/lib/firebase/siteSettings";
import { groupActionItems, normalizeSiteDomain, type MergedIssue } from "@/lib/actionCenter";
import { toast } from "sonner";
import { buildSiteChanges } from "@/lib/siteChanges";
import { getDomain } from "@/lib/dashboardMetrics";

const TOP_ISSUES = 5;

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

interface SiteData {
  analyses: AnalysisRecord[];
  items: ActionItem[];
  alerts: MonitoringAlert[];
  schedule: MonitoringSchedule | null;
  settings: SiteSettings | null;
  /** The settings read failed, so monitoring's state is unknown. */
  settingsFailed: boolean;
}

const sectionClass = "bg-surface border border-border rounded-lg p-4 sm:p-5";
const sectionTitleClass = "text-lg font-display font-medium text-foreground mb-3";
const linkButtonClass =
  "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border text-sm text-foreground hover:bg-secondary transition-colors";

const SiteHome = () => {
  const { domain: rawDomain } = useParams<{ domain: string }>();
  const domain = normalizeSiteDomain(rawDomain ?? "");
  const { user } = useAuth();
  const navigate = useNavigate();
  const uid = user?.uid;
  const [data, setData] = useState<SiteData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    // Audits and issues are required; the rest are optional extras that must never blank the page.
    Promise.all([
      getRecentAnalyses(uid),
      getAllActionItems(uid),
      getMonitoringAlerts(uid).catch(() => [] as MonitoringAlert[]),
      getMonitoringSchedules(uid).catch(() => ({}) as Record<string, MonitoringSchedule>),
      getSiteSettings(uid, domain).catch(() => "failed" as const),
    ])
      .then(([analyses, items, alerts, schedules, settings]) => {
        if (cancelled) return;
        setData({
          analyses,
          items,
          alerts,
          schedule: schedules[domain] ?? null,
          settings: settings === "failed" ? null : settings,
          settingsFailed: settings === "failed",
        });
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load site:", err);
        if (cancelled) return;
        setLoadError(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uid, domain]);

  const siteIssues = useMemo(() => {
    if (!data) return [];
    const open = data.items.filter((i) => i.status !== "resolved" && getDomain(i.url) === domain);
    return groupActionItems(open)[0]?.issues ?? [];
  }, [data, domain]);

  const changes = useMemo(
    () => (data ? buildSiteChanges(domain, data.analyses, data.items, data.alerts) : null),
    [data, domain]
  );

  const latestUrl = useMemo(() => {
    if (!data) return null;
    const latest = data.analyses
      .filter((a) => a.analysisType !== "technical" && getDomain(a.url) === domain)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    return latest?.url ?? null;
  }, [data, domain]);

  const handleStatusChange = async (issue: MergedIssue, status: ActionItem["status"]) => {
    const ids = new Set(issue.ids);
    try {
      await Promise.all(issue.ids.map((id) => updateActionItemStatus(id, status)));
    } catch (err) {
      console.error("Failed to update issue status:", err);
      toast.error("Couldn't update the issue. Try again.");
      return;
    }
    const resolvedAt = status === "resolved" ? new Date().toISOString() : undefined;
    setData((prev) =>
      prev
        ? { ...prev, items: prev.items.map((it) => (ids.has(it.id) ? { ...it, status, resolvedAt: resolvedAt ?? it.resolvedAt } : it)) }
        : prev
    );
  };

  const message = (text: string) => (
    <AppShell>
      <div className="p-6">
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </AppShell>
  );

  if (!user) return message("Sign in to see this site.");
  if (loading) return message("Loading site…");
  if (loadError || !data || !changes) return message("Couldn't load this site. Refresh to try again.");
  if (!latestUrl || changes.latestScore === null || !changes.lastCheckedAt) return message(`No audits found for ${domain}.`);

  const encodedDomain = encodeURIComponent(domain);
  const pageParam = encodeURIComponent(latestUrl);
  const reportPath = `/sites/${encodedDomain}/report`;
  const delta = changes.scoreDelta;
  const deltaClass =
    delta === null || delta === 0 ? "bg-secondary text-muted-foreground" : delta < 0 ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary";

  return (
    <AppShell>
      <PageContainer width="wide">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div className="min-w-0">
            <h1 className="text-[1.75rem] leading-tight font-medium text-foreground font-display break-all">{domain}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="text-foreground font-semibold tabular-nums">Score {changes.latestScore}</span>
                {delta !== null && delta !== 0 && (
                  <span className={`inline-flex items-center gap-0.5 text-xs ${delta < 0 ? "text-destructive" : "text-primary"}`}>
                    {delta < 0 ? <TrendingDown className="h-3 w-3" aria-hidden /> : <TrendingUp className="h-3 w-3" aria-hidden />}
                    {delta > 0 ? "+" : ""}
                    {delta}
                  </span>
                )}
              </span>
              <span>Last checked {shortDate(changes.lastCheckedAt)}</span>
              {data.settingsFailed ? (
                <span>Monitoring status unavailable</span>
              ) : data.settings?.monitoringEnabled ? (
                <span>
                  {data.schedule?.nextRunAt
                    ? `Monitoring on · next automatic check ${shortDate(data.schedule.nextRunAt)}`
                    : "Monitoring on · first check is queued"}
                </span>
              ) : (
                <span>
                  <span>Monitoring off</span>{" "}
                  <Link to="/monitoring" className="text-primary hover:underline">
                    Turn on
                  </Link>
                </span>
              )}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate("/", { state: { prefillUrl: `https://${domain}` } })}
              className={linkButtonClass}
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              Re-scan
            </button>
            <Link to={reportPath} className={linkButtonClass}>
              <FileText className="h-4 w-4" aria-hidden />
              Full report
            </Link>
          </div>
        </div>

        {/* What changed */}
        <section aria-labelledby="site-changes" className={`${sectionClass} mb-6`}>
          <h2 id="site-changes" className={sectionTitleClass}>
            What changed since the last check
          </h2>
          {changes.previousScore === null ? (
            <p className="text-sm text-muted-foreground">
              First audit on {shortDate(changes.lastCheckedAt)}. Re-scan or turn on monitoring to see what changes.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <span className={`px-2.5 py-1 rounded-md tabular-nums ${deltaClass}`}>
                  {changes.previousScore} → {changes.latestScore}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-secondary text-foreground">
                  {changes.newIssues} new issue{changes.newIssues === 1 ? "" : "s"}
                  {changes.newCritical > 0 && ` (${changes.newCritical} critical)`}
                </span>
                <span className="px-2.5 py-1 rounded-md bg-secondary text-foreground">{changes.fixedIssues} fixed</span>
              </div>
              {changes.alertCriticalTitles.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-destructive">
                  {changes.alertCriticalTitles.map((title) => (
                    <li key={title}>New critical: {title}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        {/* Top issues */}
        <section aria-labelledby="site-issues" className="mb-6">
          <div className="flex items-baseline justify-between gap-3 mb-3">
            <h2 id="site-issues" className="text-lg font-display font-medium text-foreground">
              Top issues to fix
            </h2>
            {siteIssues.length > 0 && (
              <Link to={`/action-center?site=${encodedDomain}`} className="text-sm text-primary hover:underline">
                See all {siteIssues.length} issue{siteIssues.length === 1 ? "" : "s"}
              </Link>
            )}
          </div>
          {siteIssues.length === 0 ? (
            <p className={`${sectionClass} text-sm text-muted-foreground`}>No open issues on this site. Re-scan to check again.</p>
          ) : (
            <div className={cardGridClass}>
              {siteIssues.slice(0, TOP_ISSUES).map((issue) => (
                <ActionItemCard key={issue.ids.join("|")} issue={issue} siteSettings={data.settings} onStatusChange={handleStatusChange}>
                  <IssueNextSteps issue={issue} />
                </ActionItemCard>
              ))}
            </div>
          )}
        </section>

        {/* Go deeper */}
        <section aria-labelledby="site-deeper" className={sectionClass}>
          <h2 id="site-deeper" className={sectionTitleClass}>
            Go deeper on this site
          </h2>
          <div className="flex flex-wrap gap-2">
            <Link to={`/funnels?url=${pageParam}`} className={linkButtonClass}>
              <GitBranch className="h-4 w-4" aria-hidden />
              Map the funnel
            </Link>
            <Link to={`/message-match?url=${pageParam}`} className={linkButtonClass}>
              <Megaphone className="h-4 w-4" aria-hidden />
              Check ad message match
            </Link>
            <Link to={`/competitor-analysis?url=${pageParam}`} className={linkButtonClass}>
              <Swords className="h-4 w-4" aria-hidden />
              Compare to a competitor
            </Link>
            <Link to={reportPath} className={linkButtonClass}>
              <FileText className="h-4 w-4" aria-hidden />
              Full report
            </Link>
          </div>
        </section>
      </PageContainer>
    </AppShell>
  );
};

export default SiteHome;
