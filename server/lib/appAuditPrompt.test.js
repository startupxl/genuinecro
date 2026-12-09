import { describe, it, expect } from "vitest";
import { buildAppAuditPrompt, buildFlowJourneyPrompt } from "./appAuditPrompt.js";

describe("buildAppAuditPrompt", () => {
  it("includes the screen label when provided", () => {
    const prompt = buildAppAuditPrompt("Onboarding Step 2", "");
    expect(prompt).toContain("Onboarding Step 2");
  });

  it("omits a label mention when none is provided", () => {
    const prompt = buildAppAuditPrompt("", "");
    expect(prompt.toLowerCase()).not.toContain('— ""');
  });

  it("includes the user's context about what the screen should let them do, when provided", () => {
    const prompt = buildAppAuditPrompt("Dashboard", "Let a new user create their first project");
    expect(prompt).toContain("Let a new user create their first project");
  });

  it("covers the core in-app UX categories, not marketing-page criteria", () => {
    const prompt = buildAppAuditPrompt("", "");
    const lower = prompt.toLowerCase();
    expect(lower).toContain("onboarding");
    expect(lower).toContain("empty state");
    expect(lower).toContain("discoverab");
    expect(lower).toContain("navigation");
    expect(lower).toContain("upgrade");
    expect(lower).not.toContain("checkout");
    expect(lower).not.toContain("cart abandonment");
  });

  it("tells the model there's no DOM selector, only a visual location", () => {
    const prompt = buildAppAuditPrompt("", "");
    expect(prompt.toLowerCase()).toContain("location");
  });

  it("asks for a JSON response with conversionScore, grade, topIssues, and frictionPoints", () => {
    const prompt = buildAppAuditPrompt("", "");
    expect(prompt).toContain("\"conversionScore\"");
    expect(prompt).toContain("\"grade\"");
    expect(prompt).toContain("\"topIssues\"");
    expect(prompt).toContain("\"frictionPoints\"");
  });
});

describe("buildAppAuditPrompt inside a flow", () => {
  it("says which step of which flow the screen is", () => {
    const prompt = buildAppAuditPrompt("Settings", "", { index: 3, total: 6, flowName: "Onboarding" });
    expect(prompt).toContain('step 3 of 6 in the flow "Onboarding"');
  });

  it("has no step clause outside a flow", () => {
    expect(buildAppAuditPrompt("Settings", "")).not.toMatch(/step \d+ of \d+/);
  });
});

describe("buildFlowJourneyPrompt", () => {
  const prompt = buildFlowJourneyPrompt("Onboarding", "Create a first project", ["Welcome", "Sign up", "Dashboard"]);
  const lower = prompt.toLowerCase();

  it("lists the steps in order so the model can map images to steps", () => {
    expect(prompt).toContain("Step 1: Welcome");
    expect(prompt).toContain("Step 2: Sign up");
    expect(prompt).toContain("Step 3: Dashboard");
    expect(prompt.indexOf("Step 1:")).toBeLessThan(prompt.indexOf("Step 3:"));
  });

  it("includes the flow name and goal", () => {
    expect(prompt).toContain("Onboarding");
    expect(prompt).toContain("Create a first project");
  });

  it("focuses on the journey across screens", () => {
    expect(lower).toContain("drop-off");
    expect(lower).toContain("dead end");
    expect(lower).toContain("back");
    expect(lower).toContain("inconsistent");
    expect(lower).toContain("too many steps");
  });

  it("asks for journeyScore and findings tied to the steps they span", () => {
    expect(prompt).toContain('"journeyScore"');
    expect(prompt).toContain('"fromStep"');
    expect(prompt).toContain('"toStep"');
    expect(prompt).toContain("user-journey");
  });

  it("keeps the rule against invented numbers", () => {
    expect(lower).toMatch(/no numbers, percentages or money figures/);
    expect(lower).toContain("do not invent statistics");
  });
});
