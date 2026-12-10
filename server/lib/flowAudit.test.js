import { describe, it, expect, vi } from "vitest";
import { runFlowAudit, FLOW_AI_TIMEOUT_MS } from "./flowAudit.js";

const img = (n) => `data:image/jpeg;base64,IMG${n}`;
const steps = [
  { label: "Welcome", imageDataUrl: img(1) },
  { label: "Sign up", imageDataUrl: img(2) },
  { label: "Dashboard", imageDataUrl: img(3) },
];

const screenFinding = (title) => ({
  category: "ux-clarity",
  severity: "med",
  title,
  description: "d",
  location: "top bar",
  fix: "f",
  impactScore: 40,
  roiEstimate: "Fewer users get stuck",
});

function makeDeps({ screen, journey } = {}) {
  let saved = 0;
  return {
    callOpenAIVision: vi.fn(screen ?? (async (prompt) => ({ conversionScore: 60, topIssues: ["Screen issue"], frictionPoints: [screenFinding(`issue for ${prompt.match(/"(.*?)"/)?.[1]}`)] }))),
    callOpenAIVisionMulti: vi.fn(journey ?? (async () => ({
      journeyScore: 40,
      grade: "Poor",
      topIssues: ["Sign up is a dead end"],
      frictionPoints: [{
        category: "user-journey",
        severity: "high",
        title: "No way back from sign up",
        description: "d",
        fromStep: 2,
        toStep: 3,
        fix: "f",
        impactScore: 80,
        roiEstimate: "Could increase activation by 20%",
      }],
    }))),
    saveScreenshot: vi.fn(() => `/uploads/app-audits/frame-${++saved}.jpg`),
  };
}

describe("runFlowAudit", () => {
  it("runs one screen call per step and one low-detail journey call over every frame, each with a timeout", async () => {
    const deps = makeDeps();
    await runFlowAudit({ flowName: "Onboarding", context: "Create a project", steps }, deps);

    expect(deps.callOpenAIVision).toHaveBeenCalledTimes(3);
    expect(deps.callOpenAIVision.mock.calls[1][0]).toContain('step 2 of 3 in the flow "Onboarding"');
    expect(deps.callOpenAIVision.mock.calls[1][1]).toBe(img(2));
    expect(deps.callOpenAIVision.mock.calls[1][2]).toEqual({ timeoutMs: FLOW_AI_TIMEOUT_MS });

    expect(deps.callOpenAIVisionMulti).toHaveBeenCalledTimes(1);
    const [prompt, images, opts] = deps.callOpenAIVisionMulti.mock.calls[0];
    expect(prompt).toContain("Step 2: Sign up");
    expect(images).toEqual([img(1), img(2), img(3)]);
    expect(opts).toEqual({ detail: "low", timeoutMs: FLOW_AI_TIMEOUT_MS });
  });

  it("returns an app-flow result with numbered steps, their frames and scores", async () => {
    const result = await runFlowAudit({ flowName: "Onboarding", context: "", steps }, makeDeps());
    expect(result.analysisType).toBe("app-flow");
    expect(result.url).toBe("Onboarding");
    expect(result.screenshotUrl).toBe("/uploads/app-audits/frame-1.jpg");
    expect(result.flowSteps).toEqual([
      { step: 1, label: "Welcome", screenshotUrl: "/uploads/app-audits/frame-1.jpg", score: 60 },
      { step: 2, label: "Sign up", screenshotUrl: "/uploads/app-audits/frame-2.jpg", score: 60 },
      { step: 3, label: "Dashboard", screenshotUrl: "/uploads/app-audits/frame-3.jpg", score: 60 },
    ]);
    expect(result.skippedSteps).toEqual([]);
    expect(result.journeyAnalyzed).toBe(true);
    // half the screens' mean (60), half the journey score (40)
    expect(result.conversionScore).toBe(50);
    expect(result.benchmark.overallScore).toBe(50);
  });

  it("labels screen findings with their step and frame", async () => {
    const result = await runFlowAudit({ flowName: "Onboarding", context: "", steps }, makeDeps());
    const step3 = result.frictionPoints.find((fp) => fp.id === "s3-1");
    expect(step3.selector).toBe("Step 3 · Dashboard — top bar");
    expect(step3.screenshotUrl).toBe("/uploads/app-audits/frame-3.jpg");
  });

  it("files journey findings under user-journey with the steps they span, the from-step's frame, and no invented figures", async () => {
    const result = await runFlowAudit({ flowName: "Onboarding", context: "", steps }, makeDeps());
    const journey = result.frictionPoints[0];
    expect(journey.id).toBe("j-1");
    expect(journey.category).toBe("user-journey");
    expect(journey.selector).toBe("Journey · Step 2 → 3");
    expect(journey.screenshotUrl).toBe("/uploads/app-audits/frame-2.jpg");
    expect(journey.roiEstimate).toBe("");
  });

  it("clamps out-of-range steps and unknown categories from the model", async () => {
    const deps = makeDeps({
      journey: async () => ({ journeyScore: 50, frictionPoints: [{ category: "pricing", title: "t", fromStep: 0, toStep: 99 }] }),
    });
    const result = await runFlowAudit({ flowName: "F", context: "", steps }, deps);
    const journey = result.frictionPoints[0];
    expect(journey.category).toBe("user-journey");
    expect(journey.selector).toBe("Journey · Step 1 → 3");
  });

  it("still returns a result when one screen call fails, listing that step as skipped", async () => {
    const deps = makeDeps({
      screen: async (prompt) => {
        if (prompt.includes("step 2 of 3")) throw new Error("AI analysis timed out");
        return { conversionScore: 70, frictionPoints: [screenFinding("x")] };
      },
    });
    const result = await runFlowAudit({ flowName: "F", context: "", steps }, deps);
    expect(result.skippedSteps).toEqual([2]);
    expect(result.flowSteps[1].score).toBeNull();
    expect(result.frictionPoints.some((fp) => fp.id.startsWith("s2-"))).toBe(false);
    expect(result.frictionPoints.some((fp) => fp.id.startsWith("s1-"))).toBe(true);
  });

  it("falls back to the screens' scores when the journey call fails", async () => {
    const deps = makeDeps({ journey: async () => { throw new Error("boom"); } });
    const result = await runFlowAudit({ flowName: "F", context: "", steps }, deps);
    expect(result.journeyAnalyzed).toBe(false);
    expect(result.conversionScore).toBe(60);
  });

  it("throws, saving no frames, when every AI call fails", async () => {
    const fail = async () => { throw new Error("AI unavailable"); };
    const deps = makeDeps({ screen: fail, journey: fail });
    await expect(runFlowAudit({ flowName: "F", context: "", steps }, deps)).rejects.toThrow("AI unavailable");
    expect(deps.saveScreenshot).not.toHaveBeenCalled();
  });

  it("passes the source to both prompts and returns it on the result", async () => {
    const deps = makeDeps();
    const result = await runFlowAudit({ flowName: "F", context: "", steps, source: "live" }, deps);
    expect(deps.callOpenAIVisionMulti.mock.calls[0][0].toLowerCase()).toContain("live product");
    expect(deps.callOpenAIVision.mock.calls[0][0]).toContain('"abTest"');
    expect(result.flowSource).toBe("live");
  });

  it("turns a live-app finding's test idea into its abTest, without durations or uplift claims", async () => {
    const deps = makeDeps({
      journey: async () => ({
        journeyScore: 50,
        frictionPoints: [{
          title: "No way back from sign up", fromStep: 2, toStep: 3,
          abTest: { hypothesis: "Adding a back link will lift completion by 15%", control: "No back link", variant: "Back link top-left", metric: "Sign-up completion rate" },
        }, {
          title: "Button moves", fromStep: 1, toStep: 2,
          abTest: { hypothesis: "Keeping the button in one place reduces hesitation", control: "Moves", variant: "Fixed", metric: "Step 2 completion" },
        }],
      }),
    });
    const result = await runFlowAudit({ flowName: "F", context: "", steps, source: "live" }, deps);
    expect(result.frictionPoints[0].abTest).toEqual({
      testName: "No way back from sign up", hypothesis: "", control: "No back link", variant: "Back link top-left",
      metric: "Sign-up completion rate", duration: "", durationRationale: "",
    });
    expect(result.frictionPoints[1].abTest.hypothesis).toBe("Keeping the button in one place reduces hesitation");
  });

  it("gives design frames no A/B test, and defaults an unknown source to live", async () => {
    const design = await runFlowAudit({ flowName: "F", context: "", steps, source: "design" }, makeDeps());
    expect(design.flowSource).toBe("design");
    expect(design.frictionPoints.every((fp) => fp.abTest.hypothesis === "")).toBe(true);
    const unknown = await runFlowAudit({ flowName: "F", context: "", steps }, makeDeps());
    expect(unknown.flowSource).toBe("live");
  });

  it("uses a shorter timeout when the route passes one", async () => {
    const deps = makeDeps();
    await runFlowAudit({ flowName: "F", context: "", steps, timeoutMs: 40_000 }, deps);
    expect(deps.callOpenAIVision.mock.calls[0][2]).toEqual({ timeoutMs: 40_000 });
    expect(deps.callOpenAIVisionMulti.mock.calls[0][2]).toEqual({ detail: "low", timeoutMs: 40_000 });
  });

  it("carries no placeholder average or top-quartile figures", async () => {
    const result = await runFlowAudit({ flowName: "Onboarding", context: "", steps }, makeDeps());
    expect(result.benchmark).toEqual({ overallScore: result.conversionScore, categoryScores: {} });
  });
});
