# Agentory — Unified Commercial Intelligence Architecture (proposal)

**Status:** design proposal for review. No implementation, merge, deployment,
migration, secret change or paid call is part of this document.
**Owner of the shared contract:** Company Brain session.
**Date:** 2026-12-12.

---

## 0. Summary

Agentory currently turns a workspace's *preferred* customer profile into
*rejection rules*. The clearest case is a stored employee range. It becomes a
hard rule in the mission compiler, a hard filter at the data provider, a "not a
prospect" verdict in LISA, a refused handoff in ATLAS, and a prompt rule in
ORION. A company with a strong buying signal that sits outside the preferred
range is removed before anyone, human or model, can judge whether it is worth
pursuing.

The fix does not need a new qualification engine. Agentory already has:

- a typed hard/target criteria model with provenance (`missionCriteria.ts`);
- a required/preferred mission contract (`missionContract/`);
- an eligibility engine in which only hard criteria can reject
  (`candidateEligibility.ts`);
- providers that already treat target criteria as ranking preferences, not
  filters.

The defect sits **upstream**. Two functions mark every stored size as an
enforced policy. LISA, the ATLAS handoff and ORION each grew their own
interpretation of "fit". A legacy run-agent engine treats every Brain field as
hard.

This proposal:

1. Makes **strength** (preferred / mandatory / excluded) an explicit,
   user-declared property of each Company Brain attribute. The default is
   *preferred*. Existing enforced ranges get a transitional state and are
   never silently weakened.
2. Routes **every** consumer through the one existing criteria model, keyed by
   provenance.
3. Separates four judgements that are tangled today: **factual verification**
   (ATLAS), **mandatory eligibility** (deterministic), **ICP alignment**
   (deterministic, descriptive) and **commercial opportunity** (a model, in one
   shared service).
4. Keeps out-of-ICP companies visible, with distinct states and reasons, and
   never lets visibility trigger paid research.
5. Adds a **bounded exception lane** to discovery, sized for free with
   LeadOcean's count endpoint and capped on the approval card.
6. Retires dead code and narrows the legacy run-agent policy path to the
   same interpretation.

---

## 1. Baseline and coordination record

### 1.1 Provisional integration baseline (not merged)

Latest remote SHAs, confirmed by `git fetch` at the time of writing. There is
no newer work on any of these branches.

| Ref | SHA | Content |
|---|---|---|
| `claude/integration-lisa-orion-o1` | `e5853e8ee5ac4d65d2a9b978594d914da5e1b266` | 550d2e32 + LISA instruction contract + ORION O1. Full regression passed. Hosted acceptance is pending separately. |
| `claude/atlas-workspace-apify-discovery` | `058f7cfa` | ATLAS workspace-scoped Apify discovery and bounded website batches. Based on `00e2cb81`. |
| `claude/atlas-lisa-acceptance` | `dfc8e463d1340aac8ea7bbb53ac97815ae8601a1` | ATLAS offline LISA→ATLAS acceptance tests only. Based on 550d2e32. |
| `claude/brain-v2-integration` | `550d2e3239d15542259f8c99db73fbcde6a6a86f` | Current integration branch. |

- **Merge check:** e5853e8e + 058f7cfa merge with no conflicts (`git merge-tree`).
  Adding dfc8e463 on top also has no conflicts. A local, unpushed snapshot
  of that three-way tree was used for every line reference below that is
  marked *(baseline)*. All other references are at **e5853e8e**.
- **Not built or tested together yet.**
- **One caution about dfc8e463:** some of its acceptance expectations encode
  today's hard-size behaviour. For example, "S2 large enterprise: rejected
  before purchase". They will change under this design (§10).

### 1.2 Audit documents

`docs/integration/AGENTORY_FILTERING_ARCHITECTURE_FULL_AUDIT.md` and
`AGENTORY_CURRENT_FILTERING_ARCHITECTURE_VERIFICATION.md` are **not on any
remote branch**. This session cannot publish them because it does not have
their content. They should be added by ATLAS to this same
documentation-only branch (`claude/unified-commercial-intelligence-architecture`).
This proposal was built from an independent code trace that confirms the five
findings reported from those audits.

### 1.3 Session coordination

The ATLAS and ORION sessions were **not reachable** from this session. They
are not in this account's cloud session list, and no peer session was running
on this machine. Their input is therefore requested through the questions in
§13. **Do not treat this design as final until they have answered.** Each
section names the owning session.

---

## 2. The problem, traced (verified)

```mermaid
flowchart LR
  B[Company Brain\ntarget_customer.company_size\n{min,max,label}] -->|employee_policy: true\nALWAYS when a size exists| C1[brainContext.ts:86\npilot-chat:415]
  C1 --> MC[missionCriteria.ts:1630\nsource company_brain_policy → kind hard]
  C1 --> CT[missionContract/brain.ts:167\nnecessity required]
  MC --> PR[requirements.ts:174-181\nhard → provider FILTER]
  MC --> EL[candidateEligibility\nhard disproven → ineligible]
  B --> RA[run-agent:2464\ncompileEffectiveCompanyPolicy\nALL Brain fields hard]
  B --> LT[lisa/pipeline.ts:166 targetFor\nmonitoringPlan.ts:268-272]
  LT --> LA[lisa/assessment.ts:124-182\nsize / geography → mismatch → not_a_prospect]
  LA --> LW[lisa/weekly.ts:206 dropped]
  LA --> HO[signalHandoff.ts:224\nicp_mismatch → handoff refused]
  LA --> OF[orionWorkspaceFacts.ts:126\n'NOT a prospect']
  B --> OP[orionExecutiveContext.ts:250\n'outside target size … is NOT a priority']
  LA --> UI[src/lib/lisaRealView.ts:70\n'Not a prospect']
```

| # | Defect | Location (e5853e8e unless noted) | Also in hosted code? |
|---|---|---|---|
| D1 | Any stored size becomes an "enforced policy". No user decision is recorded. | `_shared/leadPipeline/brainContext.ts:86` (`compilerBrainContext`); `pilot-chat/index.ts:415` (`brainSizeRule`) | Yes: 550d2e32 (`:86`, `:413`), a0307abc (`:414`) |
| D2 | A Brain-policy size compiles to a hard criterion. | `_shared/missionCriteria.ts:1630`; `_shared/missionContract/brain.ts:159-170` | Yes |
| D3 | Hard criteria become provider filters. | `_shared/discoveryProviders/requirements.ts:174-181` | Yes |
| D4 | LISA treats a size or geography deviation as a confirmed mismatch, then "not a prospect". | `_shared/lisa/assessment.ts:124-130, 144, 169, 180, 182` | Yes (550d2e32 `:168`) |
| D5 | LISA cannot tell a request's size from the Brain's. | `_shared/lisa/pipeline.ts:166` (`targetFor`); `_shared/monitoringPlan.ts:268-272` | Yes |
| D6 | Not-a-prospect signals are dropped from the weekly summary. | `_shared/lisa/weekly.ts:206` | Yes |
| D7 | ATLAS refuses the handoff. | `_shared/signalHandoff.ts:224` (`buildSignalAtlasHandoff`), `:417` | Yes |
| D8 | ORION's prompt deprioritizes by rule. | `_shared/orionExecutiveContext.ts:250` (a0307abc `:193`) | Yes, in a0307abc |
| D9 | ORION's facts repeat LISA's verdict. | `_shared/orionWorkspaceFacts.ts:126` | Yes |
| D10 | A second engine makes industry, stage, business model and size **all** hard. | `_shared/companyBrainEffectivePolicy.ts:165-183`, used by `run-agent/index.ts:2464` and enforced at `:3640, :3689, :4508-4525` and in `compoundSourcingPipeline.ts:538` | Unverified (see §7.2) |
| D11 | The frontend shows "Not a prospect". | `src/lib/lisaRealView.ts:70` | Yes |

**What already works and must be kept:**

- **Brain preferences rank, they don't reject.** Industry, business model,
  stage and location are already "ranks, never rejects" in the contract
  (`missionContract/brain.ts:172-202`).
- **Hedged sizes are already soft.** A hedged user size ("prefer 20–500, include
  strong ones outside") already becomes a target (`missionCriteria.ts:1625-1629`).
- **The request beats the Brain.** A size the user states in the request
  overrides the Brain (`brainContext.ts:186-190`, `missionContract/brain.ts:161`).
- **Only hard criteria can reject.** The modern eligibility engine rejects only
  on hard criteria (`candidateEligibility.ts:808-876`), and providers send target
  criteria as ranking preferences (`requirements.ts:182-186`).
- **Explicit exclusions are kept apart from generic ones.**
  `normalizeCompanyBrain.ts:172`, `missionContract/brain.ts:205+`, approved
  memory exclusions (`brainContext.ts:111-150`).
- **Spend approvals carry caps.** `leadPipeline/multiProvider.ts:142`.

---

## 3. Product principle, made precise

> An ICP attribute is a **preference** unless a person explicitly declared it
> **mandatory**, or declared a value **excluded**.

| Guarantee | Enforced by | Can a model change it? |
|---|---|---|
| Facts come from evidence | ATLAS evidence authority (`evidenceAuthority.ts`, `candidateEligibility.ts`) | No |
| Explicit mandatory requirements | Eligibility engine on `kind:"hard"` criteria | No |
| Explicit exclusions | Exclusion criteria + approved memory exclusions | No |
| Workspace isolation | Existing membership checks and workspace-scoped reads | No |
| Spending | Approval card caps and plan hash (`multiProvider.ts`, `verifyPlanHash`) | No |
| ICP preferences | Ranking, descriptive alignment, model context | It may argue that a deviation does not matter |
| Commercial attractiveness | Shared commercial evaluation (§6) | Yes. This is its job. |

---

## 4. The shared criteria contract (Company Brain owns it)

### 4.1 Extend what exists. Do not add a parallel schema.

These representations exist today:

```ts
// missionCriteria.ts:68-74 (existing)
type CriterionKind   = "hard" | "target" | "opportunity_signal" | "hypothesis";
type CriterionSource = "user_explicit" | "user_inferred"
                     | "company_brain_policy" | "company_brain_preference" | "system_default";
// missionContract/contract.ts (existing): Requirement.necessity = "required" | "preferred",
// Requirement.origin = { source, span, policy }
```

The three strengths map onto them **without a new field**:

| Strength | Criteria model | Contract model |
|---|---|---|
| mandatory | `kind:"hard"`, include polarity | `necessity:"required"` |
| preferred | `kind:"target"` | `necessity:"preferred"` |
| excluded | `kind:"hard"`, `dimension:"exclusion"` (or `polarity:"exclude"`) | exclusion requirement |

**One additive change: provenance detail.** It goes on both models.

```ts
// ADDITIVE, optional. Absent ⇒ read exactly as today.
interface CriterionOrigin {
  // where the value came from (existing `source`, unchanged values)
  source: CriterionSource;
  // NEW: how long it applies
  scope?: "workspace_standing"   // Company Brain
        | "request"              // this request / mission
        | "task_temporary";      // a one-off preference ("for this search, prefer…")
  // NEW: who decided its strength
  strength_basis?: "user_declared"      // a person set preferred/mandatory/excluded
                 | "approved_memory"    // a person approved an agent proposal
                 | "legacy_enforced"    // transitional (§4.4)
                 | "default_preferred"  // nobody declared a strength
                 | "inferred";          // read from wording (hedge, "must", "only")
  memory_id?: string; memory_version?: number;   // already used for exclusions
}
```

**Change in meaning (no new values):**

- `company_brain_policy` will mean **"a mandatory Brain attribute a person
  declared or approved"**. Today it means "any stored size".
- `company_brain_preference` covers every other Brain attribute.

### 4.2 Company Brain schema (additive JSONB; no migration)

`company_brain.profile` is JSON. `target_customer` gains one optional object.

```jsonc
"target_customer": {
  "industries": ["B2B SaaS"], "company_size": {"min": 10, "max": 150, "label": "10–150"},
  "geography": ["United States"], "funding_stage": ["Seed","Series A"], "business_models": ["B2B"],
  "disqualifiers": { … unchanged … },
  "must_have": [ … unchanged prose … ], "nice_to_have": [ … unchanged prose … ],
  // NEW, optional
  "strength": {
    "company_size":    { "level": "preferred", "basis": "user_declared", "set_at": "…", "set_by": "<user id>" },
    "geography":       { "level": "mandatory", "basis": "user_declared", "set_at": "…", "set_by": "…" },
    "industries":      { "level": "preferred", "basis": "default_preferred" }
  }
}
```

Rules:

- **Levels.** `level ∈ {"preferred","mandatory"}`. Exclusions stay where they
  are: `disqualifiers.*` and approved memory items in category `exclusions`.
  They are always hard.
- **Who can set mandatory.** Only a person can set `mandatory`, through the
  existing authorized Brain writer (migrations `20261023120000` and
  `20261024120000`). An AI onboarding draft never writes `strength`. Today
  `draftQuality.ts:322` already fills `must_have` automatically, which is why
  prose fields can never become hard rules.
- **Prose fields stay prose.** `must_have`, `nice_to_have` and
  `qualification_rules.{reject_if, required_evidence, manual_review_if}` are
  model context only. They are already marked "no automated check"
  (`missionContract/brain.ts`, `disclosed_only`). A person can promote a prose
  rule into a structured mandatory or exclusion entry, and that action is the
  explicit declaration.
- **Mirror both normalizers.** Both `src/lib/normalizeCompanyBrain.ts` and
  `supabase/functions/_shared/normalizeCompanyBrain.ts` must read and default
  the field (absent means `default_preferred`).
- **Alternative considered.** Storing strength as approved memory items. That
  gives versioning and approval for free, but the memory tables are in
  `supabase/migrations-held/`, and whether they are applied on Brain TEST is
  unverified. **Recommendation:** use the profile field now. Optionally mirror
  `mandatory` declarations as memory `decision` items (`icp_changed`, already
  a workspace-wide decision type in `brainMemoryModel.ts:54`) once the memory
  tables are confirmed live, which would make ATLAS G4 fingerprinting cover
  them.

### 4.3 The one compiler

One pure function, extending the existing `compilerBrainContext` and
`contractBrainInput`. It turns Brain + request + task preferences into
criteria with provenance:

```
resolveStanding(brain) → StandingCriterion[]      (Company Brain; one place)
compileCriteria(request, standing, taskPrefs) → MissionCriterion[]   (existing compiler, extended)
```

Precedence is unchanged from `missionContract/brain.ts:8-25`:

1. The user's request beats the Brain on any dimension it states.
2. A mandatory Brain attribute applies when the request is silent. If the
   request widens it, the user is asked; this is the existing "rejected
   broadening" behaviour, now limited to *mandatory* attributes only.
3. A preferred Brain attribute applies as `target` when the request is silent.
4. Task-temporary preferences ("for this search, prefer Ohio") are `target`
   with `scope:"task_temporary"`. They never write to the Brain.
5. Exclusions always apply, except that a generic exclusion yields to an
   industry the request asks for (existing `resolveIndustryExclusions`).

**How natural language becomes a strength.** This extends the existing
contract. Chat Brain's RequestV1 already reads `constraints.exclusions` and
`requirements_exclusive` (round 2). Add an optional `strength` to each
requirement:

```ts
// requestV1.ts RequestRequirement (ADDITIVE)
strength?: "mandatory" | "preferred" | null;   // null ⇒ compiler default for the source
```

The Chat Brain prompt gets one instruction. "Only / must / required / exclude"
means mandatory or excluded. "Prefer / ideally / bonus / if possible" means
preferred. Unmarked wording in a request stays **mandatory**, because the user
stated it for this task; that is today's behaviour and is kept. This replaces
the two divergent regexes (`missionCriteria.ts:174` and
`missionContract/coverage.ts:177`) as the authority. The regexes stay as a
deterministic fallback when the model gives no strength. They do not override
a model answer.

### 4.4 Backward compatibility and "do not silently weaken"

There is no record today of a person approving a Brain size as mandatory.
Every enforced range came from D1. Approved *artifacts* do exist, though, and
behaviour changes must be visible:

| Existing thing | Treatment |
|---|---|
| Approved v4 mission contracts (`mission_contract`) whose hash includes `brain:company_size` as `required` | **Frozen.** `interpretationAuthority` (`missionContract/authority.ts:18`) already pins execution to the approved contract. Nothing changes for that mission. |
| Approved v1/v3 missions | **Frozen** through a new `brain_semantics_version` stamp on the persisted mission. Unstamped means legacy behaviour at run time. |
| Approved, active or paused LISA monitoring plans | **Frozen.** The plan stamp (`PLAN_INSTRUCTIONS_VERSION`) gains a new version. Old plans keep their hard size. The plan list offers "re-approve with preferred size". |
| Brain with a stored size and **no** `strength` | **Transitional `legacy_enforced` (mandatory behaviour continues)** until the owner answers a one-time card: *"Your Company Brain's 10–150 employee range has been applied as a hard rule. Keep it mandatory, or make it a preference so strong opportunities outside it stay visible?"* The answer is stored as `user_declared`. |
| Brain with no size | Nothing to migrate. |
| Brain industries, stages, locations, business models (contract mode) | Already preferred. No change. |
| Same attributes under the legacy run-agent engine (D10) | Hard today. **This is a behaviour change**, consolidated in §7 behind the stamp. Brains with no declared strength get the same one-time card per attribute. |
| Explicit exclusions and approved memory exclusions | Unchanged. Always hard. |

**Owner decision needed (Q-B1):** the recommended transitional default above
keeps enforcing until the owner answers. The alternative is
`default_preferred` for every Brain, plus a notice. That follows the product
principle immediately, but weakens behaviour people relied on without their
consent.

---

## 5. Consumers: one interpretation each

Every consumer reads the **criteria with provenance** produced in §4.3. None
re-reads the raw Brain to decide strength.

| Consumer (owner) | Today | Under the contract |
|---|---|---|
| **Company Brain normalization and storage** (CB) — `normalizeCompanyBrain.ts` ×2, `companyBrainCompiler.ts`, `brainContext.ts` | No strength field. Size is forced hard (`:86`). | Reads and defaults `strength`. `employee_policy` is derived from `strength.company_size.level === "mandatory"` (or `legacy_enforced`). `pilot-chat/index.ts:410-416` calls the shared helper instead of its own copy. |
| **Chat Brain and RequestV1** (CB) — `chatBrain.ts`, `requestV1.ts`, `requestV1Parser.ts` | Requirements carry no strength. Hedges are caught by regex. | Optional `requirement.strength`, with exclusions as today (`constraints.exclusions`). The parser drops unknown values. No change to routing. |
| **Mission contract compilation** (CB) — `missionCriteria.ts:1609-1640`, `missionContract/brain.ts:159-202` | Brain size goes hard via `company_brain_policy`. | `company_brain_policy` only for mandatory attributes. Everything else is `company_brain_preference`, i.e. target. Provenance (`scope`, `strength_basis`) is attached. The card shows "preferred" vs "required (your rule)". |
| **Provider discovery** (ATLAS) — `discoveryProviders/requirements.ts`, adapters | Hard means filter, target means preference. | **Unchanged logic.** Fewer criteria are hard. Preferences drive provider ordering and the core lane. The exception lane (§8) is new and bounded. |
| **LISA monitoring plans** (LISA, CB) — `monitoringPlan.ts:268-280` | Request and Brain size/location are merged with no provenance. | The plan target keeps `{value, strength, source}` per dimension: request-stated values are mandatory; Brain values follow the Brain's strength. The plan stamp moves to a new version (frozen old plans, §4.4). |
| **LISA prospect assessment** (LISA) — `lisa/assessment.ts`, `lisa/pipeline.ts:166` | Size/geography deviation means mismatch, then `not_a_prospect`. | `assess` receives criteria with strength. **Mismatch only for mandatory criteria contradicted by a quoted company-scope fact.** A preferred deviation is listed in `icp_fit.deviations[]` with the fact and source. The event's opportunity level is *not* zeroed. The task-specific facility-use check (`:157`) stays mandatory because the user asked for it. |
| **LISA weekly summaries** (LISA) — `lisa/weekly.ts:206` | Drops `not_a_prospect`. | Drops only `mandatory_mismatch` and `user_rejected`. Shows preferred deviations in their own group ("Outside your preferred profile, worth a look") with the reason. |
| **ATLAS handoffs** (ATLAS) — `signalHandoff.ts:209-225, 410-420` | Refuses `icp_mismatch`. | Refuses only a verified **mandatory** mismatch or explicit exclusion (`excluded`, unchanged). Preferred deviations travel *in* the handoff as context. The handoff still never starts paid work by itself. |
| **ATLAS verification** (ATLAS) — `verifyExisting.ts qualifyWith` *(baseline)*, `sharedQualification.qualifyCompany`, `candidateEligibility.evaluateEligibility` | Correct engine. Over-hard input. | **Unchanged engine.** It receives fewer hard criteria. It additionally emits a descriptive `alignment[]` per target criterion (`aligned` / `deviation` / `unknown`, with the fact). No score is added. |
| **ATLAS ranking** (ATLAS) — `leadPipeline/ranking.ts:42` `DEFAULT_WEIGHTS` | Fixed weights for ICP factors. | Kept only for **deterministic ordering inside the review queue before evaluation** (evidence completeness and signal recency). Commercial attractiveness is not derived from these weights; it comes from §6. Q-A3 asks ATLAS whether the weights can be reduced to evidence-only factors. |
| **ORION workspace facts** (ORION) — `orionWorkspaceFacts.ts:126` | "NOT a prospect (confirmed ICP mismatch)". | Shows the derived disposition (§6.4) and the deviation text. A mandatory mismatch keeps its label. A preferred deviation reads "outside preferred size: 1,200 vs 10–150". |
| **ORION prompts and ranking** (ORION) — `orionExecutiveContext.ts:250`, `orionEvidenceContext.ts` | Rule: "outside the Brain's target size … is NOT a priority". | The rule is removed. It is replaced by: "Mandatory requirements and exclusions are already applied, and you never reverse them. Preferred profile deviations are listed as facts: judge whether they matter for *this* opportunity, and say so." ORION reads stored commercial evaluations (§6) and may request one on demand. |
| **Frontend recommendations** (CB, UI) — `src/lib/lisaRealView.ts:70`, `useLeadResults.ts`, `workbench/leadFilters.ts`, `LeadDetailDrawer.tsx`, Company Brain edit drawer | "Not a prospect". No strength editing. | Disposition badges (§6.4). A filter "include outside-preferred". The detail drawer shows deviations, evidence and the model's rationale. The Company Brain drawer gets a preferred/mandatory toggle per attribute and the one-time migration card. |
| **run-agent legacy policy** (ATLAS, CB) — `companyBrainEffectivePolicy.ts`, `companyIcpFilter.ts` | All Brain fields hard. | Consolidated (§7). |

---

## 6. Commercial evaluation (ORION owns the reasoning; CB owns the contract; ATLAS supplies evidence)

### 6.1 Four judgements, kept apart

```mermaid
flowchart TB
  E[Evidence\nATLAS records, websites, LISA held facts,\nprovider claims] --> V[1. Factual verification\nATLAS · deterministic\nproven / plausible / unknown / contested]
  V --> M[2. Mandatory eligibility\ncandidateEligibility · deterministic\neligible / pending / ineligible]
  V --> A[3. ICP alignment\ndeterministic · descriptive\naligned / deviation / unknown per preferred criterion]
  M -->|eligible or pending only| C[4. Commercial evaluation\nshared service · model\npursue_now / investigate / monitor / deprioritize\n+ reasons with evidence ids]
  A --> C
  S[LISA buying signals] --> C
  G[Company Brain goals, positioning,\nproof points, pricing] --> C
  C --> D[Disposition §6.4\n+ proposed next steps\nnever executed without approval]
```

- **Steps 1–3 stay deterministic** and reuse existing modules.
- **Step 4 is the only model judgement.** It never sees a company that is
  `ineligible` on a verified mandatory criterion or excluded, so the model
  cannot override those rules.
- **No tolerance percentages, no commercial weights, no rule-based verdicts.**
  A deviation is stated as a fact (e.g. "1,200 employees, global, LinkedIn
  record 2026-12-01; preferred 10–150"). The model judges whether it matters.

### 6.2 One shared service

**Recommendation: one shared pure module plus one model stage**, consumed by
ATLAS, ORION and the LISA→ATLAS path. There is no new edge function.

- **Module:** `supabase/functions/_shared/commercial/evaluateOpportunity.ts`.
  - It builds the input (§6.3), calls the model via the existing
    `gptStructured` and `routeModel` (as `strategyAdvisorModel.ts` does) on a
    new stage `commercial_evaluation`, and validates the output.
  - It returns `CommercialEvaluationV1`.
  - The call is logged in `lead_model_calls` like every other stage, so cost
    shows up in the existing trace.
- **When it runs.** Only on explicit triggers, so it is bounded:
  - After an approved ATLAS verification run, for companies that are eligible
    or pending. The number of calls is capped by the run's approved model
    budget (`caps.modelUsd` already exists in `verifyPlanHash`).
  - On demand from ORION, for at most the leads shown to the user.
  - When a LISA signal is promoted to ATLAS, for one call.
  - **Never** on a monitoring scan or weekly summary by itself. Those show
    alignment and deviations only.
- **Where results are stored.** Phase 1, with no migration: in the lead's
  existing JSON metadata and the canonical signal's assessment JSON, keyed by
  `input_hash`, so an unchanged input is never re-evaluated. A dedicated table
  is a later, separately approved migration.

**Why shared rather than per agent.** ATLAS (review-queue explanations) and
ORION (executive recommendations) would otherwise each write a different
judgement about the same company from the same evidence. That is exactly the
divergence this design removes. ORION owns the prompt and its revisions.
ATLAS owns the evidence packet. Company Brain owns the schema.

### 6.3 Model input contract

```ts
interface CommercialEvaluationInputV1 {
  version: "commercial-eval-input-1";
  workspace: {
    goals: { thirty_day?: string; ninety_day?: string; quarterly?: string[] };  // Company Brain gtm/goals
    positioning: { promise: string; differentiators: string[]; use_cases: string[];
                   proof_points: string[]; offer: string; pricing: string };    // PositioningV2
    icp_preferences: Array<{ criterion_id: string; dimension: string; value: unknown;
                             strength: "preferred"; source: string; scope: string }>;
    mandatory_applied: Array<{ criterion_id: string; label: string }>;   // for the model's awareness only; already enforced
    exclusions_applied: string[];                                        // already enforced
    must_have_prose: string[]; nice_to_have_prose: string[];             // context, never rules
  };
  company: {
    key: string; name: string; domain: string | null;
    facts: Array<{ evidence_id: string; field: string; value: unknown; status: "proven"|"plausible"|"provider_reported"|"unknown"|"contested";
                   scope?: string; source: string; observed_at: string | null }>;
  };
  signals: Array<{ evidence_id: string; kind: string; summary: string; evidence_level: string;
                   occurred_at: string | null; source_url: string | null }>;
  eligibility: "eligible" | "pending";
  alignment: Array<{ criterion_id: string; outcome: "aligned"|"deviation"|"unknown"; fact_evidence_id?: string; text: string }>;
  uncertainties: Array<{ field: string; reason: string }>;
  investigation_menu: Array<{ capability: "company_record"|"website_read"|"contact_lookup"|"signal_watch"; est_cost_usd: number | null; paid: boolean }>;
  task: { kind: "verification_review"|"executive_question"|"signal_promotion"; user_question?: string };
}
```

### 6.4 Model output contract and validation

```ts
interface CommercialEvaluationV1 {
  version: "commercial-eval-1";
  recommendation: "pursue_now" | "investigate" | "monitor" | "deprioritize";
  headline: string;                                   // one sentence
  commercial_reasons: Array<{ text: string; evidence_ids: string[] }>;    // ≥1
  deviation_assessment: Array<{ criterion_id: string;
                                matters: "likely_blocker" | "manageable" | "not_relevant" | "unknown";
                                why: string; evidence_ids: string[] }>;   // one per alignment.deviation
  risks: Array<{ text: string; evidence_ids: string[] }>;
  open_questions: string[];
  suggested_investigation: Array<{ question: string; capability: "company_record"|"website_read"|"contact_lookup"|"signal_watch"|"none" }>;
  confidence: "low" | "medium" | "high";
}
```

**Server-side validation.** Failures are dropped or the evaluation is
rejected; nothing is repaired by guessing.

1. Every `evidence_ids[]` entry must exist in the input. A reason with no valid
   citation is dropped. If no reason survives, the evaluation is rejected and
   stored as `evaluation_failed`.
2. Numbers in `commercial_reasons` and `risks` must appear in the input facts
   or signals. This is a check against invented facts.
3. `deviation_assessment` must cover exactly the input deviations. It cannot
   introduce new criteria or reference mandatory ones.
4. `suggested_investigation` maps only to the menu. Cost and the paid flag are
   attached by the server from the price list. The model cannot express a
   price, a provider, an approval or a spend. Suggestions appear as proposals
   that need the normal approval card.
5. The model can never change `eligibility`, exclusions, user decisions or
   workspace scope. Those fields are not in the output schema.

### 6.5 Dispositions: preserving opportunities

The pieces are stored as **separate fields**:

- `eligibility`
- `alignment[]`
- `evidence_gaps[]`
- `commercial` (an evaluation or none)
- `user_decision` (an existing memory `decision` on scope `lead` or `signal`;
  `brainMemoryModel.ts` already says decisions do not generalize)

The disposition is **derived** from them for display:

| Disposition | Derived when | Visible by default? | Paid research triggered? |
|---|---|---|---|
| `user_rejected` | The user rejected this lead or signal | No. Kept in history with the reason. | Never |
| `mandatory_mismatch` | A **mandatory** criterion is disproven by fresh, proven evidence, or an explicit exclusion matched | No. Kept with the evidence and the failed criterion. | Never |
| `strategic_exception` | Eligible or pending, ≥1 preferred deviation, and `commercial.recommendation ∈ {pursue_now, investigate}` | Yes, highlighted with the model's rationale | No. Suggestions need approval. |
| `low_priority` | `commercial.recommendation = deprioritize` | Yes, in a collapsed group | Never |
| `missing_evidence` | Pending on a mandatory criterion, or no evaluation possible because of gaps | Yes, with the specific gaps | No. "Verify" is a proposal with a cost. |
| `preferred_deviation` | ≥1 preferred deviation, not yet evaluated | Yes, labelled | Never |
| `aligned` | No deviations | Yes | Never |

When several apply, the precedence is the table order, top to bottom. Every
applicable label is kept as a secondary badge. Evidence and reasons are
retained in every state.

---

## 7. Consolidating the duplicate engines

### 7.1 Inventory and reachability

| Engine or path | Interpretation | Callers (non-test) | Reachable? |
|---|---|---|---|
| **A. `missionCriteria` + `evaluateEligibility`** (`candidateEligibility.ts:808`) | Hard rejects, target ranks | `discoveryProviders/sharedQualification.ts:188` → `leadPipeline/verifyExisting.ts` *(baseline)*, `leadPipeline/pipeline.ts`, `strategy.ts`, `ranking.ts`, `icp.ts`, `leadCapabilityEngine.ts` | **Yes.** lead-pipeline (`verify_plan` / `verify_run` / `strategy_plan`, from `src/lib/leadVerification.ts:141,149` and `src/lib/strategyDiscovery.ts:321`) and run-agent's capability engine. |
| **B. Mission contract v4** (`missionContract/brain.ts`, `authority.ts:37 runtimeBrainGatesFromContract`) | Contract-approved requirements only | `run-agent/index.ts:4508` when `contractOf(mission)` | Yes, for missions carrying `mission_contract`. Whether it is enabled on Brain TEST is unverified (`AGENTORY_MISSION_CONTRACT*` values unknown). |
| **C. `resolveBrainAuthority`** (`missionQualificationContext.ts:585`) | Brain hard where the mission is silent | `leadCapabilityEngine.ts:2735, :9455` | Yes (run-agent capability engine) |
| **D. `compileEffectiveCompanyPolicy`** (`companyBrainEffectivePolicy.ts`) | **All** Brain fields hard; mission can only narrow | `run-agent/index.ts:2464` → `:3640, :3689` (company-first inputs), `:4510-4525` (legacy v1 brain gates for C) | Yes, on the v1 path. pilot-chat → `orchestrate/index.ts:1868` → `run-agent` (edge) **or** `enqueue-lead-mission` → `worker/` (which runs run-agent's handler in-process). Also `src/lib/qualifiedLead/continueSourcing.ts` → `run-agent` (resume). |
| **E. `companyIcpFilter.evaluateCompanyBrainEvidence`** | Tri-state against D's constraints | `compoundSourcingPipeline.ts:538` ← `runAgentCompoundExecution.ts:156` ← `companyFirstQuotaController.ts:701` ← `executeRunAgentCompanyFirstSourcing` ← `run-agent/index.ts:6740` | Only as the `company_first_v1` broad-job fallback, which is gated by `legacyLoopReachable` and `leadOwnership.mayExecute` (`run-agent` ≈ `:6560-6740`). How often it runs on Brain TEST is unverified and needs run telemetry. |
| **F. `companyIcpFilter.filterByIcp` / `icpConstraintsFromIntent` / `icpTopRejectReasons`** | Old ICP filter | **None** outside tests | **Dead.** Retire. |
| `matchedExcludedIndustries`, `DEFAULT_EXCLUDED_INDUSTRIES` | Exclusion matching | `leadQualityGate.ts:12` | Yes. Keep (exclusions are hard). |
| `sizeBandToBounds` | Band parsing | `companyBrainSizeRegistry.ts:21` | Yes. Keep (a utility). |
| **G. LISA `assess`** | Own fit model | `lisa/pipeline.ts:239` | Yes. Converge (§5). |
| **H. `signalHandoff` refusal** | Reads G | `collab/signalToAtlas.ts`, `leadPipeline/service.ts`, `specialistTurns.ts` | Yes. Converge (§5). |
| **I. ORION prompt rule** | Own rule | `orionExecutiveContext.ts:250` | Yes, in hosted pilot-chat a0307abc. Converge (§5). |

### 7.2 Strategy: one authoritative interpretation

**The authority is criteria with provenance (§4.3), evaluated by A.** Each
other path either becomes a reader of those criteria or is retired.

1. **D becomes a projection, not an interpreter.**
   - `compileEffectiveCompanyPolicy` is re-implemented to take the
     standing criteria from `resolveStanding(brain)`.
   - It emits `CompanyBrainHardConstraints` from **mandatory and exclusion
     criteria only**. Preferred values go into the existing *preference*
     fields that `run-agent:4527-4530` already supplies as ranking-only
     (`business_models`, `buyer_roles`, `target_signals`), extended to
     industries, stages and size.
   - `hard_constraints` lists only mandatory dimensions.
   - The output shape is unchanged, so its readers (`:3640`, `:3689`,
     `:4510-4525`, `companyFirstQuotaController`, `runAgentCompoundExecution`)
     need no rewrite.
   - The **version boundary** is the new `brain_semantics_version` stamp on the
     persisted mission (§4.4): unstamped missions get the old projection, so
     approved work keeps its meaning.
2. **C follows automatically**, because it reads D's `hard_constraints` for
   v1 missions and B's contract for v4 missions.
3. **E stays** (the fallback loop) but receives the consolidated constraints.
   Retiring the whole `company_first_v1` loop is a separate ATLAS decision
   (Q-A1), which needs Brain TEST telemetry on how often it actually runs.
4. **F is deleted** in a cleanup commit. Its tests go with it.
5. **G, H and I converge** as described in §5.
6. **Guard against drift:** a cross-engine test feeds the same Brain and
   request to `missionCriteria`, `missionContract/brain`, the D projection,
   LISA `targetFor`/`assess` and the ORION context builder, and asserts they
   classify every dimension the same way.

---

## 8. Cost-aware discovery (ATLAS owns this)

### 8.1 What providers can and cannot do (from the adapters)

- **LeadOcean v2** (`discoveryProviders/adapters/leadoceanV2.ts`; *not wired
  into execution*; enabling it needs separate owner authorization):
  - `POST /v1/companies/count` is a **free exact count**.
  - Search is billed per row returned.
  - Size filters: documented `employeeRange` bands (`:42`), `minEmployees`,
    `maxEmployees`.
  - Ordering: `order: ranked | stable`.
  - No business-model or hiring filter.
  - Its size and HQ values are claims, never proof. The adapter notes HQ is
    wrong for about 29% of companies.
- **Apify** (`leadPipeline/apifyDiscovery.ts`): discovery rows carry a size
  band claim that is used **for ordering only** (`:44-45, :140-145`). Size is
  proven by the company record read, which is paid per company.
- **Evidence already held**:
  - LISA held facts (`leadPipeline/lisaHeldEvidence.ts`; fresh, company-scope
    headcount is reused);
  - the evidence cache (`leadPipeline/evidenceCache.ts`);
  - stored verifications (`verifyExisting.ts`).
- **Approval caps** already bound every paid run (`multiProvider.ts:142-165`).

### 8.2 Bounded strategy

```mermaid
flowchart LR
  Q[Approved criteria] --> L1[Lane 1 · core\nmandatory filters + preferred filters\nmost of the approved budget]
  Q --> L2[Lane 2 · exception\nmandatory filters + the requested buying signal\none preferred dimension relaxed]
  L2 --> CNT[Free count per relaxation\nLeadOcean /count, when enabled]
  CNT --> CARD[Approval card shows both lanes:\ncandidates, records, est. cost, cap]
  L1 --> V[Verify in order:\nheld evidence first → cache → paid record]
  L2 --> V
  V --> EV[Commercial evaluation\nwithin model budget]
```

1. **Preferences guide the core lane.** Lane 1 is today's behaviour. Preferred
   criteria may be sent as provider filters **in this lane only**, because
   that is the cheapest way to find aligned companies.
2. **A bounded exception lane** keeps exceptions findable:
   - Lane 2 keeps every mandatory filter and exclusion.
   - It requires the user's buying signal (hiring, expansion, funding…), so
     Agentory never pays to verify random out-of-profile companies.
   - It relaxes **one** preferred dimension per pass.
   - The relaxation is the provider's next documented value, such as the next
     size band. That is the provider's own vocabulary, not a tolerance
     percentage.
3. **Measure before spending.**
   - With LeadOcean enabled, each relaxation is sized with the free count
     endpoint before it goes on the card.
   - With Apify only, the lane is sized from the discovery rows already
     returned, using their size claims, at no extra cost.
4. **The user approves the split.**
   - The card shows Lane 1 and Lane 2 separately: candidates, records,
     estimated cost and a cap per lane.
   - The planner proposes Lane 2's share; it is not a constant in code. It is
     derived from the requested count and the counts above, and the user can
     set it to zero.
   - The existing approval hash covers both lanes.
5. **Reuse before buying.** Verification reads LISA held facts, then the cache,
   then stored verifications, and only then buys a record. This is today's
   order, kept.
6. **Signal-led exceptions are free.** The largest source of valuable
   exceptions is LISA. Under §5, a strong event at an out-of-range company
   stays visible as `preferred_deviation`, with **zero** added cost. Paying to
   verify it is a separate, explicit approval.

### 8.3 Cost implications

| Change | Cost effect |
|---|---|
| LISA, handoff and ORION stop discarding deviations | None. Display only. |
| Brain size becomes preferred in Lane 1 | None by itself. Same filters in the core lane. |
| Exception lane | Bounded by its own approved cap. Zero when the user sets it to zero. Counts are free (LeadOcean) or already paid for (Apify rows). |
| Commercial evaluation | One structured model call per evaluated company. Bounded by the run's existing `caps.modelUsd`. Cached by input hash, logged in `lead_model_calls`. Never on scans or summaries. |
| Verification of exceptions | Same per-company record cost as any lead. Only after approval. |

---

## 9. Exact component changes (for the implementation phase; none made now)

| # | Component | Change | Owner |
|---|---|---|---|
| C1 | `_shared/normalizeCompanyBrain.ts`, `src/lib/normalizeCompanyBrain.ts` | Read and default `target_customer.strength`. Tests pin parity. | CB |
| C2 | `_shared/leadPipeline/brainContext.ts:74-89`, `pilot-chat/index.ts:410-416` | `employee_policy` from the declared strength. pilot-chat calls the shared helper. Add `resolveStanding`. | CB |
| C3 | `_shared/missionCriteria.ts:1609-1640`, `missionContract/brain.ts:159-202`, `missionContract/contract.ts` | Strength- and provenance-aware compilation. Optional `scope` / `strength_basis`. Card labels. | CB |
| C4 | `requestV1.ts`, `requestV1Parser.ts`, `chatBrain.ts` | Optional `requirement.strength`. One prompt instruction. Parser drops unknown values. | CB |
| C5 | `monitoringPlan.ts:268-280`, `monitoringInstructions.ts` | Per-dimension `{value, strength, source}`. New plan stamp version. Old plans frozen. | LISA + CB |
| C6 | `lisa/pipeline.ts:164-178`, `lisa/assessment.ts:103-190` | Mandatory-only mismatch. `icp_fit.deviations[]`. Opportunity not zeroed by a deviation. | LISA |
| C7 | `lisa/weekly.ts:175-210` | New exclusion reasons. "Outside preferred profile" group. | LISA |
| C8 | `signalHandoff.ts:209-225, 410-420` | Refuse only mandatory mismatch or exclusion. Carry deviations. | ATLAS |
| C9 | `leadPipeline/verifyExisting.ts`, `sharedQualification.ts` | Emit descriptive `alignment[]`. | ATLAS |
| C10 | `_shared/commercial/evaluateOpportunity.ts` (new), `gptModelRouter` stage `commercial_evaluation` | Shared service with §6.3–6.4 contracts and validation. | CB (schema), ORION (prompt), ATLAS (evidence packet) |
| C11 | `orionExecutiveContext.ts:250`, `orionWorkspaceFacts.ts:126`, `orionEvidenceContext.ts` | Replace the rule. Show dispositions. Read and request evaluations. | ORION |
| C12 | `companyBrainEffectivePolicy.ts`, `run-agent/index.ts:2464, 4508-4525` | Projection from standing criteria behind `brain_semantics_version`. | ATLAS + CB |
| C13 | `companyIcpFilter.ts` (F) | Delete the dead exports and their tests. | ATLAS |
| C14 | `leadPipeline/strategy.ts`, `multiProvider.ts`, `requirements.ts` | Exception lane. Lane caps on the card and in the plan hash. | ATLAS |
| C15 | `src/lib/lisaRealView.ts`, `useLeadResults.ts`, `workbench/leadFilters.ts`, `LeadDetailDrawer.tsx`, Company Brain edit drawer | Disposition badges, filter, deviation and rationale view, strength toggles, one-time card. | CB (UI) |
| C16 | Cross-engine consistency test (§7.2.6) | New test. | CB |

**Not required:** a database migration (JSON fields only in phase 1), a new
edge function, or a new secret. **Optional later:** a table for evaluations,
and memory-backed strength declarations. Each needs separate approval.

---

## 10. Revised acceptance scenarios (offline first; hosted only after approval)

| ID | Scenario | Expected under this design |
|---|---|---|
| U1 | Brain 10–150 **preferred**. LISA finds a verified $500M plant expansion at a 1,200-employee company. | LISA: `preferred_deviation` with the fact cited. Weekly summary: in "outside preferred profile". Handoff: **allowed**, deviation carried. ORION: may call it a strategic exception, with reasons citing the event. **No paid call.** |
| U2 | Same company, Brain 10–150 **mandatory** (user-declared) | `mandatory_mismatch` once a company-scope headcount is proven. Hidden by default, evidence kept, handoff refused. ORION never recommends it. |
| U3 | Same, Brain size with **no strength** (legacy) | Behaves as U2 (`legacy_enforced`) and shows the one-time card. After the owner chooses "preferred", behaves as U1. |
| U4 | Request "find 10 SaaS companies **with 50–200 employees**" | Request size is mandatory (`user_explicit`). Brain size not applied, conflict reported (unchanged). |
| U5 | Request "**prefer** 50–200, include strong ones outside" | Target size (unchanged behaviour), plus exception lane offered on the card. |
| U6 | Explicit exclusion "no staffing agencies", strong signal at a staffing firm | Excluded. Never evaluated. Never shown as an exception. |
| U7 | Company with an unknown headcount and a strong signal | `missing_evidence`. "Verify" offered as a proposal with its cost. Nothing runs. |
| U8 | Model output cites an evidence id that does not exist, or states a number not in the input | Reason dropped. Evaluation rejected if nothing remains. No disposition change. |
| U9 | Model suggests "buy contacts" | Only mapped to `contact_lookup` as a proposal with a server-attached cost. No spend without an approval card. |
| U10 | User rejects an exception | `user_rejected` for that lead only. Not generalized to an industry exclusion (existing memory rule). |
| U11 | Approved mission contract from before the change, Brain size required in its hash | Runs exactly as approved (frozen). |
| U12 | Active monitoring plan from before the change | Keeps its hard size. The plan list offers re-approval. |
| U13 | Cross-engine test: the same Brain and request through every interpreter | Identical strength per dimension everywhere. |
| U14 | ORION S1, S2, S12 (executive questions) | No external research, no paid call (as in e5853e8e). S2 may now mention preferred deviations as facts. |
| U15 | ATLAS dfc8e463 S2 ("large enterprise rejected before purchase") | **Changes:** rejected only if size is mandatory. Otherwise a preferred deviation, not purchased unless approved. S4 (insufficient evidence stays pending), S5 (exclusion refuses), S8 (strong signal never *qualifies* on its own) and the unverified-event gate are **unchanged**. |

---

## 11. Implementation sequencing (each step separately approved)

1. **P0 — Contract and tests, no behaviour change.**
   - C1, the C3 type additions, C4 types, the C16 consistency test.
   - All new fields optional. With no strength, behaviour is `legacy_enforced`,
     i.e. today's.
   - Deployable as a no-op.
2. **P1 — Display and preservation (zero cost).**
   - C6, C7, C8, C11 (prompt and facts), C15 (badges and the one-time card).
   - Only `preferred` strengths change behaviour. A workspace changes only
     after its owner answers the card.
3. **P2 — Compilation.** C2, C3 and C5 behind the plan and mission stamps.
   Approved artifacts stay frozen.
4. **P3 — Shared commercial evaluation.**
   - C10 offline with fake models, then a bounded hosted pilot. Model calls
     need explicit approval.
   - C9 alignment output.
5. **P4 — Legacy consolidation.** C12 behind `brain_semantics_version`. C13
   cleanup.
6. **P5 — Exception lane.** C14, offline first. Any LeadOcean use needs the
   existing separate authorization.

Each phase is merged into an integration branch and deployed to Brain TEST
only (`jekgwafobrzamoupehnn`), with hosted acceptance before the next phase.
Production is not touched in this programme without its own approval.

---

## 12. Rollback

- **P0:** pure additions. Roll back by redeploying the previous ref. No data
  is written.
- **P1:**
  - Strength declarations are profile JSON written by the owner. If the
    feature is rolled back, old code ignores the field (additive JSON), so the
    owner's choice is preserved for re-enablement.
  - Display changes roll back with a function redeploy (pilot-chat,
    lisa-monitor, and any changed UI).
- **P2:** stamps make it per artifact. Rolling back code makes new artifacts
  compile the old way. Artifacts approved under the new stamp keep their
  stored criteria, and the old code reads stored criteria as-is
  (`criteriaOf` / `criteriaFrozenAtCompile` already prefer stored copies).
- **P3:** evaluations are advisory JSON keyed by input hash. Disable the stage
  in the router and the dispositions fall back to `preferred_deviation`.
  Nothing else depends on them.
- **P4:** `brain_semantics_version` absent means the old projection. Rolling
  back the function restores the old projection for all missions.
- **P5:** a lane cap of 0 disables Lane 2 without a deploy. A code rollback
  removes it.
- **Hosted rollback command pattern** (per function, to the previously
  deployed ref, preserving configuration):

  ```bash
  scripts/test-env/brain-test deploy-fn --ref <previous-sha> --confirm jekgwafobrzamoupehnn <function>
  ```

---

## 13. Open questions (needed before this design is final)

**For ATLAS (discovery, verification, evidence)**

- **Q-A1.** Is the `company_first_v1` broad-job fallback (E) still exercised
  on Brain TEST? Can it be retired instead of consolidated?
- **Q-A2.** Do you agree that Lane 2 should *require* the requested buying
  signal? Which providers can filter by signal cheaply?
- **Q-A3.** Can `leadPipeline/ranking.ts` `DEFAULT_WEIGHTS` be reduced to
  evidence and recency factors, leaving commercial ordering to §6?
- **Q-A4.** Which dfc8e463 expectations do you want to keep verbatim versus
  re-baseline (see U15)?
- **Q-A5.** Please publish both filtering audits to
  `claude/unified-commercial-intelligence-architecture`.

**For ORION (commercial reasoning)**

- **Q-O1.** Do you accept owning the `commercial_evaluation` prompt inside a
  shared module, rather than an ORION-only evaluator?
- **Q-O2.** Is the §6.4 output schema sufficient for executive answers? Is
  anything missing (e.g. timing, deal-size reasoning)?
- **Q-O3.** Should ORION request evaluations on demand for unevaluated leads it
  shows, given the model cost, or only read stored ones?

**For the owner (product)**

- **Q-B1.** Transitional default for existing Brain sizes: `legacy_enforced`
  until answered (recommended) or immediately `default_preferred`?
- **Q-B2.** Should *geography* default to mandatory (legal or territory
  reasons are common) while other attributes default to preferred?
- **Q-B3.** Is Lane 2's default share on the card acceptable as
  planner-proposed and user-editable, with no fixed constant?

---

## 14. Status of everything referenced

| | Items |
|---|---|
| **Implemented and deployed (Brain TEST, as recorded)** | D1–D9, D11; contract-mode Brain preferences; hedged sizes as targets; exclusion handling; approval caps. pilot-chat at a0307abc, others at 550d2e32. Not re-verified from this session. |
| **Implemented, not deployed** | e5853e8e (LISA instruction contract + ORION O1), 058f7cfa (ATLAS Apify), dfc8e463 (ATLAS acceptance tests) |
| **Planned (this document)** | §4–§12. Nothing implemented. |
| **Unverified** | Hosted secrets (`AGENTORY_MISSION_CONTRACT*`, ORION flags, delegation). Whether the memory tables are applied on Brain TEST. Hosted reachability frequency of engines D and E. Contents of the two audit documents. |
