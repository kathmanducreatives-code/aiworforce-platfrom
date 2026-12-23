# Discovery Engine: offline audit and acceptance (D1 + D2), 2026-12-23

- **Branch:** `claude/discovery-offline-acceptance`, built from the deployed lead-pipeline commit
  `6c93d839`, plus the D1 run sheet (`claude/d1-discovery-readiness`) and D2
  (`claude/d2-commercial-intelligence`, which merged with no conflicts).
- **Nothing was deployed, no paid call was made, no billing or secret was changed.**
- **Synthetic data:** every company used here is synthetic (`tests/fixtures/discovery-synthetic`,
  `.example` domains, `_synthetic: true`). No result in this document is real-world evidence.

## 1. Audit

### AmericanMaid live attempt (Brain TEST, 2026-12-23 12:41 UTC)

- **What happened:** the plan was approved (worst case $0.0241). Apify answered the company-lookup start
  with a definite 4xx, so the ledger reserved $0.02005 and then released it, and no Apify run was
  created. Actual charge: **$0**.
- **Defect A: the reason was discarded.** Every Apify step reported only the error's class name
  (`company lookup failed (ApifyRefusal)`). The transport had kept 300 raw characters of Apify's body,
  which went nowhere, so the cause cannot be known from what was stored. **Fixed (§2.1).**
- **Defect B: spend was mis-reported.** The run card said $0.02005 "counted at its worst case" for a
  start that was refused before anything ran; the ledger, which is authoritative, said released.
  **Fixed (§2.1).**
- **Cause:** unknown. The likely causes:
  - the account's plan or usage limit;
  - the token's permission to run actors;
  - the actor's rental or access terms;
  - the pinned build `0.0.46` no longer existing.

  The next live attempt, run on the fixed code, will name it (§4).

### D1 findings (code read and offline runs)

| # | Finding | Status |
|---|---|---|
| D1-1 | The Apify refusal reason was discarded (Defect A) | fixed |
| D1-2 | A refusal was reported as worst-case spend (Defect B) | fixed |
| D1-3 | Size-band authority was judged on the real clock at observation, so 6 dated tests expired today (2026-09-24 + 90 days) | fixed (optional observation clock; live behaviour unchanged) |
| D1-4 | The saved hand-off lead has `signal_id`, but its own `raw.signals` is empty, so the rank shows "no signals collected" | open (gap: §3) |
| D1-5 | `fit_score` is 0 for an eligible hand-off company (no rank factor fires) | open: D2's opportunity score covers it; wiring is not done |
| D1-6 | The proven 51–200 band is not written to `accounts.employee_count` (`company_facts.employee_count` unknown) | open |
| D1-7 | The Brain's preference "Manufacturing" does not match the record's label "Plastics Manufacturing" (ranking only) | open: taxonomy matching |
| D1-8 | The lead row's status is `qualified` while D1/D2 say `eligible` | open: Account 1 fixes the wording after D1 |

### D2 findings

- **What exists:**
  - mandatory/preferred criteria;
  - the four-question company assessment;
  - a shared commercial assessment (M2, held store);
  - account-based decision-makers;
  - ORION's commercial brief.
- **What was missing for offline acceptance:**
  - an adapter from D1 output: **added**;
  - an opportunity score: **added**;
  - any test fed by real D1 runs: **added**.
- **Still not wired:** no deployed function imports `commercial/*`, which the module graph confirms.

### ORION and the Company Brain

- **ORION reads the saved D1 rows** (`orionWorkspaceFacts`: accounts and lead_candidates). It sees the
  account, domain, industry and lead.
- **ORION gaps** (test H3 pins them; ORION's code is Account 1's):
  - ORION counts a company's signals by matching `signal_events.subject_key` against the domain, and
    never reads `lead_candidates.signal_id`. A hand-off lead therefore shows **0 signals**.
  - The lead shows status "qualified", fit_score 0 and an empty employee count.
- **The Company Brain** supplies the rules (REQUIRED 10–200, US, industries) and the person's decisions
  (rejected refs). It is **not** a store of prospect facts, and no code writes discovery evidence into it.
  - Qualified evidence lives on `accounts` and `lead_candidates.raw` (with evidence ids and URLs).
  - It reaches ORION through the commercial brief (`[E#]` citations, verified by tests).
  - Whether prospect evidence should ever become Brain memory is a **design decision for the Brain
    owner**; it was not built.

## 2. What was built (all offline)

### 2.1 Provider refusal diagnostics (`leadPipeline/runErrors.ts`, `apifyRuns.ts`, 8 step modules)

- **The transport** keeps Apify's envelope as `type — message`.
- **`safeProviderMessage`** removes:
  - Apify tokens and `sb_secret_`/`sk-` keys;
  - Bearer/Basic values and JWTs;
  - `key=value` secrets;
  - URL query strings;
  - emails;
  - long mixed ids.

  It strips control characters and caps the result at 240 chars.
- **Every Apify step's reason now reads**, for example:
  `company lookup failed (ApifyRefusal: apify refused the start (403): actor-is-not-rented — You must rent this Actor…); refused before it ran; nothing was charged, not retried`.
- **`failedChargeUsd`:**
  - a refusal costs $0;
  - a failed run with a receipt costs its receipt;
  - anything else costs its worst case;
  - **a ledger refusal because an earlier start may have bought keeps that worst case**, so it is never
    reported as "nothing charged". An existing scenario caught this during the work.

### 2.2 Synthetic provider fixtures (`tests/fixtures/discovery-synthetic/apifyCompanies.ts`)

- **Records:** they copy the recorded harvestapi/linkedin-company layout and the recorded prices
  ($0.004 per company + $0.00005 per start).
- **The AmericanMaid world:**
  - exact match;
  - same company under another legal form;
  - a different company with the same name;
  - a similar but different name;
  - no size band and no HQ;
  - 1001–5000 employees.
- **Six representative Apify refusals** (401, 402, 403 ×2, 404, 400). Each message embeds a token, a URL
  query or an email that must never leak. These are **shapes, not recordings**: the exact type strings
  must be confirmed live.
- **The fake Apify** (`scripts/dev/atlas-sim/fakeApifyAsync.ts`) gained `startError`.

### 2.3 D2 additions (`supabase/functions/_shared/commercial/`)

- **`discoveryBridge.ts`** turns a saved D1 row, its LISA signal and the contract into D2 input:
  - a check is `proven` only when the company record decided identity, size or HQ;
  - the hand-off signal is the buying trigger, at LISA's own level, so a single source stays
    "unverified";
  - cross-workspace or mismatched signals are refused;
  - synthetic data is flagged.
- **`opportunityScore.ts`** is a deterministic 0–100 score, with every point explained:

  | Component | Points |
  |---|---|
  | eligibility | 35 |
  | trigger | 25 |
  | alignment | 20 |
  | buyer | 12 |
  | product | 8 |

  - Not actionable: no score.
  - Eligibility pending: capped at 49 and tiered "needs verification".
  - An unverified trigger earns half credit; triggers decay between 90 and 365 days.
  - Synthetic results are stamped. The word "qualified" never appears.

## 3. Test evidence (this branch, 2026-12-23)

| Suite | Result |
|---|---|
| **Full edge suite** (`deno test tests/edge-functions`) | **11,041 passed, 0 failed** (before: 10,977 passed, 6 failed) |
| `discovery/d1OfflineAcceptance.test.ts` | 25 / 25 |
| `discovery/d2OfflineAcceptance.test.ts` | 18 / 18 |
| `leadPipeline/providerFailureReason.test.ts` | 5 / 5 |
| Type-check: lead-pipeline, lisa-monitor, pilot-chat | 0 errors |
| Frontend (`deno test tests/frontend`) | 938 passed, 5 failed: node-only `.cjs` tests, identical before this work |

**What the offline acceptance covers** (real handler, signed approval, the async ledgered Apify path,
the HTTP transport and the fake Apify):

- **E1–E2 (end to end):**
  - hand-off, then a deterministic contract (no model call), then a signed plan ($0.0241 worst case,
    LeadOcean 0);
  - then the lookup and record steps, ending eligible;
  - spend $0.0081 from receipts; both ledger rows settled;
  - the lead carries `signal_id`, stays in its workspace, and holds no contact data;
  - a repeat buys nothing.
- **R1–R3 (refusals), for each of the six:**
  - the status and type are shown, with no token, email or query anywhere in the response;
  - $0 at the step, run and outcome level, and the ledger row is `released`;
  - one start, no retry, nothing written;
  - re-approving after a fix is a fresh start.
- **F1–F3 (failures that may have bought):**
  - a 5xx or a dropped start is counted at its worst case, is `uncertain`, and is never bought twice;
  - an empty lookup bills only its start;
  - no record is bought for an unidentified company.
- **I1–I6 (identity):**
  - ambiguous: none chosen;
  - another legal form: same company;
  - a similar name: not found;
  - duplicate rows: one company;
  - missing size: never eligible;
  - out of range: never eligible;
  - synthetic data is never labelled verified.
- **L1–L3 (ledger):**
  - reservation = the step's worst case;
  - settled ≤ reserved;
  - workspace and mission scoped;
  - a cap below the worst case is never runnable.
- **H1–H3 (hand-off):**
  - the signal must exist in the workspace;
  - contradicted, dismissed or unread signals are refused before planning;
  - the plan shows grounded single source, not verified.
- **D2 Q1–Q5, S1–S3, O1–O5, H1–H5:**
  - eligibility on proven evidence only;
  - a provider-only fail is pending, never a rejection;
  - preferences never exclude;
  - trigger levels are never upgraded;
  - the score is explained, monotonic, bounded, decaying and capped;
  - rejection means no score;
  - ORION's brief cites sources, states uncertainty and never says "qualified";
  - ORION workspace facts see the saved rows;
  - the Brain supplies the rules and decisions;
  - synthetic detection works.

## 4. Remaining blockers

1. **The cause of the live Apify refusal is unknown.** It needs the owner's Apify console check
   (`D1_APIFY_LIVE_ACCEPTANCE_PLAN.md` step 0), or one more approved attempt on the fixed code.
2. **The fixed lead-pipeline is not deployed.** The bundle delta is limited to the diagnostics and the
   observation clock: `runErrors`, `apifyRuns`, `apifyInvoker`, `apifyDiscovery`, `namedCompanyLookup`,
   `signals`, `canonical`, `phones`, `founderCheck`, `businessModelCheck` and `candidateObservation`.
   Deploying needs separate approval.
3. **Hand-off leads in ORION** (D1-4/5/6/8 and the ORION signal count): owned by Account 1 / ORION.
4. **D2 is not wired** into lead-pipeline or pilot-chat. The M-1 store and a `decision_makers` ledger
   stage are held. Each needs its own approval.
5. **Prospect evidence in the Company Brain:** a design decision for the Brain owner, not built.
6. **The refusal fixtures are representative:** the real Apify type strings must be recorded from the
   first live refusal or success.
7. **The ceiling** `MODEL_SPEND_CEILING_USD` is still 0.50. It must return to 0.25 after the pilot.
