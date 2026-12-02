# Hosted deployment: unified Agentory V6 on Brain TEST (2026-12-02)

**Branch:** `integration/unified-agentory-v6`.

**Commit to check out and deploy:** `cc292449b0ff6b4c2bea1d47120ef78cd27e0038` (`cc292449`). The branch head after it adds only this document.

**Ancestry:** `cc292449` contains:
- Company Brain V2, ORION shared intelligence and LYRA routing (`76da2f30`);
- ATLAS V5 (`6b0f66cd`);
- LISA real intelligence (`03bb72a4`);
- the merge (`6ae6cf62`);
- separate LISA provider authorization (`4ccfa62d`);
- installer compatibility and verified backup (`f6fefd91`);
- `deploy-fn` (`4a4c1283`);
- the schema-drift test fix (`fe98767a`);
- backup coverage of Brain memory and revisions (`cc292449`).

**Target:** Brain TEST `jekgwafobrzamoupehnn` only.

**Workspaces:**
- Northwind `b808bdab-224a-4dff-84e1-35273cd2b2d7`;
- LISA Fixture Lab `88def1a7-a9b8-4445-9ea1-f42aece359bb`.

## Regression gate (complete)

| Suite | Commit | Result |
|---|---|---|
| Edge functions (full) | `f6fefd91` | 10,528 passed, 0 failed |
| Frontend, Deno with `--allow-env` (full) | `f6fefd91` | 859 / 0 |
| Frontend, Node `.cjs` | `f6fefd91` | 13 / 0 |
| DB contract lane, full (real Postgres 17 + PostgREST + RLS) | `f6fefd91` | **508 / 0** (16m39s; completed, not stalled) |
| Infra (full) | `cc292449` | **341 / 0** |
| ATLAS installer self-test | `cc292449` | 35 / 0 |
| `brain-test` wrapper self-test | `4a4c1283` | 24 / 0 |
| Installer compatibility | `cc292449` | 6 / 0 |
| Bundling of all 10 hosted functions (deploy stubbed) | `4a4c1283` | 10 / 10 |
| `npm run build`; `tsc` | `f6fefd91` | OK; 23 (baseline) |

Function code is identical from `f6fefd91` to `cc292449`. The later commits touch the installer, the wrapper and tests only.

**The four earlier infra failures are resolved or explained:**
- **3 × `testWorkerZeroApify`:** environmental. The test executes the CI worker step, which calls `deno`, and the session container had `deno` off PATH. With it on PATH they pass 7/7. This concerns the GitHub Actions worker only; no hosted effect.
- **1 × `schemaDrift` ("RPCs the frontend calls"):** a stale test. `92403d65` moved `provision_workspace_for_user` from `orchestration.ts` to `workspaceResolve.ts`, and the test read only the old file. Fixed in `fe98767a` (test-only). No hosted effect.

## Deployment manifest

| Function | Hosted now (recorded) | Target | Redeploy? | Why |
|---|---|---|---|---|
| `lisa-monitor` | `f22aca76` | `cc292449` | **Yes** (LISA installer) | Real-intelligence engine, cost caps, `status`, emergency stop, separate provider authorization; needs migration `20261201120000` |
| `pilot-chat` | `76da2f30` | `cc292449` | **Yes** (`deploy-fn`) | ATLAS attribution and exclusion screening, mission contract, `signalHandoff`, `specialistTurns`, `workforceIntelligence` |
| `lead-pipeline` | `5ffda067` | `cc292449` | **Yes** (`deploy-fn`) | Provenance necessity label (`a53abb20`), `signalHandoff`, exclusion screen |
| `daily-brief` | `76da2f30` | `cc292449` | **Yes** (`deploy-fn`) | Shared exclusion matcher, `signalHandoff`, LISA verify / source-class types |
| `run-radar-scan` | `76da2f30` | `cc292449` | **Yes** (`deploy-fn`) | Shared exclusion matcher, agent views |
| `run-monitoring-scan` | `76da2f30` | `cc292449` | **Yes** (`deploy-fn`) | Shared exclusion matcher, `leadMission` |
| `company-brain-memory` | `76da2f30` | `cc292449` | **Yes** (`deploy-fn`) | Agent views, exclusion matcher, ORION memory offer |
| `provider-connections` | `5ffda067` | — | **No** | Bundle inputs unchanged |
| `generate-company-brain-draft` | `76da2f30` | — | **No** | Bundle inputs unchanged |
| `setup-company-brain` | `76da2f30` | — | **No** | Bundle inputs unchanged |

"Changed" means a file in the function's local module graph differs between the hosted commit and the target (`deno info`).

**Why `deploy-fn` and not the ATLAS installer or `brain-test deploy`:** `deploy-fn` changes **no secret**. ATLAS is not reinstalled and its flags are not re-set. The spend ceiling, delegation-off and evidence settings are left exactly as they are.

**Database:** only `20261201120000_lisa_real_intelligence` is applied. It is additive and runs in one transaction. ATLAS's three migrations and LISA's four earlier ones are detected and skipped.

**Settings:**
- The LISA installer re-sets its four flags to the same values: `LISA_V2_ENABLED`, `LISA_V2_WORKSPACES`, `LISA_FIXTURE_MODE`, `LISA_FIXTURE_WORKSPACES` (the Fixture Lab).
- Nothing else is written.
- It refuses to proceed if any of these exist: `APIFY_API_TOKEN`, `FIRECRAWL_API_KEY`, `LISA_FIRECRAWL_API_KEY`, `LISA_APIFY_API_TOKEN`, `LISA_JOBS_PROVIDER`, `LISA_PROVIDER_WORKSPACES`, `LISA_V2_SCHEDULE_ENABLED`, or a monitoring / lead-pipeline cron job.

**Preserved:**
- Northwind and its approved Crypto exclusion (`company_brain_memory`, backed up and re-counted);
- the Fixture Lab and its Kestrel signal;
- all Brain profiles, memories and revisions;
- monitoring plans and scan history;
- the ATLAS flags;
- LeadOcean-only authorization for Northwind;
- synthetic-only status for the Fixture Lab. It is in both `LISA_FIXTURE_WORKSPACES` and `ATLAS_SYNTHETIC_ONLY_WORKSPACES`, and lead-pipeline treats both as synthetic-only;
- model spend limits;
- ATLAS ↔ LISA provider isolation.

**Still off:** real-provider execution, delegation and recurring monitoring.

## Procedure (owner's Mac)

Every command is copy-paste ready. Steps 1–5 change nothing hosted.

**1. Stop the running frontend** (Vite on 8080/8088, local ATLAS simulator on 8787):
```bash
pids=$(lsof -ti tcp:8080 -ti tcp:8088 -ti tcp:8787); [ -n "$pids" ] && kill $pids; echo "stopped: ${pids:-nothing running}"
```

**2. Fetch the combined branch:**
```bash
cd ~/agentory-brain-test && git status --short && git fetch origin integration/unified-agentory-v6
```
`git status --short` must print nothing. If it lists files, stop and keep them before continuing.

**3. Check out the exact tested commit:**
```bash
cd ~/agentory-brain-test && git checkout --detach cc292449b0ff6b4c2bea1d47120ef78cd27e0038 && git log -1 --format='%h %s'
```
This must print `cc292449 LISA installer: verified backup also covers company_brain_memory and company_brain_revisions`.

**4. Install frontend dependencies:**
```bash
cd ~/agentory-brain-test && npm ci
```

**5. Read-only hosted preflights:**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
Expect:
- `preflight: READY`;
- the three ATLAS migrations `installed`, and "missing migrations to apply: none";
- the function list (keep it as the record of what is hosted now);
- the LISA flag names;
- no forbidden secrets;
- 0 cron jobs.

```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb
```
Expect:
- "ok: Brain V2 + signal write lockdown present; workspace "LISA Fixture Lab" (not Northwind); no paid key, no schedule flag, no LISA cron";
- "dry run only".

```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --plans
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```

**Approval gate.** Continue only after the owner approves.

**6 + 7. Verified backup, then the LISA migration and `lisa-monitor`.** The installer dumps the schema and the data of 11 tables, checks every table's row count against the live database, and refuses (changing nothing) on any mismatch. Only then does it apply `20261201120000`, deploy `lisa-monitor` and re-count:
```bash
mkdir -p -m 700 ~/agentory-backups/brain-test-v6-2026-12-02 && cd ~/agentory-brain-test && LISA_BACKUP_DIR=~/agentory-backups/brain-test-v6-2026-12-02/lisa scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn
```
Verify the backup:
```bash
ls -la ~/agentory-backups/brain-test-v6-2026-12-02/lisa && cat ~/agentory-backups/brain-test-v6-2026-12-02/lisa/counts-before.txt && cat ~/agentory-backups/brain-test-v6-2026-12-02/lisa/applied.txt
```
Expect:
- `public-schema.sql`, `lisa-data.sql` and `secret-names.txt` are present;
- 11 counts;
- `applied.txt` = `20261201120000_lisa_real_intelligence`.

**8. Deploy the other changed functions from the same commit.** No secret is changed:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref cc292449b0ff6b4c2bea1d47120ef78cd27e0038 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline daily-brief run-radar-scan run-monitoring-scan company-brain-memory
```

**9. Postflight (read-only):**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --postflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```
Expect:
- LISA postflight "ok: schema, grants, RLS and cron verified", with the Northwind counts unchanged;
- ATLAS `preflight: READY`, with the same flags and new function versions;
- `diagnose` shows no errors.

**10. Start the integrated application** with ATLAS discovery against the hosted lead-pipeline:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test ui --discovery
```
Open the URL Vite prints (port 8080) and sign in to Brain TEST.

For ATLAS's **mocked discovery and Lead Library** acceptance (simulated LeadOcean, local results), the ATLAS session's mode is:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test ui --atlas-local
```
This serves port 8088 with the simulator on 8787.

## Rollback (newest first, per function; no secret changes)

```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 76da2f302 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief run-radar-scan run-monitoring-scan company-brain-memory
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 5ffda0674 --confirm jekgwafobrzamoupehnn lead-pipeline
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref f22aca76d --confirm jekgwafobrzamoupehnn lisa-monitor
```

Migration rollback, only if needed and after reviewing any cancelled or degraded plan (the script refuses while one exists):
```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=~/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations-held/rollback/20261201120000_lisa_real_intelligence.down.sql'
```

Frontend back to the previous build:
```bash
pids=$(lsof -ti tcp:8080 -ti tcp:8088 -ti tcp:8787); [ -n "$pids" ] && kill $pids; cd ~/agentory-brain-test && git checkout --detach 6b0f66cdf && npm ci && scripts/test-env/brain-test ui --discovery
```

Data: nothing in this deployment writes rows. The verified dumps in `~/agentory-backups/brain-test-v6-2026-12-02/lisa/` are for a failed postflight count check only. `company_brain_memory` has circular foreign keys, so restore it with `SET session_replication_role = replica`.

## Integrated acceptance (fixture data; no live provider)

**LISA (Fixture Lab):**
- [ ] The Signals page shows the banner "Test fixture — no verified real market events".
- [ ] Card details list several sources, each with its class, and the reason for its verification.
- [ ] Confidence is shown separately from ICP relevance and from qualification gaps.
- [ ] Run once on an approved one-time plan: 0 credits, and the Kestrel event stays **one** event. Running it again creates no duplicate.
- [ ] Saved and Reviewed status on the Kestrel card survives the re-run.
- [ ] The plans panel reads "Fixture mode: synthetic test data only — no provider is called and nothing is charged". Scan history shows cost text.
- [ ] Activate is refused for a one-time plan, and Cancel plan works.

**ATLAS (Northwind):**
- [ ] A sourcing request is answered by **Atlas**, with one mission card and one execution state, and no legacy Start.
- [ ] Targeting comes from the Company Brain, and the exclusions (including Crypto) are screened with five outcomes.
- [ ] The plan is LeadOcean-only. A run needs the signed approval and is refused while LeadOcean terms are unconfirmed.
- [ ] In the Fixture Lab, Kestrel qualifies as synthetic-only, and a run answers `synthetic_dry_run`.
- [ ] Mocked discovery and Lead Library persistence (`ui --atlas-local`). The ATLAS session runs the detailed discovery acceptance.

**ORION:**
- [ ] "What should I focus on?" retrieves the Kestrel signal independently, cites it as a **test fixture**, and does not present it as a real opportunity.
- [ ] The recommendations follow the Brain's goals and exclusions.

**LYRA:**
- [ ] Content ideas draw on the shared intelligence, name no fixture company as a real customer, and are attributed to **Lyra**.
- [ ] Headings, lists and tables render (no raw `**` or `##`).

## Real-data pilots (separate approval gates; nothing is enabled now)

Each needs its own owner approval **after** hosted fixture acceptance passes. Keys are set as Brain TEST secrets by the owner, never in chat.

| Pilot | Setup | Bounds |
|---|---|---|
| **LISA · Firecrawl** (expansion and funding) | `LISA_FIRECRAWL_API_KEY` plus `LISA_PROVIDER_WORKSPACES` = one new non-fixture pilot workspace (never the Fixture Lab) | One-time plan, ≤ 12 searches, `LISA_RUN_MAX_USD=1.00`, ≤ 30 candidates. Worst case about $0.24, or $0 on Firecrawl Free. Plan in `docs/lisa/REAL_INTELLIGENCE_2026-12-01.md` §9. |
| **ATLAS · LeadOcean** (10 records, Northwind) | The ATLAS installer's `--leadocean-terms-confirmed`, plus a stored workspace key and a signed plan approval | 10 records. The ATLAS session owns this gate. |
| **LISA · Apify hiring** (optional) | `LISA_JOBS_PROVIDER=apify`, `LISA_APIFY_API_TOKEN` and the pilot workspace in `LISA_PROVIDER_WORKSPACES` | One run, ≤ 25 results, capped at the provider. The shared `APIFY_API_TOKEN` stays unset, so ATLAS isolation is unchanged. |
| **LISA → ORION → ATLAS end to end** | After the three above | A real signal → ORION recommendation → ATLAS plan → approval-gated run |

The LISA installer refuses the LISA provider names by design. A pilot sets them **after** this install, as a separate approved step, and runs the read-only `brain-test lisa … --plans` / `status` checks first.
