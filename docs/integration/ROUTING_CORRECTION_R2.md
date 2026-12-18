# Routing correction, round 2 (2026-12-18)

Branch `claude/routing-correction-r2`, created from `claude/routing-mission-correction` at `0b8a6d75` (the revision deployed to Brain TEST as pilot-chat v33 and lisa-monitor v24). All of M0 is kept: the M-1 migration files, the pipeline store, `lead-pipeline`'s probe and the installer are untouched.

Offline only. No deployment, merge, migration, secret change, flag change, monitoring run, paid model call or provider call was made. M1 and M2 were not started.

## 1. Root causes

| Hosted finding | Root cause | Where |
|---|---|---|
| **T6**: "identify decision-makers" was dropped. The trace had asks `discover_new`, `qualify`, `evaluate_recommend`, with no research-person part | The ask vocabulary had no kind for work on **people**. The model folded "find the decision-makers at those companies" into the company `qualify` ask. Both objectives were about the same companies, so the completeness check saw one ask, one part and nothing missing. | `chatBrain.ts`, `understandingCompleteness.ts` |
| **ORION response 5**: one company twice, 12-point leads above 34-point leads, then a self-correction | ORION's ranked answer was free text. Nothing gave it the stored fit order as a contract, and nothing checked the list it wrote. | `pilot-chat/index.ts` (ORION converse path), `orionEvidenceContext.ts` |
| **LISA stored sources** assertion failed | **The SQL assertion was wrong.** `monitoring_plans.sources` is `text[]` holding `category:source` strings. The assertion read it as JSON objects (`jsonb_array_elements(...)->>'source'`), which is always NULL. **Persistence also had a gap:** the stored string dropped readiness. A saved row therefore could not show that job postings are unavailable, while the chat reply said so. | `routing-acceptance.sql`, `monitoringPlan.ts`, `pilot-chat/index.ts` (plan insert) |
| **T1**: "distribution-only expansions" stored as an excluded **industry** | The kind assigned by the model was trusted as given. The text reader also applied the facility rule, so the same words became both a facility exclusion and an industry exclusion. As an industry exclusion it would reject every distribution company. | `monitoringInstructions.ts` (`mergeInstructions`), `monitoringPlan.ts` (`requestTargeting`) |
| **T2/T3**: hiring and technology were excluded, but the displayed plan did not say so | The "Not watched" line listed a category only when it had been a candidate (`left_out`). A category the user excluded outright never appeared. | `monitoringPlan.ts` (`notWatched`) |
| Duplicate ATLAS exclusion labels | The hard-constraint lines on the card were deduplicated only by exact text. The same constraint from the request and from the Company Brain, or in a different letter case, was shown twice. **The exact hosted source was not confirmed** (no transcript). The fix is generic. | `missionCriteria.ts` (`criteriaSections`, criterion label) |
| ORION said several agents were needed for a single ATLAS task | The text that introduces a mission was hard-coded as "needs more than one agent". People work always becomes a mission, even when it is one ATLAS step. | `pilot-chat/index.ts`, `workforce/mission.ts` (`missionLead`) |
| An undeployed capability was described as a missing provider | The text for blocked steps was hard-coded as "blocked by a provider". | `workforce/mission.ts` (`deriveMission`) |
| $0.000 total while a required step had no price | The card added unknown prices as 0 and formatted 0 as `$0.000`. | `WorkforceMissionCard.tsx`, `workforce/mission.ts` |
| 11 of 14 failed assertions came from the diagnostics themselves | Several defects in the scripts:<br>• fixed `ILIKE` patterns missed reworded T4, S1, S12 and analytical paraphrases, and `@ORION` / `@LISA` prefixes;<br>• the scripts read `lisa_scan_runs.created_at`, which does not exist;<br>• the timestamp variable needed fragile nested quoting;<br>• the latest attempt was graded instead of the first;<br>• a missing turn showed as FAIL instead of NOT FOUND or NOT TESTED. | `scripts/test-project/brain-test/*acceptance.sql` |

## 2. Corrections

### Task 1: compound request completeness
- **Two new ask kinds.**
  - `find_people` finds decision-makers or contacts at companies.
  - `verify_contacts` checks that contact details are current.
  - `qualify` is now about companies only.
  - The prompt now says that one clause can hold several asks.
- **Independent checklist.** The model also fills a required `work_requested` list: every kind of work the message asks for, read separately from the ask inventory.
- **Structured coverage validation.** `checkCompleteness` compares the two lists. A kind of work that is ticked but carried by no ask is a violation, together with the existing entity, merge and order checks:
  - people work must depend on the company step;
  - contact checks must depend on people work.
- **Bounded repair, in two stages.**
  1. The model gets one repair call, as before.
  2. If the people objective is still lost, a structural restore runs. It adds one research-person part that references the company step (qualify, or discovery when there is none) and depends on it. The part goes before the recommendation, and the recommendation is made to depend on it.

  The restore adds at most one part per lost kind and only covers `find_people` and `verify_contacts`. It is recorded in the trace (`completeness.lost`, `completeness.restored`). The model is never called a third time.
- **No hard-coded prompt or keywords.** The checklist comes from the model's own structured reading. The restore acts on asks and parts, never on the message text.

### Task 2: ORION ranked-list integrity (no new scoring)
- The evidence digest now holds a **lead table**, built from the stored fit already on each lead record (`EvidenceItem.score`, read-only):
  - one row per account (keyed by domain, else by name);
  - ordered by stored fit, highest first; leads with no fit come last, then name order;
  - ties are flagged;
  - each row carries the `[E#]` refs of its sample evidence;
  - each row records whether a verified or qualified claim is supported.

  Duplicates and unnamed rows are reported.
- When ORION ranks two to forty leads, the table is given as a **contract**:
  - each company appears once;
  - positions run 1 to n;
  - the order follows stored fit, unless an overriding reason grounded in evidence is stated, and a tie is said to be a tie;
  - every lead is covered when all are asked for;
  - only `[E#]` refs that exist are cited;
  - no company is "verified" or "qualified" without support;
  - no company is invented.
- **Enforcement.** `checkRankedList` checks the first numbered list in the answer. On a violation ORION regenerates once, with the violations named. If the second answer also fails, the reply falls back to a deterministic rendering of the stored table. The result is recorded in `metadata.orion_ranked_list`.
- **No new scoring.** No commercial score is computed. Commercial assessment stays in M2.

### Task 3: stored sources
- Each stored entry is `category:source`, plus ` [not available: <why>]` when the source cannot run (`storedSource`). The column type is unchanged and no migration is needed. The executor does not read this column.
- The acceptance check now reads `text[]`. It requires the news and job-posting hiring sources to be stored separately, and the stored availability to match the reply.
- **Not weakened:** the assertion is stricter than before.

### Task 4: exclusions and presentation
- **Exclusion kind (`exclusionKind`).** An exclusion whose words name a kind of site and describe a site or an expansion of one is a facility exclusion, whatever kind the model gave it. Examples: "-only", "sites", "centers", "expansions", "facilities".
  - "distribution companies" stays an industry.
  - Event exclusions are unchanged.
  - The plan's industry filter drops a value that is really a facility.
- **"Not watched".** The line now also lists categories the user excluded, for example "Technology adoption (you excluded it), Hiring (you excluded it)".
- **Duplicate exclusion labels.** Hard lines are keyed case- and order-insensitively. The user's own statement wins the attribution. Values within a criterion label are deduplicated ignoring case.
- **Single-agent wording.** A mission with one agent is introduced as "one ATLAS task with an approval-gated step".
- **Blocked reason.** The text separates "waits for a provider connection (Apify)" from "needs a capability that is not deployed on this workspace".
- **Estimate.** The mission stores `estimate {known_usd, unpriced_task_ids}`. The steps it counts are the ones not yet cancelled or completed.
  - The chat text reads "Estimated: $0.25 for the priced steps, plus steps 1, 2, 4, not priced yet."
  - The card reads "Estimated $0.250 + steps 1, 2, 4 not priced yet", or "Estimated: not priced yet (step 1)".
  - Neither shows a `$0.000` total. Zero is shown as `$0`.

### Task 5: acceptance diagnostics
`routing-acceptance.sql` is now **one self-contained read-only query**, run in a read-only transaction that is rolled back.
- **Classification.**
  - Agent mentions are stripped.
  - Each user message is assigned to a prompt family by regex over the words that carry its meaning: L1–L6, M6, S1, S2, S12, V, DM.
  - A message that fits no family is listed as UNCLASSIFIED and never dropped.
- **Grading.**
  - Only the first attempt per family is graded.
  - A family with no attempt is NOT TESTED; a first attempt with no reply within five minutes is NOT FOUND.
  - Retries are listed under "3 consistency" (for example, "S2: 4/5 direct answers") and never turn a failure into a pass.
- **Activity checks.** "Nothing ran" counts `lisa_scan_runs.started_at`, provider calls, commercial assessments, monitoring runs, approved or active plans, started tasks and non-draft outreach.
- **Model cost.** Model cost is summed from `lead_model_calls`.
- **Timestamp.** `since` is read with `:'since'`, and surrounding quotes are trimmed, so both `since="$SINCE"` and the old `since="'…'"` work.
- **Old script names.** `lisa-planning-acceptance.sql` and `orion-o1-acceptance.sql` now `\ir` the same query, so existing commands still work.

## 3. Changed files
**Edge functions (shared):**
- `_shared/understandingCompleteness.ts`
- `_shared/chatBrain.ts`
- `_shared/workforce/routingTrace.ts`
- `_shared/workforce/mission.ts`
- `_shared/orionRankedList.ts` (new)
- `_shared/orionEvidenceContext.ts`
- `_shared/evidence/model.ts`
- `_shared/evidence/retrieve.ts`
- `_shared/monitoringPlan.ts`
- `_shared/monitoringInstructions.ts`
- `_shared/missionCriteria.ts`

**Function:** `supabase/functions/pilot-chat/index.ts`

**Frontend:**
- `src/components/chat/workspace/plan/WorkforceMissionCard.tsx`
- `src/components/chat/workspace/plan/missionEstimate.ts` (new)

**Diagnostics:** `scripts/test-project/brain-test/routing-acceptance.sql`, `lisa-planning-acceptance.sql`, `orion-o1-acceptance.sql`

**Tests:**
- `compoundCompleteness.test.ts` (new, 17 tests): the hosted T6 loss, the repair resolving it, the repair losing it again (restored, still two model calls), five natural-language combinations of company research, people research, contact verification and evaluation, back-compatibility, and the no-anchor case.
- `orionRankedList.test.ts` (new, 9 tests: 6 unit, 3 pilot-chat end to end): regeneration fixes it, fallback, nothing to fix.
- `exclusionsPresentation.test.ts` (new, 11 tests).
- `instructionUnderstanding.e2e.test.ts`: asserts the stored source strings and readiness. It now also pins `APIFY_API_TOKEN` unset, because another suite in the same run left it set.

## 4. Test results (offline)
| Suite | Result |
|---|---|
| Edge (Deno) | 10,929 passed, 0 failed (was 10,892 at `0b8a6d75`; +37 new) |
| UI | 930 / 0 |
| Node | 13 / 0 |
| Infra / deploy-safety | 341 / 0 |
| Contract lane (Postgres 17 + PostgREST, includes the M-1 suite) | 542 / 0 |
| `deno check` of pilot-chat and lisa-monitor | clean |
| ESLint on changed files | no new findings. All 29 hits are identical at `0b8a6d75`: 27 `no-explicit-any` in pilot-chat, 1 `no-useless-escape` in missionCriteria, 1 react-refresh warning in the card. |
| Acceptance SQL on a scratch Postgres | Seeded from the new code's real mission and plan outputs. It covers L1 with a mention, L2, a no-reply L3, L5, M6, DM, S1 with a mention, S2 ×5 (one a mission), S12, V and one unclassified message. Results:<br>• every check graded as intended;<br>• L3 NOT FOUND; L4 and L6 NOT TESTED;<br>• S2 consistency 4/5;<br>• every "nothing ran" count 0;<br>• the transaction rolled back;<br>• both wrapper scripts give identical output. |

## 5. Deployment implications
- **pilot-chat**: changed. It is the only function this correction needs deployed. Its next version replaces v33 and can be rolled back to `0b8a6d75`.
- **lisa-monitor**: its bundle changes byte-wise, because it imports `monitoringInstructions.ts`. It uses only `planInstructionProblem`, which this correction does not change. **No redeploy is needed**; v24 stays correct.
- **`missionCriteria.ts`** is also imported by lead-pipeline, run-agent, orchestrate, continue-workflow, enqueue-lead-mission, provider-connections, provider-discovery, resume-stalled-leads, run-monitoring-scan and unlock-founders. The only change they would see is a criterion label that drops case-duplicate values. **None of them needs a redeploy, and lead-pipeline must not be deployed** until ATLAS confirms readiness.
- **Frontend**: the estimate line on the mission card ("known + not yet priced") appears only after a frontend deploy. Without one, the old card shows the old total. The mission data is stored either way.
- **No migration, secret or flag change.** The ranked-list contract applies only where ORION's evidence context is on (`AGENTORY_ORION_EVIDENCE_CONTEXT`). It does nothing where that flag is off.
- **Diagnostics** are scripts only, run on the Mac with the same wrapper:
  ```bash
  export SINCE="<deployment time>"
  AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
    bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="$SINCE" -f scripts/test-project/brain-test/routing-acceptance.sql'
  ```

## 6. Limitations
- **Decision-maker discovery is still not deployed** on Brain TEST. The step is planned, shown as blocked with no price, and never runs.
- **Coverage depends on the model ticking `find_people`** in either list. If it misses the people objective in both the ask inventory and the checklist, on both the first reading and the repair, the loss is not detected.
- **The restore covers only people and contact work.** Other lost kinds are reported as violations but not rebuilt.
- **The ranked-list contract has narrow conditions.** It needs the evidence flag on and two to forty leads in the table. It uses only stored fit. It checks only the first numbered list in a reply. A ranking written as prose is not checked.
- **The duplicate ATLAS labels were fixed generically.** Their hosted source was not confirmed.
- **`exclusionKind` is lexical.** A site word must appear together with a site or expansion shape; an unusual wording can still be read as an industry.
- **Job-posting availability is stored only for plans saved after deployment.** Older rows keep the old strings, and the acceptance check grades only turns in its window.
- **The family patterns in the acceptance SQL** cover the runbook prompts and the hosted paraphrases. A new wording can still land in UNCLASSIFIED; it is listed, not graded.
