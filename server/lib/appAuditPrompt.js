// Flow screens are either design frames (e.g. Figma) or the live product.
// Live screens get an A/B test idea per finding; design frames get fixes to
// make before building. Test ideas carry no durations or uplift figures.
const SOURCE_CLAUSE = {
  design:
    "These screens are design frames (for example from Figma) of a flow that isn't built yet or is being redesigned. Recommend fixes to make in the design; where a fix is uncertain, say it's worth a quick usability test before it's built.",
  live:
    "These screens are screenshots of the live product. Recommend fixes as changes that could be A/B tested against the current version.",
};

const AB_TEST_FIELD = `,
      "abTest": {
        "hypothesis": "If we make this change, then this behaviour will improve, because of this reason (no numbers or percentages)",
        "control": "what the current screen does",
        "variant": "the change to test",
        "metric": "the one metric that would show it worked, e.g. Sign-up completion rate (a name, not a target)"
      }`;
const AB_TEST_RULE = "\n\nFor each finding also give an abTest idea. No durations, sample sizes, uplift estimates or other numbers in it.";

// `step` ({ index, total, flowName, source? }) is set when the screen is one step of an
// App audit flow; the journey across steps is judged by buildFlowJourneyPrompt.
export function buildAppAuditPrompt(screenLabel, context, step) {
  const labelClause = screenLabel ? ` — "${screenLabel}"` : "";
  const stepClause = step ? ` This is step ${step.index} of ${step.total} in the flow "${step.flowName}"; judge this screen on its own (another reviewer covers the journey between screens).` : "";
  const sourceClause = step?.source && SOURCE_CLAUSE[step.source] ? ` ${SOURCE_CLAUSE[step.source]}` : "";
  const live = step?.source === "live";
  const goalLabel = step ? "What this flow should let the user do" : "What this screen should let the user do";
  const contextClause = context ? `\n\n${goalLabel}: ${context}` : "";

  return `You are a senior product designer and UX researcher reviewing a screenshot of an authenticated in-app screen from a SaaS product${labelClause}.${stepClause}${sourceClause}${contextClause}

Look at the screenshot directly and evaluate the PRODUCT EXPERIENCE, not marketing conversion. Focus on:
- Onboarding friction: is it clear what to do next, is progress visible, does the empty state guide the user toward value or just look blank/broken
- Feature discoverability: are important features/actions visible and findable, or buried
- Navigation complexity: is the information architecture clear, are there too many competing paths
- Upgrade/paywall clarity: if there's an upgrade prompt or locked feature, is it clear why and what they'd get
- Settings findability and clarity
- Visual hierarchy and clutter: is the most important action or information easy to find at a glance
- Trust and polish: does the screen look reliable, professional, and error-free

For each issue, describe its LOCATION in the screenshot (e.g. "top-right upgrade banner", "empty state in the main content area") since there's no DOM selector for a screenshot — only what's visible in the image.

Return ONLY valid JSON:
{
  "conversionScore": 0-100 (overall product-experience quality of this screen),
  "grade": "one of: Excellent, Good, Needs Optimization, Poor",
  "topIssues": ["short issue titles, most impactful first"],
  "frictionPoints": [
    {
      "category": "one of: onboarding-friction, feature-presentation, navigation, ux-clarity, engagement, content-hierarchy, trust-credibility, accessibility, visual",
      "severity": "high, med, or low",
      "title": "short issue title",
      "description": "what's wrong and why it hurts the product experience",
      "location": "where in the screenshot this issue is",
      "fix": "a concrete, specific fix",
      "impactScore": 0-100,
      "roiEstimate": "a short plain-English description of the expected effect of fixing this, with no numbers, percentages or money figures"${live ? AB_TEST_FIELD : ""}
    }
  ]
}${live ? AB_TEST_RULE : ""}`;
}

// Journey-level review of a whole flow. The images arrive in step order, one
// per step; per-screen issues are covered by buildAppAuditPrompt, so this asks
// only for what can be seen ACROSS screens.
export function buildFlowJourneyPrompt(flowName, context, labels, source) {
  const live = source === "live";
  const sourceClause = SOURCE_CLAUSE[source] ? `\n\n${SOURCE_CLAUSE[source]}` : "";
  const steps = labels.map((label, i) => `Step ${i + 1}: ${label || "Untitled screen"}`).join("\n");
  const goalClause = context ? `\n\nWhat this flow should let the user do: ${context}` : "";

  return `You are a senior product designer and UX researcher reviewing a user flow in a SaaS product: "${flowName}". You are given ${labels.length} screenshots, one per step, in this order:
${steps}${sourceClause}${goalClause}

Judge the JOURNEY across these screens, not the polish of any single screen (another reviewer covers each screen on its own). Look for:
- Drop-off risk between steps: where a user is likely to stop, hesitate or lose confidence moving from one screen to the next
- Dead ends: screens with no clear next action, or no way back or out (missing back, cancel, close or skip paths)
- Broken expectations: a button or link whose label doesn't match the screen it leads to
- Inconsistent patterns across screens: navigation, button placement, styling, terminology or layout that changes from step to step
- Too many steps to reach the goal: steps that could be merged, removed, deferred or pre-filled
- Progress and orientation: can the user tell where they are, how much is left, and what they've done
- Gaps in the flow: a step that seems to be missing between two screens

Only report what the screenshots show. Do not invent statistics, benchmarks or user research.

Return ONLY valid JSON:
{
  "journeyScore": 0-100 (overall quality of the journey across the screens),
  "grade": "one of: Excellent, Good, Needs Optimization, Poor",
  "topIssues": ["short issue titles, most impactful first"],
  "frictionPoints": [
    {
      "category": "one of: user-journey, onboarding-friction, navigation, ux-clarity",
      "severity": "high, med, or low",
      "title": "short issue title",
      "description": "what's wrong across the screens and why it hurts the journey",
      "fromStep": the step number where the problem starts (1-${labels.length}),
      "toStep": the step number where it ends (same as fromStep if it's within one step),
      "fix": "a concrete, specific fix",
      "impactScore": 0-100,
      "roiEstimate": "a short plain-English description of the expected effect of fixing this, with no numbers, percentages or money figures"${live ? AB_TEST_FIELD : ""}
    }
  ]
}${live ? AB_TEST_RULE : ""}`;
}
