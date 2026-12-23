# ORION on real discovery results: review and correction (D1, 2026-12-19)

- **Branch:** `claude/orion-d1-evaluation`, from `6b869e7` (R3, deployed on Brain TEST as pilot-chat v35).
- **Author:** Account 1 (request understanding, mission planning, ORION).
- **Account 2's execution work:** `claude/d1-discovery-readiness`, not touched.
- **No live actions:** no deployment, hosted change, provider call or paid call.

## 1. What was reviewed

I reviewed how ORION would evaluate what a D1 run leaves in the workspace. The records come from Account 2's readiness plan (§1, §5 of `D1_DISCOVERY_READINESS_2026-12-19.md`):

| Record | Stored as |
|---|---|
| LISA events | `signal_events`. Many are from newswires; 11 of the 17 stored today have `occurred_at_basis = unknown`. |
| Hand-off leads | `lead_candidates` with `signal_id`. |
| ATLAS company verification | `raw.agentory_pipeline.company_verification` (`verdict` qualified / pending / rejected, `verified_at`, `stale`). |
| Older leads nobody verified | The ten LeadOcean records from 12-04. |

ORION's path for "recommend the N best": `evidence/retrieve.ts`, then `orionEvidenceContext.ts` (selection, digest), then `orionRankedList.ts` (table, contract, checker, fallback), then `pilot-chat`.

## 2. Findings, reproduced offline on D1-shaped records (current code at `6b869e7`)

| # | Area | Defect | Effect on D1 |
|---|---|---|---|
| F1 | Existing-record recommendations | The ranked-list contract ordered by **stored fit alone** and forbade any other order. ATLAS's verification verdict was never read; the lead query did not select it. | **A company ATLAS rejected ranked #1.** Megacorp, fit 40, 88,000 staff, came first. A correct answer putting the verified company first was flagged as a violation, regenerated, and replaced by a fallback that listed the rejected company first. |
| F2 | Existing-record recommendations | No requested count reached ORION. The fallback listed every lead. | "The three best" could hold 5+ companies. Older unverified leads with higher stored fit took the slots ahead of D1's verified companies. |
| F3 | Evidence relevance | "Verified" was allowed whenever the lead's **status** said qualified. A discovery update sets that status from provider-reported data. | ORION could call a provider-qualified record "verified". |
| F4 | Evidence relevance | A signal's company domain fell back to the **source's host**. | Every newswire event got `prnewswire.com` as the company's domain. That domain went into the stored referents, so "research the second one" could point ATLAS at the publisher. |
| F5 | Event freshness | `occurred_at` was read as the event date whatever its basis. | A row with a non-source date (e.g. basis `observed`) read as "event date today". |
| F6 | Event freshness | An undated event said "at least 0 days old" but was otherwise treated as current evidence. | An undated LISA event could stand as a current buying trigger. |
| F7 | Evidence relevance | A lead's own LISA event was matched to it **by name only**. | "Prairie Metalworks Inc." (event) vs "Prairie Metalworks" (account) lost the trigger link. |
| F8 | Tied ranks | A tie that the requested count cuts through was not stated. A tie ignored verification: a verified 22 was "tied" with an unverified 22. | A silent choice between equal companies; a misleading tie. |
| F9 | Assessment boundary | Nothing told ORION that no commercial assessment exists. | Risk of claiming product fit. Account 2 asked for this (§5). |

The probe that reproduced these (before) and confirms the corrections (after) lives in the session scratchpad. The same cases are now permanent tests (§4).

## 3. Corrections (smallest set; no new tables, flags or providers)

### `evidence/model.ts`, `evidence/retrieve.ts`
- **New field.** A lead item carries `atlas: { verdict, verified_at, stale, signal_id }`, read from the stored verification through aliased JSON paths. The full `raw` is not read; `executiveBriefContext.ts` already reads it the same way.
  - A verification is stale when marked so, or when it is older than 90 days.
  - The verdict is never inferred from the status.
- **Event date.** A signal's event date is `lisa.event_date`, or else `occurred_at` only when `occurred_at_basis` is `source_reported`, or null for a legacy row.
- **Company domain.** A signal's company domain is the stored one. The source host is used only when it is the company's own site (`ownSiteDomain`, e.g. acme.com for "Acme Fabrication"). A publisher host is never used.

### `orionEvidenceContext.ts`
- Each lead line states the stored verification: verified eligible, pending, rejected ("do not recommend pursuing it"), stale ("re-verify"), or not verified.
- An undated event says **FRESHNESS UNPROVEN: not evidence of a current buying trigger**.

### `orionRankedList.ts` (contract `orion-ranked-list-v2`)
- **Order.** Verification tier first (verified eligible → not verified / pending / stale → rejected), then stored fit, then name. Nothing is scored.
- **Ties.** A tie means the same tier and the same fit.
- **Count.** The requested count is a **maximum**:
  - at most N are listed, and zero is a valid answer;
  - a tie that the count cuts through is stated in words.
- **Recommendations.** When ATLAS has verified any company eligible, a recommendation holds **only verified companies**. The others are named after the list as needing verification. When none is verified, which is the R2 behaviour, the companies are listed and each is called "not verified". A rejected company is never recommended, but it still appears, last and labelled, in a "list all" answer.
- **Claims.** "Verified" needs a current ATLAS verification. "Qualified" may also come from the status.
- **Trigger link.** Each row names its buying trigger: the hand-off event's [E#]. It is linked by the lead's `signal_id`, or else by its discovery plan's `source_signal`, which is where the ATLAS hand-off records it. Plans are read for this workspace only, and a failed read links nothing.
- **Four things kept apart** (Account 2 §5): eligibility, buying trigger (with its date basis), buyer fit, and product fit. Product fit is **not assessed**: there is no commercial assessment yet (M2).
- **Checker.** Enforces tier order, no rejected company in a recommendation, the count, verified-only recommendations when verified companies exist, and the split between "verified" and "qualified". With a count, one company line is enough to check.
- **Fallback.** Follows the same rules, and passes its own check.

### `pilot-chat/index.ts`
- The count comes from the reading: the smallest `output.count` among the parts that a ranking ask (`assess_fit` / `evaluate_recommend` / `use_existing`) points at. It is passed to the contract, the checker and the fallback.
- It is recorded in `orion_ranked_list` as `count`, along with `verified_rows` and `rejected_rows`.

### `routing-acceptance.sql`
- The S2 detail adds `count`, `verified_rows` and `rejected_rows`.
- The "skipped" wording reflects one-line checks.
- No assertion changed.

## 4. Tests

### New: `tests/edge-functions/_shared/orionD1Evaluation.test.ts` (21 tests, offline, $0)

**Retrieval (4):**
- verdict from the verification record, never from the status;
- staleness after 90 days or when marked;
- event date only when source-reported; a legacy row keeps its date;
- publisher host is not the company domain; own site is kept; a stored domain wins.

**Digest (2):**
- verification labels;
- FRESHNESS UNPROVEN;
- no publisher domain in the referents;
- stale label.

**Contract (3):**
- tier order;
- trigger linked by `signal_id` despite a different name;
- count as maximum, verified-only recommendations, product fit not assessed.

**Checker (6):**
- a correct one-company answer passes;
- the pre-D1 answer is caught (rejected company, 4 listed for 3, verified-only rule, provider status called "verified");
- a single rejected recommendation is caught;
- zero is valid;
- "qualified" vs "verified";
- "list all" includes the rejected company without a violation.

**Fallback and ties (3):**
- count 3 gives verified only, with the rest named;
- all rejected gives "none can be recommended";
- a tie cut by the count is stated; a tie across tiers is not a tie; either side of a tie may come first.

**Control (1):**
- a workspace nobody verified keeps the R2 stored-fit order.

**End to end through pilot-chat (2):**
- the count reaches ORION's prompt;
- a pre-D1 answer given twice ends in the verified-only fallback;
- a correct answer costs no regeneration;
- no function or provider is called.

### Updated: `orionRankedList.test.ts`
Three expectations changed, intentionally, as wording only:
- a row now begins with its verification state ("not verified by ATLAS; fit 34 …");
- the fallback header is "in stored order".

All R2 assertions are otherwise unchanged.

### Counts
See the hand-off message.

## 5. Interface with Account 2 (what ORION reads; please keep it stable in D1 writes)

| ORION reads | Written by | Requirement |
|---|---|---|
| `lead_candidates.plan_id` → `task_plans.plan.lead_pipeline.source_signal.id` (else `lead_candidates.signal_id`) | ATLAS hand-off (`strategy_run` from a `SignalAtlasHandoffV1`, lead-pipeline `index.ts:275`) | **No change needed.** This is how ORION links a company to its buying trigger. It is the same resolution lead-pipeline uses (`lisaHeldForLeads`). Correction at review: the first version of this patch read only `signal_id`, which no writer sets for hand-off leads. |
| `raw.agentory_pipeline.company_verification.verdict` / `.verified_at` / `.stale` | `verify_run` (`persistVerification` / `writeVerificationAtomic`), `mergeLeadUpdate` | Keep. `verdict` ∈ qualified / pending / rejected. ORION never infers a verdict from `status`. |
| `lead_candidates.fit_score` | ATLAS discovery | ATLAS's stored fit. It orders companies only **within** a verification tier. |
| `signal_events.occurred_at` + `occurred_at_basis` | LISA `persistence.ts` | `source_reported` only when the source gave the date. Any other basis means no event date. |
| `normalized_value.lisa.company.domain` | LISA identity | The company's own domain when known. Never the source's host. |

**Account 2's §5 requests to Account 1:**
1. **"Up to N" as a hard maximum.**
   - Done here for ORION (contract, checker, fallback).
   - R3 already carries the count on mission steps.
2. **Separate `buyer_personas` from the Brain's hiring `job_titles`** in the plan target.
   - Not in this patch: it is plan building (`monitoringPlan.ts`), not ORION.
   - Recorded as the next Account 1 item.
   - For D1, ORION treats buyer fit as "not assessed unless a person's role is stored".
3. **A capability key for `commercial_assessment`.**
   - Not in this patch.
   - ORION now states that product fit is not assessed.
   - The mission-level key is the next Account 1 item.

## 6. What this does not do
- It computes no score and adds no commercial assessment (M2).
- It does not refresh evidence. An undated event stays undated until LISA or ATLAS records a date.
- It does not use a pending verification's partial checks to order companies. Pending and never-verified share a tier, ordered by stored fit.
- **ORION cannot answer on Brain TEST until Account 2's blocker B1 is cleared.** That blocker is the model-spend ceiling: pilot-chat refuses Northwind requests with 429.

## 7. Deployment and rollback (each needs separate approval; nothing run)
- **What deploys:** pilot-chat only, from this branch's commit. It contains R3, since it is based on `6b869e7`.
- **Unchanged:** lisa-monitor, lead-pipeline, daily-brief and every other function. The import graph (`deno info` over every function's `index.ts`) shows that only pilot-chat imports `evidence/model.ts`, `evidence/retrieve.ts`, `orionEvidenceContext.ts` or `orionRankedList.ts`.
- **No migration, secret or flag.**

Deploy:
```bash
scripts/test-env/brain-test deploy-fn --ref <commit> --confirm jekgwafobrzamoupehnn pilot-chat
```

Rollback to R3:
```bash
scripts/test-env/brain-test deploy-fn --ref 6b869e7eb016e250e5ae99560c7538ed8a2b8ba0 --confirm jekgwafobrzamoupehnn pilot-chat
```

**Hosted check after D1 stage 3** (read-only, run under `begin read only … rollback`):
```sql
select m.created_at, m.metadata->'orion_ranked_list' as ranked
from messages m join conversations c on c.id = m.conversation_id
where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'assistant'
  and m.metadata ? 'orion_ranked_list' and m.created_at >= :'since'
order by m.created_at;
```

Expect:
- `version = orion-ranked-list-v2`;
- `count` = the number asked for;
- `verified_rows` = the number of D1 companies ATLAS qualified;
- no rejected company in the reply.
