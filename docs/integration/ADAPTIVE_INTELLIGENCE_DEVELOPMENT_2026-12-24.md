# Adaptive Intelligence Development — milestone record (2026-12-24)

Branch `claude/agentory-intelligence-integration`. Everything below was built and tested **offline**.

**Constraints held throughout:**
- Spend: Apify $0, Firecrawl $0, paid models $0. The $0.25 model ceiling is unchanged.
- Operations: no deployments, no secret or feature-flag changes, no hosted migrations.

**Synthetic data:** every company, page, model reply and search result in the acceptance tests is synthetic. The tests prove *behaviour*. They are **not** evidence of live accuracy.

---

## Priority 1 — Adaptive LISA research planning (`bb383383`)

LISA now plans its research from the Company Brain when a plan is **drafted**.
- **Storage.** The research plan (`lisa-research-1`) is saved in `target.scope.research`.
- **Execution.** The run executes exactly the stored queries.
- **Estimate.** The approved search estimate is counted from the same list.
- **Model refinement.** Optional, behind the code flag `LISA_RESEARCH_MODEL`, which defaults off and is not set on any hosted project.
  - The model can only *replace* drafted queries, never add more.
  - Every rewrite is validated.
- **Legacy plans** keep their approved template queries.

**Acceptance:** five synthetic customers through one code path, plus pilot-chat drafting with the flag on and off. See `tests/edge-functions/_shared/lisa/adaptiveResearch*.test.ts`.

---

## Priority 2 — ATLAS: discover → verify → qualify → assess

### What was missing (found by driving the chain end to end)

| # | Gap | Effect before |
|---|---|---|
| G1 | `verify_plan {plan_id}` refused any discovery with more than 25 companies (`too_many`) | A broad discovery (≈90 saved) could not be verified by its own plan at all |
| G2 | Exclusions stated in the **request** (`checkExcludedTypes`) could only pass on proof that the company is *not* each type | No broad request with exclusions could ever qualify a company; every one stayed pending |
| G3 | The grounder's codes have no "sells physical goods to businesses" value | A B2B manufacturer's validated quote naming business buyers was "not strong enough" over the unstated *delivery* trait, so the consumer exclusion never passed |
| G4 | A provider **label** naming an excluded industry rejected the company (`screenWorkspaceExclusion` failed on *plausible* items) | Rejection by someone else's tag, in discovery, before any evidence was read |
| G5 | The exclusion screen ignored the company's own quote | A self-described staffing agency or crypto firm with a clean business-model code passed |
| G6 | `industryStatus` counted a website that matched the **requested** industry as corroborating the **record's** label | "Corroborated: the LinkedIn record ("Retail") and the website agree" for a manufacturer's site |
| G7 | The D2 bridge marked only record-actor HQ/size/identity checks as proven | Verification's website and record findings reached ORION as *provider-reported*: verified companies looked pending, a website-proven exclusion did not exclude |
| G8 | The D2 bridge assumed `company_facts.industry.value` is a list; after verification it is a string | ORION's assessment read model **threw** on any verified lead |
| G9 | The stored-row → `VerifyLead` mapping was inline in `lead-pipeline/index.ts` | No test could exercise the real mapping |

### What changed

- **Bounded, advancing batches (G1).**
  - `selection: { plan_id, batch: 1–25 }` takes only that discovery's leads still awaiting a verdict: qualification pending and no fresh verification.
  - Leads are taken oldest first. `pickVerificationBatch` in `verifyService.ts` is pure and shared.
  - The plan reports `batch: { size, remaining, after_this }`. When nothing is left it returns `status: "complete"`.
  - A lead whose verification ended *pending* drops out, so the batches always advance.
  - The hosted reader pre-filters in SQL, then applies the same function.
- **One standard for every exclusion (G2).** Where the vocabulary can't decide, a request exclusion is screened exactly like a Company Brain exclusion. The engine uses the company's own proven words and decides consumer exclusions by who the company sells to.
- **Who buys, from the company's own validated words (G3).** A grounded quote validated verbatim that names business buyers (and no consumers) now passes the consumer exclusion. This applies only when the sole unstated traits concern delivery or AI.
- **Evidence, not labels (G4, G5):**
  - a company's own proven statement naming the excluded industry → **rejected**;
  - a provider label alone → **review**, with the reason "not proven";
  - the company's own validated quote mentioning the industry → **review** (mentioning crypto is not being a crypto firm);
  - a provider label **and** the company's own quote agreeing → **rejected**, citing both.
- **Corroboration is of the record's own value (G6).** If the website agrees only with the requested industry, the result is **contested** (review).
- **Verified checks weighed by the existing authority rules (G7).**
  - Fresh-verification checks go through `evidenceAuthority.authorityForEvidence`, the same rules verification used: `li_record_declared_industry` for identity-matched records, and `grounded_website_statement` for grounded readings or Firecrawl.
  - Verified evidence keeps its kind (`website` with its quote, `verification_record`).
  - A stale or superseded verification counts as provider-reported.
- **G8** fixed. **G9:** the mapping now lives in `leadPipeline/verifyLeadRows.ts`, used by the hosted handler and the tests.

### Acceptance (`tests/edge-functions/discovery/broadQualification.test.ts`, 8 tests)

Every step is real code, with fakes only at the provider boundary:
- review-only broad discovery on 40 synthetic companies;
- one Workbench plan;
- batched `verify_plan`/`verify_run` with a fake Apify record, synthetic websites and a synthetic grounder;
- persistence;
- the D2 assessment.

**Proven on this data:**
- 32 saved leads are verified in four batches (10/10/10/2) that cover every lead exactly once. No company record is bought twice. Afterwards the plan reports `complete`.
- **Precision:** every qualified company is a truly valid one, and each rests on a verified HQ, a source-backed or corroborated industry, and a consumer exclusion passed by its own words. No off-ICP kind ever qualifies.
- Consumer retailers are rejected on their own websites.
- Four adversarial cases, where label and website disagree:

  | Case | Outcome |
  |---|---|
  | "Manufacturer" label, sells to homeowners | **rejected** |
  | "Manufacturer" label, a self-described staffing agency | **review** |
  | "Manufacturer" label, self-described crypto mining | **review** |
  | "Retail" label, supplies businesses | **not** rejected by the label |

- D2 marks verified companies **eligible on proven evidence**, with the website quote attached. The disguised consumer is **ineligible**, excluded by the consumer exclusion. Pending companies are never upgraded, and synthetic data stays flagged.
- Only the company-record and website actors run: no LeadOcean, no Firecrawl, no people or decision-maker research. Spend stays within the approved caps. Another workspace is refused.

**What stays pending, and why (honest outcomes, not defects):**

| Company | Why it stays pending |
|---|---|
| Distributors labelled "Wholesale Distribution" | That label doesn't establish *industrial* distribution, and the grounder emits no industry claim |
| Companies with no size band | The record doesn't establish their size |
| Companies with no HQ | The record doesn't establish their headquarters |
| Software companies | "Software" doesn't formally rule out manufacturing |

These are review items. None is falsely qualified.

### Behaviour changes to confirm

1. **Discovery no longer rejects on a provider label that names an excluded industry.** Such companies are saved for review with the reason stated, and verification then decides. Three atlas-sim scenarios (Coinvault) and one unit test from 2026-12-04 were updated. A real batch will have more companies to verify, each bounded and approved.
2. **Request exclusions can now pass.** They are screened against the company's own evidence, with "not an exhaustive check" in the reason, exactly as Company Brain exclusions already were.

### Website readers — evaluation (no provider added)

| Reader | Where | Used for | Transport |
|---|---|---|---|
| LISA source reader | `lisa/providers.ts` (`/v2/scrape`, LISA's own key) | the original source of a signal (event facts) | Firecrawl |
| Legacy business-model verifier | `businessModelVerifier.ts` (route `firecrawl / web_evidence`) | run-agent business-model claims | Firecrawl `/map` + pages |
| ATLAS verification | `leadPipeline/businessModelCheck.ts` (`PageFetcher`, `apifyPageFetcher`) | business model / exclusions in `verify_run` | Apify Website Content Crawler (workspace key) |

**Finding:** the three readers differ only in **transport**. Each turns page text into an evidence registry and runs the same grounded classifier (`groundedClaims.ts`). Each produces items weighed by **one** authority rule, `grounded_website_statement`, whose sources are `grounded_evidence_evaluation` and `firecrawl`. The D2 bridge now uses that rule for all of them.

**Recommendation: consolidate on the existing `PageFetcher` seam, not on a provider.**
1. Keep `PageFetcher` as the only page-reading interface for company websites. `apifyPageFetcher` is one adapter; a `firecrawlPageFetcher` would be a second, using the same ledger, caps and grounding.
2. Move the legacy verifier's page collection behind that interface, then retire its Firecrawl-specific `collect`.
3. LISA's source reader reads *news sources*, not company websites. Keep it separate; its company-level facts already reach ATLAS through `lisa_grounded_company_statement`.

**Not implemented here.** Adding Firecrawl to `verify_run` would change which provider verification calls, and the verify service promises "never Firecrawl". That needs an owner decision on transport and billing (workspace Apify key or platform Firecrawl key), so nothing was changed.

### Remaining blockers (P2)

- **Industry from the website.** The grounder classifies only *who buys*. It emits no industry claim, so a distributor's own words can't establish "industrial distribution". This needs a grounded industry claim, a model-prompt change, so it's left for a decision.
- **Batch scan limit.** The hosted batch reader scans at most 500 pending leads of one discovery. A persistent cursor belongs to Priority 4.
- **Not deployed.** lead-pipeline v26 and pilot-chat v40 run `08d81031`. No hosted behaviour changed.
- **Synthetic only.** No live Apify record, website or grounder output was used.

---

## Priority 3 — Company Brain and ORION: owned by the strategic-intelligence session

**Owner decision (2026-12-24):** Priority 3 is left to the session working on `origin/claude/agentory-audit-roadmap-64uq8n`, the Company Brain Strategic Intelligence branch. This session did only the part that touches none of that branch's files.

### Review of the Strategic Intelligence report

The report is `docs/plans/company-brain/STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` and `…_W5_W6_W9_AND_FEEDBACK_REASONING.md` on that branch, at `0335d8c8`. It already provides:
- **Goal parsing:** goals become objective, targets (industries, places, size, named companies), triggers, metric and horizon (`goalModel.ts`).
- **Concept matching:** matching by industry family, place hierarchy and trigger type rather than by word (`concepts.ts`).
- **Agent-specific context:** a context block per agent with its own priorities and budget (`agentContext.ts`).
- **Shadow recording:** ORION cards and LISA signals record word versus concept matching (W3/W4).
- **Decision learning:** learning from people's decisions (W7/W8), behind a held migration.

**Merge check:** that branch merges cleanly into `b0845d25`. In a scratch copy of the merged tree, all 11,242 edge tests passed. Nothing was merged.

### Delivered here (files that branch does not touch)

**The gap:** ATLAS-verified companies read as *pending* in ORION.
- ORION's read model handed D2 the verification's **checks** without the verification **record**: who decided, which verifier, the identity match and the website reading.
- Without the record, the bridge could not weigh the checks by evidenceAuthority.
- On the synthetic chain, every ATLAS-qualified company showed "eligibility pending" on its ORION card.

**The fix:**
- `evidence/retrieve.ts` selects six more named paths: `decided_by`, `version`, `record.identity`, and the website's `item.status`, `quote` and `url`. It still never reads the whole raw record.
- `orionAssessmentReadModel.ts` passes those fields to the bridge exactly as stored, and only when the verification is current.

**Test:** `tests/edge-functions/discovery/orionVerifiedAssessment.test.ts` (4 tests) runs discover → batched verify → ORION retrieval → D2 read model → cards. It shows:
- ATLAS and ORION agree:

  | ATLAS verdict | ORION (D2) |
  |---|---|
  | Qualified | Eligible on **proven** evidence |
  | Pending | Never eligible |
  | Rejected | Not recommendable, no next step |

- A stale verification, or checks without their record, are never upgraded.
- **The four questions stay apart:**
  - eligibility is proven by ATLAS;
  - product fit stays "not assessed";
  - with no buying trigger stored, the card says so;
  - the next step is LISA trigger research (needs approval), not decision-maker research or outreach.
- Retrieval reads named paths only.

### For the strategic-intelligence session

1. **W5 is mostly delivered by `bb383383` (Priority 1).**
   - The W5 review describes `lisa/collectors.ts` as it was *before* that commit.
   - LISA now drafts a research plan from the Company Brain (`lisa/researchPlan.ts`, `lisa-research-1`) and stores it in `target.scope.research`. The run executes exactly those queries, and the approved estimate is counted from the same list.
   - Objective precedence: plan > declared triggers > other Brain fields > generic.
   - Optional model refinement is behind `LISA_RESEARCH_MODEL`, off by default, and can only replace queries.
   - **Suggested scope for W5:** feed `lisaResearchIntents` (goal places, industries and deadlines) into `researchPlan.ts` as one more objective source, rather than into `planQueries`.
2. **W6 ordering will see more eligible companies.** D2 now reads ATLAS-verified companies as eligible on proven evidence (`b0845d25` and this change). Expect W3 shadow data on TEST to show more companies that are eligible but have no trigger.
3. **Evidence and exclusion rules changed in Priority 2 (`b0845d25`).**
   - A provider label naming an excluded industry now leads to review, not rejection.
   - Request exclusions are screened against the company's own evidence.
   - Anything that learns from rejections (F1, `decisionLearning.ts`) should treat a verification rejection as the company's own evidence, not a label.
4. **Overlapping files:** `lisa/types.ts` and `pilot-chat/index.ts` change on both branches and merge without conflict.

---

## Priority 4 — Scalable discovery

### What was missing (measured on the synthetic broad chain)

| # | Gap | Effect before |
|---|---|---|
| S1 | One company search per discovery, at most 100 companies (`PIPELINE_ACTORS` cap); re-running it returns the same 100 | A discovery could never reach company 101; "find more" bought the same 100 again |
| S2 | A company already in the workspace was bought again: record, website, people. It was also saved over its stored verification | A second run of the same 40-company search spent the same $0.237 for 0 new companies |
| S3 | Decision-makers were bought for every company not *disproven*, including companies whose eligibility was still **pending** | Paid people research ran before eligibility was known (benchmark X1: 3 LeadOcean records where 2 were needed) |
| S4 | No way to stop a discovery | — |
| S5 | The discovery checkpoint table and the evidence cache are **held** migrations | No durable continuation and no record reuse on any hosted project |

### What changed

**Bounded paging (S1, `leadPipeline/discoveryWalk.ts`):**
- A broad company search is walked as **slices** of the same search, one approved plan per slice of at most 100 companies:
  - slice 1 is the whole search, unchanged (the same hash as before);
  - after that, one of the request's own industry IDs crossed with one of its own size bands.
- A slice can never widen the search: `sliceInput` refuses any value outside the request.
- A search that returns fewer rows than its maximum is **exhausted**. One that returns its maximum is **saturated**: the walk reports that more companies may exist there and moves on. It does not split further by location.
- No page parameter is assumed, because the actor's paging is not verified.

**Persistent continuation:**
- The walk's state is stored on its run plan, in `task_plans.plan.lead_pipeline.walk`: an existing JSON column, so no migration.
- It is loaded by `walk_id`, which the frontend already sends, one per chat card and strategy.
- The **next slice is bound into the plan hash**. An approval for page k is refused (`plan_changed`) once the walk has moved on, so a page is never bought twice.
- When nothing is left, the plan returns `status: complete` and buys nothing.

**Cross-plan deduplication (S2):**
- A company the workspace already holds (an account or lead from any earlier plan) gets nothing more bought for it and is not saved again. It is listed in `alreadyInWorkspace`, and verification re-checks it when its evidence is stale.
- Companies rejected earlier in the *same walk* are remembered in `walk.ruled_out` (LinkedIn slugs, capped at 5,000), so later slices don't buy their records again.

**No paid decision-maker research while eligibility is pending (S3).** People (Apify company employees or LeadOcean by domain) are bought only for companies the shared engine already finds **eligible**. Pending companies wait for verification.

**Cancellation (S4):**
- `strategy_cancel {workspace_id, walk_id}`, for owners and admins.
- Nothing more is planned or run under the walk.
- An approval issued before the cancel is refused.
- A run in progress re-reads the walk before buying company records and stops there. The search it already bought keeps its charge, and its unverified companies are not saved.

**Gating:**
- The hosted walk store is behind the code flag `LEAD_PIPELINE_DISCOVERY_WALKS`, **off** by default, because the frontend does not yet read the walk responses. With it off, every plan is the whole search, exactly as before.
- S2 and S3 are always on: they only ever buy less.

### Acceptance (`tests/edge-functions/discovery/scalableDiscovery.test.ts`, 9 tests; synthetic, $0)

| Companies | Approved plans | Distinct pages reached | Records bought twice | Saved | Total synthetic spend |
|---|---|---|---|---|---|
| 10 | 1 (search exhausted) | 10 / 10 | 0 | 8 | $0.061 |
| 100 | 13 | 95 / 95 | 0 | 80 | $0.793 |
| 1,000 | 13 | 950 / 950 | 0 | 800 | $6.014 |

Across those runs:
- each run stayed within its own approval;
- LeadOcean records stayed at 0;
- no company was saved twice;
- planning after the end bought nothing.

The other tests show:
- pages are narrowings of the approved search, and page 1's hash equals the no-walk hash;
- a stale approval is refused with nothing bought;
- a second walk over the same search buys nothing for the saved companies;
- cancelling works between pages and during a run;
- a different search under the same `walk_id` is refused, and walk state is bounded;
- with no walk store, behaviour is unchanged.

**The fake search honours slice filters.** That is an assumption about the live actor: each company is assigned to exactly one industry × size cell. Live LinkedIn filters are noisier, so real slices will overlap more. Deduplication bounds the cost of overlap to the search row.

**Spend shape:** the 100-company case shows the cost of proving a saturated first page is complete. Twelve slices are re-searched to find nothing new: $0.79 against $0.24 for one page.

### Updated expectations
- `multiProvider.test.ts`: people are searched only at Northwind, the eligible company. Previously the search also covered Harbor and Quartz Labs, which are pending.
- Benchmark baseline `docs/benchmarks/discovery-baseline/baseline.json`, scenario X1: `leadoceanRecords` goes from 3 to 2. That is the only metric that moved: qualified, precision and recall are unchanged.

### Remaining blockers (P4)
- **Hosted walk store not tested live.** `supabaseWalkStore` filters by the JSON path `plan->lead_pipeline->>walk_id` and updates `task_plans.plan`. It has not run against a database, and it is flagged off.
- **The frontend doesn't read walk responses yet:** `walk`, `alreadyInWorkspace`, `complete` and `walk_cancelled`. That is needed before the flag is turned on, and it is not done here because the titanium frontend is preserved.
- **Rejected companies across walks are still re-bought.** They are saved nowhere, so only the walk remembers them. A workspace-wide memory needs the held evidence cache, or a decision.
- **Saturated slices are not split by location.** That needs verified live behaviour of the actor's `locations` filter.
- **Nothing is deployed.** No flag or secret was changed.

---

## Priority 5 — Offline acceptance

Everything below is **synthetic and offline**: Apify, Firecrawl, LeadOcean and model spend were all $0. No result here shows live intelligence accuracy. Every company and source is fictional (`.example`), and fixtures carry their synthetic flag.

### Regression (at the P5 commit)

| Suite | Result |
|---|---|
| Edge functions (`deno test tests/edge-functions/`) | **11,223 passed, 0 failed** |
| Frontend (Deno) | 939 passed, 0 failed |
| Frontend (node `.test.cjs`) | 15 passed, 0 failed |
| ESLint ratchet | 1,259, equal to the baseline |
| tsc ratchet | 23, equal to the baseline |
| `deno check` on lead-pipeline, pilot-chat, lisa-monitor, run-agent | 0 errors |

### Acceptance map

`tests/edge-functions/discovery/p5OfflineAcceptance.test.ts` checks this map: each requirement names suites and tests that must exist, so renaming or deleting a proof fails the build.

| Requirement | Proved by |
|---|---|
| Independent Apify discovery (simulated) | `atlasBroadDiscovery` P2, D1, D6, D7 and Z (no external request); `scalableDiscovery` (10, 100 and 1,000 companies, deduplication, cancellation) |
| Independent Firecrawl signal discovery (simulated) | `adaptiveResearch` (the run searches exactly the approved queries); `lisaPreBillingAcceptance` L2, L7, L8 and L9; `lisaEngine` (Firecrawl adapter) |
| LISA → ATLAS | `lisaAtlasAcceptance` (an unverified event can't start discovery; mismatches and exclusions are refused; strong signal with poor fit still doesn't qualify); `workflowsPreBilling` A0 and A |
| ATLAS → LISA | `productHandoff` HC2 and HC5; `workflowsPreBilling` B; `v22Intelligence` (research only for missing facts) |
| Brain context and instruction precedence | `brainContext` (the user's words win; the Brain fills only open fields; scoped to its workspace); `lisaPreBillingAcceptance` L6 (the Brain never widens a plan); `adaptiveResearch` (drafted from the Brain) |
| ORION recommendations and research planning | `orionRecommendations` (rejected companies are never recommendable; next steps follow the facts; synthetic signals are never a trigger); `orionVerifiedAssessment` (P3); `workflowsPreBilling` C |
| Multiple industries without code changes | LISA: five Brain profiles in `adaptiveResearch` (dental software, credit-union security, restaurant POS, HR SaaS, manufacturing). ATLAS: `p5OfflineAcceptance` (below) |
| Evidence | `broadQualification` (evidence beats labels); `atlasBroadDiscovery` D4 and D5 (honest counts, provenance, unknowns) |
| Permissions | `endpointSecuritySweep` (Firecrawl: no anonymous access, no cross-workspace charges); `atlasBroadDiscovery` W1; `dailyBriefOrion` (membership checked first); `scalableDiscovery` (cancel is admin-only) |
| Budget | `atlasBroadDiscovery` P5 (the $0.25 ceiling shrinks the plan) and E6 (never bought twice); `modelSpendIsWired`; `scalableDiscovery` (stale approvals are refused) |

### Gap found and fixed: industries that ATLAS's company search couldn't name

LISA's research already adapts across industries. ATLAS's company search did not: an industry worded as people word it often had no reviewed LinkedIn code. "Dental practices", "credit unions", "logistics", "veterinary clinics" and "solar installers" all mapped to nothing. Refusing was correct, because searching without the code would be wider than the request, but the refusal was a dead end: the only way forward was a code change to the vocabulary bridge.

**Change:** `industrySuggestions(phrase)` in `icpDiscoveryConstraints.ts` lists up to five reviewed taxonomy labels that share a word stem with the phrase. A stem here means a common prefix of at least four letters covering at least 60% of the shorter word; generic words such as "practices" or "services" are ignored. The planner's refusal now names them, for example: *for "dental practices" the reviewed LinkedIn industries include "Dentists": restate the industry with one of them*. A restated industry maps exactly through the existing label pass, so a new industry needs no code change.

The suggestions are **never filters**:
- the phrase still maps to nothing;
- nothing is searched until the person, or the Brain's target industries, uses a listed label;
- the plan is hash-bound and approved as before.

**Tests (`p5OfflineAcceptance.test.ts`, 9):**
- five industries: each is refused by name with the right label suggested, and once restated, searches exactly that one code with US headquarters and the required size bands;
- suggestions never act as filters, generic words suggest nothing, and a shared prefix that isn't a stem ("installers" and "institutions") is not suggested;
- industries the taxonomy already knows (manufacturing, restaurants, craft breweries) plan directly, each narrowed to its own codes, within the ceiling;
- the acceptance map;
- no network call.

### Remaining blockers (P5 and overall)

- **Live accuracy is unmeasured.** Every result above comes from synthetic responses. Live LinkedIn filters, website text and news are noisier, and the fixtures assume that a slice filter narrows cleanly.
- **Suggestions aren't wired into the frontend or the Brain editor.** The refusal text carries them. A one-click "use this industry" control would need a frontend change, which is held to preserve the titanium frontend.
- **Some phrases still get no suggestion**, for example "Law firms": its only distinctive word, "law", is shorter than four letters, and the generic word "firms" is ignored. The refusal still names the phrase; a person can use "Law Practice".
- **Carried from P4:** the hosted walk store is untested live and its flag is off; rejected companies are still re-bought across separate discoveries.
- **Carried from P3:** the remaining ORION work and the Company Brain work belong to the strategic-intelligence branch, which still merges cleanly with this one.
- **Nothing is deployed.** Hosted functions remain at `08d81031`. No flag, secret or migration changed, and the $0.25 ceiling is untouched.
