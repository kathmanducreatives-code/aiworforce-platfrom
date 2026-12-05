# ATLAS verification layer: existing-infrastructure audit (2026-12-04)

Scope: read-only audit of discovery, verification, enrichment and qualification across the repository
(`claude/brain-v2-integration` at `4e0476d8`, older branches, held migrations, edge functions, frontend).

Nothing was built, run, deployed or pushed. No paid calls were made. The database and secrets were not touched.

**Evidence grades used throughout:**
- **[V] verified in code**: file and line cited.
- **[R] reported**: from your message or ATLAS's review. Not independently checked.
- **[A] assumption**: stated with its basis.
- **[H] hosted, unknown**: Brain TEST could not be read from here. The Supabase connection was refused ("You do not have permission"). §9 has the single read-only command that answers every [H] item.

---

## A. Executive summary

**What exists.** There are two complete verification stacks, and both qualify through one shared engine.

1. **Lead V2, inside `run-agent`.** This is the Apify-led mission engine:
   - `leadCapabilityEngine.ts` (12,819 lines), the claim registry and gap router (`evidenceGapRouter.ts`), and the claim verifiers (`claimVerifier.ts`, `claimVerificationPhase.ts`);
   - Firecrawl first-party page purchase through a governed spec (`webEvidenceSpec.ts`, `webEvidenceRunner.ts`), a page store (`company_web_evidence`) and re-evaluation of stored pages (`webEvidenceReevaluation.ts`, `webEvidenceRegrounding.ts`);
   - employer verification (`employerVerification.ts`) and identity resolution (`companyIdentityResolution.ts`).
2. **The lead-pipeline (ATLAS v4/v5) in `lead-pipeline`.** LeadOcean and Apify discovery strategies:
   - Apify company record (`canonical.ts`) with a per-workspace cache (`evidenceCache.ts`, held migration);
   - website business-model check (`businessModelCheck.ts`, Apify crawler plus grounded model);
   - the same shared engine (`sharedQualification.qualifyCompany` → `candidateEligibility.evaluateEligibility`, `evidenceGraph.ts`, `evidenceAuthority.ts`).
3. **Per-row Workbench / Lead Library actions** (`run-lead-action`): `research_company` (Firecrawl), `find_decision_makers` (Apify people search). These produce enrichment summaries, not qualification verdicts.

**What actually works on Brain TEST.** LeadOcean discovery → persistence → the Lead Library [R]. Everything that could *prove* a fact is switched off **by the installer's design**:
- `install-atlas-v5.sh:59` refuses `APIFY_API_TOKEN`, `PROVIDER_APIFY_DISCOVERY_ENABLED` and `DISCOVERY_EVIDENCE_CACHE_ENABLED` [V];
- it never sets `LEAD_PIPELINE_BUSINESS_MODEL_CHECK` [V];
- the evidence-cache migration is not in its migration list (`install-atlas-v5.sh:57`) [V].

**Why all ten stayed pending.** These are not missing modules:
1. **Provider selection plus configuration:** a LeadOcean-only plan on a deployment with no Apify token. Nothing that can prove HQ, size or business model ran. LeadOcean facts are discovery-grade by rule (`evidenceAuthority.ts:26-30`, `:130-148`) [V].
2. **An evidence-authority gap that would have kept them pending even with Apify:**
   - Northwind's targets ("Manufacturing" / "Distribution") and its "Consumer Retail" exclusion need **industry** proof (`capabilityResolution.ts:48-75`, checked by running `proofNeeded`) [V];
   - no approved step offers industry proof;
   - the LinkedIn record's self-declared industry has no proving rule (`AUTHORITY_RULES` has no `industry_taxonomy` entry) [V].

**What to reuse.** The shared engine, the Apify company record with its cache, `businessModelCheck` and the projection/persistence layer. Together they already do everything needed to qualify the ten. They have never been invoked on *existing* rows.

**What genuinely needs building (small):**
- a "verify existing leads" entry point in `lead-pipeline` that runs the existing record → site → engine → persistence chain on stored leads, with no LeadOcean re-purchase;
- one owner decision on industry authority;
- one missing step: `leadocean_plus_apify` never schedules the website check (`strategy.ts:235`) [V].

**Correction to my earlier documents.** `SHARED_COMPANY_RESEARCH_EVALUATION_2026-12-04.md` said option A would close business model "by the grounded site read". That is wrong on two counts:
- the `leadocean_plus_apify` chain has no website step;
- for Northwind's criteria, industry cannot be proven at all under today's rules.

The operator script added on 4e0476d8 is reviewed in §7. Recommendation: **do not apply its SQL**. Supersede it with the native entry point.

---

## 1–2. Architecture and capability inventory

### 1.1 Engines and entry points [V]

| Layer | Implementation | Discovery | Verification | Qualification | Persistence |
|---|---|---|---|---|---|
| Lead V1 / legacy | `run-agent/index.ts` (9,359 lines), `orchestrate`, legacy evidence debt (`webEvidenceDebt.ts`, V1 only per `run-agent/index.ts:5068-5085`) | Apify job boards and YC | model mission evaluation | model verdict (superseded by P5 eligibility) | `lead_candidates` (Scout rows) |
| **Lead V2** | `leadCapabilityEngine.ts`, `claimPlan.ts`, `evidenceGapRouter.ts`, `claimVerificationPhase.ts`, `claimVerifier.ts`, `webEvidence*.ts` | Apify (job search, company search, YC) | company record, Firecrawl pages (`LEAD_V2_WEB_VERIFICATION`, `EVIDENCE_ENRICHMENT`), hiring and funding verifiers, employer verification | `candidateEligibility.evaluateEligibility` (P5) | `lead_candidates`, `company_web_evidence`, P2 spine tables |
| **lead-pipeline v4/v5** | `lead-pipeline/index.ts`, `leadPipeline/{service,strategy,multiProvider,pipeline}.ts` | LeadOcean (`adapters/leadocean*.ts`), Apify (`apifyDiscovery.ts`) | `canonical.ts` record, `businessModelCheck.ts` (Apify crawler), `founderCheck.ts` (**not allowlisted**) | `sharedQualification.qualifyCompany` → same `evaluateEligibility` | `persistRows.ts` → accounts, contacts, `lead_candidates` (`lead_type='lead_pipeline'`) |
| provider-discovery | `provider-discovery/index.ts` (88 lines) | LeadOcean / Apollo / Apify adapters | shared qualification | same engine | (plan/run API) |
| Workbench actions | `run-lead-action` → `leadActionExecutor.ts` → `leadActionRunner.ts` | — | `research_company` (Firecrawl `scrape_url`), `find_decision_makers` (Apify people search), `unlock-founders` | none (enrichment summary only) | `lead_candidates.raw`, contacts |
| Signals | `lisa-monitor`, `run-radar-scan`, `run-monitoring-*`, `signalHandoff.ts` | Firecrawl search, Apify | signal verification statuses | — (timing only) | `signal_events` |

### 1.2 Older branches

- 32 `lead-v2-*` / `codex/*` / agency branches from 2026-10-04 to 10-28 sit on an older lineage. Their only common ancestor with the integration branch is the May root (`15831aeb`), so "N commits ahead" is meaningless. Spot checks:
  - `pendingAdoption` exists on integration (`leadCapabilityEngine.ts`);
  - `emptyEnrichmentReplay.ts` (`codex/discovery-empty-enrichment-reuse`, "stop rebuying answered-empty company enrichment") does **not**. It is a lost efficiency fix [V].
- Every `atlas-*` / `feat/atlas-*` branch is merged. `launch/hardening` ⊂ integration [V].

### 2. Capability inventory

Status key: **Op** = operational on Brain TEST [R/H]; **Off** = implemented, switched off; **ND** = not deployed; **Disc** = implemented but not reachable from the current workflow; **Op-script** = operator script only; **Miss** = missing.

#### Company verification

| Capability | Where | Proves? | Status |
|---|---|---|---|
| Name / legal identity | name from discovery (LeadOcean / Apify); no registry source | legal identity: **nothing** | Miss (legal) |
| Website / domain ↔ company | `sharedQualification.evidenceIdentity` (`:241-270`), `leadPipeline/identity.ts` (`canonicalDomain`, `collapseDuplicateLeads`), `companyIdentityResolution.ts` (V2) | proven only by the company record naming the domain or LinkedIn URL | Off (needs Apify) |
| LinkedIn company identity | `canonical.ts:44` (`harvestapi/linkedin-company`) | yes | Off |
| HQ / presence | same record: `li_record_flagged_headquarters`, `li_record_structured_country` (`evidenceAuthority.ts:135-140`) | yes, with quality conditions | Off |
| Size band | `li_record_declared_size_band` (`:131`); LeadOcean `employee_count` is discovery-grade | yes (band only) | Off |
| Industry / sub-industry | record `provider_industry` (no rule → plausible); `grounded_website_statement` lists `industry` (`:141-143`), but no route schedules it for non-controlled values | **effectively nothing** | **Miss (authority)** |
| Description / activities | record description; `companyEnrichment.ts` summary (research_company) | informational | Off / Disc |
| Parent / subsidiary | none found | — | Miss |
| B2B / B2C / DTC / mixed | `businessModelCheck.ts` + `groundedBusinessModel.ts` + `businessModelMatch.ts`; facets; exclusion screen `candidateEligibility.ts:683+` | yes (grounder accepted) | Off (`LEAD_PIPELINE_BUSINESS_MODEL_CHECK` unset; Apify token absent) |
| Products / services | grounded facets (physical products, software, …); enrichment summary | partial | Off |
| Legitimacy / operating status | none (record existence is implicit) | — | Miss |

#### Decision-maker verification

| Capability | Where | Status |
|---|---|---|
| Person identity, title, LinkedIn | LeadOcean row (`adapters/leadocean.ts:326`), Apify people search (`find_decision_makers`) | Op (provider-reported) |
| Current employer | `employerVerification.ts` (5-valued, V2); `founderCheck.ts` (pipeline: **not allowlisted**, header lines 1-3) | V2: Disc for pipeline leads; pipeline: ND |
| Founder vs executive | `decisionMaker/roleFamily.ts` (`chief_executive` added on b174e633, line 63) | fixed in source, ND |
| Seniority / persona match | `roleFamily.ts`, `decisionMaker/ranking.ts`, `leadPipeline/ranking.ts` | Op (title-based) |
| Person location | LeadOcean `profile_address.country_code` (`leadocean.ts:83`); stored on contact since b174e633 | ND |
| Authority / recency | `PersonVerification` (`requires_role_verification`); no tenure source wired | Miss (recency) |

#### Business intelligence

| Capability | Where | Status |
|---|---|---|
| Hiring | `job_evidence` rule; Apify job search; `hiringClaimVerifier` (V2) | Off (Apify) |
| Funding | `canonical_funding_pair` (Atomus / Pvalyou); `fundingStageVerifier` (V2) | Off / Disc |
| Expansion, facilities, leadership | LISA `signal_events` (Firecrawl search), `run-radar-scan` | Op (LISA, first scan returned 0 events; fix in source) |
| Technology adoption | `builtwith` actor catalogued (`apifyIntelligenceRegistry.ts`) | catalogue only |
| Buying triggers in qualification | `leadPipeline/signals.ts` behind `LEAD_PIPELINE_SIGNALS_ENABLED` (installer-forbidden); LISA→ATLAS `signalHandoff.ts` starts a **new** discovery plan | Off |
| Recency / source reliability | `EVIDENCE_VALIDITY_DAYS` (`candidateObservation.ts:158-162`), authority levels, signal `verification_status` | Op (in engine) |
| Company Brain relevance | `lisa/relevance.ts`, Brain contract compile (`missionContract/brain.ts`) | Op |

#### Data quality

| Capability | Where | Status |
|---|---|---|
| Duplicates | `persistRows.ts` (account by domain, then name; one lead per company, migration `20261108120000`), `ExclusionIndex`, `collapseDuplicateLeads` | Op |
| Entity resolution / domain mismatch | `evidenceIdentity` match/conflict/none; `multiProvider.ts:359-377` refuses mismatched evidence | Op in code; needs a record to act |
| Contradictions | `evidenceGraph.ts` conflicts; `checkBusinessModel` "verified sources disagree" (`candidateEligibility.ts:556`) | Op |
| Missing info | engine `gaps`, Lead Library `pipelineUnverifiedRequirements` (`src/lib/leadLibrary/canonicalLeadView.ts:597`) | Op |
| Provider-reported vs verified | `discoveryProviders/evidenceContract.ts`; `company_facts` statuses (`projection.ts:58-63`, b174e633) | contract Op; company_facts ND |
| Confidence | authority `proven / plausible / insufficient` | Op |
| Expiry / re-verification | validity windows for size (90 d), hiring (30 d), funding (365 d). **No window for geography, identity, industry or business_model** (absent from the table, so `valid_until = null`, never expires) | partial; no re-verification job |

---

## 3. Providers

Provider capability ≠ Agentory implementation. "Deployed" = on Brain TEST [H] unless stated.

| | LeadOcean | Apify | Firecrawl | OpenAI |
|---|---|---|---|---|
| Implemented calls | People search (v1 `adapters/leadocean.ts`, v2 `leadoceanV2.ts`), enrich person (`leadOceanEnrichPerson`, contact data: out of scope) | Pipeline allowlist (`apifyInvoker.ts:32-46`): company record `harvestapi/linkedin-company` ($0.004 + $0.00005/start), company search ($0.002 + $0.001), website crawler (compute, worst $0.01334/run), signal actors. V2 registry: ~19 actors (`actorRegistry.ts`) plus intelligence catalogue | `/v2/scrape`, `/v2/map` (V2 `webEvidenceSpec.ts`), `/v2/search` (LISA `lisa/providers.ts`), `scrape_url` tool (`toolRegistry`) for research_company, `firecrawl-scrape` browser proxy | Mission compiler, strategy advisor, grounded classifier (`groundedClaims.ts`), mission evaluation; routed by `modelRoutePolicy` |
| Returns | person and company rows (company primary address, industry enum, employee count, LinkedIn URLs) | LinkedIn company profile (HQ flag, locations, size band, industry, website), jobs, posts | page markdown, search hits | JSON |
| Role | discovery | discovery + **verification** | verification (V2 pages), enrichment (research_company), events (LISA) | interpretation, grounding |
| Who invokes | `lead-pipeline`, `provider-discovery` | `lead-pipeline` (env `APIFY_API_TOKEN` only; never a workspace connection: `lead-pipeline/index.ts:71-74`), `run-agent`, `run-radar-scan`, `unlock-founders` | `run-agent`, `run-lead-action`, `lisa-monitor`, `firecrawl-scrape` | all |
| Authorization / flags | workspace connection (`workspace_provider_connections`, Vault), `PROVIDER_LEADOCEAN_ENABLED`, `LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED`, `PROVIDER_DISCOVERY_WORKSPACES` | `PROVIDER_APIFY_DISCOVERY_ENABLED`, `APIFY_API_TOKEN`; installer **forbids** both | `FIRECRAWL_API_KEY` (shared), `LISA_FIRECRAWL_API_KEY`, `LEAD_V2_WEB_VERIFICATION`, `EVIDENCE_ENRICHMENT` | `OPENAI_API_KEY` |
| Cost | 1 credit per record; **paid USD/record never evaluated** (Free plan only: `docs/LEADOCEAN_FINAL_VERDICT.md`) | as left | 1 credit/page; search 2 credits/10 results; Hobby $19 / 5,000 credits = $0.0038/credit (repo LISA pilot docs); the price `FIRECRAWL_USD_PER_CREDIT` is otherwise unknown | gpt-5.6-luna $0.20 / $1.20 per 1M tokens (`modelCostModel.ts`) |
| Limits / approval | plan-hash approval, `max_leadocean_records` (default 50), `provider_usage_ledger` reserve → settle | plan-hash-bound `max_apify_usd` (default 0.25, max 5), `ledgeredInvoker`, `maxTotalChargeUsd` per run, async run receipts (`apifyRuns.ts`) | V2: ProviderCallSpec reservation + `verificationStop`; LISA: per-run USD and credit meter | model ledger (`model_call_ledger`) |
| Cache / dedupe | `lead_pipeline_checkpoints` (seen ids); `ExclusionIndex` | `discovery_evidence_cache` (held; off); idempotency keys | `company_web_evidence` (V2 only) | — |
| Errors / fallback | 409 with a reason; key-missing message (`service.ts:588`) | failed run counted at worst case, never retried (`canonical.ts:96-100`) | failure = unknown, never pass | failure = unknown |
| In current ATLAS UI | yes (strategy card) | strategy choices exist (`src/lib/strategyDiscovery.ts`), but runs need the token | Lead Library "Research company" (`LeadDetailActions.tsx:81`) | implicit |

Apollo: implemented, `disabled_pending_validation` (403 on plan, `strategy.ts:200-205`).
Atomus, Pvalyou, memo23 and other actors: V2 only.

---

## 4. The first real Northwind run, traced

Code path (all [V] except the runtime facts marked [R]/[H]):

1. **Chat → ORION / pilot-chat.** A sourcing request becomes an ATLAS planning card (`pilot-chat/index.ts:3989-3991`). It never goes through ORION delegation, which stays off.
2. **Card → `lead-pipeline` `strategy_plan`** (`src/lib/strategyDiscovery.ts:321`). Under `AGENTORY_MISSION_CONTRACT_V4=enabled` (set by the installer, `install-atlas-v5.sh:62`), the mission is compiled with the Company Brain (`contractModeDeps`, `lead-pipeline/index.ts:91-92`). Workspace exclusions apply as REQUIRED criteria (`service.ts:459-470`).
3. **Criteria [H/R]:** HQ geography, a manufacturing/distribution industry, a size band, plus the Brain rule `brain:exclusion:industry:consumer_retail`. Mission criteria are not persisted; the stored `checks` per lead carry their ids. §9 lists them.
4. **Plan / provider selection:** `leadocean_only` → chain `["leadocean.people_search"]` (`strategy.ts:234`). With no Apify token, Apify is `connected: false` (`service.ts:514`), so Apify strategies cannot run.
5. **Approval → run:** 10 LeadOcean records reserved and settled in `provider_usage_ledger` [R].
6. **Normalization:**
   - company HQ comes from `company_data.company_primary_address`;
   - person country from `profile_data.profile_address.country_code` (`leadocean.ts:83,97`). These are separate fields [V].
   - The reported "person location as company HQ" defect [R] could not be confirmed from code: the deployed projection put company HQ claims on `accounts.location` and stored no person location at all. The hosted rows (§9) will settle it.
7. **Identity resolution:** no record, so no proven identity. Canonical evidence is empty (`qualifyCompany`, `sharedQualification.ts:193-201`).
8. **Verification: skipped by plan and by configuration.** No company record, website or founder step is in the chain.
9. **Qualification:**
   - every criterion was `unknown`: HQ needs `hqAuthority` (`candidateEligibility.ts:~264`), size needs the declared band, industry needs a proven item;
   - the exclusion **passed on the generic "Manufacturing" label in the deployed code** (defect, fixed in source b174e633, not deployed);
   - eligibility `pending`; nothing is labelled verified [V].
10. **Scoring:** `leadPipeline/ranking.ts`, review lane.
11. **Persistence:** 10 accounts, contacts and leads, `status='new'` (`projection.ts:76`), `next_action='verify_contact_role'` [R].
12. **Lead Library:** shows unverified requirements (`canonicalLeadView.ts:597-599`).

**Cause classification:**

| Candidate cause | Verdict |
|---|---|
| Provider selection | **primary**: LeadOcean-only cannot prove anything by rule |
| Missing credentials | **yes, by policy**: installer forbids `APIFY_API_TOKEN` |
| Missing flags | **yes**: `PROVIDER_APIFY_DISCOVERY_ENABLED`, `LEAD_PIPELINE_BUSINESS_MODEL_CHECK`, `DISCOVERY_EVIDENCE_CACHE_ENABLED` |
| Undeployed functions | not the cause of pending (the fixes are about correctness) |
| Disconnected modules | Lead V2 verifiers, `research_company` and stored-page re-evaluation cannot act on lead-pipeline rows (§5) |
| Evidence authority rules | **yes, for industry**: no rule can prove "Manufacturing"; would keep them pending even with Apify |
| Incorrect normalization | not established; check hosted rows |
| Overly restrictive requirements | the industry and exclusion criteria are unprovable as worded; see §6 proposals |
| Missing verification orchestration | **yes**: no "verify existing" entry point |

---

## 5. Verification execution paths

| Path | Implementation | Status |
|---|---|---|
| Discover then verify | `leadocean_plus_apify` / `apify_*` (`multiProvider.ts`) | (2) implemented, not usable on Brain TEST (token forbidden) |
| Discover then enrich | phones and signals (`LEAD_PIPELINE_PHONES/SIGNALS_ENABLED`, forbidden) | (2) |
| Verify an existing company / selected lead | `research_company` (`leadActionExecutor.ts:215`) | (3) **disconnected**: `isEnrichmentEligible` refuses rows without `raw.source_proof` / `source_quality` (`companyEnrichment.ts:105-110`); lead-pipeline rows have neither (`projection.ts` writes no such keys), so it returns "no real source proof". It also produces a summary, not a verdict |
| Re-verify pending leads | none | (6) **missing** |
| Re-evaluate cached website evidence | `webEvidenceReevaluation.ts`, `run-agent/index.ts:5261-5300` | (3) only inside a running Lead V2 mission, over that mission's candidates and `company_web_evidence` |
| Verify a list of account IDs | none | (6) |
| Verify through chat | chat creates *discovery* plans only | (6) |
| Verify through the Lead Library | "Research company", "Find decision-makers" buttons (`LeadDetailActions.tsx:81,94`) | (3) see above |
| From LISA / ORION | `signalHandoff.ts` → `strategy_plan` with `signal_id` (`service.ts:383`): **new discovery** seeded by a signal | (4) partial |
| LeadOcean + Apify combined | `leadocean_plus_apify` = LeadOcean + record **without the website step** (`strategy.ts:235`); `apify_leadocean_concurrent` includes it | (2) |
| Firecrawl company verification | V2 `webEvidenceSpec` (governed, ledgered, cached); pipeline uses the **Apify** crawler | (3) for pipeline leads |
| Background / scheduled | `resume-stalled-leads` (continuations only), LISA schedule forbidden | (6) for verification |
| Operator script (4e0476d8) | `scripts/test-project/brain-test/qualify-existing/` | (5) operator only; see §7 |

**Is there a reusable service that qualifies the ten without a new discovery batch?** Every *component* exists and can be called on existing rows:
- `readCompanyRecordsCached`, `checkBusinessModels`, `qualifyCompany` / `verifyLeads`, `projectPipelineLead`, `persistRows`.

No *entry point* wires them to stored leads. The operator script is the only thing that does, and it does so outside the product (§7).

---

## 6. Evidence authority matrix [V]

Rules: `evidenceAuthority.ts:130-148`; graph status: `evidenceGraph.ts`; decisions: `candidateEligibility.ts`.

| Source | Can prove | Needs corroboration / stays provider-reported |
|---|---|---|
| LeadOcean discovery | nothing ("discovery stays discovery", `:26-30`) | HQ, industry, size, title: provider-reported |
| Apify LinkedIn company record (identity proven) | identity (domain or LinkedIn match), HQ (single flag), country (structured locations), size band (declared) | industry (no rule → plausible), associated members (never size), funding and jobs (`insufficient`) |
| Official website (grounded, accepted) | business model; **industry in principle** (`grounded_website_statement` lists it), but only via controlled vocabulary in `matchBusinessModel`. "Manufacturing" vs "b2b physical products" = `unknown` (checked) | identity and HQ: **no rule** (site address is not accepted) |
| Firecrawl search hits | nothing | — |
| Firecrawl scraped pages | via the grounder only (above) | raw page text = `web_claim`, plausible |
| AI-extracted claims | only when quoted, re-checked against the page and accepted (`verifyGroundedResult`); `review` → plausible; contradicted (`self_description_*`) → mixed | ungrounded model output is never proof [V] |
| Third-party directories | none implemented | — |
| News articles | LISA signal events: timing, `verification_status`; never ICP facts | — |
| User-provided | Company Brain rules shape **criteria**, not company facts | no user-fact route |
| Company Brain memories | approved memories feed criteria (`workspaceExclusions`) | not company evidence |
| LISA events | `timing` on a lead, joined by domain or LinkedIn | never HQ, industry or size |

**Answers to your questions:**
- **LinkedIn industry → industry fit?** No. No rule. This is the main blocker for Northwind.
- **Website → identity / HQ?** No. Identity is proven only by the record; HQ only by the record's flag.
- **Multiple sources → size range?** No. Only the declared band; LeadOcean plus LinkedIn agreeing does not prove it.
- **LISA → ATLAS?** As timing only (`signalHandoff`). Not as qualification evidence.
- **Cached evidence across missions?** Company records: yes, per workspace, if the held cache is installed and enabled (it is not). Pages: V2 only.
- **Valid evidence unnecessarily rejected?** Probably yes, in three places:
  1. the LinkedIn self-declared industry is a company's own statement, like the size band, yet it gets no rule;
  2. a "Consumer Retail" exclusion is routed as an industry claim (`proofNeeded`), although `screenWorkspaceExclusion` already decides consumer exclusions from business-model evidence (b174e633);
  3. the website is never accepted for HQ, even when it states a single headquarters address.
- **AI conclusions treated as verified?** Not found. A model reading becomes proof only through the grounder's accepted quote. The fixed exclusion screen now also refuses review-grade and contradicted readings (4e0476d8).

**Proposals, separate and not implemented. Each needs an owner decision:**
- (a) `li_record_self_declared_industry`: the record's industry proves `industry` when identity is proven, with `matchBusinessModel` label matching.
- (b) Treat consumer-type exclusions (`CONSUMER_EXCLUSION` words) as `business_model` proof in `proofNeeded`, so the website step is scheduled.
- (c) Validity windows for geography, industry and business_model (for example 180 days).
- (d) Optional `first_party_hq_statement`, grounded and quoted: HQ from the company's own contact page.

---

## 7. The operator script (4e0476d8) against existing infrastructure

| Question | Finding |
|---|---|
| Duplicates existing functionality? | **Partly.** It reuses the record reader (`readCompanyRecords`), `checkBusinessModels`, `modelGrounder` and `qualifyCompany`. But it adds a **fourth page fetcher** (`qualify.ts:69`, Firecrawl), alongside `webEvidenceSpec` (V2 Firecrawl, governed), `apifyPageFetcher` (pipeline) and `scrape_url` (research_company). It also adds its own USD meter instead of the ledger. |
| Reuses the qualification engine? | **Yes.** `qualifyCompany` → `evaluateEligibility` (`qualify.ts:197+`). |
| Better native path? | **Yes**: a lead-pipeline "verify existing" action (option 2, §H) through the same deps, approval and ledger. |
| Evidence available to other agents? | **No.** Nothing is written to `discovery_evidence_cache` or `company_web_evidence`. Results go only into `lead_candidates.raw` / `accounts.raw` via `apply.sql`. |
| Canonical evidence or summaries? | **Summaries only**: verdict, checks, company_facts. |
| Spending in the normal ledger? | **No.** Local JSON meter only. Apify run-sync reports worst case. |
| Consistent with later missions? | **No.** A later lead-pipeline run replaces `raw.agentory_pipeline` wholesale and leaves `status` alone (`persistRows.ts:16,62-69`). The operator verdict would be erased, and a `qualified` status could remain beside a fresh `pending` verdict. |
| Overwrite risk? | `apply.sql` replaces `qualification` and `statuses.qualification` and sets `status='qualified'` (`qualify.ts:239-257`). Criteria are hand-encoded in `northwind-criteria.json`; drift is refused, but values are human-entered. |

**Verdict:** the script is a sound offline check, but it is not a product path. **Do not run `apply.sql`.** Keep the script only as a test harness, or retire it, once the native entry point exists.

**The five fixes, source versus deployed:**

| Fix | Source | Deployed on Brain TEST |
|---|---|---|
| Generic label never passes a consumer exclusion; consumer → fail, mixed / unconfirmed → review (`candidateEligibility.ts:683-735`) | b174e633 + 4e0476d8, tests `firstRealBatchDefects`, `qualifyExistingOperator` | **No** (lead-pipeline deployed from an earlier ref [H]) |
| Person location on contact, never HQ (`pipeline.ts`, `multiProvider.ts`, `projection.ts:66-72`) | b174e633 | No |
| MD / CEO → `chief_executive` (`roleFamily.ts:63`) | b174e633 | No |
| Identity gate before website evidence | **already existed** (`multiProvider.ts:373-375`); the script mirrors it | existing code yes; never exercised (no record) |
| Fact status `verified / provider_reported / unknown` (`projection.ts:58-63`) | b174e633 | No |

---

## 8. Company Brain and cross-agent use [V]

**Brain → ATLAS criteria.** The contract (`missionContract/brain.ts`, `contractModeDeps`) maps:
- ICP industries, size, geography and personas → criteria and roles;
- exclusion policies and approved memories → required workspace criteria (`legacyWorkspaceExclusions`, `screenWorkspaceExclusion`).

Business goals and buying triggers feed LISA (`lisa/relevance.ts`) and ORION briefs, not qualification.

**Who sees verified company evidence:**

| Agent | Reads | Shares canonical evidence? |
|---|---|---|
| ATLAS (pipeline) | its own run's evidence; `discovery_evidence_cache` (off) | — |
| ATLAS (Lead V2) | `company_web_evidence`, its graph | separate store from the pipeline |
| ORION | `lead_candidates (status, fit_score, reason, next_action)` + `accounts (name, domain, industry)` (`executiveBriefContext.ts:242-293`, `evidence/retrieve.ts:165`) | **no**: never reads checks or evidence |
| LYRA | `signal_events` (`signalContentHandoff.ts`) | signals only |
| LISA | `signal_events`, watch state | no company-evidence read |

The common key is `accounts` (domain / LinkedIn) plus the lead row. **There is no canonical per-company evidence store** that all agents read. Company records (pipeline cache), pages (V2 store) and enrichment summaries (lead raw) are three separate copies.

**Duplicate spend risk:**
- pipeline website pages are not stored at all (`apifyPageFetcher` returns them and they are discarded after grounding);
- V2 and research_company fetch the same domains independently;
- a lead-pipeline rerun re-buys LeadOcean records to re-qualify.

---

## 9. Hosted Brain TEST

Not accessible from this session. Run this one read-only command:

```bash
scripts/test-project/brain-test/verification-layer-audit.sh
```

It prints:
- deployed function versions;
- which verification settings are **present** (names only, never values);
- applied verification migrations;
- the Northwind provider connection's metadata;
- the ten leads with providers, plan, record, business-model status and gaps;
- every stored hard check (criterion id, result, reason): the Northwind criteria themselves;
- the run plans;
- lead types in the workspace;
- the provider ledger;
- both evidence caches;
- signal events tied to the same accounts.

The database part runs in one `READ ONLY` transaction. The SQL was syntax-checked against the local schema copy; no hosted data was read. The script is new and uncommitted in my checkout. It reaches your Mac only if you approve pushing it; otherwise I'll paste it.

**Expected per the code [A]:**
- lead-pipeline, pilot-chat and provider-connections deployed;
- `run-agent` / `orchestrate` on older bundles (`FINAL_DEPLOY_AND_PILOTS_2026-12-03.md:85`);
- `run-lead-action` presence unknown;
- `APIFY_API_TOKEN`, `PROVIDER_APIFY_DISCOVERY_ENABLED`, `LEAD_PIPELINE_BUSINESS_MODEL_CHECK` and `DISCOVERY_EVIDENCE_CACHE_ENABLED` absent;
- `discovery_evidence_cache` absent;
- `company_web_evidence` present but empty for Northwind.

---

## B. Capability matrix

| Capability | Existing implementation | Provider | Deployed | In UI | Real-world tested | Current limitation | Recommended action |
|---|---|---|---|---|---|---|---|
| Discovery (people + companies) | `adapters/leadocean*.ts`, `strategy.ts` | LeadOcean | Yes [R] | Strategy card | Yes (10 records) | paid price unknown | keep |
| Company identity | `evidenceIdentity`, `canonical.ts` | Apify | No (token forbidden) | — | earlier pilots (Test E) [R docs] | off by policy | enable for Northwind TEST |
| HQ | record HQ flag rule | Apify | No | shown as status | Test E [R] | off | enable |
| Size band | record declared band | Apify | No | — | Test E [R] | off; LeadOcean count never proves | enable |
| Industry fit | none that proves non-controlled labels | — | — | — | — | **authority gap** | owner decision (a) |
| Business model / consumer exclusion | `businessModelCheck`, screen | Apify crawler + OpenAI | No (flag unset) | status in Library | MRLE offline only | not in `leadocean_plus_apify`; consumer exclusion routed as industry | add step + proposal (b) |
| Website evidence store | `company_web_evidence` | Firecrawl | table [H] | — | V2 canaries [R docs] | V2-only | make it the one page store |
| Company-record cache | `discovery_evidence_cache` | — | No (held) | — | no | held, forbidden flag | install for TEST |
| Re-evaluate stored pages | `webEvidenceReevaluation` | OpenAI | run-agent (old) | — | V2 canaries | mission-bound | reuse inside verify-existing later |
| Verify existing leads | — | — | — | — | — | **missing entry point** | build (option 2) |
| Research company (Library) | `leadActionExecutor` | Firecrawl | [H] | Button | earlier V1 | refuses pipeline rows; summary only | leave; not qualification |
| Decision-maker employment | `employerVerification`, `founderCheck` | Apify | V2 old / ND | Find decision-makers | V2 | founderCheck not allowlisted | later (P2) |
| Founder vs CEO | `roleFamily.ts` | — | No | role label | offline | ND | deploy with lead-pipeline |
| Person location | projection | LeadOcean | No | contact | offline | ND | deploy |
| Duplicates / entity resolution | `persistRows`, `identity.ts` | — | Yes [R] | Library | yes (10 rows) | — | keep |
| Fact status | `company_facts` | — | No | — | offline | ND | deploy |
| Ledger | `provider_usage_ledger` | all | Yes [R] | — | yes | operator script bypasses it | route all spend through it |
| Buying triggers | LISA, `signals.ts` | Firecrawl / Apify | LISA yes; signals off | Signals page | LISA scan (0 events) | fix in source, not deployed | deploy lisa-monitor |
| Cross-agent evidence | — | — | — | — | — | no shared evidence store; ORION reads status only | P2 design |

## C. Current architecture

```mermaid
flowchart LR
  classDef op fill:#d1fae5,stroke:#047857,color:#064e3b;
  classDef disc fill:#fef3c7,stroke:#b45309,color:#78350f;
  classDef nd fill:#e0e7ff,stroke:#4338ca,color:#1e1b4b;
  classDef miss fill:#fee2e2,stroke:#b91c1c,color:#7f1d1d,stroke-dasharray:4 3;

  U[User in chat]:::op --> PC[pilot-chat: ATLAS planning card]:::op
  PC --> SP[lead-pipeline strategy_plan / run]:::op
  BR[Company Brain contract + exclusions]:::op --> SP
  SP --> LO[LeadOcean people search]:::op
  SP -. token forbidden .-> REC[Apify company record canonical.ts]:::disc
  SP -. flag unset / not in leadocean_plus_apify .-> BM[Website business-model check]:::disc
  REC -.-> CACHE[(discovery_evidence_cache held)]:::disc
  LO --> ENG[Shared engine qualifyCompany → evaluateEligibility]:::op
  REC -.-> ENG
  BM -.-> ENG
  AUTH[Evidence authority rules]:::op --> ENG
  IND[Industry proving rule]:::miss -.-> AUTH
  ENG --> PERSIST[persistRows → accounts / contacts / lead_candidates]:::op
  PERSIST --> LIB[Lead Library]:::op
  PERSIST --> ORION[ORION brief: status + fit only]:::op
  FIX[Defect fixes b174e633 / 4e0476d8]:::nd -.-> ENG
  VE[Verify existing leads entry point]:::miss -.-> REC
  LIB -- Research company --> RLA[run-lead-action research_company]:::disc
  RLA -. refuses pipeline rows .-> FCX[Firecrawl scrape_url]:::disc
  subgraph V2[Lead V2 in run-agent - older bundle, separate missions]
    CAP[capability engine + claim verifiers]:::disc --> WEB[Firecrawl pages governed]:::disc --> CWE[(company_web_evidence)]:::disc --> RE[re-evaluation]:::disc
  end
  LISA[lisa-monitor Firecrawl search]:::op --> SE[(signal_events)]:::op --> ORION
  SE -. new discovery only .-> SP
  OPS[operator script qualify-existing]:::nd -. writes raw only, bypasses ledger .-> PERSIST
```

Green: operational. Amber: exists but switched off or disconnected. Blue: in source, not deployed / operator-only. Red dashed: missing.

## D. Verification lifecycle (as built; dashed = not running today)

```mermaid
flowchart TD
  A[Discovered row LeadOcean / Apify] --> B[Normalize claims: provider_reported]
  B --> C{Company record by LinkedIn URL?}
  C -- no URL / no token --> P1[Identity unproven → pending]
  C -. yes .-> D{Record names this domain or LinkedIn?}
  D -. conflict / none .-> P2[Record refused → pending]
  D -. match .-> E[Proven: identity, HQ flag, size band]
  E -. business model needed & step planned .-> F[3 first-party pages → grounder]
  F -. accepted quote .-> G[business_model proven]
  F -. review / contradicted .-> H[mixed / review]
  E --> I[Evidence graph]
  G --> I
  H --> I
  B --> I
  I --> J[evaluateEligibility vs Brain criteria]
  J --> K{eligible / pending / ineligible}
  K -- ineligible --> X[not persisted]
  K -- eligible / pending --> L[persistRows: one lead per company]
  L --> M[Lead Library: verdict + unverified requirements]
  L --> N[ORION: status + fit score]
  O[LISA event, same domain] -. timing only .-> M
  Q[Expiry: size 90d; geography/industry/business model: never] -. no re-verification job .-> C
```

## E. Duplication and technical debt

1. **Two orchestrators, one engine.** Lead V2 (`leadCapabilityEngine.ts`, run-agent) and lead-pipeline (`multiProvider.ts`) both feed `evaluateEligibility`. That is correct. The engine is not duplicated; only the orchestration is.
2. **Four page fetchers:**
   - `webEvidenceSpec` (Firecrawl, governed, ledgered, stored);
   - `apifyPageFetcher` (pipeline, not stored);
   - `leadActionExecutor` `scrape_url` (summary);
   - the operator script's Firecrawl fetcher (4e0476d8: mine, and redundant).

   **Canonical: `webEvidenceSpec` + `company_web_evidence`**, behind `businessModelCheck.PageFetcher`.
3. **Three evidence copies:** `discovery_evidence_cache` (records), `company_web_evidence` (pages), lead `raw` (verdicts and summaries). Candidate canonical store: a per-workspace company evidence table keyed by domain or LinkedIn slug. Design only, P2.
4. **Two "research" meanings:** `research_company` (enrichment summary, credit-priced) versus verification. Keep them apart in the UI.
5. **Lost fix:** `emptyEnrichmentReplay` (Oct 14 branch) never reached integration.
6. **Operator script:** should not become a parallel path (§7).

**Canonical verification layer:** `lead-pipeline` service plus `sharedQualification` / `candidateEligibility` / `evidenceAuthority`, with the record cache and `businessModelCheck` (fetcher swappable to the governed Firecrawl spec). Lead V2 remains the Apify-signal mission engine.

## F. Prioritized gaps

| P | Gap | Evidence |
|---|---|---|
| P0 | No proving provider configured on Brain TEST (Apify token forbidden; business-model flag unset; cache not installed) | `install-atlas-v5.sh:57-65` |
| P0 | Industry cannot be proven for "Manufacturing / Distribution"; "Consumer Retail" exclusion routed as industry | `capabilityResolution.ts:56-70`; `AUTHORITY_RULES` |
| P0 | No "verify existing leads" entry point; re-qualifying means re-buying discovery | §5 |
| P1 | `leadocean_plus_apify` omits the website business-model step | `strategy.ts:235` |
| P1 | Defect fixes not deployed (generic label passes the consumer exclusion in the deployed code) | b174e633, 4e0476d8 |
| P1 | A rerun replaces `raw.agentory_pipeline` but not `status`, so verdict and status can disagree | `persistRows.ts:62-69` |
| P1 | Operator script bypasses ledger and evidence stores | §7 |
| P2 | No validity window for geography / industry / business_model; no re-verification job | `candidateObservation.ts:158-162` |
| P2 | Pipeline pages not stored; three evidence copies; ORION reads no evidence | §8 |
| P2 | `founderCheck` not allowlisted; employer verification V2-only | `founderCheck.ts:1-3` |
| P2 | `emptyEnrichmentReplay` fix lost | §1.2 |
| P3 | Parent/subsidiary, legal identity, operating status, technology adoption | not implemented |

## G. Cost and provider analysis

**Unit prices:**

| Provider | Unit price | Source |
|---|---|---|
| Apify company record | $0.004 per company + $0.00005 per run | `canonical.ts:19`, re-read 2026-11-21 |
| Apify website crawler | ≤ $0.01334 per run (1 GB × 120 s × $0.40/CU), ≤ 100 pages (33 companies) per run | `apifyInvoker.ts:29-30` |
| Firecrawl | $0.0038 per credit on the Hobby plan, 3 credits per company | repo LISA pilot doc |
| gpt-5.6-luna | about $0.0023 per company | `modelCostModel.ts`; tokens per company **[A]**: about 6.5k in (≤3 × 6,000-character pages plus prompt) and 0.8k out |
| LeadOcean | **L** per record, unknown | paid price never evaluated; only the Free plan was used |

**Cost for 10, 100 and 1,000 companies:**

| Step | 10 | 100 | 1,000 |
|---|---|---|---|
| Discovery: LeadOcean records (~1.43 records per eligible lead in Test E [R]) | 10 L | 100 L | 1,000 L |
| Company record (Apify) | $0.04 | $0.40 | $4.00 |
| Website pages, Apify crawler (worst case) | $0.013 (1 run) | $0.04 (4 runs) | $0.41 (31 runs) [A: 120 s per run suffices] |
| or Website pages, Firecrawl (Hobby) | $0.11 | $1.14 | $11.40 |
| Grounding model | $0.02 | $0.23 | $2.30 |
| **Verification total excl. LeadOcean** | **$0.07–0.17** | **$0.67–1.77** | **$6.7–17.7** |

**Notes:**
- Re-verifying the existing ten adds **no** LeadOcean cost under option 2. Under option 1 (rerun) it costs another 10 L.
- Plan caps: `max_apify_usd` ≤ $5 and `max_leadocean_records` default 50 per run, so 1,000 companies is about 20 approved runs.
- The record cache (when enabled) makes repeat verification of the same company within its validity window free.

## H. Recommended next implementation plan

**Option 1: reuse, no code (configuration + deploy, owner-approved).**
1. Deploy lead-pipeline from the integration head (the fixes).
2. On Brain TEST, Northwind only, set:
   - `APIFY_API_TOKEN` (scoped);
   - `PROVIDER_APIFY_DISCOVERY_ENABLED`;
   - `LEAD_PIPELINE_BUSINESS_MODEL_CHECK=enabled`;
   - optionally apply the cache migration and set `DISCOVERY_EVIDENCE_CACHE_ENABLED`.

   This deliberately overrides the installer's forbidden list; a later installer rerun would refuse.
3. Rerun with `leadocean_plus_apify` (record only), or with `apify_leadocean_concurrent` / `apify_plus_leadocean`. Those two schedule the website step, but only when a criterion needs business-model proof (`strategy.ts:230`). Northwind's industry-type criteria do not, so in practice no website read happens.

**Outcome:** identity, HQ and size proven for the companies that have LinkedIn URLs. **They stay pending on industry** unless the criteria are reworded to controlled phrases (for example "B2B" plus an exclusion of "consumer"). It re-buys LeadOcean records and may return different companies.

**Option 2: minimal integration (recommended). About 1–2 days, all reuse.**
1. **`verify_existing` action in `lead-pipeline`:**
   - input: lead ids;
   - chain: load the stored rows → `CanonicalCompany` → `readCompanyRecordsCached` → `checkBusinessModels` → `verifyLeads` / `qualifyCompany` → `projectPipelineLead` → `persistRows`;
   - same plan-hash approval, `max_apify_usd`, `provider_usage_ledger`, workspace allowlist. No LeadOcean call.
   - Lead Library "Verify" button calls it.
2. **`strategy.ts`:** schedule `apify.website_business_model` in `leadocean_plus_apify` when `proofNeeded` asks for business_model.
3. **Owner decision on authority proposals (a) and (b) in §6.** (a) self-declared LinkedIn industry; (b) consumer exclusions decided by business-model evidence. Without them, Northwind's industry criteria keep every lead pending.
4. **`persistRows`:** set `status` from the new verdict when it replaces `agentory_pipeline`.
5. **Tests:** the existing suites plus one verify-existing test with fake providers.

**Outcome:** the ten are re-qualified in place, for about $0.07–0.17 plus no discovery spend, with evidence in the ledger and cache. Retire the operator script.

**Option 3: full product-native verification (only if needed after option 2).**
- a canonical per-company evidence store shared by ATLAS, ORION, LISA and LYRA (merging the record cache and page store);
- the governed Firecrawl fetcher as the single page source;
- validity windows plus a scheduled re-verification sweep;
- ORION reading checks and evidence;
- LISA events attached as timing on matching accounts.

**Shortest path to real qualified companies:** option 2, steps 1–4, after one owner decision on industry authority (step 3). Option 1 alone cannot qualify Northwind's ten under today's rules.
