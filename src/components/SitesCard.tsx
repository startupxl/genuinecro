import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import { AlertTriangle, Globe, Loader2, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  buyExtraSites,
  cancelExtraSites,
  changeExtraSites,
  confirmExtraSites,
  getSites,
  removeSite,
  type SitesSummary,
} from "@/lib/api/sites";

const PAYPAL_MANAGE_URL = "https://www.paypal.com/myaccount/autopay/";
const PAID_PLANS = ["pro", "agency", "enterprise"];

const day = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : format(d, "MMM d, yyyy");
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function QuantityField({ id, value, max, onChange }: { id: string; value: number; max: number; onChange: (n: number) => void }) {
  return (
    <Input
      id={id}
      type="number"
      min={1}
      max={max}
      step={1}
      value={value}
      onChange={(e) => onChange(Math.max(1, Math.min(max, Math.floor(Number(e.target.value) || 1))))}
      className="w-20 h-9"
    />
  );
}

/**
 * The Sites section of the Subscription page: sites used out of allowed, the
 * site list with Remove, and the "Extra sites" add-on (buy / change / cancel,
 * each approved in PayPal).
 */
const SitesCard = () => {
  const [summary, setSummary] = useState<SitesSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [buyQuantity, setBuyQuantity] = useState(1);
  const [newQuantity, setNewQuantity] = useState(1);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLDivElement>(null);
  const handledReturnRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const data = await getSites();
      setSummary(data);
      setNewQuantity(Math.max(1, data.addon?.quantity || 1));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load your sites.");
    }
  }, []);

  // Back from PayPal after buying or changing extra sites.
  useEffect(() => {
    if (handledReturnRef.current) return;
    const result = searchParams.get("extra_sites");
    if (!result) {
      load();
      return;
    }
    handledReturnRef.current = true;
    window.history.replaceState({}, "", "/subscription#sites");
    if (result === "approved") {
      setBusy("confirm");
      confirmExtraSites()
        .then(({ status }) => {
          if (status === "active") toast.success("Your extra sites are ready to use.");
          else toast.info("PayPal is still finishing up. Your extra sites will appear within a few minutes.");
        })
        .catch((err) => toast.error(err instanceof Error ? err.message : "Couldn't confirm your extra sites."))
        .finally(() => {
          setBusy(null);
          load();
        });
    } else {
      toast.info("No changes were made to your extra sites.");
      load();
    }
  }, [searchParams, load]);

  useEffect(() => {
    if (summary && location.hash === "#sites") sectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [summary, location.hash]);

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = (domain: string) =>
    run(`remove:${domain}`, async () => {
      const { unlocksAt } = await removeSite(domain);
      toast.success(`${domain} removed. Its slot frees up on ${day(unlocksAt)}.`);
      await load();
    });

  const handleBuy = () =>
    run("buy", async () => {
      const { approve_url } = await buyExtraSites(buyQuantity);
      if (!approve_url) throw new Error("PayPal didn't return a checkout link. Try again.");
      window.location.href = approve_url;
    });

  const handleChange = () =>
    run("change", async () => {
      const result = await changeExtraSites(newQuantity);
      if (result.status === "approval_required" && result.approve_url) {
        window.location.href = result.approve_url;
        return;
      }
      toast.success(result.status === "unchanged" ? "That's already your number of extra sites." : "Extra sites updated.");
      await load();
    });

  const handleCancel = () =>
    run("cancel", async () => {
      const { extra_sites } = await cancelExtraSites();
      const until = day(extra_sites?.access_until);
      toast.success(until ? `Extra sites cancelled. They keep counting until ${until}.` : "Extra sites cancelled.");
      await load();
    });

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

  const { plan, included, extraSites, extraSitesPurchased, limit, used, overLimit, sites, locked, addon, extraSitePrice, maxExtraSites, lockDays } = summary;
  const paidPlan = PAID_PLANS.includes(plan);
  const liveAddon = addon && ["active", "payment_failed", "suspended"].includes(addon.status ?? "");
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;

  return (
    <Card id="sites" ref={sectionRef} className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="text-lg">Sites</CardTitle>
        <CardDescription>
          A site is a domain you audit. It takes one of your slots at its first audit. Your plan includes {plural(included, "site")}
          {extraSites > 0 ? `, plus ${plural(extraSites, "extra site")}` : ""}.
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
            <p className="text-xs text-muted-foreground">Every slot is in use. To audit a new site, add an extra site{plan === "free" ? " (Pro and up)" : ""}, upgrade, or remove a site.</p>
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

        <div className="space-y-3 border-t border-border/60 pt-4" data-testid="extra-sites">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-foreground">Extra sites</h3>
            <Badge variant="outline" className="text-[10px]">
              ${extraSitePrice}/mo each
            </Badge>
          </div>

          {!paidPlan && extraSitesPurchased === 0 && !liveAddon && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>Extra sites are for Pro and Agency. Upgrade for 3 or 10 sites, then add more at ${extraSitePrice}/mo each.</span>
              <Button size="sm" variant="outline" onClick={() => navigate("/subscription")}>
                See plans
              </Button>
            </div>
          )}

          {!paidPlan && liveAddon && (
            <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
              <p className="text-foreground">
                You're still paying for {plural(addon.quantity, "extra site")}, but extra sites only count on Pro or Agency. Upgrade again
                to use them, or cancel them below.
              </p>
            </div>
          )}

          {addon?.state === "payment_failed" && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
              <p className="text-foreground">
                The last payment for your extra sites failed.{" "}
                <a href={PAYPAL_MANAGE_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                  Update your payment method in PayPal
                </a>
                {addon.access_until ? ` by ${day(addon.access_until)} to keep them.` : " to get them back."}
              </p>
            </div>
          )}
          {addon?.status === "suspended" && (
            <p className="text-sm text-destructive">PayPal suspended your extra sites after failed payments. Update your payment method in PayPal, or cancel them.</p>
          )}
          {addon?.state === "cancelling" && (
            <p className="text-sm text-foreground">
              Cancelled. Your {plural(addon.quantity, "extra site")} keep counting until {day(addon.access_until)}.
            </p>
          )}

          {liveAddon && (
            <div className="space-y-3">
              <p className="text-sm text-foreground" data-testid="extra-sites-active">
                {plural(addon.quantity, "extra site")} · ${extraSitePrice * addon.quantity}/mo
                {addon.status === "active" && day(addon.current_period_end) ? ` · renews ${day(addon.current_period_end)}` : ""}
              </p>
              {addon.pending_quantity != null && (
                <p className="text-xs text-muted-foreground">
                  A change to {plural(addon.pending_quantity, "extra site")} is waiting for your approval in PayPal.
                </p>
              )}
              {addon.status === "active" && (
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="extra-sites-change" className="text-xs">
                      Extra sites
                    </Label>
                    <QuantityField id="extra-sites-change" value={newQuantity} max={maxExtraSites} onChange={setNewQuantity} />
                  </div>
                  <Button size="sm" variant="outline" onClick={handleChange} disabled={busy !== null || newQuantity === addon.quantity}>
                    {busy === "change" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Change in PayPal"}
                  </Button>
                </div>
              )}
              {addon.status === "active" && newQuantity < addon.quantity && newQuantity < used - included && (
                <p className="text-xs text-muted-foreground">
                  Your current sites all stay, but you won't be able to add a new site until you're under your limit.
                </p>
              )}
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="ghost" className="px-0 text-muted-foreground" disabled={busy !== null}>
                    {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Cancel extra sites"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Cancel your extra sites?</AlertDialogTitle>
                    <AlertDialogDescription>
                      PayPal won't charge you for them again. They keep counting until the end of the period you've paid for. After that,
                      sites over your plan's {plural(included, "site")} stay, but you can't add new ones.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep them</AlertDialogCancel>
                    <AlertDialogAction onClick={handleCancel}>Cancel extra sites</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}

          {paidPlan && !liveAddon && (
            summary.extraSitesAvailable ? (
              <div className="space-y-2">
                {addon?.status === "approval_pending" && (
                  <p className="text-xs text-muted-foreground">Your last extra sites checkout wasn't finished in PayPal.</p>
                )}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="extra-sites-buy" className="text-xs">
                      Extra sites
                    </Label>
                    <QuantityField id="extra-sites-buy" value={buyQuantity} max={maxExtraSites} onChange={setBuyQuantity} />
                  </div>
                  <Button size="sm" onClick={handleBuy} disabled={busy !== null}>
                    {busy === "buy" ? <Loader2 className="h-4 w-4 animate-spin" /> : `Add for $${extraSitePrice * buyQuantity}/mo`}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">A separate PayPal subscription. You can change how many or cancel any time.</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Need more sites? <a href="/contact" className="text-primary underline">Contact us</a> and we'll add them.
              </p>
            )
          )}

          {busy === "confirm" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Confirming your extra sites with PayPal…
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default SitesCard;
