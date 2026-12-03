# Premium emerald glass dashboard — visual refinement (2026-12-03)

Branch `feat/premium-emerald-dashboard` from `origin/claude/brain-v2-integration` @ `3ee8b130` (includes #283).
Layout, data, routing and composer behaviour are unchanged; this is surfaces, light and type only.

## Recovered from the pre-#283 system (still in the repo)
| Source | What was taken |
|---|---|
| `components/layout/AmbientBackdrop.tsx` | near-black base, emerald radial light (rgba 16,185,129 at 6–12%), 48px grid at ~4–6% faded by a radial mask, blurred emerald pool |
| `index.css` `--ag-material-reflection`, `--ag-sheen` | still top-left reflection, inner top highlight |
| `components/dashboard/workforce-home.css` | gradient glass panels, top-edge light hairline, warmed edge + soft halo on hover, dark gradient floor under portrait names, illuminated pilot panel |
| `components/nav/sidebar.css` | illuminated active row (light enters at the rail), glowing rail |

Why V2 looked flat: `.pd { background: var(--ag-ws-bg) }` painted an opaque layer over the room light, and every card was a solid `#131B17`.

## Shared system — `src/styles/agentory-glass.css` (opt-in, prefixed `ag-emerald-*`)
`.ag-emerald-canvas` page room · `.ag-emerald-glass` standard · `--elevated` · `--interactive` · `--exec` · `--composer` · `--portrait` ·
`.ag-emerald-btn-glow` / `.ag-emerald-btn-glass` · `.ag-emerald-glass-icon`. Tokens `--ag-glass-*`.
The prefix matters: the app already has a global `.ag-glass` (used by `ui/card.tsx`, Lead Library, Content); reusing that name
would have restyled every card in the app. Nothing here applies to a page that does not opt in.

## Performance
Static gradients only (no animated gradients, no parallax). `backdrop-filter` on two surfaces (composer, ORION) — down from
16 while the name collided. Transitions 180ms; transforms and transitions off under `prefers-reduced-motion`.

## Truthfulness kept
Unreadable KPI sources show **Unavailable** (amber), never a number; out-of-date ORION brief keeps its warning and is not shown as current.
