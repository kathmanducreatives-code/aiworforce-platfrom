# ATLAS full discovery: pre-billing acceptance (offline), 2026-12-23

> **Synthetic data only.** Every company in this report is synthetic: `syn-` LinkedIn pages, `.example`
> domains, `_synthetic: true`, dataset `broad-discovery-synthetic-v1`. **No result here was discovered
> live, and none is real-world evidence.**
>
> - Apify spend: **$0**.
> - LeadOcean spend: **0 records**.
> - Paid model calls: **0** (the interpreter reading is a recorded-shape fixture).
> - External provider requests: **0** (`globalThis.fetch` is replaced and asserted unused).

## 0. Branch and references

| Item | Value |
|---|---|
| Branch | `claude/atlas-full-discovery-acceptance` (worktree `~/Projects/agentory-atlas`) |
| Base | Account 1 `9905b762` (merge of `claude/agentory-audit-roadmap-64uq8n`), which contains work commit `29a1719a` and named-company fix `6c93d839`. All three verified as ancestors. |
| Commits on top | `88231173` broad acceptance; `faaba1d0` hand-off contract; the porting commit before them; this report |
| Predecessor | `claude/discovery-offline-acceptance` (`c5a3af26`). It **conflicts with Account 1 in 7 lead-pipeline files**, because both lines fixed refusal reporting and the observation clock. This branch **supersedes** it on top of Account 1's line: Account 1's versions are kept, and only the redaction fix below is added. |

**Defect in Account 1's refusal reporting, fixed here**
- Its `failureReason` redacted any run of 32 or more characters. That turned Apify's error type
  `not-enough-usage-to-run-paid-actor`, the most likely cause of the AmericanMaid refusal, into `[redacted]`.
- It also let email addresses through.

`failureReason` now uses `safeProviderMessage`:
- it removes tokens, keys, Bearer values, JWTs, `key=value` secrets, URL query strings, emails and long
  mixed letter-and-digit ids;
- it keeps hyphenated error types.

The transport reads Apify's `{error:{type,message}}` envelope. Function names are unchanged.

## 1. The discovery pipeline: audit

Trace for an ICP request (`lead-pipeline` → `leadPipeline/service.ts` → `strategy.ts` → `multiProvider.ts`):

| # | Step | Code | State |
|---|---|---|---|
| 1 | ICP text → mission contract | `missionContract/interpret.ts` + `compile.ts` (model reading; Account 1) | **Implemented, tested.** The exact request keeps US HQ, manufacturing **or** industrial distribution (one either/or requirement), 10–200 (all REQUIRED), the three exclusions, and B2B (preferred). |
| 2 | Discovery plan (signed) | `strategy.planStrategy`, `planToken` | **Implemented, tested.** Company-first seed is `apify.linkedin_company_search`, then `apify.linkedin_company_record`. |
| 2a | Company-first switch | `LEAD_PIPELINE_COMPANY_SEARCH` | **Off by default, and NOT set on Brain TEST** (secret names read 2026-12-23). An ICP-only request is refused there today. |
| 2b | Provability gate | `strategy.judge` | **By design, the exact request is refused** unless the owner allows review-only: "no approved tool in this plan can establish industry" (nor any industry exclusion). |
| 3 | Company search | `apifyDiscovery.discoverFirmographicCompanies`; `harvestapi/linkedin-company-search`, build **0.0.21**, short mode | **Implemented, never run live through this path.** Input uses required filters only (`locations`, `industryIds` 25/1187/49/1178, `companySize` 1-10/11-50/51-200), never a name query. **≤100 rows per plan; no pagination** (`startPage`/`takePages` are in the reviewed schema but never sent). |
| 4 | Result collection | `apifyRuns` async ledgered invoker + HTTP transport | **Implemented, tested** (reserve, start, poll, dataset, receipt). |
| 5 | Normalisation | `normalizeLinkedInCompanyCandidate` | **Implemented, tested.** Short-mode rows carry **no size band**; industry is "unsafe". |
| 6 | Dedupe | slug in discovery; one target per LinkedIn page for records; `leadKey` (domain, else page) | **Implemented, tested.** Overlapping pages and legal-name variants collapse; same-name different companies stay separate. |
| 7 | Identity and company record | `readCompanyRecordsCached`; `harvestapi/linkedin-company`, build **0.0.46** | **Implemented, tested offline.** Proves identity, HQ and size band. **Blocked live**: the AmericanMaid start was refused, cause unknown. |
| 8 | D1 eligibility | shared evidence engine | **Implemented, tested.** Geography and size are proven by the record. **Industry is never proven**, so every broad lead stays `pending`. |
| 9 | D2 assessment | `commercial/companyAssessment.ts` + `discoveryBridge.ts` | **Implemented offline, not wired.** |
| 10 | Opportunity score | `commercial/opportunityScore.ts` | **Implemented offline, not wired.** The pipeline's own rank (`ranking.ts`) is what runs today. |
| 11 | Persistence | `persistRows` → `accounts` / `lead_candidates` | **Implemented, tested offline.** Pending leads are saved for review; rejected ones are not. |
| 12 | Hand-off | `signalHandoff` (LISA→ATLAS, **implemented**); `atlasHandoff` (ATLAS→product, **new, offline**); ATLAS→LISA (**new builder; LISA intake missing**) | Partial |
| 13 | Decision-makers | `commercial/accountDecisionMakers.ts` | **Implemented offline, not wired; never run.** |
| 14 | Cancellation | `apifyRuns.abortRun` | **Implemented, not reachable**: no handler calls it. |

**Approvals and budgets** (verified):
- Every plan is HMAC-signed.
- A run needs `plan_hash`, the Apify amount and the token.
- Every Apify run reserves its worst case before it starts.
- A definite 4xx releases the reservation. A 5xx, 429 or lost start is counted at its worst case and is
  never re-started.
- The per-run `maxTotalChargeUsd` equals the step's worst case.
- The ceiling shrinks the plan; it never overspends.

**Actor pins and prices:**

| Actor | Build | Prices |
|---|---|---|
| company search | 0.0.21 | $0.001 start + $0.002 per short-mode company (catalogue card read 2026-11-20; recorded receipt `company_search_empty`) |
| company record | 0.0.46 | $0.00005 start + $0.004 per company (recorded receipt `company_record_one`) |

**Neither price was re-verified against Apify today.**

## 2. What existed before vs. what was built

**Existing before:**
- the whole lead-pipeline chain above, including company search behind its flag;
- named-company lookup (`6c93d839`);
- the LISA→ATLAS hand-off;
- D2 modules (criteria strength, assessment, ORION brief, shared assessment, decision-makers);
- ORION recommendation cards (Account 1);
- Account 1's refusal reporting and observation clock;
- my D1/D2 offline suites.

**New in this task:**

| Area | Files |
|---|---|
| Broad synthetic universes (14 kinds; 10 / 100 / 1,000; overlapping and empty pages) | `tests/fixtures/discovery-synthetic/broadDiscovery.ts` |
| Broad world: real handler, company-first on in **test deps only**, request counter on the real transport | `tests/edge-functions/discovery/broadWorld.ts` |
| Broad acceptance (26), scale and budget (5), enrichment planning (13), hand-off (6) | `atlasBroadDiscovery`, `broadScale`, `enrichmentPlanning`, `productHandoff` tests |
| Refusal redaction fix on Account 1's line | `leadPipeline/runErrors.ts`, `apifyRuns.ts` |
| D2 improvements | `personaFor` rejects past roles (Former / Ex- / Retired / a closed year range). The assessment lists proven mandatory passes, and a provider-only pass stays pending. The bridge flags provider labels that match an exclusion (provider-reported, never a rejection). The score gives partial eligibility credit and caps provider-flagged companies at 19. |
| Hand-off contract v1 + ATLAS→LISA request builder | `commercial/atlasHandoff.ts`, `ATLAS_PRODUCT_HANDOFF_CONTRACT.md` |

## 3. Independent lead discovery: the exact request, offline

> "Find 100 US-based B2B manufacturing and distribution companies with 10–200 employees. Exclude consumer
> retail, recruitment agencies and cryptocurrency businesses."

1. **Plan without review-only:** refused, 409 `plan_blocked`, because industry and the exclusions can't be
   established. **Nothing is bought.**
2. **Plan with review-only:** `ready`, `apify_only`.

   | Step | Rows | Worst case |
   |---|---|---|
   | company search | 100 | $0.201 |
   | company records | 100 | $0.40005 |
   | **Total** | | **$0.60105** |

   Limitations shown:
   - `fuzzy_source`;
   - `unverifiable_requirement` (industry and the exclusions);
   - `budget_limited`.
3. **Run (100-company universe, ground truth: 40 should be eligible on size and HQ).**

   **Funnel:** 100 rows → 10 duplicates dropped → **90 distinct companies** → 90 records bought →
   **0 qualified, 75 needs verification, 15 rejected**.

   **The outcome reported to the user:**
   - shortfall 100;
   - "No company is qualified yet: 75 candidates need verification on industry, company size band, geography."

   **How each kind ended against ground truth:**
   - **Wrong country, too large, conflicting evidence:** rejected, all 15, with reasons such as "is outside
     United States" and "declared size band 1001-5000 is outside 10-200".
   - **Valid companies:** geography and size pass on the record; industry and the exclusions stay unknown.
   - **No size band, or a 2–10 band:** size unknown. A 2–10 band straddles the floor, so it is never rejected.
   - **Incomplete (no HQ):** geography unknown.
   - **Wrong industry, and the excluded retail, staffing and crypto companies:** they end with *exactly
     the same status as valid ones*. **The engine can't tell them apart from labels.**
   - **Same name, different company:** a separate lead.
   - **Legal-name variant:** merged with its company.
4. **Persistence:** 75 pending leads written; rejected ones are not written.
   - No contact data.
   - `employeeCount` is null: the band is evidence, never turned into a count.
   - Every pass cites record evidence.
   - Nothing reaches the outreach queue.
5. **Replay:** re-running the same approved plan buys nothing and returns the same companies.
6. **D1→D2:** every saved lead assesses `pending`. Scores are ≤49, tier "needs verification".
   - The retail, staffing and crypto companies are flagged "possible exclusion reported by a provider".
   - They rank below clean candidates and are capped at 19. They are not rejected.

**Shortage handling:** the engine never fabricates. A request for 100 delivers 0 qualified, 75 for review and
15 rejected, and it says so. The ceiling of 100 rows per plan is the binding limit.

## 4. Scale: synthetic 10 / 100 / 1,000 (measured on the real handler)

| Measure | 10 | 100 | 1,000 |
|---|---|---|---|
| Provider requests (fake Apify) | 8 | 8 | 8 |
| Starts / status reads / dataset reads | 2 / 4 / 2 | 2 / 4 / 2 | 2 / 4 / 2 |
| Search rows returned | 10 | 100 | **100** (cap) |
| Duplicates dropped (dedupe rate) | 0 (0%) | 10 (10%) | 10 (10%) |
| Distinct companies | 10 | 90 | 90 |
| Qualified / needs verification / rejected | 0 / 8 / 2 | 0 / 75 / 15 | 0 / 75 / 15 |
| Qualification rate / review rate | 0% / 80% | 0% / 83% | 0% / 83% |
| Database writes (lead rows) | 8 | 75 | 75 |
| Planned worst case | $0.60105 | $0.60105 | $0.60105 |
| **Fixture spend** (receipts at fixture prices) | $0.06105 | $0.56105 | $0.56105 |
| Ledger | 2 settled | 2 settled | 2 settled |

**What the scale run shows**
- **1,000 is not reachable.** One plan reads at most 100 rows. A second plan for the same ICP buys the same
  first 100 rows again (test S3).
- **Projected cost of 1,000.** If pagination existed: 10 search batches and about 950 records
  ≈ **$5.81** at fixture prices ($2.01 search + $3.80 records). That is a projection, not a measurement.
- **$0.25 ceiling (1,000 universe):** the plan shrinks to 38 search rows and 38 records.
  - Worst case $0.22905; actual $0.21705.
  - Results: 0 qualified, 29 pending, 6 rejected.
- **Partial failure:** search succeeded, records failed with a 5xx. The search spend stands, the records are
  counted at their worst case, and nothing becomes eligible.
- **Cancellation:** a search outliving the request returns 202 and is aborted. The next request adopts it
  and doesn't restart it. `abortRun` is not reachable from any handler.
- **Replay protection:** the same plan costs $0. A 429 or 5xx at start is counted at its worst case
  ($0.201) and is not re-started even after a second approval. A lost start response leads to one purchase.
- **Uncontrolled retries:** none, in any scenario.

## 5. Enrichment and decision-maker readiness

**The ATLAS pipeline:**
- People steps (`apify.company_employees`, `leadocean.people_by_domain`) are planned only when the request
  asks for people.
- They run after company verification.
- LeadOcean is off in the flags, and Apollo is disabled (403 on 2026-10-30).

**The D2 account-based decision-maker path, tested offline with a stub provider (13 tests):**

| Scenario | Behaviour |
|---|---|
| Persona criteria | every word of the persona must match; abbreviations resolve; Head of Operations ≠ Head of Sales |
| Multiple candidates | capped at the approved number; the over-limit ones are counted, not kept |
| No match | an empty result at its real cost; nothing invented |
| Stale employment | **fixed:** Former / Ex- / Retired / a closed year range never matches |
| Conflicting affiliation | a different employer domain is dropped |
| Missing contact | email and phone are never requested or kept; a missing name stays null; every role is "reported, not verified" |
| Unknown cost | refused before any call |
| Insufficient budget | refused before any call; a charge above the cap stops the run and is recorded at its real value |
| Duplicates | a replay returns the settled result; a failed attempt is never retried automatically |
| Approval | forged, missing or changed-plan tokens are refused before any call |
| **Gap** | a company whose eligibility is only *pending* counts as "actionable", so people search could be planned for it. Recommendation: require `eligible` before paying for people. |

**Readiness:** the logic is ready offline. It is **not wired**, has **no live provider validated** (LeadOcean
flag off, Apollo disabled), and **must not be enabled** before company eligibility can actually be proven.

## 6. Cost basis

All dollar figures are **fixture prices**: recorded receipts plus the 2026-11-20 catalogue card. **They are
not a verified current Apify price list.**

The first live check must read the actual `pricingInfo` from the run receipt; the transport already stores it.

## 7. Tests

| Suite | Result |
|---|---|
| Full edge suite (`deno test tests/edge-functions`) | **11,152 passed, 0 failed** (Account 1 base reported 11,054) |
| Discovery offline suites (`tests/edge-functions/discovery/*`): D1 25, D2 18, broad 26, scale 5, enrichment 13, hand-off 6 | **93 / 93** |
| `providerFailureReason` | 5 / 5 |
| Type-check: lead-pipeline, lisa-monitor, pilot-chat, provider-discovery, run-agent | **0 errors** each |
| Frontend (`deno test tests/frontend`) | 938 passed, 5 failed — the same 5 node-only `.cjs` tests that fail without this work |

One `deno check` error remains in Account 1's test fixture `mrleFixtures.ts` (TS2352). It is present
without this work too; tests run with `--no-check` as everywhere else.

### 7.1 Full run on this branch

Run 2026-12-23 on the commit before this report: edge 11,152 / 0 (1m21s); frontend 938 / 5 (pre-existing); `deno check` 0 errors for the five functions. External provider requests during every offline suite: 0.

## 8. Account 1 dependencies

See `ATLAS_PRODUCT_HANDOFF_CONTRACT.md` §7:
- ORION reading `signal_id`;
- "qualified" wording;
- size band versus `employee_count`;
- industry pending in ORION;
- the exclusion-label flag;
- LISA intake for ATLAS→LISA;
- the Brain taxonomy match.

The hand-off contract has no consumer yet.

## 9. Before live Apify validation

**Required before any paid call:**
1. Owner, in the Apify console (free):
   - the plan's usage limit is not reached;
   - the token is a full API token;
   - both actors (`harvestapi/linkedin-company`, `harvestapi/linkedin-company-search`) can run on the account;
   - builds **0.0.46** and **0.0.21** exist.
2. Approval to deploy lead-pipeline from this branch (refusal reasons readable). Rollback `6c93d839`
   (the live v25).
3. **Named-company step first** (`D1_APIFY_LIVE_ACCEPTANCE_PLAN.md`): AmericanMaid, one lookup and one
   record. Worst case $0.0241, about $0.0081 expected.
4. **Only then, broad discovery,** at the smallest size:
   - approval to set `LEAD_PIPELINE_COMPANY_SEARCH=true` on Brain TEST (a secret change);
   - a plan with `requested_count` 5 and the Apify ceiling at **$0.05**: about 10 search rows ($0.021) plus
     10 records ($0.04005), worst case ≈ $0.061; ceiling $0.07;
   - review-only acknowledged;
   - verify that the real short-mode row layout, the dedupe, the record layout and the receipt prices
     match the fixtures;
   - record the rows as new fixtures.
5. **Stop rules:**
   - any refusal, uncertain charge or spend above the approved amount;
   - any company presented as qualified when its industry is unproven.

## 10. GO / NO-GO

| Question | Verdict |
|---|---|
| Is the offline engine stable and safe to point at a paid provider for a **minimal** check (one named company, then a 5-company broad search) once §9 holds? | **GO** |
| Is the Discovery Engine ready to deliver **qualified** leads from a broad ICP? | **NO-GO** |
| Is it ready for 1,000-company or repeated broad runs? | **NO-GO** |
| Is decision-maker enrichment ready? | **NO-GO** |

**Why the broad ICP is NO-GO:**
- No approved step can prove an industry or an exclusion, so every broad lead stays *needs verification*.
- Excluded companies look the same as valid ones.
- Company-first discovery is off on TEST.

**Why scale is NO-GO:** there is no pagination, a re-run re-buys the same first page, and there is no
user-facing cancel.

**Why enrichment is NO-GO:** it is not wired, no provider is validated, and pending companies count as
actionable.

**What would change the broad verdict:** an approved industry and exclusion proof step. The website
business-model check exists for B2B; an industry equivalent is needed. Plus pagination with cross-plan
dedupe, a reachable cancel, and the Account 1 items in §8.
