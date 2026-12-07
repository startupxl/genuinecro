# Action center as readable cards

**Status:** approved by the owner, 2026-12-07.

## Why
Today the Action center is a list of full-width strips. Each strip shows only the URL, the title and the description. The fix, effort, impact and revenue estimate are stored on every item, but none of them are shown.

Every Monitoring "Check now" saves the same issues again, so duplicates pile up. A returning user wants to see whether things changed and fix the top issues, and the page should make "what do I fix first, and how" obvious.

## Goals
- **Grouped by site.** Each group has a heading with the domain and its open count. Sites are ordered by their highest-impact issue, and issues within a site by impact.
- **Card grid.** Two columns from `lg` up, one column below that.
- **Card content:**
  - severity and category
  - title
  - two-line description that the user can expand
  - the **fix**, highlighted
  - effort
  - a revenue estimate when the site has revenue settings; otherwise the `roiEstimate` text
  - the page as a short path, without the query string or hash
  - a To do / In progress / Done control
- **Duplicates merged.** Items with the same page (normalised URL) and the same title (case-insensitive) show once, with "Seen in N checks". A status change applies to every item in the group.
- **Site filter.** An "All sites" select at the top, with the total open count.

## Non-goals
- No change to how items are created, and no deduplication in Firestore.
- No new actions such as variant copy or test brief. Those come with the site-page redesign, which will reuse this card.

## Approach
- A pure helper, `src/lib/actionCenter.ts`, does the grouping, dedupe and ordering, with unit tests.
- An `ActionItemCard` component renders one card.
- The page loads `siteSettings` per domain for the revenue estimate. A failed read is treated as no settings.
- Revenue uses the existing `computeRevenueImpact` helper and is formatted in `$`, the same as the report view.

Alternatives considered:
- Reuse `FrictionCard`. Rejected: it is built around selection in the report view and has no status control.
- Dedupe in Firestore. Rejected for now: it changes stored data, and display-level merging fixes what the user sees.
