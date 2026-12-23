# Agentory: current-state deep audit (2026-12-23)

> Audit only. **No fixes, deployments, database/secret/flag/billing changes, merges or force-pushes.**
>
> - Paid calls: **0** (Apify, Firecrawl, LeadOcean, LLM).
> - Hosted reads: the Supabase Management API only (function list, secret *names*), read-only.
> - Tests: re-run on this machine today; they were not taken from earlier summaries.
>
> Every claim cites a file, a test or a deployment fact. Where something is not known, it says so.

---

## 0. Executive summary

**Agentory today is a well-guarded, evidence-honest pipeline that is not yet one product.**

**What works.** Code and tests show that the safety architecture is real:
- signed plans;
- worst-case reservations before every paid call;
- no automatic retries of uncertain charges;
- workspace isolation;
- the "no fabricated lead" rule;
- explicit-instruction precedence over Company Brain.

**What doesn't work yet.** Four things:
1. **The newest work is on two diverged, unmerged branches.** They conflict in 7 files, and *none* of it is in
   `launch/hardening` or deployed.
2. **Broad ICP discovery can't produce a qualified lead in one pass.** Industry is provable only in a
   separate, paid "verify existing leads" step, and no test covers the two steps together.
3. **Live Apify has never succeeded through lead-pipeline.** The only paid attempt was refused at start.
4. **Several deterministic pieces are still manufacturing-shaped.** LISA's expansion queries are the main
   one, so the platform's general-purpose claim is only partly true.

**Apify activation verdict:** **GO only for the minimal, named-company live contract check (§13).**
Broad discovery, scale and enrichment are **NO-GO**.

---

## 1. Audited revisions (what is implemented, committed, pushed, merged, deployed)

### 1.1 Branches (`git fetch --all`, 2026-12-23)

| Ref | Tip | Contains | State |
|---|---|---|---|
| `origin/claude/agentory-audit-roadmap-64uq8n` (Account 1, product line) | **`11bbd747`** (13:56 UTC) | `9905b762`, `6c93d839`, `c5a3af26` (my *earlier* discovery work, merged at `2f053532`), plus ORION D2 read model `219346f6`, LISA urgency `c9de49a4`, workflows A/B/C `11a0fdfd`, recommendations panel `10e87a70`, PostgREST contract `5c09f4c4` | pushed, **not merged**, **not deployed** |
| `origin/claude/atlas-full-discovery-acceptance` (Account 2, discovery line) | **`cb84ed93`** | `9905b762` + broad acceptance, scale, enrichment, D2 fixes, hand-off v1 | pushed, **not merged**, **not deployed** |
| `origin/launch/hardening` (integration target) | `d46474e4` (#280) | **none** of `6c93d839`, `9905b762`, `cb84ed93`, `11bbd747` (`merge-base --is-ancestor`) | `11bbd747` is **312 commits** ahead of it |
| `origin/claude/named-company-qualification` | `6c93d839` | named-company + structured LISA→ATLAS target | **deployed** as lead-pipeline v25 |

**The two lines have diverged.** Neither `cb84ed93` nor `11bbd747` contains the other.
`git merge-tree cb84ed93 11bbd747` reports **7 conflicts**: `commercial/discoveryBridge.ts`,
`commercial/opportunityScore.ts`, `leadPipeline/apifyRuns.ts`, `leadPipeline/runErrors.ts`, and three test
files.

The cause: Account 1 merged my *earlier* branch (`c5a3af26`) while I rebuilt the same work on `9905b762`.
Account 1's ORION D2 read model therefore runs on the **older** discovery bridge and score. It lacks the
past-role persona fix, the provider-flag cap, and the corrected redaction that keeps Apify's error type.

### 1.2 Open PRs relevant to this work

| PR | Branch → base |
|---|---|
| #302, #303 | premium UI → `claude/brain-v2-integration` |
| #294 | ORION O1 → `brain-v2-integration` |
| #295 | ATLAS–LISA acceptance → `brain-v2-integration` |
| #282 | V5 G2/G3 → `launch/hardening` |

No PR exists for `claude/agentory-audit-roadmap-64uq8n` or `claude/atlas-full-discovery-acceptance`.

### 1.3 Brain TEST `jekgwafobrzamoupehnn` (Management API, read-only)

| Function | Version | Deployed (UTC) | Source commit |
|---|---|---|---|
| lead-pipeline | v25 | 2026-12-23 12:25 | `6c93d839` (recorded at deploy; rollback `abc5ca6d`) |
| lisa-monitor | v30 | 2026-12-19 07:26 | `d0ec685c` per the deploy record (the API numbers it v30; my record said v29) |
| pilot-chat (ORION) | v39 | 2026-12-19 06:34 | **not recorded in metadata.** Predates `9905b762`, so **ORION D2 cards, the recommendations panel and workflows A/B/C are not hosted.** |
| company-brain-memory | v21 | 2026-12-03 | — |
| run-monitoring-scan, run-radar-scan | v23 | 2026-12-02 | — |

**Hosted flags and settings** (secret names only; values not read except where previously set with approval):
- `LEAD_PIPELINE_ENABLED`, `LEAD_PIPELINE_WORKSPACES`, `LEAD_PIPELINE_VERIFY_ENABLED` and
  `PROVIDER_APIFY_DISCOVERY_ENABLED` are present.
- **`LEAD_PIPELINE_COMPANY_SEARCH` is absent**, so broad discovery is off.
- **`MODEL_SPEND_CEILING_USD` is still 0.50.** It was raised from 0.25 for the D1 pilot and has not been
  restored.
- Database: M-1 (`pipeline_store_commercial_assessments`) is installed, with 0 rows
  (read-only query, earlier today).

### 1.4 Tests re-run today (offline, $0)

| Tree | Edge suite | Frontend (Deno) | `.cjs` under Node | `deno check` (6 functions) |
|---|---|---|---|---|
| `11bbd747` | **11,121 passed / 0 failed** | 941 / **7** | the 2 new ORION-panel `.cjs` tests plus the 4 brain-cache tests: **6 / 6 pass**. The Deno failures are runtime mismatch only. | 0 errors |
| `cb84ed93` | **11,152 passed / 0 failed** | 938 / 5 (same `.cjs`) | — | 0 errors |

Not re-run today: `tests/db-contract` (63 suites; they need a local Postgres/GoTrue). Account 1 reports
them passing. **Treat that as unverified by this audit.**

---

## 2. End-to-end architecture (as implemented)

```mermaid
flowchart TD
  U[User message] --> PC[pilot-chat / ORION entry<br/>5,527 lines]
  PC --> CB[(Company Brain loader<br/>company_brain · memory · revisions · proposals)]
  PC --> UR[understandRequest — chatBrain.ts<br/>MODEL: Luna read + ≤1 Terra repair]
  UR --> NP[normalizeParts · applyExecution — deterministic]
  NP --> RW[decideWorkforce — workforce/route.ts<br/>deterministic capability routing]
  RW -->|market_event_discovery| LISA[LISA monitoring draft → approve → Run once<br/>lisa-monitor]
  RW -->|company_discovery| MC[Mission card + ATLAS preview]
  RW -->|opportunity_*| OR[ORION evidence answer]
  RW -->|content_*| LY[LYRA draft only]
  MC -->|VITE_STRATEGY_DISCOVERY on| LP[lead-pipeline plan → signed approval → run]
  MC -->|flag off| RA[legacy orchestrate → run-agent<br/>9,359 lines]
  LP --> APF[(Apify via ledgered invoker)]
  LISA --> FC[(Firecrawl search/scrape)]
  LP --> DB[(accounts · lead_candidates.raw.agentory_pipeline)]
  LISA --> SE[(signal_events · canonical signals)]
  DB --> OR
  SE --> OR
  CB --> OR
  OR --> CARDS[orionRecommendations cards → message metadata → panel<br/>NOT HOSTED]
```

### 2.1 Stage-by-stage

| # | Stage | Source | AI or deterministic | DB reads / writes | External | Failure handling | Status | Tests |
|---|---|---|---|---|---|---|---|---|
| 1 | Request understanding | `pilot-chat/index.ts:2661`, `_shared/chatBrain.ts:412 understandRequest` | **Model** (`gpt-5.6-luna` read, ≤1 repair; ledgered via `onModelCall`) | — | OpenAI | shape repair once; otherwise `fallbackDecision` only for addressed or panel turns. LISA "unreadable" reply never plans. | implemented, hosted (v39) | chat-brain units; real-GPT suites are *opt-in* |
| 2 | Company Brain retrieval | `companyBrainContextLoader.ts:267` (membership check, then `company_brain`, `company_brain_memory`, `company_brain_revisions`, `company_brain_memory_proposals`); views in `companyBrainAgentViews.ts` | deterministic | reads 4 tables | — | non-member: no context | implemented, hosted | db-contract `companyBrain*` (not re-run) |
| 3 | Mission contract | `missionContract/interpret.ts` + `compile.ts` + `brain.ts` (precedence) + `boundary.ts` | the reading is model output; compilation is deterministic | — | — | clarification / blocked errors | implemented (Account 1) | units |
| 4 | Agent routing | `workforce/route.ts decideWorkforce`, `workforce/mission.ts` | deterministic | — | — | `only_agent` narrowing; dependency check | implemented, hosted | units |
| 5 | Execution planning | lead-pipeline `strategy.planStrategy` (signed `planToken`); LISA `collectors.planQueries` | deterministic | evidence cache | — | refusals by name (`plan_blocked`) | implemented; lead-pipeline v25 hosted | `atlasBroadDiscovery` P1–P5 |
| 6 | Provider selection | `strategy.chainFor` (`companySearch` flag); LISA `providers.ts` (Firecrawl v2) | deterministic | — | — | flag off → 409 | implemented | P4 |
| 7 | Cost estimate | step worst case from `COMPANY_RECORD_ACTOR` / search pricing; `lisa/costModel.ts` | deterministic (fixture prices) | — | — | ceiling shrinks the plan | implemented | P2, P5, SC |
| 8 | Approval | HMAC plan token + `plan_hash` + amount; LISA plan approve → Run once | deterministic | ledger | — | forged or changed plan refused | implemented | EN10, D7 |
| 9 | Execution | `apifyRuns` async ledgered invoker; LISA `pipeline.ts` with `CallBudget` | — | ledger rows | Apify, Firecrawl | reserve, adopt, charge_uncertain; never restarted | implemented; **never succeeded live** | E4–E8, SC4 |
| 10 | Normalisation | `normalizeLinkedInCompanyCandidate`; `lisa/extract.ts` | deterministic (LISA fact model = **model**) | — | — | drops counted with reasons | implemented | D1 |
| 11 | Qualification | `candidateEligibility.ts`, `sharedQualification`, `evidenceAuthority.ts` | deterministic | — | — | unknown → pending, never pass | implemented | D2–D4 |
| 12 | Evidence persistence | `persistRows`; LISA `record` RPC | — | writes `accounts`, `lead_candidates`; `signal_events` | — | persist failure → partial, never ok | implemented, hosted | D4, W1 |
| 13 | Agent collaboration | LISA→ATLAS `signalHandoff.ts` (hosted); ATLAS→product `atlasHandoff.ts` (**no consumer**) | deterministic | reads `signal_events` | — | unverified handoff refused | partial | HC1–6 |
| 14 | ORION recommendations | `orionAssessmentReadModel.ts` → `orionRankedList.ts` → `orionRecommendations.ts buildRecommendations` | deterministic cards; prose by **model** with an answer checker | reads leads, signals, Brain | OpenAI | checker refuses unsupported claims | implemented on `11bbd747`, **not hosted** | units, `orionD2Reads` db-contract |
| 15 | Dashboard | `OrionRecommendationsPanel.tsx`, Signals pages, `StrategyDiscoveryPanel.tsx` | — | — | — | display only | panel **not hosted** | `.cjs` render tests |

**Two ATLAS execution paths coexist** (`WorkflowConfirmationCard.tsx:167`):
- When `VITE_STRATEGY_DISCOVERY` is on (it is, in local `.env.local`), the lead-pipeline plan owns the run.
- Otherwise Start goes to legacy orchestrate → `run-agent` (9,359 lines). That path has its own Firecrawl
  business-model verifier (`businessModelVerifier.ts`, imported only by `run-agent`).

The hosted frontend's value of the flag was **not inspected**. Which path a real TEST user hits depends on
the deployed build.

---

## 3. ATLAS and Apify

### 3.1 Named-company verification (`6c93d839`, hosted)

Flow: LISA event → `signalHandoff` (stored signal, rebuilt server-side) → `namedCompanyLookup` →
`harvestapi/linkedin-company` 0.0.46 record → identity / HQ / size checks → saved lead.

- **Offline:** proven by the D1 e2e (25 tests).
- **Live:** one attempt (AmericanMaid, 2026-12-23 12:41 UTC) got **409 ApifyRefusal at start, $0 charged**.
  Lead-pipeline v25 hides the error type; `cb84ed93`'s redaction fix is not deployed.

### 3.2 Independent broad discovery (`strategy.chainFor`, behind `LEAD_PIPELINE_COMPANY_SEARCH`)

| Concern | Finding | Evidence |
|---|---|---|
| ICP interpretation | Model reading, then deterministic requirements. Manufacturing **or** distribution is one OR group; exclusions are required; B2B is preferred. | `atlasBroadDiscovery` P1 |
| Query construction | Filters only (`locations`, `industryIds`, `companySize`), never a name query. An unmapped required industry **refuses** the plan, never broadens it. | `strategy.ts:557,672` |
| Actor / version | `harvestapi/linkedin-company-search` 0.0.21 (short mode); record 0.0.46 | `apifyDiscovery.ts`, `canonical.ts` |
| Pagination | **None.** `maxItems` ≤ 100; `startPage`/`takePages` never sent. A new plan re-buys page 1. | S2, S3 |
| Normalisation / dedupe | slug dedupe; one record per page; `leadKey` domain→page. 10% duplicates removed in the fixture. | D1, E2 |
| Identity | record by canonical URL; same-name companies stay separate; legal variants merge | D1, W2 |
| Geography / size | proven by the record (HQ country, size band) | D2 |
| **Industry** | **Discovery: never proven** (label is "plausible"). **Verify flow: source-backed** from the identity-matched record's declared industry (`evidenceAuthority.ts:168`, owner decision 2026-12-05), and "corroborated" when the website agrees. | `verifyExisting.ts:270-300` |
| **Exclusions** | User exclusions (`checkExcludedTypes`) pass only when an *established* industry reading fails each excluded value. Workspace consumer exclusions need grounded **business-model** evidence (website crawler plus a **paid model grounder**). | `candidateEligibility.ts:651,687` |
| Business model | `businessModelCheck` with the Apify website crawler plus grounded classifier (verify flow); Firecrawl `businessModelVerifier` (legacy run-agent only) | `verifyExisting.ts:9` |
| D1 / D2 | D1 pending in discovery. D2 assessment, score and DM modules exist; on `11bbd747` ORION runs them **read-only** over stored leads. | `orionAssessmentReadModel.ts` |
| Spend controls | reserve worst case, ledger, charge_uncertain never re-started, ceiling shrinks the plan | E4–E7, SC |
| Cancellation | `abortRun` exists; **no handler calls it** | SC4 |

**Has the industry and exclusion problem been resolved? Partially, and only on paper.**
- A two-step route exists: discover with review-only, then `verify_plan`/`verify_run`. Verification can make
  industry *source-backed* and screen exclusions.
- **No test drives that chain for a broad ICP.** My broad suite stops at discovery, and the
  `verifyExisting` tests use named leads.
- Verification adds Apify website-crawler and paid model costs.
- **Correction:** my `ATLAS_FULL_DISCOVERY_PRE_BILLING_ACCEPTANCE` report said "no approved step can prove
  industry". That holds for *discovery*, not for *verification*.

### 3.3 Scale (measured offline on the real handler, `broadScale.test.ts`)

| Companies in universe | Delivered distinct | Requests | Fixture spend | Duplicated research | Uncontrolled spend |
|---|---|---|---|---|---|
| 10 | 10 | 8 | $0.061 | none | none |
| 100 | 90 | 8 | $0.561 | none in-run; **a re-run re-buys** | none |
| 1,000 | **90** (cap) | 8 | $0.561 | **a second plan re-buys page 1** | none |

ATLAS handles 10 and 100 within one bounded plan. **It cannot reach 1,000.** Spend stays controlled in
every case; research is duplicated across plans.

---

## 4. LISA and Firecrawl

**Flow:** `pipeline.ts` runs collection → extraction → validation → evidence → dedup → verification →
relevance → persistence. It holds 5,230 lines in `_shared/lisa/`.

| Aspect | Implementation | Type |
|---|---|---|
| Objectives | monitoring plan from the request + Brain (`monitoringPlan.ts`, `lisaView`) | model-assisted planning, deterministic plan |
| Queries | `collectors.planQueries`: per-category templates, ≤2 per category, ≤12 per plan, user cap narrows | **deterministic templates** |
| Search / extract | Firecrawl `/v2/search` and `/v2/scrape` (`lisa/providers.ts:77,149`), budget-authorised per call | provider |
| Classification | `extract.ts` regex (hiring/facility/production) plus `factModel.ts` grounded facts | deterministic + model |
| Dates / freshness | `window.ts` (date precision, requested window enforced after extraction); `verify.isStale` | deterministic |
| Signal types | fixed six: hiring, funding, expansion, product_launch, leadership_change, technology. Extension points are declared but not implemented (pricing, website_change, acquisition, partnership). | static |
| Corroboration / confidence | `verify.ts`, `assessment.ts`; database recomputes the verification level over all stored evidence | deterministic |
| Duplicates / contradictions | `eventRefinement.groupObservations`, `sourceQuality.markSyndication` | deterministic |
| Relevance | `relevance.ts` against Brain ICP; out-of-scope country is a stated deduction (`c9de49a4`) | deterministic |
| Persistence | `record` RPC → `signal_events`; failures make the pass partial | DB |
| LISA→ATLAS | `signalHandoff.ts` rebuilt server-side; hosted in v25 | deterministic |

**Firecrawl for ATLAS website verification.** The seam exists:
- `evidenceAuthority.ts` already accepts `firecrawl` as a `grounded_website_statement` source;
- `businessModelVerifier.ts` routes `firecrawl / web_evidence`.

But lead-pipeline's verify flow reads websites with the **Apify website crawler** instead. There are now
**three website readers**: LISA Firecrawl, legacy run-agent Firecrawl, and lead-pipeline Apify crawler.

Recommendation: consolidate on one reader behind the existing `grounded_website_statement` rule rather
than add a fourth.

---

## 5. Company Brain

| Question | Finding | Evidence |
|---|---|---|
| What it stores | `company_brain.profile` (canonical sections: target customer, goals, products, personas), `company_brain_memory` (typed facts with provenance, approval, expiry), revisions, proposals | `companyBrainContextLoader.ts:278-291`, `brainMemoryModel.ts` |
| What it only retrieves | leads, signals and outreach history are read by agents from their own tables. The Brain holds **decisions** about them (rejected lead/account refs). | `atlasView` `rejected_*_refs` |
| Agent access | per-agent views: `atlasView`, `orionView`, `lisaView`, `lyraView`, plus a prompt block (`renderBrainMemoryBlock`, ≤1,800 characters) | `companyBrainAgentViews.ts` |
| Provenance | `provenanceViolation`, `isServable`, `effectiveStatus`; only approved, unexpired memory is served | `brainMemoryModel.ts:122-188` |
| Instruction precedence | user explicit > Brain policy (only for open dimensions; a conflict is reported) > Brain preference (fills open dimensions as **preferred**, ranks only) > history > defaults | `missionContract/brain.ts:8-26` |
| Broadening | the Brain can't broaden: preferences never reject or widen, and an explicit conflicting exclusion **blocks** approval as a question | same; `boundary.ts forbidBroadening` |
| Weakness | goal and ICP text are matched lexically. "Manufacturing" ≠ "Industrial Machinery Manufacturing" leaves a preferred criterion unknown. ORION links goals by **shared content words** (`orionRecommendations.ts:100-130`). | contract §7 item 7 |

The precedence model is implemented and tested. Its influence on agents is **filtering and ranking, not
reasoning**: no component reasons over Brain goals to decide *which* companies or signals to look for,
beyond templated industry and geography.

---

## 6. ORION

| Capability | Implementation | AI? |
|---|---|---|
| Intent and routing | `understandRequest` + `decideWorkforce` | model + deterministic |
| Mission generation | `workforce/mission.ts` (tasks, approvals, provider requirements, resumable) | deterministic |
| Lead / signal retrieval | `evidence/retrieve.ts` (membership-checked); `orionWorkspaceFacts` links LISA events by stored domain or slugged key (`11a0fdfd`) | deterministic |
| D2 integration | `orionAssessmentReadModel.ts`: runs `discoveryBridge` → `assessCompany` → `opportunityScore` over stored `agentory_pipeline` (the **older** bridge) | deterministic |
| Ranking | `orionRankedList.ts` (verdict from ATLAS evidence; `fit_score` shown as "discovery rank") | deterministic |
| Why it matters | eligibility line + Brain goal links by shared word | deterministic |
| Why now | stored signal (type, date, verification level) | deterministic |
| Next action | rule table (`nextAction`), with approval and cost shown | deterministic |
| Unsupported claims | `evidence/answer.ts` checker; recommendation fact rules ("a goal link is a shared word, not proof") | deterministic guard on model prose |
| Dashboard | cards in message metadata → `OrionRecommendationsPanel` (display only) | — |

**Verdict.** ORION uses stored commercial evidence and Brain goals **deterministically and honestly**, but
shallowly:
- it summarises and ranks what ATLAS and LISA stored;
- it can't initiate research or prioritise against goals beyond word overlap.

The D2 cards exist only on `11bbd747`. Hosted ORION (v39, 2026-12-19) has none of it.

---

## 7. Hardcoding and adaptability

**Probe.** The same deterministic seams were fed five materially different ICPs, offline, using
`industryIdsForVertical`, `companySizeBandsFor` and LISA `planQueries` (script in scratchpad; results below).

| ICP | LinkedIn industry IDs | Size bands | LISA expansion query (first) |
|---|---|---|---|
| US manufacturing / distribution, 10–200 | 25; 1187, 49, 1178 | 1-10 11-50 51-200 | "manufacturer to invest million create jobs new facility economic development United States" ✔ |
| UK hospitals / medical practices, 50–1,000 | 14; 13 | 11-50 … 501-1000 | "Hospitals and Health Care company **announces new manufacturing plant** United Kingdom" ✘ |
| DE e-commerce, 5–50 | 27; 27 | 1-10 11-50 | "family-owned … e-commerce company **expands plant adds jobs** Germany" ✘ |
| IL cybersecurity, 20–500 | **"cybersecurity" → none** (plan refused); "computer and network security" → 118 | 11-50 … 201-500 | "… cybersecurity company **expands plant** …" ✘ |
| CA financial services / banking / credit unions, 100–5,000 | 43; 41; **"credit unions" → none** (refused) | 51-200 … 1001-5000 | "financial services company **announces new manufacturing plant** Canada" ✘ |

**Findings.** Classes: A = safeguard · B = configurable rule · C = unnecessary hardcoding · D = fixture only.

| # | Finding | File | Class |
|---|---|---|---|
| H-1 | LISA expansion templates are plant/production/warehouse-shaped for every industry | `lisa/collectors.ts:105-123` | **C** |
| H-2 | LISA uses only the first geography and the first two industries | `collectors.ts:100-102` | **C** (B if made explicit) |
| H-3 | `extract.ts` hiring/facility regexes are manufacturing-centric ("plant workers", "technicians", "production start") | `lisa/extract.ts:72-110` | C |
| H-4 | Fixed six signal categories; four extension categories declared but unimplemented | `lisa/types.ts:22`, `collectors.ts:22` | B |
| H-5 | Industry vocabulary → LinkedIn ID map has gaps ("cybersecurity", "credit unions"). Refusal is safe, but blocks those ICPs until extended. | `icpDiscoveryConstraints.ts:169` | A (refusal) + B (vocabulary) |
| H-6 | `verticalQualification.ts` knows three verticals (saas / automation_integrator / manufacturer) | `verticalQualification.ts:10` | C (legacy path) |
| H-7 | "Taxonomy label proves no industry" in discovery | `evidenceAuthority.ts:161` | **A** |
| H-8 | Planner refuses an unprovable required criterion unless review-only | `strategy.judge` | **A** |
| H-9 | Size-band and `maxItems` ≤100 caps; DM hard caps (5 people, $0.10) | strategy, `accountDecisionMakers` | A |
| H-10 | Persona title lists (Operations / Plant Manager …) in role taxonomies | `leadRoleTaxonomy.ts`, `intelligence/leads/leadAdaptiveContext.ts` | B. The Brain supplies personas; taxonomies are defaults and abbreviation maps. |
| H-11 | `qualifiedLeadE2E.fixture.ts` in `supabase/functions/_shared` | imported only by a test | D (misplaced, not leaking) |
| H-12 | Dev mocks (`strategyDiscoveryMock`, LISA fixture mode) | gated on `import.meta.env.DEV`, or `LISA_FIXTURE_MODE` + a workspace allowlist | A / D |
| H-13 | Scoring weights (`opportunityScore` 35-point eligibility, caps 49/19) ignore per-customer goal weighting | `commercial/opportunityScore.ts` | B (not configurable today) |
| H-14 | 16+ model ids hardcoded (`gpt-5.6-luna`, `gpt-6.1-terra` …) across `_shared` | many | B (routing is env-overridable in places) |

**Adaptability verdict.** The contract layer (interpretation, mission, eligibility, Brain precedence) is
general: no source change is needed to *express* any of the five ICPs.

The **signal research** layer is not:
- non-manufacturing ICPs get nonsensical expansion queries;
- two of the five ICPs need vocabulary additions before company search can run.

This is the most important adaptability defect.

---

## 8. Agent collaboration

| Workflow | Status | Evidence |
|---|---|---|
| ATLAS independent discovery | offline ✔; hosted flag off; live ✘ | §3.2 |
| LISA independent signals | hosted (v30), live Firecrawl runs on 2026-12-19 | `d1-brain-test-hosted-changes` |
| LISA → ATLAS | **hosted** (v25 structured target + `signalHandoff`) | `6c93d839` |
| ATLAS → LISA | builder only (`lisaResearchRequest`); **no LISA intake** | `atlasHandoff.ts` (cb84ed93) |
| ATLAS D2 → ORION | `11bbd747` read model (older bridge), not hosted. `atlas-product-handoff-v1` has **no consumer**. | §1.1 |
| Company Brain → all agents | hosted views per agent | §5 |
| ORION → orchestration | mission card and routing; ORION never starts paid work from chat | `pilot-chat:2655` |
| Cross-agent evidence | ORION reads leads + signals + Brain; links events by domain or slug key | `11a0fdfd` |

**Duplicate logic.** These pairs overlap:
- D2 read model (Account 1) vs. hand-off builder (mine): two projections of the same row;
- three website readers (§4);
- legacy `run-agent` vs. lead-pipeline discovery;
- two refusal-redaction implementations (conflicting files in §1.1).

**Terminology.** The words mean different things in different modules:

| Term | Meaning in the code |
|---|---|
| eligible | all mandatory checks pass on proven evidence (D1/D2) |
| qualified | ORION's verdict word for eligible; **also** the `lead_candidates` status written for eligible rows |
| commercially assessed | an M-1 row exists (0 today) |
| actionable | DM planning allowed. **Includes pending companies.** |

They need one glossary in the contract, enforced at every consumer.

---

## 9. What the tests actually establish

| Kind | Examples | Establishes |
|---|---|---|
| Unit | evidence authority, collectors, precedence | software contracts and rules |
| Synthetic-provider, real handler | `atlasBroadDiscovery`, `broadScale`, D1/D2 e2e (fake Apify on the real transport) | **orchestration, spend control, dedupe and honesty**. Not intelligence: the interpreter reading is recorded, and the data is synthetic. |
| Database contract | 63 suites (`tests/db-contract`) | RLS, RPC and ledger semantics on a real Postgres (not re-run here) |
| Frontend | 941 Deno + `.cjs` render | display contracts |
| Real-model | `realGpt*` suites, `planner-eval` | opt-in; not run (paid) |
| Hosted TEST acceptance | D1 stages 1–5 (2026-12-19) for LISA and the hand-off | partial: LISA real, ATLAS live refused |
| Live provider | Firecrawl via LISA ✔; Apify via lead-pipeline ✘ | — |

**About 11,000 passing tests prove the guards, not the intelligence.** Whether Agentory finds the *right*
companies for a non-manufacturing customer is untested: no real-model or real-provider evaluation set
exists for other verticals.

---

## 10. Findings by priority

**Critical**
- **C-1.** Diverged, conflicting branches (`11bbd747` vs `cb84ed93`, 7 files). `launch/hardening` is 312
  commits behind. Nothing since 2026-12-19 is hosted except lead-pipeline v25.
- **C-2.** Broad ICP can't yield qualified leads in one pass. The discover → verify route is untested for
  broad ICPs and adds website and model spend.
- **C-3.** No successful live Apify run through lead-pipeline. Cause unknown, because v25 hides the error type.

**High**
- **H-1.** LISA expansion and extraction are manufacturing-shaped (§7 H-1, H-3).
- **H-2.** No pagination or cross-plan dedupe, so 1,000 is unreachable and re-runs re-buy.
- **H-3.** Hand-off contract v1 has no consumer. ATLAS→LISA has no intake.
- **H-4.** Pending companies are DM-actionable (`accountDecisionMakers`, EN11).
- **H-5.** `MODEL_SPEND_CEILING_USD` is still 0.50 on TEST.

**Medium**
- **M-1.** Three website readers.
- **M-2.** Two ATLAS execution paths (legacy run-agent).
- **M-3.** `abortRun` unreachable.
- **M-4.** "qualified" stored for eligible.
- **M-5.** `employee_count` not persisted.
- **M-6.** Lexical Brain matching (goals, industries).
- **M-7.** Vocabulary gaps for the industry-ID map.
- **M-8.** Scoring not configurable per customer.

**Low**
- **L-1.** `.cjs` tests reported as Deno failures.
- **L-2.** TS2352 in `mrleFixtures.ts`.
- **L-3.** Fixture file in `_shared`.
- **L-4.** lisa-monitor version numbering in deploy notes is off by one.

---

## 11. Existing vs. missing

| Exists and works (offline, guarded) | Missing |
|---|---|
| signed and ledgered paid execution, adopt / no-retry, ceilings | one integrated branch; hosted ORION D2; hand-off consumers |
| Brain precedence; no broadening | goal-aware research planning |
| D1 eligibility honesty; review-only planning | broad industry proof in one flow; broad discover → verify e2e |
| LISA pipeline with Firecrawl (hosted, live-tested) | vertical-neutral signal templates; more signal types |
| named-company verification (hosted) | a successful live Apify run |
| D2 assessment / score / DM modules | DM gating on eligible; a live people provider |
| synthetic 10/100/1,000 harness | pagination and continuation; reachable cancel |

---

## 12. Dependency-ordered roadmap (pre-billing)

1. **Integrate.** Merge `cb84ed93` into `11bbd747`, or rebase it onto it. Resolve the 7 conflicts by keeping
   Account 1's API and my redaction, persona and flag-cap fixes. Full regression.
   *Owner decision: which account merges.*
2. **Terminology and contract.** One glossary (eligible / qualified / assessed / actionable). ORION's read
   model consumes `atlas-product-handoff-v1`, or the contract is retired in its favour. Gate DM planning on
   `eligible`.
3. **Deploy offline-verified work to TEST** (needs approval): lead-pipeline (readable refusal types),
   pilot-chat (D2 cards). Restore the model ceiling to 0.25.
4. **Live minimal Apify check** (§13, needs approval).
5. **Broad discover → verify e2e offline** (synthetic) for the exact manufacturing request. Then the same
   for two non-manufacturing ICPs.
6. **Vertical-neutral LISA templates** (industry-agnostic themes; all geographies). Extend the industry-ID
   vocabulary with tests for the five ICPs above.
7. **Pagination with cross-plan dedupe and a cancel handler.** Only then consider scale.
8. **Consolidate website reading** on one grounded reader.
9. **Retire or fence the legacy run-agent discovery path.**

---

## 13. Apify activation: GO / NO-GO criteria

**GO for a minimal live contract check** (one named company, worst case ≈ $0.024) only when all of these hold:
1. The owner confirms in the Apify console: usage limit not reached, a full API token, and both actors with
   builds 0.0.46 / 0.0.21 can run.
2. Lead-pipeline with the readable-refusal fix is deployed with approval (rollback `6c93d839`).
3. The run is approved per stage, and the stop rules apply (any refusal, uncertain charge or overspend).

**GO for a 5-company broad search** (worst case ≈ $0.06) additionally needs:
4. the named-company check succeeded and its receipt prices match the fixtures;
5. approval to set `LEAD_PIPELINE_COMPANY_SEARCH` on TEST;
6. review-only acknowledged: results are *needs verification*, never qualified.

**NO-GO** until the listed work is done:

| Capability | Blocked until |
|---|---|
| qualified broad leads | roadmap 1, 2, 5 |
| 1,000-company or repeated runs | roadmap 7 |
| decision-maker enrichment | roadmap 2 (gate), plus a validated people provider |
| any non-manufacturing customer pilot | roadmap 6 |

### Readiness by criterion (no percentages)

| Criterion | Met? | Evidence |
|---|---|---|
| Paid calls reserved, ledgered, never re-started | ✔ | E4–E7, SC4 |
| No fabricated leads; shortage reported | ✔ | D4 |
| Explicit instructions beat the Brain | ✔ | `missionContract/brain.ts`; units |
| Workspace isolation | ✔ (offline) | W1; db-contract (not re-run) |
| Newest work integrated and hosted | ✘ | §1 |
| Live Apify success | ✘ | AmericanMaid 409 |
| Broad industry proof end-to-end | ✘ | §3.2 |
| Vertical-neutral research | ✘ | §7 probe |
| Scale beyond 100 | ✘ | S2, S3 |
