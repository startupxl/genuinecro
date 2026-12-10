import { useEffect, useRef, useState } from "react";
import { Check, X, Gift, Crown, Building2, Globe2, Loader2, CalendarDays, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { useAuth } from "@/hooks/useAuth";
import { useUsageTracking } from "@/hooks/useUsageTracking";
import { useSubscription } from "@/hooks/useSubscription";
import AppShell from "@/components/AppShell";
import SitesCard from "@/components/SitesCard";
import { useSearchParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";

const PAYPAL_PLAN_IDS: Record<string, string> = {
  pro: "P-90R88089GU5681249NLFFYZQ",
  agency: "P-39D93710RK8282457NLFFZYI",
};

interface PlanFeature {
  text: string;
  included: boolean;
}

interface PlanDef {
  key: string;
  name: string;
  price: string;
  period: string;
  bestFor: string;
  description: string;
  audits: string;
  includes: PlanFeature[];
  extras: PlanFeature[];
  highlighted: boolean;
  badge: string | null;
  cta: "subscribe" | "contact" | "default";
}

const plans: PlanDef[] = [
  {
    key: "free",
    name: "Free",
    price: "$0",
    period: "/mo",
    bestFor: "Trying GenuineCRO before committing",
    description: "Try the full audit on a few pages. No card needed.",
    audits: "3 page audits total",
    includes: [
      { text: "1 site", included: true },
      { text: "Desktop page audits", included: true },
      { text: "Trust and clarity checks", included: true },
      { text: "Call-to-action scoring", included: true },
    ],
    extras: [
      { text: "Report exports", included: false },
    ],
    highlighted: false,
    badge: null,
    cta: "default",
  },
  {
    key: "pro",
    name: "Pro",
    price: "$199",
    period: "/mo",
    bestFor: "Individual CRO practitioners running structured programs",
    description: "Everything, for one person working on their own sites",
    audits: "250 page audits / month",
    includes: [
      { text: "3 sites included", included: true },
      { text: "Desktop, mobile and side-by-side audits", included: true },
      { text: "Multi-step funnel diagnostics", included: true },
      { text: "Fix recommendations and test ideas", included: true },
      { text: "Copy variants to test", included: true },
      { text: "Experiment workbench", included: true },
    ],
    extras: [
      { text: "+$29/mo per extra site", included: true },
      { text: "Exportable reports", included: true },
    ],
    highlighted: true,
    badge: "Most popular",
    cta: "subscribe",
  },
  {
    key: "agency",
    name: "Agency",
    price: "$399",
    period: "/mo",
    bestFor: "Agencies managing multiple clients",
    description: "For agencies auditing client sites",
    audits: "800 page audits / month",
    includes: [
      { text: "Everything in Pro", included: true },
      { text: "10 client sites included", included: true },
      { text: "Shared 800-audit pool across all your sites", included: true },
    ],
    extras: [
      { text: "$29/mo per additional site beyond 10", included: true },
    ],
    highlighted: false,
    badge: null,
    cta: "subscribe",
  },
  {
    key: "enterprise",
    name: "Enterprise",
    price: "Custom",
    period: "",
    bestFor: "Large agencies and platforms managing many client accounts",
    description: "Volume pricing for many accounts",
    audits: "Custom audit volume",
    includes: [
      { text: "Everything in Agency", included: true },
      { text: "Volume discounts at 10 / 100 / 1,000+ accounts", included: true },
      { text: "Dedicated onboarding and support", included: true },
    ],
    extras: [],
    highlighted: false,
    badge: null,
    cta: "contact",
  },
];

// Where a PayPal customer updates the card behind a subscription.
const PAYPAL_MANAGE_URL = "https://www.paypal.com/myaccount/autopay/";

const formatDay = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : format(d, "MMM d, yyyy");
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const planIcons: Record<string, React.ReactNode> = {
  Free: <Gift className="h-4 w-4 text-primary" />,
  Pro: <Crown className="h-4 w-4 text-amber-500" />,
  Agency: <Building2 className="h-4 w-4 text-primary" />,
  Enterprise: <Globe2 className="h-4 w-4 text-primary" />,
};

const Subscription = () => {
  const { user } = useAuth();
  const { usage } = useUsageTracking();
  const { subscription, currentPlan, access, loading, subscribe, confirmCheckout, cancelSubscription } = useSubscription();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const handledReturnRef = useRef(false);

  const usagePercent = usage.limit > 0 ? Math.round((usage.used / usage.limit) * 100) : 0;

  useEffect(() => {
    if (handledReturnRef.current || !user) return;
    const success = searchParams.get("success");
    const canceled = searchParams.get("canceled");
    if (success === "true") {
      handledReturnRef.current = true;
      window.history.replaceState({}, "", "/subscription");
      setConfirming(true);
      confirmCheckout()
        .then((result) => {
          if (result === "active") toast.success("Subscription activated! Welcome aboard 🎉");
          else toast.info("PayPal is still finishing your subscription. Your plan will switch on within a few minutes.");
        })
        .finally(() => setConfirming(false));
    } else if (canceled === "true") {
      handledReturnRef.current = true;
      toast.info("Checkout was cancelled. No charges were made.");
      window.history.replaceState({}, "", "/subscription");
    }
  }, [searchParams, user, confirmCheckout]);

  const handleCancelPlan = async () => {
    setCancelling(true);
    try {
      const result = await cancelSubscription();
      const until = formatDay(result.access_until);
      toast.success(until ? `Plan cancelled. You keep your features until ${until}.` : "Plan cancelled.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't cancel your plan. Try again.");
    } finally {
      setCancelling(false);
    }
  };

  const paidPlanName = subscription?.plan_name ? capitalize(subscription.plan_name) : currentPlan;
  const canCancel = access.state === "active" || access.state === "payment_failed";

  const handleSubscribe = (planKey: string, planName: string) => {
    const paypalPlanId = PAYPAL_PLAN_IDS[planKey];
    if (!paypalPlanId || paypalPlanId.startsWith("PAYPAL_")) {
      toast.error("Checkout for this plan isn’t set up yet. Contact us to upgrade.");
      return;
    }
    subscribe(paypalPlanId, planName.toLowerCase());
  };

  const getButtonLabel = (planName: string) => {
    if (currentPlan.toLowerCase() === planName.toLowerCase()) return "Current plan";
    return `Get ${planName}`;
  };

  const isCurrentPlan = (planName: string) =>
    currentPlan.toLowerCase() === planName.toLowerCase();

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto w-full px-4 py-8 space-y-8">
        {/* Usage overview */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Your usage</CardTitle>
            <CardDescription>
              {user ? `Signed in as ${user.email}` : "Sign in to unlock more audits"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Audits used</span>
              <span className="font-medium text-foreground">
                {usage.used} / {usage.limit}
              </span>
            </div>
            <Progress value={usagePercent} className="h-2" />
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-xs">{currentPlan} plan</Badge>
              {usage.canAnalyze ? (
                <span className="text-xs text-muted-foreground">
                  {usage.limit - usage.used} {usage.limit - usage.used === 1 ? "audit" : "audits"} left
                </span>
              ) : (
                <span className="text-xs text-destructive">
                  Limit reached — upgrade to continue
                </span>
              )}
            </div>
            {confirming && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Confirming your subscription with PayPal…
              </div>
            )}
            {access.state === "cancelling" && (
              <p className="text-sm text-foreground">
                Cancels on {formatDay(access.accessUntil)}. You keep {paidPlanName} features until then, then move to Free.
              </p>
            )}
            {access.state === "payment_failed" && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                <p className="text-foreground">
                  Payment failed.{" "}
                  <a href={PAYPAL_MANAGE_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                    Update your payment method in PayPal
                  </a>
                  {access.accessUntil
                    ? ` by ${formatDay(access.accessUntil)} to keep ${paidPlanName}. PayPal will retry the charge.`
                    : ` to get ${paidPlanName} back. Until then you're on the Free plan.`}
                </p>
              </div>
            )}
            {access.state === "active" && formatDay(subscription?.current_period_end) && (
              <p className="text-xs text-muted-foreground">Renews on {formatDay(subscription?.current_period_end)}.</p>
            )}
            {canCancel && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" disabled={cancelling}>
                    {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : "Cancel plan"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Cancel your {paidPlanName} plan?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {access.state === "active" && formatDay(subscription?.current_period_end)
                        ? `PayPal won't charge you again. You keep ${paidPlanName} features until ${formatDay(subscription?.current_period_end)}, then your account moves to Free.`
                        : `PayPal won't charge you again, and your account moves to the Free plan at the end of the period you've paid for.`}{" "}
                      Your audits and reports stay in your account. Extra sites are a separate subscription: cancel them under Sites if you
                      don't need them.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep my plan</AlertDialogCancel>
                    <AlertDialogAction onClick={handleCancelPlan}>Cancel plan</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
            {usage.periodStart && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5" />
                <span>
                  Billing period: {format(new Date(usage.periodStart), "MMM d, yyyy")}
                  {usage.periodEnd
                    ? ` — ${format(new Date(usage.periodEnd), "MMM d, yyyy")}`
                    : ` — ${format(new Date(new Date(usage.periodStart).getTime() + 30 * 86400000), "MMM d, yyyy")}`}
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        {user && <SitesCard />}

        {/* Pricing header */}
        <div className="text-center space-y-2">
          <h2 className="text-3xl font-medium text-foreground font-display">
            Start free. Scale up as your team and clients grow.
          </h2>
          <p className="text-sm text-muted-foreground max-w-lg mx-auto">
            You pay for how many pages you audit and how many sites you manage. Payments go through PayPal.
          </p>
        </div>

        {/* Plans grid */}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {plans.map((plan) => (
            <Card
              key={plan.key}
              className={
                plan.highlighted
                  ? "border-primary ring-1 ring-primary/20 relative"
                  : "relative"
              }
            >
              {plan.badge && (
                <Badge className="absolute -top-2.5 left-4 text-[10px]">
                  {plan.badge}
                </Badge>
              )}
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  {planIcons[plan.name]}
                  {plan.name}
                </CardTitle>
                <div className="flex items-baseline gap-0.5">
                  <span className="font-display text-4xl text-foreground tabular-nums">{plan.price}</span>
                  <span className="text-sm text-muted-foreground">{plan.period}</span>
                </div>
                <CardDescription className="text-xs">{plan.description}</CardDescription>
                <p className="text-[11px] text-muted-foreground italic">
                  Best for: {plan.bestFor}
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <Badge variant="secondary" className="text-xs font-medium">
                  {plan.audits}
                </Badge>

                {/* Includes */}
                <ul className="space-y-1.5">
                  {plan.includes.map((f) => (
                    <li key={f.text} className="flex items-start gap-2 text-sm text-foreground">
                      <Check className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                      {f.text}
                    </li>
                  ))}
                </ul>

                {/* Extras / Limitations */}
                {plan.extras.length > 0 && (
                  <div className="pt-1 border-t border-border/40">
                    <p className="text-label text-muted-foreground mb-1.5">
                      {plan.extras.some(e => e.included) ? "Extras" : "Limitations"}
                    </p>
                    <ul className="space-y-1">
                      {plan.extras.map((f) => (
                        <li
                          key={f.text}
                          className={`flex items-start gap-2 text-xs ${
                            f.included ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {f.included ? (
                            <Check className="h-3 w-3 text-primary mt-0.5 shrink-0" />
                          ) : (
                            <X className="h-3 w-3 text-muted-foreground/50 mt-0.5 shrink-0" />
                          )}
                          <span className={f.included ? "" : "line-through"}>{f.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {plan.cta === "contact" ? (
                  <Button className="w-full" variant="outline" onClick={() => navigate("/contact")}>
                    Contact sales
                  </Button>
                ) : plan.cta === "default" ? (
                  <Button className="w-full" variant="outline" disabled>
                    {isCurrentPlan(plan.name) ? "Current plan" : "Default plan"}
                  </Button>
                ) : (
                  <>
                    <Button
                      className="w-full"
                      variant={plan.highlighted ? "default" : "outline"}
                      disabled={isCurrentPlan(plan.name) || loading || !user}
                      onClick={() => handleSubscribe(plan.key, plan.name)}
                    >
                      {loading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        getButtonLabel(plan.name)
                      )}
                    </Button>
                    {!user && (
                      <p className="text-[11px] text-muted-foreground text-center">
                        Sign in to subscribe
                      </p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </AppShell>
  );
};

export default Subscription;
