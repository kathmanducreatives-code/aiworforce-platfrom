# Hosted offline acceptance plan — unified integration (2026-12-24)

Status: **DEPLOYED 2026-12-24** (lisa-monitor v31, lead-pipeline v26, pilot-chat v40). Acceptance complete — results in §10 (no-spend) and §11 (approved model checks).
Target: Brain TEST `jekgwafobrzamoupehnn` only. No production, no `launch/hardening`.

## 1. Candidate

| | |
|---|---|
| Branch | `claude/agentory-intelligence-integration` (pushed) |
| Candidate | **`08d81031`** = `73f1f2cf` + test-only commit (Signals demo fixtures, lint ratchet) |
| Function bundles | identical to `73f1f2cf` bundles except the `// GENERATED … @ <sha>` header and `BUILD` stamp (verified, 0 diff lines for all three) |

Ancestry verified (all ancestors of the candidate): Account 1 product tip `11bbd747`, discovery `cb84ed93` / `3063bed2`, UI line `c04a82f5` (#296–#301), `6c93d839`, `c5a3af26`, `d9388e71`, `91d7b07f`, `a289898f`, `6b869e7e`, `59df3147`, `e46620fd`, `d0ec685c`, `9905b762`, `29a1719a`, and every commit the eleven hosted functions were built from.
Not included (deliberately): `codex/premium-ui-latest-intelligence` `4fab41ec` (PR #302, superseded by `73f1f2cf`) and `codex/application-typography` `8d3248b9` (PR #303, typography only).

Checks on the candidate line: edge suite 11,171 passed / 0 failed; app tsc ratchet 23/23 (baseline); **eslint ratchet 1259/1259** (was 1262, CI-blocking, now fixed); vite build OK.

## 2. Which functions need deployment

Method: each hosted function was downloaded (`supabase functions download --use-api`; deployed functions are single-file esbuild bundles), the candidate was bundled with the same script (`scripts/test-project/build-pilot-chat-bundle.mjs … brain-test`), and the two were diffed with header/`BUILD` lines stripped.

| Function | Hosted | Built from | Candidate vs hosted | Decision |
|---|---|---|---|---|
| **lead-pipeline** | v25 | `6c93d839` | Real: provider-refusal reporting (`failureDetail` / `chargeNote` / `apifyErrorMessage`, `earlierChargeUncertain`), observation clock. 3 commits. | **DEPLOY** |
| **lisa-monitor** | v30 | `d0ec685c` | Real: `c9de49a4` — no unsupported urgency wording, out-of-target-geography country is a stated −15 deduction, unknown-date wording | **DEPLOY** |
| **pilot-chat** | v39 | `c2b0c9d5` | Real: ORION D2 assessment read model + recommendation cards, discovery bridge / opportunity score, LISA→ATLAS structured target, refusal reporting, evidence clock. 23 commits, 31 graph files. | **DEPLOY** |
| daily-brief | v23 | `550d2e32` | Module order only (same code) | no deploy |
| workforce-dashboard | v6 | `550d2e32` | Module order only (same code) | no deploy |
| company-brain-memory | v21 | `49df27c1` | `built_at` only | no deploy |
| generate-company-brain-draft | v19 | `76da2f30` | `built_at` only | no deploy |
| provider-connections | v14 | `5ffda067` | `built_at` only | no deploy |
| run-radar-scan | v23 | `cc292449` | Adds unused cost constant `signal_source_read: 1` | no deploy |
| setup-company-brain | v19 | `76da2f30` | Adds unused cost constant `signal_source_read: 1` | no deploy |
| run-monitoring-scan | v23 | `cc292449` | Real drift (LISA V2.2, business-model facets) but **unreachable on TEST**: only caller is `run-monitoring-tick` (not hosted) and no cron job schedules it (`cron.job` has only credit release + stuck-run sweep) | no deploy — out of scope; noted drift |
| agent-collaboration | — | — | Not hosted; not invoked by the app (see §5) | **do not deploy** |
| run-agent / orchestrate | — | — | Not hosted; app references pre-date this work and are unchanged | no change |

So the old three-function plan is confirmed **on evidence**, not by default: exactly lead-pipeline, lisa-monitor, pilot-chat.

## 3. Deployment sequence (on approval only)

Order: leaf before caller, so each step is independently correct if the next is not taken.

1. **lisa-monitor** — self-contained; the change is to scoring/wording.
2. **lead-pipeline** — its response shape for refusals gains `failureDetail` text; pilot-chat at v39 already renders the `stopped` string as-is, so it is safe before step 3.
3. **pilot-chat** — consumes both; carries the ORION recommendation cards the new frontend renders.

Per step:
```bash
node scripts/test-project/build-pilot-chat-bundle.mjs <out>/<fn> <fn> brain-test   # from 08d81031, clean tree
head -1 <out>/<fn>/supabase/functions/<fn>/index.ts                                   # must say @ 08d81031…
supabase functions deploy <fn> --project-ref jekgwafobrzamoupehnn --use-api --workdir <out>/<fn>
```
Then confirm the new version number and `verify_jwt = true`, and the smoke check in §8 for that function, before the next step.

## 4. Rollback references

| Function | Roll back to | Source commit | Rebuild check |
|---|---|---|---|
| lisa-monitor | v30 | `d0ec685c` | rebuilt bundle = hosted bundle, **0 diff lines** |
| lead-pipeline | v25 | `6c93d839` | **0 diff lines** |
| pilot-chat | v39 | `c2b0c9d5` | **0 diff lines** |

Two equivalent routes: redeploy the downloaded hosted bundle as-is (copies kept in the session scratchpad), or rebuild from the commit with the same script (proven byte-identical apart from the header/`BUILD` stamp). Rollback order is the reverse: pilot-chat → lead-pipeline → lisa-monitor.

## 5. agent-collaboration

- **Not required.** The frontend never invokes it; `CollaborationBoardView` mentions it only in a comment and is mounted only on `src/pages/dev/CollaborationPreview.tsx` with fixtures.
- **Not deployable within the constraints.** Its tables and RPCs (`agent_handoff_decide`, etc.) live in a *held* migration, `supabase/migrations-held/20261112120000_agent_collaboration.sql`, which is not installed on Brain TEST (verified read-only: no `agent_handoff*` objects). Deploying it would need a hosted migration — excluded.
- Exposure, if it were ever installed: `verify_jwt = true`; answers 409 unless `AGENT_COLLAB_ENABLED=true` **and** `LISA_V2_ENABLED=true` (`AGENT_COLLAB_ENABLED` is not set on TEST); `board`/`atlas_plan` need membership, `propose`/`decide`/`lyra_draft`/`atlas_launch`/`atlas_sync` need editor/admin/owner (re-checked in-transaction for `decide`); `atlas_report` requires the service key. It uses the service role internally for reads, so the membership check is the only tenant boundary — that would need its own review before activation.

## 6. Database compatibility and flags (read-only checks)

- **Migrations:** no migration file was added or changed in `supabase/migrations` or `supabase/migrations-held` since any of the three hosted commits. No migration is required.
- **Objects:** all 56 tables/RPCs referenced by the three functions' module graphs exist on Brain TEST except `discovery_evidence_cache` — referenced by `leadPipeline/evidenceCache.ts`, gated off by `DISCOVERY_EVIDENCE_CACHE_ENABLED` (unset), from a held migration, and **already referenced identically by hosted v25**. No new gap.
- **Environment variables:** no new variable read by pilot-chat or lisa-monitor. lead-pipeline's graph names `ANTHROPIC_API_KEY` / `LOVABLE_API_KEY` (shared model-provider modules); the hosted v25 bundle contains the same references — no change in behaviour, and both stay unset.
- Relevant flags present on TEST (names only, values not read): `LEAD_PIPELINE_ENABLED`, `LEAD_PIPELINE_WORKSPACES`, `LEAD_PIPELINE_VERIFY_ENABLED`, `PROVIDER_APIFY_DISCOVERY_ENABLED` (A3a), `PROVIDER_DISCOVERY_ENABLED`, `ATLAS_SYNTHETIC_ONLY_WORKSPACES`, `LISA_V2_ENABLED`, `LISA_FIXTURE_MODE`, `LISA_FIXTURE_WORKSPACES`, `AGENTORY_ORION_EVIDENCE_CONTEXT`, `MODEL_SPEND_CEILING_USD`, `MODEL_SPEND_ENFORCEMENT`. **Absent:** `LEAD_PIPELINE_COMPANY_SEARCH`, `AGENT_COLLAB_ENABLED`, `APIFY_API_TOKEN`, `FIRECRAWL_API_KEY`.
- **No secret or flag change is needed for this deployment.**
- Open item carried from D1: `MODEL_SPEND_CEILING_USD` is 0.50 and must go back to 0.25 (separate approval).

## 7. Frontend TEST preview

- Launch entry `agentory-integrated-brain-test` (port 8103) runs the repo's own `scripts/test-env/brain-test ui --discovery` from `~/Projects/agentory-integrated`: Brain TEST URL + publishable key from Keychain injected as process env (never written to disk, never the secret key), `VITE_STRATEGY_DISCOVERY=true`. Started and checked: app boots on Brain TEST, no console errors. The owner signs in themselves.
- Launch entry `integrated-signals-design` (port 5196) runs the Signals design harness with mock data.

## 8. Acceptance scenarios (hosted, offline — no paid provider calls)

All on workspace Northwind `b808bdab-…`, signed in as the TEST owner. "Offline" = no Apify, LeadOcean or Firecrawl call. Scenarios marked **[model]** make a capped OpenAI call via pilot-chat (existing spend ceiling applies); run them only with approval, or skip.

**A. Redesigned interface (no backend writes)**
- A1 Signals → Monitoring: plans list, statuses, plan detail with "Your instructions" row; a pre-contract plan shows it cannot be approved; Run controls do not fire without approval.
- A2 Mission card footer shows `mission-estimate` text; Workforce dashboard loads.
- A3 Signal detail shows "Qualify with ATLAS" only with Strategy Discovery on.

**B. LISA (lisa-monitor v31)**
- B1 Fixture-mode scan for Northwind (`LISA_FIXTURE_MODE` / `LISA_FIXTURE_WORKSPACES`): signals are stored with no urgency wording the source doesn't support; a foreign-site event shows "Outside your target geography … (−15)"; an undated event says the date is unknown.
- B2 A plan without `instructions_version` is refused by run_plan (`plan_instructions_invalid`), shown in the UI.

**C. ATLAS (lead-pipeline v26)**
- C1 `strategy_plan` for a named company → plan + priced estimate, **not run**.
- C2 `verify_plan` for a saved lead → plan hash + max cost, **not run**.
- C3 Refusal path with no Apify token: run refuses with the exact safe reason and "nothing was charged"; provider ledger shows $0.
- C4 Synthetic-only workspace guard (`ATLAS_SYNTHETIC_ONLY_WORKSPACES`) still refuses live providers.

**D. Company Brain**
- D1 Brain loads; ORION/LISA read the approved Brain (no function change — regression only).

**E. ORION (pilot-chat v40)**
- E1 **[model]** "Which leads should we prioritise?" → recommendation cards beside Evidence, eligibility / opportunity / product fit kept apart, LISA events linked by stored domain.
- E2 Draft-only chip on ORION drafts; nothing sent.

Pass criteria for every scenario: no 5xx, no provider-ledger row with a charge, no outreach/enrichment/delegation, spend snapshot (`scripts/test-env/d1-spend-snapshot.sh`) unchanged except approved [model] calls.

## 9. Explicitly out of scope

Apify activation or any paid provider call; secret/flag changes (including the ceiling restore); hosted migrations; agent-collaboration; run-monitoring-scan; production; merges into `launch/hardening`; closing PR #302.

## 10. Results (2026-12-24)

**Deployment** (approved; in order): lisa-monitor v30→**v31**, lead-pipeline v25→**v26**, pilot-chat v39→**v40**. For each: the hosted bundle, downloaded after deploy, is byte-identical to the candidate built at `08d81031`; `verify_jwt = true`; an unauthenticated POST gets 401; a CORS preflight gets 200, so the function boots. The other eight functions are unchanged.

**No-spend acceptance** (TEST owner on Northwind, preview `agentory-integrated-brain-test`):

| Scenario | Result |
|---|---|
| A1 Signals → Monitoring | PASS — 26 real plans; the 10 the DB shows without `instructions_version` (2 approved, 8 drafts) are flagged "drafted before explicit instructions"; "Run once" is disabled on them |
| A2 Dashboard / redesign | PASS — dashboard, agents and executive brief load |
| B lisa-monitor `status` / `signals` / `weekly` (member reads, no model/provider) | PASS — 200; 8 signals, weekly digest 2 items; mode provider, schedule off, emergency stop off |
| B1 new urgency / geography wording | EXPECTED, NOT YET VISIBLE — the stored Dec 19 signals keep their scan-time `why_now` (`relevance_recomputed: false`). Relevance is recomputed only when the Brain fingerprint changes; new wording appears on the next scan or after a Brain change |
| D1 Company Brain | PASS — loads active, owner can edit. Note: "View only" flashes while the role query loads (`useWorkspaceRole` defaults to viewer); pre-existing |
| E ORION history | PASS — past conversations render; opening one makes no function call |
| Lead Library | PASS — 10 accounts, verification UI present; no function call on load |
| Spend | PASS — last 3 h: 0 provider-ledger rows, 0 lead model calls, 0 LISA runs, 0 credit transactions |

**Held (each makes a capped OpenAI call):** C1 `strategy_plan`, C2 `verify_plan` (both interpret the request with a model), E1 ORION recommendation cards.
**Not run by design:** B2 server-side `run_plan` refusal — a check that wrongly passed would start a real Firecrawl scan (`LISA_FIRECRAWL_API_KEY` is set and mode is `provider`); covered by unit tests.

**Observations, pre-existing and not from this deploy:**
- `tool-availability` is not deployed on Brain TEST, so the app's call fails CORS.
- In Workforce Chat's empty state, the rotating example prompts overlap the last suggestion card.

## 11. Approved model checks (2026-12-24)

Approved by the owner in chat. No `strategy_run` or `verify_run`; approval tokens returned by the plans were not used.

| Scenario | Result |
|---|---|
| C1 `strategy_plan` — "Qualify AmericanMaid Plastics Inc. as a lead for us" | PASS — 200, plan `ready`, 2 Apify steps, worst case $0.0241 Apify / 0 LeadOcean; interpretation recognises the named company ("identity to be researched"); not run. "Ready" because Northwind's own Apify connection row is still `connected` |
| C2 `verify_plan` — lead Wisconsin Aluminum Foundry | PASS — 200, plan hash + approval token; 5 criteria with source (user-explicit geography/industry/size, Brain-policy exclusions Consumer retail and Crypto), a per-criterion "why unproven" gap list, company record marked `buy` (planned, not run). Called twice (second time only to read the full body) |
| E1 ORION "Which of our saved leads should we prioritise this week, and why?" | PASS — 10 recommendation cards (`orion-rec-1…10`) beside Evidence; eligibility (D2), opportunity and product fit shown apart; "no trigger stored" freshness; nothing called qualified ("0 qualified leads"); next step is ATLAS verification needing approval with its priced worst case; sources are stored records, "no live web search" |

**Spend:**
- Model-spend meter (Northwind, 30 d): $0.25345 → **$0.26309** (+$0.00964 = ORION's 3 calls). Ceiling 0.50.
- The 3 lead-pipeline interpretation calls (C1 ×1, C2 ×2) are not in the meter. They are recorded only in function logs, which the Management API logs endpoint did not return, so they are unmeasured here (each is capped by the per-call route limit).
- Provider ledger: 0 new rows. Credits: 19, unchanged. Credit transactions: 0. LISA runs: 0. Apify: $0. LeadOcean: $0.

**Environment note:** midway, the preview crashed with two copies of React ("reading 'useEffect'"). Cause: this worktree's `node_modules` is a symlink to `agentory-d1`, and the `agentory-d1` dev server on :8101 re-optimised the shared `.vite/deps` cache. Restarting the :8103 server fixed it; the app itself is not affected.

## 12. Spend ceiling restored (2026-12-24)

Approved by the owner: `MODEL_SPEND_CEILING_USD` 0.50 → **0.25** on Brain TEST. The new value was confirmed by the secrets API digest; 40 secrets, no other change. Enforcement is `enforce` and the period is 30 days, per workspace.
Effect: Northwind's 30-day meter is $0.26309, so its metered model calls (ORION chat, ATLAS planning) are refused before any model call until older calls age out — about **2027-01-01 06:40 UTC** if no new calls are made. Rollback: set the value back to 0.50.
