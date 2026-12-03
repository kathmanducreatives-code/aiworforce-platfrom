# Premium dashboard — neutral black, one emerald light (2026-12-03, final revision)

Branch `feat/premium-emerald-dashboard` (PR #285) on `claude/brain-v2-integration`.
Data, routing, composer behaviour and every section's content are unchanged; this is order, surfaces, light and type.

## The first viewport
1. Header — greeting, workspace, date, Company Brain and live-work status.
2. **The four agents as large cinematic portraits** (Orion, Atlas, Lisa, Lyra — identity only from `PUBLIC_AGENT_LIST`,
   the registry's 768px `*-cinematic.webp` portraits). Each card keeps its live status, latest activity, two real
   metrics and its action (Ask Orion / Lead Library / Signals / Content).
3. **The workforce composer** — the premium chat composer (`ChatComposerPro`, `listen={false}`), suggestions on one line.

Card height is `clamp(320px, 100svh − 350px, 560px)`, so the composer stays in view from 1280×720 up to 1920×1080.
On short windows (< 820px tall) the activity line gives way first; narrow cards put the action under the metrics.

## Below the fold — "Business intelligence"
KPIs · ORION brief · recommended actions | approvals · onboarding helpers · activity | growth. Same components, same data.

## Visual system — `src/styles/agentory-glass.css`
- Vercel-inspired neutral black: `#000` page, `#ededed / #a1a1a1 / #8f8f8f` type, white hairline borders.
- Transparent glass cards (`rgb(255 255 255 / .028)` fill, 1px hairline). **No per-card glows**: KPI corner lights,
  portrait accent halos, hover halos and tinted surfaces are gone. Hover brightens the edge only.
- **One moving emerald light** (`.pd__aura`): two soft radial fields drifting on 38s/52s loops behind the whole page,
  sticky to the viewport while you scroll. Transform-only animation (compositor), static under `prefers-reduced-motion`.
- Emerald otherwise appears only as the composer's send button, focus rings and data fills.
- Backdrop blur on one surface (the composer). Sidebar and chat styles are back to the shared branch's neutral originals.
- Class prefix stays `ag-emerald-*` (the app already has a global `.ag-glass` used by `ui/card.tsx`).

## Truthfulness kept
Unreadable KPI sources show **Unavailable** (amber), never a number; an out-of-date ORION brief keeps its warning.

Screenshots in `after/` come from the design harness (fictional scenes): `npm run dev:dashboard-design`.
