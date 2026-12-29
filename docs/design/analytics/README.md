# Analytics and the Business Intelligence snapshot

- **Overview** (`BusinessIntelligence.tsx`): market signals (14 days, verified and not), accounts by step, active workflows, decisions waiting, Orion's brief. *View analytics* and each figure open `/analytics`.
- **Analytics** (`src/pages/Analytics.tsx`): Overview, Market intelligence, Sales intelligence, Workforce, Usage and costs. The address holds the view, period and agent: `?view=sales&range=90d`, `?view=workforce&agent=atlas`.
- Model: `src/lib/analytics/analyticsModel.ts` (pure, tested). Reads: `analyticsSources.ts` (select only).

## How the page is drawn
See "Craft rules" in `../agentory-design-system.md`. Parts: `Panel.tsx` (section, figure row), `charts.tsx` (`TimeChart`, `Legend`,
`BarList`, `Donut`, `Strip`, `FlowFunnel`), which is the approved set, unchanged since `0258e236`. Charts are plain SVG and CSS, read with the arrow keys, and have a table view.

The metrics bar (`KpiStrip`) is shared by all five tabs. Its columns follow its own width (container query), and nothing in it may hide
overflow. The Overview shows one line from Orion's brief and links to it; it does not repeat the brief, account details or Company Brain.

A figure or bar opens its records in `RecordsSheet`. Signals open in `SignalsDrill` instead: the Signals page's own row and its own
report in one panel. Choosing a signal replaces the list with its report; *All signals* or Esc returns to the same place. The signals
come from the rows already counted, so the list always matches the figure.

## Rules the figures follow
- An empty period says when the latest record was, and offers a period that shows it.
- A failed read says "Unavailable". It is never 0.
- A read that reached its limit (500 signals or accounts, 1,000 other rows) shows "12+", and earlier time is left blank.
- The previous period is a count, not a growth percentage.
- The account funnel is one group: accounts added in the period. Each step counts only accounts that passed every step before it. Work done outside that order is stated in a note.
- Signals and accounts are never added together. The outreach order score is not used.
- A call without a recorded cost is "without a recorded cost", not free. Cost per result uses only calls that recorded both a cost and accepted results.
- Lisa's scans keep their cost on the scan, not in the call ledger, so the two are added without counting twice.

## Data that does not exist yet
None of this was added or changed. Each would need backend work and approval.

| Wanted | What is missing |
|---|---|
| Replies, meetings, customers, revenue, ROI | No record of any of them. "Contacted" set by hand is kept only in the browser. |
| Progress toward objectives | Company Brain stores who to look for, but no numeric target or date. |
| Conversion history | An account stores where it stands today, not when it reached each step. The funnel is therefore "as of now". |
| Companies rejected during a search | Rejections before the Lead Library are not stored as accounts, so the qualification rate covers only stored accounts. |
| Complete AI model cost | Some lead-pipeline model calls are written only to function logs. |
| LeadOcean credits and the provider usage ledger | Not readable by workspace members, on purpose. |
| Team review decisions | Signal reviews are private to each person. |

## Preview without data or spend
`DASHBOARD_DESIGN_PORT=5191 npx vite --config tests/browser/dashboard-design/vite.dashboard-design.config.ts`, then open
`/tests/browser/dashboard-design/dashboard-design.html?scene=full&path=/analytics`. Scenes: `full`, `configured`, `pending`, `error`. `window.__harness.calls` lists every function call and write.
