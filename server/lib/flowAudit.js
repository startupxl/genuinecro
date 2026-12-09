import { buildAppAuditPrompt, buildFlowJourneyPrompt } from "./appAuditPrompt.js";
import { callOpenAIVision, callOpenAIVisionMulti } from "./openai.js";
import { sanitizeExpectedEffect } from "./expectedEffect.js";
import { saveScreenshot } from "./screenshotStorage.js";

// App audit "Flow" mode: 2–8 ordered screens. Each screen gets its own vision
// call (same review as a single-screen audit, told which step it is), and one
// low-detail call over every frame reviews the journey between them. All run
// in parallel with a timeout so the request ends inside Hostinger's 120s cutoff.

export const FLOW_AI_TIMEOUT_MS = 100_000;
const JOURNEY_CATEGORIES = new Set(["user-journey", "onboarding-friction", "navigation", "ux-clarity"]);
const EMPTY_AB_TEST = { testName: "", hypothesis: "", control: "", variant: "", metric: "", duration: "", durationRationale: "" };
export const FLOW_SOURCES = new Set(["design", "live"]);

const text = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");

// A live-app finding's test idea, in the abTest shape the report and the Test
// brief writer read. Durations stay empty: we don't estimate them. A hypothesis
// that claims an uplift figure is dropped, same rule as expected effects.
function toAbTest(idea, title) {
  if (!idea || typeof idea !== "object") return EMPTY_AB_TEST;
  const result = {
    testName: text(title),
    hypothesis: sanitizeExpectedEffect(text(idea.hypothesis)),
    control: text(idea.control),
    variant: text(idea.variant),
    metric: text(idea.metric),
    duration: "",
    durationRationale: "",
  };
  return result.hypothesis || result.variant ? result : EMPTY_AB_TEST;
}

const defaultDeps = { callOpenAIVision, callOpenAIVisionMulti, saveScreenshot };

const clampStep = (value, total, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), total) : fallback;
};
const score = (value) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null);

function basePoint(fp, id, selector, screenshotUrl, category, live) {
  return {
    id,
    category,
    severity: fp.severity || "med",
    title: fp.title || "Issue detected",
    description: fp.description || "",
    selector,
    fix: fp.fix || "",
    impactScore: fp.impactScore || 50,
    roiEstimate: sanitizeExpectedEffect(fp.roiEstimate),
    insightCluster: "",
    sourceCitation: null,
    screenshotUrl,
    abTest: live ? toAbTest(fp.abTest, fp.title || "Issue detected") : EMPTY_AB_TEST,
  };
}

// `timeoutMs` (default FLOW_AI_TIMEOUT_MS) lets the route pass the time left
// before the host's cutoff, once the upload itself has taken some of it.
export async function runFlowAudit({ flowName, context, steps, source, timeoutMs = FLOW_AI_TIMEOUT_MS }, deps = defaultDeps) {
  const flowSource = FLOW_SOURCES.has(source) ? source : "live";
  const live = flowSource === "live";
  const total = steps.length;
  const labels = steps.map((s) => s.label);

  const screenCalls = steps.map((s, i) =>
    deps.callOpenAIVision(
      buildAppAuditPrompt(s.label, context, { index: i + 1, total, flowName, source: flowSource }),
      s.imageDataUrl,
      { timeoutMs },
    ),
  );
  const journeyCall = deps.callOpenAIVisionMulti(
    buildFlowJourneyPrompt(flowName, context, labels, flowSource),
    steps.map((s) => s.imageDataUrl),
    { detail: "low", timeoutMs },
  );

  const [journeyOutcome, ...screenOutcomes] = await Promise.allSettled([journeyCall, ...screenCalls]);
  const all = [journeyOutcome, ...screenOutcomes];
  if (all.every((o) => o.status === "rejected")) {
    const reason = screenOutcomes[0]?.reason ?? journeyOutcome.reason;
    throw reason instanceof Error ? reason : new Error("Flow audit failed");
  }
  for (const o of all) if (o.status === "rejected") console.error("Flow audit: one AI call failed:", o.reason?.message);

  // Saved only once there's a result to show, like single-screen audits.
  const urls = steps.map((s) => deps.saveScreenshot(s.imageDataUrl));

  const journey = journeyOutcome.status === "fulfilled" ? journeyOutcome.value || {} : null;
  const screens = screenOutcomes.map((o) => (o.status === "fulfilled" ? o.value || {} : null));

  const journeyPoints = (journey?.frictionPoints || []).map((fp, n) => {
    const from = clampStep(fp.fromStep, total, 1);
    const to = Math.max(from, clampStep(fp.toStep, total, from));
    const span = from === to ? `Step ${from}` : `Step ${from} → ${to}`;
    const category = JOURNEY_CATEGORIES.has(fp.category) ? fp.category : "user-journey";
    return basePoint(fp, `j-${n + 1}`, `Journey · ${span}`, urls[from - 1], category, live);
  });

  const screenPoints = screens.flatMap((data, i) =>
    (data?.frictionPoints || []).map((fp, n) =>
      basePoint(fp, `s${i + 1}-${n + 1}`, `Step ${i + 1} · ${labels[i]} — ${fp.location || "screen"}`, urls[i], fp.category || "ux-clarity", live),
    ),
  );

  const flowSteps = steps.map((s, i) => ({ step: i + 1, label: s.label, screenshotUrl: urls[i], score: screens[i] ? score(screens[i].conversionScore) : null }));
  const screenScores = flowSteps.map((s) => s.score).filter((s) => s !== null);
  const screenMean = screenScores.length ? screenScores.reduce((a, b) => a + b, 0) / screenScores.length : null;
  const journeyScore = journey ? score(journey.journeyScore) : null;
  const overall =
    screenMean !== null && journeyScore !== null
      ? Math.round(screenMean * 0.5 + journeyScore * 0.5)
      : Math.round(journeyScore ?? screenMean ?? 50);

  const topIssues = [...new Set([...(journey?.topIssues || []), ...screens.flatMap((d) => d?.topIssues || [])])].slice(0, 8);

  return {
    url: flowName,
    timestamp: new Date().toISOString(),
    device: "desktop",
    analysisType: "app-flow",
    flowSource,
    screenshotUrl: urls[0],
    conversionScore: overall,
    grade: journey?.grade || screens.find((d) => d?.grade)?.grade || "Needs Optimization",
    topIssues,
    insightSummary: {},
    frictionPoints: [...journeyPoints, ...screenPoints],
    flowSteps,
    skippedSteps: flowSteps.filter((s, i) => !screens[i]).map((s) => s.step),
    journeyAnalyzed: !!journey,
    benchmark: {
      overallScore: overall,
      // Same placeholder markers single-screen app audits use (see PR notes).
      industryAvg: 55,
      topQuartile: 78,
      categoryScores: {},
    },
  };
}
