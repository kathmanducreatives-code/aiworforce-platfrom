# Agentory design system — foundation, audit and migration plan

Status: foundation landed with PR #285 (dashboard hero, dashboard-to-chat hand-off, Workforce Chat).
Every other page is still on its pre-foundation styles. This document records the foundation, what is
inconsistent today, and the order to migrate the rest **without a big-bang rewrite**.

## 1. Foundation (`src/styles/agentory-foundation.css`)

| Token | Value | Use |
|---|---|---|
| `--ag-obsidian` | `#080B0C` | page background |
| `--ag-graphite` | `#0D1111` | sidebars, drawers |
| `--ag-elevated` | `#151A1B` | cards, menus, dialogs |
| `--ag-elevated-2` | one step above elevated | hover rows, selected items |
| `--ag-primary` | `#1FD6A5` | primary action, focus, active state — nothing else |
| `--ag-mint` | `#5FF2C8` | highlight on primary (glints, live dots) |
| `--ag-hairline` / `--ag-hairline-strong` | white 6% / 10% | borders, separators |
| `--ag-fg`, `--ag-fg-2`, `--ag-fg-3` | text primary / secondary / tertiary | |
| status | success, warning, danger, info | badges and dots only |
| radii | `--ag-r-sm` 8, `--ag-r-md` 12, `--ag-r-lg` 16, `--ag-r-xl` 22 | |
| motion | 180–280 ms, `cubic-bezier(0.2,0.8,0.2,1)`; reduced motion → opacity only | |

Rules:

- Neutral surfaces dominate. Emerald marks *the one thing to do* and *where you are* — never a background wash.
- Glass (translucent fill + hairline + blur) only on the dashboard hero and floating surfaces over imagery.
  Dense pages (tables, lists, settings) use opaque `--ag-elevated` — no `backdrop-filter`.
- The dashboard keeps its aurora. Chat gets a single static, low-opacity glow. Every other page: plain obsidian.
- Composer: one surface, no nested boxes (`.ag-composer`, `.ag-composer--embedded` inside a glass card).

New names were used deliberately: `index.css` defines `--ag-text`/`--ag-surface` as RGB triplets while
`agentory-chat.css` defines the same names as hex. The foundation re-points the old names only inside `.ag-chat`.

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
| Workforce Chat | **Done** (PR #285): header, docked sidebar / mobile drawer, composer, suggestions | message bubbles, approval and tool cards still old colours |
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
3. **Chat interior** — message bubbles, approval cards, tool/result panels onto foundation tokens (finishes the chat).
4. **Dense data pages** — Lead Library, Lead Scraper, Signals: remove `backdrop-blur` from tables and lists,
   opaque `--ag-elevated` cards, neutral badges, emerald only on the primary action and selected row.
5. **Work pages** — Awaiting You, Workflows, Content, Sequences: same treatment; unify status chips.
6. **Agents + Company Brain** — use `AgentPortrait` cutouts everywhere, one card spec.
7. **Settings, Integrations, Billing, Workbench** — tokens only.
8. **Retire `agentory-chat.css` / `agentory-glass.css` tokens** once nothing references them; add a lint ratchet on
   raw hex in `src/components` (count may only go down), like the existing eslint/tsc ratchets.

Each step: no data, routing, authorization or agent-permission changes; screenshots before/after at 1440, 1280
and 390 wide; `npm run test:ui`, both ratchets and the build must pass.
