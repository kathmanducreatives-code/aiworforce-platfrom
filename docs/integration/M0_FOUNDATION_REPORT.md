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

**Closeout (2026-12-13):** see §10. That section supersedes this report where they differ: the RPC signatures, ownership enforced in the database, and the spend wording.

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
| `pipeline_patch(table, workspace, id, owner, set, expected, columns, expected_columns)` (closeout: `owner` added, checked against `pipeline_field_owners`) | Sets or deletes **named** keys under the row lock, computed from the locked row, so unnamed keys are never touched.<br>Optional per-key expected versions and expected column values; on a mismatch nothing is written and the current values are returned.<br>Whitelisted columns: accounts `location`, `industry`, `domain_if_null`; leads `status`, `reason`.<br>Workspace-scoped. Service role only. |
| `commercial_assessments` | Derived, versioned intelligence per (workspace, account, context hash).<br>It holds the validated result and the **hashes** of the Brain slice and evidence it came from. It is **not** a second Brain or evidence store.<br>Members can read it; nobody writes it from the browser. |
| `commercial_assessment_claim` | Outcomes are reuse, in_progress, adopt, call, or refused.<br>Refusals: attempts exhausted, budget line exhausted, workspace ceiling exhausted, foreign account, or a failed context.<br>Budget sums run under a per-workspace advisory lock.<br>The **reservation is the ledger row**: a `lead_execution_calls` model_call row, stage `commercial_assessment`, estimated at the upper bound until answered. |
| `commercial_assessment_record_response` | Stores the provider answer **and** its metered cost in one transaction, before validation. |
| `commercial_assessment_fail_call` | Records a transport failure: $0 (certainly unprocessed) or the reserved upper bound (timeout: the provider may have processed and billed it). When the last attempt fails, the context is closed as failed. |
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

Every amount below is what **Agentory records**. The provider's own bill cannot be proven exactly-once (§10.6).

| Crash point | What happens | Spend recorded |
|---|---|---|
| After claim, before sending | Lease expires. The next claim marks the attempt uncertain. | Reserved upper bound. It counts as an attempt. |
| After sending, before the answer is stored | Same as above. This is the only window where the true cost is unknown. | **Upper bound, never $0.** If the slow worker later reports the answer, the record becomes the metered cost (`metered_late`) and the result is ignored. |
| After the answer and its cost are stored, before completion | The next claimant **adopts** the stored answer and finishes it. | Metered, recorded once. No second model call by Agentory. |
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
| CC8 | Crash after the answer: adopted, no second model call by Agentory, one ledger record | pass |
| CC8 | Crash before the answer: uncertain at the bound, bounded retry, late answer corrects the record, both attempts in `lead_model_calls` | pass |
| CC8 | Repeated crashes stop at `max_attempts`; the failed context is not re-claimed | pass |
| CC8 | Transport failures: $0 vs upper bound; one retry; context closed | pass (after a fix; see below) |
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

**The 2 contract failures don't come from M0** (fixed in the closeout, §10.1). Both are in `signalsEndToEnd.contract.test.ts`, which returns 409 `plan_predates_instruction_contract`. They fail identically with M-1 omitted (`DB_CONTRACT_OMIT_HELD`).

Their fixture creates a LISA plan without the instruction stamp that the LISA instruction contract (`2c17ab3b`, already in `e5853e8e`) made mandatory. The product behaviour is the designed one: unstamped plans are refused. The fixture needs the stamp. That is LISA's file, so it was left for LISA and not changed inside M0.

## 5. M-1 preflight requirements (before any approval to apply on Brain TEST)

1. Run the read-only preflight and send the output. Every section 1 row must say `OK`.

Use the exact command in §10.8. It wraps `psql` in `bash -c '…'` so that `$TEST_DB_URL` is expanded inside the wrapper, which sets it, not by your own shell, where it is empty.

   It checks:
   - Postgres ≥ 11;
   - the column types M-1 relies on;
   - that M-1 isn't partly applied;
   - that no trigger name collides;
   - the ledger CHECKs (`model_call`, statuses);
   - that `lead_model_calls`, `has_workspace_access`, `workspaces` and the roles exist;
   - (closeout) that `pipeline_field_owners` doesn't exist yet. Non-object `raw` rows moved to the facts: they no longer block, because the writer refuses them instead of coercing them.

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
- **Where the key whitelist lives.** ~~TypeScript only.~~ Closeout: in **both** places. `public.pipeline_field_owners` is enforced by `pipeline_patch(p_owner)` and pinned identical to the TypeScript registry. Adding a key now needs a migration, a deliberate cost (§10.3).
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

## 10. Closeout (owner's tasks 1–8, 2026-12-13)

**Still not done, and not approved:** a hosted migration, an M0 deployment, secret changes, paid provider calls, production access, and M1 or M2 work. Nothing in this section was run against Brain TEST.

### 10.1 LISA fixtures (task 1)

`tests/db-contract/signalsEndToEnd.contract.test.ts` stored plans as `target: p.target`, which predates the instruction contract. Production pilot-chat stores `target: p.scope ? { ...p.target, scope: p.scope } : p.target` (`pilot-chat/index.ts`), and that is what carries `scope.instructions_version`.

**Fix (fixture only):**
- `draftFromChat` now stores the plan exactly as pilot-chat does, so the two tests are stamped by the real `buildMonitoringPlan`, not by a hand-set field.
- A new negative test, `Signals E2E instruction guard`, stores the pre-contract shape on purpose (`{ unstamped: true }`). It checks:
  - the shape really was stored;
  - the plan is approved;
  - `run_plan` returns 409 `plan_instructions_invalid` with `reason: plan_predates_instruction_contract`;
  - no scan run was claimed and no signal was collected.
- `monitoringInstructions.ts`, `monitoringPlan.ts` and lisa-monitor are untouched, so the guard is not weakened.

**Result:** the file passes 4/4. It needs LISA owner review; the forwarding text is in §10.9.

### 10.2 Combined contract baseline (task 2)

Full lane, all files, M-1 included: see §10.10.

### 10.3 M-1 review and hardening (task 3)

| Area | Finding | Change | Proven by |
|---|---|---|---|
| Database permissions | Every RPC was already service_role only, with `search_path=''` and security invoker. The trigger function still had the default PUBLIC execute (harmless, since a trigger function can't be called directly, but not least-privilege). | `revoke all on pipeline_versions_bump() from public, anon, authenticated`. New registry table: RLS on; service_role **select only**; no browser access. | contract `ownership: … registry`, `m1-postapply.sql` |
| RLS | `commercial_assessments`: members select; browsers cannot write. **Pre-existing, not changed by M-1:** the baseline policies `accounts members update` and `lc members update` let **any member** update `raw` directly through PostgREST, so a browser could still write any `agentory_pipeline` key. M-1 makes that **detectable**: the trigger bumps the version, so concurrent writers notice. It does not make it **impossible**. | None in M-1. Closing browser writes to `raw` changes product behaviour and needs its own approval. It is listed as a production prerequisite. | CC14 tests |
| Workspace isolation | `pipeline_patch` and `claim` were scoped. `record_response`, `fail_call` and `complete` were scoped only by call or assessment id: safe under service_role, but not defence in depth. | All three now take `p_workspace_id` and match the call and the assessment on it. The TypeScript store passes it. | `workspace: record_response, fail_call and complete refuse another workspace…` |
| Field ownership | Enforced in TypeScript only. | Enforced in the database too (§10.4). | `ownership in the DATABASE…`, registry-parity test |
| Version integrity | Trigger-owned, ignores whatever a writer sends, and counts legacy full writes. | None needed. | CC14 `versions cannot be forged` |
| Atomic updates | Row lock, computed from the locked row, per-key compare-and-set. **Found:** a non-object `raw` or `agentory_pipeline` was coerced to `{}` and overwritten, destroying data nobody understood. | Never coerced: `pipeline_patch` returns `raw_not_object` / `pipeline_not_object` and writes nothing. `patchWithRetry` does not retry these. `complete` keeps the assessment current but skips the reference (`ref_written: false, ref_skipped`). | `data: a non-object raw or agentory_pipeline is never coerced…` |
| Rollback | Drops every M-1 object, including the new registry. Keeps ledger rows and account data. | Rollback updated for the new signatures and table. | contract `migration: rollback…`, local rehearsal (§10.8) |
| Existing records | `ADD COLUMN … DEFAULT '{}'` is metadata-only. No existing row is rewritten; versions start at 0 and only move when a row changes. | The preflight now **reports** non-object rows (they are refused, not coerced) and keys that no owner is registered for. | `m1-postapply.sql` "existing rows unchanged" |

### 10.4 Does pipeline_patch enforce ownership and workspace at the database boundary? (task 4)

**Yes, after this closeout.** Before it, workspace was enforced in the database and ownership was TypeScript only.

- **Workspace:** the row is selected and updated with `id = p_id and workspace_id = p_workspace_id`, so a mismatch returns `not_found` and writes nothing. The other assessment RPCs are now scoped the same way (§10.3).
- **Ownership:** `pipeline_patch` takes a required `p_owner`.
  - Every key in `p_set` and every column in `p_columns` must have a row (field, `p_owner`) in `public.pipeline_field_owners`. Otherwise it raises `42501` and writes nothing.
  - An unknown owner is refused, and so is a key no one owns.
  - Expected versions may name any field: a writer may condition on what it read.
  - The registry is seeded by the migration and identical to `PIPELINE_KEY_OWNERS` / `PIPELINE_COLUMN_OWNERS` (pinned by a contract test). The service role can read it but not change it, so only a migration changes ownership.
- **What this does not do:**
  - `p_owner` is declared by the caller. It stops a writer (or a bug) from using the RPC to write another agent's field. It is **not** authentication between agents: all agents share the service role.
  - A leaked service-role key, and the pre-existing member `raw` update policy (§10.3), can still write the tables directly. Legacy writers do so today; they are frozen by CC13 and must be converted before production.

### 10.5 Context hash and stale workers (task 5)

**The hash now covers:**
- `brain_slice_hash`;
- `evidence_fingerprint`;
- `signal_fingerprint`;
- `eligibility` (status, sorted `pending_on`, basis);
- `user_decision`;
- **`evaluator_version`** (new: criteria and rubric);
- `prompt_version`, `schema_version` and `model`;
- **`model_params`** (new: reasoning effort, max output tokens, and any other parameter that changes the answer).

**What the hash leaves out, and why:**
- Workspace and account are the database key, not part of the hash.
- The task kind is excluded on purpose, so ATLAS and ORION share an assessment.
- `brain_slice_hash` must cover goals, positioning, offer and strengths, preferences, mandatory rules and exclusions. It covers the compiled slice, not the whole profile, so unrelated Brain edits don't invalidate everything. This requirement is documented on `ContextInputs`. The slice compiler itself is M2.

**Validation and storage:**
- `contextHash` now **refuses** an incomplete context (`ContextInputError`) instead of hashing it, because a missing part would silently match another context.
- `user_decision: ""` is the explicit "no decision".
- `contextSummary()` gives the components, with no content, for `input_summary`.

**Stale workers cannot overwrite newer assessments.** These tests are new and explicit:
- Taken-over lease: the stale worker's late answer corrects the spend record only; it is not stored for adoption. Its `fail_call` returns `not_open`, and its `complete` returns `lease_lost`, both before and after the live worker finishes. A finished assessment can't be re-completed.
- An older context finishing after a newer one is current lands `superseded` (CC9, unchanged).
- Re-claiming an older context reuses its stored result at no cost and does **not** repoint the account. Only `complete` moves `commercial_assessment_ref`, and only forward by `created_at`.
- **Known trade-off:** if inputs genuinely revert to an older context, the reference keeps pointing at the newer one. `assessmentState` then reads `stale`, and a claim returns the older result through reuse. This was chosen over letting a claim from stale inputs repoint the account.

### 10.6 Spend: what is and is not guaranteed (task 6)

- **Guaranteed:**
  - Agentory records every attempt once, in the existing ledger.
  - It never makes a second call for an answer it already holds (adopt).
  - It makes at most `max_attempts` calls per context.
  - Each attempt is reserved against its budget line and the workspace ceiling under a lock.
- **Not guaranteed: exactly-once billing by the provider.**
  - Model APIs offer no idempotency for completions.
  - A request that timed out may still have been processed and billed, and the retry after it may be billed again.
  - Both attempts are then recorded, the uncertain one at its reserved upper bound (never $0), so recorded spend is an upper bound of what the provider can have billed, never a lower one.
- **Conservative accounting is unchanged.** The uncertain attempt is recorded at the bound; a certainly-unprocessed attempt at $0; a late answer is corrected to `metered_late`.
- **Wording changed everywhere:** "charged once" is replaced with "no second model call by Agentory / recorded once" in the migration, the code, the test names and this report. The claim's `idempotency_key` is renamed **`attempt_key`**. `callModel` receives `attemptKey`, documented as a trace identifier, not a provider idempotency key.

### 10.7 Duplicate-domain accounts (task 7)

Assessments are keyed by `account_id`. Two accounts in one workspace with the same domain (pre-existing; there is no domain uniqueness yet) get:
- separate assessments;
- separate model calls and spend;
- possibly different results;
- no cross-reuse.

A user decision on one doesn't apply to the other.

**No automatic deduplication:** nothing merges, moves or deletes an account. Every claim outcome (except `account_not_in_workspace`) now returns `duplicate_account_ids`: other accounts of the workspace with the same domain, compared case-insensitively. It is meant for display and a human merge.

**Visibility:** the preflight counts both the workspaces with duplicates and the individual accounts. A contract test proves the separation and that both accounts survive.

### 10.8 Exact M-1 commands (task 8): prepared, NOT executed

> **Superseded by §11.3.** The migration gained the legacy-rebuild guard (§11.2), so its checksum changed, and the guarded `brain-test m1` installer now wraps these commands with backups and gates. Use §11.3. The commands below remain valid as the manual equivalent, but not the checksums.

Run on the Mac, in `~/agentory-brain-test`. Every database command goes through `agentory-test-env`, which supplies the Keychain-scoped `TEST_DB_URL` for Brain TEST `jekgwafobrzamoupehnn`. The single quotes matter: they keep your own shell from expanding `$TEST_DB_URL`, which is empty outside the wrapper.

**0. Fetch the reviewed revision and check the files.** Expected SHA-256:
- migration: `b262cbcc502847713ae9b70f3963bf74f416f3a463ea164bf427eb7c7b54d028`
- rollback: `53ccd6e0154e1fc73ddce66e1aaf1b7199c2023cef4d4c68745f3162822d5a0b`

```bash
cd ~/agentory-brain-test && git fetch origin claude/m0-foundation && git checkout --detach origin/claude/m0-foundation
```

```bash
shasum -a 256 supabase/migrations-held/20261213120000_pipeline_store_commercial_assessments.sql supabase/migrations-held/rollback/20261213120000_pipeline_store_commercial_assessments.down.sql
```

**1. Read-only preflight** (the one you are about to send). Every section 1 row must be `OK`:

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/m1-preflight.sql'
```

**2. Apply** (only after a separate owner approval). It runs in one transaction and changes nothing if any statement fails:

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X --single-transaction -v ON_ERROR_STOP=1 -f supabase/migrations-held/20261213120000_pipeline_store_commercial_assessments.sql'
```

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -c "notify pgrst, '\''reload schema'\''"'
```

**3. Post-apply verification** (read-only). Every row must be `OK`; any `STOP` → step 4:

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/m1-postapply.sql'
```

**4. Rollback.**
- First confirm `LEAD_PIPELINE_ATOMIC_WRITES` is **not** `enabled` on Brain TEST, and that no deployed function calls `pipeline_patch` or `commercial_assessment_*`. Today neither is deployed, so this holds.
- Rolling back while such code is live would make those calls fail.
- Ledger rows and account data are kept.

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X --single-transaction -v ON_ERROR_STOP=1 -f supabase/migrations-held/rollback/20261213120000_pipeline_store_commercial_assessments.down.sql'
```

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -c "notify pgrst, '\''reload schema'\''" -f scripts/test-project/brain-test/m1-postrollback.sql'
```

**Rehearsed locally on Postgres 17.12** (scratch database built by the contract bootstrap with M-1 omitted, then dropped):

| Step | Result |
|---|---|
| Preflight | 16 OK / 0 STOP |
| Apply in a single transaction | exit 0 |
| Post-apply | 11/11 OK |
| Re-apply | idempotent (`if not exists` / `or replace`), no error |
| Rollback | exit 0 |
| Post-rollback | 6/6 OK |
| Preflight afterwards | 16 OK again |

**After M-1 is applied, still separate approvals:** setting `LEAD_PIPELINE_ATOMIC_WRITES=enabled` (a secret change), then deploying lead-pipeline from this revision.

### 10.9 Messages to forward

Neither session can be reached from here: the project chat refuses cross-session messages. Paste these yourself.

**To the LISA owner:**

> Company Brain changed one LISA-owned test file on `claude/m0-foundation`: `tests/db-contract/signalsEndToEnd.contract.test.ts`. Please review.
>
> `draftFromChat` stored plans as `target: p.target`, which predates the instruction contract (2c17ab3b), so `run_plan` returned 409 in two tests.
>
> It now stores them exactly as pilot-chat does: `target: p.scope ? { ...p.target, scope: p.scope } : p.target`. That means the stamp comes from the real `buildMonitoringPlan`, not a hand-set field.
>
> A new negative test stores the pre-contract shape on purpose. It asserts 409 `plan_instructions_invalid` / `plan_predates_instruction_contract`, no scan run claimed, and nothing collected.
>
> No change to `monitoringInstructions.ts`, `monitoringPlan.ts` or lisa-monitor. The guard is untouched. The file passes 4/4.

**To ATLAS:**

> All future account-writer work should build on `claude/m0-foundation`, not on 058f7cfa or dfc8e463 alone.
>
> M0 changes two ATLAS files: `_shared/leadPipeline/persistRows.ts` (an atomic path when the store carries `pipeline`) and `lead-pipeline/index.ts` (the `atomic` flag, default off).
>
> Rules for any new write to `accounts.raw` or `lead_candidates.raw`:
> - go through `patchWithRetry` / `pipeline_patch` with your owner (`atlas_discovery` or `atlas_verification`);
> - declare the keys you read;
> - never write the whole `raw` object.
>
> Ownership is now enforced in the database (`pipeline_field_owners`, mirrored by `PIPELINE_KEY_OWNERS` / `PIPELINE_COLUMN_OWNERS`). A new key or column needs a registry entry in both places, through a migration; a contract test fails if the two differ.
>
> Columns: discovery may set `domain_if_null` and lead `status`; verification may set `location`, `industry`, lead `status` and `reason`.
>
> The CC13 ratchet fails on any new direct writer.
>
> Please rebase or merge onto this branch before touching those two files, and tell Company Brain before changing them.

### 10.10 Closeout test results

| Suite | Result |
|---|---|
| **Full database contract lane** (every file, M-1 included, Postgres 17.12 + PostgREST 12.2.3) | **541 passed / 0 failed**: fully green (was 531 / 2) |
| `pipelineStoreConcurrency.contract.test.ts` | 32 / 32 (25 + 7 closeout tests) |
| `signalsEndToEnd.contract.test.ts` | 4 / 4 (2 fixed + 1 new negative test) |
| Edge | 10,863 / 0 (2 new offline tests: context-hash completeness, column ownership) |
| Frontend (Deno) | 930 / 0 |
| Frontend (node) | 13 / 0 |
| Infra and deploy safety | 341 / 0 |
| `deno check` (lead-pipeline, pilot-chat, lisa-monitor, daily-brief, workforce-dashboard, `commercial/`) | clean |
| ESLint on the changed TypeScript files | 0 errors |
| Local apply → verify → rollback → verify rehearsal (§10.8) | all OK |

## 11. Hosted transition (2026-12-13, after the closeout was accepted)

**Not approved, and not done:** applying M-1, deploying M0, setting the flag, production access, paid provider calls. Nothing here was run against Brain TEST.

### 11.1 Reading the Brain TEST preflight (tasks 1–2)

The output hasn't arrived yet. Each row will be judged by the rules below, which were fixed in advance so the result can't be argued backwards:

| Preflight row | Blocks applying M-1? | Blocks the flag? | Action |
|---|---|---|---|
| Any section 1 row says `STOP` | **Yes** | Yes | Fix the named cause first. The installer refuses on any `STOP`. |
| Postgres < 11, a missing column or type, the ledger CHECK without `model_call` / `timed_out` | **Yes** | Yes | M-1 depends on these. They should already exist from the 550d2e32 schema. |
| M-1 partly present, or a trigger name collision | **Yes** | Yes | Investigate before anything else: something applied part of M-1. |
| `agentory_pipeline` keys in use with **no registered owner** | No | **Yes**, if discovery or verification sends that key | Register the key in a small follow-up migration and in `PIPELINE_KEY_OWNERS`. Otherwise the atomic writer refuses that write, loudly, and the run fails. |
| Rows whose `raw` / `agentory_pipeline` is not an object | No | Yes, for those rows | These are refused, never coerced. A person reviews them; nothing is changed automatically. |
| Duplicate-domain accounts | No | No | Report the count and implications (§11.5). No automatic merge. |
| Held transactional persist RPC present | No | No | The atomic store never calls it. |
| Existing triggers on `accounts` / `lead_candidates` | Only if one rewrites `raw` or `pipeline_versions` | — | Read each one's definition. |
| `lead_model_calls` invoker mode | No | No | Informational: the assessment ledger rows feed it either way. |

### 11.2 Legacy writing paths cannot enable or defeat the new behaviour (task 5)

I traced the real import graph of every function deployed on Brain TEST with `deno info`.

| Path | Where | Hazard | Guard |
|---|---|---|---|
| `memoryWriter` account upserts on `(workspace_id, name)`, which rebuild `raw` from scratch | Bundled into `setup-company-brain`, `daily-brief` and `run-monitoring-scan` through `toolRegistry`. It is reachable only from `setup-company-brain`'s website read (`scrape_url`, Firecrawl). `run-monitoring-scan` runs under `monitoring_engine` authority, which this writer skips. `daily-brief` only imports `isToolConfigured`. | Would silently erase `agentory_pipeline` on a same-named account the moment Firecrawl is configured. | **New, in M-1:** the version trigger keeps `agentory_pipeline` when an UPDATE replaces `raw` with an object that lacks it. That is exactly this upsert's shape; no legitimate writer drops the whole key. The contract test replays the upsert through PostgREST. |
| Read-modify-write of `raw` from a stale copy: `provider-discovery`, `run-lead-action`, `run-agent` | Not deployed on Brain TEST | A stale copy that **includes** `agentory_pipeline` overwrites newer keys. The trigger can't tell a stale copy from a fresh one. | `brain-test m1 --enable-flag` refuses while any of these is deployed. CC13 freezes them. Converting them is production prerequisite P-2. |
| Flag set while M-1 is absent | `lead-pipeline` | Every write fails **after** a paid provider call. | **New:** with the flag on, `lead-pipeline` checks M-1 first and answers 503 `atomic_writes_unavailable` before any work. `--enable-flag` also refuses unless M-1 is verified. |
| Flag set on an old `lead-pipeline` (550d2e32) | `lead-pipeline` | None: old code doesn't read the flag. The gate refuses anyway unless the deployed bundle equals `--ref` and `--ref` contains the check. | `--enable-flag` runs `deploy-status`. |
| Held `lead_pipeline_persist_lead` RPC (replaces `agentory_pipeline` wholesale) | `lead-pipeline` with `LEAD_PIPELINE_PERSIST_TX` | Would undo per-key writes. | The store never uses it when atomic (existing). |
| Writers that send `agentory_pipeline` intact (current `lead-pipeline` legacy path, pilot-chat) | Deployed | None new: versions are counted, keys are kept as sent. | — |

**Effect of applying M-1 on its own:** the trigger runs for every deployed writer. It counts versions and keeps `agentory_pipeline` when a write drops it. No deployed code drops it intentionally (searched).

### 11.3 Guarded sequence (task 3): each step needs its own approval

The new tool is `scripts/test-env/brain-test m1` (`install-m1.sh`). It works only against Brain TEST `jekgwafobrzamoupehnn`, and it refuses unless the migration and rollback match their reviewed checksums:
- migration: `76ae338a7c7e7c61e60c524a3e869d6b0a3f72958bec4d08e3134ecf79ac6a0f`
- rollback: `53ccd6e0…5a0b`

| # | Command (run on the Mac, in `~/agentory-brain-test`, at the pushed M0 commit) | Approval |
|---|---|---|
| 0 | `git fetch origin claude/m0-foundation && git checkout --detach origin/claude/m0-foundation` | — |
| 1 | `scripts/test-env/brain-test m1`: read-only preflight. Refuses on any `STOP`. | none (read-only) |
| 2 | `scripts/test-env/brain-test m1 --execute --confirm jekgwafobrzamoupehnn`:<br>- preflight again;<br>- `pg_dump` of the schema and of `accounts`/`lead_candidates` data, verified row by row against the live counts;<br>- migration in **one transaction**;<br>- schema reload;<br>- row counts unchanged;<br>- post-apply verification (any `STOP` stops). | **Approval A: apply M-1** |
| 3 | `scripts/test-env/brain-test m1 --postflight`: read-only, can be re-run any time. | none |
| 4 | `scripts/test-env/brain-test deploy-status --ref <M0 commit> lead-pipeline`, then `scripts/test-env/brain-test deploy-fn --ref <M0 commit> --confirm jekgwafobrzamoupehnn lead-pipeline` (existing tool) | **Approval B: deploy.** The flag is still off. **Note:** this `lead-pipeline` also carries ATLAS's `058f7cfa` (workspace-scoped Apify discovery) and `dfc8e463`, which are not on Brain TEST today (it runs `550d2e32`). Treat B as ATLAS's deploy too, and only after their acceptance. M-1 itself does not depend on B. |
| 5 | `scripts/test-env/brain-test m1 --enable-flag --ref <M0 commit> --confirm jekgwafobrzamoupehnn`. Gates:<br>- post-apply verification OK;<br>- no legacy `raw` writer deployed;<br>- `lead-pipeline` bundle equals `--ref`, and `--ref` has the M-1 check;<br>- flag not already set.<br>Then it sets `LEAD_PIPELINE_ATOMIC_WRITES=enabled`. | **Approval C: flag (secret change)** |
| R1 | `scripts/test-env/brain-test m1 --disable-flag --confirm jekgwafobrzamoupehnn`: immediate, no redeploy. | owner's call |
| R2 | `scripts/test-env/brain-test deploy-fn --ref 550d2e32 --confirm jekgwafobrzamoupehnn lead-pipeline`: the previous code. | owner's call |
| R3 | `scripts/test-env/brain-test m1 --rollback --confirm jekgwafobrzamoupehnn`. Refused while the flag is set. One transaction, then the post-rollback verification. Account data and spend ledger rows are kept. | owner's call |

**Rehearsed** against a scratch local Postgres 17 database, with a stubbed `supabase` CLI. Every mode and refusal behaved as designed:

| Step | Result |
|---|---|
| Read-only preflight | OK |
| `--execute` without `--confirm` | refused |
| `pg_dump` 16 against server 17 | refused, nothing changed |
| `--execute` with matching client | applied and verified |
| `--postflight` | OK |
| `--execute` a second time | refused (already applied) |
| `--enable-flag` with a ref lacking the check | refused |
| `--rollback` while the flag is set | refused |
| `--disable-flag` | OK |
| `--rollback` | rolled back and verified |
| Preflight afterwards | OK again |

### 11.4 Browser-level direct writes: production security prerequisite (task 4)

Recorded as **PSEC-1** in `docs/integration/PRODUCTION_PREREQUISITES.md`.

The baseline `accounts members update` / `lc members update` policies, and the matching insert and delete policies, let any member write `raw` through PostgREST. M-1 makes that detectable, not impossible. Brain TEST is not blocked; production is.

Legacy writer conversion, the `memoryWriter` rebuild, the duplicate-domain merge tool and the production read-only check are recorded there too (P-2 to P-5).

### 11.5 Duplicate-domain accounts and assessment reuse (task 6)

Unchanged and kept separate. Each duplicate gets:
- its own assessment, model call and spend;
- possibly a different result;
- no reuse across the pair.

A user decision on one doesn't apply to the other. `duplicate_account_ids` lists the twins for a person to merge.

**Implication for cost:** N duplicates of a company cost up to N assessments when each is triggered. Triggers are per displayed or verified account, so this happens only for duplicates that are each surfaced.

The preflight's count tells us the exposure. The hosted numbers will be reported when they arrive.

### 11.6 Coordination (task 7)

The ATLAS and LISA texts are in §10.9. The ATLAS text gains one line:

> Deploying lead-pipeline from `claude/m0-foundation` also ships your `058f7cfa` and `dfc8e463` to Brain TEST, which still runs `550d2e32`. That deploy (approval B in §11.3) should wait for your acceptance of those two. M-1 itself can be applied without it. Also: the M-1 trigger now keeps `agentory_pipeline` when a write drops it entirely, so never rely on dropping the key to clear it; use `pipeline_patch` with null values.

### 11.7 ORION design coordination: what M2 still needs

Revision 3 §19 still waits on ORION's answers to Q-O1–Q-O3. M0 fixed everything around the prompt, so the questions are now narrower. Text to forward:

> **To ORION:** Company Brain needs your answers to Q-O1–Q-O3 (architecture rev 3, `115d229e`, §8 and §19). M2's prompt and triggers wait on them. M0 (`claude/m0-foundation`) has already fixed everything except the prompt and the output contract:
> - `runAssessment` takes your model call (`callModel({ attemptKey })`) and your validator (`validate(response) → { ok, result, expiresAt } | { ok: false, reason }`) as functions;
> - single flight, at most 2 attempts per context, crash adoption, a budget line plus a workspace ceiling, and spend in the existing ledger are done;
> - the context hash covers the Brain-slice hash, evidence and signal fingerprints, eligibility, the user decision, `evaluator_version`, `prompt_version`, `schema_version`, `model` and `model_params`. The task kind is excluded, so ATLAS and ORION share one assessment.
>
> 1. **Q-O1:** do you own the `commercial_assessment` prompt inside the shared `_shared/commercial/` module that evolves `gptOpportunityReasoner.ts`, rather than a separate ORION evaluator? If yes, give the `prompt_version` / `evaluator_version` naming you want.
> 2. **Q-O2:** is the §8.3 output schema enough for executive answers? Name any missing fields (timing, deal size, competitive context), and for each say whether it must cite evidence ids, which the validator would enforce.
> 3. **Q-O3:** should ORION trigger assessments on demand for the accounts it displays (each one claims under the per-turn ceiling and the workspace ceiling), or only read stored ones? If on demand, give the per-turn ceiling in calls and USD, and what ORION shows for "not assessed (budget)" and "in progress".
> 4. **Reuse semantics to confirm:**
>    - an older context that is re-requested is reused without repointing the account;
>    - duplicate-domain accounts are never assessed jointly;
>    - "stale" means the stored reference's hash differs from the current context, or the assessment has expired.

When the answers arrive, they go into revision 4 (§8, §8.4, §15–§16). M2 starts only after the owner approves.

### 11.8 Hosted acceptance of `e5853e8e` (task 8)

This runs under its existing approval, on the Mac, with the commands given earlier. The read-only acceptance check (S1, S2, S12) is `scripts/test-project/brain-test/orion-o1-acceptance.sql`, run with the same `bash -c '…'` wrapper form as the preflight. I'm waiting for its results, which are on the M1 critical path (rev 3 §15.2 #1).

### 11.9 Results of this transition step

| Suite | Result |
|---|---|
| Full database contract lane (every file, M-1 included) | **542 / 0** (adds the legacy-rebuild test) |
| `pipelineStoreConcurrency.contract.test.ts` | 33 / 33 |
| Edge | 10,865 / 0 (adds the fail-closed check tests) |
| Frontend (Deno) / (node) | 930 / 0 · 13 / 0 |
| Infra and deploy safety | 341 / 0 |
| `deno check lead-pipeline`, ESLint on changed files, `bash -n` on the installer and wrapper | clean |
| Installer rehearsal (§11.3) | every mode and refusal as designed |
