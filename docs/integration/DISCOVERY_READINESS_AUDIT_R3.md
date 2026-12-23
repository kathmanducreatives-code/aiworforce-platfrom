# Real discovery readiness audit (R3, 2026-12-19)

Offline audit of the paths a real discovery would run through, read from the code at `claude/routing-correction-r3`. Nothing was executed, deployed, configured or bought for it.

**Planning success is not runtime readiness.** Every hosted acceptance so far (R1, R2) proved planning only: zero scans, zero provider calls, zero tasks. A capability is called *hosted execution-proven* below only when a hosted run of it, at a revision still deployed, is on record.

## 1. Evidence levels

| Level | Meaning |
|---|---|
| Implemented | The code path exists in the repository. |
| Locally tested | Offline tests or the Postgres + PostgREST contract lane exercise it. |
| Deployed (Brain TEST) | The function that runs it is deployed on `jekgwafobrzamoupehnn`. |
| Configured | Secrets, flags, provider keys and workspace lists let it run for Northwind. |
| Approval-gated | It cannot run without an explicit user approval in the product. |
| Hosted execution-proven | A hosted run of it at the deployed revision is on record. |

Hosted configuration was **not readable from this session**. The secret and deployment states below come from the repository's own runbooks and the last reports. Confirm them with the read-only commands in section 4 before any experiment.

## 2. Capability matrix

| Capability | Path | Implemented | Locally tested | Deployed (Brain TEST) | Configured | Approval-gated | Hosted execution-proven |
|---|---|---|---|---|---|---|---|
| **LISA market-event scan** | pilot-chat plans the draft. `lisa-monitor` `run_plan` executes it: Firecrawl search, then source reading, then extraction (`_shared/lisa/*`). | Yes | Yes. Edge suites; fixture replay (`fixtureMode.ts`). | Yes. lisa-monitor v24. | **Fixture only, as last reported.** A live scan needs `LISA_V2_ENABLED=true`, Northwind in `LISA_PROVIDER_WORKSPACES` and not in `LISA_FIXTURE_WORKSPACES`, plus a Firecrawl key. The 12-02 runbook required none of the live keys to be set. | Yes. Approve the plan, then press Run once (owner/admin/editor). Caps: `LISA_RUN_MAX_REQUESTS` (default 15), `LISA_RUN_MAX_USD` (default $1.00), the `monitoring_budgets` period ceiling. `LISA_EMERGENCY_STOP` refuses every run. | **Fixture runs only** (hosted fixture acceptance, Gate 0 of the Firecrawl pilot doc). No live Firecrawl scan is on record at v24. |
| **ATLAS company discovery** | `lead-pipeline` / `run-agent` sourcing with workspace-scoped Apify (`ATLAS_WORKSPACE_APIFY_DISCOVERY_2026-12-10.md`). | Yes | Yes. Simulator, contract lane, actor-compat script. | `lead-pipeline` is deployed at an older revision. **M0's lead-pipeline changes are not deployed and must not be until ATLAS confirms.** `run-agent` and `provider-discovery` are **not deployed** (PRODUCTION_PREREQUISITES P-2). | The workspace Apify connection is **unconfirmed**. Builds are pinned in `actorBuilds.ts` and must be re-read on purchase day (PURCHASE_DAY_CHECKLIST). | Yes. Discovery preview, then Start (the paid step). | **No.** The 100-page cheerio batch within 120 s is explicitly unproven. |
| **Identity resolution** (LISA company → account) | Mission step. It reuses existing accounts; a new identity needs ATLAS research with Apify. | Yes | Yes | Inside pilot-chat (planning) and the ATLAS paths above. | Same Apify dependency. | Yes, for new identities. | **No.** |
| **Company verification** | `lead-pipeline` `verify_plan` / `verify_run` (`verifyService.ts`), gated by `LEAD_PIPELINE_VERIFY_ENABLED` and `LEAD_PIPELINE_WORKSPACES`. | Yes | Yes. Contract lane: verification stop, ledger, credit re-arm. | lead-pipeline at an older revision; see above. | Needs the workspace Apify key and both flags. The flag state is **unconfirmed**. | Yes. Free plan, then approve a capped spend ($0.25 default allowance). | **No** at the deployed revision. |
| **Decision-maker discovery** | `run-lead-action` (`leadActionExecutor`, `decisionMaker`). | Yes | Partly. Executor unit tests. It is a legacy `raw` writer (P-2). | **Not deployed.** The mission shows it blocked with no price. `brain-test m1 --enable-flag` refuses while it is deployed. | No | Yes | **No** |
| **Contact verification** | Same function (contact enrichment). | Yes | Partly | **Not deployed** | No | Yes | **No** |
| **Commercial assessment** | Held migration `20261213120000_pipeline_store_commercial_assessments.sql` (M-1) and `_shared/commercial/assessmentStore.ts`, `pipelineStore.ts`. | **Primitives only.** Store, staleness, single-flight and budget lines. The assessor itself is M2 and is **not built**. | Yes. CC1–CC14 contract suite. | M-1 is installed on Brain TEST (reported). Atomic writes `LEAD_PIPELINE_ATOMIC_WRITES` stay **disabled**. | No | n/a | **No.** It cannot be proven until M2. |
| **ORION evaluation** | Mission resume calls `daily-brief`. ORION chat answers from the evidence digest (`orionEvidenceContext.ts`, flag `AGENTORY_ORION_EVIDENCE_CONTEXT`). | Yes | Yes | daily-brief is deployed (per earlier deploy reports; confirm). | The evidence flag is in effect for Northwind if S2 replies carry `orion_evidence`. Run the query from the R2 follow-up. | Free; no paid step. | Chat answers yes (R2 S1/S2/S12). **Mission resume evaluation over discovered companies: no.** No mission has had anything to evaluate. |

**Evidence contracts that exist and are enforced:**
- LISA: `source_url` and `event_date` on every signal, plus requested fields.
- ATLAS: verification verdicts persisted on the lead rows; `discovery-evidence-contract.md`.
- ORION: `[E#]` refs and the ranked-list contract.

**Evidence contract that is missing:** the hand-off from a LISA signal company to an ATLAS account (identity resolution) has no hosted proof that `account_id` is set only from a confirmed identity.

## 3. What is missing before real discovery

| Kind | Missing item |
|---|---|
| Providers | A Firecrawl key for LISA (`LISA_FIRECRAWL_API_KEY` or `FIRECRAWL_API_KEY`) and Northwind in `LISA_PROVIDER_WORKSPACES`. A workspace Apify connection for ATLAS, with actor builds re-read on purchase day. |
| Service deployments | `lead-pipeline` at the M0+ revision, after ATLAS readiness is confirmed. `run-lead-action` only after P-2 (legacy writers converted or retired), so people work is out of scope for the first experiment. |
| Migrations | None for a LISA-only or LISA → ATLAS verification experiment. M-1 is installed. Commercial assessment needs M2 code, not a migration. |
| Flags | `LISA_V2_ENABLED` (likely already on), `LISA_PROVIDER_WORKSPACES`, `LISA_SOURCE_READING_ENABLED` (optional), `LEAD_PIPELINE_VERIFY_ENABLED`, `LEAD_PIPELINE_WORKSPACES`. **Keep off:** `LEAD_PIPELINE_ATOMIC_WRITES`, `LISA_V2_SCHEDULE_ENABLED`. |
| Test fixtures | A frozen, labelled "expected companies" list for the target window, so evidence can be judged. A duplicate-account fixture: two signals for one company, and one company already in the workspace. |
| Budgets | A `monitoring_budgets` row for Northwind with a small period ceiling. Credits granted exactly for the run (`grant-test-credits.sql`). An Apify monthly cap on the workspace account. |
| Approvals | Each paid step is approved separately by the user in the product. A written approval per stage, because no automation approves. |

## 4. Read-only confirmation (on the Mac, before any stage)

The deployed function revisions:
```bash
scripts/test-env/brain-test deploy-status --ref <commit> pilot-chat lisa-monitor lead-pipeline daily-brief run-lead-action
```

The secret **names** only. Values are never printed.
```bash
SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets list --project-ref jekgwafobrzamoupehnn | awk -F'|' 'NR>2 {gsub(/ /,"",$1); print $1}' | grep -E '^(LISA_|FIRECRAWL|APIFY|LEAD_PIPELINE_|ATLAS_|AGENTORY_ORION)'
```

Credits, budget and grants:
```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -f scripts/test-project/brain-test/lisa-pilot-readiness.sql
```

## 5. Smallest safe staged real-data experiment (proposal; nothing approved)

Each stage needs its own approval and its own stop-and-report. There are **no retries**: a failure is reported, never re-run in the same stage.

**Stage 0: readiness, read-only.**
- Run section 4 and confirm every precondition.
- Export `SINCE`.
- Run `routing-acceptance.sql`. It must show 0 in every "nothing ran" counter.

**Stage 1: one LISA live scan, expansion only, plant-only, US manufacturing, 90 days.**
- Spend caps:
  - `LISA_RUN_MAX_REQUESTS=3`;
  - `LISA_RUN_MAX_USD=0.10`;
  - source reads ≤ 3;
  - `monitoring_budgets` period ceiling at the planned credits;
  - Firecrawl Free plan.
- Approve the saved L1 draft, then press **Run once**, one time.
- Stop conditions: any refusal; spend above the plan's estimate; any provider error; more than one `lisa_scan_runs` row.
- Evidence validation:
  - every `signal_events` row has `source_url` and `event_date` inside 90 days;
  - its facility is plant or a confirmed mixed-use site;
  - no warehouse or distribution site;
  - the industry is manufacturing;
  - a sample of 5 is checked by hand against the source page.
- Deduplication: one signal per company per event (`signal_event_transitions`). Compare it against the duplicate fixture.

**Stage 2: ATLAS verification of at most 3 companies from Stage 1.**
- Only after the ATLAS readiness confirmation and the lead-pipeline deployment. Each of those is its own approval.
- Spend caps:
  - the $0.25 verification allowance;
  - the Apify account cap;
  - at most 3 companies;
  - a 100-page cheerio batch is **not** allowed in this stage.
- Stop conditions: any `execution_failed`; any company verified without a confirmed identity; spend above the cap.
- Evidence validation: verdicts are persisted on the lead rows, with provenance; unverified facts stay labelled.

**Stage 3: ORION evaluation, free.**
- Resume the mission. ORION evaluates the 3 verified companies and recommends the requested count. The ranked-list check must say `checked=true`.

**Out of scope until separately approved:**
- decision-maker discovery and contact verification (P-2, run-lead-action);
- commercial assessment (M2);
- recurring monitoring;
- `LEAD_PIPELINE_ATOMIC_WRITES`.

**Teardown and rollback after each stage:**
1. Remove Northwind from `LISA_PROVIDER_WORKSPACES`, or set `LISA_EMERGENCY_STOP=true`.
2. Pause any plan that is still approved.
3. Leave the evidence rows in place for review; they are workspace-scoped test data, never production.
4. Roll back a function deployment with `deploy-fn --ref <previous>`.
5. Re-run the "nothing ran since" section of the acceptance SQL. It must show only the approved run.
