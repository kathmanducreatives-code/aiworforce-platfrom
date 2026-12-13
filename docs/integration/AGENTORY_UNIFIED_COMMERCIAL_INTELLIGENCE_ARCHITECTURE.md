# Agentory — Unified Commercial Intelligence Architecture (revision 3)

**Status:** design proposal. The direction is approved. **Implementation is not
approved.** No code, merge, deployment, migration, secret change, paid call or
production access is part of this document.

**Owner of the shared contract:** Company Brain session.

**Revision history**

| Rev | Date | Commit | Content |
|---|---|---|---|
| 1 | 2026-12-12 | `82efe5f6` | First proposal |
| 2 | 2026-12-12 | `bf8fa9d3` | Owner decisions Q-B1–Q-B3 and eight refinements |
| 3 | 2026-12-13 | this commit | ATLAS review and both filtering audits (`01cefb30`) incorporated, plus the owner's seven revision-3 decisions. The ORION review (Q-O1–Q-O3) is **still pending**; §19 lists what changes when it arrives. |

**Companion documents (same branch)**

- `AGENTORY_UNIFIED_ARCHITECTURE_ATLAS_REVIEW.md`, cited below as **[AR §n]**
- `AGENTORY_FILTERING_ARCHITECTURE_FULL_AUDIT.md`, cited as **[FA §n]**
- `AGENTORY_CURRENT_FILTERING_ARCHITECTURE_VERIFICATION.md`, cited as **[VR §n]**

---

## 0. Summary

**The problem.** Preferred ICP characteristics are applied as rejection rules
at five or six independent points: the provider query, LISA's assessment, the
LISA → ATLAS handoff, the verification planner, shared eligibility, and an
ORION prompt line. No model can recommend a company outside the profile, flag a
strategic exception, or reconsider a rejection [FA §1].

**What revision 3 settles**

1. **Strength is declared per attribute.** Preferred is the default, including
   geography. Mandatory only by a person's declaration or a recorded
   restriction. Explicit exclusions stay hard. There are no tolerance bands:
   the audit's ±25% suggestion [FA §13.7] is not adopted, per the owner.
2. **Safe shared storage comes first.** Today's account writers can lose
   updates [AR §4.1]. Revision 3 specifies:
   - one atomic, per-key, version-checked writer, implemented as a database
     function;
   - a dedicated `commercial_assessments` table with single-flight leases.

   Both require a migration, which is documented here and needs separate
   approval.
3. **Preferred evidence can be researched, never auto-bought.** The model may
   propose optional evidence purchases with a reason, the expected evidence and
   a server-computed cost. They appear as their own line on the approval card.
4. **The commercial assessment has its own budget:**
   - a per-plan line inside the plan hash;
   - an owner-set workspace ceiling;
   - the global model ceiling;
   - reservations, reuse, partial completion and failure rules.
5. **The MVP targets what Brain TEST actually runs.** That is pilot-chat,
   lisa-monitor, lead-pipeline and daily-brief. run-agent and the other legacy
   functions are not deployed there [AR §0]. Legacy consolidation is not a
   prerequisite. A **semantics guard** stops the new behaviour from running on
   any path that doesn't support it. Production stays out of scope until a
   separately approved read-only reachability check.
6. **Ranking changes ship only together with the shared evaluator and its
   frontend consumers.** Evidence completeness stays separate from commercial
   attractiveness.
7. **Acceptance:** dfc8e463 is re-baselined exactly as ATLAS recommends.
   Mandatory-constraint, workspace-isolation, evidence-integrity and spending
   safeguards are kept verbatim.

---

## 1. Decisions recorded

| ID | Decision (owner) | Where applied |
|---|---|---|
| Q-B1 | ICP preferred by default. Explicitly approved mandatory historical policies preserved. One-time confirmation for ambiguous records. **Northwind's 10–200 is preferred.** | §4.4, §5 |
| Q-B2 | Geography preferred by default. Mandatory only on explicit requirement or a genuine operational, legal or commercial territory restriction. | §4.2 |
| Q-B3 | The planner proposes the budget allocation; the user edits and approves; code enforces caps. | §9.3, §10 |
| R3-1 | Safe shared account storage is a prerequisite. A migration or RPC is acceptable if documented. | §7 |
| R3-2 | Preferred criteria may justify optional, approved evidence purchases. | §9 |
| R3-3 | Separate, explicit commercial-assessment model budget. | §8.5 |
| R3-4 | MVP is not gated on legacy consolidation. Legacy paths are guarded. Production is verified before retirement or rollout. | §12 |
| R3-5 | No isolated change to `DEFAULT_WEIGHTS` or `fit_score`. Coordinated with the evaluator and the frontend. | §11 |
| R3-6 | Use ATLAS's dfc8e463 recommendations. Safeguards preserved. Size scenarios re-baselined by strength. | §14.1 |
| R3-7 | Concrete MVP, dependencies, ownership, acceptance gates and rollback. | §15–§17 |

---

## 2. Inputs and environment facts (verified by ATLAS on Brain TEST, read-only)

**Brain TEST (`jekgwafobrzamoupehnn`) [AR §0, VR §3b]**

- **11 functions are deployed:**
  - company-brain-memory, daily-brief, generate-company-brain-draft;
  - **lead-pipeline**, **lisa-monitor**, **pilot-chat** (a0307abc);
  - provider-connections, run-monitoring-scan, run-radar-scan (both stale, cc292449);
  - setup-company-brain, workforce-dashboard.
- **Not deployed:** run-agent, orchestrate, enqueue-lead-mission,
  continue-workflow, approve-and-continue, provider-discovery.
- **Empty:** `tasks` and `lead_mission_queue` have 0 rows.
- **Northwind:**
  - only **LeadOcean** is connected; there's no Apify connection and no
    `APIFY_API_TOKEN`, so Apify steps return `409 apify_not_connected`;
  - `LEAD_PIPELINE_COMPANY_SEARCH` is unset;
  - the `discovery_evidence_cache` table does not exist;
  - 10 accounts, each with `raw.agentory_pipeline` (13 keys, no `company_facts` yet);
  - 17–18 `signal_events`, all `lisa-v2.1`, none linked to an account
    (`account_id` null) and none with a V2.2 assessment.
- **Flags:**
  - `AGENTORY_DELEGATION_ENABLED=false`;
  - `AGENTORY_MISSION_CONTRACT_V4=enabled`;
  - ORION evidence and executive context on (executive scoped to a workspace);
  - `LISA_FIXTURE_MODE=true`;
  - `MODEL_SPEND_*` set.
- **Migrations are not CLI-tracked there,** so the applied schema is unverified [VR §3b].

**Production (`ohsdatpvfdjdemstoiuj`) [VR §3d]**

- Runs the **legacy chain**: orchestrate, enqueue-lead-mission, run-lead-action,
  resume-stalled-leads, run-monitoring-scan with a 15-minute cron, run-radar-scan
  and run-agent.
- There is no lead-pipeline, lisa-monitor, provider-connections or Contract v4.
- Legacy compound sourcing (`compoundSourcingPipeline.ts:538`) is reachable
  there. This session **does not access production**. The owner's instruction
  stands.

**Cross-session status**

- ATLAS has answered Q-A1–Q-A5 [AR §1] and published both audits.
- The ORION questions are **pending**.

---

## 3. Defect map (consolidated from this session's trace, [FA] and [AR])

| # | Defect | Location | On Brain TEST |
|---|---|---|---|
| D1 | Any stored size is treated as enforced policy | `leadPipeline/brainContext.ts:86`; `pilot-chat/index.ts:415` (a0307abc `:414`) | Yes |
| D2 | Brain policy size → hard criterion | `missionContract/brain.ts:159-167` → `compile.ts:40`; `missionCriteria.ts:1630` | Yes |
| D3 | Hard criteria become provider filters; unknown-size companies probably dropped at the provider [FA §12.11] | `discoveryProviders/requirements.ts:174-181` | Yes |
| D4 | LISA turns size or geography into `not_a_prospect` and forces opportunity to `none` | `lisa/assessment.ts:124-182` | Yes (no V2.2 rows yet) |
| D5 | LISA reads the Brain without necessity | `lisa/pipeline.ts:165-166`; `monitoringPlan.ts:268-272` | Yes |
| D6 | Weekly summary drops `not_a_prospect`, while ORION ignores `prospect_status` [FA §12.5] | `lisa/weekly.ts:206` | Yes |
| D7 | Handoff refuses `icp_mismatch`. Its exclusion check runs with `scope = null` and reads only `nv.industry` [FA §12.8] | `signalHandoff.ts:113, 224`; call site in lead-pipeline | Yes |
| D8 | ORION prompt rule | `orionExecutiveContext.ts:250` (a0307abc `:193`) | Yes |
| D9 | ORION facts repeat the verdict; `CLOSED_LEAD` hides machine and user rejections alike | `orionWorkspaceFacts.ts:126`; `executiveBriefContext.ts:74, 414` | Yes |
| D10 | Verification buys evidence **only for hard criteria**, so preferred dimensions would never be researched | `verifyExisting.ts:109-116, 187-188` *(baseline)* | Yes |
| D11 | Provider-reported contradictions end as `rejected`, which is a claim, not a proven fact [AR §3.2] | `leadPipeline/pipeline.ts:276-281` | Yes |
| D12 | A duplicate from a prior walk is counted as `ineligible` | `pipeline.ts:332, 459` | Yes |
| D13 | Ineligible discovery results are not persisted, so they can't be recovered | `leadPipeline/service.ts:641` [FA §12.7] | Yes |
| D14 | Four exclusion evaluators with different inputs [VR §8.5] | `signalHandoff.exclusionMatch`, `atlasExclusionScreen.ts`, eligibility exclusions, LISA (none) | Yes |
| D15 | Fixed commercial scoring: `ranking.ts:42-49` → `projection.ts:77` `fit_score` → UI sort | `ranking.ts`, `projection.ts`, `src/pages/DeepSearch.tsx:358-360`, `contentStudioModel.ts:384` | Yes |
| D16 | Account and lead JSON writers can lose updates (§7.1) | `persistRows.ts:89-103, 241-266` and others | Yes (lead-pipeline) |
| L1 | Legacy engine makes every Brain field hard | `companyBrainEffectivePolicy.ts` → `run-agent` | **No** (production only) |
| L2 | Legacy search window intersects with the Brain window | `icpDiscoveryConstraints.ts:259-283` | **No** |
| L3 | Opportunity label capped by target proofs | `opportunityLabel.ts:83` | **No** |
| L4 | `memoryWriter` replaces `raw` on name conflict | `memoryWriter.ts:469-484, 860-876, 1070-1087` | **No** |
| L5 | Radar scorer, `leadScoreBreakdown`, `filterByIcp` | see [AR §5] | Dead or unused on TEST |

---

## 4. Shared criteria contract (Company Brain)

*Unchanged in substance from revision 2. Restated compactly.*

### 4.1 Representation

The change extends the existing models. There is no parallel schema.

| Strength | `missionCriteria` | Mission contract |
|---|---|---|
| mandatory | `kind:"hard"` | `necessity:"required"` |
| preferred | `kind:"target"` | `necessity:"preferred"` |
| excluded | `kind:"hard"`, `dimension:"exclusion"` | exclusion |

There is an additive, optional origin field on both models. When it is absent,
criteria are read as today:

```ts
origin: {
  source: CriterionSource,
  scope?: "workspace_standing" | "request" | "task_temporary",
  strength_basis?: "user_declared" | "approved_memory" | "approved_artifact"
                 | "ambiguous_legacy" | "default_preferred" | "inferred_confirmed",
  restriction_basis?: "operational" | "legal" | "commercial_territory" | "user_requirement",
}
```

`company_brain_policy` now means "a mandatory Brain attribute a person declared
or approved". Every other Brain attribute is `company_brain_preference`.

### 4.2 Company Brain schema

It is additive JSON in `company_brain.profile`, with no table change:

```jsonc
"target_customer": { …existing…,
  "strength": {
    "company_size": { "level": "preferred", "basis": "user_declared", "set_by": "…", "set_at": "…" },
    "geography":    { "level": "mandatory", "basis": "user_declared", "restriction_basis": "legal",
                      "note": "licensed only in the US", "set_by": "…", "set_at": "…" } } }
```

- **Default.** An absent entry means preferred, for every attribute including
  geography (Q-B2).
- **Mandatory geography** requires a `restriction_basis`, which is shown
  wherever the rule is enforced.
- **Who can set mandatory.** Only a person, through the authorized Brain
  writer. AI drafts never write `strength`. `must_have` is auto-filled by
  `draftQuality.ts:322` and stays model context only, as do `nice_to_have` and
  `qualification_rules.*` [FA §1.7].
- **Both normalizers** default the field identically.

### 4.3 Natural language

- **Request-stated values are mandatory for that request.** "Prefer / ideally"
  makes them preferred.
- **Standing restrictions are proposed, never applied.** Statements like "we
  can only sell in the EU" become a proposed Brain change that a person
  confirms.
- **RequestV1** gets an optional `requirement.strength` (phase 3). The hedge
  regexes stay as the fallback.

### 4.4 Ambiguous records and Northwind

- **Ambiguous record:** a stored range enforced by D1 with no recorded
  approval. It is enforced as today (`ambiguous_legacy`) until the owner
  answers a one-time card.
- **Northwind:** `company_size` = preferred, recorded as a `user_declared`
  owner decision during the approved rollout, through the authorized writer.

---

## 5. Historical approvals

Approvals mean what they meant, authorize nothing more, and are reconsidered
only by creating new drafts.

- **Frozen artifacts:**
  - v4 contracts (`missionContract/authority.ts:18`);
  - LISA plans (new `PLAN_INSTRUCTIONS_VERSION`);
  - verify and strategy plans (plan hash).

  On Brain TEST there are no v1/v3 run-agent tasks (`tasks` = 0 rows), so the
  freeze-as-data translator (§12.3) is production-only.
- **Reconsider** (monitoring plans in the MVP; discovery plans later) creates a
  new draft. It shows a diff (strength changes, new approaches, volume, caps)
  and needs a new approval and a new plan hash. Old caps and spend are never
  inherited. The old artifact is untouched until the person acts.

---

## 6. Assessment dimensions, actionability and recoverability

### 6.1 Five independent dimensions per account

```ts
interface CompanyAssessmentV1 {
  version: "company-assessment-1";
  account_id: string; workspace_id: string;          // key = accounts.id [AR §4.4]
  verification: { facts: Record<string, Fact>; gaps: Gap[] };            // ATLAS, deterministic
  eligibility:  { status: "eligible"|"pending"|"ineligible";            // mandatory + exclusions only
                  failed: Failed[]; pending_on: Pending[]; excluded_by?: Exclusion;
                  basis: "proven" | "provider_reported" };              // D11: provider claims never "proven"
  alignment:    { items: AlignmentItem[]; summary: { aligned: number; deviation: number; unknown: number } };
  commercial:   { assessment_id: string | null; state: "none"|"current"|"stale"|"failed"|"not_assessed_budget" };
  user_decision:{ state: "none"|"pursue"|"rejected"|"snoozed"; reason?: string; by?: string; at?: string;
                  scope: "company"|"lead"|"signal" };
}
interface Fact { value: unknown; status: "proven"|"plausible"|"provider_reported"|"unknown"|"contested";
                 evidence_ids: string[]; observed_at: string | null }       // evidence ids added (AR §4.5)
```

**Corrections from the review:**

- **Duplicates are reuse, not eligibility (D12).** A company already seen links
  to its existing account and assessment.
- **A provider claim never makes a company ineligible (D11).** It sets
  `eligibility.status = "pending"` with `basis: "provider_reported"`. The spend
  suppression stays, but the company isn't "rejected".

### 6.2 Actionability and visibility

```
actionable = eligibility.status ≠ "ineligible" (with basis "proven")
             AND no excluded_by
             AND user_decision.state ≠ "rejected"
```

| | Actionable | Not actionable |
|---|---|---|
| Recommendations, queues, outreach | yes | **never** |
| Commercial assessment | on triggers (§8.4) | **never** |
| Paid research | only as an approved proposal | **never** (except a re-check after the rule changes) |
| Visible | default views | recoverable "Not eligible / excluded / you rejected" view, *with the reason class kept separate* |
| Evidence | kept | **kept** (facts, sources and LISA intelligence stay available as market context) |

**Recoverability fixes**

- **D13:** discovery stores a compact **filtered-result record** for each
  ineligible company: identity, the failed criterion id, evidence ids, run id,
  date. It goes in the run's existing summary row, not as a lead. That makes
  "show what was filtered and why" possible without creating leads.
- **D9:** `user_decision` is stored separately from the verification-driven
  `lead_candidates.status`. `CLOSED_LEAD` then splits into "you closed" and
  "filtered by a rule" [AR §4.5].

### 6.3 Derived views

Derived views include "Recommended", "Outside preferred profile", "Needs
evidence", "Not eligible", "You rejected". They are computed from the
dimensions, and a company appears in every view that applies.

---

## 7. Safe shared storage (prerequisite) — R3-1

### 7.1 Every writer of `accounts` and `lead_candidates` JSON

| Writer | Table | Mechanism | Risk | Deployed on TEST |
|---|---|---|---|---|
| `leadPipeline/persistRows.ts:89-103` `upsertAccount` (discovery) | accounts | find → `update({raw: {...found.raw, …}})` | Lost update in the find/update window | **yes** |
| `leadPipeline/persistRows.ts:241-266` `persistVerification` | accounts + lead_candidates | Writes `raw` from **the snapshot loaded when the run started**, for every lead | **Stale snapshot.** Overwrites anything written since, and two leads at one account write the same stale copy. | **yes** |
| Commercial assessment (proposed) | — | — | Would be lost to either writer above | n/a |
| `memoryWriter.ts:469-484, 860-876, 1070-1087` | accounts | `upsert(onConflict: workspace_id,name)` with `raw: it.raw ?? {}` | **Replaces all of `raw`** | no (production) |
| `provider-discovery/index.ts:34-42` | accounts | read → update | Lost update | no (production) |
| `leadActionExecutor.ts:192` (run-lead-action) | lead_candidates | read → `update({raw: {...base, ...patch}})` | Lost update | no (production) |
| `qualifiedLeadPersistence.ts:99-104, 156-164` | accounts / lead_candidates | Insert, plus a status update | Insert only for accounts | no (production) |
| `attachContactAccount.ts:199` | lead_candidates | Updates `contact_id` only (column) | Safe for JSON | — |
| Frontend | — | Reads only (`useLeadLibrary.ts:90-91`) | — | — |

`accounts` has `updated_at` maintained by a `BEFORE UPDATE` trigger
(`migrations-held/20260816120000_baseline_schema.sql:6571`). There is no
version column, and no writer uses compare-and-set.

**Why an application-side JSON merge isn't enough.** A
read → merge → write in the application, even per key, still loses updates
whenever two writers read the same version. A compare-and-set on `updated_at`
through PostgREST depends on exact timestamp round-tripping, and every writer
has to retry correctly. Both rely on every caller behaving. The fix has to be
atomic **in the database**.

### 7.2 Design: one atomic per-key writer, in the database (migration M-1)

**Ownership registry.** Each `agentory_pipeline` key has exactly one owning
writer.

| Key | Owner |
|---|---|
| `statuses`, `canonical_record`, `rank`, `signals`, attribution | ATLAS discovery |
| `company_facts`, `company_verification`, `qualification`, `alignment` | ATLAS verification |
| `filtered_results` (run summary, not account) | ATLAS discovery |
| `commercial_assessment_ref` | Commercial assessment service |
| `user_decision` | User action path |
| `agentory_discovery` | provider-discovery (legacy) |
| memory keys | `memoryWriter` (legacy) |

The registry lives in `_shared/accountPipelineKeys.ts`. A static test fails CI
if any module writes `accounts.raw` or `lead_candidates.raw` without going
through the writer.

**The database function.** It is a service-role-only RPC, created by migration
M-1:

```sql
-- M-1 (sketch; not applied): atomic per-key patch with an optional per-key version check.
create or replace function public.patch_pipeline_key(
  p_table text,                 -- 'accounts' | 'lead_candidates' (whitelisted)
  p_workspace uuid, p_id uuid,
  p_key text,                   -- validated against the key whitelist inside the function
  p_value jsonb,                -- the whole value for that key; null deletes the key
  p_expected_version bigint     -- null = unconditional; else must equal the key's current version
) returns table(ok boolean, new_version bigint, current_value jsonb)
language plpgsql security invoker set search_path = public as $$
declare v_raw jsonb; v_pipe jsonb; v_ver bigint;
begin
  if p_table not in ('accounts','lead_candidates') then raise exception 'table not allowed'; end if;
  if p_key not in (/* registry keys, generated from _shared/accountPipelineKeys.ts */) then
    raise exception 'key not allowed'; end if;
  -- the row lock serializes every writer of this row
  execute format('select coalesce(raw, ''{}'') from %I where id = $1 and workspace_id = $2 for update', p_table)
    into v_raw using p_id, p_workspace;
  if v_raw is null then return query select false, null::bigint, null::jsonb; return; end if;
  v_pipe := coalesce(v_raw->'agentory_pipeline', '{}');
  v_ver  := coalesce((v_pipe #>> array['_v', p_key])::bigint, 0);
  if p_expected_version is not null and p_expected_version <> v_ver then
    return query select false, v_ver, v_pipe->p_key; return;     -- caller re-reads and recomputes
  end if;
  v_pipe := case when p_value is null then v_pipe - p_key else jsonb_set(v_pipe, array[p_key], p_value, true) end;
  v_pipe := jsonb_set(v_pipe || jsonb_build_object('_v', coalesce(v_pipe->'_v', '{}')),
                      array['_v', p_key], to_jsonb(v_ver + 1), true);
  -- only raw.agentory_pipeline is replaced, and only the named key (and its version) differs
  execute format('update %I set raw = jsonb_set(coalesce(raw, ''{}''), ''{agentory_pipeline}'', $3, true) where id = $1 and workspace_id = $2', p_table)
    using p_id, p_workspace, v_pipe;
  return query select true, v_ver + 1, p_value;
end $$;
revoke all on function public.patch_pipeline_key from public, anon, authenticated;
grant execute on function public.patch_pipeline_key to service_role;
```

The exact SQL will be written and reviewed at implementation. The sketch fixes
the **semantics**:

- the row lock serializes writers;
- only the named key changes;
- there is an optional per-key version check;
- the function checks the workspace;
- it is service-role only;
- it whitelists tables and keys.

**TypeScript writer (`_shared/pipelineStore.ts`)**

- **API:** `patchKey(table, ws, id, key, value, {expectedVersion?})` returns
  `{ok, version, current}`.
- **Where the version check is used:** verification and assessment writes pass
  the version they read. When the check fails, the writer **re-reads and
  recomputes**: it doesn't blindly merge. Verification's facts are recomputed
  only if its own key changed underneath, which is rare.
- **Who uses it:** `upsertAccount`, `persistVerification` (which stops writing
  from the run snapshot), the assessment service and the user-decision action.
  The legacy writers are converted before any production rollout (§12).
- **Account creation** uses the existing domain-then-name rule. It becomes an
  `insert … on conflict do nothing returning id` followed by a re-select, so
  two discoveries can't create duplicate accounts. Whether a unique index on
  `(workspace_id, domain)` exists on Brain TEST is unverified; adding one
  would be part of M-1 after a read-only duplicate check.

### 7.3 Assessments in their own table (migration M-1)

Assessments do not live in `accounts.raw`. A table gives true single-flight
and history without JSON compare-and-set [AR §4.1, alternative]:

```sql
-- M-1 (sketch): commercial assessments, one row per (workspace, account, context_hash)
create table public.commercial_assessments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  context_hash text not null,
  status text not null check (status in ('computing','current','failed','superseded')),
  lease_until timestamptz,                 -- computing lease; expired lease may be taken over
  result jsonb,                            -- CommercialAssessmentV1 (validated)
  input_summary jsonb not null,            -- brain_slice_hash, evidence/signal fingerprints, versions
  model text, prompt_version text, schema_version text,
  cost_usd numeric(10,5) not null default 0,
  budget_ref jsonb,                        -- which approved line paid for it (§8.5)
  expires_at timestamptz,
  created_at timestamptz not null default now(), completed_at timestamptz,
  superseded_by uuid references public.commercial_assessments(id),
  unique (workspace_id, account_id, context_hash)
);
create index on public.commercial_assessments (workspace_id, account_id, created_at desc);
alter table public.commercial_assessments enable row level security;
create policy "members read" on public.commercial_assessments for select to authenticated
  using (public.has_workspace_access(auth.uid(), workspace_id));
-- writes: service role only (no insert/update policy for authenticated)
```

- **Single-flight:**
  1. `insert … (status 'computing', lease_until now()+interval) on conflict do nothing returning id`.
  2. The winner computes. Everyone else reads the row: `current` → reuse;
     `computing` with a live lease → wait briefly or show "being assessed";
     `computing` with an expired lease → take over through
     `update … where lease_until < now()`.
- **Supersede:** the new `current` row sets the previous row's `superseded_by`
  and `status = 'superseded'` in one transaction. History is the row chain.
  Only a bounded number of superseded rows per account is kept (the purge job
  is phase 3).
- **The account points to it.** The account JSON gets
  `commercial_assessment_ref = {id, context_hash, state}` through
  `patch_pipeline_key`, for cheap reads. The table is the authority.
- **Signals link through `account_id`.** A LISA promotion must resolve or
  create the account first [AR §4.4].

### 7.4 Proposed concurrency acceptance tests

These run offline against a real local Postgres with M-1 applied. Each runs
writers in parallel with controlled interleaving (advisory locks or barriers)
and asserts the final state.

| ID | Scenario | Expected |
|---|---|---|
| CC1 | ATLAS verification writes `company_facts` while ORION's assessment writes `commercial_assessment_ref`, for the same account, simultaneously | Both keys present. Each key's version incremented once. No other key changed. |
| CC2 | `persistVerification` started from a snapshot taken **before** an assessment ref was written | The ref survives. Verification's write touches only its own keys. |
| CC3 | Two leads at one account verified in the same run | One `company_facts` value (the last, by version). No interleaved partial JSON. The account's other keys intact. |
| CC4 | Discovery `upsertAccount` and verification on the same account at once | Attribution and facts both present. |
| CC5 | Two discoveries create the same new company (same domain) at once | Exactly one account (insert-or-select). Both runs link to it. |
| CC6 | Two simultaneous assessment requests with an identical context hash (ATLAS after-verify + ORION on-demand) | **Exactly one model call.** One `current` row. The second caller reuses it, and its budget is not charged. |
| CC7 | An assessment request while another is `computing` with a live lease | No second call. The caller sees "being assessed" or waits, then reuses. |
| CC8 | The computing worker crashes (lease expires) | The next request takes over the lease and completes. Exactly one `current` row. The crashed attempt is recorded with any cost incurred. |
| CC9 | New evidence arrives (fingerprint changes) while an assessment for the old hash is computing | The old row completes as `current` for the old hash. The account ref is updated **only if** its expected version is still the one read. The UI shows it as `stale`, because the account's current hash differs. The next trigger creates a new row. |
| CC10 | A Brain revision changes `brain_slice_hash` | Every ref for that workspace reads as `stale` (hash mismatch). No model call is made until a trigger fires. |
| CC11 | A user rejection is written while an assessment completes | `user_decision` and the assessment ref both persist (different keys). The company becomes non-actionable, and the assessment is kept but not shown as a recommendation. |
| CC12 | A version-check conflict on `company_facts` | The writer re-reads and recomputes. It never blind-merges. The test asserts recomputation was invoked. |
| CC13 | A legacy-style full-`raw` write attempted through the static check | The CI static test fails if any module writes `raw` outside `pipelineStore`. |
| CC14 | Cross-workspace: a patch with the wrong `workspace_id` | No row changed. `ok = false`. |

---

## 8. Shared commercial assessment

**Ownership:**

- Schema, validation, storage and budget: Company Brain.
- Prompt: ORION (pending Q-O1).
- Evidence packet: ATLAS.

### 8.1 It evolves the existing reasoner

The citation-validated pattern of `gptOpportunityReasoner.ts`
(`applyReasoning`) is reused in `_shared/commercial/`:

- A new router stage, `commercial_assessment`.
- Calls are recorded in `lead_model_calls`.
- The run-agent label ceiling (L3) isn't on Brain TEST. It is replaced when the
  module is shared, and the run-agent re-export is converted with the
  production work (§12).

### 8.2 Input and output contracts

*As in revision 2 (§8.2–§8.3 there), with these changes:*

- **Key:** `account_id` (not `company_key`).
- **Facts carry `evidence_ids`.**
- **Eligibility carries `basis`.**
- **`investigation_menu` is replaced by `evidence_options`.** It lists the
  purchasable evidence capabilities enabled **for this workspace** (on TEST for
  Northwind: LeadOcean records only; Apify capabilities shown as "connect
  Apify"), with server-computed costs.
- **Output keeps:** `recommendation`, `strategic_exception`, `headline`,
  `commercial_reasons[{text, evidence_ids}]`,
  `deviation_assessment[{criterion_id, matters, why, evidence_ids}]`,
  `risks`, `open_questions`, `confidence`.
- **`suggested_investigation` is replaced by `evidence_proposals`** (§9).

**Validation (deterministic):**

1. Unknown evidence ids → the reason is dropped.
2. Numbers not in the input → the reason is dropped.
3. `deviation_assessment` covers exactly the input deviations. It never names
   mandatory criteria.
4. `strategic_exception` must be consistent with those deviations.
5. Proposals map only to enabled capabilities. The server prices them.
6. Eligibility, exclusions, decisions, workspace and spend are not in the
   output.
7. If no reason survives, `status = failed`.

### 8.3 Context hash (the reuse key)

`sha256(canonical JSON)` of:

- `brain_slice_hash`: goals, positioning, preferences and strengths, mandatory
  rules, exclusions;
- `evidence_fingerprint`: the evidence ids and `observed_at` of the facts used;
- `signal_fingerprint`;
- eligibility status, `pending_on` and `basis`;
- `user_decision.state`;
- `prompt_version`, `schema_version`, model id.

Task kind is excluded, so ORION reuses ATLAS's assessment and vice versa.

`expires_at` is the earliest validity of the cited evidence, from
`VERIFY_FRESHNESS_DAYS` (`verifyExisting.ts`) and LISA signal windows.

### 8.4 Triggers (each paid by an explicit budget line, §8.5)

| Trigger | Paid by |
|---|---|
| After an approved verification run (eligible + pending, actionable only) | The verify plan's `assessmentModelUsd` line |
| ORION shows actionable accounts that have no current assessment | ORION per-turn assessment ceiling (pending Q-O3) |
| A LISA signal is promoted (account resolved first) | The promotion's single-assessment allowance, shown on the promotion card |
| The user clicks "Reassess" | A one-off confirmation with the estimated cost |

**Never triggered by:** scans, weekly summaries, Brain edits, or evidence
arriving. Those only make assessments `stale`.

### 8.5 Separate model budget — R3-3

**Ledger.** Every assessment call is recorded in `lead_model_calls` with
`stage = commercial_assessment` and a `budget_ref`. It is never pooled with
`modelUsd`, the website business-model verification line.

**Three limits, all enforced in code:**

1. **Per plan or trigger:**
   - `assessmentModelUsd` is a separate line in the verify plan, included in
     `verifyPlanHash`;
   - the planner proposes it from the number of actionable accounts × the
     estimated cost per assessment;
   - the user edits and approves it;
   - ORION's per-turn ceiling and the promotion allowance are their own lines.
2. **Workspace aggregate:** an owner-set monthly assessment ceiling, stored in
   workspace settings. **It is not a code constant.** The suggested Northwind
   pilot value is $5 per month. An unset ceiling means "ask on each trigger".
3. **Global:** the existing `MODEL_SPEND_CEILING_USD` with
   `MODEL_SPEND_ENFORCEMENT`, which is set on TEST.

**Reservation.** Before each call (or batch), the service reserves the
estimated cost against all three limits atomically. It is a row in the same
transaction as the `computing` insert. The actual cost is settled after the
call, and any unused reservation is released.

**Reuse costs $0.** A reused assessment draws nothing from any budget.

**Concurrency.** Single-flight (§7.3) guarantees one charge per context hash,
whichever agent asked.

**Partial completion.** Accounts are processed in the queue's evidence order.
When a limit would be exceeded, processing stops. Remaining accounts get
`commercial.state = "not_assessed_budget"` and the card says "12 of 25 assessed
within your $0.20 line". Nothing else is affected.

**Failure handling:**

- **Validation failure:** recorded as `failed` with its cost. No retry in the
  same run.
- **Transport or timeout:** one retry within the reservation, then `failed`.
- **Provider over-limit:** stop the batch, mark the rest `not_assessed_budget`,
  surface the reason.
- **Failed assessments** never change eligibility or visibility.

---

## 9. Researching preferred characteristics — R3-2

**Principle.** A preferred criterion never rejects. It may still justify buying
evidence, but only through an explicit, approved proposal.

**Proposal shape** (model-proposed, server-validated):

```ts
interface EvidenceProposal {
  account_ids: string[];
  capability: "company_record" | "website_read" | "people_by_domain";   // enabled capabilities only
  question: string;                       // e.g. "Is the 1,200 figure global or the Ohio division?"
  why_material: string;                   // how the answer could change the recommendation
  expected_evidence: string;              // e.g. "declared size band and HQ from the company record"
  criterion_ids: string[];                // the preferred (or pending mandatory) criteria it informs
}
// server adds: est_cost_usd (from the price list), paid: true, provider, budget line
```

**Where proposals come from:**

- the commercial assessment's `evidence_proposals`;
- the research planner, when building a verify plan (this resolves D10: option B
  of [AR §4.3], with option A as the default when the line is removed).

**Where they appear.** They form a separate **"Optional evidence"** section on
the approval card:

- each proposal shows its question, reason, expected evidence and estimated
  cost;
- each has its own cap line, `alignmentEvidenceUsd`, in the plan hash;
- the section is unchecked by default; the user selects what to buy.

**Deterministic rules:**

1. **Never automatic.** Being visible, an `unknown` alignment, a stale
   assessment or a model proposal never authorizes spend. Only an approved plan
   line does.
2. **Kept apart from mandatory verification.** Optional-evidence spend is
   capped separately and can't be merged into the mandatory-verification line.
3. **Mandatory purchases are not suppressed.** A purchase needed for a
   mandatory dimension is never held back because of a preferred deviation
   (dfc8e463 addition (a)).
4. **Reuse first.** LISA held facts, stored verification and the evidence
   cache, where it exists. On TEST the cache table is absent.
5. **On Brain TEST for Northwind, only LeadOcean is purchasable.** Apify
   capabilities are offered as "connect Apify". That is a user action and is
   paid.

---

## 10. Discovery planning (ATLAS)

### 10.1 A model-proposed portfolio

The portfolio may include:

- core ICP;
- signal-first;
- adjacent segments;
- strategic exceptions;
- existing-company research;
- other approaches.

Each item carries a rationale and a proposed budget share (Q-B3). Relaxing one
preference at a time is one option, not a rule. There are no fixed
percentages, bands or sequences.

### 10.2 Deterministic admission

This is revision 2 §9.2 plus [AR Q-A2]:

1. Provider × signal matrix: dated-signal discovery exists **only for hiring**
   (Apify). Other signals come only from promoted LISA signals.
2. No business-model filter exists. Business model is discover-then-verify
   with its own website line.
3. Provider claims narrow the search but never decide mandatory eligibility.
4. Apify needs a **connected workspace row** (058f7cfa); the card says "connect
   Apify".
5. Allowlists: `PIPELINE_ACTORS`, `APOLLO_ACCESS_VALIDATED=false`.
6. Flags: `LEAD_PIPELINE_COMPANY_SEARCH`, `USER_SELECTED_ONLY`,
   `LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED`.
7. Run quanta: website batches of ≤100 pages, `maxItems` ≤100, Apify minimums.
8. Free sizing is **not** available on TEST (LeadOcean v2 count is unwired).
   Only rows already bought can size the plan.
9. Mandatory criteria and exclusions apply to every approach. Approved caps
   apply per approach and in total.

### 10.3 Phase

The portfolio planner (C14) is **phase 3**. On Brain TEST, Northwind can
execute only LeadOcean, so there is nothing to choose between [AR §6].

In the MVP, a preferred size stays in the LeadOcean core query as a filter.
That is safe because it is a search narrowing, not a rejection. It is
disclosed on the card as "preferred size used to focus the search". Companies
found any other way (LISA, existing accounts) are no longer rejected for it.

---

## 11. Ranking — R3-5

**MVP rule:** `DEFAULT_WEIGHTS`, `fit_score` semantics and `RANKING_VERSION`
are **not changed** in phases M0 and M1.

**Coordinated change** (phase M2, with the evaluator and the frontend, in one
release):

| Today (`ranking.ts:42-49`) | After |
|---|---|
| `role` points | **Contact ordering within an account.** Not company order. |
| Keyword and industry relevance points | **Removed from the score.** Replaced by the alignment dimension (counts, no weights). |
| Signal-type points (funding 10, hiring 10, …) | **Removed.** Commercial ordering comes from the assessment. |
| Recency, corroboration multiplier, low-confidence fraction | Kept as **`evidence_order`**: completeness and quality, explicitly *not* attractiveness. |
| `phoneAvailable` | Moves to outreach readiness. |
| `sizeSweetSpot` | Deleted (null by default, no callers). |

**`fit_score` and the frontend:**

- `RANKING_VERSION` is bumped.
- For lead-pipeline rows, `projection.ts:77` stops writing a commercial meaning
  into `lead_candidates.fit_score`. It writes the `evidence_order` value, and
  the UI labels it "Evidence completeness".
- Commercial order is read from the assessment (`recommendation`, then
  `confidence`).
- Updated in the same release: `src/pages/DeepSearch.tsx:358-360`,
  `src/lib/content/contentStudioModel.ts:384`, the lead library and the detail
  drawer.
- Rows from before the bump keep their old value with the old version label.
- There is no backfill.

**Kept apart:**

- evidence completeness (deterministic, `evidence_order`);
- ICP alignment (deterministic counts);
- commercial attractiveness (model, assessment).

They are never summed into one number.

---

## 12. Legacy paths — R3-4

### 12.1 MVP: not a prerequisite, but guarded

Legacy paths **L1–L5** don't run on Brain TEST [AR §0]. Consolidation (C12) and
retirement are **not** MVP prerequisites.

**The semantics guard** stops the new architecture from being enabled where it
isn't implemented:

- **Activation:**
  - the per-workspace allowlist `AGENTORY_BRAIN_STRENGTH_WORKSPACES` (a secret
    change at rollout, needing approval);
  - *and* the function declares support (`BRAIN_STRENGTH_SUPPORTED = true`,
    compiled into pilot-chat, lisa-monitor, lead-pipeline and daily-brief only).
- **Legacy entry points:** run-agent, orchestrate, enqueue-lead-mission,
  continue-workflow, approve-and-continue, provider-discovery, run-lead-action,
  resume-stalled-leads, run-monitoring-scan's compound path and radar.
  - Each checks `brainStrengthActive(workspace)`.
  - If it is active, the entry point **refuses** with
    `409 brain_semantics_unsupported` and a clear message. It never runs with
    a mixed interpretation.
- **On TEST** these functions are absent. The guard is code-level insurance
  against a later deploy.
- **A test pins the guard** for every legacy entry point.

### 12.2 Production (later, separate approval)

Before any production rollout or legacy retirement:

1. **An approved read-only production check:**
   - `tasks` rows created in the last 30 days, with their `execution_owner`
     (`run-agent/index.ts:8261`);
   - active `cron.job` entries;
   - recent writes to `signals`;
   - which legacy functions were invoked.
2. **Then, by result:**
   - **If no legacy mission traffic:** freeze and retire the run-agent mission
     path, the radar and `memoryWriter`'s account upsert. No C12.
   - **If there is traffic:**
     - C12 projection (legacy policy → shared criteria);
     - freeze-as-data translator (§12.3);
     - `memoryWriter` and `leadActionExecutor` converted to `pipelineStore`;
     - production gets M-1.
3. **Production never enables strength semantics** while any legacy writer
   remains unconverted.

### 12.3 Freeze-as-data (production only)

On first touch of an unstamped approved mission, the legacy projection
computes its criteria once. They are stored on the mission
(`approved_artifact`), and from then on only the shared engine evaluates them.
The translator is deleted when no unstamped active artifact remains.

---

## 13. Consumers (one interpretation each; MVP marked ●)

| Consumer | Change | Owner |
|---|---|---|
| ● Company Brain normalization, `resolveStanding`, strength UI, ambiguity card | §4 | CB |
| ● Mission contract compile (`missionCriteria`, `missionContract/brain`) | Mandatory-only `company_brain_policy`; provenance | CB |
| ● pilot-chat `brainSizeRule` (`:410-416`) | Uses `resolveStanding` | CB |
| ● LISA monitoring plans (`monitoringPlan.ts`) | Per-dimension strength; new stamp; reconsider | LISA + CB |
| ● LISA assessment (`lisa/assessment.ts`, `pipeline.ts`) | Mismatch only for mandatory criteria; opportunity never zeroed by a preference; **applies exclusions** (D14) using the shared exclusion matcher; writes verification and alignment for the resolved account | LISA |
| ● LISA weekly (`weekly.ts`) | Derived views | LISA |
| ● Handoff (`signalHandoff.ts`) | Refuses only non-actionable companies; **receives the Brain scope** (fixes `null` at the call site); exclusion reads LISA `facts.industry` (D7, D14) | ATLAS |
| ● Verification (`verifyExisting.ts`, `persistRows.ts`) | Through `pipelineStore`; alignment from held evidence; `basis` on eligibility; optional-evidence line (M2) | ATLAS |
| ● Discovery persist (`pipeline.ts`, `service.ts`) | Duplicate = reuse (D12); provider claim → pending (D11); filtered-result records (D13) | ATLAS |
| ● ORION facts and prompt (`orionWorkspaceFacts.ts`, `orionExecutiveContext.ts:250`, `executiveBriefContext.ts`) | Rule replaced; dimensions shown; `CLOSED_LEAD` split; reads assessments (M2) | ORION |
| ● Frontend (`lisaRealView.ts:70`, lead library, detail drawer, Brain drawer) | Badges, derived views, recoverable view, strength UI, reconsider (plans) | CB (UI) |
| M2 Commercial assessment (`_shared/commercial/`) | §8 | CB / ORION / ATLAS |
| M2 Ranking and `fit_score` consumers | §11 | ATLAS + CB (UI) |
| P3 RequestV1 `strength`, portfolio planner (C14), exclusion evaluator unification (one matcher for all four), dead code (`filterByIcp`, `leadScoreBreakdown`, `leadCanonicalStamp`), radar retirement | — | various |
| Production C12, translator, legacy writer conversion | §12.2 | ATLAS + CB |

---

## 14. Acceptance

### 14.1 dfc8e463 (per [AR Q-A4])

**File:** `tests/edge-functions/_shared/leadPipeline/lisaAtlasAcceptance.test.ts`.
The fixture criteria are parameterized by size strength.

| Test | Disposition |
|---|---|
| Gate (`:89`): unverified event can't start discovery; other workspace builds nothing; fixture is dry-run | **Verbatim** |
| S2 handoff (`:104`) | **Mandatory:** verbatim (refused). **Preferred:** handoff succeeds, carries `alignment: deviation` with the 40,000 fact; no plan auto-started; `requires_approval: true`. |
| S2 verification (`:118`, steps 1–2) | **Mandatory:** verbatim. **Preferred:** not rejected on size; LISA shortcut doesn't fire for size; verdict from the remaining mandatory criteria; alignment cites the LISA fact; nothing bought for size. |
| S2 step 3 (`:142`): investment and planned jobs never count as size | **Verbatim** |
| S4 (`:153`) | **Mandatory:** verbatim (pending, size gap, never verified). **Preferred (new):** not pending on size; alignment `unknown` with the same gap text; size never claimed verified; record bought only if a mandatory dimension needs it. |
| S5 (`:174`, `:198`): exclusions refuse and reject, aliases included | **Verbatim** |
| S8 steps 1 and 4 (`:210`, `:240`) | Re-baselined by strength, as S2 |
| S8 steps 2–3: relevance is context only; facility country ≠ HQ; LISA evidence alone never qualifies | **Verbatim** |
| New (a) | A preferred deviation never suppresses a purchase a mandatory dimension needs |
| New (b) | Verdict text never says "rejected" for a preferred deviation |
| New (c) | A duplicate from a prior walk is `duplicate`, never `ineligible` |

### 14.2 Safeguards kept verbatim (must stay green throughout)

- **Workspace isolation:** cross-workspace handoff, patch and assessment reads
  are refused (CC14).
- **Evidence integrity:**
  - verdicts only lower;
  - verbatim grounding;
  - identity before reuse or purchase;
  - provider claims never prove;
  - investment and planned jobs are never size;
  - facility country is never HQ.
- **Spending:**
  - plan-hash binding;
  - caps;
  - no purchase without an approved line;
  - optional evidence separate;
  - assessment budget separate.
- **Mandatory constraints and exclusions:** always hard. A model output can't
  change them.
- **Fixture and synthetic isolation:** dry-run only.

### 14.3 Scenario suite (offline, then hosted where possible)

The revision 2 U1–U18 scenarios are kept, adjusted as follows:

- U1 is Northwind 10–200 preferred.
- Assessment reuse (U10) is verified by `lead_model_calls` count = 0.
- U-new-1: an optional evidence proposal appears unchecked; nothing is bought
  unless it is selected and approved.
- U-new-2: assessment budget exhausted mid-run → `not_assessed_budget` for the
  remainder, and the card states it.
- U-new-3: a legacy entry point with strength semantics active → `409
  brain_semantics_unsupported`.
- U-new-4: the recoverable view separates "filtered by rule", "excluded" and
  "you rejected", with reasons.

---

## 15. Minimum viable scope, dependencies and ownership

### 15.1 Phases

**M0 — Foundations, no behaviour change**

| Item | Owner |
|---|---|
| Migration **M-1** (`patch_pipeline_key`, `commercial_assessments`, optional `(workspace_id, domain)` uniqueness after a duplicate check) with a down migration | CB (with ATLAS review) |
| `pipelineStore` + key registry + static check; lead-pipeline writers converted (`upsertAccount`, `persistVerification`) | ATLAS |
| Contract types (strength, provenance), normalizers, `resolveStanding` (behind the guard) | CB |
| Semantics guard in all legacy entry points | CB + ATLAS |
| Cross-engine invariant test; concurrency suite CC1–CC14 | CB + ATLAS |

**M1 — Preference semantics, zero provider and zero new model cost**

| Item | Owner |
|---|---|
| Strength UI, ambiguity card, **Northwind declaration** | CB |
| Compile changes (D1, D2) behind `AGENTORY_BRAIN_STRENGTH_WORKSPACES` | CB |
| LISA assess, weekly and plans (D4–D6, D14 for LISA); plan reconsider | LISA |
| Handoff (D7) | ATLAS |
| Discovery persist fixes (D11, D12, D13); alignment from held evidence | ATLAS |
| `user_decision` separation; recoverable view | CB (UI) + ATLAS |
| ORION prompt and facts (D8, D9) | ORION |
| dfc8e463 re-baseline | ATLAS |

**M2 — Commercial assessment, coordinated ranking, optional evidence**

| Item | Owner |
|---|---|
| `_shared/commercial/` (§8), router stage, budget lines and reservations, triggers (after verification, ORION on demand, manual) | CB (schema/budget), ORION (prompt), ATLAS (packet) |
| Ranking change and `fit_score` versioning with frontend consumers (§11) | ATLAS + CB (UI) |
| Optional-evidence proposals on the verify card (§9) | ATLAS + CB (UI) |

**Phase 3:** portfolio planner, RequestV1 strength, exclusion unification, dead
code, radar retirement, reconsider for discovery plans.

**Production:** §12.2.

**MVP = M0 + M1 + M2.**

### 15.2 Dependencies

| # | Dependency | Blocks |
|---|---|---|
| 1 | e5853e8e deployed and accepted on Brain TEST (separate approval in progress) | M1 (same pilot-chat and lisa-monitor code) |
| 2 | 058f7cfa + dfc8e463 integrated into the integration branch | M1 (verify planner, tests) |
| 3 | **Owner approval of migration M-1** (applied to Brain TEST only) | M0 |
| 4 | Read-only Brain TEST checks before M-1: applied schema (`supabase_migrations.schema_migrations` is untracked, so inspect `accounts` columns, indexes and the trigger) and duplicate `(workspace_id, domain)` accounts | M-1 content |
| 5 | Secret `AGENTORY_BRAIN_STRENGTH_WORKSPACES` = Northwind (approval at rollout) | M1 activation |
| 6 | ORION answers Q-O1–Q-O3 | M2 prompt and triggers |
| 7 | Owner-set monthly assessment ceiling for Northwind | M2 |
| 8 | Paid model calls for hosted M2 acceptance (separate approval) | M2 hosted gate |
| 9 | (Optional) Apify connection for Northwind; paid, user action | Apify-backed acceptance only |

### 15.3 Ownership summary

| Area | Owner |
|---|---|
| Criteria contract, Brain strength, `resolveStanding`, storage and budget design, migration M-1, guard, invariants, frontend | Company Brain |
| `pipelineStore` adoption in ATLAS writers, verification, discovery persistence, handoff, evidence packet, ranking, admission rules, optional-evidence planning | ATLAS |
| Commercial assessment prompt, ORION facts and prompt, ORION trigger policy | ORION |
| Assessment and plan changes, weekly views, LISA exclusions | LISA development |

---

## 16. Acceptance gates (each must pass before the next phase; first-attempt results recorded, retries never counted as passes)

**G0 — Offline, on the integration branch, for every phase**

- Full regression green:
  - edge suite;
  - frontend Deno and node suites;
  - infra and deploy-safety;
  - `deno check` on every changed function;
  - ESLint ratchet with no new findings.
- Phase-specific suites:
  - **M0:** CC1–CC14 against a local Postgres with M-1 applied and rolled back
    cleanly; the static writer check; the guard tests; the cross-engine
    invariant.
  - **M1:** dfc8e463 as §14.1; U1–U9, U12–U17; the safeguard suite (§14.2).
  - **M2:** U10, U11, U18, U-new-1, U-new-2; the budget tests (reservation,
    partial completion, failure, reuse at $0); ranking-version tests.
- Bundle diff identifies exactly the functions to deploy.

**G1 — Brain TEST after M0 (no behaviour change)**

1. M-1 applied with owner approval. Verified by read-only SQL: the function
   exists, grants are service-role only, the table and RLS are present.
2. The six LISA planning prompts and ORION S1, S2, S12 behave exactly as
   before (same routes, plans and answers class).
3. A verify **plan** (no run) for Northwind gives the same leads, steps and
   caps as before.
4. Every Northwind account still has its 13 existing keys, and no key has been
   lost after a dry-run discovery persist.

**G2 — Brain TEST after M1 (strength active for Northwind only)**

1. The Brain shows size 10–200 **preferred** (owner-declared). Other
   workspaces are unchanged.
2. In LISA fixture mode (no provider cost), an out-of-range fixture signal
   appears as "Outside preferred profile" with the fact cited. Not
   `not_a_prospect`.
3. The handoff for that signal succeeds with the deviation carried, and starts
   no plan.
4. A mandatory exclusion fixture is still refused, with the reason.
5. ORION's answer about that signal doesn't call it "not a priority" because of
   size.
6. A verify plan shows no size purchase, and states "preferred size used to
   focus the search".
7. The recoverable view separates rule-filtered, excluded and user-rejected
   companies.
8. S1, S2 and S12 make no external research or paid calls.
9. `lead_model_calls` shows no `commercial_assessment` rows (M2 not active).

**G3 — Brain TEST after M2 (requires approval of paid model calls)**

1. A verify run with an approved `assessmentModelUsd` assesses only actionable
   accounts, within the line.
2. An ORION question about an already-assessed account makes **0** new
   assessment calls.
3. An exhausted line → `not_assessed_budget` is stated.
4. Optional-evidence proposals appear unchecked, and nothing is bought unless
   approved.
5. `fit_score` is labelled "Evidence completeness" for new rows, and
   commercial order comes from assessments.

**Production gate:** not defined in this document. It requires §12.2 first.

---

## 17. Rollback

| Phase | Rollback | Data |
|---|---|---|
| M0 code | Redeploy each function's previously deployed ref (`brain-test deploy-fn --ref <sha> --confirm jekgwafobrzamoupehnn <fn>`) | `pipelineStore` writes the same keys as before, so old code reads them unchanged |
| M-1 | Down migration: drop `commercial_assessments` (advisory data only), drop `patch_pipeline_key`, drop the optional unique index. **Only after** code is rolled back to versions that don't call them. | The `_v` key versions inside `agentory_pipeline` are ignored by old code. They can stay or be stripped in one statement. |
| M1 | Remove Northwind from `AGENTORY_BRAIN_STRENGTH_WORKSPACES` (instant, no deploy). A code rollback, if needed. | The owner's strength declarations stay in the profile, ignored. Plans approved under the new stamp keep their stored criteria. |
| M2 | Disable the `commercial_assessment` stage (router) or set the assessment lines to $0. Revert the ranking version with the frontend. | Assessments remain as advisory rows. `fit_score` rows carry their version label. |

---

## 18. Model cost (estimates; measured in G3 through `lead_model_calls`)

Prices come from `_shared/modelCostModel.ts`, in USD per 1M tokens:

| Model | Input | Cached | Output |
|---|---|---|---|
| luna | 0.20 | 0.02 | 1.20 |
| terra | 2.00 | 0.20 | 12.00 |

Assumptions: about 2.5k cached system tokens, about 2.5k packet tokens and
about 0.7k output tokens per account.

| Activity | Terra | Luna |
|---|---|---|
| One assessment | ≈ $0.014 | ≈ $0.0014 |
| Verify run, 25 actionable accounts | ≈ $0.35 | ≈ $0.04 |
| Reused assessment | $0 | $0 |
| Northwind pilot month (~160 assessments) | ≈ $2.3 | ≈ $0.25 |

- **Suggested pilot ceiling:** $5 per month, set by the owner.
- **M0 and M1 add no model calls.**
- **Optional evidence purchases are provider spend, not model spend.** On TEST
  they are LeadOcean records, priced per record and approved per line.

---

## 19. Open items

1. **The ORION review (Q-O1–Q-O3) is pending.** On receipt, revision 4 will
   update:
   - §8 (prompt ownership and output schema);
   - §8.4 (ORION trigger and ceiling);
   - §15–§16 (owners and the G3 criteria).
2. **Owner approvals needed before implementation:**
   - implementation itself (M0);
   - migration M-1 on Brain TEST;
   - the read-only Brain TEST schema checks (§15.2 #4);
   - later, the secret for M1;
   - paid model calls for G3;
   - the read-only production check (§12.2).
3. **Out of scope:** production changes, Apify purchases, and LeadOcean v2.

---

## 20. Status

| | Items |
|---|---|
| **Implemented and deployed (Brain TEST, per [VR §3b])** | D1–D16 as described. pilot-chat at a0307abc; lead-pipeline, lisa-monitor, daily-brief and workforce-dashboard at 550d2e32. |
| **Implemented, not deployed** | e5853e8e, 058f7cfa, dfc8e463 |
| **Decided** | Q-B1 (incl. Northwind), Q-B2, Q-B3, R3-1 … R3-7 |
| **Designed here, not implemented** | §4–§18 |
| **Pending** | ORION review. Owner approvals in §19. |
| **Unverified** | Brain TEST applied schema (migrations untracked). Production reachability of legacy paths. Provider behaviour for unknown-size companies under a range filter. |
