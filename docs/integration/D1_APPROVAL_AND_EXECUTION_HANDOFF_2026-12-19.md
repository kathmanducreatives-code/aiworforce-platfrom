# D1: consolidated approval and execution handoff (Account 2, 2026-12-19)

- **Branch:** `claude/d1-discovery-readiness` (from R2 `db2eba1d`).
- **Revision 2:** adds the stored-record interface that ORION reads (Account 1,
  `ORION_D1_EVALUATION.md` §5 at `9fdcba76`). The deploy target is now **`a1ab8baa`**, which carries
  three write-side fixes, and there is a new approval **A2b** for lisa-monitor. See §5a.
- **Scope:** Brain TEST `jekgwafobrzamoupehnn`; Northwind workspace `b808bdab-224a-4dff-84e1-35273cd2b2d7`.
- **Supersedes:** §6 (costs) of `D1_DISCOVERY_READINESS_2026-12-19.md`. The cost basis is corrected in §2.
- **Method:** every fact below was read live, read-only, on 2026-12-19. Secret values were compared
  by digest only and never printed or requested.

## 1. Approvals needed (five, independent unless noted)

| # | What | Exact scope | Change | Rollback |
|---|---|---|---|---|
| **A1** | Temporary model-spend ceiling | **Project-wide** secret on `jekgwafobrzamoupehnn`. Each workspace is metered separately (30 days), so the higher ceiling applies to every workspace on Brain TEST. 30-day spend today: Northwind **$0.2534**, LISA Fixture $0.0443, others $0. Production is not affected. | `MODEL_SPEND_CEILING_USD` 0.25 → **0.50** | Set it back to 0.25 (§3 explains the consequence). |
| **A2** | Deploy `lead-pipeline` | One function on Brain TEST. Deployed today: 550d2e32 (v19). Target: **`a1ab8baa`**, which is the reviewed `db2eba1d` plus two guarded changes: hand-off leads get `lead_candidates.signal_id`, and a publisher's host is never stored as a company's domain. M-1 not applied; atomic writes off. | `scripts/test-env/brain-test deploy-fn --ref a1ab8baa --confirm jekgwafobrzamoupehnn lead-pipeline` | `scripts/test-env/brain-test deploy-fn --ref 550d2e32 --confirm jekgwafobrzamoupehnn lead-pipeline` |
| **A2b** | Redeploy `lisa-monitor` | One function on Brain TEST. Deployed today: v24 at `0b8a6d75`. Target: **`a1ab8baa`**. The bundled code differs only in the two D1 fixes, plus `monitoringInstructions.exclusionKind`, which this function never reaches. Fix 1: a date LISA derived from "3 months ago" is stored with `occurred_at` null and basis `unknown`, not `source_reported`. Fix 2: a newswire's or newspaper's host is never stored as the company's domain. No cap, flag or provider setting changes. | `scripts/test-env/brain-test deploy-fn --ref a1ab8baa --confirm jekgwafobrzamoupehnn lisa-monitor` | `scripts/test-env/brain-test deploy-fn --ref 0b8a6d75 --confirm jekgwafobrzamoupehnn lisa-monitor` |
| **A3** | Northwind Apify connection | Northwind only. The key is stored in Vault through the app (Settings → Providers → Apify), by the owner. No project secret; `APIFY_API_TOKEN` stays unset. | Owner creates an Apify key, ideally restricted to the 6 allowlisted actors (minimum `apify/website-content-crawler` + `harvestapi/linkedin-company`), and connects it. | Disconnect in Settings → Providers. Revoke the key at Apify. |
| **A4** | Per-stage run approvals (in app) | Each paid step separately; see §4. | Signed approvals in the UI. | Not needed: each is one bounded run. |

**Dependencies:**
- **A2 must come before A3 is used.** The deployed 550d2e32 ignores workspace keys and never buys
  Apify.
- **A2b must come before stage 1** if ORION is to rely on LISA's event dates. Without it, stage 1
  still runs within the same caps, but a relative provider date would be stored as
  `source_reported`, and ORION would read it as a real event date.
- **A1 is needed only for ORION** (stage 5) and any chat turn. LISA, ATLAS hand-offs and
  verification do not go through the chat ceiling (§2).

**No migration and no other secret change.** Recurring monitoring stays off:
`LISA_V2_SCHEDULE_ENABLED` is unset, and the scheduler refuses with `lisa_v2_schedule_disabled`,
which a test pins.

## 2. Cost reconciliation (corrected)

**What the global ceiling actually meters.** `authorizeModelSpend` sums `lead_model_calls` for the
workspace over 30 days. It is called only by pilot-chat, run-agent, orchestrate, run-lead-action,
daily-brief, setup and draft generation.

- **lisa-monitor and lead-pipeline never write `lead_model_calls`, and never consult the ceiling.**
  Their model spend is bounded by their own caps instead.
- **My earlier $1.75 proposal double-counted** LISA and ATLAS model spend against a ceiling that
  cannot see it.

| Stage | Bounded by | Worst case | Counted by the global ceiling? |
|---|---|---|---|
| 1 LISA (plan `613fe2de`) | Project caps: `LISA_RUN_MAX_TOTAL_USD` 0.12, `LISA_RUN_MAX_MODEL_USD` 0.03, 12 requests, 6 pages. The plan bound is 2 searches + 6 reads. | Firecrawl 14 credits = **$0.07** + model **$0.03** = **$0.10** (estimate passes the $0.12 cap). Platform **8 credits** (1 per search, 1 per page read; balance 36). | No |
| 2 ATLAS hand-off × ≤ 5 | Mission compiler: Luna, 4,000 max output tokens, no escalation. Two strategy-advice calls at ≤ 300 tokens. | ≤ ~$0.02 per hand-off → **≤ $0.10**; **≤ $0.20** if every call takes one transient retry. Apify **$0** (`qualify_company`, count 1). LeadOcean ≤ 5 records per company (free-plan credits, 953 left). | **No.** These calls are not recorded in any ledger either; they show only as `gpt_call_telemetry` lines in the lead-pipeline logs (§6, gap G1). |
| 3 Verification (≤ 5 accounts) | Signed approval caps: Apify **$0.25**, model **$0.10** (hard $1 / $0.50). Model calls are capped by count (`caps.modelUsd / GROUNDING_WORST_USD`). | **$0.35** | No |
| 4 Decision-makers | Display only | **$0** | — |
| 5 ORION (2 chat turns) | Global ceiling. Routed calls are capped at $0.05 each (`AGENTORY_ROUTE_MAX_USD_PER_CALL`), at most 8 per turn. | Observed worst turn on TEST **$0.0194** (largest single call $0.0147). Theoretical bound 8 × $0.05 = $0.40 per turn. | **Yes** |

**Pilot worst case** (realistic bounds, transient retries included):
$0.10 + $0.20 + $0.35 + $0.04 = **$0.69 USD**, plus 8 platform credits and ≤ 25 LeadOcean records.
The earlier $1.77 assumed $0.20 per hand-off and $0.15 per chat turn, both wrong.

**Why $0.50 is the smallest justified ceiling:**
- Northwind has spent **$0.2534**, so a $0.50 ceiling leaves **$0.2466** for chat.
- That covers 12 turns at the worst observed cost, or about 100 typical turns ($0.002–0.005), so
  ORION's 2 turns plus operator turns fit comfortably.
- Under the purely theoretical $0.40 turn, it still allows at least one full turn. The ceiling is
  checked before each turn, so it can never be exceeded by more than one turn.
- **$0.35** would leave $0.097, enough for ORION alone but with little slack. Choose $0.35 to
  minimise exposure; choose $0.50 so that one longer ORION turn or a repair does not block the
  pilot midway.

## 3. Restoring the ceiling to $0.25 afterwards

- **Northwind:** chat is refused again with 429 `model_spend_refused` until its 30-day sum falls
  below $0.25.
  - Assuming about $0.03 of pilot chat, the sum is about $0.283.
  - The oldest spend rolls off on 12-28 (−$0.0111), 01-01 (−$0.0101) and 01-02 (−$0.0149).
  - **Chat returns around 2027-01-02** if nothing else is spent. Every extra chat dollar pushes
    that later.
- **Other workspaces:** unaffected while under $0.25 (LISA Fixture is at $0.0443).
- **LISA, ATLAS and verification:** unaffected either way, since they do not consult the ceiling.
- **Alternative:** keep $0.50 until 2027-01-02, then restore it. Chat would not be blocked, and the
  extra exposure is limited to that window.

## 4. Deployed bundle and plan safety (verified)

- **lisa-monitor:**
  - v24 is deployed from **`0b8a6d75`**, and `deploy-status` reports the same bundle as the
    baseline `db2eba1d`. The source differs only in plan-drafting code (`exclusionKind`) that
    lisa-monitor does not bundle.
  - It contains V2.2 commits `a706838c` (canonical reads, ATLAS evidence reuse, cost ceiling),
    `6f608a5e` (historical regressions) and `f40c4b64` (unresolved headline names are kept for
    reading).
  - **Not runtime-proven:** no LISA run has happened since V2.2 was deployed. All four hosted runs
    show `model_usd` 0, so source reading has never run hosted.
- **The D1 rehearsal against the deployed tree:** the 5-test rehearsal, copied into a `0b8a6d75`
  worktree, passes 5/5.
- **Plan `613fe2de`** (draft, stamped `lisa-instructions-2`, matching the deployed
  `PLAN_INSTRUCTIONS_VERSION`), run offline through the deployed handler with Northwind's real
  Company Brain:
  - It passes the target and instruction checks.
  - It plans **2 plant-only queries**: "manufacturer announces new manufacturing plant United States"
    and "manufacturer expands production capacity new facility jobs United States". There is no
    warehouse or distribution query, `not_collected` is empty, and the cost estimate is within caps.
  - It reserves **1 credit per search** under idempotency key `lisa:plan:613fe2de…:<request>:<i>:<query>`.
- **One plan defect (not blocking, Account 1's code):** `target.job_titles` contains the Brain's
  hiring goals ("Account Executive", "Dispatch Manager", a sentence about hiring). LISA does not use
  `job_titles` for expansion queries (confirmed above). D1 uses `buyer_personas` only.

## 5a. Stored-record interface ORION reads (Account 1 §5): status at `a1ab8baa`

| ORION reads | Requirement | Status | Evidence |
|---|---|---|---|
| `lead_candidates.signal_id` | Set on **every** hand-off lead. | **Fixed (`787d5c08`).** Before, `strategy_run` wrote the link only on the run plan (`task_plans`), never on the lead. Now the hand-off's canonical id reaches every inserted lead. A hand-off that meets an existing lead links it only if that lead has no signal; another signal's link is never overwritten. | integratedAcceptance N5 (every persisted lead), `d1StoredRecordInterface.test.ts` (insert, link, no overwrite, no link without a hand-off). Both fail on the old code. |
| `signal_events.occurred_at` + `occurred_at_basis` | `source_reported` only when the source gave the date. | **Fixed (`787d5c08`).** A date derived from a relative provider date (precision `approximate`) now stores `occurred_at` null, basis `unknown` and `lisa.event_date` null; it is kept only as `lisa.approximate_date`. A date written in the text, read from the page, or published as an exact date stays `source_reported`. `lisa.date_precision` and `lisa.date_basis` are now recorded. The table constraint (basis unknown ⇔ occurred_at null) always holds. | `d1StoredRecordInterface.test.ts` (3 date tests) |
| `normalized_value.lisa.company.domain` | The company's own domain, never the source's host. | **Fixed (`a1ab8baa`).** Source reading used to accept a model-stated domain just because it equalled the page's host, for example `prnewswire.com` on a wire release. Now a domain supported only by the host is kept when the host is not a wire service and the quoted passage names it, i.e. the company's own site. A domain the passage states is kept as before. | `d1StoredRecordInterface.test.ts` (wire, newspaper, own site, stated) |
| `raw.agentory_pipeline.company_verification.verdict` / `verified_at` / `stale` | Keep; verdict ∈ qualified / pending / rejected. | **Unchanged and confirmed.** `verify_run` writes `verdict` (`verdictOf`) and `verified_at` (`verifyExisting.ts:493`). A discovery update keeps the verification, marking it `stale: true` once it is older than the freshness window (`persistRows.ts`). | existing verifyExisting and persistRows tests |
| `lead_candidates.fit_score` | ATLAS's stored fit. | **Unchanged and confirmed.** It comes from `rank.score` in `projectPipelineLead`. | — |

**What is stored on TEST today** (read-only, 17 Northwind signals):
- **No company domains.** `lisa.company.domain` is empty on all 17, so no publisher domain is
  stored.
- **6 rows are `source_reported`.** They predate V2.2 and recorded no date precision, so they cannot
  be reclassified without a write. None of them is eligible for a hand-off.
- **Rows created by D1** follow the fixed rules once A2b is deployed.

**Judgement call for Account 1:** a relative provider date with day precision ("2 days ago") is
treated as exact (`parseRelativeDate`, unchanged since V2.2), and so is stored as `source_reported`.
Only coarser relative dates ("3 months ago") are `approximate`. Tell me if ORION needs day-level
relative dates treated as unknown too.

**Remaining items (not D1-blocking, owned by Account 1):**
- separating `buyer_personas` from the Brain's hiring `job_titles` in plan building;
- the mission-level `commercial_assessment` capability key.

## 5. New blocker found and fixed on this branch: B6

- **The problem:** lead-pipeline has accepted `signal_id` since the Signals recovery, but **no
  client ever sent it**. The discovery panel existed only inside a chat confirmation card, so a LISA
  signal could not be handed to ATLAS from the app at all, and chat is refused under B1.
- **The fix (commit `ac00813c`):** a **"Qualify with ATLAS"** button on canonical signal cards.
  - It offers one company (`requested_count` 1) and sends `signal_id` on plan and run.
  - It is hidden for fixtures, legacy radar rows, unnamed companies and signals LISA marked a
    confirmed mismatch.
  - The server gate and the owner/admin signed approval still decide.
- **Tests:** `tests/frontend/signalAtlasHandoff.test.ts` (3 tests). The frontend type-check is
  unchanged at 23 known errors, and eslint is clean.
- **No hosted deploy is needed.** The Brain TEST UI runs locally:

  ```bash
  BRAIN_TEST_UI_PORT=8101 ~/Projects/agentory-d1/scripts/test-env/brain-test ui --discovery
  ```

  `--discovery` sets `VITE_STRATEGY_DISCOVERY=true`. The button was not checked on screen, because
  the page needs your sign-in.

## 6. Spending-control gaps to know before running

- **G1: ATLAS planning model calls are unledgered.**
  - `gptStructured` is called without `onModelCall`, so `strategy_plan` model spend appears only as
    `gpt_call_telemetry` log lines, not in `lead_model_calls`, and the global ceiling does not
    count it. It is bounded by token caps (≤ ~$0.02 per plan).
  - **D1 stop rule:** read the lead-pipeline logs after hand-off #1. Stop if its telemetry totals
    more than $0.05.
  - Fix later: pass `onModelCall` into an execution ledger.
- **G2: transient model retries.** `gptStructured` retries transient failures (`gpt_transient_retry`).
  That is not an automatic retry of a paid *provider* step, but it can double a model call's cost.
  It is included in the worst case above.

## 7. Staged D1 execution instructions

All counts below are **maxima**. Run stage by stage. Before each paid step, a person approves that
step only.

**Stop and report on any of:**
- an estimate over its cap, or any `cost_cap` / `budget_refused`;
- a provider error;
- `persist_failed` > 0;
- an event without an original `https` source URL;
- a hand-off or verification for any workspace but Northwind;
- a write outside the expected tables;
- an unknown or unverified price;
- a capability blocker such as `apify_not_connected` or `handoff_unavailable`.

Nothing is retried automatically.

### Stage 0: preconditions (read-only)
1. `brain-test deploy-status --ref a1ab8baa lisa-monitor lead-pipeline`: both must be CURRENT once
   A2 and A2b are done. Read-only state on 2026-12-19:
   - lisa-monitor v24 at `0b8a6d75`;
   - lead-pipeline v19 at `550d2e32`;
   - **pilot-chat v35 at `6b869e7`** (Account 1's R3, deployed 02:56 today).
   pilot-chat is Account 1's function and this handoff does not deploy it.
2. Snapshot: Northwind `workspace_credit_balances` (balance 36, reserved 0), counts of
   `signal_events`, `accounts`, `lead_candidates`, `provider_usage_ledger` and `lisa_scan_runs`.

### Stage 1: LISA one-time scan (approval: owner/editor, in app)
1. Start the local TEST UI (§5) and sign in as the Northwind owner.
2. Signals → plan *"Monitor United States manufacturing with 10–200 employees"* (`613fe2de`, Once,
   expansion, plants only). Check the card says Once, 8 credits, plants only. **Approve**, then
   **Run once**.
3. **Accept only if:**
   - the `lisa_scan_runs` row for `plan:613fe2de…` has status `ok`, `partial` or `empty`, credits ≤ 8,
     `counts.cost.total_usd` ≤ 0.12 and `persist_failed` = 0;
   - the credit balance dropped by exactly the run's credits, and reserved is back to 0;
   - every new `signal_events` row has an original `source_url` and an `occurred_at_basis`;
   - every warehouse or distribution item carries `prospect_status = not_a_prospect`;
   - (with A2b) no new row has `occurred_at_basis = 'source_reported'` while
     `normalized_value->'lisa'->>'date_precision' = 'approximate'`;
   - no new row's `lisa.company.domain` equals its source host or a wire-service domain.
4. An empty result is a valid outcome. Report it; do not re-run without a new approval.

### Stage 2: ATLAS identity hand-offs (needs A2; owner/admin per company)
1. In Signals, use **Qualify with ATLAS** only on events whose card is not a mismatch, **at most
   5**, in order of the LISA assessment.
2. The plan opens with `requested_count` 1. Read the plan: strategy, LeadOcean records ≤ 5, Apify $0.
   An owner/admin **approves that one plan**.
3. After the **first** hand-off, read the lead-pipeline logs (`gpt_call_telemetry`) and stop if the
   total is over $0.05 (G1).
4. **Accept only if:**
   - the account is created or reused with no duplicate lowercased domain;
   - the run plan records the signal;
   - LeadOcean records charged ≤ the approved number;
   - LeadOcean people are shown as **provider-reported, unverified**;
   - **every** `lead_candidates` row of the hand-off run (`plan_id` = the run plan) has
     `signal_id` = the signal handed off (needs A2 at `a1ab8baa`).
5. A server refusal (`handoff_not_verified`, `handoff_icp_mismatch`, `handoff_excluded`) is a
   correct outcome. Report it; do not work around it.

### Stage 3: company verification (needs A2 + A3; owner/admin)
1. Leads library → select the ≤ 5 accounts from stage 2 → **Verify** → read `verify_plan` (free).
   Apify ≤ $0.25 and model ≤ $0.10, unless set lower.
2. An owner/admin **approves the plan** → `verify_run`.
3. **Accept only if:**
   - `provider_usage_ledger` is within the approved caps;
   - each lead has `company_verification`, with unknown and conflicting evidence kept as gaps;
   - domain, geography, employee range, industry and business model each have an outcome, either
     established or "unknown";
   - exclusions are applied.
4. On `apify_not_connected`, stop (A3 is missing).

### Stage 4: decision-makers (no spend)
Show only LeadOcean-reported people whose title matches the Brain's `buyer_personas` (CEO, Founder,
Operations Director, Head of Operations), labelled *"role reported by LeadOcean, not verified"*. No
email or phone lookup, no enrichment, no outreach.

### Stage 5: ORION recommendations (needs A1)
**Dependency (Account 1's approval, not part of this packet):** ORION's D1 corrections live on
`claude/orion-d1-evaluation` at `9fdcba76`. They cover verification-tier ordering, "up to N" as a
maximum, verified-only recommendations, the `signal_id` trigger link and "product fit: not
assessed". Without that pilot-chat deploy, stage 5 runs on R3 (`6b869e7`), which ranks by stored fit
alone (Account 1's findings F1–F9). Run stage 5 after Account 1's deploy, or accept R3's behaviour
and check the answer by hand against the rules below. Those rules match what Account 1's checker
enforces.

1. In chat (Northwind), ask ORION for **up to three** recommendations from the verified companies,
   with evidence references.
2. **Accept only if:**
   - zero to three companies are named, each with `[E#]` references to stored evidence;
   - for each, the company eligibility (verification outcome), the buying trigger (LISA event, date
     basis, verification level), the buyer fit (provider-reported or unknown) and **product fit:
     not assessed** are shown separately;
   - nothing is called "qualified" or "verified" beyond what the stored evidence says;
   - no outreach is proposed as an action.

### After the pilot
Restore `MODEL_SPEND_CEILING_USD` (§3), produce the read-only acceptance report, and leave the Apify
connection and the lead-pipeline deploy as the owner decides.
