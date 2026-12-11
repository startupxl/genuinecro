import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { onSiteLimit, type SiteLimitDetails } from "@/lib/api/sites";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Shown, wherever the audit was started, when the server refuses an audit
 * because the site would need a slot the plan doesn't have. Free and Pro are
 * offered the next plan up (Pro: 3 sites, Agency: 10); Agency and Enterprise
 * are asked to contact us. Every plan can remove a site instead.
 */
const SiteLimitDialog = () => {
  const navigate = useNavigate();
  const [details, setDetails] = useState<SiteLimitDetails | null>(null);

  useEffect(() => onSiteLimit(setDetails), []);

  const go = (path: string) => {
    setDetails(null);
    navigate(path);
  };

  if (!details) return null;
  const { domain, plan, sites, upgrade } = details;
  const planName = capitalize(plan);
  const nextPlan = upgrade?.action === "upgrade" && upgrade.plan ? capitalize(upgrade.plan) : null;

  return (
    <AlertDialog open onOpenChange={(open) => !open && setDetails(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {sites.limit === 1 ? `Your ${planName} plan includes 1 site` : `All ${sites.limit} sites on your ${planName} plan are in use`}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                <span className="font-medium text-foreground">{domain}</span> would be a new site. A site takes one of your
                slots at its first audit, and you're using {sites.used} of {sites.limit}
                {sites.locked > 0 ? ` (${sites.locked} held by recently removed ${sites.locked === 1 ? "site" : "sites"})` : ""}.
              </p>
              <p>
                {nextPlan
                  ? `Upgrade to ${nextPlan} for ${upgrade.sites} sites, or remove a site you no longer audit.`
                  : "Need more sites? Contact us about a plan that fits, or remove a site you no longer audit."}
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel>Not now</AlertDialogCancel>
          <Button variant="outline" onClick={() => go("/subscription#sites")}>
            Remove a site
          </Button>
          {nextPlan ? (
            <Button onClick={() => go("/subscription#plans")}>Upgrade to {nextPlan}</Button>
          ) : (
            <Button onClick={() => go("/contact")}>Contact us</Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default SiteLimitDialog;
