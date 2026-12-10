# ATLAS — Apify purchase-day checklist (2026-12-10)

Code revision: `b6924dd8c06c699155ea57753f47f854fd645620` on `claude/atlas-workspace-apify-discovery`. These are docs only. Nothing here is deployed or approved.

Files in this folder:
- `brain-test-schema-checks.sql`: read-only schema checks for Brain TEST (`jekgwafobrzamoupehnn`). The whole script runs inside `begin transaction read only … rollback`.
- `actor-compat-check.sh`: GET-only checks of the six actors, made with the purchased key. Nothing is started or billed.

## 1. Before buying (read-only, from your Mac)

1. Run `brain-test-schema-checks.sql` against Brain TEST, either in the SQL editor or with `psql -f`.
   - Every row in the `ok` column should be `true`.
   - Row 16 is informational: the evidence cache should be absent, which is fine.
   - A `false` in rows 1–14 means migration `20261027120000` (connections, usage ledger, Vault RPCs) or `20261031120000` (checkpoints) is missing or different. Stop there; applying a migration needs its own approval.
   - The final info queries only count rows: connections and ledger rows per provider and state, and in-flight Apify reservations. In-flight Apify reservations should be 0.
2. Confirm that `APIFY_API_TOKEN` is not set on Brain TEST (Dashboard → Edge Functions → Secrets). The new code ignores it. The rollback build (`00e2cb8`) would read it.

## 2. The six actors

All six were reviewed on 2026-11-21 (`actorBuilds.ts`). Runs start with `build=<pinned number>`. Apify build IDs were not recorded; the script reads them from the account.

| Key | Actor | Pinned build | Input fields we send (any other key is refused before spending) | Price used by the planner | Used in |
|---|---|---|---|---|---|
| apify_linkedin_company_details | harvestapi/linkedin-company | 0.0.46 | companies, searches | $0.004/company + $0.00005/start | A, B, C |
| apify_linkedin_job_search | harvestapi/linkedin-job-search | 0.0.62 | jobTitles, locations, maxItems, company, workplaceType, employmentType, experienceLevel, salary, under10Applicants, easyApply, postedLimit, industryIds, functionIds, sortBy, geoIds, page | $0.001/job + $0.001/start | C (hiring mission) |
| apify_linkedin_company_search | harvestapi/linkedin-company-search | 0.0.21 | scraperMode, maxItems, searchQuery, locations, industryIds, companySize, startPage, takePages | $0.002/company + $0.001/start | only if `LEAD_PIPELINE_COMPANY_SEARCH` is on (keep it off) |
| apify_linkedin_company_posts | harvestapi/linkedin-company-posts | 0.0.54 | targetUrls, maxPosts, postedLimit, postedLimitDate, includeQuotePosts, includeReposts, scrapeReactions, maxReactions, scrapeComments, maxComments, commentsPostedLimit, contextCountry | $0.002/post + $0.00005/start; $0.001 if the run returns nothing | ICP-walk signals only (off) |
| apify_linkedin_profile_posts | harvestapi/linkedin-profile-posts | 0.0.86 | same as company posts | same as company posts | ICP-walk signals only (off) |
| apify_website_content | apify/website-content-crawler | 0.3.107 | startUrls, crawlerType, maxCrawlDepth, maxCrawlPages, maxResults, saveMarkdown, saveHtml, removeCookieWarnings | compute: ≤ $0.01334 per run (1 GB × 120 s × $0.40/CU), ≤ 100 pages | A, B, C |

Access requirements:
- The key must be able to read `GET /v2/users/me`; Connect/Verify calls exactly that.
- The key must be able to run the four actors that A–C use. Allowing all six is simpler and costs nothing extra.
- If you create a token restricted to specific actors, check that `/users/me` still works with it (step 3 of §3). If it does not, Connect fails, nothing is stored and nothing is billed. Use an unrestricted key for the test workspace instead.
- The harvestapi actors are pay-per-event. They need a paid plan or prepaid credit that allows pay-per-event actors.
- The four actors A–C need cost at most $0.83 together (§4), so a $5 monthly credit covers all four tests.

## 3. Purchase day (all free)

1. Buy the plan and create an API key. Never paste it into chat, a file or a ticket.
2. Run the compatibility check on your Mac:
   ```
   read -rs APIFY_TOKEN && export APIFY_TOKEN
   bash docs/integration/atlas-readiness/actor-compat-check.sh
   unset APIFY_TOKEN
   ```
3. Read the output:
   - The `token` line must show a user. If it shows FAILED, Connect/Verify would fail with this key.
   - Each actor shows its current tagged build. If the tag has moved past our pin, that is fine: we keep running the pinned build.
   - When tag = pin, the script compares the build's input schema with our fields. Any `MISSING` means do not run that actor. Re-review the build and change the pin together with `inputKeys`, the simulator and the tests, never alone.
   - The pricing line should match the table above. If a price went up, the planner under-estimates. The ledger and `maxTotalChargeUsd` still cap the real charge, but re-price before approving.
   - `NOT ACCESSIBLE` for an actor A–C needs means fix the token permissions first.
4. The workspace owner connects the key in Integrations → Lead data providers → Apify. This needs the three `PROVIDER_*` flags and an approved deployment. The service stores the key in Vault for that workspace only and verifies it with the free `/users/me` call.
5. Then run, with an approval each time: A, then B, then C1, then C2 (§4).

## 4. Spending ceilings — A, B, C1, C2

Every Apify call is reserved in `provider_usage_ledger` before it starts. Every call carries `maxTotalChargeUsd`, and every call is refused once the approved cap would be passed. The "worst case" column is the planner's estimate; the cap is what you approve.

| Test | What it buys | Apify worst case | Apify cap to approve | Model (OpenAI, platform key) | LeadOcean |
|---|---|---|---|---|---|
| A: verify the existing 10 | 10 company records ($0.04005) + 1 website run of ≤ 100 pages for ≤ 33 companies ($0.01334) | **$0.05339** | `max_apify_usd` 0.25 (default; hard max 1.00) | ≤ 10 grounded readings × $0.01 = **$0.10**. Default `max_model_usd` 0.10 fits exactly. | **0**: verification never buys LeadOcean |
| B: qualify the LISA candidates (N ≤ 25) | N records ($0.004·N + $0.00005) + ⌈N/33⌉ = 1 website run. Companies with held LISA V2.2 evidence reuse it. | N = 25: **$0.11339** (N = 10: $0.05339) | 0.25 (default) | ≤ N × $0.01. **If N > 10, set `max_model_usd` = N × 0.01** (≤ 0.50 hard). Otherwise readings past the 10th stay `pending` with "model cap". | **0** |
| C1: discover 25 (hiring + B2B) | job search 100 items ($0.101) + 50 records ($0.20005) + website for ≤ 38 companies in 2 runs ($0.02668) | **$0.32773** | `max_apify_usd` 0.50; approve `apify_usd` = plan estimate. At a 0.25 cap the planner trims to 36 candidates ($0.24373). | ≤ 38 grounding calls ≈ **$0.38** (estimate). This is not part of the USD approval; it is bounded by count: one call per website target. | **0**: `strategy: apify_only`, `max_leadocean_records: 0` |
| C2: 25 more, only if C1 passes | same as C1, a new plan and approval; C1's companies excluded | **$0.32773** | 0.50 | ≈ $0.38 | **0** |
| **Total if all four run** | | **$0.82224** | $1.50 approved in total | ≈ **$1.11** worst case (0.10 + 0.25 + 0.38 + 0.38) | **0** |

Notes:
- The C1 gate for C2: the status is `completed` or `completed_with_shortfall`, spend is settled and within the cap, there are no `cache_errors`, and no charge is left in `unknown`.
- After the first website run, compare the compute Apify billed with $0.01334 per run. If it is higher, raise `WEBSITE_PAGES_WORST_USD` before C2. That is a code change and needs a review.
- The model cost uses a $0.01-per-call estimate on the platform's OpenAI key. Verification enforces it as a USD cap. Discovery bounds it only by count. This commit adds no new OpenAI calls.

## 5. Why a 25-company plan may make two website runs

- The planner over-fetches to absorb rejections. The website step reads up to `min(candidates, ⌈25 × 1.5⌉) = 38` companies, at 3 pages each.
- One run reads at most 100 pages, which is 33 whole companies (99 pages). A company is never split across runs.
- 38 > 33, so the plan prices `⌈38 / 33⌉ = 2` runs: 2 × $0.01334 = $0.02668. Both runs are inside the one approval and the one cap.
- The second run happens only if more than 33 companies survive every earlier check (one per domain, not excluded, record fetched). With ≤ 33 survivors there is one run, and nothing is ever reserved for the second.
- Batches are 1–33 (`idempotencyKey`), 34–38 (`idempotencyKey:b2`). Before each batch starts, the ledger reserves its worst case. If the cap would be passed, that batch is not run; its companies are reported `unknown` with "website batch 2 of 2 not run: its worst case … exceeds the remaining approved …; not read, stays pending". If batch 2 fails, batch 1's pages are kept, batch 2's companies become `unknown`, and nothing is retried.

## 6. What can be tested without a paid actor run

| Step | Paid? | Tested how |
|---|---|---|
| Connect / Verify the key | Free: `GET /v2/users/me` (`paid: false` in the ledger) | Live on purchase day (step 3.4), plus the actor-compat script |
| Key is stored per workspace (Vault), never global | Free | Unit tests (`workspaceApifyDiscovery.test.ts`); SQL checks 9–12 confirm RPC grants and RLS |
| `strategy_plan` / `verify_plan` | No Apify call. One OpenAI interpretation call, plus the advisor unless a strategy is given (cents) | Live after deployment and connection; shows the plan, the estimate and the 2-run pricing |
| Approval / cap / allowlist / build pin / unknown-key refusal / cross-workspace refusal | Free: refused before any request | Unit and simulator tests (10,777 edge tests passing at b6924dd) |
| `verify_run` with nothing to buy (everything already verified) | Free | Live |
| An actual actor start, Apify's receipt, compute billing, and the real input-schema acceptance of the pinned builds | **Paid** | Only by Test A. Its worst case is $0.05339 under a $0.25 cap. |

So Connect/Verify, plan-time readiness and every guard can be confirmed without paying for an actor run. Three things cannot be confirmed before Test A:
- that Apify accepts our input for the pinned builds (the free schema re-read lowers this risk),
- the real receipt and compute cost of the website crawler,
- that a restricted token can actually start runs.

## 7. Still not approved

Each of these needs a separate approval:
- deployment of `lead-pipeline`,
- merging into `claude/brain-v2-integration`,
- any paid provider call,
- migrations,
- secret changes,
- `DISCOVERY_EVIDENCE_CACHE_ENABLED` (stays off),
- any change to actor pins.
