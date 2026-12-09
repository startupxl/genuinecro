# App audit: Figma / multi-screen flow mode — design

Date: 2026-12-09 · Branch: `feat/figma-flow-audit` · Status: approved by owner (input method, design, quota)

## Intent

App audit today judges one in-app screenshot. Owners want to audit a **flow**: an ordered
series of screens (usually a Figma prototype) so the analysis covers the user's journey,
not just each screen's design: drop-off risk between steps, dead ends, missing back paths,
inconsistent patterns, too many steps to the goal.

## Goals / non-goals / anti-goals

- Goals: a Flow mode on the App audit page; frames come from an ordered upload **or** a
  Figma link; per-screen findings plus journey findings; results land in the same report
  view and Action center as other audits.
- Non-goals: Figma OAuth, storing Figma tokens, server-side persistence of full reports
  (none exists today), changing single-screen mode.
- Anti-goals (failure even if it works): a Figma token that is stored, logged, or put in a
  URL; invented numbers in findings (rule from #26/#27); a run that dies at Hostinger's
  120 s cutoff; a Figma-only path that silently fails when Figma's rate limit is hit.

## Constraints found in the code / platform

- `callOpenAIVision` sends one image to `gpt-5-mini`, no timeout. Hostinger kills requests
  at 120 s, so a flow can't be one big sequential call.
- Full reports aren't persisted: an `analyses` record (scores) + `actionItems` (one per
  finding, each with `selector` and `screenshotUrl`). The live report is `AnalysisView`.
- Images are stored on local disk via `saveScreenshot` (`/uploads/app-audits/<uuid>.<ext>`).
- Figma REST API: `GET /v1/files/:key` and `GET /v1/images/:key` are Tier 1. View/Collab
  seats get ~6–20 Tier-1 calls **per month**; Dev/Full seats 10–20/min. So upload must
  always work on its own, and Figma import must use as few calls as possible (2).
- Quota: server counter `usage/{uid}` (`reserveSlot`, enforced on `/api/analyze`) and the
  UI's count of `analyses` docs. App audit is currently only gated by plan + hourly limiter.

## Approaches considered

1. **Ordered upload only** — no Figma API. Smallest; works for any tool.
2. **Upload + Figma link with a one-time personal access token** — *chosen.* Reads
   prototype connections for order; upload is the fallback when Figma rate-limits.
3. **Figma OAuth connect** (like GA4) — smoothest UX, but needs a registered Figma app,
   env vars, encrypted refresh tokens, and hits the same rate limits.

Owner picked 2.

## Design (decided)

### UI — `src/pages/AppAudit.tsx`
- Tabs: **Single screen** (unchanged) | **Flow**.
- Flow tab:
  - Drop zone accepting multiple images (2–8). Each image is downscaled client-side to fit
    1440×4096 and re-encoded as JPEG (q≈0.85) before it's held in state.
  - "Import from Figma": link input + token input (`type=password`, `autocomplete=off`,
    held only in component state, cleared after the import call, never in localStorage).
    Help text links to Figma's token page and says the token needs the *File content: read*
    scope and isn't stored.
  - Ordered strip of frames: thumbnail, step number, editable step name (defaults to
    file name / Figma frame name), move up/down, remove. Max 8 enforced.
  - Flow name (required) and "What should this flow let the user do?" (optional).
  - Run button shows "Costs 2 audits" and is disabled unless ≥2 frames, a name, and ≥2
    audits remaining.

### Server
- `POST /api/app-audit/figma-import` — body `{ url }`, token in header `X-Figma-Token`.
  - Parses `figma.com/{file,design,proto}/:key/...` and optional `node-id` /
    `starting-point-node-id` (`1-2` → `1:2`).
  - Call 1: `GET /v1/files/:key` (full document; needed for `reactions`).
  - Order: start at the linked frame, else the page's first `flowStartingPoints`, else no
    prototype → top-level frames in reading order (y, then x). From a start frame, walk
    prototype links depth-first (`reactions[].actions[]` with `type: "NODE"` +
    `destinationId`, plus legacy `transitionNodeID`), keeping only top-level frames on the
    same page, de-duplicated, capped at 8. `orderSource: "prototype" | "canvas"`.
  - Call 2: `GET /v1/images/:key?ids=…&format=jpg&scale=1`, then download each render
    (timeout, 8 MB cap, magic-byte check via `parseImageDataUrl`).
  - Returns `{ frames: [{ id, name, imageDataUrl }], orderSource, totalFrames }`.
  - Figma 403 → "token can't read this file"; 404 → "file not found"; 429 → "Figma's API
    limit reached for this token — export the frames and upload them instead" (includes
    Retry-After if given). Token never appears in logs, errors, or responses.
- `POST /api/app-audit/flow` — body `{ flowName, context, steps: [{ label, imageDataUrl }] }`.
  - Validates 2–8 steps, each via `parseImageDataUrl`, before any AI call.
  - Reserves **2** quota slots on `usage/{uid}` (generalised `reserveSlot(uid, limit, now,
    cost)`), refunds them if the request fails. Same fail-open behaviour as `/api/analyze`.
  - Runs in parallel: one per-screen vision call per step (existing app-audit prompt, plus
    step position and flow goal) and one journey call that sees every frame
    (`detail: "low"`). Each OpenAI call has a ~100 s abort.
  - A failed per-screen call is tolerated (`skippedSteps`); if the journey call **and** all
    screen calls fail → 500 (quota refunded).
  - Saves each frame with `saveScreenshot`.
- Hourly limiter: flow requests weigh 3 against `appAuditPerUserPerHour` (limiter gets an
  optional `cost(req)`).
- `MAX_APP_AUDIT_BODY` raised 12 MB → 24 MB; server also caps total decoded frames at 20 MB.

### Prompt — `server/lib/appAuditPrompt.js`
- `buildAppAuditPrompt` gains optional step context ("step 3 of 6 in flow X").
- New `buildFlowJourneyPrompt(flowName, context, labels)` — journey-level only: step-to-step
  drop-off risk, dead ends / missing back or exit paths, inconsistent patterns across
  screens, steps that could be merged or removed to reach the goal, broken expectations
  between a CTA and the next screen, progress visibility. Each finding names the steps it
  spans (`fromStep`, `toStep`). Same JSON shape as screen findings + `journeyScore`.
- Both keep the rule: no numbers, percentages or money in `roiEstimate`/descriptions, no
  invented statistics.

### Result shape (extends `AnalysisResult`)
- `analysisType: "app-flow"`, `url: flowName`, `screenshotUrl`: first frame.
- `flowSteps: [{ step, label, screenshotUrl, score | null }]`, `orderSource?`.
- Screen findings: `selector: "Step 3 · Settings — <location>"`, that frame's `screenshotUrl`.
- Journey findings: new category `user-journey`, `selector: "Journey · Step 2 → 3 — …"`,
  `screenshotUrl` of the `fromStep` frame.
- `conversionScore` = round(mean(screen scores) × 0.5 + journeyScore × 0.5) (falls back to
  whichever exists).
- Client records the `analyses` doc with `extraAuditCost: 1`; the UI usage count becomes
  `count() + sum("extraAuditCost")` in one Firestore aggregate query (docs without the
  field add 0). Action items created as today.

### Report — `AnalysisView`
- When `flowSteps` is present: a numbered journey strip (thumbnails, labels, per-step score)
  above the findings. Everything else unchanged.

## Owner setup

None: no new env vars, no hPanel changes. Each user creates their own read-only Figma
personal access token.

## Left to the builder

Exact component split, the downscale helper's implementation, test structure, copy.

## Known follow-ups (not in this change)

- Single-screen app audits still aren't counted by the server quota counter.
- Figma OAuth if users find tokens too fiddly.
