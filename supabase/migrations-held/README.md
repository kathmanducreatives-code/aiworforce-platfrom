# Held migrations — NOT applied, and never to be applied to production as-is

These files are kept out of `supabase/migrations/` on purpose. That directory
is synced to the production-connected repository (Lovable builds from its
`main`), and nothing here may be picked up and run against the live project
(`ohsdatpvfdjdemstoiuj`) by any tool.

Migrations are applied to production one at a time, deliberately — see
`docs/SUPABASE_TARGETING.md`.

## Verified hosted status (read-only catalog check, 2026-11-22)

This table **overrides any older "not applied" statement below**. See `docs/plans/company-brain/ENVIRONMENT_INVENTORY.md`.

| Held file | Production `ohsdatpvfdjdemstoiuj` | TEST `tlvnfrxzjhsjgdofwehb` |
|---|---|---|
| `20261110120000_company_brain_memory.sql` | **Applied 2026-11-13** as version `20261113080619`. The function bodies equal this file with comments stripped | Not applied |
| `20261113120000_workforce_v2_security.sql` | **Applied** as `20261113075021` | **Applied** as `20261112072003` |
| `20261114120000_lead_model_calls_view_lockdown.sql` | **Applied** as `20261113075202` | **Applied** as `20261112072104` |
| `20261121120000_conversation_workspace_guard.sql` (R1.2.1 branch) | Not applied | **Applied** as `20261121085947` |
| `20261122120000_company_brain_provenance.sql` (B2.2) | Not applied | Not applied |
| `20261122130000_company_brain_memory_activation.sql` (B2.3) | Not applied | Not applied |

`supabase/migrations/20261023120000_company_brain_server_writes_only.sql` and `20261024120000_company_brain_authorized_writer.sql` are applied in production (as `20261113075433` and `20261113075522`) but **not on TEST**.

Release housekeeping: held files already applied in production should move into `supabase/migrations/` under the version production recorded. Do this deliberately as part of the release, so the files match the hosted history.

## `20260816120000_baseline_schema.sql`

The schema baseline: a `pg_dump` of the live schema taken 2026-08-16 (111
tables, 271 policies). It is what a **fresh, empty** database needs, and it is
correct for that.

It must never run against production. Production already has this schema, and
later hardening migrations dropped permissive policies and revoked grants that
this dump still contains — replaying it could quietly restore them.

To build a fresh database (local or a new project), apply this file first, then
everything in `supabase/migrations/` in order.

## `20260910140000_lead_mission_v2_claim.sql`

The LeadMission V2 queue: `lead_mission_queue`, the atomic claim, the heartbeat
that renews what a run holds, bind/release/cancel, and `renew_lineage_lease`.

**Not approved for production.** LeadMission V2 is disabled (the
`LEAD_V2_WORKER_WORKSPACES` allowlist is empty) and this migration has never
been reviewed for the live project. `enqueue-lead-mission` and
`resume-stalled-leads` reference `lead_mission_queue`; both tolerate its
absence.

To enable V2: review this file, apply it to production deliberately, move it
back into `supabase/migrations/`, then follow the enablement steps (allowlist a
single internal workspace, deploy the worker, add the orchestrate diversion).

## `20260912160000_content_format_model.sql`

Generated columns `content_item.platform` and `content_item.content_format`,
derived from `metadata` (where Scribe's writer records the format it chose),
with CHECKs on their values and the post-vs-reply coherence rule.

**Additive and safe, but not yet applied.** No code writes these columns, so
the Content format model works identically with or without them; applying
this only adds queryable, constraint-checked columns. Apply it deliberately,
then move it back into `supabase/migrations/`.

## `20260915120000_sweep_skips_v2_queue_tasks.sql`

Lead V2 P0. Redefines `tasks_sweep_stuck_runs` so it never flips a task an
active `lead_mission_queue` row owns (`queued`/`running`/`resumable`) from
`running` to `ready` — the queue recovers those through its own lease expiry.
Nothing else in the function changes.

**Depends on `20260910140000_lead_mission_v2_claim.sql`** (the table it reads).
Apply only after that one, deliberately. Until then the live sweeper is
unchanged; the V2 heartbeat keeps `tasks.updated_at` fresh, which is what keeps
a live V2 run out of the sweeper today.

## `20261003120000_lead_mission_v2_continuations_not_retries.sql`

Lead V2: a clean continuation slice no longer spends a queue retry. Adds
`lead_mission_queue.continuations` (default 0; no row rewritten), gives
`release_lead_mission` a defaulted `p_lineage_slices` argument that refunds the
claim when the lineage's own slice counter moved, and adds a 25-slice backstop
to claim and release. Retries stay capped at 5 and keep counting errors,
aborts, crashes, lease expiries and runs that complete no slice. Canary
53784493 was stopped before page 3 by five clean slices spending the 5 retries.

**Depends on `20260910140000_lead_mission_v2_claim.sql`.** Either deploy order
works: an old worker against the new function gets the old behaviour (no slice
count, no refund); a new worker against the old function falls back to the
4-argument call. Rollback, verbatim to the original functions:
`rollback/20261003120000_lead_mission_v2_continuations_not_retries.down.sql`.
Replayed against real Postgres (PGlite) in
`tests/infra/leadMissionV2ContinuationsNotRetries.test.ts`.

## `20261011120000_lead_mission_v2_productive_continuation_no_backoff.sql`

Lead V2: a PRODUCTIVE continuation is released with no backoff. Redefines
`release_lead_mission` (same signature) so `not_before` is cleared — instead
of `now() + 2 minutes` — only when the lineage's slice counter moved (the
claim-refund test of 20261003120000) AND the worker states the run's own
continuation decision was immediate (`p_outcome->>'dispatch' = 'immediate'`).
Retries, no-op runs, runs waiting on a provider (`awaiting_provider_run`) and
unknown decisions keep the 2-minute hold. Query B rerun 255c333f spent 1,054 s
(36% of 48.2 min) in that hold between clean slices.

**HELD — NOT APPLIED, and not approved for production.** Depends on
`20260910140000` and `20261003120000`. Either deploy order is safe: an old
worker states no `dispatch` (hold kept); a new worker against a database
without this migration has its `dispatch` key stored in `last_outcome` and
ignored (hold kept). Rollback, verbatim to 20261003120000's function:
`rollback/20261011120000_lead_mission_v2_productive_continuation_no_backoff.down.sql`.
Replayed against real Postgres (PGlite) in
`tests/infra/leadMissionV2ProductiveContinuationNoBackoff.test.ts`.

## `20261019120000_lead_mission_v2_exhausted_lease_terminal.sql`

Lead V2: a mission whose FINAL lease lapses is ended, not stranded. Redefines
`claim_next_lead_mission` (same signature) as 20261003120000's function plus one
step: before selecting, every `running` row with a lapsed lease and no retry
(`attempts >= 5`) or slice (`continuations >= 25`) left is set `failed`, with
`last_outcome.lease_lapsed = true` and its reason. Before this, a worker that
died holding the fifth claim left the queue row, task and lineage `running` for
ever (the claim requires `attempts < 5`; the stuck-run sweeper skips a task an
active queue row owns). No attempt is granted, nothing is refunded, and provider
liabilities are untouched. The worker's idle sweep
(`leadMissionCancellation.ts` `sweepLapsedMissions`) then ends the task, lineage
and plan with the release's own reconciliation, visiting only rows this function
marked.

**HELD — NOT APPLIED, and not approved for production or the test project.**
Depends on the queue chain (20260910140000, 20260915120000, 20261003120000,
20261011120000). Either deploy order is safe. Rollback, verbatim to
20261003120000's function:
`rollback/20261019120000_lead_mission_v2_exhausted_lease_terminal.down.sql`.
Tested against real Postgres + PostgREST in
`tests/db-contract/leadMissionExhaustedLease.contract.test.ts` (unit:
`tests/edge-functions/_shared/leadMissionLapsedLease.test.ts`).

## `20261025130000_tasks_commit_boundary.sql`

**Not approved for any hosted project.** The database half of #179's
pre-effect guard. For the application roles (every PostgREST writer), a task
is authorized in the transaction that writes it:
- its plan (`plan_id`, `task_plan_id`) must exist in the task's workspace;
- a new task's principal must be a current member, read under a `FOR KEY SHARE`
  lock, so a concurrent membership `DELETE` either commits first (the task is
  refused) or waits for the task's transaction.

This closes Codex's EXEC-PLAN and EXEC-REVOKE findings. Codex's own
reproduction passes unchanged. Status and result writes do not fire it, so
authorized work keeps settling. Administrative SQL (role `postgres`) is not
checked. Independent of every other held migration.
`tests/db-contract/taskCommitBoundary.contract.test.ts` proves it, including
the two-session race; `mutation.sh` proves it fails without the migration,
without the lock, and without the plan-workspace comparison. Rollback:
`rollback/20261025130000_tasks_commit_boundary.down.sql` (round trip verified: rolled back equals never applied, privileges included). Before applying on a hosted project, run `scripts/test-project/tasks-commit-boundary-preflight.sql` (read-only); it must end in `OK`.

## `20261025120000_lead_graph_same_workspace_parents.sql`

**OWN-01. Not approved for any hosted project.** Every parent reference in the
Lead Discovery graph (26 foreign keys into `accounts`, `contacts`,
`lead_candidates`, `lead_evidence` and `signals`) becomes a composite key on
`(workspace_id, <col>)` → parent `(workspace_id, id)`, so a row can only point
at a parent in its own workspace, whoever writes it. Before it, a member who
could not read another workspace's account could still store a contact under
it (201; #173's native reproduction). Constraint names, optional parents,
`SET NULL` (now `SET NULL (<col>)`) and `CASCADE` are preserved, so PostgREST
embeds and hints are unchanged. The migration counts existing mismatches first
and **aborts without changing anything** if there are any; it never reassigns a
parent. Run `scripts/test-project/own01-parent-preflight.sql` (read-only) on the
target first. Needs PostgreSQL 15+. Independent of every other held migration.
`tests/db-contract/leadGraphSameWorkspaceParents.contract.test.ts` proves the
behaviour; `tests/db-contract/mutation.sh` proves it fails without the
migration, with plain `SET NULL`, with a reference left out, and without the
preflight abort. Rollback (restores the ID-only keys under the same names):
`rollback/20261025120000_lead_graph_same_workspace_parents.down.sql`.


## `20261025150000_task_plans_parent_identity.sql`

**Not approved for any hosted project.** This is the parent side of `20261025130000` and closes Codex's PLAN-PARENT finding. For application roles:
- a plan's `id` and `workspace_id` are fixed once it exists (`42501`). No application code changes them; every writer updates status only.
- a deleted plan's id cannot be re-created in another workspace while tasks still point at it (`23503`). `tasks.plan_id` has no foreign key, so it can outlive its plan.

A plan is never moved, so a task is never left under a foreign plan or silently re-homed. Status writes, new plans and administrative SQL are unchanged.

- **Proof:** `tests/db-contract/taskPlanParentIdentity.contract.test.ts`. Codex's `task-parent-membership-audit.test.ts` PLAN-PARENT case passes unchanged. `mutation.sh` covers it with the migration omitted, the workspace comparison removed and the re-creation check removed.
- **Rollback:** `rollback/20261025150000_task_plans_parent_identity.down.sql`.
## `20261015120000_provider_purchase_claims.sql`

**PROPOSED — NOT APPLIED, NOT WIRED, NOT APPROVED.** One buyer per provider-call
idempotency key, decided in the database before the start POST, under D1's
generation token (`tasks.checkpoint_version`). Closes the one purchase race
nothing else covers: a stalled worker and the worker that reclaimed its mission
both POSTing the same Actor run (the execution ledger's key index is not
unique, and `credits_reserve` replays a repeated key). See
`docs/launch/lead-v2-reliability-proposals.md` §1 for the wiring, which is a
separate change. Additive and service-role only; a database without it answers
PGRST202 and every caller keeps today's behaviour. Rollback:
`rollback/20261015120000_provider_purchase_claims.down.sql`. Replayed against
real Postgres (PGlite) in `tests/infra/providerPurchaseClaims.test.ts`.

## Tests

`tests/infra/` still reads these files — the baseline's structure, the V2
queue's invariants, RLS coverage and schema drift all keep their guarantees.
Holding a file changes where it lives, not what it must satisfy.

## `20261015130000_credits_rearm_settled_key.sql`

Billing. `credits_reserve` replayed a key whose reservation had been
**refunded**, either settled `not_charged` (the call did not start) or
`released` by the stale reaper. A later attempt under that key was allowed
with no balance check, and settling it charged 0, so a real purchase went
uncharged.

This migration **re-arms** such a key in place: the same conditional debit as
a new reservation, the row locked first so concurrent attempts re-arm once,
and the reaper's 30-minute window counted from the re-arm (`rearmed_at`,
`rearm_count`, both additive). A key that is `reserved`, `charged`, `partial`
or `granted` is still a replay. `credits_finalize` is untouched.

**Not approved for any hosted project.** It needs billing sign-off. Applied
only by `tests/db-contract/bootstrap.sh` to the lane's throwaway database.
`tests/db-contract/creditRearm.contract.test.ts` proves the behaviour, and
`tests/db-contract/mutation.sh` proves those tests fail without it. It is
independent of the Lead V2 queue chain and of `20261015120000` (purchase
claims, concurrency): either can be applied without the others.

Rollback, verbatim to the baseline functions:
`rollback/20261015130000_credits_rearm_settled_key.down.sql`.

## `20261015140000_discovery_smoke_admission.sql`

Durable admission for **one** controlled Discovery smoke mission (at most
$0.25: $0.20 provider + $0.05 model). Derived from Codex's proposal on
`codex/smoke-durable-admission-proposal`; the changes from it are listed in
`docs/launch/discovery-smoke-admission.md`.

Two tables (`discovery_smoke_authorizations`, one per queue row, and
`discovery_smoke_operations`, one per admitted transport) and four RPCs:
`authorize_discovery_smoke` (administrators only; never granted to
`service_role`), `admit_discovery_smoke` (the only way the worker gets
permission for a billable request), `record_discovery_smoke_receipt` (run ids
and reported charges, immutable) and `stop_discovery_smoke` (one-way). The
worker can read both tables and nothing else: it cannot create, widen, reset
or extend an authorization. Nothing is refunded.

**Not approved for any hosted project.** Depends on the held Lead V2 chain.
Applied only by `tests/db-contract/bootstrap.sh` to the lane's throwaway
database, and, opt-in, by `scripts/test-project/build-test-schema.sh
--with-held-admission` to a new non-production project.
`tests/db-contract/smokeAdmission.contract.test.ts` proves the behaviour and
`tests/db-contract/mutation.sh` proves those tests fail without it. Inert until
a worker runs with `DISCOVERY_SMOKE_ADMISSION` enforced (it is unset by
default).

Rollback (refuses while any authorization or operation row exists):
`rollback/20261015140000_discovery_smoke_admission.down.sql`.

## `20261024160000_client_company_brain.sql`

Company Brain **Phase 3c**: canonical client accounts, append-only client
access grants (generations), one Company Brain per client, and a
`permission_revision` on every membership (one global sequence, renewed on
each role change and each new membership). Writes go only through the
service-role SECURITY DEFINER functions in the file, which re-authorize under
the lock order session → membership → client → grant → data. The agency Brain
(`company_brain`) and its writers are untouched.

**Not approved.** It implements the contract proposed in #174
(`docs/plans/company-brain/CLIENT_BRAIN_CONTRACT.md`); O3 (the membership
writer) needs Backend's confirmation and the whole contract needs owner
approval before this moves to `supabase/migrations/`. Applied only by
`tests/db-contract/bootstrap.sh` to the lane's throwaway database.
`tests/db-contract/clientCompanyBrain.contract.test.ts` proves the behaviour;
`tests/db-contract/mutation.sh` proves those tests fail without its locks and
rules. Nothing reads or writes these tables yet outside tests and the
switched-off `_shared/clientBrain.ts`.

Rollback: the statements listed in the file's header (drops only the new
objects and the new column).

## `20261025140000_workspace_member_writers.sql`

**Backend. Not approved for any hosted project; needs #176 and approval of the #174 contract first.** These are the canonical membership writers from contract §8 O3 option A and §9.4: `workspace_member_remove(ws, target, actor, session)` and `workspace_member_set_role(ws, target, role, actor, session)`. Both are service-role only and return an outcome. Any refusal changes nothing.

- **Lock order (§5):** the actor's session (L1, `FOR SHARE`), then the actor, the target and **every owner** row in one `FOR UPDATE` statement, in `user_id` order (L2). Locking every owner row serializes concurrent last-owner changes, which Codex required. #176's triggers then revoke grants (`membership_removed`) or renew `permission_revision` in the same transaction.
- **Policy (agreed on #174):**
  - owners and admins may remove or demote;
  - an admin may not touch an owner;
  - the last owner can be neither removed nor demoted;
  - anyone may remove themself, except the last owner.
- **Refused, because it is not decided:** promotion (`promotion_unsupported`), and roles outside owner/admin/editor/viewer.
- **Proof:** `tests/db-contract/workspaceMemberWriters.contract.test.ts` and `mutation.sh`.
- **Rollback:** `rollback/20261025140000_workspace_member_writers.down.sql`. It removes the writers only; memberships, grants and #176's triggers are untouched.

## `20261025160000_workspace_members_app_surface.sql`

**Not approved for any hosted project; needs #176 and `20261025140000` first.** This closes Codex's MEMBER-SURFACE findings. Before it, a raw service-role PATCH promoted a viewer to owner, and a raw service-role DELETE removed the last owner.

Application roles now change or delete a membership **only** through #186's writers:
- **The grant.** UPDATE, DELETE and TRUNCATE are revoked from `service_role`. The browser roles' grants belong to #159. SELECT and the provisioning INSERT are unchanged.
- **The invariant.** A SECURITY INVOKER trigger refuses the same writes from `anon`, `authenticated` and `service_role`, whatever their grants, and names the canonical writer.
- **What it leaves alone.** Definer functions (provisioning, the canonical writers), foreign-key cascades (workspace deletion) and administrative SQL run as the owner, so the trigger doesn't apply to them.

- **Proof:** `tests/db-contract/workspaceMembersAppSurface.contract.test.ts`. Codex's two MEMBER-SURFACE cases pass unchanged. Seven mutation proofs cover:
  - the migration omitted;
  - the revoke removed;
  - the trigger bypassed;
  - the trigger made definer;
  - role changes allowed;
  - deletes allowed;
  - TRUNCATE unguarded.
- **Rollback:** `rollback/20261025160000_workspace_members_app_surface.down.sql`.

## `20261101120000_discovery_evidence_cache.sql`

Per-workspace reuse of purchased company records (`leadPipeline/evidenceCache.ts`,
ported from PR #198). One table, `discovery_evidence_cache`, keyed by workspace and
LinkedIn company slug: one workspace never reads another's purchases. RLS on;
members read their own workspace's rows; only `service_role` writes. Additive.

Optional: needed only when `DISCOVERY_EVIDENCE_CACHE_ENABLED` is set; without it
the pipeline buys every record. **Not approved for production.** Rollback:
`rollback/20261101120000_discovery_evidence_cache.down.sql` (drops the table; the
records can be bought again).

## `20261108120000_lead_pipeline_one_lead_per_company.sql`

MRLE Phase 0 (audit 2026-11-07 X3 / X8). The lead pipeline wrote accounts, contacts and
`lead_candidates` as separate calls with no transaction and no uniqueness for its own leads
(`lead_type = 'lead_pipeline'`). Adds a unique index (one pipeline lead per workspace and
account) and `lead_pipeline_persist_lead(...)`, which writes the account (by domain, then a
same-named account with no or the same domain), contact (by LinkedIn URL) and lead in ONE
transaction. Service role only.

**HELD — NOT APPLIED, not approved for any hosted project.** The application already writes
idempotently without it (`leadPipeline/persistRows.ts`); the RPC path is used only with
`LEAD_PIPELINE_PERSIST_TX=enabled` after this is applied. **It refuses to apply** (and
changes nothing) while any workspace already holds two pipeline leads for one account: it
never deletes or merges data. Before applying on a hosted project, run
`scripts/test-project/lead-pipeline-one-lead-preflight.sql` (read-only); it must start with
`OK 0 duplicate pairs`, or each listed pair needs an owner decision first. Rollback:
`rollback/20261108120000_lead_pipeline_one_lead_per_company.down.sql`. Replayed against real
Postgres (PGlite) in `tests/infra/leadPipelineOneLeadPerCompany.test.ts`.

## `20261113120000_workforce_v2_security.sql`

Workforce V2 security. Makes `signal_events`, `signal_event_evidence`,
`monitoring_subjects` and `approvals` read-only for browser roles: drops the
member INSERT/UPDATE/DELETE policies (and the FOR ALL
`approvals_workspace_member_access`), revokes those grants from `anon` and
`authenticated`, and keeps a member SELECT policy. Every legitimate writer is
server-side with the service role (`lisa_record_signal`, scanners,
`approve-and-continue`, `run-agent`, `toolRegistry`); the browser only reads.

**Not applied anywhere.** Proven in the DB contract lane
(`workforceV2Security.contract.test.ts`, plus a mutation proof that omits it).
Before applying to TEST: confirm no client build writes these tables directly
(`grep -rn "from('approvals')\|from('signal_events')" src` showed reads only on
2026-11-11). Rollback: `rollback/20261113120000_workforce_v2_security.down.sql`.

## `20261114120000_lead_model_calls_view_lockdown.sql`

The model-spend view `public.lead_model_calls` is owned by `postgres` without
`security_invoker` and is granted to `anon` / `authenticated`, so it bypassed the
base table's RLS: anyone with the publishable key could read every workspace's
model-call rows and UPDATE / DELETE them through the auto-updatable view, which
erases the ledger the spend ceiling sums. Found read-only on TEST 2026-11-11.
Production carries the same migration and was **not** checked or changed. The fix
sets `security_invoker = true` and revokes browser roles (every reader is service
role). Applied together with `20261113120000` by
`scripts/test-project/install-workforce-v2-security.sh`. Proven by
`leadModelCallsView.contract.test.ts` and its mutation proof. Rollback:
`rollback/20261114120000_lead_model_calls_view_lockdown.down.sql`.

## `20261122120000_company_brain_provenance.sql`

Company Brain V2 · B2.2: provenance on every profile revision.
- **New columns** on `company_brain_revisions`: `source_kind`, `source_ref` and `reason`.
- **Updated trigger:** the revision trigger reads three transaction-local settings.
- **New wrapper:** `company_brain_provenanced_write`, for the service role only. It validates the claim against the database (the research run is completed and belongs to the same workspace; the memory item is confirmed and active), then calls `company_brain_authorized_write` unchanged.

**Depends on** `20261110120000_company_brain_memory.sql`. It is additive. **Not approved for any hosted project.** Handlers fall back to `company_brain_authorized_write` where it is absent, and those revisions read as "unrecorded".

Rollback: `rollback/20261122120000_company_brain_provenance.down.sql`. It restores the V1 trigger and drops the wrapper and the three columns. It was checked on a disposable database: apply, roll back, re-apply, re-apply again.

## `20261122130000_company_brain_memory_activation.sql`

Company Brain V2 · B2.3: agents may propose **decisions**. A proposal's `kind` may now be `decision`. A decision proposal must carry `value.outcome`, and it can apply to the whole workspace only in the standing categories: strategy, ICP change, brand, exclusion and correction. `company_brain_proposal_submit` validates this; the rest of its body is V1 unchanged. Approval still goes through `company_brain_proposal_review`: an editor, checked inside the transaction, with idempotency. Nothing an agent proposes becomes memory without a person's approval.

**Depends on** `20261110120000`. It is additive. **Not approved for any hosted project.**

Rollback: `rollback/20261122130000_company_brain_memory_activation.down.sql`. It withdraws any pending decision proposals and restores the V1 function. Reviewed decision proposals stay on record, because the restored check is `NOT VALID`.

## `20261213120000_pipeline_store_commercial_assessments.sql`

M-1 (architecture rev 3 §7): safe shared account storage and the commercial-assessment primitives.

- **`pipeline_versions`** on `accounts` and `lead_candidates`: per-key change counters for
  `raw.agentory_pipeline`, maintained only by the trigger `pipeline_versions_bump` (a writer cannot
  set them; a legacy full-`raw` write is still counted).
- **`pipeline_field_owners`**: which writer owns each `agentory_pipeline` key and each whitelisted
  column. Seeded by the migration; read-only to the service role; mirrored by
  `PIPELINE_KEY_OWNERS` / `PIPELINE_COLUMN_OWNERS` in `_shared/pipelineStore.ts` (a contract test
  pins that the two are identical).
- **`pipeline_patch(..., p_owner, ...)`**, service role only: refuses any key or column `p_owner`
  does not own (42501), and never coerces a non-object `raw` / `agentory_pipeline`
  (`raw_not_object` / `pipeline_not_object`). The version trigger keeps `agentory_pipeline` when an UPDATE replaces `raw` with an object lacking it (legacy rebuilds). Guarded install: `scripts/test-env/brain-test m1` (report §11.3). Production prerequisites: `docs/integration/PRODUCTION_PREREQUISITES.md`. Sets or deletes named `agentory_pipeline` keys (and
  whitelisted columns: accounts `location`, `industry`, `domain_if_null`; leads `status`, `reason`)
  under the row lock, computed from the locked row. Optional per-key expected versions and expected
  column values; on a mismatch nothing is written. Workspace-scoped. Used by
  `_shared/pipelineStore.ts`, and by `leadPipeline/persistRows.ts` only with
  `LEAD_PIPELINE_ATOMIC_WRITES=enabled`.
- **`commercial_assessments`**: derived, versioned intelligence per (workspace, account,
  context_hash). Members read; nobody writes from the browser. Model spend is NOT stored here: each
  attempt is a `lead_execution_calls` model_call row (stage `commercial_assessment`), so
  `lead_model_calls` and `MODEL_SPEND_CEILING_USD` see it.
- **`commercial_assessment_claim / _record_response / _fail_call / _complete`**, service role only:
  single flight with a lease; at most `max_attempts` (default 2) per context; budget line and
  workspace ceiling checked under a per-workspace advisory lock; a stored provider answer is adopted
  after a crash (no second model call by Agentory); an unanswered crashed attempt is recorded at its
  reserved upper bound and corrected if the answer arrives late. Provider-side exactly-once billing
  is NOT claimed (no provider idempotency for completions). Every RPC takes `p_workspace_id`.

**HELD — NOT APPLIED, not approved for any hosted project.** Additive: no existing row's data
changes. Before applying on Brain TEST, run the read-only preflight in
`docs/integration/M0_FOUNDATION_REPORT.md` (§10.8: exact apply, verification and rollback commands). Rollback:
`rollback/20261213120000_pipeline_store_commercial_assessments.down.sql` — keeps every account's
data and the spend ledger rows; run it only after code that calls these functions is rolled back.
Proven in the database-contract lane (`tests/db-contract/pipelineStoreConcurrency.contract.test.ts`):
apply, roll back, re-apply.

## `20261224120000_brain_decision_events.sql`

Company Brain strategic intelligence P5 (`docs/plans/company-brain/STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` §4, §5d): an append-only store of people's accept/reject decisions, with the features they saw, for approval-gated learning.

- **`brain_decision_events`**: members read their own workspace (RLS); no client write grant; never updated.
- **`brain_decision_record(...)`**, service role only: re-checks session, membership and role ('edit') in the writing transaction (`company_brain_memory_authorize`). It is idempotent per (workspace, key). `features` is an allow-list: unknown keys and wrong types are dropped, text is capped.
- **`brain_decision_events_prune(interval)`**, service role only: default 365 days, and it refuses anything under 130.

**Depends on** `20261110120000` (`company_brain_memory_authorize`). It is additive. **Not approved for any hosted project.** Learned patterns become proposals through the existing `company_brain_proposal_submit` and are served only after a person approves them.

Rollback: `rollback/20261224120000_brain_decision_events.down.sql`. It drops the three objects; proposals already submitted stay.

## `20261225120000_brain_decision_feedback.sql`

Company Brain strategic intelligence F1 (`docs/plans/company-brain/STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` §5f): optional reasons and notes on decisions, so learning can tell a STATED reason from an inferred pattern.

- **`brain_decision_feedback`**: append-only; members read their own workspace (RLS); no client write grant. `reasons` is a closed list (at most 4). `note` is at most 280 characters. A composite foreign key keeps every row in the same workspace as its decision, and rows are removed with their decision (so the prune covers both).
- **`brain_decision_feedback_record(...)`**, service role only: re-checks session, membership and role ('edit') in the writing transaction. Every decision id must be in the workspace (all or nothing, at most 20). Each reason must fit the decision's outcome. Notes with emails or phone numbers are refused. Idempotent per (workspace, key).
- Adds the unique index `brain_decision_events_ws_id (workspace_id, id)` that the foreign key needs.

**Depends on** `20261224120000_brain_decision_events.sql`. **Apply both together** when TEST gets decision learning, so TEST never collects reason-less decisions only. Without this file, learning still runs (feedback is treated as absent and the Learning tab says reasons are not enabled). **Not approved for any hosted project.**

Rollback: `rollback/20261225120000_brain_decision_feedback.down.sql`. It drops the table, the writer and the index; decision events and proposals stay.

## `20261229120000_content_approval_integrity.sql`

Phase A of the LYRA/Content work (`docs/plans/content/PHASE_A_REPORT.md`): who may write content, what exactly was approved, and by whom.

- **Roles:** owner, admin and editor insert, edit and delete `content_item`; every member reads. Reviewed content cannot be deleted, only archived.
- **`content_approval`**: append-only review record (version, reviewer, role, findings, accepted warnings, note), and a `withdrawn` row when an approval ends. Members read their own workspace; nobody writes it directly, the service role included.
- **`approve_content_version(...)`**, service role only: the only way to `status = 'approved'`. It reads the reviewer's role, the version and `updated_at` again under a lock, and refuses blocking findings and unaccepted warnings.
- **`content_item_guard`**: changing the text, structure or image of approved content returns it to draft. Browsers cannot change server-owned columns or metadata keys. A draft's signal must be in its own workspace.
- Version rows are written only by the trigger and must match the draft's workspace. Client inserts on versions and assets are removed.

**Existing data:** no row is rewritten. Content approved before this file stays `approved` with no review record; its next text change returns it to draft.

**Depends on** `20260911150000_content_version_empty_draft.sql`. **Order:** this file, then the edge functions (`content-review` is new), then the frontend. The old frontend's Approve button is refused after this file is applied. **HELD — NOT APPLIED, not approved for any hosted project.**

Rollback: `rollback/20261229120000_content_approval_integrity.down.sql`. It restores the earlier policies and functions and KEEPS the review record.

## `20261230120000_alexandria_purchases.sql`

Alexandria roadmap step 3 (`docs/architecture/alexandria/`): purchase rules on the existing `provider_usage_ledger`. No second ledger.

- **`provider_monthly_limits`**: credits per workspace and calendar month. No row means zero. Members read; only an operator with SQL access writes.
- **`provider_purchase_reserve / _finish / _recover / _resolve / _purge`**, service role only: exact monthly limit under one lock per workspace; the same question is bought once per workspace while its answer is kept; an unclear charge stays held until it is recovered or settled by an owner or admin; unconfirmed licences are refused for customers; answers are deleted on their date.
- `provider_usage_reserve / _finish` are unchanged, and cannot write an Alexandria row.

**Depends on** `20261027120000_provider_connections.sql`. The file has no `begin`/`commit`: apply it with `psql -1`. Without it, a purchase attempt fails before anything is sent. **HELD — NOT APPLIED, not approved for any hosted project.** Proven by `tests/db-contract/alexandriaPurchases.contract.test.ts`.

Rollback: `rollback/20261230120000_alexandria_purchases.down.sql` (it has its own transaction). It refuses while any Alexandria purchase is recorded; switch the integration off instead.

## `20270101120000_research_evidence.sql`

The evidence store of the shared research engine (`functions/_shared/research/evidence.ts`): one table, `research_evidence`. One statement per row, with its source, licence, proof and expiry.

- **`research_evidence_read / _write / _dispute / _purge`**, service role only. Members read their own workspace's current rows; the questions that were asked, rows with unconfirmed terms and the record of a dispute are not readable for them.
- The database itself refuses a provider's statement marked "verified", an unconfirmed licence for a customer, and keeping anything longer than a year.
- A disputed statement stays disputed when it is fetched again. No row of any other table is written.

**Depends on** the baseline only. The file has no `begin`/`commit`: apply it with `psql -1`. Without it, shared research cannot read or store anything and stops before a request. **HELD — NOT APPLIED, not approved for any hosted project.** Proven by `tests/db-contract/researchEvidence.contract.test.ts`.

Rollback: `rollback/20270101120000_research_evidence.down.sql`, also with `psql -1`. It deletes the stored evidence only. Switch `SHARED_RESEARCH_ENABLED` off first.

## `20270102120000_research_spending.sql`

Dollars and one purchase per question for shared research (`functions/_shared/research/purchases.ts`). Two tables: `research_spend_limits` (the workspace's monthly ceiling in dollars) and `research_purchases` (what each request held and cost).

- **`research_purchase_reserve / _settle`**: under one lock per workspace, holds the highest price and one customer credit before a request leaves. The credit's key is `search:<question>:n<size>:<attempt>`, so a news search that LISA bought is the same question here, and the reverse.
- **No row in `research_spend_limits` means zero.** Nothing in the product writes it: an operator sets it for one workspace. `SHARED_RESEARCH_MAX_USD_PER_MONTH` applies as well, and the lower one counts.
- **`research_alexandria_reserve`**: Alexandria's own rules, unchanged, with its credits counted in the same month in dollars.
- **Crashes:** a reservation older than 15 minutes is an unclear charge, not a free one. It stays held and blocks its question until an owner or admin enters what it cost (`research_purchase_resolve`; the database checks the role).
- `research_evidence` also accepts the claim `customer_type`.
- A unique index on numbered search attempts. It cannot be built where one attempt number was stored twice: check first.

**Depends on** `20261230120000_alexandria_purchases` and `20270101120000_research_evidence`. Apply it with `psql -1`. Without it, shared research refuses every paid request. **HELD — NOT APPLIED, not approved for any hosted project.** Proven by `tests/db-contract/researchSpending.contract.test.ts` and `sharedResearch.contract.test.ts`.

Rollback: `rollback/20270102120000_research_spending.down.sql`, also with `psql -1`. It refuses while a purchase is open or unclear. Switch `SHARED_RESEARCH_ENABLED` off first.
