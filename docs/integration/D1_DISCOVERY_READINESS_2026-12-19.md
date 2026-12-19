# D1 real-discovery readiness: early report (Account 2, 2026-12-19)

- **Branch:** `claude/d1-discovery-readiness`.
- **Baseline:** R2 `db2eba1d`.
- **Worktree:** `~/Projects/agentory-d1`.
- **Hosted data:** read-only checks on Brain TEST `jekgwafobrzamoupehnn`, Northwind `b808bdab-…`.
- **No changes:** nothing was deployed, migrated, purchased or changed.

## 0. Headline

**A genuine approved TEST discovery run is possible today for LISA only.** It would use one
already-drafted, stamped expansion plan, an owner/editor approval in the app, and `run_plan`.

Everything after LISA is gated:

| # | Blocker | Kind | Who can clear it |
|---|---|---|---|
| **B1** | **Northwind has used its model-spend ceiling.** 30-day spend is **$0.2534** against `MODEL_SPEND_CEILING_USD=0.25` with `MODEL_SPEND_ENFORCEMENT=enforce`. pilot-chat now refuses every Northwind request with **429 `model_spend_refused`**. That stops chat, plan drafting, the ATLAS hand-off from chat, and **ORION evaluation**. The oldest spend ($0.0111 on 11-28) rolls off on 12-28, which frees only ~$0.008. | Secret / owner decision | Owner: raise the ceiling (a secret change, needs approval). Proposal: $1.00 for the pilot window. |
| **B2** | **lead-pipeline on TEST is 550d2e32, not the reviewed f1a5adfb/db2eba1d.** It still reads the platform `APIFY_API_TOKEN` (unset), so Apify is unavailable either way. Workspace-scoped Apify (058f7cfa), M0's fail-closed probe and the new acceptance work are not live. | Deployment | Approval for `deploy-fn --ref db2eba1d lead-pipeline` (atomic writes stay off; no migration). |
| **B3** | **Northwind has no Apify connection** (only LeadOcean). ATLAS company verification that needs a website or LinkedIn read returns `409 apify_not_connected` before any call. | Provider connection | Owner: create an Apify key restricted to the 6 allowlisted actors and connect it in Settings → Providers. Minimum is `apify/website-content-crawler` + `harvestapi/linkedin-company`. |
| **B4** | **Decision-maker research has no hosted runtime.** `unlock-founders` / `run-lead-action` are not deployed. Both prove the company from a `run-agent` **task result**; `tasks` has 0 rows and `run-agent` is not deployed. They cannot take an ATLAS `lead_pipeline` account as input. | Missing infrastructure | Reviewable adapter only (§4). Not deployable today without new review. |
| **B5** | **No commercial assessment exists.** M0 has primitives only (held M-1, not applied). M1 (mandatory/preferred ICP) and M2 (shared assessment, ORION contract Q-O1–O3) were never started; no branch exists. | Not built | Out of scope today. ORION must work from ATLAS verification outcomes + linked evidence, and must say that no assessment exists. |

## 1. Execution capability matrix

Columns: I = implemented, L = locally tested, D = deployed on TEST, C = configured for Northwind,
A = approval-gated, H = hosted execution-proven.

| Stage | I | L | D | C | A | H | Notes |
|---|---|---|---|---|---|---|---|
| LISA one-time scan (`lisa-monitor run_plan`) | ✅ | ✅ | ✅ v24 @0b8a6d75 (= baseline bundle for LISA) | ✅ `LISA_V2_WORKSPACES`, `LISA_PROVIDER_WORKSPACES` = Northwind; not in fixture list; `LISA_FIRECRAWL_API_KEY` set | ✅ plan must be `approved`; editor+; stamped `lisa-instructions-2` | ⚠️ **Partly.** 4 real Firecrawl runs (12-03, 12-09: 34 credits, 17 events). **All before V2.2**: `model_usd` 0 on every run, so bounded source reading has never run hosted. | Caps: 12 requests, 6 pages, $1 provider, **$0.03 model, $0.12 total**, 30 candidates. Recurring: `LISA_V2_SCHEDULE_ENABLED` unset, so the scheduler refuses. |
| LISA identity (headline names) | ✅ V2.2 `lisa/identity.ts` | ✅ | ✅ | — | — | ❌ | The 12-09 data shows the defect V2.2 fixes ("Technology", "Energy", "Slated", "Group", "Trump Administration", "April Oxbo"). Untested hosted since. |
| Event date vs ingestion date | ✅ `occurred_at` + `occurred_at_basis` | ✅ | ✅ | — | — | ⚠️ | 11 of 17 stored events have basis `unknown`, i.e. no event date. V2.2 source reading is meant to recover dates; unproven hosted. |
| Facility scope (plant vs warehouse) | ✅ `scope.facility_types`, `mixed_use_policy` | ✅ | ✅ | — | — | ❌ | The 12-09 data includes warehouses and distribution centres as expansion. The drafted plans now carry `facility_types:[plant]` and `manufacturing_confirmed`. |
| Credits for LISA | ✅ `ledgerBudget`, credit reserve/finalize | ✅ | ✅ | ✅ balance **36**, reserved 0 | ✅ | ✅ | |
| Signal → ATLAS hand-off (`signal_id` on `strategy_plan`) | ✅ `SignalAtlasHandoffV1`, `qualify_company`, count 1 | ✅ | ✅ (in 550d2e32) | ✅ | ✅ signed plan token, owner/admin, Brain fingerprint | ❌ | No `signal_events` row has `account_id`, so no hand-off has ever run hosted. |
| ATLAS identity resolution / canonical account | ✅ `leadPipeline/identity.ts` (domain-canonical), M0 duplicate-domain listing | ✅ | ✅ | ✅ | ✅ | ⚠️ | 10 accounts / 10 leads from one LeadOcean run (12-04). |
| ATLAS company verification (`verify_plan` / `verify_run`) | ✅ held-fact reuse, authority rules, unknown/conflict kept | ✅ | ⚠️ old bundle | ❌ **B3** | ✅ | ❌ | Ceilings: Apify $0.25 default / **$1 hard**; model $0.10 / **$0.50 hard**. |
| ATLAS business-model check (model) | ✅ | ✅ | ⚠️ | ✅ `OPENAI_API_KEY` | ✅ inside `max_model_usd` | ❌ | Not metered by the global ceiling (has its own cap). |
| LeadOcean (people / titles) | ✅ | ✅ | ✅ | ✅ free plan, 953/1000 left; terms confirmed | ✅ `leadocean_records` in approval | ✅ (1 settled run, 10 credits) | Its titles are **provider-supplied**, never qualification. |
| Decision-maker research (`unlock-founders`, `run-lead-action`) | ✅ (legacy task path) | ✅ | ❌ | ❌ | ✅ | ❌ | **B4.** |
| Commercial assessment | ⚠️ primitives (M0) | ✅ contract lane | ❌ M-1 not applied | ❌ | ✅ design | ❌ | **B5.** |
| ORION evaluation (O1 executive context + R2 ranked-list contract) | ✅ | ✅ | ✅ pilot-chat v34 @db2eba1d | ✅ evidence + executive flags, Northwind only | n/a (read-only) | ⚠️ O1 accepted earlier; **blocked now by B1** | Uses stored fit + verification + `[E#]` evidence; refuses unsupported "verified" claims. |
| Mission safeguards (approval per paid step, idempotency, workspace isolation, caps, no auto-retry) | ✅ per stage (LISA run key, signed ATLAS token, `provider_usage_ledger`, credit keys) | ✅ | ✅ (except ATLAS bundle) | ✅ | ✅ | ⚠️ | There is **no single cross-stage mission runner** on TEST (`orchestrate`, `continue-workflow` and `approve-and-continue` are not deployed). D1 must be run **stage by stage by a person**, which is what the brief asks for anyway. |

## 2. Other findings that affect D1

- **Brain contamination of buyer roles.** The drafted plan `613fe2de` lists job titles
  `Account Executive`, `Dispatch Manager` and a sentence: "Hire 2 Account Executives and 1 Customer
  Success Manager within the next 6 months."
  - These come from the Company Brain's own hiring goals. `buyer_personas` is correct
    (CEO, Founder, Operations Director, Head of Operations).
  - This is in plan building (pilot-chat / `monitoringPlan.ts`), which is **Account 1's area**, so it
    is documented here and not changed. D1 should treat `buyer_personas`, not `job_titles`, as the
    roles to look for.
- **Global ceiling vs. per-stage caps.** lisa-monitor and lead-pipeline enforce their own caps and do
  not call `authorizeModelSpend`, so B1 does not stop them.
  - B1 does stop every chat path. That includes drafting a new LISA plan and asking ORION.
  - Running an **already drafted** plan does not need chat: approve it in the Signals UI
    (`monitoring_plan_decide`), then Run.
- **Stored plan estimate** (plan `613fe2de`, stamped, `once`, expansion, US manufacturing 10–200,
  plant only): ≤ 2 searches, ≤ 6 source reads, ≤ **8 platform credits**, ≤ 14 Firecrawl credits
  (≤ $0.07), ≤ $0.03 model. The project caps bind it to ≤ **$0.12 total**.

## 3. Shortest path to a genuine TEST discovery run today

1. **(No approval needed to prepare.)** This branch: mocked end-to-end tests of
   LISA → hand-off → verification plan → ORION input on the current code (§5 of the handoff).
2. **Approval A (owner, in app):** approve plan `613fe2de` or a fresh equivalent and press Run once.
   This spends ≤ 8 credits and ≤ $0.12. **LISA D1 stage proven.**
3. **Approval B (secret):** raise `MODEL_SPEND_CEILING_USD` (B1) so ORION and chat work again.
4. **Approval C (deploy):** `lead-pipeline` from `db2eba1d` (B2).
5. **Approval D (provider):** connect Northwind's Apify key (B3). Then ATLAS `strategy_plan`
   (hand-off, free plan) → `verify_plan` (free) → `verify_run` within ≤ $0.35, for ≤ 5 companies.
6. **ORION:** ask for up to 3 recommendations over the verified set. It must say that no
   commercial assessment exists (B5).
7. **Decision-makers:** LeadOcean titles only, labelled provider-supplied; or skip. B4 is not
   solvable today without new deployable infrastructure.

Steps 2 and 3 are independent. Step 5 needs 4.

## 4. Decision-maker discovery (B4): what exists and the smallest safe path

- **Exists:** `unlock-founders` (reserve → provider → finalize, capped by the ledger) and
  `run-lead-action` (Workbench actions). Both take `task_id` + `company_key` and prove the company
  from `tasks.result`. Their people search is the harvestapi people actors via `source_with_apify`,
  which also needs Apify (B3).
- **Why it cannot serve D1 as is:** ATLAS writes `accounts` / `lead_candidates`, not `tasks`.
  Pointing these functions at an account would mean replacing their core safety property ("the
  company is in THIS run's results") with a new one: "the account is in THIS workspace and has
  verification evidence". That is a security-relevant change, so it gets a separate review. It was
  not written speculatively today.
- **D1 path without new infrastructure:** the people LeadOcean returns during the ATLAS
  hand-off/run already carry person, title and company association. They are
  **provider-supplied** and are shown only as "role reported by LeadOcean; not verified".
  - Only titles matching the Brain's `buyer_personas` count (CEO, Founder, Operations Director, Head
    of Operations), never `job_titles` (§2).
  - No email or phone lookup (`phone_lookups: 0`), no enrichment, no outreach.
- **Interface needed later:** `unlock_for_account({ account_id })`.
  - Workspace taken from the session.
  - Company proof = `accounts.workspace_id` + a non-rejected `company_verification`.
  - Price from the server catalogue.
  - Idempotency key derived from `account_id` + unlock type.
  - This needs the M0 writer (`patchWithRetry`, owner `atlas_verification`) to write people back.

## 5. Company Brain assessment and ORION (B5)

- **No commercial assessment exists to consume.** ORION O1 + R2 (deployed) reads stored fit,
  verification outcomes and `[E#]` evidence. The R2 ranked-list contract already refuses
  "verified" claims the evidence lacks, and falls back deterministically.
- **For D1, ORION must keep four things apart:**
  - **company eligibility:** ATLAS verification status and reasons;
  - **buying trigger:** the LISA event, its date basis and its verification level;
  - **buyer fit:** a LeadOcean-reported role, or unknown;
  - **product fit:** "not assessed", until M2.
- **What ORION may return:** "up to three" means zero is a valid answer when nothing is eligible.
- **Interface request to Account 1** (request understanding / mission planning; not changed here):
  1. When a mission names "up to N recommendations", pass N as a hard maximum, never a target.
  2. Separate `buyer_personas` from the Brain's hiring `job_titles` in the plan target (§2).
  3. A mission step "assess commercial fit" must render as *not available on this deployment*, not
     as a provider gap. R2 already distinguishes the two; it needs a capability key for
     `commercial_assessment`.

## 6. Live discovery pilot D1: proposal (nothing here is authorized)

**Scope:**
- One-time, Northwind only, US manufacturing expansion.
- At most 5 companies taken past LISA, and at most 3 final recommendations.
- No recurring monitoring, enrichment or outreach.

Each stage starts only after its own explicit approval, and stops on any stop condition (below).

| Stage | Action | Approval | Worst case (hard limit) | Expected |
|---|---|---|---|---|
| 1 LISA | Approve stamped plan `613fe2de` (or a fresh equivalent) in Signals, then **Run once** | Owner/editor in app | **8 platform credits**; Firecrawl 14 credits = **$0.07**; model **$0.03**. Project hard cap **$0.12** total, 12 requests, 6 pages. Balance 36 credits. | 6–8 credits, $0.03–0.06 |
| 2 ATLAS hand-off | For ≤ 5 LISA events the gate accepts (`buildSignalAtlasHandoff` ok): `strategy_plan` (free of providers) → owner approves → `strategy_run` | Owner/admin per company; signed token | Model: ≤ 4 calls per plan × `AGENTORY_ROUTE_MAX_USD_PER_CALL` $0.05 = **≤ $0.20 per plan → ≤ $1.00 for 5**. LeadOcean ≤ 5 records per company (free-plan credits; 953 left). Apify $0, because a hand-off is `qualify_company` with count 1. | ~$0.01–0.02 per plan |
| 3 Verification | `verify_plan` (free) → owner approves → `verify_run` for the ≤ 5 accounts | Owner/admin; signed | Apify **$0.25** (default; hard $1). Model **$0.10** (default; hard $0.50). Total **$0.35**, the provisional figure. | $0.10–0.25 |
| 4 Decision-makers (optional) | Display LeadOcean-reported roles from stage 2 that match `buyer_personas` | None (no spend) | $0 | $0 |
| 5 ORION | Ask in chat for ≤ 3 recommendations over the verified set | Chat (needs B1 cleared) | ≤ 3 calls per turn × $0.05 = ≤ $0.15 per turn; **2 turns ≤ $0.30** | ~$0.01 |

**Worst-case total:**
- **USD: $1.77** ($0.12 + $1.00 + $0.35 + $0.30).
- **Platform credits: 8.**
- **LeadOcean records: ≤ 25.**

**Model share and ceiling:**
- The model share of the worst case is ≤ $1.43.
- Recommended `MODEL_SPEND_CEILING_USD` for the pilot window: **$1.75** ($0.2534 already spent +
  $1.43 model worst case, rounded up).
- Stop after stage 2 if more than $0.25 has been recorded.
- Lowering the stage-2 company count to 3 cuts the worst case by $0.40.

**Pricing not yet measured hosted:** the number of model calls per `strategy_plan` (bounded by
the per-call route cap, not measured). After the first hand-off, read `lead_model_calls`, and stop
if one plan cost more than $0.05.

**Stop conditions (any one ends the pilot; nothing is retried automatically):**
- A budget breach, or `cost_cap` / `budget_refused` > 0.
- Unknown or unverified price status in an estimate.
- An event without an original `https` source URL, or a stored event outside plants-only scope that
  is not marked `not_a_prospect`.
- A hand-off or verification for any workspace other than Northwind.
- Any write to a table outside `lisa_scan_runs`, `signal_events` (+ evidence), `credit_transactions`,
  `accounts`, `lead_candidates`, `provider_usage_ledger`, `lead_execution_calls` or `lead_model_calls`.
- Any `persist_failed` > 0.
- Any approval missing.

**Read-only acceptance per stage** (SQL, run with the `begin read only … rollback` wrapper):
- `lisa_scan_runs` row for `plan:613fe2de…:<request_id>`: status, credits ≤ 8, `counts.cost.total_usd`
  ≤ 0.12, `persist_failed` = 0.
- New `signal_events`: `source_url`, `occurred_at` / `occurred_at_basis`, `lisa.assessment.prospect_status`.
- `workspace_credit_balances`: balance drop = run credits; `reserved_credits` back to 0.
- After stages 2–3: `accounts` with no duplicate lowercased domain; leads with
  `raw.agentory_pipeline.company_verification`; `provider_usage_ledger` within the approval caps;
  `lead_model_calls` sum.

## 7. Handoff

- **Changed files (branch `claude/d1-discovery-readiness`, from `db2eba1d`):**
  - `tests/edge-functions/d1DiscoveryRehearsal.test.ts` (new, 5 tests): the D1 LISA stage through the
    real `lisa-monitor` handler, using Brain TEST's caps and plan shape, plus the LISA → ATLAS gate.
  - This report.
  - **No product code changed.**
- **Local results (offline, no network):**
  - lisa-monitor, LISA, leadPipeline, ORION ranked list, workforce, pipelineStore ownership, signal
    hand-off and model-spend suites: **1,036 passed, 0 failed**. The baseline without the new file
    was 1,031.
  - `deno check` and `eslint` are clean on the new test.
- **The rehearsal confirmed by test:**
  - The stored D1 plan's worst case ($0.10 at 2 searches; $0.12 at 3) is within the hosted caps, so
    Run will not answer `cost_cap`.
  - Each paid call is reserved exactly once, and a replay buys nothing.
  - A warehouse on a plants-only plan is stored only as `not_a_prospect`, and the hand-off refuses it.
  - A large enterprise is refused on the size target (Bayer, ~88,000 staff).
  - A 140-person plant opener becomes a `qualify_company` proposal that requires approval, carries
    original URLs and held facts, and has enrichment and outreach off.
  - A foreign workspace is refused.
- **Migrations required for D1:** none. M-1 stays held; atomic writes stay off.
- **Deployment commands (each needs separate approval; not run):**

  ```bash
  scripts/test-env/brain-test deploy-status --ref db2eba1d lead-pipeline
  ```

  ```bash
  scripts/test-env/brain-test deploy-fn --ref db2eba1d --confirm jekgwafobrzamoupehnn lead-pipeline
  ```

  - **Rollback:** `deploy-fn --ref 550d2e32 --confirm jekgwafobrzamoupehnn lead-pipeline`.
  - lisa-monitor and pilot-chat are already the baseline bundles.
- **Secret change (approval):** `MODEL_SPEND_CEILING_USD` 0.25 → 1.75. Restore it to 0.25 after the
  pilot window.
- **Provider setup (owner):** Apify account → API key restricted to the 6 allowlisted actors →
  Settings → Providers → connect for Northwind. Then run the free actor-build re-check
  (`docs/integration/atlas-readiness/`).
- **Overlap with Account 1:**
  - This branch touches no shared product files.
  - The interface requests are in §5.
  - Files Account 1 owns that D1 depends on: `pilot-chat/index.ts`, `monitoringPlan.ts`
    (buyer-persona contamination), `workforce/mission.ts`, `understandingCompleteness.ts`.
