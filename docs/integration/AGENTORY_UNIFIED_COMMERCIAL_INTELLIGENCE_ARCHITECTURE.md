# Agentory — Unified Commercial Intelligence Architecture (proposal, revision 2)

**Status:** design proposal for review. It is directionally approved, but
implementation is **not** approved. No code, merge, deployment, migration,
secret change or paid call is part of this document.

- **Owner of the shared contract:** Company Brain session.
- **Revision 2:** 2026-12-12. Incorporates the owner's decisions Q-B1–Q-B3 and
  the eight required refinements.
- **Cross-session review:** ATLAS and ORION responses are still pending (§2.3).
  This document will be revised again once they reply.

---

## 0. Summary

### The problem

Agentory turns a workspace's *preferred* customer profile into *rejection
rules*. A stored employee range becomes:

- a hard rule in the mission compiler;
- a hard filter at the data provider;
- a "not a prospect" verdict in LISA;
- a refused handoff in ATLAS;
- a prompt rule in ORION.

A company with a strong buying signal outside the preferred range disappears
before anyone, person or model, can judge whether it matters.

### What already exists

Agentory already has everything needed except one consistent interpretation:

- a typed hard/target criteria model with provenance (`missionCriteria.ts`);
- a required/preferred mission contract (`missionContract/`);
- an eligibility engine in which only hard criteria reject
  (`candidateEligibility.ts`);
- providers that treat target criteria as ranking preferences, not filters;
- a validated, evidence-citing model stage (`gptOpportunityReasoner.ts`);
- a model-chosen discovery strategy (`leadPipeline/strategyAdvisorModel.ts`).

### The direction

1. **Strength is a declared property.** Each Company Brain attribute is
   *preferred* by default. It is *mandatory* only when a person requires it or
   records a genuine operational, legal or commercial restriction. Explicit
   exclusions stay hard.
2. **One interpretation.** Every consumer reads the same criteria with
   provenance. After the transition, mandatory eligibility is decided in
   exactly one engine.
3. **Separate dimensions instead of one status.** Factual verification,
   mandatory eligibility, ICP alignment, commercial assessment and user
   decision are stored side by side. Visibility and actionability are derived
   from them.
4. **One shared commercial assessment.** The existing opportunity reasoner
   grows into it. Assessments are stored once per company and context, reused
   by ATLAS and ORION, and refreshed only when something relevant changes.
5. **Discovery is a portfolio the model plans.** It is not a fixed algorithm.
   Code enforces only provider capabilities, explicit requirements, exclusions
   and approved caps.
6. **Old approvals keep their meaning.** People can reconsider them, but that
   always produces a new draft with a new approval and never inherits spending.

---

## 1. Owner decisions recorded

| ID | Decision | How this design applies it |
|---|---|---|
| Q-B1 | Ordinary ICP characteristics are **preferred by default**. Explicitly approved mandatory historical policies are preserved. Ambiguous existing records get a one-time owner confirmation. | §5.4 and §6. New and unspecified attributes are preferred. Approved artifacts are frozen. Brains whose stored ranges were enforced without any recorded approval are *ambiguous* and get the confirmation card. |
| Q-B1 (Northwind) | The **Northwind test workspace's 10–200 employee ICP is preferred** in the future implementation. | Recorded as an owner declaration (`strength.company_size = preferred`, `basis: user_declared`). It is applied as part of the implementation rollout. No card is shown for this attribute. |
| Q-B2 | **Geography is preferred by default.** It becomes mandatory only when the user explicitly requires it, or records a genuine operational, legal or commercial territory restriction. | §5.2. A mandatory geography carries a `restriction_basis`. Chat Brain may *propose* a restriction from the user's words, but a person confirms it. |
| Q-B3 | **The research planner proposes the budget allocation** from business context, available evidence, strategy and commercial potential. The user edits and approves it. Code enforces the approved caps. | §9. There is no fixed share or percentage anywhere. The allocation is part of the plan the user approves, and the caps go into the existing plan hash. |

---

## 2. Baseline and coordination

### 2.1 Provisional integration baseline (not merged)

| Ref | SHA | Content |
|---|---|---|
| `claude/integration-lisa-orion-o1` | `e5853e8ee5ac4d65d2a9b978594d914da5e1b266` | 550d2e32 + LISA instruction contract + ORION O1. Full regression passed. Its deployment and hosted acceptance are tracked separately. |
| `claude/atlas-workspace-apify-discovery` | `058f7cfa` | ATLAS workspace-scoped Apify discovery and bounded website batches. Based on `00e2cb81`. |
| `claude/atlas-lisa-acceptance` | `dfc8e463d1340aac8ea7bbb53ac97815ae8601a1` | ATLAS offline LISA→ATLAS acceptance tests. Based on 550d2e32. |
| `claude/brain-v2-integration` | `550d2e3239d15542259f8c99db73fbcde6a6a86f` | Current integration branch. |

- **Merge check:** the three baseline commits merge with no conflicts
  (`git merge-tree`). They have not been built or tested together.
- **Line references:** they are at **e5853e8e** unless marked *(baseline)*,
  which means the local three-way snapshot.

### 2.2 This branch

`claude/unified-commercial-intelligence-architecture` is pushed and contains
documentation only. Its only change against 550d2e32 is this file.

### 2.3 Cross-session review (pending)

The ATLAS and ORION sessions are not reachable from this session. The owner is
forwarding the eight questions in §16. ATLAS is asked to publish
`AGENTORY_FILTERING_ARCHITECTURE_FULL_AUDIT.md` and
`AGENTORY_CURRENT_FILTERING_ARCHITECTURE_VERIFICATION.md` to this branch.
Neither document is on any remote branch yet.

---

## 3. The problem, traced (verified in code)

```mermaid
flowchart LR
  B[Company Brain\ntarget_customer.company_size] -->|employee_policy: true\nwhenever a size exists| C1[brainContext.ts:86\npilot-chat:415]
  C1 --> MC[missionCriteria.ts:1630\n→ kind hard]
  C1 --> CT[missionContract/brain.ts:167\n→ required]
  MC --> PR[requirements.ts:174-181\nhard → provider filter]
  B --> RA[run-agent:2464\ncompileEffectiveCompanyPolicy\nall Brain fields hard]
  RA --> IW[icpDiscoveryConstraints.ts:259-283\nsearch window = mission ∩ Brain]
  RA --> CE[leadCapabilityEngine via resolveBrainAuthority\n+ compoundSourcingPipeline:538]
  B --> LT[lisa/pipeline.ts:166 · monitoringPlan.ts:268-272]
  LT --> LA[lisa/assessment.ts:124-182\nsize/geography → not_a_prospect]
  LA --> LW[lisa/weekly.ts:206]
  LA --> HO[signalHandoff.ts:224 refuses]
  LA --> OF[orionWorkspaceFacts.ts:126]
  B --> OP[orionExecutiveContext.ts:250 prompt rule]
  LA --> UI[src/lib/lisaRealView.ts:70]
  MC --> OL[opportunityLabel.ts ceiling\nlabel capped by target proofs]
```

| # | Defect | Location | In hosted code? |
|---|---|---|---|
| D1 | Any stored size is treated as an enforced policy | `leadPipeline/brainContext.ts:86`; `pilot-chat/index.ts:415` | Yes (550d2e32 `:413`, a0307abc `:414`) |
| D2 | A Brain-policy size compiles to a hard criterion | `missionCriteria.ts:1630`; `missionContract/brain.ts:159-170` | Yes |
| D3 | Hard criteria become provider filters | `discoveryProviders/requirements.ts:174-181` | Yes |
| D4 | LISA turns a size or geography deviation into "not a prospect" | `lisa/assessment.ts:124-130, 144, 169, 180, 182` | Yes |
| D5 | LISA cannot tell a request's value from the Brain's | `lisa/pipeline.ts:166`; `monitoringPlan.ts:268-272` | Yes |
| D6 | Weekly summary drops those signals | `lisa/weekly.ts:206` | Yes |
| D7 | ATLAS refuses the handoff | `signalHandoff.ts:224, :417` | Yes |
| D8 | ORION prompt rule | `orionExecutiveContext.ts:250` (a0307abc `:193`) | Yes |
| D9 | ORION facts repeat the verdict | `orionWorkspaceFacts.ts:126` | Yes |
| D10 | A second engine makes every Brain field hard | `companyBrainEffectivePolicy.ts:165-183` → `run-agent/index.ts:2464, 3640, 3689, 4508-4525` | Reachable (§11) |
| D11 | The provider search window intersects the mission's window with the Brain's | `icpDiscoveryConstraints.ts:259-283` (`resolveEmployeeWindow`), called from `leadCapabilityEngine.ts:6095` and `leadExecutionPlan.ts:316, 594, 603` with D10's output | Reachable |
| D12 | The opportunity label is capped by a fixed rule on target proofs ("at most one target unproven") | `opportunityLabel.ts` (`computeCeiling`), used by `opportunityReasoningRun.ts` in `run-agent` | Reachable |
| D13 | The frontend shows "Not a prospect" | `src/lib/lisaRealView.ts:70` | Yes |

**Kept as is:**

- Brain preferences rank and never reject in contract mode
  (`missionContract/brain.ts:172-202`).
- Hedged user sizes become targets (`missionCriteria.ts:1625-1629`).
- The request outranks the Brain (`brainContext.ts:186-190`).
- Only hard criteria reject (`candidateEligibility.ts:808-876`).
- Providers send targets as preferences (`requirements.ts:182-186`).
- Exclusion handling (`normalizeCompanyBrain.ts:172`, approved memory
  exclusions in `brainContext.ts:111-150`).
- Approval caps (`leadPipeline/multiProvider.ts:142-165`).
- The citation-validated reasoner pattern (`gptOpportunityReasoner.ts`).

---

## 4. Principle

> An ICP attribute is a **preference** unless a person declared it **mandatory**
> (or a value **excluded**). Facts, mandatory requirements, exclusions,
> workspace isolation, spending authorization and evidence integrity are
> enforced by code. Commercial attractiveness is judged by a model, from
> evidence, inside those limits.

---

## 5. Shared criteria contract (Company Brain owns it)

### 5.1 Extend the existing model. No parallel schema.

| Strength | Criteria model (`missionCriteria.ts:68-74`) | Contract model (`missionContract/contract.ts`) |
|---|---|---|
| mandatory | `kind:"hard"`, include | `necessity:"required"` |
| preferred | `kind:"target"` | `necessity:"preferred"` |
| excluded | `kind:"hard"`, `dimension:"exclusion"` | exclusion requirement |

The change is additive and optional, on both models. When it is absent,
criteria are read exactly as today.

```ts
interface CriterionOrigin {
  source: CriterionSource;                    // existing values, unchanged
  scope?: "workspace_standing" | "request" | "task_temporary";
  strength_basis?: "user_declared" | "approved_memory" | "approved_artifact"
                 | "ambiguous_legacy" | "default_preferred" | "inferred_confirmed";
  restriction_basis?: "operational" | "legal" | "commercial_territory" | "user_requirement"; // mandatory only
  memory_id?: string; memory_version?: number;
}
```

`company_brain_policy` now means **"a mandatory Brain attribute a person
declared or approved"**. Every other Brain attribute is
`company_brain_preference`.

### 5.2 Company Brain schema (additive JSON in `company_brain.profile`; no migration)

```jsonc
"target_customer": {
  … existing fields unchanged …,
  "strength": {
    "company_size": { "level": "preferred", "basis": "user_declared", "set_by": "<user id>", "set_at": "…" },
    "geography":    { "level": "mandatory", "basis": "user_declared", "restriction_basis": "legal",
                      "note": "licensed only in the US", "set_by": "…", "set_at": "…" }
  }
}
```

- **Default.** An absent entry means `preferred` (`default_preferred`), for
  every attribute, **including geography** (Q-B2). The one exception is the
  ambiguous legacy case in §5.4.
- **Mandatory geography** requires `restriction_basis`. The UI asks "Why is
  this a hard limit?" (operational / legal / commercial territory / "I just
  require it"). The note is shown on every card that enforces it.
- **Who can set mandatory.** Only a person, through the existing authorized
  Brain writer (migrations `20261023120000` and `20261024120000`). AI drafts
  never write `strength`. This matters because `draftQuality.ts:322` already
  auto-fills `must_have`.
- **Prose stays prose.** `must_have`, `nice_to_have` and
  `qualification_rules.*` are model context only. A person can promote one
  into a structured mandatory or exclusion entry, and that promotion is the
  declaration.
- **Both normalizers default the field identically:**
  `src/lib/normalizeCompanyBrain.ts` and
  `_shared/normalizeCompanyBrain.ts`.

### 5.3 From natural language to strength (Chat Brain → RequestV1)

The change is additive on `RequestRequirement`:
`strength?: "mandatory" | "preferred" | null`. It sits alongside the round-2
`constraints.exclusions`.

- **Request-scoped values the user states are mandatory for that request.**
  This is today's behaviour, unchanged. "Prefer / ideally / if possible" makes
  a value preferred.
- **Brain-scoped restrictions are proposed, not applied.** When the user says
  something like "we can only sell in the EU" or "we're licensed only in
  Texas", Chat Brain emits a *proposed* standing restriction. Pilot-chat shows
  it as a Company Brain change for the person to confirm. Nothing becomes
  mandatory in the Brain from model inference alone.
- **The hedge regexes become a fallback.** The two regexes
  (`missionCriteria.ts:174`, `missionContract/coverage.ts:177`) apply only when
  the model returned no strength.

### 5.4 Ambiguous legacy records and Northwind

| Record | Treatment |
|---|---|
| A Brain size that was enforced (D1) with **no** recorded approval | **Ambiguous.** It keeps today's enforcement (`ambiguous_legacy`) until the owner answers a one-time card: *"Your 10–200 employee range has been applied as a hard rule. Keep it as a hard requirement, or make it a preference so strong opportunities outside it stay visible?"* The answer is stored as `user_declared`. |
| The same, for Brain industries, stages and business models on the legacy run-agent path (D10) | Ambiguous in the same way. One card per workspace lists every affected attribute. |
| **Northwind test workspace** | Owner decision recorded: `company_size` = **preferred** (`user_declared`). Applied at rollout. No card for size. Other attributes follow the default. |
| No stored value | Nothing to confirm. |

Applying the owner's decision for Northwind is a write to that workspace's
Company Brain profile. It happens only during the approved implementation
rollout, through the authorized writer, and is recorded with the owner as
`set_by`.

---

## 6. Historical approvals and reconsideration

**Rule: an approval means what it meant when it was given, authorizes nothing
more, and can be reconsidered only by creating a new draft.**

| Artifact | Meaning preserved by | Reconsider path |
|---|---|---|
| v4 mission contracts (`mission_contract`) | `interpretationAuthority` (`missionContract/authority.ts:18`) already pins execution to the approved contract | "Re-plan under current criteria" creates a new contract draft. |
| v1/v3 missions (incl. run-agent tasks resumable via `continueSourcing.ts`) | Frozen **as data**: their effective criteria are captured once into the stored mission (§11.3) | Same: a new draft. |
| LISA monitoring plans (approved, active or paused) | Plan stamp (`PLAN_INSTRUCTIONS_VERSION`, a new version). Old plans keep their stored target. | "Recreate under current criteria" makes a new draft plan, pre-filled from the old one. |
| Approved discovery and verification plans (`verifyPlanHash`, strategy plan tokens) | Plan hash covers criteria and caps | Same. |

**Reconsideration mechanics:**

1. **It is read-only until approved.** It builds a *new* draft from the old
   artifact's request, using the current Brain strengths and the current
   criteria compiler.
2. **The card shows a diff against the old approval:**
   - criteria whose strength changed (e.g. "size: required → preferred");
   - new strategies proposed;
   - new candidate volume;
   - new caps.
3. **It needs a fresh approval** with a new plan hash. Old caps, spend and
   authorizations are **never** carried over or extended. The old artifact
   stays as it was. The person may keep it, pause it or retire it; nothing
   happens to it automatically.
4. **Old approvals can't authorize broader work.** A reconsidered draft that
   widens discovery (a relaxed preference, a new strategy) always needs its
   own approval and its own caps.

---

## 7. Assessment as separate dimensions

### 7.1 One record per company (and per signal), five independent dimensions

The previous revision's seven-state enum is replaced. Each dimension has its
own value, evidence and reasons.

```ts
interface CompanyAssessmentV1 {
  version: "company-assessment-1";
  company_key: string; workspace_id: string;

  verification: {                       // ATLAS · deterministic
    facts: Record<string, { value: unknown; status: "proven"|"plausible"|"provider_reported"|"unknown"|"contested";
                            evidence_ids: string[]; observed_at: string | null }>;
    gaps: Array<{ field: string; reason: string }>;
  };

  eligibility: {                        // shared engine · deterministic · mandatory criteria + exclusions only
    status: "eligible" | "pending" | "ineligible";
    failed: Array<{ criterion_id: string; label: string; evidence_ids: string[]; basis: string }>;
    pending_on: Array<{ criterion_id: string; label: string; reason: string }>;
    excluded_by?: { kind: "workspace_exclusion" | "request_exclusion"; value: string; evidence_ids: string[] };
  };

  alignment: {                          // deterministic · descriptive · preferred criteria only
    items: Array<{ criterion_id: string; dimension: string; outcome: "aligned"|"deviation"|"unknown";
                   fact: string; evidence_ids: string[] }>;
    // counts only; no score, no weight
    summary: { aligned: number; deviation: number; unknown: number };
  };

  commercial: {                         // shared model assessment (§8) or none
    assessment_id: string | null; context_hash: string | null;
    state: "none" | "current" | "stale" | "failed";
  };

  user_decision: {                      // person · authoritative for actionability
    state: "none" | "pursue" | "rejected" | "snoozed";
    reason?: string; decided_by?: string; decided_at?: string; scope: "company" | "lead" | "signal";
  };
}
```

A company can be, all at once:

- **partially aligned** (1 deviation, 2 aligned);
- **pending** on evidence (size unknown);
- **commercially strong** (model: `pursue_now`, `strategic_exception: true`);
- **undecided** by the user.

Every one of those facts is visible, with its own reasons.

### 7.2 Derived views, not stored states

The UI, ORION and the weekly summary derive their groupings from the
dimensions. For example:

- "Recommended": actionable and `commercial = pursue_now | investigate`.
- "Outside preferred profile": actionable, `alignment.deviation > 0`.
- "Needs evidence": `eligibility = pending`.
- "Excluded or not eligible": not actionable.
- "You rejected": `user_decision = rejected`.

A company appears in **every** group that applies, and badges show the rest.
Groupings are presentation and can change without touching data.

### 7.3 Visibility versus actionability

```
actionable = eligibility.status ≠ "ineligible"
           AND no eligibility.excluded_by
           AND user_decision.state ≠ "rejected"
```

| | Actionable | Not actionable (verified mandatory failure, exclusion, user rejection) |
|---|---|---|
| Recommendations, queues, "next steps", outreach drafting | Yes | **Never** |
| Offered for paid verification or enrichment | Only as a proposal needing approval | **Never** (except "re-check" after a mandatory rule changes) |
| Commercial assessment | Yes, on the triggers in §8.4 | **Not run** (no model spend on companies that can't be pursued) |
| Visible | Default views | A recoverable "Not eligible / excluded" view with the failed criterion, its evidence and the date |
| Evidence retained | Yes | **Yes.** Facts, sources and LISA signal intelligence are kept and can still inform market context (e.g. "a large competitor is expanding in Ohio"). |
| Becomes actionable again | n/a | Only when the mandatory rule changes, newer evidence reverses the fact, or the person reverses their decision. Each is recorded. |

**Pending is actionable but never qualified.** A company pending on a
mandatory criterion can be shown and reasoned about, but it is never presented
as qualified and never gets outreach until the criterion is proven. This keeps
today's `candidateEligibility` semantics.

---

## 8. Shared commercial assessment

**Ownership:**

- Schema and validation: Company Brain.
- Prompt: ORION.
- Evidence packet: ATLAS.
- LISA consumes it for promoted signals.

### 8.1 Evolve the existing reasoner instead of adding a module beside it

`gptOpportunityReasoner.ts` + `opportunityReasoningRun.ts` +
`opportunityLabel.ts` already do the hard parts:

- one batched structured call;
- each sentence must cite real evidence ids, and uncited sentences are deleted;
- validation in code (`applyReasoning`).

Two parts conflict with the principle:

- The label **ceiling** is a fixed rule on target proofs: "at most one target
  unproven" (D12).
- Only eligible candidates are seen, so pending ones get no commercial view.

**Proposed evolution:**

1. **Split the label in two:**
   - `match_quality` is deterministic and *factual*: how much of the
     mandatory and preferred profile is proven. It is shown as alignment counts
     and not used as a commercial cap.
   - `commercial_recommendation` comes from the model and is uncapped by
     alignment.
2. **One ceiling remains, and it is factual:** a recommendation can never
   claim a fact the evidence doesn't support. That is enforced by validation
   (§8.3), not by a label ladder.
3. **Admit eligible and pending companies.** Never ineligible or excluded ones
   (§7.3).
4. **Move it to a shared location** (`_shared/commercial/`), keeping the
   current exports as thin re-exports so `run-agent` keeps working.
5. **Add a router stage `commercial_assessment`.** The stage
   `opportunity_reasoning` stays as an alias during the transition. Calls stay
   in the `lead_model_calls` ledger.

### 8.2 Input contract

```ts
interface CommercialAssessmentInputV1 {
  version: "commercial-assessment-input-1";
  workspace: {
    goals: { thirty_day?: string; ninety_day?: string; quarterly?: string[] };
    positioning: { promise: string; differentiators: string[]; use_cases: string[];
                   proof_points: string[]; offer: string; pricing: string };
    preferences: Array<{ criterion_id: string; dimension: string; value: unknown; scope: string }>;
    mandatory_applied: Array<{ criterion_id: string; label: string; restriction_basis?: string }>; // already enforced
    exclusions_applied: string[];                                                                  // already enforced
    must_have_prose: string[]; nice_to_have_prose: string[];                                       // context only
  };
  company: { key: string; name: string; domain: string | null;
             facts: CompanyAssessmentV1["verification"]["facts"]; gaps: CompanyAssessmentV1["verification"]["gaps"] };
  eligibility: "eligible" | "pending";
  pending_on: CompanyAssessmentV1["eligibility"]["pending_on"];
  alignment: CompanyAssessmentV1["alignment"]["items"];
  signals: Array<{ evidence_id: string; kind: string; summary: string; evidence_level: string;
                   occurred_at: string | null; source_url: string | null }>;
  own_history: {                          // this company only; decisions never generalize (brainMemoryModel.ts)
    previous: { recommendation: string; headline: string; assessed_at: string; changed_since: string[] } | null;
    user_decision: CompanyAssessmentV1["user_decision"];
  };
  investigation_menu: Array<{ capability: string; est_cost_usd: number | null; paid: boolean }>;
  task: { kind: "verification_review" | "executive_question" | "signal_promotion"; user_question?: string };
}
```

### 8.3 Output contract and validation

```ts
interface CommercialAssessmentV1 {
  version: "commercial-assessment-1";
  recommendation: "pursue_now" | "investigate" | "monitor" | "deprioritize";
  strategic_exception: boolean;              // true ⇔ recommends attention despite ≥1 preferred deviation
  headline: string;
  commercial_reasons: Array<{ text: string; evidence_ids: string[] }>;
  deviation_assessment: Array<{ criterion_id: string; matters: "likely_blocker"|"manageable"|"not_relevant"|"unknown";
                                why: string; evidence_ids: string[] }>;
  risks: Array<{ text: string; evidence_ids: string[] }>;
  open_questions: string[];
  suggested_investigation: Array<{ question: string; capability: string }>;
  confidence: "low" | "medium" | "high";
}
```

Server-side validation extends `applyReasoning`. Failures are dropped or the
assessment is rejected, never repaired:

1. **Citations:** every evidence id must be in this company's input. Uncited
   reasons are deleted. If no reason remains, `commercial.state = "failed"`.
2. **No invented numbers:** numbers in reasons and risks must occur in the
   input facts or signals.
3. **Deviations covered exactly:** `deviation_assessment` covers exactly the
   input deviations. It cannot name mandatory criteria or new ones.
4. **Exceptions must be backed:** `strategic_exception` must agree with the
   deviations. If it is true, there must be at least one deviation assessed
   `manageable` or `not_relevant`.
5. **Investigation stays a proposal:** `suggested_investigation` maps to the
   menu only. Cost and the paid flag are attached by the server. Each becomes a
   proposal that needs the normal approval card.
6. **Protected fields:** eligibility, exclusions, user decisions, workspace
   and spend are not in the output schema.

### 8.4 Lifecycle: reuse, refresh and versioning (no new memory system)

**Storage.** The assessment is kept on the existing workspace-scoped account
record, next to the facts ATLAS already writes there (`accounts.raw.agentory_pipeline.company_facts`, `leadPipeline/persistRows.ts:241-260`):

```jsonc
"agentory_pipeline": {
  "company_facts": { … },                      // existing
  "commercial_assessment": {                   // NEW
    "current": { "id": "…", "context_hash": "…", "assessed_at": "…", "expires_at": "…",
                 "model": "…", "prompt_version": "…", "schema_version": "commercial-assessment-1",
                 "result": { …CommercialAssessmentV1… }, "cost_usd": 0.0 },
    "history": [ { "id": "…", "context_hash": "…", "assessed_at": "…", "recommendation": "…",
                   "headline": "…", "superseded_reason": ["brain_revision", "new_signal"] } ]   // bounded, newest first
  }
}
```

- Signals keep a pointer (`assessment_id`) in their existing assessment JSON.
- Leads read it through their account.
- No table and no migration in phase 1. The memory tables are not required.

**Context hash.** This is the reuse key. It is the SHA-256 of a canonical
JSON of:

| Component | What changes it |
|---|---|
| `brain_slice_hash` | Goals, positioning, preferences and their strengths, mandatory rules, exclusions. **Not** unrelated Brain edits such as brand voice. |
| `evidence_fingerprint` | The ids and `observed_at` of the facts in the packet. |
| `signal_fingerprint` | The ids of the signals in the packet. |
| `eligibility.status` and `pending_on` | A mandatory rule or fact change. |
| `user_decision` state | The person's decision on this company. |
| `prompt_version`, `schema_version`, model id | Prompt, schema or model changes. |
| `task.kind` | Kept out of the hash, so an executive question reuses a verification-time assessment. The question itself goes into the answer, not the assessment. |

**Reuse rule.** If a `current` assessment exists with the same context hash
and it has not expired, it is reused **by ATLAS and ORION alike**, with no
model call.

**Freshness.** `expires_at` is the earliest expiry of the evidence the
assessment cited, using the existing `EVIDENCE_VALIDITY_DAYS`
(`candidateObservation.ts`) and LISA's signal windows. It is derived from the
evidence, not set as a separate constant. An expired assessment is shown as
`stale` with its date, and is not recomputed until a trigger fires.

**Triggers that may compute.** Each has a bounded budget.

| Trigger | Who | Bound |
|---|---|---|
| After an approved verification run (eligible + pending) | ATLAS | The run's approved `caps.modelUsd` (already in `verifyPlanHash`) |
| ORION shows leads with no current assessment | ORION | Only the leads it displays. Per-turn ceiling from ORION's existing model budget. Q-O3 asks ORION to confirm. |
| A LISA signal is promoted to ATLAS | LISA → shared | One assessment |
| The person clicks "Reassess" | User | One assessment, shown with its estimated cost |

**Never** a trigger: monitoring scans, weekly summaries, Brain edits, or
evidence arriving by itself. Those only mark assessments `stale`.

**Deduplication across agents.** Computing is single-flight per
`(workspace, company_key, context_hash)`. Before calling the model, the
service writes a short-lived `computing` marker on the account JSON with a
compare-and-set on the previous `current.id`. A concurrent caller waits briefly
or returns the previous assessment marked `stale`.

**User feedback.**

- A decision changes the `user_decision` dimension immediately and changes the
  context hash, so the next triggered assessment sees it. It never triggers a
  model call by itself.
- Decisions stay scoped to the company, lead or signal. They are never
  generalized into exclusions (existing `brainMemoryModel.ts` rule).
- Storing a decision uses the lead and account records now. It can move to
  memory `decision` items once the memory tables are confirmed live on Brain
  TEST.

**Previous assessments.** The model receives only the previous
recommendation, headline and *what changed* (the superseded components), for
continuity. It never receives the old reasoning text, to avoid anchoring.
History is bounded, and older entries are dropped from the JSON.

---

## 9. Discovery: a model-planned portfolio within deterministic limits (ATLAS owns)

### 9.1 Strategies are options, not a sequence

The research planner (GPT) proposes a **portfolio**: one or more approaches,
each with a rationale and a proposed budget share, chosen from the request,
the Brain, the evidence already held and what the providers can do.

| Approach (non-exhaustive) | Typical use |
|---|---|
| Core ICP discovery | Preferred profile as provider filters |
| Signal-first discovery | Start from dated events (hiring, expansion, funding); profile second |
| Adjacent segments | Related industries or business models the positioning suggests |
| Strategic exceptions | Relax a preference where commercial potential justifies it (relaxing one preference at a time is one option among several) |
| Existing-company research | Verify or re-assess companies already held (`verifyExisting`) at low cost |
| Other | Any approach the planner can express in provider-supported terms |

**Implementation by extension:**

- `leadPipeline/strategyAdvisorModel.ts` already lets the model pick one
  *provider* strategy from `DISCOVERY_STRATEGIES` (`strategy.ts:52-71`), with
  deterministic admission by `planStrategy`.
- That becomes a **research plan**: a list of `{approach, provider strategy,
  query shape, rationale, proposed share}`.
- Each item is admitted by the same deterministic checks.
- `USER_SELECTED_ONLY` strategies stay user-selected.

### 9.2 What code enforces (deterministic)

1. **Provider capabilities.** An approach is rejected if no enabled provider
   can express it. Examples: LeadOcean has no business-model or hiring filter;
   Apify size bands are claims; LeadOcean v2 is not wired into execution and
   needs separate authorization.
2. **Mandatory criteria and exclusions** are applied to every approach. No
   approach can drop or relax them.
3. **Approved caps:**
   - per approach and in total;
   - records, USD and model USD;
   - all covered by the plan hash (`multiProvider.ts`, `verifyPlanHash`).
4. **Evidence reuse first.** Verification reads LISA held facts, then the
   evidence cache, then stored verifications, before buying a record (current
   order, kept).
5. **No unlimited loops.** Every approach has a page and step bound from the
   approved caps. A continuation needs a new approval.

**Explicitly not in code:** fixed exception percentages, tolerance bands,
mandatory search order, and "always relax one dimension".

### 9.3 Budget allocation (Q-B3)

- **The planner proposes shares with reasons.** For example: "60% core
  discovery because your preferred range has strong recent hiring signals; 25%
  signal-first in adjacent manufacturing; 15% re-assessing 12 held companies,
  mostly cached".
- **It may use free sizing information:** LeadOcean `/v1/companies/count`
  (free, when enabled) and counts from discovery rows already bought.
- **The card shows each approach** with its share, candidates, records,
  estimated cost and cap. The user edits shares or removes approaches, then
  approves.
- **Code enforces the approved numbers**, and the plan hash binds them.

---

## 10. Consumers: one interpretation each

| Consumer (owner) | Under the contract |
|---|---|
| **Company Brain normalization and storage** (CB): `normalizeCompanyBrain.ts` ×2, `companyBrainCompiler.ts`, `brainContext.ts` | Read and default `strength`. A single `resolveStanding(brain)` produces standing criteria with provenance. `employee_policy` is derived from it (D1 removed). `pilot-chat/index.ts:410-416` uses the shared helper. |
| **Chat Brain and RequestV1** (CB) | Optional `requirement.strength`. Proposed standing restrictions need confirmation (§5.3). Routing is unchanged. |
| **Mission contract compilation** (CB): `missionCriteria.ts:1609-1640`, `missionContract/brain.ts` | `company_brain_policy` only for mandatory attributes. Provenance attached. Card labels "preferred" / "required (your rule: legal)". |
| **Provider discovery** (ATLAS): `requirements.ts`, adapters, `strategy.ts` | Hard → filter and target → preference logic unchanged. Research-plan portfolio (§9). |
| **Provider search window** (ATLAS): `icpDiscoveryConstraints.ts:259-283` | Intersects only with **mandatory** Brain size. A preferred Brain size informs the core approach's query, not every approach. |
| **LISA monitoring plans** (LISA): `monitoringPlan.ts:268-280` | Per dimension `{value, strength, source}`. New plan stamp. Old plans frozen (§6). |
| **LISA assessment** (LISA): `lisa/assessment.ts`, `pipeline.ts:166` | Writes the `verification` and `alignment` dimensions for the signal's company. A mismatch is only a **mandatory** criterion contradicted by a quoted company-scope fact. The opportunity level is never zeroed by a preferred deviation. The task-requested facility check stays mandatory. |
| **LISA weekly summaries** (LISA): `lisa/weekly.ts:206` | Derived views (§7.2). Drops only non-actionable items, counted in "Not eligible / excluded" with reasons. No model call. |
| **ATLAS handoffs** (ATLAS): `signalHandoff.ts` | Refuses only non-actionable companies. Carries the alignment dimension. Never starts paid work. |
| **ATLAS verification** (ATLAS): `verifyExisting.ts` *(baseline)*, `sharedQualification.ts`, `candidateEligibility.ts` | Engine unchanged. Fewer hard criteria. Writes `verification`, `eligibility` and `alignment`. Triggers a commercial assessment within the run's model cap. |
| **ATLAS ranking** (ATLAS): `leadPipeline/ranking.ts:42` | Deterministic ordering for *evidence completeness and recency* only. Commercial order comes from §8. Q-A3. |
| **Opportunity reasoner** (ORION + CB): `gptOpportunityReasoner.ts`, `opportunityLabel.ts`, `opportunityReasoningRun.ts` | Evolves into the shared assessment (§8.1). The ceiling becomes factual alignment, not a commercial cap. |
| **ORION workspace facts** (ORION): `orionWorkspaceFacts.ts:126` | Reports the dimensions. "NOT a prospect" only for non-actionable companies, with the failed rule and its basis. |
| **ORION prompts and ranking** (ORION): `orionExecutiveContext.ts:250`, `orionEvidenceContext.ts` | Rule replaced by: "Mandatory rules and exclusions are already applied; never recommend against them. Preferred deviations are facts; judge whether they matter here." Reads stored assessments and requests missing ones within budget. |
| **Radar scorer** (LISA/legacy): `icpSignalScorer.ts:161` | In-band size adds ranking points only and never rejects. Left as is, or reads preferred/mandatory in the cleanup phase. Q-A1 covers reachability. |
| **Frontend** (CB, UI): `lisaRealView.ts:70`, `useLeadResults.ts`, `workbench/leadFilters.ts`, `LeadDetailDrawer.tsx`, Company Brain edit drawer | Dimension badges and derived groups. A recoverable "Not eligible / excluded" view. Assessment panel with citations and staleness. Strength toggles with restriction basis. One-time ambiguity card. Reconsider-plan action (§6). |

---

## 11. Legacy consolidation: one definition of mandatory eligibility

### 11.1 Every reachable lead-execution path

| Path | Entry | Interpreter today | After transition |
|---|---|---|---|
| ATLAS lead-pipeline (`verify_plan`, `verify_run`, `strategy_plan`) | `src/lib/leadVerification.ts:141,149`, `src/lib/strategyDiscovery.ts:321` → `lead-pipeline` | criteria → `evaluateEligibility` | Same engine, standing criteria from `resolveStanding` |
| Chat mission → orchestrate → **run-agent (edge)** | `pilot-chat/index.ts:1292` → `orchestrate/index.ts:1868-1879` → `run-agent` | v4: contract (`authority.ts:37`); v1: `compileEffectiveCompanyPolicy` (D10) → capability engine (`resolveBrainAuthority`, `leadCapabilityEngine.ts:2735, 9455`), search window (D11), compound fallback (`compoundSourcingPipeline.ts:538`) | All consume **one projection** of the shared criteria (§11.2) |
| Chat mission → orchestrate → **V2 worker** | `enqueue-lead-mission` → `worker/leadMissionRunner.ts` (runs run-agent's handler in-process) | Same as run-agent | Same as run-agent |
| Continue sourcing | `src/lib/qualifiedLead/continueSourcing.ts` → `run-agent` (resume) | Same as run-agent, with the task's stored state | Frozen-as-data criteria (§11.3) |
| Approve-and-continue / continue-workflow | `approve-and-continue/index.ts:129`, `continue-workflow/index.ts:294` → `run-agent` | Same as run-agent | Same |
| Broad-job fallback (`company_first_v1`) | `run-agent/index.ts:6740` → `executeRunAgentCompanyFirstSourcing` → `companyFirstQuotaController:701` → `runAgentCompoundExecution:156` → `compoundSourcingPipeline:538` | `evaluateCompanyBrainEvidence` on D10's constraints | Receives the projection. Retirement is Q-A1. |
| LISA → ATLAS handoff | `collab/signalToAtlas.ts`, `leadPipeline/service.ts`, `specialistTurns.ts` → `signalHandoff.ts` | LISA's own fit model | Reads the assessment dimensions |
| Dead code | `companyIcpFilter.filterByIcp`, `icpConstraintsFromIntent`, `icpTopRejectReasons` | none (no callers outside tests) | Deleted |

### 11.2 One projection, one engine

- **The only definition of mandatory** is `resolveStanding(brain)` plus the
  request's criteria (§5), evaluated by `candidateEligibility.evaluateEligibility`.
- **D10 stops interpreting.** `compileEffectiveCompanyPolicy` becomes a
  *projection*. From the shared criteria it emits `CompanyBrainHardConstraints`
  containing only mandatory and exclusion criteria, with
  `hard_constraints` = the mandatory dimensions. Preferred values go only into
  the ranking-only fields that `run-agent:4527-4530` already supplies,
  extended. The output shape is unchanged, so the readers follow without a
  rewrite:
  - `run-agent:3640, 3689, 4508-4525`
  - `resolveBrainAuthority`
  - `icpDiscoveryConstraints`
  - `leadExecutionPlan`
  - `companyFirstQuotaController`
  - `compoundSourcingPipeline`
- **`evaluateCompanyBrainEvidence`** (fallback only) evaluates the projection.
  It applies the same mandatory set, so it cannot disagree. A cross-engine test
  pins this.
- **Invariant test.** The same Brain and request go through
  `missionCriteria`, `missionContract/brain`, the D10 projection,
  `icpDiscoveryConstraints`, LISA `targetFor`/`assess`, the ORION context
  builder and the handoff. The test asserts an identical mandatory, preferred
  and excluded classification for every dimension. A static check fails CI if
  a new module imports `companyBrain*` size or industry fields and decides
  rejection outside the listed readers.

### 11.3 Legacy semantics are frozen as data, not kept as code

To avoid two live definitions, old artifacts **do not keep the old compiler
running**:

- **On the first touch** of an unstamped approved mission (resume, continue,
  approve-and-continue), its effective criteria are computed once. The old
  projection is used for that one computation only, as a pure *translator*.
  The result is written into the stored mission as frozen criteria with
  `strength_basis: "approved_artifact"`. From then on, the shared engine
  evaluates those stored criteria. `criteriaOf` and `criteriaFrozenAtCompile`
  already prefer stored criteria.
- **The translator never decides eligibility.** It is deleted once no
  unstamped active artifact remains. A one-off read-only query, run with
  approval on Brain TEST, would count them.
- **An eager backfill is an alternative.** It would freeze every unstamped
  approved artifact up front, but it is a data migration and needs separate
  approval. The lazy path above needs none.

---

## 12. Component changes (implementation phase; none made now)

| # | Component | Change | Owner |
|---|---|---|---|
| C1 | `normalizeCompanyBrain.ts` ×2 | `strength` read and default. Parity tests. | CB |
| C2 | `brainContext.ts`, `pilot-chat/index.ts:410-416` | `resolveStanding`. `employee_policy` derived from it. | CB |
| C3 | `missionCriteria.ts`, `missionContract/brain.ts`, `contract.ts` | Strength- and provenance-aware compilation. Card labels. | CB |
| C4 | `requestV1.ts`, `requestV1Parser.ts`, `chatBrain.ts`, pilot-chat | `requirement.strength`. Proposed standing restrictions need confirmation. | CB |
| C5 | `monitoringPlan.ts`, `monitoringInstructions.ts` | Per-dimension strength. New stamp. Recreate-plan action. | LISA + CB |
| C6 | `lisa/assessment.ts`, `lisa/pipeline.ts` | Mandatory-only mismatch. Writes verification and alignment. | LISA |
| C7 | `lisa/weekly.ts` | Derived views. | LISA |
| C8 | `signalHandoff.ts` | Actionability-based refusal. Carries alignment. | ATLAS |
| C9 | `verifyExisting.ts`, `sharedQualification.ts`, `persistRows.ts` | Write the five-dimension record to the account JSON. | ATLAS |
| C10 | `gptOpportunityReasoner.ts`, `opportunityLabel.ts`, `opportunityReasoningRun.ts` → `_shared/commercial/` | Shared assessment (§8): contracts, validation, lifecycle, single-flight. Router stage `commercial_assessment`. | CB (schema), ORION (prompt), ATLAS (packet) |
| C11 | `orionExecutiveContext.ts`, `orionWorkspaceFacts.ts`, `orionEvidenceContext.ts` | Rule replaced. Dimensions shown. Assessments read and requested. | ORION |
| C12 | `companyBrainEffectivePolicy.ts`, `run-agent/index.ts` | Projection (§11.2). Freeze-as-data translator (§11.3). | ATLAS + CB |
| C13 | `companyIcpFilter.ts` | Delete dead exports and their tests. | ATLAS |
| C14 | `strategyAdvisorModel.ts`, `strategy.ts`, `multiProvider.ts` | Research-plan portfolio, per-approach caps and shares. | ATLAS |
| C15 | Frontend files in §10 | Badges, views, assessment panel, strength UI, ambiguity card, reconsider action. | CB (UI) |
| C16 | Tests | Cross-engine invariant and static check (§11.2). | CB |

---

## 13. Minimum viable implementation, dependencies and model cost

### 13.1 MVP scope

**The goal:** on Brain TEST, Northwind's 10–200 preference no longer erases
opportunities anywhere, every path agrees on what is mandatory, and the shared
assessment explains strategic exceptions.

| In MVP | Components |
|---|---|
| Contract and Brain strength, Northwind declaration, ambiguity card | C1, C2, C3, C15 (strength toggle and card only) |
| One definition of mandatory across all reachable paths | C12 (projection + translator), C16 |
| Opportunities preserved (zero provider cost) | C6, C7, C8, C11 (prompt and facts) |
| Dimension record and a minimal UI | C9, C15 (badges, "Outside preferred profile" group, "Not eligible / excluded" view) |
| Shared commercial assessment on two triggers: after a verification run, and ORION on demand for displayed leads | C10 |
| Reconsider for monitoring plans only | C5 |

**Deferred to phase 2:**

- Request-level `strength` (C4); the existing hedge handling covers the MVP.
- Research-plan portfolio (C14). The MVP keeps today's strategy selection, and
  preferred size simply stops being a hard filter outside the core query.
- Dead-code deletion (C13).
- Reconsider for missions and discovery plans.

**Out of scope until separately approved:** LeadOcean execution, Apify
purchases, migrations (none needed), production.

### 13.2 Dependencies

1. **e5853e8e deployed and accepted first.** The MVP edits the same
   pilot-chat and lisa-monitor code and must start from the accepted revision.
   This deployment is tracked separately.
2. **ATLAS baseline integrated.** 058f7cfa and dfc8e463 go into the
   integration branch, and dfc8e463's size expectations are re-baselined
   (Q-A4).
3. **ORION agreement** on owning the assessment prompt (Q-O1), and on the
   schema (Q-O2).
4. **Functions affected (expected):**
   - pilot-chat, lisa-monitor, lead-pipeline;
   - run-agent;
   - enqueue-lead-mission / worker, if any workspace is on the V2 allowlist;
   - workforce-dashboard and daily-brief, if their bundles include changed
     files.

   A bundle diff decides the exact list before deployment, as for e5853e8e.
5. **No migrations or secrets.** One new router stage entry, which is code
   only.
6. **Optional and not blocking:** confirmation that the memory tables
   (`supabase/migrations-held/20261110120000…`) are live on Brain TEST, so user
   decisions can move to memory items later.

### 13.3 Estimated model cost

Prices come from `_shared/modelCostModel.ts`, in USD per 1M tokens:

| Model | Input | Cached input | Output |
|---|---|---|---|
| `gpt-5.6-luna` | 0.20 | 0.02 | 1.20 |
| `gpt-5.6-terra` | 2.00 | 0.20 | 12.00 |

**Assumptions** (to be measured in the pilot via `lead_model_calls`):

- about 2.5k tokens of stable system prompt, cached after the first call;
- about 2.5k tokens of per-company packet;
- about 0.7k tokens of output;
- batched up to 10 companies per call, as the reasoner does now.

| Activity | Calls or companies | Terra (est.) | Luna (est.) |
|---|---|---|---|
| One commercial assessment | 1 company | ≈ $0.014 | ≈ $0.0014 |
| After a verification run of 25 eligible or pending companies | 25 | ≈ $0.35 | ≈ $0.04 |
| ORION answer showing 10 leads, none assessed yet | 10 | ≈ $0.14 | ≈ $0.014 |
| Same ORION answer, context unchanged | 0 (reused) | $0 | $0 |
| LISA signal promotion | 1 | ≈ $0.014 | ≈ $0.0014 |
| Research-plan proposal (phase 2) | 1 call (~6k in, ~1.2k out) | ≈ $0.03 | ≈ $0.003 |
| Monitoring scan / weekly summary | 0 | $0 | $0 |

**Illustrative Northwind pilot month:** 4 verification runs × 25, plus 40
ORION-triggered assessments, plus 20 promotions, is about 160 assessments.
That is about **$2.3 on terra** or **$0.25 on luna**, plus phase-2 planning
calls of about $0.25. Reuse by context hash lowers this as the workspace
stabilizes.

All model spend stays inside existing per-run model caps and is recorded per
call. Choosing a model tier for `commercial_assessment` should be a measured
pilot decision (quality vs cost on the same packets), separately approved.

---

## 14. Revised acceptance scenarios

| ID | Scenario | Expected |
|---|---|---|
| U1 | Northwind, size **preferred** (10–200). LISA finds a verified $500M plant expansion at a 1,200-employee company. | Alignment: size deviation (fact cited). Eligibility: eligible. Signal visible in "Outside preferred profile". Handoff allowed. No provider call. A commercial assessment only on a trigger. |
| U2 | Same company, size **mandatory** (declared, restriction_basis recorded) | Once a company-scope headcount is proven: ineligible, not actionable, in the recoverable "Not eligible" view with evidence. No assessment, no recommendation, no paid enrichment offered. |
| U3 | Another workspace with an enforced size and no recorded approval | Ambiguous: enforcement continues and the one-time card is shown. After "preferred", behaves as U1. |
| U4 | Request "find 10 SaaS companies **with 50–200 employees**" | Request size mandatory for that mission. Brain size not applied, conflict reported. |
| U5 | Request "**prefer** 50–200, include strong ones outside" | Target size. The planner may propose an exception approach. The card shows it with its share. |
| U6 | Explicit exclusion "no staffing agencies"; strong signal at a staffing firm | Not actionable, excluded. Evidence kept in the recoverable view. Never assessed. |
| U7 | Unknown headcount, strong signal | Pending (if size is mandatory) or `alignment: unknown` (if preferred). Visible. "Verify" offered as a costed proposal. Nothing runs. |
| U8 | One company: partial alignment + missing evidence + strong commercial view | All three dimensions visible together. Appears in "Recommended", "Outside preferred profile" and "Needs evidence". |
| U9 | Model cites a missing evidence id, invents a number, or marks a strategic exception with no deviation | Reason dropped; exception flag rejected; assessment `failed` if nothing remains. |
| U10 | ATLAS assessed a company. ORION is asked about it with an unchanged context. | ORION reuses the stored assessment: **0 model calls**. |
| U11 | A new LISA signal arrives for an assessed company | Assessment marked `stale` (new signal fingerprint). No automatic call. The next trigger recomputes. History records "new_signal". |
| U12 | User rejects an exception | Not actionable for that company only. Not generalized. No model call. |
| U13 | Reconsider an old active monitoring plan | A new draft with a diff (size required → preferred). New approval and new caps. The old plan is unchanged until the person acts. |
| U14 | Resume an unstamped run-agent task | Its effective criteria are frozen into the task once. The shared engine evaluates them. The result matches the pre-change behaviour. |
| U15 | Cross-engine invariant | Identical classification across every interpreter. The static check passes. |
| U16 | ORION S1, S2, S12 | No external research or paid call (as in e5853e8e). S2 may mention preferred deviations as facts. |
| U17 | ATLAS dfc8e463 S2 ("large enterprise") | Rejected before purchase only if size is mandatory. S4, S5, S8 and the unverified-event gate unchanged. |
| U18 | Planner proposes a portfolio; the user removes the exception approach and lowers the total cap | Only the approved approaches run, within the approved caps. The plan hash binds them. |

---

## 15. Sequencing and rollback

| Phase | Content | Rollback |
|---|---|---|
| P0 | C1, C3 types, C16 tests. No behaviour change. | Redeploy the previous ref. No data written. |
| P1 (MVP-a) | C2, C3, C12, C6, C7, C8, C11, C15 strength UI and card, Northwind declaration | Redeploy previous refs. The Northwind declaration stays in profile JSON and is ignored by old code. Frozen-as-data criteria stay valid for old code. |
| P2 (MVP-b) | C9, C10 (assessment) on two triggers, C15 badges and views, C5 reconsider for plans | Disable the `commercial_assessment` stage. Dimensions fall back to verification, eligibility and alignment. Stored assessments are advisory JSON. |
| P3 | C4, C14 portfolio, C13 cleanup, reconsider for missions and discovery plans | Removing approaches from the plan needs no deploy. Code rollback restores single-strategy selection. |

Each phase:

1. merges into an integration branch, then
2. deploys to **Brain TEST only** (`jekgwafobrzamoupehnn`), with each function
   rolled back to its previously deployed ref (`brain-test deploy-fn --ref <sha>
   --confirm jekgwafobrzamoupehnn <fn>`), then
3. passes hosted acceptance before the next phase.

Production is not part of this programme without its own approval.

---

## 16. Questions for cross-session review (to be forwarded)

**ATLAS**

- **Q-A1.** Is the `company_first_v1` broad-job fallback still exercised on
  Brain TEST, and is the radar scorer still reachable? Can either be retired
  instead of consolidated?
- **Q-A2.** For the research-plan portfolio (§9): which approaches can each
  enabled provider express today? Which provider limitations must the
  deterministic admission check encode?
- **Q-A3.** Can `leadPipeline/ranking.ts` `DEFAULT_WEIGHTS` be reduced to
  evidence-completeness and recency factors, leaving commercial ordering to
  the shared assessment?
- **Q-A4.** Which dfc8e463 expectations should be kept verbatim, and which
  re-baselined (see U17)?
- **Q-A5.** Please publish `AGENTORY_FILTERING_ARCHITECTURE_FULL_AUDIT.md` and
  `AGENTORY_CURRENT_FILTERING_ARCHITECTURE_VERIFICATION.md` to
  `claude/unified-commercial-intelligence-architecture`.

**ORION**

- **Q-O1.** Will ORION own the `commercial_assessment` prompt inside the
  shared module that evolves `gptOpportunityReasoner.ts`, rather than a
  separate ORION evaluator?
- **Q-O2.** Is the §8.3 output schema sufficient for executive answers? What
  is missing (timing, deal size, competitive context)?
- **Q-O3.** Should ORION trigger assessments on demand for the leads it
  displays, within a per-turn model ceiling, or only read stored ones?

---

## 17. Status

| | Items |
|---|---|
| **Implemented and deployed (Brain TEST, as recorded)** | D1–D9, D13; contract-mode preferences; hedged sizes; exclusions; approval caps; reasoner (run-agent). pilot-chat at a0307abc, others at 550d2e32. Not re-verified from this session. |
| **Implemented, not deployed** | e5853e8e, 058f7cfa, dfc8e463 |
| **Decided by the owner** | Q-B1 (incl. Northwind 10–200 preferred), Q-B2, Q-B3 |
| **Planned (this document)** | §5–§15. Nothing implemented. |
| **Pending** | ATLAS and ORION answers (§16); the audit documents |
| **Unverified** | Hosted secrets (`AGENTORY_MISSION_CONTRACT*`, ORION flags, delegation, V2 worker allowlist). Whether the memory and evidence-cache tables are live on Brain TEST. Hosted frequency of D10/D11/E paths. |
