import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { useUsageTracking } from "@/hooks/useUsageTracking";
import { extractCategoryScores, detectPageType } from "@/lib/mockData";
import { runMergedAudit } from "@/lib/mergedAudit";
import { createActionItems } from "@/lib/firebase/actionItems";
import { createScanJob, completeScanJob } from "@/lib/firebase/scanJobs";
import { getSiteSettings } from "@/lib/firebase/siteSettings";
import { getDomain } from "@/lib/dashboardMetrics";
import type { ConversionGoal } from "@/lib/conversionGoals";
import ConversionGoalSelect from "@/components/ConversionGoalSelect";
import { toast } from "sonner";

function isGoalComplete(goal: ConversionGoal | null): boolean {
  if (!goal) return false;
  return goal.type !== "custom" || !!goal.customLabel?.trim();
}

interface NewAuditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const NewAuditModal = ({ open, onOpenChange }: NewAuditModalProps) => {
  const { user } = useAuth();
  const { trackAnalysis } = useUsageTracking();
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [goal, setGoal] = useState<ConversionGoal | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const handleAnalyze = async () => {
    if (!user || !url.trim() || !isGoalComplete(goal)) return;

    let formatted = url.trim();
    if (!formatted.startsWith("http://") && !formatted.startsWith("https://")) {
      formatted = `https://${formatted}`;
    }
    const type = detectPageType(formatted);

    setIsRunning(true);
    const jobId = await createScanJob(user.uid, formatted, type, device);

    try {
      // Site type is optional context: never let a settings read block the audit.
      const siteSettings = await getSiteSettings(user.uid, getDomain(formatted)).catch(() => null);
      const result = await runMergedAudit(formatted, type, device, goal, siteSettings?.siteType);

      const analysisId = await trackAnalysis(
        formatted,
        type,
        device,
        result.conversionScore,
        extractCategoryScores(result.benchmark),
        result.technicalScore ?? undefined,
        goal ?? undefined
      );
      await createActionItems(user.uid, formatted, type, result.frictionPoints);

      setUrl("");
      setGoal(null);
      onOpenChange(false);
      if (analysisId) navigate(`/audits/${analysisId}`);
    } catch (err) {
      console.error("Analysis failed:", err);
      toast.error("Couldn’t analyze that page", {
        description: err instanceof Error ? err.message : "Check the link and try again.",
      });
    } finally {
      await completeScanJob(jobId);
      setIsRunning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New audit</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com"
            disabled={isRunning}
            className="field w-full"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDevice("desktop")}
              disabled={isRunning}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                device === "desktop" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}
            >
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setDevice("mobile")}
              disabled={isRunning}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                device === "mobile" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}
            >
              Mobile
            </button>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">
              What should visitors do on this page?
            </label>
            <ConversionGoalSelect value={goal} onChange={setGoal} disabled={isRunning} />
          </div>
          <button
            onClick={handleAnalyze}
            disabled={isRunning || !url.trim() || !isGoalComplete(goal)}
            className="w-full h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors active:translate-y-px disabled:opacity-50"
          >
            {isRunning ? "Analyzing…" : "Analyze"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default NewAuditModal;
