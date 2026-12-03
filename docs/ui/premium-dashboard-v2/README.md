# Premium Dashboard V2 — implementation report (2026-12-03)

Branch `feat/premium-dashboard-v2` from `origin/claude/brain-v2-integration` @ `1e71bdbe` (re-fetched before commit, unchanged).
Worktree `~/Projects/agentory-dashboard`. `/dashboard` is the default dashboard — no preview route.

## Layout (12-column grid; 2 columns < 768px)
A header (greeting, workspace, date, Brain + live-work status) · B embedded premium composer · C four KPI cards ·
D ORION executive intelligence (compact, expandable) · E recommended actions | approvals · F workforce cards (~190px) ·
G recent activity | H growth intelligence.

## Root causes fixed
| Problem | Cause | Fix |
|---|---|---|
| Duplicate portraits, Pilot/Mira names | Dashboard rendered legacy slugs `scout,aria,penn,scribe`; registry resolved them to Atlas, Atlas, Lyra, Lyra while `workforce/agents.ts` named them Lyra, Atlas, Mira, Orion | Cards render `PUBLIC_AGENT_LIST` (Orion, Atlas, Lisa, Lyra) from `agentRegistry`; `agents.ts` display names now mirror `LEGACY_TO_PUBLIC` (ids unchanged) |
| "Orchestrating Find ICP-matching accounts…" stuck | `PilotBriefing` read `listRecentRuns()` — a **localStorage** record nothing updates | Dashboard reads `task_plans`; a plan `planning`/`executing` > 6h is **Stalled**, not active |
| Floating composer overlap | `CommandDock` fixed over the page | Hidden on `/dashboard`; `ChatComposerPro` embedded with `listen={false}` so the chat workspace stays the single `chat:send`/command-bus listener |
| Signals credited to "Lyra", drafts to "Mira" | `activityFeedModel` hard-coded names | Signals → Lisa, drafts → Lyra |
| Old brief shown as today's | — | Brief > 20h is labelled *Out of date*, collapsed, opened only as "historical" |

## Data (all existing workspace-scoped reads; nothing written)
Qualified leads: `useLeadLibrary` → `deriveLeadDecisionState` → `countByKey` (same as Lead Library). Signals: `useSignalFeed` (cap 100, shown as "100+").
Approvals: `useApprovals`. Workflows: `useAllPlans` (last 50). Activity: `useRecentActivity`. ORION: stored `executive_brief` rows.
"New brief" calls the existing `daily-brief` function (unchanged behaviour). Recommendations of kind *Plan only* only pre-fill the composer.

## Tokens
`src/styles/agentory-chat.css`: `--ag-ws-*` (bg #0B100E, sidebar #0B0D0C, surface #131B17, elevated #19241E, border #293A31,
text #ECF1EE / #93A69B / #7A8C81) and `.ag-ws` scope, which re-points the chat tokens so the embedded composer matches.
Same Geist / Geist Mono, accent #75C8B1 and specialist colours as the premium chat.

## Screenshots
`before/` — base commit in the same harness. `after/` — desktop 1440, laptop 1280, wide 1920, tablet 820, mobile 390,
and scenes: configured-empty, outdated brief, failed/stalled/refused, loading, error, incomplete-Brain redirect.
Harness: `npm run dev:dashboard-design` → `/tests/browser/dashboard-design/dashboard-design.html?scene=full|configured|outdated|failed|loading|error|empty`
(fictional data, offline stand-ins; never part of the app build).
