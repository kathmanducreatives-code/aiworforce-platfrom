# Premium dashboard — graphite, transparent glass, one emerald aurora ribbon (2026-12-04)

Branch `feat/premium-emerald-dashboard` (PR #285) on `claude/brain-v2-integration`.
Data, routing, composer behaviour and every section's content are unchanged; this is order, surfaces, light and type.

## The first viewport (2026-12-04 corrections)
1. Header — greeting, workspace, date, Company Brain and live-work status.
2. **The four agents** (Orion, Atlas, Lisa, Lyra — identity only from `PUBLIC_AGENT_LIST`). Each card is one sheet of
   transparent glass carrying only **portrait, name, role, live status and one action** (Ask Orion / Lead Library /
   Signals / Content). No nested frosted pane: the text sits on a plain transparent-to-graphite fade.
3. **The workforce composer** — the premium chat composer (`ChatComposerPro`, `listen={false}`), about 148px at rest
   (one-line input, suggestions on one line), growing as you type.
4. A quiet **"Business intelligence ↓"** cue that scrolls to the sections below.

Card height is `clamp(320px, 100svh − 400px, 400px)`: 320px at 1280×720, 400px from 800px tall up. At 1280×720 the
scroll cue ends at 657px. Portraits are drawn at full card width, anchored at the top (head, shoulders, upper torso —
no extra crop), and dissolve into the glass below.

## Below the fold — "Business intelligence"
KPIs · **Workforce today** (new: each specialist's latest activity and its two live numbers — the detail the hero
cards no longer carry, same sources) · ORION brief · recommended actions | approvals · onboarding helpers ·
activity | growth. Same components, same data.

## Visual system — `src/styles/agentory-glass.css`
- **Graphite base `#080B0C`**, neutral type (`#f0f2f1 / #a6adaa / #8b928f`).
- **One shared aurora ribbon** behind the hero: a deep-teal atmosphere (`#087F69`), a diffused emerald field
  (`#1FD6A5`), and an arc of light with a brighter mint edge (`#5FF2C8`), a fainter second strand and a localized
  mint highlight. Slow transform-only drift (26–44s loops); static under reduced motion. It fades to graphite before
  the business-intelligence sections. No card carries light of its own.
- **Transparent neutral smoked glass:** 3–6% white fill, `rgba(255,255,255,0.12)` edge, a white top-edge reflection,
  soft neutral shadows, restrained blur (`blur(12–16px)`). Blur never sits over a portrait, so nothing turns brown.
- Sidebar and chat styles are the shared branch's originals. Class prefix stays `ag-emerald-*`.

## Portrait cards — depth on hover (`src/lib/dashboard/cardTilt.ts`)
- The card leans toward the cursor (max **3°**) and rises 3px; the portrait drifts up to 5px and scales to 1.02; a
  neutral white reflection follows the cursor. Leaving the card eases everything back over 620ms.
- One set of pointer listeners on the grid, one write per animation frame, CSS variables only — no React state,
  no re-renders, no 3D library. Off for touch/pen, coarse pointers and `prefers-reduced-motion`.
- `after/hover-tilt-orion.png` (Orion, cursor near its upper right); `after/aurora-and-hover.webp` (a 6s recording:
  the ribbon drifting, then the cursor crossing all four cards).

## Soft-3D portrait slot (`src/assets/agents/dashboard/`)
Drop `orion`, `atlas`, `lisa`, `lyra` (.webp preferred, transparent background, about 4:5, head/shoulders/upper torso,
consistent scale and lighting) into that folder and the dashboard uses them automatically — no code change
(`dashboardPortraits.ts`, keyed by public agent id). The aurora then shows around each character through the glass.
Until then each agent keeps its registry portrait (the current photoreal images).

## Screenshots
`after/` (design harness, fictional data — `npm run dev:dashboard-design`): `laptop-1280x720-fold`,
`laptop-1280x800-fold`, `desktop-1440x900-fold`, `wide-1920x1080-fold`, `desktop-1440-full`, `desktop-1440-below-fold`,
`mobile-390-fold`, `mobile-390-full`, `scene-loading`, `scene-error-unavailable`, `hover-tilt-orion`,
`aurora-and-hover.webp`. `before/` holds the 20ff6012 first viewport at 1280 and 1440 for comparison.

## Truthfulness kept
Unreadable KPI sources show **Unavailable** (amber), never a number; an out-of-date ORION brief keeps its warning.

