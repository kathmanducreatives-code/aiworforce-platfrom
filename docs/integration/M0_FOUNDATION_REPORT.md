# M0 foundation — safe shared account storage and commercial-assessment primitives

**Branch:** `claude/m0-foundation` (integration branch; not merged anywhere).
**Approval:** M0 offline implementation (owner, 2026-12-13).
**Not done, and not approved:**
- applying the migration anywhere hosted;
- deploying;
- secret changes;
- merging to launch or hardening;
- production access;
- paid provider activity.

**Architecture:** `docs/integration/AGENTORY_UNIFIED_COMMERCIAL_INTELLIGENCE_ARCHITECTURE.md` rev 3 §7 and §8.3–§8.5, on branch `claude/unified-commercial-intelligence-architecture`.

## 1. Baseline

| Commit | Content |
|---|---|
| `e5853e8e` | LISA + ORION O1 integration (`claude/integration-lisa-orion-o1`) |
| `af476070` | merge of ATLAS workspace Apify discovery `058f7cfa` (no conflicts) |
| `b2970197` | merge of ATLAS LISA → ATLAS acceptance `dfc8e463` (no conflicts) |

These are the regression results on `b2970197`, before any product change:

| Suite | Result |
|---|---|
| Edge | 10,854 passed / 0 failed |
| Frontend (Deno) | 930 / 0 |
| Frontend (node) | 13 / 0 |
| Infra and deploy safety | 341 / 0 |

## 2. What M0 adds

### Migration M-1 (held)

File: `supabase/migrations-held/20261213120000_pipeline_store_commercial_assessments.sql`. Rollback: `rollback/…down.sql`. It has been applied only in the database-contract lane.

| Object | What it does |
|---|---|
| `accounts.pipeline_versions`, `lead_candidates.pipeline_versions` | Per-key change counters for `raw.agentory_pipeline`. They are maintained only by the trigger `pipeline_versions_bump`: a writer cannot set or forge them, and a legacy full-`raw` write is still counted. |
| `pipeline_patch(table, workspace, id, set, expected, columns, expected_columns)` | Sets or deletes **named** keys under the row lock, computed from the locked row, so unnamed keys are never touched.<br>Optional per-key expected versions and expected column values; on a mismatch nothing is written and the current values are returned.<br>Whitelisted columns: accounts `location`, `industry`, `domain_if_null`; leads `status`, `reason`.<br>Workspace-scoped. Service role only. |
| `commercial_assessments` | Derived, versioned intelligence per (workspace, account, context hash).<br>It holds the validated result and the **hashes** of the Brain slice and evidence it came from. It is **not** a second Brain or evidence store.<br>Members can read it; nobody writes it from the browser. |
| `commercial_assessment_claim` | Outcomes are reuse, in_progress, adopt, call, or refused.<br>Refusals: attempts exhausted, budget line exhausted, workspace ceiling exhausted, foreign account, or a failed context.<br>Budget sums run under a per-workspace advisory lock.<br>The **reservation is the ledger row**: a `lead_execution_calls` model_call row, stage `commercial_assessment`, estimated at the upper bound until answered. |
| `commercial_assessment_record_response` | Stores the provider answer **and** its metered cost in one transaction, before validation. |
| `commercial_assessment_fail_call` | Records a transport failure: not charged (certainly unprocessed) or charged at the bound (timeout). When the last attempt fails, the context is closed as failed. |
| `commercial_assessment_complete` | Fenced to the live lease holder.<br>Writes current or failed, and supersedes older contexts.<br>Lands as superseded if a newer context is already current.<br>Points the account at its latest assessment (`agentory_pipeline.commercial_assessment_ref`) in the same transaction. |

Model spend is **not** stored in `commercial_assessments`. Every attempt is an ordinary row in the existing ledger, so `lead_model_calls` and `MODEL_SPEND_CEILING_USD` see it.

### Code

| File | Change |
|---|---|
| `_shared/pipelineStore.ts` (new) | Key-ownership registry, `patchWithRetry` (read, compute, version-checked patch; on a conflict it **re-reads and recomputes**, never blind-merges), Supabase store, and the `LEAD_PIPELINE_ATOMIC_WRITES` flag reader. |
| `_shared/leadPipeline/persistRows.ts` | When the store carries `pipeline`:<ul><li>Discovery's account update (incoming keys, plus company facts merged with the current facts) goes through the atomic writer.</li><li>Its lead update is computed from the current row: discovery keys are set, missing ones are deleted, and keys it doesn't own are kept.</li><li>`persistVerification` writes from the **current** rows, not the run's snapshot.</li><li>The held transactional RPC (which replaces `agentory_pipeline` wholesale) is never used together with it.</li></ul>Without `pipeline`, behaviour is byte-for-byte unchanged. |
| `lead-pipeline/index.ts` | Passes `atomic: LEAD_PIPELINE_ATOMIC_WRITES=enabled` to both stores. **Default off**: deploying this code without M-1 changes nothing. |
| `_shared/commercial/assessmentStore.ts` (new) | `contextHash` (canonical; task kind excluded, so ATLAS and ORION share an assessment), `assessmentState` (none / current / stale), the Supabase store, and `runAssessment`. The model call and the validator are **injected**, because the prompt and output contract are ORION's open decision. |
| `scripts/test-project/brain-test/m1-preflight.sql` (new) | Read-only M-1 preflight (§5). |
| `scripts/test-project/brain-test/orion-o1-acceptance.sql` (new) | Read-only S1, S2 and S12 acceptance for the `e5853e8e` hosted run. |

## 3. Crash recovery and spend accuracy

| Crash point | What happens | Charge recorded |
|---|---|---|
| After claim, before sending | Lease expires. The next claim marks the attempt uncertain. | Reserved upper bound. It counts as an attempt. |
| After sending, before the answer is stored | Same as above. This is the only window where the true cost is unknown. | **Upper bound, never $0.** If the slow worker later reports the answer, the charge becomes the metered cost (`metered_late`) and the result is ignored. |
| After the answer and its cost are stored, before completion | The next claimant **adopts** the stored answer and finishes it. | Metered, **once**. No second model call. |
| A completion from a worker that lost its lease | Refused (fenced). | Unchanged |
| Transport failure, certainly unprocessed (4xx before processing) | Attempt failed. | $0 (`not_charged`) |
| Timeout or transport error | Attempt timed out. One more claim at most. | Upper bound |
| Validation failure | Context `failed`; no retry in the run; the account is not pointed at it. | Metered (kept) |

**Retries are bounded:**
- `max_attempts` per context defaults to 2 (configurable from 1 to 5). After that the context is `failed`.
- Further claims on a failed context are refused. Only a new context, meaning a new trigger with new inputs, can start again.
- Every attempt also needs room on its budget line and under the workspace ceiling.

## 4. Test results

**Database contract lane** (real Postgres 17.12, as CI pins 17.6; real PostgREST 12.2.3, checksum-verified; the repository's Supabase client):

`tests/db-contract/pipelineStoreConcurrency.contract.test.ts`, 25 tests:

| ID | Scenario | Result |
|---|---|---|
| control | The legacy read-merge-write loses an update; the atomic writer does not | pass |
| CC1 | ATLAS facts, ORION assessment completion and a user decision queued on one row lock: all land, untouched keys keep value and version | pass |
| CC1 | 8 concurrent fact merges: every fact survives | pass |
| CC2 | Verification written from a stale snapshot: the assessment ref and user decision survive (control: the legacy store erases them) | pass |
| CC3 | Two leads at one account in one run: both readings merge | pass |
| CC4 | Discovery and verification of one account and lead at once | pass |
| CC5 | Two discoveries create the same company: one account | pass |
| CC6/CC7 | Duplicate requests: one model call; the other `in_progress`; a later request reuses at $0 | pass |
| CC8 | Crash after the answer: adopted, no second call, charged once | pass |
| CC8 | Crash before the answer: uncertain at the bound, bounded retry, late answer corrects the charge, `lead_model_calls` total exact | pass |
| CC8 | Repeated crashes stop at `max_attempts`; the failed context is not re-claimed | pass |
| CC8 | Transport failures: not charged vs charged; one retry; context closed | pass (after a fix; see below) |
| CC8 | Validation failure kept with its cost, not retried | pass |
| budget | Line cap: 2 assessed, the 3rd `not_assessed_budget` | pass |
| budget | Workspace ceiling under 6 concurrent claims: exactly 3 | pass |
| CC9 | New evidence mid-compute: the newer context wins; the older lands superseded | pass |
| CC10 | Brain revision: stale, no call until a trigger | pass |
| CC11 | User rejection while an assessment completes | pass |
| CC12 | Version conflict: re-read and recompute (attempts = 2) | pass |
| ownership | An unowned key is refused before sending | pass |
| CC14 | A foreign workspace's row is untouched; a foreign account's assessment is refused | pass |
| CC14 | anon and authenticated cannot call the RPCs; members read their own assessments only; no browser writes | pass |
| CC14 | Versions cannot be forged | pass |
| preservation | Non-pipeline raw, user-owned keys and columns are unchanged | pass |
| migration | Rollback keeps account data and ledger rows; re-apply starts at version 0 on existing rows | pass |

**First-attempt record:**
- 24 of 25 passed on the first run.
- The failure was real: after two refused calls the context was left `computing` with no lease. `fail_call` now closes it as `failed` on the last attempt, and the test asserts that.
- Repeat runs: 3 more runs together with `schemaCompat` and `leadGraphSameWorkspaceParents`, 37/37 each time.

**Offline:** `tests/edge-functions/_shared/pipelineStoreOwnership.test.ts`, 7 tests:
- **CC13 ratchet:** no module writes `accounts` or `lead_candidates` outside a frozen legacy list, and the frontend writes neither.
- Ownership registry, retry exhaustion, context-hash canonicalization, staleness, and lease loss.

**Full regression after M0:**

| Suite | Result |
|---|---|
| Edge | 10,861 passed / 0 failed (baseline 10,854, plus the 7 new tests) |
| Frontend (Deno) | 930 / 0 |
| Frontend (node) | 13 / 0 |
| Infra and deploy safety | 341 / 0 |
| `deno check` (lead-pipeline, pilot-chat, lisa-monitor, daily-brief, workforce-dashboard, `commercial/`) | clean |
| ESLint on every new or changed file | 0 errors |
| Full database contract lane (all files, M-1 included) | 531 passed / 2 failed |

**The 2 contract failures don't come from M0.** Both are in `signalsEndToEnd.contract.test.ts`, which returns 409 `plan_predates_instruction_contract`. They fail identically with M-1 omitted (`DB_CONTRACT_OMIT_HELD`).

Their fixture creates a LISA plan without the instruction stamp that the LISA instruction contract (`2c17ab3b`, already in `e5853e8e`) made mandatory. The product behaviour is the designed one: unstamped plans are refused. The fixture needs the stamp. That is LISA's file, so it was left for LISA and not changed inside M0.

## 5. M-1 preflight requirements (before any approval to apply on Brain TEST)

1. Run the read-only preflight and send the output. Every section 1 row must say `OK`.

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/m1-preflight.sql
```

   It checks:
   - Postgres ≥ 11;
   - the column types M-1 relies on;
   - that M-1 isn't partly applied;
   - that no trigger name collides;
   - the ledger CHECKs (`model_call`, statuses);
   - that `lead_model_calls`, `has_workspace_access`, `workspaces` and the roles exist;
   - that every `raw` is an object.

   It reports, for the decision:
   - row counts;
   - the actual `agentory_pipeline` keys in use (to confirm the ownership registry covers them);
   - duplicate-domain accounts;
   - whether the held transactional persist RPC is present;
   - the existing triggers;
   - `lead_model_calls` invoker mode.
2. Compare the reported keys against `PIPELINE_KEY_OWNERS`. A key in use but not registered must be registered, or the atomic writer will refuse to write it. That refusal is loud and safe.
3. Owner approval to apply M-1 to Brain TEST only, with the rollback file reviewed.
4. Only after M-1 is applied and verified: a separate approval to set `LEAD_PIPELINE_ATOMIC_WRITES=enabled` (a secret change), and then deploy lead-pipeline from the M0 revision.

**Lock impact:** `ADD COLUMN … DEFAULT '{}'` is metadata-only on Postgres ≥ 11, so there is no table rewrite. Creating the triggers takes a brief `SHARE ROW EXCLUSIVE` lock on `accounts` and `lead_candidates`.

## 6. Deviations from the rev 3 sketch (deliberate)

- **Where versions live.** They are in a trigger-maintained column, not in `raw.agentory_pipeline._v`. This keeps readers of `agentory_pipeline` unchanged (no extra key), and it makes versions correct even for legacy writers.
- **Where the key whitelist lives.** It is in the TypeScript registry plus a key-shape check in SQL, not a list inside the database. Adding a key then doesn't need a migration, and ownership is still enforced before anything is sent and pinned by tests.
- **Who writes the account's assessment reference.** `commercial_assessment_complete` writes it in SQL, in the same transaction as the supersede. No application-side compare-and-set is needed.
- **Budget limits are inputs for now.** The workspace monthly ceiling is passed to `claim` as a parameter. Storing the owner's ceiling in workspace settings, and calling `authorizeModelSpend` (the global meter) before a claim, belong to M2 wiring. The ledger rows already count towards the global meter.
- **No domain uniqueness index yet.** The preflight reports duplicate domains first. CC5 relies on the existing `(workspace_id, name)` uniqueness.

## 7. Blockers and open items

- **Legacy writers are not converted:** `memoryWriter`, `provider-discovery`, `leadActionExecutor`, `qualifiedLeadPersistence`, `attachContactAccount`.
  - None is deployed on Brain TEST.
  - They are frozen by the CC13 ratchet.
  - Converting or retiring them is a production prerequisite (rev 3 §12.2).
- **The CC13 pattern can't see generic helpers** (`admin.from(table)`). persistRows is checked separately for its atomic path.
- **Outside this approval's scope:** the legacy semantics guard and the strength contract types (rev 3 M0 rows 3–4). They belong to the next approval.
- **ORION's prompt and output contract are still pending.** `runAssessment` takes them as injected functions.

## 8. ATLAS coordination

M0 touches two ATLAS-owned files:
- `supabase/functions/_shared/leadPipeline/persistRows.ts`: additive. The atomic path runs only when the store carries `pipeline`, and the legacy path is unchanged.
- `supabase/functions/lead-pipeline/index.ts`: the `atomic` flag is wired.

No published ATLAS branch modifies either file; checked against `origin` on 2026-12-13. Until this branch is reviewed and merged, ATLAS changes to these two files should be made on top of `claude/m0-foundation`, or coordinated with Company Brain first. The new files (`pipelineStore.ts`, `commercial/`) are Company Brain's.

## 9. Rollback

| What | How |
|---|---|
| Code | `LEAD_PIPELINE_ATOMIC_WRITES` unset means the legacy path, with no deploy. Otherwise, redeploy lead-pipeline from its previous ref. |
| M-1 | `rollback/20261213120000_…down.sql`, after code that calls it is rolled back. Account data and spend ledger rows are kept (proven in the contract lane). |
