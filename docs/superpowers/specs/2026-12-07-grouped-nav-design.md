# Grouped left nav

Approved in chat on 2026-12-07 (mockup: current vs proposed). Icons: stock (lucide) now, custom pen-style set later.

## Why
The old nav was a flat list of 11 equal items. Home and Dashboard sat side by side, the account row floated mid-column with empty space below, two labels wrapped, collapsing hid the nav entirely, and the new site pages had no way in.

## What
- New audit button at the top (opens the audit form; signed-out users go to the start page). Replaces the Home item; the logo still goes home.
- Workspace: Dashboard, Action center (with open-issue count), Audits, Monitoring.
- Your sites: up to 5 most recently checked sites with latest score, linking to `/sites/:domain`; "All N sites" goes to the Dashboard when there are more. Hidden when there are none.
- Tools: Funnels, Message match, Competitors, Experiments, App audit, Reports (shortened labels; routes unchanged).
- Account row pinned to the bottom; nav is sticky full-height on desktop; menu opens upward.
- Collapsed on desktop: 56px icon rail with tooltips instead of hiding the nav. Mobile drawer always shows labels.
- Icons 16px, stroke 1.75, clearer picks (filter, scales, radar, list-checks, scan-search, arrows); the active item's icon is pen red.

## Calls I made
- Kept the names "Dashboard" and "Action center" (pages are titled that way) rather than "Overview" / "To-do" from the mockup.
- Site list and issue count load once and are cached for 30 seconds, since each page remounts the nav.
- Count matches the Action center: duplicates of one issue count once; resolved ones don't count.
