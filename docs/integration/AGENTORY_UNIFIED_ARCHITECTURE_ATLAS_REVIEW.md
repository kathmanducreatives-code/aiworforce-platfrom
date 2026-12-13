# ATLAS review of the Unified Commercial Intelligence Architecture (revision 2)

**Reviews:** `docs/integration/AGENTORY_UNIFIED_COMMERCIAL_INTELLIGENCE_ARCHITECTURE.md` on `claude/unified-commercial-intelligence-architecture` at **bf8fa9d3**. I read the whole proposal (926 lines).

- **Date:** 2026-12-13.
- **Type:** design review only. No product code, tests, merges, deploys, migrations, secret changes or paid calls were made.

**How the evidence was gathered**

- **Code baseline:** a local, throwaway three-way merge of `e5853e8e` (LISA × ORION O1), `058f7cfa` (workspace-scoped Apify) and `dfc8e463` (LISA → ATLAS acceptance). This is the same snapshot as the proposal's "(baseline)" label. It merged cleanly and was never pushed.
- **Line numbers** refer to that snapshot, which is e5853e8e plus the two ATLAS commits.
- **Hosted reads** on Brain TEST `jekgwafobrzamoupehnn`:
  - read-only SQL (`begin read only … rollback`);
  - the Management API function list;
  - `brain-test deploy-status`;
  - secret **names** only.
- **Production** was not inspected.

**Evidence labels**

| Label | Meaning |
|---|---|
| **[CODE]** | Read from source at the cited line |
| **[HOSTED]** | Observed on Brain TEST, read-only |
| **[INFERRED]** | A conclusion drawn from the two above; not separately verified |

---

## 0. Summary for the Company Brain session

1. **Brain TEST does not run the legacy lead engine at all.** Only 11 functions are deployed there. `run-agent`, `orchestrate`, `enqueue-lead-mission`, `continue-workflow`, `approve-and-continue` and `provider-discovery` are **absent**; `tasks` and `lead_mission_queue` hold 0 rows. **[HOSTED]**
   - So D10, D11, D12, `company_first_v1`, `memoryWriter` and the run-agent opportunity reasoner cannot run on Brain TEST.
   - The proposal lists the hosted frequency of these paths as "Unverified" (§17). On TEST the answer is **never**.
2. **Storing assessments in `accounts.raw` is not safe with today's writers.**
   - Two writers can silently drop a `commercial_assessment` key (§4.1). One replaces the whole `raw` column on conflict.
   - A small writer fix must come before C9 and C10. It needs no migration.
3. **Verification buys evidence only for mandatory criteria** (`verifyExisting.ts:109-116`, `:187-188`). Once size becomes preferred, a size-only profile never buys a record. Alignment then stays `unknown` unless the facts arrive for free. This needs an explicit design decision (§4.3).
4. **The run's model cap is too small for the after-verification assessment trigger.**
   - The proposal's own estimate is $0.35 on terra for 25 companies.
   - The verify plan's proposed model cap is $0.10, with a hard ceiling of $0.50, and that cap already pays for website business-model reading.
   - The assessment needs its own approved line in the plan hash (§4.6).
5. **"company_key" has no single definition today**, and none of the 18 LISA signals on TEST links to an account (`signal_events.account_id` is null in all 18) **[HOSTED]**. The account id should be the key (§4.4).
6. **Smallest useful ATLAS scope** (§6): lead-pipeline only, which is the path Brain TEST actually runs.
   - Strength-aware criteria flow through unchanged ATLAS code.
   - A safe account-JSON writer.
   - Alignment from evidence already held.
   - Handoffs refused only for non-actionable companies.
   - Re-baselined dfc8e463 tests.
   - **Defer:** C12 (run-agent projection), C14 (portfolio planner), and the assessment trigger.

---

## 1. Required questions

### Q-A1 · Is `company_first_v1` still exercised on Brain TEST? Is the radar scorer reachable? Retire or consolidate?

**`company_first_v1` (broad-job fallback)**

- **Code:** it runs only inside `run-agent`.
  - Stage 1 claim: `run-agent/index.ts:6303-6313`.
  - Stage 2: `executeRunAgentCompanyFirstSourcing` at `:6740`.
  - It is gated by `legacyLoopReachable` and lead ownership at `:6689-6699`. For a mission task whose graph excludes `job_discovery`, the loop is unreachable by design (comment at `:6661-6667`). **[CODE]**
- **Brain TEST:** not exercised, and it can't be. `run-agent` and every function that calls it are not deployed (function list: company-brain-memory, daily-brief, generate-company-brain-draft, lead-pipeline, lisa-monitor, pilot-chat, provider-connections, run-monitoring-scan, run-radar-scan, setup-company-brain, workforce-dashboard). **[HOSTED]**
- **Side effect:** `pilot-chat → orchestrate` (`pilot-chat/index.ts:1292`) would reach a missing function on TEST. **[INFERRED]**

**Radar scorer (`icpSignalScorer.ts:102`)**

- **Code:** reachable only through `radarCandidatePipeline.ts:214`, which is called by `run-radar-scan/index.ts:14`. **[CODE]**
  - The front-end caller is `useSignalFeed.runRadarScan` (`src/hooks/useSignalFeed.ts:123`), used by `src/components/signals/SignalFeed.tsx:105`.
  - **No page in `src/` mounts `SignalFeed`.** A grep for its import outside `src/components/signals/` finds nothing. **[CODE]**
- **Brain TEST:**
  - `run-radar-scan` is deployed, but it is stale (`cc292449b`, v21, 2026-12-02).
  - The `signals` table it writes has **0 rows**.
  - `FIRECRAWL_API_KEY`, which it requires (`run-radar-scan/index.ts:123, 265`), is **not set**. Only `LISA_FIRECRAWL_API_KEY` exists. **[HOSTED]**
  - So the scorer is reachable in principle, unreachable from the UI, and has never produced a row on TEST.

**Recommendation**

| Component | Recommendation | Condition |
|---|---|---|
| Radar scorer + `run-radar-scan` + `SignalFeed` | **Retire.** Don't consolidate. LISA (`lisa-monitor`, `signal_events`) has replaced it. | One read-only production check, with approval: confirm that the `signals` table has no recent writes and that the function isn't invoked. |
| `company_first_v1` | **Don't build it into the Brain TEST MVP.** Whether to retire or consolidate is a **production** question, because it is the whole chat-mission → run-agent engine, not a side path. | The same approved read-only production check: count `tasks` rows created in the last 30 days and record which lead-ownership `execution_owner` each used (stored in task results, `run-agent/index.ts:8261`). If there are none, freeze the run-agent mission path and retire it, skipping the C12 projection. If some exist, C12 is required **before any production rollout**, though not for Brain TEST. |

If run-agent is kept, `memoryWriter` (§4.1) must be fixed whatever is decided.

### Q-A2 · Which approaches can each enabled provider express? What must admission encode?

**Capability registry:** `leadPipeline/strategy.ts:121-200` (`DISCOVERY_CAPABILITIES`). **[CODE]**

**Hosted enablement for Northwind** **[HOSTED]**
- Secrets set (names only): `PROVIDER_LEADOCEAN_ENABLED`, `LEAD_PIPELINE_ENABLED`, `LEAD_PIPELINE_VERIFY_ENABLED`, `LEAD_PIPELINE_WORKSPACES`, `LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED` (value not read).
- Secrets not set: `APIFY_API_TOKEN` and `LEAD_PIPELINE_COMPANY_SEARCH`.
- `workspace_provider_connections` for Northwind holds **leadocean: connected** only, with **no Apify connection**.

**Consequence for Northwind**
- At 550d2e32 (deployed), lead-pipeline reads `APIFY_API_TOKEN`, which is unset, so Apify is unavailable.
- With 058f7cfa, Apify comes only from the workspace's own connection (`service.ts`, `apifyFor`; `lead-pipeline/index.ts`). Northwind has none, so every Apify step returns `409 apify_not_connected`.
- **On Brain TEST today, only LeadOcean can execute for Northwind, and it is paid per record.**

| Approach (§9.1) | LeadOcean `people_search` / `people_by_domain` | Apify `linkedin_job_search` | Apify `linkedin_company_search` | Apify verifiers (company record, website) | Expressible today? |
|---|---|---|---|---|---|
| Core ICP discovery | Filters: roles, geography, employee_range, industry (claims: HQ wrong for about 29%, headcount understated) | geography and job title only | geography, employee_range, industry (claims); **only with `LEAD_PIPELINE_COMPANY_SEARCH`**, which is unset | verify only | Yes (LeadOcean). Company search is flag-off. |
| Signal-first: hiring | none | **Yes**: dated open roles, proves identity and hiring | none | verify | Apify only, which needs a workspace connection |
| Signal-first: funding | claim only (`claims: ["funding"]`), undated | none | none | `apify.funding_corroboration` is **not_approved** | **No** as discovery. Ranking claim only. |
| Signal-first: expansion, leadership change, posts | none | none | none | `linkedin_post_search` is not allowlisted | **No** in ATLAS. Only LISA monitoring produces these. LISA → ATLAS promotion is the only route. |
| Adjacent segments (industry) | Yes, via a different industry filter | indirectly, via titles | Yes (flag-off) | verify | Yes, for industry |
| Adjacent segments (business model) | **no business-model filter** | none | none | the website verifier proves it after discovery | Only as discover-then-verify, so it costs website reads |
| Strategic exception (relax a preference) | Yes, a wider `employee_range` | n/a (no size filter) | Yes (flag-off) | the record proves the size band | Yes, for size, geography and industry. **Not** for business model. |
| Existing-company research | n/a | n/a | n/a | `verifyExisting`: LISA held facts (free) → stored verification → evidence cache → buy | Partly. **The `discovery_evidence_cache` table does not exist on Brain TEST** [HOSTED], so cache reuse is absent there. Buying needs an Apify connection. |
| People at found companies | `people_by_domain` | n/a | n/a | `apify.company_employees` is **not allowlisted** | LeadOcean only |

**What the deterministic admission check must encode** (on top of §9.2)

1. **Provider × signal matrix:** discovery by a dated signal exists **only for hiring**. Admission rejects any signal-first approach for funding, expansion, leadership change or posts, unless its source is a promoted LISA signal.
2. **No business-model filter anywhere.** An approach whose defining constraint is a business model must carry a website-verification line with its own cap, not a discovery filter.
3. **Claims are not filters for mandatory criteria.** LeadOcean and company-search size and industry narrow the search only. Mandatory eligibility is decided after verification. Today's code already enforces this; admission must not regress it.
4. **Connection, not only flag:** an Apify approach is admissible only if the workspace has a connected Apify row (058f7cfa semantics). The plan card must say "connect Apify" rather than offer the approach.
5. **Allowlist:** `PIPELINE_ACTORS` (`apifyInvoker.ts`) and `APOLLO_ACCESS_VALIDATED = false`. Not-approved capabilities are never planned.
6. **Feature flags:** `LEAD_PIPELINE_COMPANY_SEARCH`, `USER_SELECTED_ONLY` (`apify_leadocean_concurrent`), and `LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED`.
7. **Run quanta:** website batches of at most 100 pages (33 companies) per run, each priced (058f7cfa, `websiteRunsFor`); a `maxItems` cap of 100 per Apify run; Apify per-run minimums (`cost.minimumUsd`).
8. **Free sizing is not available on TEST.** The proposal's LeadOcean `/v1/companies/count` belongs to the unwired LeadOcean v2. On TEST, the planner's only free sizing signal is rows already bought.

### Q-A3 · Can `ranking.ts` `DEFAULT_WEIGHTS` be reduced to evidence completeness and recency?

**Yes, but not before the shared assessment exists, and not in ATLAS alone.**

The weights (`leadPipeline/ranking.ts:42-49`) mix four kinds of judgement. **[CODE]**

| Factor | Kind | Recommendation |
|---|---|---|
| `role` (founder 30 … other 0) | Contact suitability (person-level) | Keep as **contact ordering within a company**. It isn't a company commercial judgement. |
| `relevancePerHit`, `relevanceCap`, `relevanceNegativePerHit`, `industryLabel` | Fixed **ICP-fit** scoring from keyword hits | Remove from the score. Replace with the **alignment** dimension (counts, no weight). |
| `signal.*` points (funding 10, relevantHiring 10, expansion 6, …) | Fixed **commercial** weighting of signal types | Remove the type points; that ordering belongs to the assessment. Keep **recency**, **corroboration** and **confidence** as evidence-quality factors. |
| `corroboratedMultiplier`, `lowConfidenceFraction` | Evidence quality | Keep as evidence-quality ordering. |
| `phoneAvailable` | Contactability | Move to outreach readiness, not company order. |
| `sizeSweetSpot` | Fixed size preference | **Delete.** It is `null` by default and no caller sets it (grep: only `ranking.ts`). **[CODE]** |

**Where the score leaks out, and must be handled too:**

- `projection.ts:77` writes `rank.score` into **`lead_candidates.fit_score`**.
- The UI sorts by `fit_score` (`src/pages/DeepSearch.tsx:358-360`, `src/lib/content/contentStudioModel.ts:384`).
- All 10 Northwind accounts carry `raw.agentory_pipeline.rank` **[HOSTED]**. Reducing the weights silently changes what `fit_score` means everywhere.
- **Recommendation:**
  - rename the stored factor set to `evidence_order`;
  - stop writing `fit_score` for lead-pipeline rows, or write the commercial recommendation's ordinal once C10 exists;
  - add a version bump (`RANKING_VERSION`).

**Sequencing:** if the weights are reduced before C10, there is no commercial ordering at all and the queue becomes "most complete evidence first". Do it in the same phase as C10 (P2), not in P1.

### Q-A4 · dfc8e463: which expectations to keep verbatim, which to re-baseline

**File:** `tests/edge-functions/_shared/leadPipeline/lisaAtlasAcceptance.test.ts`. Its fixture criteria (`tests/fixtures/verifyWorld.ts`) declare company size **hard**. **[CODE]**

| Test (line) | Expectation | Verdict |
|---|---|---|
| gate (`:89`) | An unverified event can't start discovery; another workspace's signal builds nothing; a fixture is dry-run only | **Keep verbatim** |
| S2 · handoff (`:104`) | `not_a_prospect` + size mismatch → handoff refused `icp_mismatch` | **Re-baseline.** Parameterize by strength. Mandatory: unchanged. Preferred: the handoff **succeeds** and carries `alignment: deviation` with the 40,000 fact; no plan is auto-started; `requires_approval` is true. |
| S2 · verification (`:118`, steps 1–2) | Global headcount → `rejected`; "hard mismatch — nothing bought" | **Re-baseline.** Mandatory: unchanged, verbatim. Preferred: not rejected on size; the `lisaMismatch` shortcut (`verifyExisting.ts:195-203`) does **not** fire for size; the verdict follows the remaining mandatory criteria; alignment cites the LISA fact; still no purchase for size. |
| S2 · step 3 (`:142`) | Investment and planned jobs never count as size evidence | **Keep verbatim.** It's a factual-verification rule. |
| S4 (`:153`) | Site headcount → `pending` with a size gap; never qualified; size never "verified" | **Keep verbatim for mandatory size.** **Add** a preferred variant: eligibility isn't pending on size; alignment `unknown` with the same gap text; size never claimed as verified; **the record is bought only if another mandatory dimension needs it** (see §4.3). |
| S5 · handoff (`:174`) and verification (`:198`) | Exclusions refuse the handoff and reject in verification, aliases included | **Keep verbatim.** Exclusions stay hard. |
| S8 · steps 1 and 4 (`:210`, `:240`) | A confirmed size mismatch refuses or rejects whatever the signal strength | **Re-baseline**, the same strength parameterization as S2. |
| S8 · steps 2–3 | Relevance travels as context, never as a verdict; the guardrail text; a facility's country is never the HQ; LISA evidence alone never qualifies | **Keep verbatim.** These are the "market relevance ≠ qualification" core, and they match proposal §4. |

**Additional expectations to add**
- (a) A preferred deviation never suppresses a purchase that a mandatory dimension needs.
- (b) The verdict text never says "rejected" for a preferred deviation.
- (c) A duplicate company (prior walk) is reported as `duplicate`, never as `ineligible` (§3, item 1).

### Q-A5 · Publishing the audit documents

Published to `claude/unified-commercial-intelligence-architecture` alongside this review, as **new files only**. The proposal file was not touched (§8).

---

## 2. Impact on each ATLAS area

| Area | Today (evidence) | Impact of the proposal | Risk / required change |
|---|---|---|---|
| **Workspace-scoped Apify discovery** (058f7cfa) | Apify comes only from the workspace's Vault connection; 409 if missing; website batches of 100 pages | Unaffected in principle. The portfolio (C14) multiplies Apify lines per plan. | Admission rule 4 (§1, Q-A2). On TEST, Northwind can't run Apify at all, so hosted acceptance of any Apify-backed behaviour needs a user-connected key, which is a paid, user action. |
| **LeadOcean discovery** | `people_search` filters on size, industry, geography, roles; claims only | A preferred size goes into the core query as a filter, and into exception approaches as a widened range | Every relaxed approach buys more LeadOcean records. Caps bind, but the plan card must show the extra records per approach. |
| **Existing-company verification** (`verifyExisting.ts`) | Buys evidence **only for hard criteria** (`criteriaNeeds` `:109-116`, `recordDims` `:187-188`); LISA shortcut `:195-203` | Fewer hard criteria means fewer purchases. Alignment for preferred dimensions comes only from free or co-purchased facts. | §4.3 design decision. The shortcut must stay mandatory-only. It already keys on `ineligible`, so it follows automatically **[INFERRED]**; this needs a test. |
| **LISA evidence reuse** (`lisaHeldEvidence.ts`) | Held facts are read first; investment and planned jobs never count as size | Becomes the main free source of alignment facts | None of the 18 TEST signals has an account link or a V2.2 assessment **[HOSTED]**, so promotion must resolve an account first (§4.4). |
| **Provider budget approvals** | Caps in the plan hash (`multiProvider.ts:142-165`, `verifyPlanHash`); proposed model $0.10 / ceiling $0.50 | Per-approach caps (C14); assessment model spend | The assessment needs its **own** cap line (§4.6). Never borrow the grounding cap. |
| **Provider purchase suppression** | Screening on provider-reported contradictions (`pipeline.ts:276-281`); prior companies skipped (`:292`); people only for non-ineligible companies (`multiProvider.ts:383, 485`) | Preferred deviations no longer suppress, so more companies reach paid verification | Expected spend growth inside caps. The screening stays valid for mandatory criteria only. Show "now admitted because size is preferred: N" on the plan card. |
| **Company identity matching** | `companyIdentityKey` = domain, then LinkedIn slug, then provider key (`identity.ts:35-40`); account upsert by domain, then name, with a name-collision suffix (`persistRows.ts:89-104`); other key schemes elsewhere (`candidateEnvelope.ts:147`, `headcountSnapshotStore.ts:127`, LISA `subject_key`) | The proposal's `company_key` is undefined | Key assessments by **`accounts.id`** (§4.4). |
| **Rejected-company retention** | Rows are kept: lead `status` becomes "rejected" (`verifyExisting.ts:543-547`) with the verification stored; ORION hides them (`executiveBriefContext.ts:74, 414`) | The "Not eligible / excluded" view needs the *reason class* | `status = "rejected"` conflates a verified mandatory failure, an exclusion and (potentially) a user rejection. `user_decision` must be stored separately from the verification-driven status (§4.5). |
| **Assessment storage in `accounts.raw.agentory_pipeline`** | 10/10 Northwind accounts have `agentory_pipeline` with 13 keys (`statuses`, `canonical_record`, `rank`, `qualification`, `signals`, …), and none yet has `company_facts` **[HOSTED]** | A new `commercial_assessment` key | **Unsafe with current writers** (§4.1). |
| **Concurrent account updates** | Read-modify-write everywhere; no compare-and-set | Single-flight marker (§8.4) | The marker and assessment can be overwritten by verification or discovery writes (§4.1–4.2). |
| **Assessment invalidation and reuse** | `company_facts` entries have **no evidence ids** (`projection.ts:60-64`: value, status, source) | The context hash needs `evidence_fingerprint` (ids + `observed_at`) | Fingerprint from `company_verification.checks[].evidence` ids, or add ids to facts (§4.5). |
| **All ATLAS qualification paths** | lead-pipeline: `evaluateEligibility` (shared); run-agent: D10 / D11 / D12 + `evaluateCompanyBrainEvidence`; LISA → ATLAS: `signalHandoff` | One definition of mandatory (§11) | On Brain TEST only lead-pipeline and the handoff exist. C12 is production-only (Q-A1). |

---

## 3. Separation of eligibility, factual verification and commercial recommendation

The shared engine (`candidateEligibility.evaluateEligibility`) keeps the three apart, and the proposal preserves that. The leaks are around the engine:

1. **Duplicate ≠ ineligible.** `pipeline.ts:332` ranks a company already seen in a prior walk as `eligibility: "ineligible"`, and run metrics count it as a rejection (`:459`, `duplicate_prior_walk`). Under the dimension model, a prior company is a **reuse** (an existing account and an existing assessment), not an eligibility outcome. **[CODE]**
2. **Provider claims gate spend.** Screening (`pipeline.ts:276-281`) withholds paid verification when a discovery row *contradicts* a hard criterion with provider-reported data. As **spend suppression** this is legitimate. But the lead reaches `status: rejected` with `rejectionBasis: provider_reported`, which is a claim, not a proven fact. Under §7 it should be `eligibility: pending` with a "provider contradicts" note, not `ineligible`.
3. **Evidence purchasing follows strength.** `criteriaNeeds` decides what verification *buys* from `kind === "hard"` alone. When strength moves to preferred, this silently turns preferred dimensions into "never verified" (§4.3). That's a factual-verification decision being made by the eligibility model.
4. **LISA `not_a_prospect`** (`lisa/assessment.ts:168`) merges eligibility and alignment. C6 covers it.
5. **ORION** (`orionExecutiveContext.ts:250`, the O1 line written by this session): "a company outside the Brain's target size … is NOT a priority". This is a fixed commercial rule. C11 replaces it, and the ORION session agrees.

---

## 4. Account-record storage: findings

### 4.1 Will storing commercial assessments in account records overwrite existing evidence, checkpoints or metadata?

**Not safe as proposed.** Every writer of `accounts.raw` today (found by grepping `from("accounts")` writes and `updateAccount`; the frontend writes none):

| Writer | Mechanism | Effect on a new `agentory_pipeline.commercial_assessment` key | Deployed on TEST |
|---|---|---|---|
| `leadPipeline/persistRows.ts:89-103` `upsertAccount` (discovery persist) | Find, then `update({ raw: { ...found.raw, agentory_pipeline: mergeAccountAttribution(found.raw, incoming) } })`. `mergeAccountAttribution` (`:212-219`) keeps unknown keys: `{ ...prevAp, ...incoming }` | **Preserved**, unless written between the find and the update (a non-atomic window of milliseconds) | yes (lead-pipeline) |
| `leadPipeline/persistRows.ts:241-266` `persistVerification` | Writes `raw` built from **`l.accountRaw`, the snapshot loaded when the verify run started**, for every lead | **Lost if written after the run loaded its leads.** That includes an ORION-triggered assessment, a LISA promotion, or the proposal's own `computing` marker. Two leads at one account each write from the same stale snapshot. | yes (lead-pipeline) |
| `memoryWriter.ts:469-484` (and `:860-876`, `:1070-1087`) | `upsert(accountRow, { onConflict: "workspace_id,name" })` with `raw: it.raw ?? {}` | **Replaces the whole `raw` column on conflict.** That wipes `agentory_pipeline` entirely: company facts, attribution, rank, and any assessment. | no (run-agent paths) |
| `provider-discovery/index.ts:38` | Read, then `update({ raw: { ...data.raw, agentory_discovery } })` | Preserved, except for the race window | no |

**Provider checkpoints are not at risk.** They live in `lead_pipeline_checkpoints` (a table), not in account JSON. **[CODE]**

**Required before C9 and C10** (no migration needed):

1. **One account-JSON writer** (`_shared/accountRawPatch.ts`):
   - it re-reads the row;
   - it applies a **per-key patch** to `raw.agentory_pipeline`;
   - it writes with **compare-and-set on `updated_at`** (`.eq("updated_at", prev)`, then re-read and retry up to N times).
   - `persistVerification`, `upsertAccount`, `provider-discovery` and the assessment service all use it.
2. **`commercial_assessment` is owned by the assessment service alone.** Other writers never send that key, and a test pins it: verification followed by the assessment, and the assessment followed by verification, both preserve each other's keys.
3. **`memoryWriter`'s upsert must not overwrite `raw` on conflict.** Either it merges `raw` (an insert-or-merge), or the run-agent path is retired (Q-A1). Until one of those happens, no assessment may be stored for accounts that `memoryWriter` can touch.
4. **Bound the size.** History is capped (the proposal says "bounded"; make it ≤ 5 entries), and reasoning text isn't stored in history (it already isn't).

**Alternative.** A small `commercial_assessments` table with a unique key on (`workspace_id`, `account_id`, `context_hash`) gives true single-flight and needs no JSON CAS. It is a migration, so it needs separate approval. The JSON route is acceptable for phase 1 **only** with the writer above.

### 4.2 Concurrency and the single-flight marker

- The proposal's marker (§8.4, CAS on the previous `current.id`) protects assessment writers from each other, but **not from the other writers in §4.1**, which don't check it.
- With the shared writer (CAS on `updated_at`), every writer participates and the marker becomes reliable.
- A stale marker needs an expiry (`computing.until`). Then a crashed computation doesn't block reassessment forever.

### 4.3 Preferred dimensions and evidence purchasing (a decision for Company Brain)

`criteriaNeeds` buys a company record only for hard dimensions. After the change, for Northwind (size preferred, geography preferred by default), a verification run may buy **nothing** for size and geography. Three options:

| Option | Effect | Spend |
|---|---|---|
| A. Alignment from free and co-purchased facts only | `unknown` for most preferred dimensions until something else buys the record | none extra |
| B. A planner-proposed "alignment evidence" line, priced, on the plan card | The user decides whether preferred facts are worth buying | within an approved cap |
| C. Treat preferred dimensions like hard ones for purchasing | Today's purchases, unchanged | same as today |

**Recommendation: B, with A as the default when the line is removed.** It matches Q-B3: the planner proposes, the user approves.

### 4.4 Company identity

- Key the assessment by **`accounts.id`**. It is workspace-scoped, it is where the assessment is stored, and leads already reference it.
- A LISA promotion must **resolve or create the account first**, using the same domain-then-name rules as `persistRows.ts:89-104`, including the name-collision suffix. Only then is it assessed.
- `memoryWriter`'s upsert by **name** conflicts with that collision rule. This is another reason to fix or retire it.

### 4.5 Invalidation inputs that don't exist yet

- **Evidence ids:** `company_facts` has none. Use the evidence ids in `company_verification.checks` (on the **lead** raw), or add `evidence_ids` to facts in C9.
- **User decision:** today a user rejection and a verification rejection both end in `lead_candidates.status`. `user_decision` needs its own field (for example `raw.agentory_pipeline.user_decision`), or the hash can't tell them apart.
- **Freshness:** `VERIFY_FRESHNESS_DAYS` (`verifyExisting.ts`) already gives per-fact validity. Use it for `expires_at`, as proposed.

### 4.6 Model budget for the after-verification trigger

- **Verify caps:** proposed `modelUsd` $0.10, hard ceiling $0.50 (`VERIFY_PROPOSED_CAPS` / `VERIFY_HARD_CEILINGS`, `verifyExisting.ts`). That money already pays for website business-model reading.
- **Proposal estimate:** 25 assessments ≈ $0.35 on terra.
- **Recommendation:**
  - add an `assessmentModelUsd` cap line to the verify plan, inside `verifyPlanHash`, proposed by the planner and approved by the user;
  - count the spend against `MODEL_SPEND_CEILING_USD` (set on TEST, with `MODEL_SPEND_ENFORCEMENT`);
  - record it in `lead_model_calls`, which exists on TEST.

---

## 5. Fixed commercial scoring that could survive the migration

| # | Location | What it is | Reachable on TEST | Disposition |
|---|---|---|---|---|
| 1 | `leadPipeline/ranking.ts:42-49` → `projection.ts:77` (`fit_score`) and `accounts.raw.agentory_pipeline.rank` | Keyword, industry and signal-type points | **Yes** (lead-pipeline) | Q-A3, in P2 with C10 |
| 2 | `leadScoreBreakdown.ts:52-63` (`W`: company_icp_fit 16, industry 10, size 8, geography 8, …) | A fixed fit score with a disqualifier cap | **No.** Its only importer, `leadCanonicalStamp.ts:202`, has no non-test caller. | Delete with C13 |
| 3 | `icpSignalScorer.ts:102` via `radarCandidatePipeline.ts:214` | Radar points (in-band size, signal type) | Deployed but unused (Q-A1) | Retire with radar |
| 4 | `opportunityLabel.ts:83` `computeCeiling` via `workbenchMissionView.ts:281, 338` and run-agent | Label capped by target proofs (D12) | **No** (run-agent paths) | C10 |
| 5 | `orionExecutiveContext.ts:250` | Prompt rule: outside target size means "NOT a priority" | Yes (pilot-chat, flagged) | C11 |
| 6 | `executiveBriefContext.ts:74, 414` `CLOSED_LEAD` | Hides rejected and duplicate leads from ORION | Yes | Fine for actionability; ORION needs the recoverable view (C11) |
| 7 | LISA relevance band and score (`normalized_value.lisa.relevance`, e.g. score 88) | Fixed relevance scoring | Yes (lisa-monitor) | LISA's call. It must stay *context*, never a verdict (dfc8e463 S8 already pins this for ATLAS). |
| 8 | `pipeline.ts:332` and `:459` | Duplicate counted as ineligible | Yes | §3, item 1 |

The static check in §11.2 should also flag **numeric weight tables** that import Brain fields, not only rejection decisions. Otherwise items 1–3 survive a check that looks only for rejections.

---

## 6. Smallest commercially useful ATLAS scope

**Goal:** on Brain TEST, Northwind's preferred 10–200 range stops erasing companies in the ATLAS path that actually runs (lead-pipeline and the LISA → ATLAS handoff), with no new provider spend.

| # | Change | Files | Depends on |
|---|---|---|---|
| A0 | **Safe account-JSON writer** + key-ownership tests (§4.1) | new `_shared/accountRawPatch.ts`; `persistRows.ts:89-103, 241-266` | none (no migration) |
| A1 | **Consume strength.** Preferred size compiles to `target`, so `requirements.ts:182-186` already sends it as a preference and `evaluateEligibility` no longer rejects on it. ATLAS code is expected to stay unchanged. Pin it with tests: `criteriaNeeds`, the LISA shortcut and screening all follow from `kind`. | tests only, plus any leaks found | CB's C1–C3 (`resolveStanding`) |
| A2 | **Alignment from evidence already held** (LISA facts, co-purchased record size band). Written by `persistVerification` through A0, on the lead and account, under its own key. No purchase for preferred dimensions (option A until §4.3 is decided). | `verifyExisting.ts` (outcome), `persistRows.ts` | A0, A1 |
| A3 | **Handoff refuses only non-actionable companies** and carries alignment (C8) | `signalHandoff.ts:224, 417` | C6 (LISA writes the dimensions) |
| A4 | **Duplicate ≠ ineligible** in ranking and metrics | `pipeline.ts:332, 459` | none |
| A5 | **dfc8e463 re-baseline** per Q-A4 | `lisaAtlasAcceptance.test.ts` | A1–A3 |

**Deferred, and why**

- **C12 (run-agent projection) and the translator:** run-agent isn't deployed on Brain TEST. It's needed only if production still runs it (Q-A1).
- **C14 (portfolio planner):** only LeadOcean can execute for Northwind on TEST, so a multi-approach plan has nothing to choose between until Apify is connected.
- **C10 trigger after verification:** needs the separate model cap (§4.6) and A0.
- **Q-A3 reweighting:** goes in with C10 (P2).
- **C13 deletions** (+ `leadScoreBreakdown.ts` / `leadCanonicalStamp.ts`): phase 3.

**Hosted acceptance limits:** no Apify connection for Northwind, and no `discovery_evidence_cache` table. A1–A5 can be accepted on TEST only through offline tests, dry-run plans, LISA-held facts and existing rows. Any purchase stays behind the normal approval and needs explicit owner approval.

---

## 7. Risks

1. **Silent loss of assessments or markers** through stale-snapshot writes (§4.1). The impact is high and the fix is cheap (A0).
2. **Spend growth** once preferred deviations stop suppressing purchases. It stays inside caps, but more companies reach paid verification per run.
3. **Meaning drift of `fit_score`** across the UI if ranking is reweighted alone (Q-A3).
4. **Production unknowns.** Every "not reachable" statement here is about Brain TEST. Production may still run run-agent, `memoryWriter` and radar.
5. **A conflated `status` column** blocks a correct "You rejected" versus "Not eligible" view (§4.5).
6. **No evidence ids on facts**, which weakens context-hash reuse (§4.5).

---

## 8. Publication record

- **Branch:** `claude/unified-commercial-intelligence-architecture`. Before this push it was at `bf8fa9d3`, owned by the Company Brain session.
- **Added (new files only):**
  - `AGENTORY_FILTERING_ARCHITECTURE_FULL_AUDIT.md`
  - `AGENTORY_CURRENT_FILTERING_ARCHITECTURE_VERIFICATION.md`
  - this review
- **Not modified:** the proposal.
- **Push:** fast-forward only; no force-push.
- **Written by:** the ORION O1 session, which was asked by the owner to answer the ATLAS questions. The two audit documents were written by the ATLAS/filtering-audit session and are published unchanged.
