# Premium chat UI — integrated into the unified application (2026-12-02)

| | |
|---|---|
| Starting commit (latest unified app) | `855919ff` (`fix/v6-acceptance-minor`) + `integration/unified-agentory-v6` merged (`f4e113fa`) |
| UI source | `ui/premium-chat-v1` @ `dfae0cab` |
| Merge commit | `12f5121f` (no conflicts) |
| Card standardization | `a43357c5` |
| Shared dev branch | `claude/brain-v2-integration` fast-forwarded from `76da2f30` (no rewrite) |

## What changed (frontend only)
- `supabase/**`: **0 files** — no edge function, migration, provider, approval or spend code changed. No hosted deploy is needed for the UI.
- Premium tokens (`src/styles/agentory-chat.css`, scoped to `.ag-chat`), Geist fonts, centered thread, borderless agent text,
  grouping, copy on hover, Jump to latest, loading skeleton, load-error with retry, `role="log"`.
- Composer: agent selector (Auto / Orion / Atlas / Lisa / Lyra) routes through the existing `addressedAgent` precedence
  (@mention > department > chosen > agent view). Only working controls: no stop button, no attachments.
- All chat cards share one frame (14px radius, surface token); memory, approval and sourcing-error cards keep semantic tints.
- The global chat bar uses the same tokens. One application — the premium UI is the default for every chat entry point
  (main chat, agent views, new/existing conversations, dashboard-launched workflows, Workbench, handoffs, discovery proposals);
  there is no switch or preview flag.

## Conflicts and resolutions
- Git conflicts: none. Overlap in `CanonicalSignalCard.tsx` and `WorkflowConfirmationCard.tsx` was frame-only on the UI branch;
  the latest logic (fixture-confidence wording, ATLAS V5 single execution path, LISA evidence) is preserved.
- ATLAS discovery components (`plan/ExecutionPlanCard.tsx`) received only frame classes; no props, state or actions changed.

## Tests
| Lane | Result |
|---|---|
| tsc (app) | 23 errors = baseline |
| Frontend (Deno) | 872 passed / 0 failed |
| Frontend (node .cjs) | 13 / 0 |
| Edge functions | 10,537 passed / 0 failed |
| `npm run build` | OK |
| eslint (changed files) | 20 issues before and after (all pre-existing) |
| Harness screenshots | 11 scenes × before/after, no page or console errors |

## Screenshots
`integration/before-*.png` (855919ff) vs `integration/after-*.png` (integrated): empty, orion, atlas-long, atlas-plan, lisa,
lyra, composer, states, loading, load-error, narrow (390px).

## Limitations
- Screenshots use the offline design harness (fictional data), not Brain TEST.
- The ATLAS discovery panel only appears with `scripts/test-env/brain-test ui --discovery`.
- Pre-existing eslint `no-explicit-any` findings in touched files are unchanged.
