import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useNavigate } from "react-router-dom";

interface UpgradeWallProps {
  used: number;
  limit: number;
  isAnon: boolean;
  onSignIn?: () => void;
}

// Plan facts must match Subscription.tsx and useUsageTracking's limits (free account: 3 audits every 30 days; Pro: 250 a month).
const upgradeReasons = {
  anon: {
    title: "That was your free audit",
    subtitle: "Create a free account to run more. No card needed.",
    cta: "Create a free account",
  },
  free: {
    title: "You’ve used all your audits",
    subtitle: "Pro gives you 250 audits a month, plus mobile and side-by-side comparison, exports and the experiment workbench.",
    cta: "See plans",
  },
};

const UpgradeWall = ({ used, limit, isAnon, onSignIn }: UpgradeWallProps) => {
  const navigate = useNavigate();
  const variant = isAnon ? "anon" : "free";
  const { title, subtitle, cta } = upgradeReasons[variant];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4">
      <Card className="max-w-md w-full border-primary/20 shadow-lg">
        <CardContent className="pt-8 pb-6 px-6 space-y-5 text-center">
          <div className="space-y-2">
            <h2 className="font-display text-2xl leading-tight text-foreground">{title}</h2>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Audits used</span>
              <span className="font-medium text-foreground tabular-nums">{used} of {limit}</span>
            </div>
            <Progress value={100} className="h-1.5" />
          </div>

          {isAnon ? (
            <Button className="w-full" onClick={onSignIn}>
              {cta}
            </Button>
          ) : (
            <Button className="w-full" onClick={() => navigate("/subscription")}>
              {cta}
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default UpgradeWall;
