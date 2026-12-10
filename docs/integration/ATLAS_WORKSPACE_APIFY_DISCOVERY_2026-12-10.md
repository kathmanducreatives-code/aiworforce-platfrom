# ATLAS provider readiness: workspace-scoped Apify discovery (offline, 2026-12-10)

Status: implemented and regression-tested offline. Nothing was deployed, migrated, bought, or changed in secrets or production.

**Base:** `00e2cb8`, the LISA V2.2 immutable SHA. Built in a separate worktree, so the LISA SHA and the dashboard integration branch are untouched.

**Source gap:** `docs/integration/ATLAS_APIFY_ZERO_COST_PREFLIGHT_2026-12-10.md` was not available to this session. It is not on any branch, not in the uploads, and not on a connected machine. The blocker it names was confirmed directly in code (below). Where the preflight proposes ceilings, the figures here are the offline planner's own worst cases; use the preflight's figures where they are lower.

## 1. The blocker, and the correction

**Before:**

| Path | Credential |
|---|---|
| Verification (`verify_plan` / `verify_run`) | The workspace's own Apify key: `store.secret(ws, "apify")`, then `apifyFor(key, scope)` |
| Discovery: `strategy_plan` / `strategy_run` and the ICP walk | `APIFY_API_TOKEN`, a deployment-wide token in `lead-pipeline/index.ts` |
| Discovery "Apify connected" in the plan | `!!d.apify`, which was true for EVERY workspace whenever the platform token was set |

**After:**

- **Dependencies:**
  - `PipelineDeps.apify` and `StrategyDeps.apifyRuns` are removed.
  - `PipelineDeps.apifyFor(apiKey, workspaceId)` builds the Apify clients from one workspace's key. The run ledger it creates is bound to that same workspace.
- **Planning:**
  - "Apify connected" comes only from THIS workspace's `workspace_provider_connections` row (`provider = 'apify'`, `status = 'connected'`).
  - A plan never decrypts a key.
- **Approved runs:**
  - The key is read with `store.secret(req.workspaceId, "apify")`, only after the allowlist, membership, owner/admin, signed-approval, plan-hash and synthetic checks.
  - This is the same Vault RPC (`provider_connection_secret`) verification uses. There is no fallback.
  - With no key, the run returns `409 apify_not_connected` before any provider call. This applies to both the strategy run and the ICP walk.
- **`lead-pipeline/index.ts`** no longer reads `APIFY_API_TOKEN`. A static test pins that.
- **Not touched:**
  - LISA (`LISA_APIFY_API_TOKEN`, off).
  - The legacy run-agent, toolRegistry and Radar tools, and pilot-chat's monitoring-plan "jobs" readiness flag. These still read `APIFY_API_TOKEN` but are not ATLAS discovery.
  - Keep `APIFY_API_TOKEN` UNSET on Brain TEST so those legacy paths stay inert.

**Cross-workspace isolation:**

- The secret RPC is keyed by (workspace, provider) and read only for the authorised `req.workspaceId`.
- Tests pin each of these:
  - one read, of this workspace's key only;
  - the client is built with that key for that workspace;
  - an approval presented for another workspace is refused with no secret read;
  - a member is refused with no secret read.

## 2. Execution controls (both paths)

| Control | Company discovery (`strategy_run`, ICP walk) | Verification (`verify_run`) |
|---|---|---|
| Explicit approval | signed token, plan hash binds meaning, ceilings and workspace; re-plan on change (`plan_changed`) | signed token, hash binds leads, criteria, steps and caps; Brain or criteria change is refused |
| Workspace authorisation | `LEAD_PIPELINE_WORKSPACES` allowlist, membership, owner/admin for runs; key read only afterwards | same gate |
| Actor allowlist | `PIPELINE_ACTORS` plus reviewed build (`actorBuilds.ts`), unknown input keys refused | same (async invoker) |
| Request and spend ceilings | `max_apify_usd` (default $0.25, hard $5); `maxItems` 1–100; `maxTotalChargeUsd` per run; ledger `providerCap` = approval | `max_apify_usd` (default $0.25, hard $1); `max_model_usd` (default $0.10, hard $0.50) |
| Usage ledger | reserve worst case before every start (`provider_usage_ledger`); settle with the receipt | same |
| Idempotency / no duplicate purchase | deterministic keys per mission and step; a re-run replays from the ledger at $0; a run in flight is adopted (`202 running`); an uncertain charge is never re-bought | same |
| Failures / partial results | spent-then-blocked reports `execution_failed`; partial runs keep results; a failed page run counts its worst case and is never retried | same; unread companies stay `pending` with the reason |

**Gap found and closed:**

- The synchronous invoker is used by the ICP walk and by the `LEAD_PIPELINE_SYNC_RUNS` rollback. It enforced the allowlist, item bound and single use, but did not pin the reviewed build or check input keys, so it could run a publisher's unreviewed latest version.
- It now sends `build=<reviewed>` and refuses unknown input keys, the same as the async path.
- The key travels only in the `Authorization` header (test-pinned).

## 3. Actor compatibility (no upgrades)

| Actor key | Actor | Pinned build | Reviewed |
|---|---|---|---|
| apify_linkedin_company_details | harvestapi/linkedin-company | 0.0.46 | 2026-11-21 |
| apify_linkedin_job_search | harvestapi/linkedin-job-search | 0.0.62 | 2026-11-21 |
| apify_linkedin_company_search | harvestapi/linkedin-company-search | 0.0.21 | 2026-11-21 |
| apify_linkedin_company_posts | harvestapi/linkedin-company-posts | 0.0.54 | 2026-11-21 |
| apify_linkedin_profile_posts | harvestapi/linkedin-profile-posts | 0.0.86 | 2026-11-21 |
| apify_website_content | apify/website-content-crawler | 0.3.107 | 2026-11-21 |

**No upgrade is recommended.** No compatibility or reliability evidence calls for one. A pinned build that Apify removed fails at start with a 4xx, so nothing is bought.

**Live re-check not possible today:** the api.apify.com credential connected to this session is rejected (`401 user-or-token-not-found`, even for the public store).

**Before purchase:** re-read each actor's current tagged build and the pinned build's input schema. These are free GETs (`/v2/acts/{id}`, `/v2/actor-builds/{id}`) with the new workspace key. Compare the result against `inputKeys` in `actorBuilds.ts`, and change a pin only together with its `inputKeys` and the simulator tests.

**Evidence to watch** (an assumption, not a defect):

- The website crawler is compute-billed. Its worst case is 1 GB × 120 s × $0.40/CU = **$0.01334 per run**, and the CU price is an assumption.
- The first approved run's receipt must confirm it.
- A 100-page cheerio run inside 120 s is also unproven. A timed-out batch is reported as failed, keeps earlier batches and is not retried.

## 4. Bounded website-reading batches

- **Before:** one crawler run for all targets (`maxCrawlPages = pages`, `maxItems = min(100, pages)`). Above 33 companies, pages past 100 were silently lost. Every estimate priced exactly one run.
- **Now:** batches of whole companies, at most 33 companies and 99 pages per run.
  - **Keys:** batch 1 keeps the step's key, so a run in flight is still adopted after deploy. Later batches use `<key>:b<k>`.
  - **Approval:** a batch starts only if its worst case fits what remains of the approval. All batches reserve against the same ledger cap.
  - **Failures:** a later batch failing keeps earlier pages and counts its worst case. It is not retried, and its companies stay `pending` with the reason.
  - **In-flight runs:** a run still going in a later batch is adopted (`RunPending`).
- **Pricing:**
  - Verification estimates and the discovery planner price `ceil(companies / 33)` runs.
  - The planner's old 33-company cap on the website step is removed. Plans of 33 companies or fewer are priced exactly as before; larger plans change hash, because their approval now covers every batch.

## 5. LISA V2.2 grounded-fact reuse (preserved)

- Unchanged and still green: `lisaEvidenceReuse.test.ts` reuse 1–5.
- Grounded, company-scope, identity-matched facts suppress the purchases they settle.
- What LISA does not establish stays an explicit research gap: missing, stale, contradictory or partial-scope.
- One satisfied criterion never verifies the whole ICP.

## 6. Held evidence-cache migration (`20261101120000_discovery_evidence_cache.sql`)

- **What it is:** a 21-line table keyed by `(workspace_id, slug)`, with RLS. Members can read their workspace's rows; only the service role writes.
- **Dependencies:** `public.workspaces` and `public.has_workspace_access()`, both core. It does not depend on, and is not needed by, the connections or ledger migrations.
- **Code path:**
  - Used only when `DISCOVERY_EVIDENCE_CACHE_ENABLED` is truthy; otherwise the cache is `null`.
  - With the flag on and the table missing, every read and write error is caught and reported as `cache_errors`. Purchases proceed without reuse; nothing is blocked or bought twice.
- **Tests A, B and C run safely without it (leave the flag unset):**
  - A and B: verification persists its results on the lead rows (`persistVerification`), and `storedVerification` reuses fresh results before any cache lookup. Re-verifying is suppressed without the cache.
  - C: the second batch of 25 excludes the first batch's companies (`ExclusionIndex` from existing rows), so no company is re-discovered. What is lost is reuse of company records across separate discoveries only.
- **Required instead:** `20261027120000_provider_connections.sql` (connections, Vault RPCs, `provider_usage_ledger`) and `20261031120000_lead_pipeline_checkpoints.sql`.
  - These are held in the repo. Brain TEST's state could not be read from this session (catalog query refused).
  - Confirm read-only before the tests. Do not apply anything without approval.

## 7. Prepared tests (each separately approved; Brain TEST only)

Ceilings below are the offline planner's signed worst cases at `00e2cb8` plus this revision.

**A · Verify the existing ten (native, workspace key):**

| | |
|---|---|
| Call | `verify_plan` with `selection: {lead_ids: [the ten]}` (one discovery), then `verify_run` with its token |
| Worst case | Apify $0.0534 (10 records $0.0401 + 1 website run $0.0133); model $0.10 |
| Caps | `max_apify_usd` 0.25, `max_model_usd` 0.10 (proposed defaults; hard ceilings $1 / $0.50) |
| Never | LeadOcean, Firecrawl, new companies, outreach, contact enrichment |

**B · Qualify LISA candidates with existing grounded facts:**

- **B1:** free `strategy_plan` with `signal_id` for each LISA candidate (handoff). Review only, with no `strategy_run` unless separately approved.
- **B2:** `verify_plan` with `selection: {plan_id}` on the handoff discovery's leads. The plan shows `reused_evidence` and buys only the remaining gaps.
- **Caps:** as A, $0.25 / $0.10. Expected spend is at most A's, because LISA-settled dimensions are not bought.

**C · Discover 25 new ICP companies, then 25 more only if the first succeeds:**

- **C1:** `strategy_plan` with `requested_count: 25`, `strategy: apify_only`, `max_apify_usd: 0.50`.
  - For the B2B + hiring mission this signs $0.328: job search $0.101, 50 records $0.200, 2 website runs $0.0267.
  - At $0.25 the planner trims the overfetch to 36 candidates ($0.244).
  - Approve with `apify_usd` = the plan's estimate.
- **C2:** only if C1 completes with status `completed` or `completed_with_shortfall`, its spend is settled and within the cap, and no `cache_errors` or charge in `unknown` state is reported. C2 is a new plan with the same request, a fresh approval and the same cap. C1's companies are excluded.
- **Model:** grounded website readings use the platform OpenAI key, as today.

## 8. Deployment requirements (when approved)

1. **Functions:** `lead-pipeline` only, built from this revision with the guarded helper. The shared modules change no other deployed function's behaviour (they are not imported elsewhere).
2. **Secrets:** none added. Keep `APIFY_API_TOKEN` unset. Do not set `DISCOVERY_EVIDENCE_CACHE_ENABLED`. Do not touch the LeadOcean or Firecrawl secrets.
3. **Flags:**
   - All tests (lead-pipeline answers 404/403 otherwise): `LEAD_PIPELINE_ENABLED`, `LEAD_PIPELINE_WORKSPACES=<test workspace>`.
   - Connecting the key (provider-connections answers 404 unless all three are set): `PROVIDER_DISCOVERY_ENABLED`, `PROVIDER_DISCOVERY_WORKSPACES=<test workspace>`, `PROVIDER_APIFY_DISCOVERY_ENABLED`.
   - Verification (A, B): `LEAD_PIPELINE_VERIFY_ENABLED`.
   - Discovery (C): `PROVIDER_DISCOVERY_ENABLED` and `PROVIDER_APIFY_DISCOVERY_ENABLED` (the strategy planner treats Apify as enabled only when both are on); for B2B, `LEAD_PIPELINE_BUSINESS_MODEL_CHECK=enabled`.
   - Leave unset: `LEAD_PIPELINE_SYNC_RUNS` (rollback only), `LEAD_PIPELINE_COMPANY_SEARCH`, `LEAD_PIPELINE_SIGNALS_ENABLED`, `DISCOVERY_EVIDENCE_CACHE_ENABLED`. No change to any LeadOcean flag or secret.
   - Correction: the first version of this section (commit b6924dd) left out `PROVIDER_DISCOVERY_ENABLED` and `PROVIDER_DISCOVERY_WORKSPACES`.
4. **Migrations:** the two listed in §6 must already exist (confirm read-only). The evidence cache is not required.
5. **Workspace connection:** the owner connects their own Apify key in Integrations → Lead data providers. `provider-connections` already verifies Apify keys.
6. **Rollback:** redeploy `lead-pipeline` from `00e2cb8`. Note that the old code reads the platform token, so leave it unset; discovery then reports Apify unavailable.

## 9. Purchase-readiness checklist

Detailed purchase-day steps, the read-only Brain TEST SQL checks, the actor compatibility script and the A/B/C1/C2 ceiling reconciliation are in `docs/integration/atlas-readiness/`.

- [x] Discovery uses the workspace's own Apify connection; no platform token; no cross-workspace use (tested)
- [x] Approval, authorisation, allowlist and reviewed build, ceilings, ledger, idempotency and failure handling on both paths (tested; sync-path build pin added)
- [x] Website reading bounded at 100 pages per run; every batch priced and inside the one approval (tested)
- [x] LISA V2.2 reuse preserved (tested)
- [x] Evidence cache not needed for A–C (flag stays off)
- [ ] Deploy `lead-pipeline` from this revision (needs approval)
- [ ] Confirm read-only that the connections and checkpoints migrations exist on Brain TEST
- [ ] Buy Apify; create a key, ideally restricted to the six allowlisted actors; connect it in the workspace (owner)
- [ ] Free schema re-read of the six pinned builds with that key (see §3)
- [ ] Confirm `APIFY_API_TOKEN` is unset on Brain TEST
- [ ] Approve A; then B; then C1; then C2 only after C1 passes its gate
- [ ] After the first website run, compare the billed compute against the $0.01334 per-run assumption
- [ ] Decide on the redundant Firecrawl secret only after confirming its remaining readers (LISA uses `LISA_FIRECRAWL_API_KEY`; the legacy and Radar tools still read `FIRECRAWL_API_KEY`). Not changed here.
