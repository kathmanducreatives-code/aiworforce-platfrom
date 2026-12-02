# Unified Agentory V6: ATLAS V5 + LISA real intelligence (2026-12-02)

**Superseded for deployment by [`HOSTED_DEPLOY_V6_2026-12-02.md`](HOSTED_DEPLOY_V6_2026-12-02.md).** It pins commit `cc292449` and deploys changed functions with `deploy-fn`, so no secret is touched. This file remains the integration record.

**Integration branch (non-production):** `integration/unified-agentory-v6`

**Function code commit:** `4a4c1283`. A later docs-only commit is the branch head; every function bundles identically from `4a4c1283` and from the head.

**Not merged into launch/hardening. Not deployed.** This document stops at the hosted deployment approval gate.

## 1. What was combined

| Input | Commit | Advanced since acceptance? |
|---|---|---|
| ATLAS: `origin/integration/unified-brain-atlas-v5` | `6b0f66cd` | No (fetched 2026-12-02) |
| LISA: `origin/claude/lisa-real-intelligence` | `03bb72a4` | No |

| Commit on this branch | What |
|---|---|
| `6ae6cf62` | The merge. **No conflicts.** ATLAS code is untouched by it. |
| `4ccfa62d` | LISA uses **separate provider authorization** (§3). |
| `f6fefd91` | Installers: a verified LISA backup, a pg_dump version check, a cron guard aligned with ATLAS's, LISA's own provider names refused for this install, and a compatibility test. |
| `4a4c1283` | `brain-test deploy-fn` (precise per-function deploy and rollback). |

**Coordination.** No ATLAS session was reachable from this session: no other cloud session works on ATLAS and no local peer exists. ATLAS's branch was therefore **not** advanced. The unified commit lives on its own branch, and this document is the handover.

Edited ATLAS-owned code: **none**. That covers lead-pipeline, provider-connections, pilot-chat sources, `signalHandoff`, `actorRegistry`, `curiousCoderJobsInput`, `apifyJobsNormalizer`, the mission and exclusion modules, the installer `install-atlas-v5.sh` and the Markdown renderer.

**Preserved and pinned by the combined suites:**
- **ATLAS:** approval-gated execution through lead-pipeline only, with a signed approval token bound to the plan hash; five-outcome exclusion screening; provider isolation; mission cards with one execution state; Lead Library; the synthetic boundary.
- **LISA:** source classes and syndication, dedupe, the cost meter and caps, the plan lifecycle and the emergency stop.

## 2. Combined regression (on this branch)

| Suite | Result |
|---|---|
| Full edge suite | **10,528 passed, 0 failed** |
| Full frontend suite (Deno, `--allow-env`) + Node `.cjs` | **859 / 0** and **13 / 0** |
| Infra tests (`tests/infra`, including the new installer compatibility test, 6/6) | 337 passed, 4 failed. The 4 (`schemaDrift` "RPCs the frontend calls" and 3 × `testWorkerZeroApify`) **fail identically on both inputs**, ATLAS `6b0f66cd` and LISA `03bb72a4`: the worker exits 127 (command not found) in this container. Pre-existing and environmental. |
| Full DB contract lane (real Postgres 17 + PostgREST + RLS) | **508 passed, 0 failed** |
| ATLAS installer self-test `install-atlas-v5.selftest.sh` | **35/35** |
| `brain-test` wrapper self-test `scripts/test-env/selftest.sh` | **24/24** |
| Bundling all ten hosted functions from this tree (deploy stubbed) | **10/10 bundle**, each under 4 MB, no relative imports left |
| `npm run build` (frontend) | **OK** |
| `tsc` (app) | 23, the pre-existing baseline |
| eslint on changed files | clean |

## 3. The Apify / provider configuration conflict, and how it is resolved

**Conflict.**
- `APIFY_API_TOKEN` and `FIRECRAWL_API_KEY` are project-wide keys read by `lead-pipeline`, `pilot-chat`, `run-radar-scan`, `run-agent` and `generate-company-brain-draft`.
- The ATLAS installer **refuses** `APIFY_API_TOKEN` so that ATLAS discovery can never reach Apify.
- LISA's jobs adapter read the same name, so giving LISA Apify access would have silently authorised ATLAS, Radar and chat too, and would have forced ATLAS's safety check to be weakened.

**Resolution (no safety check removed):**
1. **Separate credentials.** LISA reads only `LISA_FIRECRAWL_API_KEY` and `LISA_APIFY_API_TOKEN`. It never reads the shared keys' values; it only reports that they exist and are "ignored".
   - ATLAS, Radar and chat never read the LISA names. This is checked by `tests/infra/brainTestInstallersCompat.test.ts`.
   - ATLAS's anchored refusal `^APIFY_API_TOKEN$` stays exactly as it is and does not match `LISA_APIFY_API_TOKEN`.
2. **Separate per-workspace authorization.** A live LISA provider runs only for workspaces listed in `LISA_PROVIDER_WORKSPACES`, and never for a workspace in `LISA_FIXTURE_WORKSPACES`, even if it is listed. A key alone authorises nothing (`providerReadiness` reports `not_authorized`).
3. **Separate enablement.** Jobs also need `LISA_JOBS_PROVIDER=apify`. There is no fallback provider.
4. **Disabled for this deployment.** The LISA installer refuses all of the following if present:
   - LISA's own provider settings: `LISA_FIRECRAWL_API_KEY`, `LISA_APIFY_API_TOKEN`, `LISA_JOBS_PROVIDER`, `LISA_PROVIDER_WORKSPACES`;
   - the shared keys: `FIRECRAWL_API_KEY`, `APIFY_API_TOKEN`;
   - the schedule flag: `LISA_V2_SCHEDULE_ENABLED`.
5. **Installers never touch each other's settings.**
   - LISA writes exactly `LISA_V2_ENABLED`, `LISA_V2_WORKSPACES`, `LISA_FIXTURE_MODE` and `LISA_FIXTURE_WORKSPACES` (the same values as today).
   - ATLAS writes only its own `LEAD_PIPELINE_*`, `PROVIDER_*`, `ATLAS_SYNTHETIC_ONLY_WORKSPACES` and `AGENTORY_MISSION_CONTRACT_V4`.
   - `brain-test deploy` writes only the spend ceiling, delegation off and evidence context.
   - `deploy-fn` writes no secret.
   - All of this is pinned by the compatibility test.
6. **Cross-agent guard kept.** lead-pipeline treats `LISA_FIXTURE_WORKSPACES` as synthetic-only. The LISA installer re-sets the same value, so the fixture workspace stays non-executable for ATLAS.

**Rehearsed on a local replica of Brain TEST** (all migrations except the new one; ATLAS and LISA flags present):
- LISA preflight → backup (9 tables verified) → applies only `20261201120000` → bundles `lisa-monitor` → postflight; **secret names unchanged, ATLAS flags intact**.
- A second run is a no-op.
- Rollback works, and is refused while a plan is cancelled.
- The ATLAS preflight on the same replica still reports the LISA flags kept and no forbidden secret.
- Replica-only differences: no Vault, and production cron rows in the baseline. Hosted Brain TEST has Vault and 0 cron jobs.

## 4. Deployment manifest

"Hosted" below is the **last recorded deploy**. I could not read Brain TEST live from this session (no permission), so the read-only preflight in step 1 of §6 prints the live versions to confirm these before anything changes.

| Function | Hosted (recorded) | Source of record | Target | Code changed? | How it is deployed |
|---|---|---|---|---|---|
| `lead-pipeline` | `5ffda067` (v2) | ATLAS doc §12–13 | `4a4c1283` | **Yes:** `leadPipeline/provenance.ts` (system-default necessity, `a53abb20`), `signalHandoff`, exclusion screen, agent views | `brain-test atlas-v5 … --execute` (ATLAS installer; migrations skipped, verified backup) |
| `provider-connections` | `5ffda067` (v2) | ATLAS doc §12 | `4a4c1283` | No (identical bundle inputs) | same ATLAS install (redeployed, harmless) |
| `lisa-monitor` | `f22aca76` (v7 at the ATLAS preflight) | LISA monitor-target install; not redeployed since | `4a4c1283` | **Yes:** the real-intelligence engine, cost caps, `status`, emergency stop, separate authorization | `brain-test lisa … --execute` (+ held migration `20261201120000`) |
| `pilot-chat` | `76da2f30` (v9) | cross-agent deploy (`docs/workforce/CROSS_AGENT_INTELLIGENCE_2026-12-01.md` §6) | `4a4c1283` | **Yes:** ATLAS attribution and exclusion fixes (`specialistTurns`, `workforceIntelligence`, `atlasExclusionScreen`, `exclusionPhrase`, mission contract, `signalHandoff`) | `brain-test deploy` |
| `daily-brief` | `76da2f30` | same | `4a4c1283` | **Yes:** exclusion matcher, `signalHandoff`, LISA verify/source types | `brain-test deploy` |
| `run-radar-scan` | `76da2f30` | same | `4a4c1283` | Yes (exclusion matcher, agent views) | `brain-test deploy` |
| `run-monitoring-scan` | `76da2f30` | same | `4a4c1283` | Yes (exclusion matcher, `leadMission`) | `brain-test deploy` |
| `company-brain-memory` | `76da2f30` | same | `4a4c1283` | Yes (agent views, exclusion matcher, ORION memory offer) | `brain-test deploy` |
| `generate-company-brain-draft` | `76da2f30` | same | `4a4c1283` | No | `brain-test deploy` (redeployed, harmless) |
| `setup-company-brain` | `76da2f30` | same | `4a4c1283` | No | `brain-test deploy` (redeployed, harmless) |
| Frontend (local app) | `6b0f66cd` (ATLAS doc: "live in the local app") | ATLAS doc §13 | `4a4c1283` | Yes: LISA Signals UI; ATLAS cards and renderer kept | `brain-test ui` from the unified checkout |

**Database.**

| Item | State |
|---|---|
| ATLAS V5 migrations `20261027120000`, `20261031120000`, `20261108120000` | **Already installed; never repeated.** Both installers detect them by their objects and skip them. |
| LISA migrations `20261111120000`, `20261128140000`, `20261128150000`, `20261129120000` and provisioning `20261129130000` | Installed; skipped. |
| **New:** `20261201120000_lisa_real_intelligence` | To apply (one transaction, additive). Rollback is in `rollback/`. |

**Settings after deployment** (names; values unchanged unless stated):

| Area | Settings |
|---|---|
| ATLAS (unchanged) | `LEAD_PIPELINE_ENABLED`, `LEAD_PIPELINE_WORKSPACES`, `AGENTORY_MISSION_CONTRACT_V4`, `PROVIDER_DISCOVERY_ENABLED`, `PROVIDER_DISCOVERY_WORKSPACES`, `PROVIDER_LEADOCEAN_ENABLED`, `ATLAS_SYNTHETIC_ONLY_WORKSPACES` |
| LISA (same four) | `LISA_V2_ENABLED`, `LISA_V2_WORKSPACES`, `LISA_FIXTURE_MODE`, `LISA_FIXTURE_WORKSPACES` |
| Brain | spend ceiling $0.25; `AGENTORY_DELEGATION_ENABLED=false`; ORION evidence context on |

**Must remain absent:**
- `APIFY_API_TOKEN`, `FIRECRAWL_API_KEY`;
- `LISA_FIRECRAWL_API_KEY`, `LISA_APIFY_API_TOKEN`, `LISA_JOBS_PROVIDER`, `LISA_PROVIDER_WORKSPACES`;
- `LISA_V2_SCHEDULE_ENABLED`;
- `LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED`, unless the owner already set it. The install never adds it.
- No cron job.

**Frontend ↔ backend contracts, and the deployment-order window:**

| Frontend feature | Backend it needs | If the backend is older |
|---|---|---|
| Plan Cancel / Resume, schedule line | migration `20261201120000` | The app shows "the lifecycle update is not installed. Nothing was changed." The plan list still loads (`select *`). |
| Provider status, scan cost | `lisa-monitor` @ target | "Provider status unavailable"; cost falls back to credits. |
| ATLAS cards, attribution, exclusions | `pilot-chat` @ target | Older attribution. **This is why the frontend is restarted last.** |
| Mission card provenance | `lead-pipeline` @ target | The system-default necessity label is missing. |

## 5. Backup requirements (before step 3)

1. **ATLAS install** (step 3a): its built-in verified backup.
   - Schema, plus data of 15 tables (workspaces, members, Brain, memory, revisions, signal_events, scan runs, plans, accounts, contacts, leads, task plans, drafts, credits).
   - Row counts are checked against the live database, and protected records are re-counted after.
   - It writes `applied.txt` (empty this time).
   - Copy the printed backup directory to `~/agentory-backups/brain-test-unified-v6-2026-12-02/atlas/` (mode 0700).
2. **LISA install** (step 3b): the new verified backup.
   - Schema, plus data of 9 tables: `monitoring_plans`, `monitoring_subjects`, `lisa_scan_runs`, `signal_events`, `signal_event_evidence`, `signal_reviews`, `workspaces`, `workspace_members`, `company_brain`.
   - `LISA_BACKUP_DIR` pins the location.
   - It needs `pg_dump` 17 (the server is 17; a mismatch is refused).
3. **Record the live function versions** printed by the step-1 preflight in `~/agentory-backups/…/function-versions-before.txt`. The rollback uses commits, not versions, but the list proves what changed.
4. `company_brain_memory` has circular foreign keys. A data-only restore needs `SET session_replication_role = replica` for that session.

## 6. Exact commands (run on the owner's Mac)

```bash
cd ~/agentory-brain-test && git status --short
```
This must print nothing (a clean checkout). Then:
```bash
cd ~/agentory-brain-test && git fetch origin integration/unified-agentory-v6 && git checkout -B integration/unified-agentory-v6 origin/integration/unified-agentory-v6
```
```bash
cd ~/agentory-brain-test && git log -1 --format='%h %s'
```
The output must name the branch head recorded in §9. Then:
```bash
cd ~/agentory-brain-test && npm ci
```

**Step 1: read-only preflights.** These change nothing.
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
Expect:
- `preflight: READY`;
- the three ATLAS migrations `installed`, and "missing migrations to apply: none";
- the function list (save it);
- the LISA flags shown;
- no forbidden secrets;
- 0 cron jobs.

```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb
```
Expect:
- "ok: Brain V2 + signal write lockdown present … no paid key, no schedule flag, no LISA cron";
- the ATLAS secret names listed as read only;
- a dry run only.

```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --plans
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```

**Step 2: approval gate.** Stop here until the owner approves.

**Step 3a: lead-pipeline (ATLAS installer).** Verified backup, migrations skipped, the same ATLAS flags, `lead-pipeline` and `provider-connections` from the target. Do **not** add `--leadocean-terms-confirmed`.
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn
```

**Step 3b: LISA migration + lisa-monitor.** Verified backup, only `20261201120000`, `lisa-monitor` only, the same four LISA flags.
```bash
cd ~/agentory-brain-test && mkdir -p -m 700 ~/agentory-backups/brain-test-unified-v6-2026-12-02 && LISA_BACKUP_DIR=~/agentory-backups/brain-test-unified-v6-2026-12-02/lisa scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn
```

**Step 3c: pilot-chat and the Brain functions.** Seven functions; the spend ceiling $0.25 and delegation off are re-applied.
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy
```

**Step 4: postflight (read-only).**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --postflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```

**Step 5: frontend (last).**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test ui --discovery
```

**Why this order:**
1. lead-pipeline first, because the ATLAS backup covers the most tables, and it is independent of LISA.
2. Then the LISA migration plus `lisa-monitor`.
3. Then pilot-chat and the rest. pilot-chat doesn't depend on the LISA migration; daily-brief only reads.
4. The frontend last, so it never calls a backend older than itself.

## 7. Rollback (newest change first; precise, per function)

| Step | Rollback |
|---|---|
| Frontend | `git checkout 6b0f66cd` in a clean checkout, then `scripts/test-env/brain-test ui --discovery` |
| 3c | `scripts/test-env/brain-test deploy-fn --ref 76da2f30 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief run-radar-scan run-monitoring-scan company-brain-memory generate-company-brain-draft setup-company-brain` |
| 3b (function) | `scripts/test-env/brain-test deploy-fn --ref f22aca76 --confirm jekgwafobrzamoupehnn lisa-monitor` |
| 3b (migration) | Only if needed. First review and move any `cancelled`/`degraded` plan to `rejected`/`paused` (the rollback refuses otherwise). Then apply `supabase/migrations-held/rollback/20261201120000_lisa_real_intelligence.down.sql` in one transaction through the brain-test DB access. |
| 3a | `scripts/test-env/brain-test deploy-fn --ref 5ffda067 --confirm jekgwafobrzamoupehnn lead-pipeline provider-connections` |
| Settings | None changed values. Nothing to undo. |
| Data | Restore from the verified dumps in §5 only if a postflight count check failed. Neither install writes rows. |

`deploy-fn` builds the named functions from that commit's own tree and bundler, in a throwaway worktree. It changes no secret, and it is rehearsed here.

## 8. Hosted acceptance checklist (after step 5)

**Signals (fixture workspace `88def1a7-…`):**
- [ ] The feed banner reads **"Test fixture — no verified real market events"**.
- [ ] Card details list sources with their classes and the verification reason, and confidence is separate from ICP relevance.
- [ ] The plans panel shows "Fixture mode: synthetic test data only — no provider is called and nothing is charged."
- [ ] Run once on an approved one-time plan charges 0 credits, and the Kestrel event stays **one** event.
- [ ] Activate is refused for a one-time plan, and **Cancel plan** works.
- [ ] Scan history shows cost text.

**ATLAS (Northwind `b808bdab-…`):**
- [ ] A sourcing request shows the ATLAS mission card with one execution state.
- [ ] Exclusions are screened with five outcomes and provenance.
- [ ] Start runs only through the signed plan approval.
- [ ] LeadOcean is refused while the terms are unconfirmed.
- [ ] No Apify path exists.

**Attribution:**
- [ ] Replies name the agent that answered, and the composer follows the department agent (pilot-chat @ target).

**Isolation:**
- [ ] ATLAS run attempts in `88def1a7-…` answer `synthetic_dry_run`.
- [ ] LISA `status` in Northwind answers `lisa_v2_disabled` (not in `LISA_V2_WORKSPACES`).

**Still off:**
- [ ] `diagnose` / preflight show no forbidden secret, 0 cron jobs and `AGENTORY_DELEGATION_ENABLED=false`.
- [ ] LISA `status` shows `schedule_enabled: false` and providers `fixture`.

**Protected counts:** Northwind signals/reviews, workspaces, members and Brain rows are unchanged; the installers print this.

## 9. Gate results and final commit

The gates in §2 ran on `f6fefd91`. `4a4c1283` adds only the `deploy-fn` wrapper subcommand and its infra test, which were checked separately: compatibility 6/6, wrapper self-test 24/24, rehearsal run. The branch head is the commit that adds this document.
