# D2: account-based decision-makers and commercial assessments (M1/M2), offline

- **Branch:** `claude/d2-commercial-intelligence`, from R2 `db2eba1d` (Account 2).
- **Isolation:** kept apart from the D1 readiness commits and from Account 1's R3 branch.
- **Status:** offline only. Nothing is wired into a deployed function, there is no migration, and
  nothing calls a provider or a model.

## What was added (all in `supabase/functions/_shared/commercial/`)

| File | Role | Owner of the open decision |
|---|---|---|
| `criteriaStrength.ts` | **M1.** Decides mandatory, preferred or excluded for each compiled criterion. **The compiler is unchanged:** it reads `MissionCriterion` kind and source, plus the person-set `profile.target_customer.strength`. | Brain schema (rev 3 §4.2) |
| `companyAssessment.ts` | Answers four questions separately, from stored rows only: **eligibility** (mandatory rules and exclusions; a provider claim never rejects, it makes the company pending), **preferred alignment**, **buying trigger** (LISA signals; `not_a_prospect` never counts), **buyer fit** (persona match; provider people are "reported, not verified") and **product fit** (only from a current M2 assessment with cited evidence, otherwise *not assessed*). Unknown evidence ids are dropped and counted. There is no "qualified" field. | — |
| `sharedAssessment.ts` | **M2** on M0's `assessmentStore`. It assesses actionable companies only. The context hash covers the Brain slice, evidence, signals, eligibility and decision, but not the task kind, so reuse costs $0. Validation is deterministic: unknown evidence or numbers not in the input drop a reason; deviations must be exactly the preferred deviations, never mandatory ones; the answer may not decide eligibility, exclusion, the user's decision, the workspace, spend or "qualified". There is no automatic retry. | Prompt: ORION (Q-O1) |
| `accountDecisionMakers.ts` | **A new provenance path for decision-makers** (below). | — |
| `orionCommercialBrief.ts` | The text ORION is given: one line per question, `[E#]` references that resolve to stored sources, and explicit uncertainty. Non-actionable companies are never recommendable. | Prompt wrapper: ORION |

One change to M0: `runAssessment` gains an optional `maxRounds` (default **2**, so existing
behaviour is unchanged). D2 passes **1**, which turns off automatic retry.

## The account-based decision-maker path

Run-agent provenance stays as it is: unlock-founders and run-lead-action are not touched, and
nothing reads `tasks`. The new path is `planDecisionMakers` (free) followed by `runDecisionMakers`
(paid).

1. **Canonical identity.** The domain comes from the account's own stored row, normalised.
   Free-mail, placeholder and IP domains are refused. A domain that differs from the assessment's
   is refused as `identity_mismatch`.
2. **Workspace authorization.**
   - The account must be in the caller's workspace, otherwise `wrong_workspace`.
   - Only an owner or admin may plan, sign or run. Viewers and editors are refused.
3. **Evidence linkage.**
   - There must be at least one stored item with an original `https` URL: a verification record,
     website read or LISA signal.
   - The assessment must be actionable: not ineligible, excluded or rejected by the user.
4. **Explicit approval.**
   - The plan hash covers workspace, account, domain, provider, titles, max people, max USD, the
     evidence ids, and `contact_enrichment: false` / `outreach: false`.
   - It is HMAC-signed under its **own key label**, so a discovery or verify token is refused, and
     a test proves it.
   - At run time the plan is rebuilt from current state, and any change is refused as
     `plan_changed`.
5. **Idempotency.**
   - The ledger key is `dm:account-dm-1:<ws>:<account>:<plan_hash>`, and the same key is passed to
     the provider.
   - A replay returns the settled result and buys nothing.
   - A concurrent run gets `in_progress`. A failed attempt gets `attempt_failed`, and is never
     retried.
6. **Hard spending controls.**
   - At most **5 people** and **$0.10 per company**, both inside the hash.
   - The estimate must fit within the cap.
   - A provider charge above the approved cap is recorded at its real value and stops the run as
     `unexpected_charge`.

**Output:** only people at the same domain whose title matches a Brain persona, with name, title,
persona, provider, `verified: false`, the label "role reported by \<provider\>, not verified", an
https profile URL if one exists, and the date observed. Email, phone and enrichment fields are never
requested or kept.

## Interfaces Account 1 / ORION / persistence need to supply (injected)

| Interface | Supplied by | Notes |
|---|---|---|
| `CriterionInput[]` | compiled mission (Account 1) | `id, kind, dimension, label, source`; unchanged shape |
| `profile.target_customer.strength` | authorized Brain writer | Person-set only. Mandatory geography needs `restriction_basis`. |
| `CriterionCheckIn[]` | ATLAS verification (`company_verification.checks`) | Adds `basis` (proven or provider_reported) and `evidence_ids`. |
| `SignalIn[]`, `EvidenceRef[]` | LISA signal_events / stored verification | Original URLs; LISA's `prospect_status` is respected. |
| `AssessmentStore` | M-1 RPCs (held) | Until M-1 is applied, M2 has no hosted store, so ORION shows product fit "not assessed". |
| `DmLedger`, `searchPeople`, `capability` | lead-pipeline (to wire later) | Needs a ledger row per key, which can reuse `provider_usage_ledger` with stage `decision_makers`. LeadOcean people-by-domain is the first capability on TEST. |
| `callModel` / prompt | ORION (Q-O1) | Output must pass `validateCommercialResponse`. |

**Not done (each needs its own approval):**
- wiring into lead-pipeline or pilot-chat;
- the M-1 migration;
- a `decision_makers` ledger stage;
- any hosted run.

## Tests

`tests/edge-functions/_shared/d2CommercialIntelligence.test.ts`: 10 tests, all mocked. They cover:
- **Criteria strength,** with negatives: an AI-set mandatory is ignored; geography without a
  restriction basis is not enforced; a legacy hard range with no approval is reported as
  `ambiguous_legacy`.
- **The four-question assessment,** with negatives: a provider-only failure leaves the company
  pending; a proven exclusion makes it ineligible; a check citing missing evidence decides nothing.
- **Shared assessment:**
  - a single model call, then $0 reuse;
  - invented numbers are dropped;
  - a Brain change creates a new context;
  - non-actionable companies are never assessed;
  - a budget refusal gives `not_assessed_budget`;
  - there is no retry;
  - forbidden answers fail.
- **Decision-makers:**
  - the happy path and replay;
  - 16 plan-time refusals, all before any provider call;
  - run-time refusals for forged, foreign, other-kind, other-account, other-plan and editor
    approvals, a changed cap, an unexpected charge (no retry) and a provider error.
- **End to end:** the signal plus verification, then the assessment, then decision-makers, then
  the ORION brief, with every `[E#]` resolving and no "qualified" wording.

**Regression run on the branch:** lisa, leadPipeline, atlas, signals, workforce, orionRankedList,
pipelineStoreOwnership, modelSpendIsWired and D2: **1,131 passed, 0 failed** (with `--no-check`).
The 46 type errors in those workforce test files are pre-existing; the D2 files pass `deno check`
and eslint.
