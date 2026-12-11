import { CRITERIA_LIBRARY } from "./criteriaLibrary.js";

// ── Scoring categories mapped from the 100+ rule engine ──
export const SCORING_CATEGORIES = {
  "content-hierarchy": { weight: 0.10, label: "Content Hierarchy" },
  navigation: { weight: 0.10, label: "Navigation" },
  performance: { weight: 0.12, label: "Performance" },
  accessibility: { weight: 0.08, label: "Accessibility" },
  "visual-friction": { weight: 0.08, label: "Visual Friction" },
  "ux-friction": { weight: 0.12, label: "UX Friction" },
  "trust-credibility": { weight: 0.15, label: "Trust & Credibility" },
  "form-friction": { weight: 0.10, label: "Form Friction" },
  "cta-effectiveness": { weight: 0.10, label: "CTA Effectiveness" },
  "checkout-friction": { weight: 0.05, label: "Checkout Friction" },
};

// ── The 100+ rules organized by scoring category ──
const RULES_BY_CATEGORY = {
  "content-hierarchy": `## A. Content Hierarchy (10 rules)
Clear headline above fold; Value prop understood <5s; No jargon; Clear reading flow (Z/F pattern); No competing elements; Important info above fold; Font readability (size/contrast); No clutter; Info chunked; Content depth matches intent.`,
  navigation: `## B. Navigation (10 rules)
Simple nav (≤7 items); No dead-end pages; Easy back navigation; Breadcrumbs (product pages); Sticky nav; Ad → landing consistency; Keyword → headline alignment; Clear next step; Consistent tone; Geo relevance.`,
  performance: `## C. Performance (12 rules)
Load time <2.5s; FCP <1.8s; Mobile optimized; Images compressed; Lazy loading; No heavy blocking scripts; CDN usage; Minimal JS execution; No layout shifts (CLS); Server response <500ms; Page weight <2MB; Fonts optimized.`,
  accessibility: `## D. Accessibility (8 rules)
Mobile tap targets ≥44x44px with spacing; Sufficient color contrast (WCAG AA); Alt text on images; Keyboard navigable; Screen-reader friendly headings; No autoplay interruptions; Readable font sizes on mobile; Device-specific optimization.`,
  "visual-friction": `## E. Visual Friction (8 rules)
No aggressive interstitials; Popups not blocking CTA; No unexpected redirects; No broken links; No autoplay video with sound; No overlapping elements; Consistent visual language; No spammy popups early.`,
  "ux-friction": `## F. UX Friction (12 rules)
Too many choices avoided; Clear decision path; No conflicting CTAs; Minimal scrolling for action; Personalization; No irrelevant distractions; Offer relevance; No bait-and-switch; Product matches expectation; Audience targeting clear; Strong above-fold match; No unnecessary fields.`,
  "trust-credibility": `## G. Trust & Credibility (15 rules)
Customer reviews visible; Ratings displayed; Real testimonials; Trust badges (payment/security); HTTPS enforced; Clear return/refund policy; Contact info visible; Brand story available; Real product images; Social proof count; Media mentions; Guarantees; Verified reviews; FAQ section; Policy pages accessible.`,
  "form-friction": `## H. Form Friction (10 rules)
Fields ≤5; Autofill enabled; Guest checkout; No forced signup; Inline validation; Clear error messages; Mobile keyboard optimized; Dropdowns minimized; Progress indicator; No unnecessary fields.`,
  "cta-effectiveness": `## I. CTA Effectiveness (10 rules)
Primary CTA visible without scroll; Only 1 dominant CTA; Action-oriented CTA language; High CTA contrast; CTA repeated logically; Pricing visible and clear; Transparent pricing; No hidden fees; CTA stands out as the obvious next step; Forms look quick to complete.`,
  "checkout-friction": `## J. Checkout Friction (5 rules)
Shipping cost shown early; Taxes visible; Multiple payment options; Fast checkout (<3 steps); Save cart.`,
};

const RULES_REFERENCE = `
${Object.values(RULES_BY_CATEGORY).join("\n\n")}
`;

// A page audit asks the AI three smaller questions at once instead of one big
// one (server/lib/pageAudit.js): the wait is mostly the model writing its
// reply, so three replies a third as long arrive about three times sooner.
// Together the parts cover every scoring category exactly once.
export const ANALYSIS_PARTS = [
  {
    id: "messaging",
    focus: "messaging, navigation and calls to action",
    categories: ["content-hierarchy", "navigation", "cta-effectiveness"],
    messageConsistency: true,
  },
  {
    id: "trust",
    focus: "trust, forms and checkout",
    categories: ["trust-credibility", "form-friction", "checkout-friction"],
  },
  {
    id: "experience",
    focus: "speed, accessibility, visual distractions and the overall decision path",
    categories: ["performance", "accessibility", "visual-friction", "ux-friction"],
  },
];

// ── Analysis type → relevant emphasis ──
const ANALYSIS_TYPE_EMPHASIS = {
  homepage: "Focus heavily on Content Hierarchy (hero messaging, value prop), Navigation, and Trust & Credibility. Homepage is the gateway — visual hierarchy and clear CTA paths are critical.",
  "blog-content": "Focus on Content Hierarchy (readability, content structure, headings), UX Friction (content depth matching search intent), and Visual Friction (distraction-free reading experience, no aggressive interstitials).",
  checkout: "Focus heavily on Checkout Friction (payment options, shipping costs, save cart), Form Friction (fields, guest checkout), and Trust & Credibility (security badges, transparent pricing).",
  "lead-form": "Focus on Form Friction (field count, inline validation), Trust & Credibility (social proof, guarantees), and CTA Effectiveness (clear CTA, value exchange messaging).",
  "product-page": "Focus on Trust & Credibility (reviews, ratings, images, guarantees), Content Hierarchy (value proposition, feature presentation), and CTA Effectiveness (add-to-cart friction, decision complexity).",
  "landing-marketing": "Focus on Content Hierarchy (hero messaging, single dominant CTA), UX Friction (message consistency), and Trust & Credibility (social proof, testimonials). Conversion path should be tight.",
  "landing-paid-media": "Focus heavily on UX Friction (ad-to-page message consistency, keyword alignment), CTA Effectiveness (attention ratio, single CTA), and Performance (bounce prevention). Every element must reinforce the paid traffic's intent.",
};

const ANALYSIS_TYPE_LABELS = {
  homepage: "Homepage", "blog-content": "Blog / Content", checkout: "Checkout",
  "lead-form": "Lead / Form", "product-page": "Product Page",
  "landing-marketing": "Landing Page — Marketing", "landing-paid-media": "Landing Page — Paid Media",
};

const SITE_TYPE_LABELS = {
  ecommerce: "E-commerce", saas: "SaaS / Subscription", "lead-gen": "Lead Generation",
  content: "Content / Media", marketplace: "Marketplace", other: "Other",
};

function buildCriteriaSection(analysisType, categories = null) {
  const criteria = (CRITERIA_LIBRARY[analysisType] || []).filter((c) => !categories || categories.includes(c.category));
  if (!criteria.length) return "";

  const list = criteria
    .map((c) => `- [${c.id}] ${c.rule}: ${c.guidance} (Source: ${c.source})`)
    .join("\n");

  return `

## NAMED EVIDENCE-BASED CRITERIA
Check the page specifically against each of these named, sourced criteria. When a friction point you report matches one of these criteria, include a "sourceCitation" field on that friction point containing the exact Source text shown for it below. Not every finding needs to match one of these — only add "sourceCitation" when there's a genuine match; never invent a citation.
${list}`;
}

export function buildAnalysisPrompt(analysisType, markdown, url, device, siteType) {
  const typeLabel = ANALYSIS_TYPE_LABELS[analysisType] || analysisType;
  const emphasis = ANALYSIS_TYPE_EMPHASIS[analysisType] || ANALYSIS_TYPE_EMPHASIS.homepage;
  const criteriaSection = buildCriteriaSection(analysisType);
  const siteTypeLabel = SITE_TYPE_LABELS[siteType];

  const deviceContext = device === "mobile"
    ? "You are analyzing the MOBILE experience. Focus on touch targets (44px min), thumb-zone accessibility, mobile viewport issues, responsive layout, tap target spacing, text readability on small screens, mobile keyboard optimization, and cellular performance."
    : "You are analyzing the DESKTOP experience. Focus on mouse interactions, hover states, wide viewport layout, navigation hierarchy, F/Z pattern reading flow, and desktop UX patterns.";

  return `You are a world-class CRO (Conversion Rate Optimization) expert using a structured 100+ rule validation engine.

URL: ${url}
Page Type: ${typeLabel}
Device: ${device.toUpperCase()}
${siteTypeLabel ? `BUSINESS TYPE: ${siteTypeLabel} — weigh your findings and fix recommendations for what actually matters to this kind of business (e.g. checkout/payment trust matters more for e-commerce, lead capture and social proof matter more for lead-gen, pricing/plan clarity matters more for SaaS).\n` : ""}

${deviceContext}

## PAGE-TYPE EMPHASIS
${emphasis}

## SCORING SYSTEM (Lighthouse-style, 0–100)
Final Conversion Score = weighted sum:
${Object.entries(SCORING_CATEGORIES).map(([, c]) => `- ${c.label} × ${c.weight.toFixed(2)}`).join("\n")}

Severity mapping: 90–100 = Elite | 75–89 = Strong | 50–74 = Needs Optimization | 30–49 = High Friction | <30 = Broken

## PENALTY RULES
- If load time appears >4s → cap total score at 60
- If no trust signals found → reduce score by 20%
- If checkout has >3 steps or >5 form fields → cap Checkout Friction at 50

## THE 100+ RULE ENGINE — Evaluate against ALL of these:
${RULES_REFERENCE}
${criteriaSection}

## ANALYSIS INSTRUCTIONS
1. Evaluate the page content against EVERY relevant rule in the engine above
2. For each FAILED rule, generate a friction point
3. Use the scoring system to calculate category scores and an overall conversion score
4. Prioritize the TOP issues by revenue impact — not just a generic checklist
5. Be SPECIFIC, not generic. Instead of "Improve CTA" → "Your CTA sits below the fold on mobile, so visitors have to scroll before they can act"
6. Never put a number on the impact of a fix (no uplift %, multipliers or revenue figures) and never quote statistics you
   cannot see on the page. Uplift can only be measured by testing; describe the expected effect in plain words instead.
7. Group issues into insight clusters: Trust Gap, Clarity Gap, Effort Gap, Motivation Gap
8. For the A/B test "duration", never give a bare guess. Base it on two factors and say so in "durationRationale":
   (a) run for at least 1-2 full weeks regardless of traffic, to average out weekday/weekend behavior differences;
   (b) the test needs enough conversions per variant to trust the result — lower-traffic pages or smaller expected
   effects (judge from impactScore) need longer. You can't see this site's traffic or conversion rate, so never
   assume or quote one; say what the reader should check, e.g. "Run for at least two full weeks, and until each
   variant reaches the sample size the sample size calculator gives for your own conversion rate and the smallest
   lift worth acting on — longer if your traffic is low."
9. MESSAGE CONSISTENCY CHECK — separately from everything else, evaluate whether this page's own headline, subheadline,
   value proposition, and primary CTA tell ONE coherent story. Does the subheadline actually support the promise made
   in the headline? Does the CTA follow logically from the value proposition, or does it feel bolted on? Is the same
   core benefit restated consistently, or does the messaging drift/contradict itself as the visitor scrolls? File any
   internal inconsistency you find as a normal friction point (usually under "content-hierarchy" or "cta-effectiveness",
   insightCluster "Clarity Gap") — quote the actual headline/subheadline/CTA copy you're comparing, don't describe this
   generically.

For each friction point, provide:
- category: one of ${Object.keys(SCORING_CATEGORIES).map((c) => `"${c}"`).join(", ")}
- severity: "high" | "med" | "low"
- title: concise (max 8 words)
- description: specific explanation with ${device} observations. Be insight-driven, not checklist-driven.
- selector: CSS selector or page area
- fix: specific, actionable fix for ${device}
- impactScore: 1–100 estimated conversion impact
- roiEstimate: the expected effect of fixing this, in plain words with NO numbers or percentages, e.g. "More mobile visitors should see and tap the primary CTA" (see instruction 6)
- insightCluster: one of "Trust Gap", "Clarity Gap", "Effort Gap", "Motivation Gap", "Speed Gap"
- effort: "low" | "medium" | "high" — implementation effort to SHIP the fix (copy/content tweak = low, new component or layout rework = medium, structural/backend change = high). This is about build effort, not the user-facing friction described by insightCluster.
- confidence: "low" | "medium" | "high" — how confident you are in this recommendation's impact, based on how directly the page evidence supports it (a clearly observed, well-established pattern = high; an inferred or borderline case = low/medium)
- abTest: { testName, hypothesis, control, variant, metric, duration, durationRationale (see instruction 8) }

Return ONLY valid JSON:
{
  "conversionScore": 68,
  "grade": "Needs Optimization",
  "topIssues": ["High checkout friction", "Weak trust signals", "Slow mobile load"],
  "insightSummary": {
    "trustGap": "Description of trust issues...",
    "clarityGap": "Description of clarity issues...",
    "effortGap": "Description of effort/friction issues...",
    "motivationGap": "Description of motivation issues...",
    "speedGap": "Description of speed issues..."
  },
  "categoryScores": {
    "content-hierarchy": { "score": 65, "passed": 6, "total": 10 },
    "navigation": { "score": 60, "passed": 6, "total": 10 },
    "performance": { "score": 70, "passed": 8, "total": 12 },
    "accessibility": { "score": 55, "passed": 4, "total": 8 },
    "visual-friction": { "score": 75, "passed": 6, "total": 8 },
    "ux-friction": { "score": 58, "passed": 7, "total": 12 },
    "trust-credibility": { "score": 45, "passed": 7, "total": 15 },
    "form-friction": { "score": 52, "passed": 5, "total": 10 },
    "cta-effectiveness": { "score": 66, "passed": 7, "total": 10 },
    "checkout-friction": { "score": 50, "passed": 2, "total": 5 }
  },
  "frictionPoints": [
    {
      "category": "content-hierarchy",
      "severity": "high",
      "title": "CTA buried below the fold",
      "description": "The primary CTA is not visible without scrolling...",
      "selector": ".hero-section",
      "fix": "Move primary CTA above the fold...",
      "impactScore": 85,
      "roiEstimate": "More visitors should see the primary CTA without scrolling",
      "insightCluster": "Clarity Gap",
      "effort": "low",
      "confidence": "high",
      "abTest": { "testName": "CTA Placement", "hypothesis": "...", "control": "...", "variant": "...", "metric": "...", "duration": "2 weeks", "durationRationale": "Run for at least two full weeks to cover weekday and weekend behavior, and until each variant reaches the sample size the sample size calculator gives for your own conversion rate — longer if your traffic is low." }
    }
  ],
  "benchmark": {
    "overallScore": 62,
    "categoryScores": {}
  }
}

Find 8-15 friction points, prioritized by REVENUE IMPACT. Top 3 issues should be tied to money.

PAGE CONTENT:
${markdown.slice(0, 14000)}`;
}

const INSIGHT_KEYS = {
  "Trust Gap": "trustGap",
  "Clarity Gap": "clarityGap",
  "Effort Gap": "effortGap",
  "Motivation Gap": "motivationGap",
  "Speed Gap": "speedGap",
};

// One of the three parallel questions of a page audit (ANALYSIS_PARTS). Same
// rules, instructions and output fields as buildAnalysisPrompt, limited to the
// part's own categories; the score, grade and top issues are worked out when
// the parts are merged (server/lib/mergeAnalysis.js).
export function buildAnalysisPartPrompt(part, analysisType, markdown, url, device, siteType) {
  const typeLabel = ANALYSIS_TYPE_LABELS[analysisType] || analysisType;
  const emphasis = ANALYSIS_TYPE_EMPHASIS[analysisType] || ANALYSIS_TYPE_EMPHASIS.homepage;
  const criteriaSection = buildCriteriaSection(analysisType, part.categories);
  const siteTypeLabel = SITE_TYPE_LABELS[siteType];
  const categoryList = part.categories.map((c) => `"${c}"`).join(", ");
  const rules = part.categories.map((c) => RULES_BY_CATEGORY[c]).join("\n\n");
  const scoresExample = part.categories
    .map((c) => `    "${c}": { "score": 60, "passed": 6, "total": 10 }`)
    .join(",\n");

  const deviceContext = device === "mobile"
    ? "You are analyzing the MOBILE experience. Focus on touch targets (44px min), thumb-zone accessibility, mobile viewport issues, responsive layout, tap target spacing, text readability on small screens, mobile keyboard optimization, and cellular performance."
    : "You are analyzing the DESKTOP experience. Focus on mouse interactions, hover states, wide viewport layout, navigation hierarchy, F/Z pattern reading flow, and desktop UX patterns.";

  const messageConsistency = part.messageConsistency
    ? `
7. MESSAGE CONSISTENCY CHECK — separately from everything else, evaluate whether this page's own headline, subheadline,
   value proposition, and primary CTA tell ONE coherent story. Does the subheadline actually support the promise made
   in the headline? Does the CTA follow logically from the value proposition, or does it feel bolted on? Is the same
   core benefit restated consistently, or does the messaging drift/contradict itself as the visitor scrolls? File any
   internal inconsistency you find as a normal friction point (usually under "content-hierarchy" or "cta-effectiveness",
   insightCluster "Clarity Gap") — quote the actual headline/subheadline/CTA copy you're comparing, don't describe this
   generically.`
    : "";

  return `You are a world-class CRO (Conversion Rate Optimization) expert using a structured rule validation engine.
This audit is split between several experts working at the same time. YOUR SHARE is ${part.focus}: only the
categories ${categoryList}. Other experts cover every other category, so don't report issues outside yours.

URL: ${url}
Page Type: ${typeLabel}
Device: ${device.toUpperCase()}
${siteTypeLabel ? `BUSINESS TYPE: ${siteTypeLabel} — weigh your findings and fix recommendations for what actually matters to this kind of business (e.g. checkout/payment trust matters more for e-commerce, lead capture and social proof matter more for lead-gen, pricing/plan clarity matters more for SaaS).\n` : ""}
${deviceContext}

## PAGE-TYPE EMPHASIS (for the whole audit; apply the parts that touch your categories)
${emphasis}

## YOUR RULES — evaluate the page against ALL of these:
${rules}
${criteriaSection}

## ANALYSIS INSTRUCTIONS
1. Evaluate the page content against every rule above. For each FAILED rule that matters, file a friction point.
2. Score each of your categories 0–100 (Lighthouse-style), with how many of its rules passed.
3. Be SPECIFIC, not generic. Instead of "Improve CTA" → "Your CTA sits below the fold on mobile, so visitors have to scroll before they can act"
4. Never put a number on the impact of a fix (no uplift %, multipliers or revenue figures) and never quote statistics you
   cannot see on the page. Uplift can only be measured by testing; describe the expected effect in plain words instead.
5. For the A/B test "duration", never give a bare guess. Base it on two factors and say so in "durationRationale":
   (a) run for at least 1-2 full weeks regardless of traffic, to average out weekday/weekend behavior differences;
   (b) the test needs enough conversions per variant to trust the result — lower-traffic pages or smaller expected
   effects (judge from impactScore) need longer. You can't see this site's traffic or conversion rate, so never
   assume or quote one; say what the reader should check, e.g. "Run for at least two full weeks, and until each
   variant reaches the sample size the sample size calculator gives for your own conversion rate and the smallest
   lift worth acting on — longer if your traffic is low."
6. Keep every text field short: one or two sentences.${messageConsistency}

For each friction point, provide:
- category: one of ${categoryList}
- severity: "high" | "med" | "low"
- title: concise (max 8 words)
- description: specific explanation with ${device} observations. Be insight-driven, not checklist-driven.
- selector: CSS selector or page area
- fix: specific, actionable fix for ${device}
- impactScore: 1–100 estimated conversion impact
- roiEstimate: the expected effect of fixing this, in plain words with NO numbers or percentages, e.g. "More mobile visitors should see and tap the primary CTA" (see instruction 4)
- insightCluster: one of ${Object.keys(INSIGHT_KEYS).map((k) => `"${k}"`).join(", ")}
- effort: "low" | "medium" | "high" — implementation effort to SHIP the fix (copy/content tweak = low, new component or layout rework = medium, structural/backend change = high). This is about build effort, not the user-facing friction described by insightCluster.
- confidence: "low" | "medium" | "high" — how confident you are in this recommendation's impact, based on how directly the page evidence supports it (a clearly observed, well-established pattern = high; an inferred or borderline case = low/medium)
- abTest: { testName, hypothesis, control, variant, metric, duration, durationRationale (see instruction 5) }

Return ONLY valid JSON:
{
  "categoryScores": {
${scoresExample}
  },
  "insightSummary": {
    "trustGap": "One sentence, only if your categories show a trust problem, else omit",
    "clarityGap": "...", "effortGap": "...", "motivationGap": "...", "speedGap": "..."
  },
  "frictionPoints": [
    {
      "category": "${part.categories[0]}",
      "severity": "high",
      "title": "...",
      "description": "...",
      "selector": "...",
      "fix": "...",
      "impactScore": 80,
      "roiEstimate": "...",
      "insightCluster": "Clarity Gap",
      "effort": "low",
      "confidence": "high",
      "abTest": { "testName": "...", "hypothesis": "...", "control": "...", "variant": "...", "metric": "...", "duration": "2 weeks", "durationRationale": "..." }
    }
  ]
}

Find 3-5 friction points in your categories, the ones that cost the most sales first. Fewer is fine if the page does well.

PAGE CONTENT:
${markdown.slice(0, 14000)}`;
}

export { INSIGHT_KEYS };
