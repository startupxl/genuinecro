import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { Globe, Loader2, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { getSites, removeSite, type SitesSummary } from "@/lib/api/sites";

const day = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : format(d, "MMM d, yyyy");
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The Sites section of the Subscription page: sites used out of allowed, the
 * site list with Remove, and where to go for more sites (the next plan up, or
 * contact us past Agency). There is no paid add-on.
 */
const SitesCard = () => {
  const [summary, setSummary] = useState<SitesSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setSummary(await getSites());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load your sites.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!summary) return;
    // #sites and #plans come from the site-limit prompt (SiteLimitDialog).
    if (location.hash === "#sites") sectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    if (location.hash === "#plans") document.getElementById("plans")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [summary, location.hash]);

  // The card sits on the Subscription page, so "Upgrade" scrolls to the plans.
  const showPlans = () => {
    const plans = document.getElementById("plans");
    if (plans?.scrollIntoView) plans.scrollIntoView({ behavior: "smooth", block: "start" });
    else navigate("/subscription#plans");
  };

  const handleRemove = async (domain: string) => {
    setBusy(`remove:${domain}`);
    try {
      const { unlocksAt } = await removeSite(domain);
      toast.success(`${domain} removed. Its slot frees up on ${day(unlocksAt)}.`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  if (!summary) {
    return (
      <Card id="sites" ref={sectionRef}>
        <CardHeader>
          <CardTitle className="text-lg">Sites</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {loadError ? (
            <div className="flex items-center gap-3">
              <span>{loadError}</span>
              <Button variant="outline" size="sm" onClick={load}>
                Try again
              </Button>
            </div>
          ) : (
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading your sites…
            </span>
          )}
        </CardContent>
      </Card>
    );
  }

  const { included, limit, used, overLimit, sites, locked, lockDays, upgrade } = summary;
  const nextPlan = upgrade?.action === "upgrade" && upgrade.plan ? capitalize(upgrade.plan) : null;
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;

  return (
    <Card id="sites" ref={sectionRef} className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="text-lg">Sites</CardTitle>
        <CardDescription>
          A site is a domain you audit. It takes one of your slots at its first audit. Your plan includes {plural(included, "site")}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Sites used</span>
            <span className="font-medium text-foreground" data-testid="sites-used">
              {used} / {limit}
            </span>
          </div>
          <Progress value={percent} className="h-2" />
          {overLimit ? (
            <p className="text-xs text-destructive">
              You have more sites than your plan includes. They all stay, but you can't add a new site until you're under {limit}.
            </p>
          ) : used >= limit ? (
            <p className="text-xs text-muted-foreground">
              Every slot is in use. To audit a new site, {nextPlan ? "upgrade" : "contact us"} or remove a site.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{plural(limit - used, "slot")} free.</p>
          )}
        </div>

        {sites.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sites yet. Your first audit adds one.</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-md border border-border/60">
            {sites.map((site) => (
              <li key={site.domain} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="flex items-center gap-2 text-sm text-foreground min-w-0">
                  <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">{site.domain}</span>
                  {day(site.addedAt) && <span className="text-xs text-muted-foreground shrink-0">since {day(site.addedAt)}</span>}
                </span>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="sm" disabled={busy !== null} aria-label={`Remove ${site.domain}`}>
                      {busy === `remove:${site.domain}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      <span className="sr-only sm:not-sr-only sm:ml-1">Remove</span>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove {site.domain}?</AlertDialogTitle>
                      <AlertDialogDescription asChild>
                        <div className="space-y-2">
                          <p>
                            Its slot stays taken for {lockDays} days, so you can't use it for a different site until then. That stops
                            slots being swapped between clients.
                          </p>
                          <p>Scheduled monitoring of this site stops. Its audits and reports stay in your account.</p>
                          <p>If you audit {site.domain} again within {lockDays} days, it takes its old slot back.</p>
                        </div>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep it</AlertDialogCancel>
                      <AlertDialogAction onClick={() => handleRemove(site.domain)}>Remove site</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </li>
            ))}
          </ul>
        )}

        {locked.length > 0 && (
          <div className="space-y-1">
            <p className="text-label text-muted-foreground">Recently removed</p>
            <ul className="space-y-1">
              {locked.map((l) => (
                <li key={l.domain} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>
                    {l.domain}: slot frees up on {day(l.unlocksAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4" data-testid="more-sites">
          <p className="text-sm text-muted-foreground">
            {nextPlan
              ? `Need more sites? ${nextPlan} includes ${upgrade.sites}.`
              : `Need more than ${plural(limit, "site")}? Contact us about a plan that fits.`}
          </p>
          {nextPlan ? (
            <Button size="sm" variant="outline" onClick={showPlans}>
              Upgrade to {nextPlan}
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => navigate("/contact")}>
              Contact us
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default SitesCard;
