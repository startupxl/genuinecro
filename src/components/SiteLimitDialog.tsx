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
 * because the site would need a slot the plan doesn't have. Offers what the
 * plan allows: buy an extra site (Pro, Agency), upgrade (Free, Pro), or remove
 * a site.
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
  const { domain, plan, sites, canBuyExtraSites, canUpgrade, extraSitePrice } = details;
  const planName = capitalize(plan);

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
                {canBuyExtraSites
                  ? `Add an extra site for $${extraSitePrice}/mo${canUpgrade ? ", upgrade to Agency for 10 sites" : ""}, or remove a site you no longer audit.`
                  : "Upgrade to Pro for 3 sites, or remove the site you have to audit this one instead."}
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel>Not now</AlertDialogCancel>
          <Button variant="outline" onClick={() => go("/subscription#sites")}>
            Remove a site
          </Button>
          {canUpgrade && (
            <Button variant={canBuyExtraSites ? "outline" : "default"} onClick={() => go("/subscription")}>
              {plan === "free" ? "Upgrade to Pro" : "See plans"}
            </Button>
          )}
          {canBuyExtraSites && (
            <Button onClick={() => go("/subscription#sites")}>Add an extra site</Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default SiteLimitDialog;
