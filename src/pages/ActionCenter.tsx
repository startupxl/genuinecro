import { useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import AppShell from "@/components/AppShell";
import PageContainer from "@/components/PageContainer";
import ActionItemCard from "@/components/ActionItemCard";
import { getActiveActionItems, updateActionItemStatus, type ActionItem } from "@/lib/firebase/actionItems";
import { getSiteSettings, type SiteSettings } from "@/lib/firebase/siteSettings";
import { groupActionItems, normalizeSiteDomain, type MergedIssue } from "@/lib/actionCenter";
import { getDomain } from "@/lib/dashboardMetrics";
import { cardGridClass } from "@/lib/layout";

const ALL = "__all__";

const ActionCenter = () => {
  const { user } = useAuth();
  const [items, setItems] = useState<ActionItem[]>([]);
  const [settingsByDomain, setSettingsByDomain] = useState<Record<string, SiteSettings | null>>({});
  const [searchParams] = useSearchParams();
  const [siteFilter, setSiteFilter] = useState(() => {
    const site = searchParams.get("site");
    return site ? normalizeSiteDomain(site) : ALL;
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const uid = user?.uid;

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    getActiveActionItems(uid)
      .then(async (records) => {
        setItems(records);
        setLoading(false);
        // Revenue settings are optional extras: load after the list, never block it.
        const domains = [...new Set(records.map((r) => getDomain(r.url)))];
        const entries = await Promise.all(
          domains.map(async (d) => [d, await getSiteSettings(uid, d).catch(() => null)] as const)
        );
        setSettingsByDomain(Object.fromEntries(entries));
      })
      .catch((err) => {
        console.error("Failed to load action items:", err);
        setLoadError(true);
        setLoading(false);
      });
  }, [uid]);

  const groups = useMemo(() => groupActionItems(items), [items]);
  // A ?site= for a site with no open issues falls back to all sites.
  const activeFilter = groups.some((g) => g.domain === siteFilter) ? siteFilter : ALL;
  const visibleGroups = activeFilter === ALL ? groups : groups.filter((g) => g.domain === activeFilter);
  const openCount = groups.reduce((n, g) => n + g.issues.length, 0);

  const handleStatusChange = async (issue: MergedIssue, status: ActionItem["status"]) => {
    const ids = new Set(issue.ids);
    try {
      await Promise.all(issue.ids.map((id) => updateActionItemStatus(id, status)));
    } catch (err) {
      console.error("Failed to update issue status:", err);
      toast.error("Couldn't update the issue. Try again.");
      return;
    }
    if (status === "resolved") {
      setItems((prev) => prev.filter((it) => !ids.has(it.id)));
    } else {
      setItems((prev) => prev.map((it) => (ids.has(it.id) ? { ...it, status } : it)));
    }
  };

  if (!user) {
    return (
      <AppShell>
        <div className="p-6">
          <p className="text-muted-foreground">Sign in to see your action center.</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageContainer width="wide">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
          <div>
            <h1 className="text-[1.75rem] leading-tight font-medium text-foreground font-display">Action center</h1>
            {!loading && openCount > 0 && (
              <p className="text-sm text-muted-foreground mt-1">
                {openCount} open {openCount === 1 ? "issue" : "issues"}, highest impact first
              </p>
            )}
          </div>
          {groups.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              Site
              <select
                value={activeFilter}
                onChange={(e) => setSiteFilter(e.target.value)}
                className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-foreground"
              >
                <option value={ALL}>All sites</option>
                {groups.map((g) => (
                  <option key={g.domain} value={g.domain}>
                    {g.domain} ({g.issues.length})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground">Loading open issues…</p>
        ) : loadError ? (
          <p className="text-sm text-friction-high">Couldn't load your issues. Please try refreshing the page.</p>
        ) : items.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <CheckCircle2 className="h-10 w-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm">No open issues — you're all caught up.</p>
          </div>
        ) : (
          <div className="space-y-8">
            {visibleGroups.map((group) => (
              <section key={group.domain} aria-labelledby={`site-${group.domain}`}>
                <h2 id={`site-${group.domain}`} className="text-lg font-display font-medium text-foreground mb-3">
                  {group.domain}{" "}
                  <span className="text-sm font-sans text-muted-foreground">· {group.issues.length} open</span>
                </h2>
                <div className={cardGridClass}>
                  {group.issues.map((issue) => (
                    <ActionItemCard
                      key={issue.ids.join("|")}
                      issue={issue}
                      siteSettings={settingsByDomain[group.domain]}
                      onStatusChange={handleStatusChange}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </PageContainer>
    </AppShell>
  );
};

export default ActionCenter;
