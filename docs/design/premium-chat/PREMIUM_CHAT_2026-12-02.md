# Premium chat redesign (2026-12-02)

**Branch:** `ui/premium-chat-v1`, built from the unified integration commit `6db7ce7c` (`integration/unified-agentory-v6`). It is not merged and not deployed.

**Scope:** frontend only. These are not touched:
- Edge Functions;
- migrations;
- routing;
- provider execution or authorization;
- delegation (stays off).

## Design tokens (`src/styles/agentory-chat.css`)

| Token | Value | Use | Contrast on background |
|---|---|---|---|
| `--ag-bg` | `#0B0C0E` | application background | — |
| `--ag-sidebar` | `#101114` | sidebar | — |
| `--ag-surface` | `#15171B` | workflow and signal cards | — |
| `--ag-composer` | `#191B20` | composer surface | — |
| `--ag-user` | `#23262C` | user message bubble | — |
| `--ag-border` / `--ag-border-strong` | `#2B2E35` / `#3A3E47` | hairlines / hover and focus | — |
| `--ag-text` | `#ECEDEF` | primary text | 16.9:1 |
| `--ag-text-2` | `#9298A3` | secondary text and metadata | 6.6:1 (6.0:1 on a card) |
| `--ag-text-3` | `#6B717C` | placeholder, hints | used only for non-essential text |
| `--ag-accent` | `#75C8B1` | primary accent, send, focus | 10.1:1; send button ink `#0B0C0E` |
| ORION / ATLAS / LISA / LYRA | `#A48BE0` / `#4FB8A5` / `#6B9BEA` / `#D98AA3` | identity dots only (never backgrounds) | — |

The palette is **scoped to `.ag-chat`** (the chat workspace root). Inside the chat, the shadcn variables (`--background`, `--card`, `--border`, `--primary` and the rest) point at these tokens, so existing workflow cards inherit the palette with no per-card rewrite. The rest of the app keeps its current look until it is migrated deliberately.

**Typography:**

| Role | Setting |
|---|---|
| Interface font | Geist (already loaded; it was previously unused in the app). Geist Mono for code and identifiers, with system fallbacks. |
| Answers | 15px / 1.65 |
| Agent names | 14px semibold |
| Headings | 18px semibold (H3 15.5px) |
| Metadata | 12px |
| Composer | 15.5px |

## Component changes

| Component | Change |
|---|---|
| `ChatView` | Centred thread at 840px. User messages are right-aligned neutral bubbles. Agent answers sit **on the canvas** with no box. Consecutive answers from one agent share one header. A copy action shows on hover or focus, and is always visible on touch. Auto-scroll happens only when the reader is at the bottom (their own message always scrolls); otherwise a **Jump to latest** button appears. A skeleton shows on first load, and a **load-error state** reuses the existing `retry`. Error replies show as an inline alert. `role="log"`. |
| `MarkdownText` + `miniMarkdown` | Additive: inline code, http(s)-only links, `*italic*`, `---` rules, fenced code. It still builds React elements; identifiers like `signal_events` and `a*b` stay as written. Tables are restyled. |
| `ChatComposerPro` | A refined multiline surface that auto-grows to 240px, with a clear placeholder and focus ring. The keyboard hint reads "Enter to send · Shift+Enter new line". The send button is always present and accessibly labelled (disabled when empty). An **agent selector** offers Auto, Orion, Atlas, Lisa and Lyra: Auto sends nothing, exactly as before; a choice sends the **existing** explicit `agent` field (the same one an @mention sends), and an @mention still wins. **Not added:** stop-generation (there is no streaming and no server-side cancel) and attachments (none exist). |
| `ChatWorkspace` | `.ag-chat` root. The composer is aligned to the reading width and sits **below** the scrolling thread, so it can never overlap the last reply or card. Calmer top bar with 32px touch targets. |
| `AgentTypingIndicator` | Name, state and three restrained dots. |
| `WorkflowConfirmationCard` (ATLAS plan) | The shared card frame (surface, border, 14px radius), up to 640px. **Logic untouched:** one execution path, Start suppressed while the discovery plan owns the run, every approval, budget, provider and synthetic safeguard. |
| `CanonicalSignalCard` (LISA) | The shared card frame, with a hover border. |
| `EmptyState` | The team labels now name the current specialists (signals → Lisa, content and outreach → Lyra; "Mira" was a legacy alias). |
| `agentRegistry` | Identity accents retuned to the restrained palette. |

## Before and after

Screenshots are in `screenshots/`, rendered from the real components with fictional data (offline):

1. empty chat
2. ORION conversation
3. long ATLAS answer
4. ATLAS discovery plan
5. LISA signal card
6. LYRA draft
7. expanded composer
8. error and typing
9. loading
10. load error
11. narrow (390px)

## Local preview

```bash
npm run dev:chat-design
```

Then open `http://127.0.0.1:5188/tests/browser/chat-design/chat-design.html?scene=orion`. The other scenes are `empty`, `atlas-long`, `atlas-plan`, `lisa`, `lyra`, `composer`, `states`, `loading`, `load-error` and `narrow`.

The harness (`tests/browser/chat-design/`) mounts the real `ChatWorkspace`. Only the data hooks, the Supabase client, auth and the chat sender are offline stand-ins (Vite aliases in the harness config). Nothing from it enters the app build.

The real app against Brain TEST:
```bash
scripts/test-env/brain-test ui --discovery
```

## Tests

| Suite | Result |
|---|---|
| `tests/frontend/premiumChatDesign.test.ts` (new) | 5/5 |
| Frontend suite | 864/0 |
| Node `.cjs` | 13/0 |
| Edge suite | 10,528/0 |
| `tsc` | 23 (baseline) |
| `npm run build` | OK |
| eslint on changed files | No new findings. 8 pre-existing `any` errors on untouched lines. |

**One existing assertion was updated:** `signalsPage.test.ts` pinned the exact `addressedAgent` expression. Its intent, "the composer sends only an explicitly chosen agent", is kept and now also pins that Auto stays unset.

## Follow-ups (not in this change)

- Migrate the rest of the app (sidebar, Signals page, Company Brain) to the tokens.
- Extend the shared card frame to the remaining cards (`ExecutionPlanCard`, `MemoryOfferCard`, `OrionEvidencePanel`, lead intake/source cards).
- **Product copy for the owner to decide:**
  - the top bar still reads "ScreeningPilot · AI Workforce";
  - the default typing state for Orion reads "Organizing pipeline";
  - the mobile quick tabs (`#talent`, `@Atlas`) are legacy.
