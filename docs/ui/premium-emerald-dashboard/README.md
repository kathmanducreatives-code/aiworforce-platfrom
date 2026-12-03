# Premium dashboard — graphite, smoked glass, an emerald aurora (2026-12-03)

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

## Visu## Visual system — `src/styles/agentory-glass.css`
- **Graphite base** (`#0b0d0f → #08090b`), neutral type (`#f0f2f1 / #a6adaa / #8b928f`).
- **Emerald as ambient light, not a wash:** an aurora behind the hero only — an emerald body, a teal wing and a crisp
  mint core drifting on 34s / 46s / 28s loops, a faint grid where the light falls — fading out before the
  business-intelligence sections, which sit on clean graphite. Transform-only animation; static under reduced motion.
- **Palette:** clean emerald-teal `#1fd6a5`, highlight `#5ff2c8` (replaces the darker, yellower greens).
- **Smoked glass on every major card:** gradient fill over a graphite tint, `backdrop-filter: blur(20px) saturate(150%)`,
  a 1px white/emerald-tinted edge, and a reflection line along the top edge. Soft shadows; **no per-card green halo**.
  Hover brightens the edge and reflection only.
- **Agent cards:** portraits with depth shadows; name, role, metrics and action sit on a floating smoked-glass pane
  (low saturation, so it stays graphite over skin tones). On short windows the portrait rises so faces stay clear.
- **Composer:** the same glass, denser (`blur(24px)`), emerald-tinted focus edge and an emerald send button.
- Sidebar and chat styles are the shared branch's originals. Class prefix stays `ag-emerald-*` (avoids the global `.ag-glass`).

hfulness kept
Unreadable KPI sources show **Unavailable** (amber), never a number; an out-of-date ORION brief keeps its warning.

Screenshots in `after/` come from the design harness (fictional scenes): `npm run dev:dashboard-design`.
