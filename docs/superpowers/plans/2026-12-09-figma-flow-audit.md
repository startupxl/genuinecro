# App audit Flow mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Flow mode to App audit: 2–8 ordered frames (upload or Figma link) → per-screen + journey findings in the existing report and Action center.

**Architecture:** Two new routes under the existing `/api/app-audit` mount (plan gate + hourly limiter already apply). A small Figma client (`server/lib/figma.js`) does the 2 Tier-1 calls and orders frames. `server/lib/flowAudit.js` runs per-screen + journey vision calls in parallel and assembles an `AnalysisResult`. The client adds tabs, a flow form, a journey strip in `AnalysisView`, and weighted usage counting.

**Tech Stack:** Express (ESM JS), React 18 + Vite + TS, Firebase Web SDK v12 (server signs in as a service user), OpenAI chat completions (`gpt-5-mini`), Vitest + supertest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-09-figma-flow-audit-design.md`

## Global Constraints

- Flow: min 2, max 8 frames. Costs 2 monthly audits; weighs 3 on the hourly app-audit limiter.
- `MAX_APP_AUDIT_BODY` = `"24mb"`; server caps total decoded frame bytes at 20 MB; each frame ≤ 8 MB (existing `parseImageDataUrl`).
- Figma token: only in request header `X-Figma-Token` (client→server and server→Figma). Never stored, logged, echoed in errors/responses, or put in a URL.
- Figma import makes exactly 2 Figma API calls (`/v1/files/:key`, `/v1/images/:key`) plus render downloads.
- OpenAI calls in a flow abort after 100 000 ms.
- Prompts: no numbers, percentages or money in `roiEstimate`; no invented statistics.
- New category key `user-journey` (label "User journey"); new analysis type `app-flow` (label "App flow").
- Client downscale: fit within 1440×4096, JPEG quality 0.85.

## Review Focus

- Figma 429 with `Retry-After` → 429 to client with "upload the frames instead" message, no token in body. (Task 2 test)
- Prototype with a cycle (A→B→A) → order stops at already-visited frames; no infinite loop. (Task 2 test)
- Link to a file with no prototype links and frames scattered on canvas → reading order (y, then x). (Task 2 test)
- One per-screen OpenAI call throws → result still returned, step listed in `skippedSteps`, quota kept. (Task 4 test)
- Server quota counter reaches the limit with 1 slot left → flow refused with 429 `quota_exceeded`. (Task 1 test)

---

### Task 1: Weighted quota + limiter, bigger body

**Files:**
- Modify: `server/middleware/quota.js`, `server/middleware/rateLimit.js`, `server/middleware/limiters.js`, `server/config/limits.js`
- Test: `server/middleware/quota.test.js`, `server/middleware/rateLimit.test.js` (extend existing)

**Interfaces:**
- Produces: `reserveSlot(uid, limit, now = Date.now(), cost = 1) -> { ok, resetsAt?, ref }` (refuses when `count + cost > limit`; increments by `cost`); `refundSlot(ref, cost = 1)`; `createRateLimiter({ ..., cost?: (req) => number })`; `appAuditLimiter` uses `cost: (req) => req.path.startsWith("/flow") ? 3 : 1`.

- [ ] Tests: `reserveSlot` with count 249, limit 250, cost 2 → `ok: false`; count 248 → `ok: true`, writes 250. Limiter with `max: 5, cost: () => 3` → 2nd request 429.
- [ ] Implement; keep defaults so existing callers are unchanged.
- [ ] `MAX_APP_AUDIT_BODY = "24mb"`. Run `npx vitest run server/middleware`. Commit.

### Task 2: Figma client

**Files:**
- Create: `server/lib/figma.js`, `server/lib/figma.test.js`

**Interfaces:**
- Produces:
  - `parseFigmaUrl(url) -> { fileKey, nodeId: string | null }` — accepts `figma.com/{file,design,proto}/:key/...`, `node-id` or `starting-point-node-id` query (`1-2` → `1:2`); throws `FigmaError(400)` otherwise.
  - `orderFlowFrames(document, nodeId) -> { frames: [{ id, name }], orderSource: "prototype"|"canvas", totalFrames }` (pure).
  - `fetchFigmaFlow({ url, token, fetchImpl = fetch }) -> { frames: [{ id, name, imageDataUrl }], orderSource, totalFrames }`.
  - `class FigmaError extends Error { status; retryAfter? }`.
- Ordering algorithm: pick page = page containing `nodeId` (if nodeId is a descendant, use its top-level frame ancestor), else first page. Start = that frame, else `page.flowStartingPoints[0].nodeId`, else none. With a start: DFS from start; for each frame collect destinations by walking its subtree in document order (`reactions[].actions[]` where `type === "NODE"` → `destinationId`; legacy `transitionNodeID`), keep only top-level frames of the page, skip visited, stop at 8. If the walk yields 1 frame (no links) fall back to canvas. Canvas: top-level `FRAME`/`COMPONENT`/`SECTION`-children frames sorted by `absoluteBoundingBox.y` then `x`, first 8. `totalFrames` = count of top-level frames on the page.
- Fetch: `GET https://api.figma.com/v1/files/:key` and `GET https://api.figma.com/v1/images/:key?ids=<comma ids>&format=jpg&scale=1`, header `X-Figma-Token`, `AbortSignal.timeout(45_000)`. Download each render URL (timeout 30 s, reject > 8 MB), make `data:image/jpeg;base64,…`, validate with `parseImageDataUrl`. Map Figma 400/403 → `FigmaError(403, "This token can't read that file. Check it has the File content: read scope and access to the file.")`; 404 → 404 "Figma file not found"; 429 → 429 "Figma's API limit has been reached for this token. Export the frames as images and upload them instead." with `retryAfter` from header; images endpoint `err` or null URL for a frame → `FigmaError(502)`.
- [ ] Tests (mock `fetchImpl`): URL parsing cases; prototype order with branching + cycle; flowStartingPoints start; canvas reading order; cap 8; 429 → FigmaError status 429 with retryAfter and message not containing the token; header sent is `X-Figma-Token` and no request URL contains the token.
- [ ] Implement. Run `npx vitest run server/lib/figma.test.js`. Commit.

### Task 3: Prompts + multi-image OpenAI helper

**Files:**
- Modify: `server/lib/appAuditPrompt.js`, `server/lib/openai.js`
- Test: `server/lib/appAuditPrompt.test.js`, `server/lib/openai.test.js`

**Interfaces:**
- Produces:
  - `buildAppAuditPrompt(screenLabel, context, step?: { index: number, total: number, flowName: string })` — adds "This is step {index} of {total} in the flow \"{flowName}\"." when given; unchanged otherwise.
  - `buildFlowJourneyPrompt(flowName, context, labels: string[]) -> string` — images are given in step order; asks for journey-only findings; JSON `{ journeyScore, grade, topIssues, frictionPoints: [{ category: "user-journey"|"onboarding-friction"|"navigation"|"ux-clarity", severity, title, description, fromStep, toStep, fix, impactScore, roiEstimate }] }`; contains the no-numbers rule.
  - `callOpenAIVision(prompt, imageDataUrl, { timeoutMs }?)` and `callOpenAIVisionMulti(prompt, imageDataUrls, { detail = "auto", timeoutMs }?)` (one `image_url` part per image with `detail`); `callOpenAIChat` accepts an optional `signal`.
- [ ] Tests: journey prompt lists labels as "Step 1: …", mentions dead ends, back paths, and the no-numbers rule; step clause present only when `step` passed; multi helper sends N image parts with `detail: "low"`.
- [ ] Implement, run tests, commit.

### Task 4: Flow audit assembly + routes

**Files:**
- Create: `server/lib/flowAudit.js`, `server/lib/flowAudit.test.js`
- Modify: `server/routes/appAudit.js`, `server/routes/appAudit.test.js`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `runFlowAudit({ flowName, context, steps: [{ label, imageDataUrl }] }, deps = { callOpenAIVision, callOpenAIVisionMulti, saveScreenshot }) -> AnalysisResult` with `analysisType: "app-flow"`, `flowSteps: [{ step, label, screenshotUrl, score }]`, `skippedSteps: number[]`, friction points as in the spec (`selector` "Step 3 · Settings — <location>" / "Journey · Step 2 → 3 — <title>"; ids `s{step}-{n}` / `j-{n}`), `conversionScore` per spec. Throws if every call failed.
  - `POST /api/app-audit/flow` — validates (2–8 steps, string label ≤ 120 chars, `parseImageDataUrl` each, total ≤ 20 MB) → 400; reserves 2 slots via `reserveSlot(uid, PLAN_AUDIT_LIMITS[req.plan], Date.now(), 2)` (fail open on error, 429 `quota_exceeded` when refused), refunds 2 on any ≥400 response.
  - `POST /api/app-audit/figma-import` — 400 without `X-Figma-Token` or `url`; returns `{ success: true, data: { frames, orderSource, totalFrames } }`; `FigmaError` → its status + message (+ `retryAfterSeconds`).
- [ ] Tests (`runFlowAudit` with fake deps): 3 steps → 3 screen calls + 1 multi call with `detail: "low"`; screen call 2 rejects → `skippedSteps: [2]`, other findings present; all reject → throws; journey finding with fromStep 2/toStep 3 gets step-2 screenshotUrl and `user-journey`; roiEstimate passed through `sanitizeExpectedEffect`.
- [ ] Route tests (mock `flowAudit.js`, `figma.js`, `quota.js`): 1 step → 400 and no reserve; 9 steps → 400; quota refused → 429; success → 200 and `reserveSlot` called with cost 2; `runFlowAudit` throws → 500 and `refundSlot(ref, 2)`; figma-import without header → 400; FigmaError 429 → 429 body without token.
- [ ] Implement, run `npx vitest run server`, commit.

### Task 5: Client data layer

**Files:**
- Modify: `src/lib/mockData.ts` (category `user-journey`, type `app-flow`, labels, icon maps; `AnalysisResult.flowSteps?`, `skippedSteps?`, `FlowStep` type), `src/components/FrictionCard.tsx`, `src/components/EvidencePanel.tsx` (icon `Route` for `user-journey`), `src/lib/api/appAudit.ts`, `src/lib/firebase/analyses.ts`, `src/hooks/useUsageTracking.ts`, any `Record<AnalysisType, …>` the build flags.
- Create: `src/lib/imageDownscale.ts`
- Test: `src/lib/api/appAudit.test.ts`, `src/hooks/useUsageTracking.test.ts`, `src/lib/imageDownscale.test.ts`

**Interfaces:**
- Produces:
  - `type FlowStep = { step: number; label: string; screenshotUrl: string; score: number | null }`.
  - `analyzeAppFlow(input: { flowName: string; context?: string; steps: { label: string; imageDataUrl: string }[] }): Promise<AnalysisResult>`.
  - `importFigmaFlow(url: string, token: string): Promise<{ frames: { id: string; name: string; imageDataUrl: string }[]; orderSource: "prototype" | "canvas"; totalFrames: number }>` — token only in `X-Figma-Token` header.
  - `downscaleImage(dataUrl: string, maxW = 1440, maxH = 4096, quality = 0.85): Promise<string>` (canvas → `image/jpeg`).
  - `countAnalysesSince` returns `count + sum(extraAuditCost)` via `getAggregateFromServer(q, { n: count(), extra: sum("extraAuditCost") })`.
  - `trackAnalysis(..., conversionGoal?, extraAuditCost?: number)`; `AnalysisEntry.extraAuditCost?`.
- [ ] Tests: `importFigmaFlow` puts token in header not URL/body; `trackAnalysis` passes `extraAuditCost: 1` through; `downscaleImage` computes target size (unit-test the pure `fitWithin(w, h, maxW, maxH)`).
- [ ] Implement, `npx vitest run src/lib src/hooks`, commit.

### Task 6: UI — Flow tab and journey strip

**Files:**
- Create: `src/components/appAudit/FlowAuditForm.tsx`, `src/components/FlowStrip.tsx`
- Modify: `src/pages/AppAudit.tsx` (tabs; single-screen form unchanged), `src/components/AnalysisView.tsx` (render `<FlowStrip steps={result.flowSteps} />` above the friction list when present)
- Test: `src/pages/AppAudit.test.tsx`, `src/components/FlowStrip.test.tsx`

**Interfaces:**
- Consumes: Task 5.
- `FlowAuditForm` props: `{ auditsRemaining: number; onComplete(result: AnalysisResult, analysisId?: string): void }`. Handles uploads (multi, max 8, downscale), Figma import (token input `type="password" autoComplete="off"`, cleared after the call), reorder up/down, rename, remove, flow name, goal, run. On run: `analyzeAppFlow` → `trackAnalysis(flowName, "app-flow", "desktop", score, categoryScores, undefined, undefined, 1)` → `createActionItems(uid, flowName, "app-flow", frictionPoints)`.
- [ ] Tests: Flow tab shows "Costs 2 audits"; run disabled with 1 frame, enabled with 2 + name; disabled when `usage.limit - usage.used < 2`; move-down reorders the steps sent to `analyzeAppFlow`; Figma import calls `importFigmaFlow(url, token)` and fills the strip, token field emptied afterwards; import error toast shows the server message; FlowStrip renders "Step 1", labels, and thumbnails.
- [ ] Implement, run `npx vitest run src`, commit.

### Task 7: Verify and ship

- [ ] `npm run build` passes; full `npx vitest run` has no new failures vs `origin/main`.
- [ ] Browser check on a free port (add a `figma` config to the root `.claude/launch.json`): Flow tab, upload + reorder, run with stubbed server responses, journey strip in report.
- [ ] Open PR against `main` (no merge/deploy): summary, setup (none; users make a read-only Figma token), quota/limits, follow-ups.
