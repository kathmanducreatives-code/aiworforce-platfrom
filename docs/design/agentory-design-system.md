# Agentory design system — foundation, audit and migration plan

Status: foundation landed with PR #285 (dashboard hero, dashboard-to-chat hand-off, Workforce Chat,
agent status language, sidebar, chat text tokens).
Every other page is still on its pre-foundation styles. This document records the foundation, what is
inconsistent today, and the order to migrate the rest **without a big-bang rewrite**.

## 1. Foundation — Obsidian Platinum (2026-12-13)

Predominantly neutral (≈90–95%): obsidian, graphite, silver, platinum white. Emerald is the brand's
**atmosphere** (the moving ambient light) and a **selective accent** (focus, active state, verified data) —
never the default colour of a button, card, border or chart.

| Token | Value | Use |
|---|---|---|
| `--ag-obsidian` | `#0B0C0E` | canvas |
| `--ag-graphite` | `#111315` | sidebar, docked panels |
| `--ag-elevated` / `--ag-elevated-2` | `#17191C` / `#1E2024` | cards, menus / selected rows |
| `--ag-platinum` (+ `-hover`, `-press`, `-ink`) | `#ECEEF0` on `#0B0C0E` ink (16.8:1) | primary action |
| `--ag-control` / `--ag-control-hover` | `#1B1D20` / `#222428` | secondary buttons |
| `--ag-primary` | `#46C6A0` | focus ring, active rail, verified data — nothing decorative |
| `--ag-forest` | `#142D25` | the ambient light only |
| `--ag-fg`, `--ag-fg-2`, `--ag-fg-3` | `#F2F2F3` 17.5:1, `#A1A5AD` 7.9:1, `#82868E` 5.4:1 | text |
| `--ag-data` | `#B9BDC4` | ordinary chart data (silver) |
| `--ag-attention` / `--ag-negative` / `--ag-info` | `#D9A95B` / `#D9786E` / `#7C9FD9` | warnings / failures / informational |
| `--ag-r-btn` | 7px | buttons |
| type | Geist Sans + Geist Mono, headings ≤ 600, tabular figures for data | |

Tailwind mirrors this: `primary` is platinum, `card`/`popover`/`secondary`/`muted`/`accent` are graphite,
and the `emerald` scale is retuned around `#46C6A0` so the accent that remains reads calm.

Buttons (`components/ui/button.tsx` → `.ag-btn-*` in `index.css`): **primary** platinum with dark ink,
**secondary/outline** graphite with a hairline, **ghost** text until hovered, **destructive** muted red.
No gradients or glows; the only emerald is the keyboard focus ring.

Ambient light (`components/layout/AmbientBackdrop.tsx` + `styles/agentory-ambient.css`): one backdrop at
shell level, two diffused emerald pools drifting on 52 s / 68 s loops, transform-only, strongest on the
dashboard and calm on tables, chat and settings; it never resets between pages and stops under
`prefers-reduced-motion`. Pinned by `tests/frontend/appBackdrop.test.ts`.

Rules:

- Neutral surfaces dominate. Emerald marks *the one thing to do* and *where you are* — never a background wash.
- Glass (translucent film, hairline, blur) only on navigation, agent cards, composers and surfaces that float over the page.
- **Navigation is smoked glass** (`.ag-smoked`: the sidebar, the chat's conversation list). The room is almost black at its left edge, so
  glass there has nothing to show; a still layer of smoke (`--ag-smoke`) stands behind it, cut to its exact width, and the page beside it is
  untouched. Keep the glass between about 9 and 38 of 255 so that the smallest label stays above 4.5:1.
- **The same glass at five strengths** (tokens `--glass-*` in `styles/agentory-foundation.css`, ladder in `styles/refined-titanium.css`):

  | Class | For | Film | Haze |
  |---|---|---|---|
  | `.ag-smoked` | sidebar, conversation list | 50% | the room's smoke behind it |
  | `.ag-smoked--card` | agent cards | 62% | yes, one stretch shared by the row (`--haze-w`, `--haze-x`) |
  | `.ag-smoked--command` (and `.ag-composer`) | where a request is typed | 78% | yes, broad |
  | `.ag-float` | menus, popovers, tooltips; search and dialogs | 80%, page dimmed behind | only the large ones |
  | `.ag-sheet` / `.ag-smoked--sheet` | a panel that slides over a page | 80% | no |

  What makes them one family is the neutral film and the edge: a fine light line with a dark one outside it (`--glass-rim`). `--glass-haze` is
  the sidebar's smoke, thinner. No surface is brighter than the sidebar's brightest point (about 30 of 255), and the faintest text stays above
  4.5:1. Popover, DropdownMenu, Select, Tooltip, Dialog and Sheet already use the material: do not restyle them, and do not write a new
  `rgb()` fill or `blur()` for a floating surface.
- **Not glass:** charts, tables, forms, evidence, docked reading panes, and the Overview's Business intelligence card (plain fill, shared edge).
  Every strength turns solid without `backdrop-filter` or when reduced transparency is asked for.
  Dense pages (tables, lists, settings) use opaque `--ag-elevated` — no `backdrop-filter`.
- One moving ambient light for the whole app (see above); chat adds only a faint static glow at the top.
- Composer: one surface, no nested boxes (`.ag-composer`, `.ag-composer--embedded` inside a glass card).

New names were used deliberately: `index.css` defines `--ag-text`/`--ag-surface` as RGB triplets while
`agentory-chat.css` defines the same names as hex. The foundation re-points the old names only inside `.ag-chat`.

## 1.1 Craft rules (2026-12-29)

First applied to Analytics, the Overview's Business intelligence and the sidebar; other pages still use the older sizes.

- **One scale** (`styles/typography.css`): `--tx-note` 12, `--tx-label` 13, `--tx-text` 14, `--tx-head` 14/500, `--tx-lead` 22,
  `--tx-figure` 28. Weights: 400 reads, 500 names, 600 titles. Use `font: var(--tx-label)`; do not add a size between two steps.
- **One sheet, no boxes.** A page is divided by one hairline above each section. A panel is only for something that lies over
  or apart from the page (the Overview's intelligence card, a sheet, a menu).
- **Charts are continuous and settled.** Solid columns, lines with a soft area, thin progress bars, rings and one funnel, as approved in
  `0258e236` and restored 2026-12-29. One block or cell per record was tried and rejected; a new chart form needs approval first.
  A day known to be empty has a short tick on the ground line; an unknown day has none.
- **Figures share one line**: name, number and note on common baselines, rules in the middle of the gap. A figure never truncates.
- **A class belongs to one component.** Two components sharing a class name is how the metrics bar came to be clipped.
- **Colour means state**: teal is verified, qualified or completed; amber waits for you; red failed; everything else is grey.
- **Say it once.** No label, badge or link repeats what is already on screen. An explanation sits behind the title's dotted underline.
- Grids that hold text use `minmax(0, 1fr)`, or one unwrapped line widens the page.

## 1a. Agent status language (`lib/agent3d/agentStatus.ts`, `AgentStatusChip`, `.ag-status`)

| Tone | Word | Dot | When (backend evidence only) |
|---|---|---|---|
| ready | Ready | emerald | live read succeeded, nothing running/waiting/blocked |
| working | Working / Thinking | soft blue, gentle pulse | a task is `running` (fresh) or a reply/plan is being produced |
| attention | Needs you | amber | a pending approval is attributed to the agent |
| done | Completed | emerald check | a task finished within the last 2 min |
| failed | Failed | muted red | a task failed within the last 2 min |
| blocked | Blocked | muted red | a real setup gate (e.g. Company Brain incomplete) |
| unknown | Unknown | grey | the live read failed — never shown as Ready |
| offline | Unavailable | grey | reserved: there is no agent presence source today, so it is never derived |

Colour sits on the dot and the text only, on a neutral pill. Dashboard cards and department pages use the
same chip. Chat activity dots use the working blue; per-agent identity hues are no longer used as status dots.

## 1b. Sidebar

Graphite `rgb(13 17 17 / 0.94)`, 1.5px strokes on one icon chassis (chat included), 18px group rhythm,
a neutral active pane (no outline) with a 2px emerald rail and emerald icon, one label weight in every state, counts as plain numbers rather than pills, real tooltips when collapsed
(keyboard focus shows them), 220ms collapse. Credits are neutral; a failed read says "Credits unavailable"
instead of a fabricated "0 / Low".

## 1c. Shell rules (Stage B, 2026-12-10; full audit in `ui-audit-2026-12-10.md`)

- **One background.** `AmbientBackdrop` (`components/layout/AmbientBackdrop.tsx`) is the only background in the app. `MainLayout` mounts it once and `backdropFor(pathname)` picks the variant: `dashboard`, `leads`, `signals`, `content`, or `app` for every other page. Pages never mount a backdrop and never paint an opaque page background (`.ag-emerald-canvas` is transparent). The variants share the Lead Library base, grid and palette and differ only in where the light falls. The dashboard adds one stronger, diffused pool behind the agent row. Nothing animates. The ribbon aurora (`DashboardAurora`, `aurora-*.svg`) is retired.
- **One sidebar width.** `lib/sidebarPolicy.ts`: the same width on every route. Until the person toggles it, it is open at viewport ≥ 1440px and compact below. A toggle is one preference, kept in localStorage and applied everywhere.
- **Shortcuts.** Cmd/Ctrl+K opens the command palette, as the top bar's hint says. Cmd/Ctrl+J toggles Workforce Chat, which is also the palette's first quick action.
- **One header pattern.** `layout/department/DepartmentHeader` (Signals, Leads, Content), and `shared/PageHeader` with the same proportions: tracked eyebrow (or breadcrumbs on that line), 24px semibold title, 13.5px muted description, agent or status plus actions on the right.

## 1d. Agent identity (Stage D, 2026-12-10)

- The public workforce is four departments: **Orion** (Executive Intelligence, the coordinator), **Atlas** (Sales & Lead Intelligence), **Lisa** (Signals & Market Intelligence), **Lyra** (Content & Marketing). Names, titles and portraits come from `src/config/agentRegistry.ts`; render `profile.name`, don't hard-code it.
- Legacy names (Pilot, Scout, Aria, Hawk, Penn, Scribe, Mira) are backend slugs only: DB rows, task types, routing. Never rename the slugs; never show the names. Mapping: Pilot → Orion; Scout / Aria / Hawk → Atlas (Scout's signal radar → Lisa); Penn / Scribe / Mira → Lyra.
- Canned prompts sent to chat carry no agent name. The backend treats `@orion`, `Orion,` and `ask orion` as an explicit address, so naming an agent in a canned prompt changes routing.
- `tests/frontend/agentIdentityDisplay.test.ts` fails on any legacy name in UI copy, outside comments.

## 1e. Chat entry, shell surfaces, blur (Stage E, 2026-12-10)

- Nothing floats over page content. Workforce Chat opens from the **top-bar launcher** (`ChatLauncher`, "Workforce chat ⌘J"), the sidebar's Workforce Chat item, ⌘J, ⌘\\ or the ⌘K palette. On mobile the launcher is an icon in the header. The dashboard keeps its own embedded composer. The old floating `CommandDock` is deleted.
- Shell chrome uses `.ag-shell-bar` (top bar, mobile header: obsidian at 62% with the one shell blur) and `.ag-shell-panel` / `.ag-shell-panel--solid` (department rail, sheets, mobile menu: graphite, no blur). No raw near-black hex in the shell.
- Backdrop blur only on large surfaces over moving or varied content (cards, agent glass, the composer, the bars). Never on small repeated controls: `.ag-btn`, chips, pill actions. Measured in the signed-in app: dashboard 31 → 16 blurred elements, Lead Library 8 → 6.
- Placeholder data never renders: the palette names agents from the registry, and the mock dock roster (`dockAgents.ts`) is gone.

## 2. Audit — what is inconsistent today

Measured across `src/components` (`.tsx`):

- **148 distinct raw hex colours** and **28 distinct radius classes** in component code.
- **Four competing token sets**: shadcn HSL (`index.css`, 272 custom properties), `agentory-chat.css` (65, hex),
  `agentory-glass.css` (18), `premium-dashboard.css` (10). Two of them define `--ag-text` with incompatible formats.
- Hot spots (raw hex / `backdrop-blur` / tailwind emerald-or-green uses):

| Area | Hex | Blur | Green | Notes |
|---|---:|---:|---:|---|
| `components/chat` | 639 | 8 | 285 | migrated surfaces now inherit via `.ag-chat`; message bubbles, approval cards and tool panels still hard-code colours |
| `components/landing` | 181 | 6 | 156 | marketing; out of scope for the app system |
| `components/discovery` | 128 | 0 | 16 | |
| `components/signals` | 60 | 4 | 142 | heavy green — badges and charts compete with actions |
| `components/leads` / Lead Library | 36 | 5 | 22 | table on blurred glass |
| `components/lead-scraper` | 8 | 27 | 15 | most blur in the app, on a dense page |
| `components/workflows` | 4 | 4 | 36 | |
| `components/workforce` (Agents) | 1 | 9 | 29 | |
| `components/icp` | 10 | 10 | 20 | |
| `components/dock` | 10 | 7 | 13 | |
| `components/onboarding` | 0 | 8 | 1 | |

Page-by-page (the pages asked about):

| Page | State | Main issues |
|---|---|---|
| Overview (`/dashboard`) | **Done** (PR #285) | — |
| Workforce Chat | **Done** (PR #285): header, docked sidebar / mobile drawer, composer, suggestions, 526 text colours → tokens | Workbench tables (LeadResultsView, LeadSpreadsheet) still carry their own surfaces |
| Awaiting You | old | green used for neutral counts; cards mix glass and opaque |
| Workflows | old | 36 green uses; status chips all green-ish |
| Signals | old | 142 green uses; source/score badges overpower the primary action |
| Lead Library | old | dense table on blurred glass; row hover too bright |
| Content | old | 5 blur layers on one page |
| Sequences | old | inconsistent radii; buttons use three styles |
| Agents | old | 9 blur layers; old portrait crops — should use `AgentPortrait` cutouts |
| Company Brain | old | mixed card radii; section headers in emerald |
| Integrations | old | mostly neutral already; connected state uses green fill instead of a dot |
| Settings / Billing | old | 8 raw hex, 13 green |
| Workbench | old | dev-styled; fine to leave last |

Cross-cutting: buttons (3 primary styles), inputs (2 heights, 3 focus rings), dropdowns (shadcn default vs
custom), status badges (filled green vs dot), tables (no shared row/hover spec), modals (blur backdrop vs scrim),
loading/empty/error states (each page has its own).

## 3. Migration plan (prioritised, one PR per step, no behaviour changes)

1. **Primitives first (`components/ui`)** — map shadcn variables (`--background`, `--card`, `--primary`, `--ring`,
   `--border`, `--radius`) onto the foundation tokens in `index.css`. One change re-skins every shadcn Button,
   Input, Select, Dialog, Sheet, Dropdown, Tabs, Table. Biggest win, smallest diff. Verify with the design harness.
2. **Shared states** — one `EmptyState`, `ErrorState`, `LoadingRows` (skeleton) and `StatusDot`/`StatusBadge`;
   replace per-page versions as pages are touched.
3. **Workbench interior** — lead tables and drawers inside the chat Workbench onto foundation surfaces.
4. **Dense data pages** — Lead Library, Lead Scraper, Signals: remove `backdrop-blur` from tables and lists,
   opaque `--ag-elevated` cards, neutral badges, emerald only on the primary action and selected row.
5. **Work pages** — Awaiting You, Workflows, Content, Sequences: same treatment; unify status chips.
6. **Agents + Company Brain** — use `AgentPortrait` cutouts everywhere, one card spec.
7. **Settings, Integrations, Billing, Workbench** — tokens only.
8. **Retire `agentory-chat.css` / `agentory-glass.css` tokens** once nothing references them; add a lint ratchet on
   raw hex in `src/components` (count may only go down), like the existing eslint/tsc ratchets.

Each step: no data, routing, authorization or agent-permission changes; screenshots before/after at 1440, 1280
and 390 wide; `npm run test:ui`, both ratchets and the build must pass.

## 4. Page direction for the follow-ups

- Lead Library — professional, data-first: opaque `--ag-elevated` table, 13px tabular numbers, one emerald action per row, no blur.
- Signals — intelligence feed: one card per signal, source + date always visible, neutral badges, status chips from §1a.
- Company Brain — structured knowledge: section headers in `--ag-fg`, not emerald; consistent field rows.
- Content — minimal creative workspace: drafts on plain surfaces, preview pane quiet.
- Workflows — clear and functional: step states with the §1a tones; no continuous animation.
- Settings / Integrations — quiet: tokens only; "connected" as a dot, not a green fill.

## 1f. Stage F — remaining pages

- **Billing** and **Client Metrics** use `PageHeader`, `.ag-glass` and tokens. A value the app could not read is shown as unavailable ("—", "Balance unavailable"), never as 0, a default 30, or "$N/A".
- **Credits:** `getCreditState()` throws `CreditStateUnavailable` when there is no session or workspace yet, or when a query fails. `useCreditBalance` keeps the last good state and re-reads once auth restores the session. This fixes a page load that showed 0 credits before sign-in finished.
- **Client Metrics** maths lives in `src/lib/clientMetricsModel.ts`. Averages are weighted by placements, and clients with no data are left out.
- `/workforce` redirects to `/dashboard` while the workforce dashboard flag is off.
- **Tabs (`DepartmentTabs`):** labels never wrap, and padding is tighter below `sm`. In Lead Library the tabs take their own row on phones.
- **Neutral hex literals → tokens:** `text-foreground`, `text-muted-foreground`, `--ag-fg-body`, `--ag-fg-2`, `--ag-fg-3` and `--ag-graphite`. `tests/frontend/appColourTokens.test.ts` guards this. Out of scope: landing/marketing art, dev screens, brand colours, and the lead spreadsheet's pre-blended opaque rows.

## 1g. Stage G: accessibility, responsive layout, measured performance

### Accessibility
An in-page audit checked 12 signed-in pages at 1280×720, 768×1024 and 375×812. It looked at accessible names, alt text, form labels, duplicate ids, WCAG AA text contrast and off-screen or clipped controls. After this stage, every page passes at all three sizes.

- **Contrast:**
  - `text-neutral-500/600` and `text-muted-foreground/40–80` measured 3.4–4.3:1 on the app's surfaces. They are now `--ag-fg-3` (#7d8582), which measures 4.7–5.2:1 on page, card and raised surfaces. That is 350 uses in 117 files.
  - `.font-label` (#5a6068, 3:1) and the `text-tertiary` colour now use the same token.
  - Landing and dev screens are out of scope.
- **Names:**
  - mobile header menu, command and close buttons;
  - the notification bell, including its unread count;
  - the Workflows search and both selects;
  - Lead Library search;
  - the Lisa copilot field.
- **Dialog titles:** six Radix dialogs and drawers had no Title. Each existing visible heading is now wrapped in `DialogPrimitive.Title asChild`, with no visual change. The mobile sidebar gets an `sr-only` title.
- **Unique ids:** `WorkflowThumbnail` used the workflow's id for its SVG pattern id, which duplicated when a card rendered twice. It now uses `useId()`.
- **Focus:** checked with real Tab presses on the dashboard; every stop shows a ring. The composer's `:focus-within` ring had been out-ranked by the glass card rules, so it never showed. It now does.

### Responsive layout
- `DepartmentHeader`: below `sm`, the actions take the full width and wrap.
- Department metric strip: 2×2 with full labels on phones.
- Lead stages: on phones they scroll sideways at 112px each, instead of shrinking to initials.
- Signal brief: its button wraps below the headline.
- **Agent chat on phones and tablets:** opened from a header button. The floating "Open Lisa chat" button that covered the filters is gone.
  - This also fixes an existing bug: the desktop "Close Lisa chat" toggle showed on phones, because `DEPT_ACTION`'s `inline-flex` beat `hidden` in tailwind-merge.

### Performance (lab, measured)
- **Setup:** headless Chrome on an Apple M4 (ANGLE Metal, real GPU), DPR 2, dashboard design harness `?scene=full`.
- **Inputs:** synthetic pointer sweeps across the four portraits at about 60 events/s. Tilt was confirmed engaged during the run: `data-tilt="on"` and `--tilt-px` moving. Then wheel scrolling into the BI section.
- **Dropped frame:** any frame longer than 25 ms.

| Viewport | CPU | FCP | CLS | Tilt fps / p95 / dropped | Scroll fps / p95 / p99 / dropped | Long tasks |
|---|---|---|---|---|---|---|
| 1920×1080 | 1× | 576 ms | 0.014 | 60 / 16.8 ms / 0% | 56.5 / 16.8 / 33.4 ms / 3.1% | 0 |
| 1440×900 | 1× | 276 ms | 0.0001 | 60 / 16.7 ms / 0% | 58.5 / 16.8 / 33.4 ms / 2.6% | 0 |
| 1440×900 | 4× slower | 356 ms | 0.0001 | 60 / 16.7 ms / 0% | 58.3 / 16.8 / 33.3 ms / 3.0% | 0 |
| 1280×800 | 1× | 148 ms | 0 | 60 / 16.7 ms / 0% | 57.5 / 16.8 / 33.4 ms / 4.3% | 0 |
| 1280×720 | 1× | 156 ms | 0 | 60 / 16.7 ms / 0% | 57.5 / 16.8 / 33.4 ms / 4.3% | 0 |

**What the numbers do and don't show:**
- Portrait tilt, parallax and reflection hold 60 fps on this machine.
- Scrolling holds a 16.8 ms p95 but drops 3–4% of frames. Those are single missed frames (about 33 ms), with no long tasks behind them.
- FCP comes from the dev server, so it is not a production load time.
- Nothing here was measured on lower-end GPUs.
