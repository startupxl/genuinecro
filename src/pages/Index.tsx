import { useState, useCallback, useEffect, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import { useLocation } from "react-router-dom";
import LandingView from "@/components/LandingView";
import AnalysisView from "@/components/AnalysisView";
import ComparisonView from "@/components/ComparisonView";
import AuthPage from "@/components/AuthPage";
import UpgradeWall from "@/components/UpgradeWall";
import { extractCategoryScores, type AnalysisResult, type AnalysisType } from "@/lib/mockData";
import { analyzeUrl } from "@/lib/api/analyze";
import { useAuth } from "@/hooks/useAuth";
import { useUsageTracking } from "@/hooks/useUsageTracking";
import { createActionItems } from "@/lib/firebase/actionItems";
import { createScanJob, completeScanJob } from "@/lib/firebase/scanJobs";
import { computeGoalWeightedScore, type ConversionGoal } from "@/lib/conversionGoals";
import { parsePrefillUrl } from "@/lib/prefillUrl";
import { toast } from "sonner";

function applyGoalWeighting(data: AnalysisResult, goal?: ConversionGoal): AnalysisResult {
  if (!goal) return data;
  const categoryScores = extractCategoryScores(data.benchmark);
  const weightedScore = Object.keys(categoryScores).length > 0
    ? computeGoalWeightedScore(categoryScores, goal)
    : (data.conversionScore ?? data.benchmark.overallScore);
  return {
    ...data,
    conversionScore: weightedScore,
    benchmark: { ...data.benchmark, overallScore: weightedScore },
    conversionGoal: goal,
  };
}

const Index = () => {
  const { user, loading: authLoading } = useAuth();
  const { usage, trackAnalysis } = useUsageTracking();
  const location = useLocation();
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [comparisonResults, setComparisonResults] = useState<{ desktop: AnalysisResult; mobile: AnalysisResult } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState("");
  const [showAuth, setShowAuth] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [showUpgradeWall, setShowUpgradeWall] = useState(false);
  const recordedResultRef = useRef<AnalysisResult | null>(null);

  useEffect(() => {
    if (location.state?.analysisResult) {
      setResult(location.state.analysisResult);
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  useEffect(() => {
    const pending = result ?? comparisonResults?.desktop ?? null;
    if (!user || !pending || recordedResultRef.current === pending) return;
    recordedResultRef.current = pending;
    (async () => {
      await trackAnalysis(pending.url, pending.analysisType, pending.device, pending.conversionScore ?? pending.benchmark.overallScore, extractCategoryScores(pending.benchmark));
      await createActionItems(user.uid, pending.url, pending.analysisType, pending.frictionPoints);
    })();
  }, [user, result, comparisonResults, trackAnalysis]);

  const handleAnalyze = useCallback(async (
    url: string,
    type: AnalysisType = "homepage",
    device: "desktop" | "mobile" | "both" = "desktop",
    goal?: ConversionGoal
  ) => {
    if (usage.requiresAuth) {
      setAuthMessage("That was your free audit. Create a free account to keep going.");
      setShowAuth(true);
      return;
    }
    if (usage.requiresPaid) {
      setShowUpgradeWall(true);
      return;
    }

    let formatted = url;
    if (!formatted.startsWith("http://") && !formatted.startsWith("https://")) {
      formatted = `https://${formatted}`;
    }
    setIsAnalyzing(true);
    setResult(null);
    setComparisonResults(null);

    const jobId = user ? await createScanJob(user.uid, formatted, type, device) : null;

    try {
      if (device === "both") {
        setProgress("Reading the desktop and mobile versions…");
        const [desktopRaw, mobileRaw] = await Promise.all([
          analyzeUrl(formatted, type, "desktop"),
          analyzeUrl(formatted, type, "mobile"),
        ]);
        const desktopData = applyGoalWeighting(desktopRaw, goal);
        const mobileData = applyGoalWeighting(mobileRaw, goal);
        setComparisonResults({ desktop: desktopData, mobile: mobileData });
        if (user) recordedResultRef.current = desktopData;
        // Desktop + mobile is two audits (the server charges each version).
        await trackAnalysis(formatted, type, "desktop", desktopData.conversionScore ?? desktopData.benchmark.overallScore, extractCategoryScores(desktopData.benchmark), undefined, goal, 1);
        if (user) await createActionItems(user.uid, formatted, type, desktopData.frictionPoints);
        toast.success(`${desktopData.frictionPoints.length} issues on desktop, ${mobileData.frictionPoints.length} on mobile`);
      } else {
        setProgress(`Reading the ${device} version of the page…`);
        const data = applyGoalWeighting(await analyzeUrl(formatted, type, device), goal);
        setResult(data);
        if (user) recordedResultRef.current = data;
        await trackAnalysis(formatted, type, device, data.conversionScore ?? data.benchmark.overallScore, extractCategoryScores(data.benchmark), undefined, goal);
        if (user) await createActionItems(user.uid, formatted, type, data.frictionPoints);
        toast.success(`${data.frictionPoints.length} issues found on ${device}`);
      }
    } catch (err) {
      console.error("Analysis failed:", err);
      toast.error("Couldn’t analyze that page", {
        description: err instanceof Error ? err.message : "Check the link and try again.",
      });
    } finally {
      await completeScanJob(jobId);
      setIsAnalyzing(false);
      setProgress("");
    }
  }, [usage, trackAnalysis, user]);

  const goHome = () => {
    setResult(null);
    setComparisonResults(null);
  };

  const openSignIn = () => {
    setAuthMessage("");
    setShowAuth(true);
  };

  if (showAuth && !user) {
    return <AuthPage onBack={() => setShowAuth(false)} message={authMessage} />;
  }

  if (comparisonResults && !isAnalyzing) {
    if (!user) {
      return (
        <AuthPage
          onBack={goHome}
          message="Your results are ready. Create a free account to see them."
          initialMode="signup"
        />
      );
    }
    return (
      <ComparisonView
        desktopResult={comparisonResults.desktop}
        mobileResult={comparisonResults.mobile}
        onBack={goHome}
        onGoHome={goHome}
      />
    );
  }

  if (result && !isAnalyzing) {
    if (!user) {
      return (
        <AuthPage
          onBack={goHome}
          message="Your results are ready. Create a free account to see them."
          initialMode="signup"
        />
      );
    }
    return (
      <AnalysisView
        result={result}
        onNewAnalysis={(url) => handleAnalyze(url, result.analysisType, result.device, result.conversionGoal)}
        onGoHome={goHome}
      />
    );
  }

  if (isAnalyzing) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <div className="text-center">
          <h2 className="text-sm font-medium text-foreground mb-2">Marking up your page…</h2>
          <div className="w-48 h-1 bg-secondary rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full animate-pulse"
              style={{ width: "60%", transition: "width 1s cubic-bezier(0.25, 0.1, 0.25, 1)" }}
            />
          </div>
          <p className="text-xs text-muted-foreground mt-3">{progress}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {showUpgradeWall && (
        <UpgradeWall
          used={usage.used}
          limit={usage.limit}
          isAnon={!user}
          onSignIn={() => {
            setShowUpgradeWall(false);
            openSignIn();
          }}
        />
      )}
      <AnimatePresence mode="wait">
        <LandingView
          initialUrl={location.state?.prefillUrl ?? parsePrefillUrl(location.search)}
          onAnalyze={handleAnalyze}
          usage={usage}
          user={user}
          onSignIn={openSignIn}
        />
      </AnimatePresence>
    </>
  );
};

export default Index;
