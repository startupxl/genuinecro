# Site home page — design

Date: 2026-12-07 · Status: awaiting approval

## Why

Returning customers come back to do one thing: **check whether monitoring scores changed and fix the top issues.** Today that takes four pages (Dashboard → Monitoring → Action center → a tool), and every tool after Monitoring (Funnels, Message match, Competitor comparison, Workbench) starts blank, so the audit data the user already has never reaches them. The site should be the place you start from.

## Goals

- One page per site that answers "what changed?" and "what do I fix next?" without scrolling past the full report.
- Each top issue has its next step one click away: mark it fixed, get new copy for it, or turn it into a test.
- The other tools open with this site's details already filled in.
- The Dashboard's site list says what changed for each site, so the user knows which site to open.

## Non-goals

- A global site picker that filters every page (option B, rejected: too much change, and the sidebar's tests already fail on main).
- New Firestore collections, new server routes, or rule changes. Everything here reads data the app already stores.
- Redesigning the full report (`AnalysisView`), the Monitoring page, or the Dashboard charts.

## Anti-goals (a failure even if it works)

- The site page shows a different issue list from the Action center. Both must use `groupActionItems`, so duplicates merge the same way and statuses match.
- The full report becomes hard to find.
- The page loads noticeably slower than today's `/sites/:domain`.

## Approaches considered

- **A. Site home page (chosen).** Turn `/sites/:domain` into the site's home; the full report moves one click down. Reuses existing routes and data.
- B. Site picker in the sidebar. Consistent, but touches every page and the sidebar.
- C. Dashboard summaries only. Quickest, but tools stay disconnected.

The user picked A on 2026-12-07 after seeing wireframes of all three.

## Design

### Routes

- `/sites/:domain` → new **SiteHome** page.
- `/sites/:domain/report` → today's `SiteDetail` (the `AnalysisView` report), unchanged. Its "back" goes to the site home.
- Every existing link to `/sites/:domain` (Dashboard rows, Audits, etc.) now lands on the site home. No other links change.

### SiteHome layout (top to bottom; single column on mobile)

**1. Header**
- Domain, current score with change since the previous audit (same numbers as the Dashboard row: `groupAnalysesByDomain`).
- "Last checked <date>" and the monitoring state: "Monitoring on · next automatic check <date>" (from `monitoringSchedule`), or "Monitoring off" with a "Turn on" link to `/monitoring`.
- Buttons: **Re-scan** (same behaviour as the Dashboard's Re-scan) and **Full report** (`/sites/:domain/report`).

**2. What changed since the last check**
A row of short facts, comparing the latest non-technical audit of the domain with the one before it:
- Score: "66 → 62" (red when down, green when up, grey when unchanged).
- New issues since the previous audit, with the number that are critical.
- Issues marked fixed since the previous audit.
- If a monitoring alert for this domain is newer than the previous audit, its new critical issue titles are listed under the row.
- With only one audit: "First audit on <date>. Re-scan or turn on monitoring to see what changes."

Computed by a new pure helper `buildSiteChanges(domain, analyses, actionItems, alerts)` in `src/lib/siteChanges.ts`, built on the existing `buildIssueMomentum` logic. The Dashboard uses the same helper (below).

**3. Top issues to fix**
- The site's open and in-progress issues from `groupActionItems`, highest impact first, top 5, shown with `ActionItemCard` (severity, fix, effort, $ revenue estimate, status control). Marking Done uses the existing status control and updates every merged copy, exactly as in the Action center.
- Two new actions on each card:
  - **Write new copy** — calls the existing `/api/variant-copy/generate` (as `EvidencePanel` does) and shows the variants under the card, each with Copy.
  - **Turn into a test** — opens the Test brief writer with page, hypothesis and goal filled in (from the issue's `abTest` when present, otherwise from its title and fix).
- "See all N issues" → `/action-center?site=<domain>`; the Action center reads `?site=` to preselect its site filter.
- No open issues: "No open issues on this site. Re-scan to check again."

**4. Go deeper on this site**
Four links, each opening a tool with this site filled in:
- **Map the funnel** → Funnels, builder open, step 1 = the site's latest audited page.
- **Check ad message match** → Message match, page URL filled in.
- **Compare to a competitor** → Competitor comparison, "your page" filled in.
- **Full report** → `/sites/:domain/report`.

Tools keep their own plan gating; a free user sees the same upgrade prompt they see today.

### Prefill contract for tools

- URLs go in a `?url=` query param, read with the existing `parsePrefillUrl` (already safe-lists http(s) and real hostnames). Used by Funnels, Message match and Competitor comparison.
- Longer text for the Test brief writer (hypothesis, goal) goes in router state: `navigate(path, { state: { prefill: { page, hypothesis, goal } } })`. A missing or malformed state is ignored.
- Prefilled fields stay editable; nothing runs automatically.

### Dashboard

Each row in "Your sites" gets one extra line from `buildSiteChanges`, e.g. "Score down 4 · 1 new critical · 2 fixed", or "No change since last check". The row still opens the site page (now the site home). Nothing else on the Dashboard changes.

### Data loading (SiteHome)

`getRecentAnalyses`, `getAllActionItems` and `getMonitoringAlerts` for the user, plus `getSiteSettings(uid, domain)` and `getMonitoringSchedules(uid)`, each optional read wrapped in `.catch(() => null)` so a missing doc never blanks the page (the bug fixed in PR #11). Live benchmarks load only on the report route. Effects depend on `user?.uid`, not the `user` object (the loop found in PR #13's tests).

## Testing

- `siteChanges.test.ts`: score up/down/unchanged, one audit only, new vs fixed counts, alert newer/older than the previous audit, technical audits ignored, other domains ignored.
- `SiteHome.test.tsx`: renders the four sections; status change updates all merged ids; Write new copy shows variants and handles an API error; Turn into a test navigates with the right prefill; empty states; a failing settings read still renders.
- Tool tests: each tool fills its field from `?url=` / state, and ignores bad values.
- `Dashboard.test.tsx`: the change line renders.
- Visual check at 1440 px and 375 px with sample data.

## Left to the builder

- Exact copy beyond what's quoted above, spacing and icons (follow existing app styles).
- Where the Write new copy variants render inside the card (below the Fix box is the default).
- Splitting `SiteHome` into section components as needed.
