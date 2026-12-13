# Agentory — Filtering, Qualification and Recommendation Architecture: Full Audit

**Date:** 2026-12-12 · **Type:** read-only investigation + offline simulation · **No code, tests, config, secrets, branches or hosted state were changed.**

**Code baseline:** `claude/brain-v2-integration` @ 550d2e32 (what Brain TEST's `lead-pipeline` and `lisa-monitor` run, per `brain-test deploy-status`). Branches not on it (O1, LISA instruction contract, combined LISA×ORION, workspace-scoped Apify, PR #295) were read with `git diff`/`git show` only.

**Evidence labels used throughout**

| Label | Meaning |
|---|---|
| **[CODE]** | Read from source at the line cited |
| **[HOSTED]** | Observed on Brain TEST `jekgwafobrzamoupehnn` (read-only Management API GETs or the signed-in session under RLS) |
| **[SIM]** | Offline simulation with the real modules and existing fixtures (`tests/fixtures/verifyWorld.ts`); no network, model or provider |
| **[UNVERIFIED]** | Not observable from here; diagnostic commands in §11 |

Paths are relative to `supabase/functions/_shared/` unless they start with `src/`, `tests/` or `supabase/functions/<fn>/`.

---

## 1. Executive summary

1. **Commercial worth is decided by code before GPT sees the company.** Every gate that rejects is deterministic. Each of the six GPT calls on the qualification path either interprets the request (contract interpreter, mission compiler, strategy advisor, flexible-mode industry expansion) or reads evidence and can only *lower* or *settle* a criterion from verbatim quotes (grounded classifier, evaluator verdicts). ORION's ranking is deterministic: the model may only reword (`executiveBrief.ts:13`). **No model call can recommend a company outside the ICP, flag a strategic exception, or reconsider a rejection.**

2. **The Company Brain's size range is always enforced as a hard rule. There is no such thing as a "preferred size."** `leadPipeline/brainContext.ts:86` sets `employee_policy: true` whenever the Brain has a min or max. `missionContract/brain.ts:159–167` then emits `brain:company_size` as `required` / `company_brain_policy`, and `compile.ts:40` turns `required` into `kind: "hard"`. Every other Brain ICP field (geography, industry, business model, stage) is `preferred` and only ranks. So "10–200 employees" in the Brain behaves exactly like the user typing "only 10–200". Simulation confirms it: scenario B (Brain preference) and scenario J (user-mandatory) give identical outcomes.

3. **Size is enforced at five independent points, with zero tolerance:**
   - the provider query filter;
   - LISA V2.2's assessment (`not_a_prospect`, opportunity forced to `none`);
   - the LISA → ATLAS handoff (`icp_mismatch`);
   - ATLAS's verification planner (buys nothing once the size is disproven);
   - the shared eligibility engine (band wholly outside → `fail`).

   ORION hides the resulting `rejected` leads (`CLOSED_LEAD` regex, `executiveBriefContext.ts:74`). A 230-employee manufacturer announcing a $120M expansion is never returned, never researched, never ranked and never surfaced.

4. **LISA and ATLAS disagree about geography.**
   - LISA's assessment treats the Brain geography as a hard mismatch (`lisa/assessment.ts:141`), so the company is marked `not_a_prospect` and the handoff is refused.
   - ATLAS's contract treats the same Brain geography as a preference that only ranks.

   Scenario I: a 120-employee Canadian plant expansion is **qualified by ATLAS when ATLAS evaluates it directly, but LISA refuses to hand it over.**

5. **LISA's own surfaces and ORION's disagree too.** LISA's weekly brief removes `not_a_prospect` signals (`lisa/weekly.ts`). ORION's signal read never looks at `prospect_status`, so the same signal can still appear in ORION's brief.

6. **Rejected companies are mostly unrecoverable.**
   - Discovery persists only qualified and pending companies (`leadPipeline/service.ts:641`). Ineligible ones are counted in the run summary and dropped, with no record, no reason and no undo.
   - Verification of an existing lead writes `rejected`, which stays in the Lead Library, but ORION hides it.
   - The user has no path to say "show me what you filtered out and why".

7. **Two near-identical concepts carry no semantic difference.**
   - The Brain schema has `target_customer.must_have[]` vs `nice_to_have[]`, and `qualification_rules.{required_evidence, reject_if, manual_review_if}`. The current contract path does not consume any of them; only legacy modules read them.
   - Buyer personas are disclosed, never applied (`missionContract/brain.ts`).
   - The schema can express "preferred vs mandatory", but the current pipeline ignores it.

8. **Legacy filters still ship inside deployed bundles.**
   - `companyIcpFilter.ts` (2026-07) hard-rejects on size and by default rejects "giants": oil, government, hospitals, banks, universities and Fortune-500 names.
   - It is still in the import graphs of `pilot-chat` and `run-monitoring-scan`.
   - On Brain TEST the delegation-off chat path does not reach it **[CODE + HOSTED flag]**. Whether `run-monitoring-scan` executes it on a schedule is **[UNVERIFIED]**. Its deployed bundle is also stale vs 550d2e32.

9. **PR #295 encodes the size rule as an acceptance requirement.** Its S2/S8 assertions treat "headcount outside the Brain range → rejected / handoff refused / nothing bought" as correct. That behaviour descends from a **historical product decision** (2026-11-06, `01676319`, refined 2026-11-28). It is not a technical constraint, and not a user requirement unless the user stated the range as mandatory. The gate, S4 and S5 assertions encode factual-integrity and user-policy requirements and are sound. Tests were not modified.

10. **What is right and should stay.** These controls are correct and should not be loosened:
    - workspace scoping;
    - verified-evidence-only handoff;
    - "a model verdict never upgrades a missing fact";
    - verbatim-quote grounding;
    - identity gating;
    - spend caps and plan-hash approvals;
    - user and Brain exclusions;
    - synthetic/fixture isolation.

    The problem is narrower: **one flexible preference (size, and geography in LISA) is enforced as a hard gate, redundantly, before any commercial judgment exists.**

---

## 2. Timeline — filtering generations

Introduction commits are the first `--diff-filter=A` commit on the integration branch. The PR is the first merge carrying it.

| # | Date | Module(s) | Commit / PR | What it introduced | Logic | Replaced | Status today |
|---|---|---|---|---|---|---|---|
| G1 | 2026-07-04 | `companyIcpFilter.ts` (636 l.) | 4f52f62a / #18 | Brain-aware post-source ICP gate for job/people actors: rejects wrong industry, too large/small, disqualified types, default "giants" | Deterministic, substring industry match, `parseEmployeeCount` upper bound of range (`:252`), mega-cap list (`:243`) | Prompt-only discovery | **In bundles** of pilot-chat, run-monitoring-scan, enqueue-lead-mission, resume-stalled-leads. Not reached by delegation-off chat on Brain TEST. Monitoring execution [UNVERIFIED] |
| G1 | 2026-07-05 | `companyBrainIcp.ts` | 30097249 / #19 | Derived ICP + pool pre-rank | Deterministic | — | Imported by many functions (used for ICP derivation) |
| G1 | 2026-07-07 | `icpSignalScorer.ts` | 41719296 / #19 | Radar signal scoring: verified if score≥55 + evidence + real ICP fit; confidence high ≥75; priority urgent ≥82 / high ≥65 / medium ≥45 (`:212–238`) | Deterministic weights | — | **run-radar-scan** only. Deployed v21 on Brain TEST; schedule [UNVERIFIED] |
| G2 | 2026-07-12 | `leadDecision.ts` | caeab6f1 / #28 | "Canonical decision", explainable scoring | Deterministic | — | **Unused**: no function's import graph reaches it |
| G2 | 2026-08-01 | `companyFirstStages.ts` | 1ada028f / #137 | Company-first hiring route: `company_fit_pass/reject/pending`, identity, staffing/aggregator gates | Deterministic gates + semantic pending | Person-first route | pilot-chat, run-monitoring-scan (legacy execution engine) |
| G2 | 2026-08-04 | `leadCommercialPrequalification.ts` | 062ce223 / #1 | Free prequalification from provider payload before paid identity lookups; tiered hiring strength | Deterministic tiers | Pay-per-company identity lookups | 5 bundles incl. lead-pipeline |
| G2 | 2026-08-05 | `companyBrainSemanticFit.ts` | da7255e7 / #1 | "A LinkedIn label is not a business model": industry label → weak metadata; model classifier decides ambiguity; size band **wholly over ceiling** stays a deterministic fail | Hybrid (injected classifier) | `industry_not_in_icp` substring gate | pilot-chat, run-monitoring-scan |
| G2 | 2026-08-06 | `groundedClaims.ts` | 21d9d1fc / #1 | Grounded classifier prompt (`:807`); every quote must be a substring of fetched pages | GPT + deterministic quote check | Ungrounded model claims | lead-pipeline, pilot-chat, run-monitoring-scan |
| G2 | 2026-08-23 | `leadGenericPrequalification.ts` | bd177050 | Generic prequal | Deterministic | — | pilot-chat, run-monitoring-scan |
| G3 | 2026-09-16 | `missionCriteria.ts` (2094 l.) | 29a942c1 / #1 | Criterion kinds `hard / target / opportunity_signal / hypothesis`; sources `user_explicit / user_inferred / company_brain_policy / company_brain_preference / system_default`; `elevated_by` only/must/strictly/exactly/exclusively/excluding | Deterministic compiler | Free-text mission | Most lead functions |
| G3 | 2026-09-18 | `candidateEligibility.ts` | 9036e35f / #1 | **The one decision**: hard fail → ineligible; hard unknown → pending; else eligible; "a preference only ranks" (`:808–822`); evaluator verdicts can only lower | Deterministic + bounded GPT verdicts | Per-route ad hoc gates | lead-pipeline, pilot-chat, provider-discovery, provider-connections, run-monitoring-scan |
| G4 | 2026-10-28/30 | `discoveryProviders/verify.ts`, `sharedQualification.ts` | afbeaad0, 947079ae / #199 | Multi-provider discovery (Apollo, LeadOcean, Apify); provider claims capped at "plausible"; one engine for all providers | Deterministic | Per-provider qualification | lead-pipeline, provider-connections, provider-discovery |
| G4 | 2026-10-31 | `leadPipeline/pipeline.ts`, `icp.ts`, `strategy.ts` | c56d4391, c29977e3 / #199 | Lead pipeline: ICP engine, ranking, GPT-guided provider strategy | Deterministic + GPT pick from enum | — | **lead-pipeline** (deployed, CURRENT) |
| G5 | 2026-11-06 | `missionContract/contract.ts`, `brain.ts` | 3d6cd552, **01676319** / #244 | Mission Contract v4 + Company Brain authority: user → policy (hard) → preference (ranks) → history → defaults; **Brain size = required policy** | Deterministic merge + GPT interpreter | Mission compiler as sole authority | Nearly all; `AGENTORY_MISSION_CONTRACT_V4=enabled` on Brain TEST [HOSTED] |
| G5 | 2026-11-07 | `executiveBriefContext.ts`, `executiveBrief.ts` | 9bc30819 / #250 | ORION V1: deterministic ranking, model wording only | Deterministic | — | daily-brief, pilot-chat |
| G5 | 2026-11-08 | `businessModelCheck.ts` | 5e7ff870 | Proportionate B2B verification from ≤3 first-party pages | GPT grounding + quote check | — | lead-pipeline |
| G6 | 2026-11-10 | `lisa/relevance.ts` | 70bcb33e / #268 | LISA V2 relevance scoring (no size) | Deterministic | — | lisa-monitor, pilot-chat |
| G6 | 2026-11-23 | `leadPipeline/flexibleDiscovery.ts` | 6f6bf1ea / #280 | Flexible mode: **industry** and **excluded company types** become ranking preferences; everything else (incl. size) still gates | Deterministic + one plan-time GPT call | — | lead-pipeline (opt-in per plan) |
| G6 | 2026-11-28 | `signalHandoff.ts`, `exclusionPhrase.ts` | e1da3c38, 6b32828f / #283 | Canonical signal → ATLAS handoff; memory exclusions; whole-word matching | Deterministic | — | daily-brief, pilot-chat, lead-pipeline |
| G7 | 2026-12-05 | `leadPipeline/verifyExisting.ts` | 9f093746 / #287 | ATLAS native verification of existing leads | Deterministic + grounding | — | lead-pipeline (CURRENT) |
| G7 | 2026-12-09 | `lisa/assessment.ts`, `eventFacts.ts`, `leadPipeline/lisaHeldEvidence.ts` | 639571ca, a706838c / #285 | **LISA V2.2**: grounded facts; ICP fit `mismatch` on size **and geography**; `not_a_prospect`; ATLAS reuses LISA facts | Deterministic (+ extraction model, validated) | V2.1 relevance-only | lisa-monitor (CURRENT), pilot-chat, daily-brief |
| G8 | 2026-12-12 | LISA instruction contract (`claude/lisa-instruction-precedence`, 3 commits) | 465626db, 6fac30f6, 2c17ab3b | Explicit user instructions win; one task per objective; mixed-use facility scope; `only_agent` | Deterministic | — | **Not merged** to integration |
| G8 | 2026-12-12 | ORION O1 (PR #294) | a0307abc, 8433549a | Executive context, intent, evidence context, reference policy | Deterministic + wording | — | **Not merged** |
| G8 | 2026-12-12 | Combined LISA×ORION (`claude/integration-lisa-orion-o1`, 9 commits) | e5853e8e (head), 050c93b0 (merge) | G8 LISA + O1 + routing fix; `assessment.ts` mixed-use change only | — | — | **Not merged, not deployed** |
| — | 2026-12-?? | `claude/atlas-workspace-apify-discovery` | b6924dd8, 058f7cfa | Workspace-scoped Apify, bounded website batches | — | — | **Not merged** |
| — | 2026-12-12 | PR #295 `claude/atlas-lisa-acceptance` | dfc8e463 | Offline acceptance tests (no product change) | — | — | Open |

**Branches checked that are already contained in integration (0 commits ahead):** `claude/lisa-real-intelligence`, `fix/lisa-real-yield`, and the atlas-v4-company-first, atlas-flexible-discovery and atlas-v5-g2-g3-memory branches.

**Combined branch impact on filtering [CODE, diff]:** none of G8 changes size, geography or fit logic. `assessment.ts` gains only the mixed-use facility rule (a distribution site counts for a manufacturing scope only when production there is stated). `monitoringInstructions.ts` (+320) governs which signal *categories* are watched and excluded, not company fit.

---

## 3. Inventory of filtering mechanisms

"Deployed" means present in the bundle of a function **running on Brain TEST** and on the executed path. Production function versions are [UNVERIFIED].

| Mechanism | Location | Input | Output | Logic | Active config (Brain TEST) | Executed? |
|---|---|---|---|---|---|---|
| Provider filters | `discoveryProviders/requirements.ts:161–200` → adapters (`adapters/leadoceanV2.ts:37–69`) | **hard** criteria only; `target` → `preferences` (never filter, `leadPipeline/strategy.ts:535`) | provider query: `employeeRange/min/maxEmployees`, `hqCountry`, `industry`, `excludeIndustry` | Deterministic mapping | LeadOcean on; Apify secrets absent | Yes (lead-pipeline) |
| ICP (contract) | `missionContract/brain.ts:140–230`, `compile.ts:40` | Brain profile + request | `required` → hard, `preferred` → target | Deterministic precedence | `MISSION_CONTRACT_V4=enabled` | Yes |
| Employee count | `candidateEligibility.ts:322–336` (`bandSatisfies`); `lisa/assessment.ts:127`; `companyIcpFilter.ts:323–325`; `companyBrainSemanticFit.ts` | band / headcount fact | pass / fail / unknown; LISA mismatch | Band wholly outside → fail; partial overlap → unknown; **no tolerance** | Brain "10–200" → hard | Yes (×5 points, §8) |
| Revenue | none in the contract path | — | — | Not modelled as a criterion today | — | No |
| Geography | contract: `preferred` (Brain) or hard (user); LISA: hard mismatch `lisa/assessment.ts:141`; relevance +15 | HQ / facility country | rank (ATLAS) / **reject** (LISA) | Inconsistent (§12) | Brain: United States | Yes |
| Industry | contract `preferred`; flexible mode relaxes user-required industry; semantic fit (legacy) | label + description | rank / pending | Label ≠ proof; whole-word | Manufacturing, Distribution, Field Services, Contracting | Yes |
| Business model | `leadPipeline/businessModelCheck.ts` + grounded classifier | ≤3 first-party pages | proven / plausible / unknown | GPT reads, code checks quotes | Only when required and the only open check | Yes (paid path) |
| Identity | `sharedQualification.ts` `identityVerdict`; `leadPipeline/identity.ts`; `lisa/identity.ts` | domain / name | match / conflict / none | Deterministic | — | Yes |
| Brain exclusions | `missionContract/brain.ts` (required policy); `exclusionPhrase.ts` whole-word | industry text | hard fail / pending | Deterministic | Consumer retail, Consumer-only, Sole traders, Recruitment agencies | Yes |
| User exclusions | interpreter `necessity: excluded`; approved memory exclusions (`6b32828f`) | request span / memory | hard | Deterministic | — | Yes |
| Buyer persona | `missionContract/brain.ts` `notApplied` | Brain buyer_roles | **disclosed only** | — | CEO, Founder, Ops Director, Head of Ops | Not applied to company fit |
| Trigger detection | `lisa/extract.ts` (deterministic), `lisa/eventFacts.ts` (model extraction, validated) | search hits / pages | observations, facts | Verb+object patterns; verbatim validation | `LISA_SOURCE_READING_ENABLED` | Yes (lisa-monitor) |
| Signal relevance | `lisa/relevance.ts` | observation + Brain | score, band | Weights §6; **size not used** | — | Yes |
| Verification | `lisa/verification`, `signalHandoff.ts` `isVerifiedSignal` | sources | corroborated / self_reported / single_source / contradicted | Counted independent sources | — | Yes |
| Confidence | LISA `assess` event confidence; ATLAS evidence authority (claimed ≤ plausible) | facts | high/medium/low; proven/plausible | Deterministic | — | Yes |
| Qualification | `candidateEligibility.ts:808` | criteria + evidence graph | eligible / pending / ineligible | Hard checks only | — | Yes |
| Opportunity scoring | LISA `assess` (strong ≥3 basis, moderate 2, weak 0–1, **none when mismatch**); `lisa/weekly.ts` | facts | level | Deterministic | — | Yes |
| Ranking | `leadPipeline/pipeline.ts` (match tier), `executiveBriefContext.ts` (§6) | eligible leads + signals | ordered list | Deterministic | — | Yes |
| Dedupe | `priorCompanies` (`leadPipeline/pipeline.ts:332`: already-held company → **ineligible**); LISA event dedupe; lead upsert | keys | drop / merge | Deterministic | — | Yes |
| Pending / rejected / qualified | `verifyExisting.ts:299,539–544` | eligibility | `new` / `qualified` / `rejected` | Deterministic | — | Yes |
| Research prioritization | `verifyExisting.ts` planner; `businessModelCheck.ts` (only companies open *only* on business model) | criteria state | buy / not_needed / if_identity_matches | Disproven → nothing bought | caps §6 | Yes |
| Purchase suppression | `lisaHeldEvidence.ts` (reuse ≤180 d), planner, caps, plan-hash approval | held facts, approval | spend or no spend | Deterministic | caps §6 | Yes |
| ORION recommendations | `executiveBriefContext.ts`, `executiveBrief.ts` | leads, signals, Brain | ≤3 priorities | Deterministic score; model wording validated | — | Yes (daily-brief, pilot-chat) |
| AI commercial judgments | **none authoritative** — see §7 | — | — | — | — | — |
| Legacy giants filter | `companyIcpFilter.ts:243` | company name/industry | reject | Default-on unless Brain targets them | — | In bundle; execution [UNVERIFIED] |
| Radar scorer | `icpSignalScorer.ts:212–238` | radar items | verified / priority | Deterministic thresholds | — | run-radar-scan; schedule [UNVERIFIED] |

---

## 4. Architecture diagram (current, Brain TEST, delegation off)

```
User request
   │
   ▼
Chat Brain (pilot-chat v31)
   ├─ GPT interpreter (missionContract/interpret.ts, "gpt-contract-v4")  → spans, necessity required|preferred|excluded
   ├─ Company Brain merge (missionContract/brain.ts)
   │     size range  ──► REQUIRED / company_brain_policy   ◄── brainContext.ts:86 employee_policy=true whenever a range exists
   │     geo/industry/model/stage ──► PREFERRED (rank only)
   │     exclusions ──► REQUIRED
   │     personas, qualification_rules, must_have/nice_to_have ──► disclosed / not consumed
   ├─ compile.ts:40  required→hard, preferred→target
   └─ Lead route returns a PLAN CARD (executed:false). "Start" → delegateToOrchestrate → DELEGATION_DISABLED_REPLY
                     (UI reaches lead-pipeline only via strategy_plan/run [VITE flag off] and verify_plan/run)
   │
   ▼
lead-pipeline v19 (ATLAS)                                     lisa-monitor v22 (LISA V2.2)
   ├─ requirementsFromMission: HARD → provider filters           ├─ extract (deterministic) + eventFacts (model, verbatim-validated)
   │   [size 10–200 sent to LeadOcean]  ✂ #1                     ├─ relevance (no size)                                    
   ├─ provider returns ≤ requested ×overfetch                    ├─ assess: size outside → mismatch ✂ #2
   ├─ sharedQualification → evaluateEligibility                  │          geo outside  → mismatch ✂ #2b
   │   hard fail → ineligible ✂ #5 (NOT persisted)               │          → not_a_prospect, opportunity none
   │   hard unknown → pending                                    ├─ weekly brief: drops not_a_prospect ✂ #2c
   ├─ grounded business-model check (GPT reads, code quotes)     └─ signal_events row (normalized_value.lisa.assessment)
   ├─ flexible mode: industry/excluded types → rank                                  │
   └─ persist qualified + pending → lead_candidates               buildSignalAtlasHandoff (service.ts, scope null)
                                                                   not verified / excluded / icp_mismatch ✂ #3
                                                                                     │
                                                         ATLAS verify_plan / verify_run (verifyExisting.ts)
                                                           LISA held facts reused (≤180 d)
                                                           size disproven → buy nothing ✂ #4 → rejected
                                                                                     │
                                                                                     ▼
                                                     ORION (executiveBriefContext / executiveBrief, daily-brief v21)
                                                       CLOSED_LEAD hides rejected ✂ #6
                                                       deterministic score; exclusion −30; model rewords only
                                                       LISA signals: prospect_status NOT read (inconsistent with ✂ #2c)
                                                                                     │
                                                                                     ▼
                                                                                   User
```

---

## 5. Stage decision table

| Stage | Inputs / criteria | Adds | Removes | GPT | Hard-coded | Outcomes | Evidence needed | Passed on / persisted | User can recover? | Where a valuable company disappears |
|---|---|---|---|---|---|---|---|---|---|---|
| **Chat Brain** (pilot-chat) | message, Brain profile | criteria with necessity | — | Interpreter proposes spans + necessity (`interpret.ts:46–135`); mission compiler proposal | Precedence (`brain.ts:1–26`); size→required (`brainContext.ts:86`) | plan card; refuses empty missions | none | criteria in plan (not persisted until run) | Yes: user can restate size ("any size") — `compileWithBrain` drops the Brain size when user states one (`brainContext.ts:190`) | **Size becomes hard here** without the user saying so |
| **Company Brain** | profile.icp, target_customer, qualification_rules, memory exclusions | policy/preference criteria | — | none (deterministic merge) | `BRAIN_SIZE_POLICY` (`brain.ts:116,159–167`) | required / preferred / notApplied | — | in contract | Only by editing the Brain | Preferred size not representable |
| **Provider discovery** | hard criteria | candidate rows | anything outside provider filters | Strategy advisor picks one id from an enum (`strategyAdvisorModel.ts`) | `employee_range` filter; overfetch | rows returned | provider's own data | rows to qualification | **No** — never fetched | ✂ #1: B, C, D (and E if provider drops nulls) |
| **ATLAS discovery qualification** | rows + criteria | evidence graph, tier | ineligible rows | Grounded classifier (business model only) | `evaluateEligibility`; `priorCompanies` → ineligible | eligible / pending / ineligible | provider claims ≤ plausible | **qualified + pending persisted** (`service.ts:641`); ineligible counted only | **No** for ineligible | ✂ #5 |
| **LISA** | search hits, pages, Brain target | observations, facts, relevance, assessment | negated/irrelevant hits; weekly drops | Extraction model (facts, verbatim-validated) | relevance weights; size/geo mismatch; weekly ≥45, ≤5 | signal row with `prospect_status` | sources counted | `signal_events` (all, incl. not_a_prospect) | Signal row kept; shown "Not a prospect" (`src/lib/lisaRealView.ts:70`); dropped from weekly brief | ✂ #2 (size), #2b (geo) |
| **LISA → ATLAS handoff** | signal row, workspace | handoff spec | unverified, excluded, icp_mismatch, competitor | none | `isVerifiedSignal`; `exclusionMatch` reads only `nv.company_industry/industry` (`signalHandoff.ts:113`); scope null at `lead-pipeline/service.ts` | ok / refusal | verified + source_url | nothing persisted on refusal | Only by a manual ATLAS request | ✂ #3 |
| **ATLAS verification** | existing lead + LISA held facts | checks, verdict | — | Grounded classifier (business model), evaluator verdicts (only lower) | caps; freshness windows; `HELD_FACT_MAX_AGE_DAYS=180` | qualified / pending / rejected | proven for pass; disproof for fail | `lead_candidates.status` + atlas_verdict | Rejected lead remains in Lead Library | ✂ #4 |
| **ORION** | leads, signals, Brain, goals | ranking reasons | closed/rejected leads; non-elevatable LISA items | Wording only, validated | score formula §6; `MAX_PRIORITIES=3` | ≤3 priorities | elevatable signals need corroboration + URL | not persisted (brief) | Rejected leads hidden; no "show filtered" | ✂ #6 |
| **Recommendations to user** | brief + Lead Library + Signals | — | — | — | — | — | — | — | Partial | — |

---

## 6. Hard-coded rules and thresholds (A–F)

A = security/authorization · B = provider/technical · C = factual verification · D = user-defined mandatory · E = flexible preference enforced as hard · F = commercial judgment GPT could handle (with evidence).

| Rule | Where | Value | Class | Note |
|---|---|---|---|---|
| Workspace scoping of handoff and verify | `signalHandoff.ts` (wrong_workspace), verify service | — | **A** | Keep |
| Owner/admin, plan-hash approval | `leadPipeline/service.ts:8–14, 225–232` | — | **A** | Keep |
| Delegation disabled | pilot-chat `delegationEnabled()` :1249 | `AGENTORY_DELEGATION_ENABLED=false` | **A** | Keep |
| Synthetic-only workspaces / fixture isolation | `ATLAS_SYNTHETIC_ONLY_WORKSPACES`, `.example.test` → dry_run_only | — | **A/C** | Keep |
| Spend caps | `verifyExisting.ts:40–43` | max 25 leads; proposed apify $0.25 / model $0.10; hard $1 / $0.50 | **A/B** | Keep |
| Grounding worst case | `GROUNDING_WORST_USD` | $0.01 | **B** | Keep |
| Business-model pages | `businessModelCheck.ts:34` | 3 pages/company, depth 0, overfetch ×1.5 | **B** | Keep |
| LISA fixture query cap | `lisa-monitor/handler.ts` | 30 | **B** | Keep |
| LeadOcean documented bands | `adapters/leadoceanV2.ts:69` | band enum | **B** | Keep |
| Provider claims ≤ "plausible" | `sharedQualification.ts` | — | **C** | Keep |
| Evaluator verdict never upgrades missing facts; can only lower | `candidateEligibility.ts` | — | **C** | Keep |
| Verbatim quote substring check | `groundedClaims.ts:807–837`, `verifyGroundedResult` | — | **C** | Keep |
| Identity match before reuse/purchase | `lisaHeldEvidence.ts`, `identity.ts` | — | **C** | Keep |
| Held-fact max age | `lisaHeldEvidence.ts` | 180 d | **C** | Reasonable |
| Freshness windows | `verifyExisting.ts` | identity/HQ 365 d, size 90 d, industry/model 180 d | **C** | Reasonable |
| Verified signal = corroborated/self_reported/provider_verified + URL | `signalHandoff.ts` | — | **C** | Keep |
| Headcount conflict → unknown | `lisa/eventFacts.ts:439–443` | >10% apart | **C** | Keep |
| Band partial overlap → unknown | `candidateEligibility.ts:322–336` | — | **C** | Keep |
| Brain/user/memory exclusions | `missionContract/brain.ts`, `exclusionPhrase.ts` | whole-word | **D** | Keep (but see §12 label sensitivity) |
| User "only/must/strictly…" elevation | `missionCriteria.ts` `elevated_by` | — | **D** | Keep |
| **Brain size range → required policy** | `brainContext.ts:86`; `brain.ts:159–167` | any min/max | **E** | Historical decision; no preferred form |
| **Band wholly outside range → fail, zero tolerance** | `candidateEligibility.ts:330–335` | 201 vs max 200 fails | **E** (when the range is a Brain preference) / **D** (when user-mandatory) | |
| **LISA size mismatch → not_a_prospect, opportunity none** | `lisa/assessment.ts:127,168` | zero tolerance | **E** | |
| **LISA geography mismatch → not_a_prospect** | `lisa/assessment.ts:141` | — | **E** | Contradicts ATLAS (preferred) |
| **Handoff refusal icp_mismatch** | `signalHandoff.ts:225` | — | **E** | Inherits LISA verdict |
| **Weekly drops not_a_prospect** | `lisa/weekly.ts` | — | **E** | |
| Provider employee filter from Brain size | `requirements.ts` + strategy | — | **E** (Brain) / **D** (user) | Pre-fetch elimination |
| Already-held company → ineligible in discovery | `leadPipeline/pipeline.ts:332` | — | **B** (dedupe) | Labelled "ineligible", not "duplicate" — misleading in counts |
| Legacy giants filter (oil, gov, hospitals, banks, universities, Fortune-500) | `companyIcpFilter.ts:243` | default on | **E/F** | Commercial judgment in code |
| Legacy size cap from headcount upper bound | `companyIcpFilter.ts:252,323–325` | "5-150" → 150 | **E** | |
| LISA relevance weights | `lisa/relevance.ts:50,136,140` | expansion 25, funding 20, …; industry +20; geo +15; goal +10; recency +10/+5; corroborated +10, single −15, contradicted −40; high ≥60, medium ≥40 | **F** | Commercial weighting |
| Weekly thresholds | `lisa/weekly.ts:29–30` | ≤5 items, score ≥45 | **F** (B for the cap) | |
| Opportunity level | `lisa/assessment.ts` | strong ≥3 basis, moderate 2 | **F** | |
| ORION score | `executiveBriefContext.ts:347–445` | fit×0.6 (else 30); priority +20/+10; signal +10; recency +10; ATLAS pending −10 / verified +10; industry +5/+10; exclusion −30; goal +8; single_source −10; contradicted −40; stale −15 | **F** | Deterministic by design (rule 2) |
| ORION priorities | `executiveBrief.ts:26` | 3 | **B/F** | |
| CLOSED_LEAD regex | `executiveBriefContext.ts:74` | reject/disqualif/archiv/dismiss/lost/won/closed/duplicate/excluded | **F** | Hides machine rejections the same as user rejections |
| Radar thresholds | `icpSignalScorer.ts:212–238` | verified ≥55; high conf ≥75; urgent ≥82, high ≥65, medium ≥45 | **F** | |
| Flexible mode relaxes only industry + excluded types | `flexibleDiscovery.ts:1–20` | — | **E** | Size never relaxable |

---

## 7. GPT audit

Model routing: `gptModelRouter.ts` (default family `gpt-5.6`, `AGENTORY_GPT_MODEL_FAMILY`), `gptProvider.ts:59,69` (`gpt-4.1`, `gpt-4.1-mini`), `modelRoutePolicy.ts` (`AGENTORY_VERIFIED_MODELS`). The exact model each stage resolves to on Brain TEST depends on secrets not read here **[UNVERIFIED]**.

| Call | Where | Function(s) | Output contract | Context / evidence | Allowed | Forbidden | Deterministic override | Influences qualification? |
|---|---|---|---|---|---|---|---|---|
| Contract interpreter | `missionContract/interpret.ts` ("gpt-contract-v4", schema `:46–135`), `gptInterpreter.ts` | pilot-chat, lead-pipeline | strict JSON: entity, count, size `{min,max,necessity required\|preferred,span}`, stages, industries (`excluded`), operations, status | the message only | read necessity from the user's own words ("only/must" in span) | adding unstated requirements; spans not in the message | `ownWords` span check; Brain merge; compile | **Yes, indirectly**: it can mark a *user-stated* size `preferred` → target. It never sees the Brain or a company |
| Mission compiler proposal | `gptMissionModel.ts`, `gptMissionSchema.ts` | pilot-chat, lead-pipeline | mission schema | message | propose | final authority | `compileLeadMission` | Indirect |
| Strategy advisor | `leadPipeline/strategyAdvisorModel.ts` | lead-pipeline | `{strategy ∈ DISCOVERY_STRATEGIES, rationale≤400}` | spec | pick a strategy id | provider names, budgets | `planStrategy` accepts only pre-admitted ids | No |
| Flexible industry expansion | `flexibleDiscovery.ts` `expandIndustries` | lead-pipeline | related industry labels | requested industries | name related labels at plan time | naming companies, evidence | validated, hash-bound, replayed | Ranking only |
| Grounded classifier | `groundedClaims.ts:807` via `businessModelCheck.ts:178` `modelGrounder` | lead-pipeline (+ legacy) | business_model enum; claims with evidence_ids + verbatim excerpts; pass/review | ≤3 first-party pages | settle business model from quotes | inventing facts; choosing providers; contact unlock | `verifyGroundedResult` drops non-substring quotes; failure = unknown | **Yes, narrowly**: business model only |
| Evaluator verdicts | `candidateEligibility.ts` | lead-pipeline etc. | per-criterion verdict with receipts | company-owned receipts | answer interpretive criteria | upgrading missing facts | can only lower | Lower only |
| Semantic fit classifier (legacy) | `companyBrainSemanticFit.ts` | pilot-chat, run-monitoring-scan | `company_fit pass/review/fail`, `agentory_use_case strong/plausible/weak/none` | combined evidence | interpret ambiguity | overruling facts (size band over ceiling stays fail) | deterministic gates first | Legacy path only |
| LISA fact extraction | `lisa/eventFacts.ts` | lisa-monitor, pilot-chat, daily-brief | `EventFactsV1` facts with verbatim excerpts | the read page | extract stated facts; inferred_triggers (never used for qualification) | inference into facts | validator rejects non-verbatim | Facts feed `assess` |
| ORION wording | `executiveBrief.ts` (synthesis mode) | daily-brief, pilot-chat | reworded items | ranked items | reword | reorder, add, drop (rule 2) | validated against deterministic output | No |
| ORION converse | `orionIntelligence.ts` (R1.1) | pilot-chat | chat answer from evidence digest | workspace totals + digest | explain, compare | starting paid work | — | No (reads only) |

**Answers to the required questions**

| Question | Answer | Basis |
|---|---|---|
| Does GPT decide commercial worth, or does code decide before GPT sees the company? | **Code decides first.** Size, geography (LISA), exclusions and identity are evaluated deterministically. The grounded classifier runs only for companies already passing every other required check and open *only* on business model (`businessModelCheck.ts:12–14`). | [CODE] |
| Can GPT recommend outside the ICP? | **No.** No call's output contract has a "recommend despite" field. ORION's model cannot reorder or add. | [CODE] |
| Can it identify strategic exceptions? | **No.** `inferred_triggers` exist on LISA facts but are "never used for qualification" (`eventFacts.ts` type comment). The legacy `agentory_use_case` field is not on the current path. | [CODE] |
| Can it separate weak ICP fit from strong opportunity? | **No.** LISA computes opportunity deterministically and forces it to `none` on any mismatch. There is no axis where "strong opportunity / weak fit" survives. | [CODE, SIM B/C/D] |
| Can it reconsider earlier rejections? | **No.** Rejected discovery rows are not persisted; rejected leads are hidden by ORION; evaluator verdicts can only lower. | [CODE] |

---

## 8. Duplication analysis

**Employee count is evaluated at up to six points for one company:**

| # | Point | Agent | Tolerance | Effect |
|---|---|---|---|---|
| 1 | Provider `employee_range` filter | ATLAS (provider) | none | never fetched |
| 2 | `lisa/assessment.ts:127` | LISA | none | `not_a_prospect`, opportunity none |
| 3 | `lisa/weekly.ts` | LISA | — | hidden from weekly |
| 4 | `signalHandoff.ts:225` | LISA→ATLAS | — | handoff refused |
| 5 | `verifyExisting.ts` planner + `candidateEligibility.ts:322` | ATLAS | none (band) | nothing bought, rejected |
| 6 | `executiveBriefContext.ts:74` (via status) | ORION | — | hidden |

Legacy adds `companyIcpFilter.ts:323` and `companyBrainSemanticFit.ts` where those paths run.

**Geography:** LISA hard (#2b), ATLAS preference, ORION not applied. The two agents contradict each other (§12).

**Exclusions:** contract (hard), handoff `exclusionMatch` (reads only `nv.company_industry` / `nv.industry`, and scope is null at the call site), ORION −30 (ranks, never hides). The three behave differently for the same exclusion.

**Redundant purchases.** Mostly prevented [CODE, SIM]:
- LISA facts are reused within 180 days.
- A disproven size buys nothing.
- One approval maps to one ledger mission (`610a574c`).

Remaining risk: when the LISA handoff is refused, a later independent ATLAS discovery can fetch and evaluate the same company from scratch, because the refusal is not recorded where ATLAS looks. The magnitude is [UNVERIFIED] (the provider ledger is not readable under RLS).

**Does one agent's rejection prevent another's evaluation? Yes.**
- LISA `not_a_prospect` → handoff refused → ATLAS never runs.
- ATLAS `rejected` → ORION hides it.
- Discovery `ineligible` → never stored, so neither LISA nor ORION can see it.

No agent re-examines another's rejection.

---

## 9. Company Brain: preference vs requirement

| Concept | Representable in Brain schema? | Applied by current pipeline? | Where |
|---|---|---|---|
| Ideal / target size | `target_customer.company_size {min,max,label}` | **as hard policy** | `brainContext.ts:86` |
| Preferred (rank only) | `nice_to_have[]` | **No** (legacy readers only) | `normalizeCompanyBrain.ts` |
| Mandatory | `must_have[]`, `qualification_rules.reject_if` | **No** (legacy only); size is mandatory by default instead | — |
| Exclusions | `disqualifiers`, memory exclusions | Yes, hard | `brain.ts`, `exclusionPhrase.ts` |
| Flexible | — | Only via Flexible Discovery (industry + excluded types) | `flexibleDiscovery.ts` |
| Strategic exceptions | — | No | — |
| Manual review | `qualification_rules.manual_review_if` | No | — |
| Task-specific vs long-term | User request overrides the Brain per dimension (`brain.ts:1–26`) | Yes: a user-stated size replaces the Brain size for that mission | `brainContext.ts:190` |
| Buyer personas | `buyer_roles` | Disclosed only | `brain.ts` `notApplied` |

**Is "preferred 10–200" treated differently from "only 10–200"?**
- **Brain-sourced: no.** Both become `kind: "hard"`. The source label differs (`company_brain_policy` vs `user_explicit`) but enforcement is identical. [CODE `brain.ts:159–167`; SIM B ≡ J]
- **User-typed in chat: yes.** "Preferably 10–200" lets the interpreter set `necessity: "preferred"`, which becomes a target that only ranks (`interpret.ts:65–69`, `compile.ts:40`). So the *same words* are preference-capable when typed and policy when stored in the Brain.
- **LISA:** reads the Brain size directly into `target.size` (`lisa/pipeline.ts:165–166`) with no necessity at all, so it is always hard.

Header comment in `brainContext.ts`: "the one Brain rule that is hard is an explicitly enforced size policy". The code does not require anything *explicit*: any range sets the flag. This gap between the documented intent ("explicitly enforced") and the implementation ("any range") is the root cause.

---

## 10. Scenario walk-throughs A–J

Preferred ICP: US manufacturing, 10–200 employees, Agentory selling workflow automation. Northwind-like Brain (size range set; geography and industry preferred; Consumer Retail excluded).

**How the simulation worked [SIM].**
- **Script:** `/private/tmp/claude-501/s/354424919643/scratchpad/scenarios.test.ts`, outside the repo.
- **Modules run** (real, from the PR #295 worktree): `requirementsFromMission`, `lisa/assessment.assess`, `buildSignalAtlasHandoff`, and `handleVerifyRequest` with the `verifyWorld` fixture and a fake Apify.
- **No network, model or paid call.**
- **"Provider returns"** is derived from the hard filter the provider receives. It is not a real provider call.
- **ATLAS verdict** shows what ATLAS would decide if the company reached it as an existing lead. In the real flow B, C, D, I and J never reach it from LISA, because the handoff is refused.

| | Company | Provider returns? | LISA retains? (assessment) | Handoff | Research bought? | ATLAS verdict | ORION sees? | GPT judgment | User sees |
|---|---|---|---|---|---|---|---|---|---|
| **A** | 85 emp, new facility | Yes | Yes — `unqualified`, fit pending, opportunity weak | permitted | Record bought (identity, industry) | **qualified** | Yes (ranked) | none needed | Qualified lead + signal |
| **B** | 230 emp, $120M expansion | **No** (outside filter) | `not_a_prospect`, opportunity **none** ("230 … outside the 10–200 target") | **REFUSED icp_mismatch** | Nothing (LISA fact reused) | **rejected** (`brain:company_size` fail: 230 outside 10–200) | **No** (rejected hidden); signal row may still appear | none | Signal labelled "Not a prospect"; absent from weekly brief |
| **C** | 350 emp, workflow pain | **No** | `not_a_prospect`, none | **REFUSED** | Nothing | **rejected** | No | none | As B |
| **D** | 40,000 global, autonomous division | **No** | `not_a_prospect` (global ≈40,000; the site-scope 400 is ignored) | **REFUSED** | Nothing | **rejected** (36,000–44,000) | No | none | As B. No concept of division/business unit |
| **E** | unknown size, strong expansion | Uncertain: range filters usually drop companies with no headcount **[UNVERIFIED per provider]** | Yes — fit pending, opportunity **strong** | permitted | Record bought | **pending** (size not established) | Yes, ATLAS pending −10 | none | Pending lead "needs review" |
| **F** | perfect fit, no trigger | Yes (company-first) | n/a (no signal) | n/a | Record bought | **qualified** | Yes, lower score (no signal +10) | none | Qualified lead without a reason-to-call |
| **G** | excluded industry (Consumer Retail), strong signal | Yes unless `excludeIndustry` maps exactly | Yes — LISA's assessment does not check exclusions | **REFUSED excluded** (only when an exclusion scope is passed; production call site passes `null`, `lead-pipeline/service.ts`) | Record bought | **qualified** in this run: record label "Retail" did not whole-word match "Consumer Retail". PR #295 S5 (LISA industry "Consumer Retail", no record label) → rejected | Yes, −30 | none | **Label-dependent outcome** (§12) |
| **H** | conflicting headcount | **No** if the provider band is 201–500 | Yes — conflict → headcount unknown → fit pending | permitted | Record bought | **rejected** (record band 201–500) | No | none | Rejected; the conflict is not surfaced as such |
| **I** | Canada, strong potential | Yes (geo is a preference → not a provider filter) | `not_a_prospect` ("facility in Canada, outside your target geography") | **REFUSED icp_mismatch** | (if reached) record bought | **qualified** (geo preference only ranks) | Only if ATLAS gets it by another route | none | **LISA and ATLAS disagree** |
| **J** | 230 emp, ICP made **mandatory** by user | **No** | `not_a_prospect` | **REFUSED** | Nothing | **rejected** (`company_size:10_200` fail; geo/industry unknown) | No | none | **Identical to B** — the user's "mandatory" changes nothing observable |

**Hosted observations [HOSTED, Northwind, Brain TEST]:**
- **17 `signal_events`:**
  - all `lisa-v2.1`, so no V2.2 assessment and no `prospect_status`;
  - 15 unverified and 2 self_reported, so none pass `isVerifiedSignal`;
  - none carries a domain or account_id;
  - several company names are not companies ("Technology", "Group", "Energy", "Trump Administration").
- **10 `lead_candidates`:** status `new`, from one LeadOcean-only plan. The plan summary reads "0 qualified, 10 for review of 5 requested". So the hosted pipeline currently yields pending leads, never qualified ones, and no LISA → ATLAS handoff has occurred.
- **Not observed:** rejected discovery rows (by design not stored), provider ledger (RLS), production.

---

## 11. Deployed vs offline matrix

| Capability | Integration code | Brain TEST deployed | Brain TEST data | Production | Offline tests |
|---|---|---|---|---|---|
| Contract v4 + Brain size policy | ✔ | ✔ (pilot-chat v31, lead-pipeline v19; flag enabled) | plan record present | [UNVERIFIED] | integratedAcceptance, PR #295 |
| Provider size filter | ✔ | ✔ (LeadOcean on) | 10 leads | [UNVERIFIED] | ✔ |
| Shared eligibility engine | ✔ | ✔ | pending only | [UNVERIFIED] | ✔ |
| Flexible discovery | ✔ | ✔ (opt-in) | not observed | [UNVERIFIED] | ✔ |
| Native verification | ✔ | ✔ CURRENT | not observed run | [UNVERIFIED] | ✔ PR #295 |
| LISA V2.2 assessment | ✔ | ✔ lisa-monitor CURRENT | **only V2.1 rows** | [UNVERIFIED] | v22Intelligence, PR #295 |
| LISA → ATLAS handoff | ✔ | ✔ (lead-pipeline) | none (no verified signals) | [UNVERIFIED] | ✔ |
| ORION V1 brief | ✔ | ✔ daily-brief v21 | — | [UNVERIFIED] | ✔ |
| ORION O1 | branch only | ✘ | — | ✘ | branch tests |
| LISA instruction contract | branch only | ✘ | — | ✘ | branch tests |
| Workspace-scoped Apify | branch only | ✘ (no Apify secrets) | — | ✘ | branch tests |
| Legacy companyIcpFilter | ✔ in bundles | in pilot-chat / run-monitoring-scan bundles; run-monitoring-scan **NEEDS DEPLOY** (cc292449) | — | [UNVERIFIED] | legacy tests |
| Radar scorer | ✔ | run-radar-scan v21 | — | [UNVERIFIED] | ✔ |
| enqueue-lead-mission / run-lead-action / provider-discovery / resume-stalled-leads | ✔ | **not deployed** | — | [UNVERIFIED] | ✔ |

**Read-only diagnostics for your Mac.** None of these change anything. Run them from `~/agentory-brain-test`.

```bash
scripts/test-env/brain-test deploy-status
```

```bash
supabase functions list --project-ref ohsdatpvfdjdemstoiuj
```

```bash
supabase secrets list --project-ref jekgwafobrzamoupehnn | grep -E "MODEL|GPT|LISA_|LEAD_PIPELINE|PROVIDER_"
```

To check whether scheduled monitoring or radar runs execute the legacy filter, inspect the cron jobs (read-only SQL in the Brain TEST SQL editor):

```sql
select jobname, schedule, command from cron.job;
```

Provider spend and repeat fetches (Brain TEST SQL editor, read-only):

```sql
select provider, count(*), sum(cost_usd) from provider_usage_ledger group by 1;
```

---

## 12. Gaps and contradictions

1. **Documented intent vs implementation of the Brain size rule.**
   - The comment says "explicitly enforced size policy".
   - The code (`brainContext.ts:86`) enforces any range.
   - There is no Brain field for "preferred size".
2. **LISA geography is hard; ATLAS geography is a preference** (`lisa/assessment.ts:141` vs `brain.ts:182`). Scenario I.
3. **LISA reads the Brain size without necessity** (`lisa/pipeline.ts:165`). Even if the contract learned "preferred size", LISA would still reject.
4. **Opportunity is forced to `none` on any fit mismatch.** This conflates fit with opportunity, so "strong opportunity, weak fit" is unrepresentable.
5. **ORION ignores `prospect_status`.** LISA's weekly brief hides a signal that ORION's brief may still show.
6. **`CLOSED_LEAD` hides machine rejections the same way as user rejections.** There is no distinction between "the user rejected this" and "a size rule rejected this".
7. **Ineligible discovery results are not persisted.** They cannot be audited, explained or recovered.
8. **The handoff exclusion check is incomplete.**
   - Scope `null` at the call site.
   - `exclusionMatch` reads only `nv.company_industry` / `nv.industry`, never LISA V2.2's `facts.industry`.
   - LISA's assessment does not check exclusions at all.
9. **Exclusion outcomes depend on the label.** "Consumer Retail" excluded:
   - a record labelled "Retail" passes;
   - LISA's "Consumer Retail" fails.
10. **No company/division distinction.** D is judged by global headcount. The site or division figure is extracted and ignored for fit.
11. **Unknown size at the provider.** A range filter likely drops companies with no headcount before Agentory can mark them pending. Provider-specific behaviour is [UNVERIFIED].
12. **The Brain schema fields `must_have`, `nice_to_have` and `qualification_rules.*` are unused by the contract path.** They are only read by legacy modules, so they look authoritative in the Brain editor but do nothing here.
13. **`priorCompanies` → "ineligible"** (`pipeline.ts:332`). Duplicates inflate the rejection count under the wrong label.
14. **Flexible Discovery cannot relax size,** the most common commercial exception.
15. **Legacy giants filter** (default-on commercial judgment) still ships in two bundles. Its execution status is unverified.
16. **The hosted LISA data predates V2.2.** No hosted observation of the size/geo assessment exists yet. All V2.2 conclusions rest on [CODE] and [SIM].

**PR #295 classification (tests unchanged)**

| Test | What it encodes | Class |
|---|---|---|
| Gate: unverified → `not_verified` | evidence integrity | Factual (C) |
| Gate: other workspace refused | authorization | A |
| Gate: `.example.test` → dry_run_only | fixture isolation | A/C |
| S2 (×2): outside Brain size → handoff `icp_mismatch` / nothing bought / rejected | **Brain size as hard** | **Commercial assumption (E)**, inherited from 01676319 / 6b32828f |
| S4: LISA facts reused, nothing re-bought | purchase suppression, evidence reuse | C/B |
| S5 (×2): Brain exclusion "Consumer Retail" → fail | user/Brain policy | D |
| S8: size disproven → no purchase | spend control **conditional on** size being hard | Mixed: the no-spend-on-disproof mechanism is C/B; treating size as disproof is E |

**Is auto-rejecting outside the employee range a technical constraint, an explicit user requirement, a historical decision, or an accident?**

It is **a historical product decision whose scope widened by implementation.**
- Commit 01676319 (2026-11-06) introduced Brain authority with size as the one hard Brain rule.
- `brainContext.ts` then sets that rule for *any* stored range.
- LISA V2.2 (2026-12-09) independently adopted the same range as a hard mismatch.

It is not technically required: provider filters are optional, and the engine already supports `target` size. It is a user requirement only when the user states it ("only", "must"), and the pipeline cannot currently tell the difference for Brain-stored ranges.

---

## 13. Recommendations

These are opinion and design, kept separate from the facts above. None has been implemented. Each needs an owner decision, and Company Brain contract changes belong to the Company Brain session.

1. **Give the Brain ICP an explicit necessity per dimension:** `required | preferred | excluded`. Default size to `preferred` unless the owner marks it mandatory. Change `brainContext.ts:86` to honour the field instead of inferring policy from presence. Migrate existing ranges deliberately: ask the owner, don't silently flip.
2. **One reader of Brain fit for all agents.** LISA should take size, geography and exclusions from the same contract output as ATLAS, with necessity, not from `target_customer` directly. That removes contradictions 2 and 3.
3. **Separate fit from opportunity.** Keep LISA's facts and ICP-fit gaps, but stop forcing opportunity to `none`. Add a third state such as `outside_preferences`, distinct from `not_a_prospect` (reserved for required-rule failures and exclusions).
4. **Let strong out-of-preference signals reach ATLAS for free checks only.** The handoff should refuse only on A/C/D grounds (workspace, verification, exclusions, required rules). Preference misses travel with a label. ATLAS's existing no-spend-on-disproof logic stays for *required* rules.
5. **Persist what was filtered.** Store ineligible discovery rows (or a compact reason record) with the failing criterion. Let ORION and the Lead Library show "filtered by your size preference (n)" with a one-click "review anyway". Split `CLOSED_LEAD` into user-closed vs rule-filtered.
6. **Add a bounded GPT "strategic exception" reviewer** after deterministic checks, over already-held evidence only:
   - It may propose "worth a look despite X" with verbatim receipts.
   - It may never pass a required rule, exclusion or authorization.
   - Its output is a recommendation tier, not a qualification.
   - Cost cap and grounding rules stay as today.
7. **Allow tolerance bands for preferred numeric ranges** (for example ±25% or one band up) before calling something a miss. Express it per workspace, not hard-coded.
8. **Provider queries:** send only *required* size to providers. For preferred size, widen the query (one band either side) and rank instead.
9. **Fix the exclusion path:** pass the Brain scope at the handoff call site, read LISA `facts.industry`, and apply exclusions in LISA's assessment. Make matching concept-based rather than label-based, with the result recorded as inferred.
10. **Division awareness:** when a source states site- or division-scope headcount, record it as a separate fact and let the fit check report both (no auto-pass).
11. **Retire or quarantine the legacy filters** (`companyIcpFilter` giants list, `leadDecision.ts`) once `run-monitoring-scan`'s scheduled use is confirmed.
12. **PR #295:** keep the gate, S4 and S5 assertions as permanent requirements. After decision 1, re-parameterise S2/S8 into two cases: Brain size `required` (current behaviour stays correct) vs `preferred` (expect a labelled handoff, no rejection). Do not change them before that decision.

**What must not change:** workspace scoping, owner/admin approvals, plan-hash binding, delegation off, spend caps, verbatim grounding, "verdicts only lower", identity before reuse or purchase, exclusions as hard, fixture/synthetic isolation.

**Coordination:** recommendations 1–2 touch the Company Brain contract (Company Brain session). Recommendation 5's ORION part belongs to the ORION session after O1 lands. 3, 4 and 9 are LISA/ATLAS work and should wait for the combined LISA×ORION revision, per the existing integration plan.
