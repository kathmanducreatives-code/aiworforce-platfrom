# Strategic intelligence — review of W5, W6, W9 and an evidence-aware feedback design

**Date:** 2026-12-24 · **Base:** `f70d7a27` (W7 + W8, unchanged) on `claude/agentory-audit-roadmap-64uq8n`
**Status:** review and proposal. **F1 (§5) is now built** (2026-12-25, see `STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` §5f); **W9 (§3) is now built** behind `AGENTORY_BRAIN_STRATEGY_PROMPT`, off by default (§5g of the architecture doc). **W6 (§2) is now built** behind `AGENTORY_ORION_GOAL_ORDER`, off by default and recording only (§5h). **W5 (§1) is now built** behind `AGENTORY_LISA_GOAL_RESEARCH`, off by default (§5i). Nothing is deployed or applied.
**Companion:** `STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` (§5a–§5e describe W1–W4 and W7–W8 as built).

Every file and line reference below was read on `f70d7a27`.

---

## 0. Summary

| Order | Package | What it changes | Owner today | Needs before it starts |
|---|---|---|---|---|
| 1 | **F1 — evidence-aware feedback** (new; §4) | Learning tells *stated* reasons apart from *inferred* patterns, and asks when the evidence is ambiguous | This session (Brain/memory files from W7/W8) | Nothing; offline |
| 2 | **W9 — strategic context in prompts** (ORION, LYRA) | Model wording sees parsed goals, deadlines, offer and approved learned rankings | Unassigned (pilot-chat, daily-brief, run-agent) | Ownership; flag default off; an approved model check to judge quality |
| 3 | **W6 — goal-aware ordering in ORION** | Within a D2 tier, companies that serve a goal rank first | ORION read model: unassigned. D2 score: Account 2 | W3 shadow data reviewed on TEST; F1 |
| 4 | **W5 — goal-driven LISA research** | LISA searches where and for what the goals point, instead of generic templates | LISA files: unassigned | W4 shadow data; paid-call approval for any live acceptance |
| 5 | W6b / W9-ATLAS | Per-workspace D2 weights; strategic hints for ATLAS | Account 2 | Account 2 agreement; frozen ATLAS contract |

**Why this order.** F1 comes first because the current learning step can propose the wrong reason (§3), and W6/W9 would then spread that error into rankings and prompts. W9 has the fewest dependencies, since its inputs (W1/W2) exist. W6 needs real shadow data from W3. W5 is last because it is the only package that changes paid provider queries.

---

## 1. W5 — goal-driven LISA research

### Objective
LISA's searches should follow the business's goals and declared buying triggers: what to look for (trigger type), where (goal places) and in which segment. Today it fills generic templates with the Brain's first geography and first two industries. Spend, query counts and every approval bound stay exactly as they are today.

### Existing implementation
- **Query planner:** `lisa/collectors.ts`.
  - `planQueries(subject, ctx)` (`:51`) fills category templates. It uses `industries(c)` (the first 2 ICP industries, `:101`) and `firstGeo(c)` (the first geography only, `:100`).
  - Caps: `MAX_QUERIES_PER_CATEGORY = 2`, expansion 3, `MAX_QUERIES_PER_PLAN = 12`.
  - D1 precedent (`:60-70`, `:105-112`): a small target *replaces* the generic expansion themes rather than adding to them, "because a drafted plan's approved bound was counted from this list".
- **Context:** `lisa/pipeline.ts` `collectContext(brain, now, subject)` (`:139`) takes industries, geographies, job titles, window, facility types and size from the plan scope or the canonical Brain. It reads no goals and no strategy.
- **Strategy layer (done, unused here):** `brainStrategy/agentContext.ts` `lisaResearchIntents(goals, understanding, now)` (`:107`) orders goals by deadline and expands trigger × place × industry. It keeps collected triggers only, capped at 12. It is served as `LisaBrainView.research_intents` (W2) and shown in the inspector.
- **W4 shadow:** `Relevance.goal_shadow` records how LISA's word rule and the concept match agree on each stored signal.

### Missing capabilities
1. `CollectContext` has no intents, and `planQueries` cannot use them.
2. **Estimate parity.** The price shown before approval is computed in `monitoringPlan.ts:261` with the **plan scope only** (no Brain, `year: 2000`). The run computes `planQueries` with the Brain (`pipeline.ts:299`, `lisa-monitor/handler.ts:151`). Today the two agree because the Brain changes words, not counts. Goal-driven queries must keep that property: replace, never add.
3. **Place resolution.** Goal places are concept keys (`ohio`, `midwest`). A query needs a phrase ("Ohio", "Midwest US"), and a region needs bounded expansion: at most N states, rotated across runs rather than all at once.
4. No offline acceptance evidence comparing template vs intent plans on the replay fixtures.
5. No record of why a query was chosen (`goal_id` / "declared trigger"), which is needed for the inspector and the shadow review.

### Files requiring modification
- `supabase/functions/_shared/lisa/collectors.ts`: `CollectContext.intents`, and intent-first themes inside the existing per-category caps.
- `supabase/functions/_shared/lisa/pipeline.ts`: `collectContext` reads `strategyOf(brain)` and `lisaResearchIntents`.
- `supabase/functions/_shared/monitoringPlan.ts` and `supabase/functions/lisa-monitor/handler.ts`: estimate parity. Prefer a test proving the count is unchanged over changing the estimate.
- `supabase/functions/_shared/lisa/fixtureMode.ts`: fixture plans.
- New `brainStrategy/placePhrases.ts`, pure: concept key → search phrase, with a rotation for regions.
- Tests: the collector tests, the monitoring-plan estimate tests, and the LISA replay fixtures (offline acceptance matrix, task PB2).

### Dependencies
- **Company Brain:** W1 strategy (done), `lisaResearchIntents` (done).
- **LISA:** collectors, pipeline, monitoring plans, budget meter, emergency stop. All are unchanged in behaviour except which words fill a query.
- **ATLAS:** none directly. LISA signals feed ATLAS hand-offs (`collab/signalToAtlas.ts`), and better-targeted signals mean better hand-offs.
- **ORION:** none directly. ORION's cards show more goal-relevant triggers.

### Potential conflicts
- None of the 8 most recently active remote branches touches `lisa/collectors.ts`, `lisa/pipeline.ts` or `monitoringPlan.ts` (checked 2026-12-24). Two UI branches (`codex/application-typography`, `codex/premium-ui-latest-intelligence`) touch `src/lib/monitoringPlanView.ts`. W5 should not change plan text, to avoid a merge conflict there.
- **Spend:** any live check sends Firecrawl searches, so it needs paid-call approval. Firecrawl spending is $0 until approved.
- These files carry the D1 small-target logic and the V2.2 facility rules. Tests pin those, and W5 must keep them passing unchanged.

### Expected improvement to agent intelligence
- **Today**, a Brain with the goal "Win logistics customers in the Midwest by March" and geography "United States" yields expansion queries such as `logistics company announces new manufacturing plant United States`. These are national and goal-blind.
- **With W5**, the same slots become, for example, `logistics company new distribution center warehouse opening Ohio` (the Midwest rotated by run). The trigger types come from the goal or the declared triggers, so a "hiring" trigger the user declared is searched first.
- **Measurable offline:** the share of collected signals that fall inside goal places and goal segments, compared on replay fixtures, at an identical query count.

---

## 2. W6 — goal-aware ordering in ORION

### Objective
When ORION ranks companies, a company that serves a stated goal (right segment, right place, within the deadline's horizon) should come before an equally scored one that doesn't. The card should say which goal it serves, using concept matching rather than shared words. Eligibility, exclusions and D2's point system stay unchanged.

### Existing implementation
- **D2 score:** `commercial/opportunityScore.ts` (Account 2). Points: eligibility 35, trigger 25, alignment 20, buyer 12, product 8. Alignment (`:85-87`) is the aligned share of the Brain's **preferred criteria**. It knows nothing about goals or deadlines. Unknown criteria earn nothing.
- ORION computes D2 on read: `orionAssessmentReadModel.ts:163-165` calls `assessCompany`, then `opportunityScore`. Nothing stores the score.
- **Card goals:** `orionRecommendations.ts` `goalLinks(goals, text)` is word overlap. The W3 shadow (`goal_shadow`, metadata `orion_goal_shadow`) records where word overlap and concept matching (`commercialRelevance(...).goals_served`) disagree.
- **Concept matcher:** `brainStrategy/commercialRelevance.ts` is pure and done. For each goal it reports which dimensions match (segment, place, size, trigger) and which are unknown.

### Missing capabilities
1. Ordering does not use goals: the ranked table (`orionRankedList.ts`) and the cards order by D2 and verification only.
2. Cards show word-overlap goal links, which can over-claim. Example from W3: "Lone Star Logistics" in Texas shares the word "logistics" with a Midwest goal.
3. **No shadow review yet.** W3 data exists only once W1–W4 are deployed to TEST and real runs happen.
4. Per-workspace weights (the plan's `commercial_weights` preference) would change D2's own points. That belongs to Account 2, and it moves pinned D2 tests.

### Proposed shape (no D2 change)
- A separate, ORION-side `strategic_fit` for each card: the goals served by concept, each dimension marked matched or unknown, and days left. **It orders only inside the same D2 tier**, as a tie-break. It never moves a company across tiers and never touches eligibility.
- The card's "Why it matters" names the goal served using concept matches only. Example: "serves 'Win logistics customers in the Midwest by March' (segment, place; 68 days left)".
- Approved `learned_ranking` items (W8) act at the same level, as a tie-break inside a tier, labelled by basis (F1).
- A shadow step comes first: record what the new order *would* be next to the current one (as W3 did), review it, then switch.

### Files requiring modification
- `supabase/functions/_shared/orionRecommendations.ts`: card goal text from concepts, plus the order tie-break.
- `supabase/functions/_shared/orionRankedList.ts`: tie-break inside a tier (if that is where the order is built).
- `supabase/functions/_shared/orionAssessmentReadModel.ts`: pass strategy and facts through (read only).
- **Not** `commercial/opportunityScore.ts` or `companyAssessment.ts`, unless Account 2 agrees (W6b).
- Tests: `orionRecommendations.test.ts`, the ranked-list integrity tests (T2), and the D2 contract tests (which must stay unchanged).

### Dependencies
- **Company Brain:** strategy (W1), learned rankings (W8). F1 is needed so that only well-founded learned items influence order.
- **ORION:** the read model and cards. The recommendation panel's display-only rule is unchanged.
- **ATLAS / D2:** reads D2 unchanged. Account 2 signs off only if W6b is pursued.
- **LISA:** triggers feed the trigger dimension (`triggerTypesIn` on the trigger summary, as in W3).

### Potential conflicts
- `orionRecommendations.ts` was last changed by this session (W3). `orionAssessmentReadModel.ts` belongs to the PB3 line, and no active branch is changing it now.
- **Ranked-list integrity (T2):** the requested count is a maximum, and synthetic data is never shown as real. Both must hold. A tie-break inside a tier can't drop or add companies, which keeps T2 valid.

### Expected improvement to agent intelligence
- **Today**, two eligible logistics companies with equal D2 scores are ordered by verification and recency only, and the card may claim a goal on a shared word.
- **With W6**, the Ohio company comes first for a Midwest goal, the Texas one is not said to serve it, and the deadline is visible. This is the most direct "commercial relevance" gain: the list a salesperson works from follows what the business is trying to achieve this quarter.

---

## 3. W9 — strategic context in model prompts

### Objective
Where a model writes for the user (ORION chat and daily brief, LYRA drafts), it should see a short, factual strategic block:
- goals with deadlines and days left;
- offer and differentiators;
- declared triggers;
- approved learned rankings, labelled by basis;
- known gaps.

The model may use it to explain and prioritise. It never widens policy, and it never sees shadow data or unapproved proposals.

### Existing implementation
- **Done in W2:** `companyBrainAgentViews.ts` `strategicContextBlock(ctx, task, now, maxChars?)` and `brainStrategy/agentContext.ts`.
  - Budgets: `DEFAULT_BUDGET` gives orion.brief 1800, lyra.draft 1500, atlas.sourcing 1200 and lisa.monitoring 1200 characters.
  - Filling is greedy and goes in a fixed order. A missing Brain gives one fixed line.
- **Stamps and inspection:** `agentStrategyStamp` records which strategy a run saw. The Company Brain inspector shows each agent's block.
- **Where prompts are assembled today:**
  - ORION chat: `pilot-chat/index.ts:2152-2153` is `buildCompanyBrainContext(profile) + chatBrain.memoryBlock`, with the memory block from `chatBrainContext.ts:53`.
  - ORION daily brief: `daily-brief/index.ts:160-161` is `renderCompanyBrainBlock(profile) + renderBrainMemoryBlock(shared, "orion")`.
  - LYRA: `run-agent/index.ts:1816` uses `renderBrainMemoryBlock(loaded.context, "lyra")`.

### Corrections to the original plan row
- **`specialistTurns.ts` makes no model call.** It is deterministic, so W9 does not apply to it.
- **LISA has no model prompt:** relevance and collection are deterministic. LISA's gains come from W4/W5, not W9.
- **ATLAS** receives the Brain through the frozen deterministic contract: `contractBrainInput` at `pilot-chat/index.ts:4114`, `compilerBrainContext` and `brainPlanningContext`, pinned by a golden test. ATLAS's model planning runs inside pilot-chat's planning calls (`orchestration_plan`, `tool_input_planning`). Those calls carry R3 objective preservation and the named-company rules. **Adding strategy text there is not proposed:** the gain is small and the risk of a routing regression is high. ATLAS should get strategy as data later (W9-ATLAS, with Account 2).

### Missing capabilities
1. The block is not appended anywhere yet.
2. A flag (proposed `AGENTORY_BRAIN_STRATEGY_PROMPT`, default **off**) and the stamp saved with each answer or draft.
3. **Prompt-size guard:** a test that the assembled system prompt grows by at most the block budget, and that a Brain without goals adds only the fixed line.
4. **Fact discipline:** the block contains only stored facts. The model is told it may cite goals but not invent deadlines or progress.
5. A quality evaluation on TEST. This needs model calls, so it needs approval: "No live LLM calls without separate approval."

### Files requiring modification
- `supabase/functions/_shared/chatBrainContext.ts`: add `strategyBlock` next to `memoryBlock`.
- `supabase/functions/pilot-chat/index.ts`: one composition line (`:2153`), plus the stamp in message metadata.
- `supabase/functions/daily-brief/index.ts`: the `brainBlock` composition (`:160-161`).
- `supabase/functions/run-agent/index.ts`: the LYRA `memoryBlock` site (`:1816`), plus the stamp saved with the draft.
- Tests: prompt-assembly tests per site, and the existing Brain-consistency tests (`workforce/brainConsistency.test.ts`, `brainReadinessGate.test.ts`).

### Dependencies
- **Company Brain:** W1/W2 (done). F1, so learned items in the prompt say whether the team stated them or Agentory inferred them.
- **ORION / LYRA:** prompt assembly only. Model choice and spend paths are unchanged, apart from slightly more input tokens.
- **ATLAS / LISA:** none (see the corrections above).

### Potential conflicts
- `pilot-chat/index.ts` is the most-changed runtime file of this programme (R1–R3, D1, named-company, recommendations, W3). The change must stay a single composition line behind the flag, with its own test.
- `run-agent` / LYRA drafting and `daily-brief` have no active branch now.
- Model spend: more prompt tokens per call. The budget limits this to about 1.8 KB of text per ORION call.

### Expected improvement to agent intelligence
- **Today** ORION's model sees the profile and memory but no parsed deadlines, no days left, and no idea which goal a trigger serves.
- **With W9**, a brief can say "Buckeye Logistics opened a Columbus warehouse: this serves your March Midwest goal, 68 days left", and LYRA can draft for the stated offer and differentiators.
- This mainly improves explanation and prioritised wording. It does not change who is ranked or found; W5/W6 do that.

---

## 4. Decision learning today — evaluation

### How it works (`brainStrategy/decisionLearning.ts`)
1. It takes the latest decision per record within 120 days. Record-level reasons (duplicate, bad data, wrong contact, already customer or contacted, test) are dropped (`:150`).
2. Each decision is split into features: industry family, place, size band, trigger and persona (`featuresOf`, `:84`).
3. **Each feature is counted on its own** (`:158-165`). It needs at least 4 agreeing decisions about at least 3 records, at least 80% agreement, inside the Brain's scope, and not already known or rejected.

### Weaknesses, each verified in code or tests
1. **Correlated features are all proposed.** Five rejected companies that are all *Software · Austin, Texas · 11–50 employees* produce a *deprioritize software* proposal **and** a *deprioritize Texas* proposal, and a size one when sizes are stored. The contract test `a person's rejection of a learned proposal is final` asserts `first.ready.length >= 2` for exactly this input. The system can't tell which feature mattered.
2. **No baseline.** "Agreement" is the share of rejections among decisions *with* that feature. A team that rejects 90% of everything makes every feature look like a deprioritize pattern.
3. **Reasons are used only to discard.** A rejection marked "too small" still counts as evidence against its industry and its place.
4. **No product-fit or timing explanation.** A company rejected for poor product fit or "not now" is counted against its industry.
5. **Selection bias is not stated.** Decisions are only about companies Agentory showed, which the Brain already filtered. Rationales don't say so.
6. **No reversal.** An approved learned ranking never comes back for review when later decisions disagree.
7. **One decider can dominate.** `decided_by` is stored but not used for confidence.

What already holds and must be kept: approval-gated proposals, ranking only, no exclusions from behaviour, no broadening (out-of-scope patterns become questions), record-reason filtering, and the per-run and per-day caps.

---

## 5. F1 — evidence-aware feedback (proposal)

### 5.1 Principles
1. **Stated beats inferred.** A reason the person gave is evidence about that feature. A pattern Agentory noticed is a hypothesis.
2. **An explained decision is not counted for other features.** "Too small" explains that rejection, so it says nothing about industry or place.
3. **Correlation is a question, not a proposal.** When features always occur together, Agentory asks which one mattered.
4. **No statistic becomes a fact or an exclusion.** Learned items stay `preference` / `learned_ranking`, and they rank only. Exclusions remain a human act.
5. **Natural language is never parsed into knowledge automatically.** Agentory suggests; the person confirms.
6. **The approval flow is unchanged.** Every learned item is a proposal a person approves in "Needs review".

### 5.2 Structured feedback (optional, at decision time or later)
A closed reason list, offered as optional chips under "Not a fit" or "Good fit" and under LISA's *Ignore*, *Save* and *Actioned* buttons:

| Reason | Kind | Attributes to |
|---|---|---|
| `wrong_industry` / `right_industry` | market | industry family |
| `wrong_location` / `right_location` | market | place |
| `too_small`, `too_large` / `right_size` | market | size band |
| `no_trigger`, `stale_trigger` / `strong_trigger` | timing evidence | trigger (absence or age) |
| `wrong_buyer` / `right_buyer` | market | persona |
| `poor_product_fit` / `strong_product_fit` | product | **no ranking feature**: explains the decision; shown to D2 as a diagnostic |
| `not_now` | timing | **no feature**: explains the decision |
| `duplicate`, `bad_data`, `wrong_contact`, `already_customer`, `already_contacted`, `test` | record | ignored for learning (as today) |
| `other` (+ note) | — | explains nothing until confirmed (§5.4) |

Up to 4 reasons per decision. Feedback is always skippable; a decision without it still counts, but only as unexplained evidence.

*As built:* `no_trigger` and `stale_trigger` explain a decision without teaching a feature (D2 already scores trigger absence and age). `wrong_size` and `wrong_trigger` were added for question answers. `other` explains the decision, so it is left out of inference.

### 5.3 Attribution (deterministic and explainable)
**Input:** the latest decision per record (as today), plus the latest feedback for each decision.

1. **Stated.** For each reason that names a feature, attribute that decision to (that feature, the record's value of it).
   - A stated proposal needs at least 3 decisions with that reason about at least 2 records. The bar is lower because the person said it.
   - Confidence is `high` only with at least 2 deciders, or at least 5 decisions.
   - Explained decisions (any stated reason, including product fit, `not_now` and `other` once confirmed) go to step 1 only. They are excluded from steps 2–3.
2. **Inferred candidates,** from **unexplained** decisions only. The current thresholds stay (4 decisions, 3 records, 80% agreement), with three new tests:
   - **Lift against the baseline.** Let `b` be the workspace's rejection rate over unexplained decisions. A deprioritize candidate needs `rate_f / b ≥ 1.5`; a prefer candidate needs the mirror, `(1−rate_f)/(1−b) ≥ 1.5`. If `b ≥ 0.8`, nothing feature-specific is proposed. The team rejects most companies, and Agentory says so.
   - **Contrast.** At least 2 unexplained decisions with the opposite outcome must exist. Without contrast there is no baseline.
   - **Isolation.** For candidates A and B, overlap is the number of decisions that support both, divided by the smaller of the two counts. Overlap of 0.8 or more puts them in one cluster. Inside a cluster, A is isolated when two things hold: decisions that have A without B follow the pattern (at least 2 of them, at least 80% agreement), and decisions that have B without A do not (no better than baseline + 0.1).
3. **Output classes:**
   - **`stated` proposal**: "You told us (5 decisions): too small." Rationale: "This changes ordering only."
   - **`inferred` proposal**: an isolated candidate only. Confidence is at most `medium`. The rationale lists what was ruled out, e.g. "Not location: Texas companies outside software were accepted 3 of 4 times."
   - **`question`**: an ambiguous cluster. "These 5 rejections share Software, Austin TX and 11–50 employees. Which mattered?" Choices are the cluster's features plus "something else" and "none of these". An answer becomes **feedback** on exactly those decisions and runs back through step 1. Out-of-scope positive patterns remain questions, as today.
   - **`suppressed`**: stated reasons contradict the inferred pattern for the same decisions. Nothing is proposed, and the diagnostic says why.
4. **Lifecycle.**
   - Approved learned items get a review date (90 days). They then appear in "Needs review" with the latest evidence.
   - If at least 4 newer decisions on that feature agree with the item less than 60% of the time, Agentory shows "Recent decisions disagree with this learned ranking". A person retracts it with the existing `retract` op. Agentory never retracts on its own.
5. **Disclosures in every rationale:**
   - "Based only on companies Agentory showed you."
   - The decider count, when there is only one decider.

### 5.4 Natural-language notes and corrections (no model)
- **A note on a decision** (≤ 280 characters, optional) is stored only through the new feedback function.
  - Text containing contact details is refused: emails, and phone-like digit runs, using the existing `containsContactData`.
  - A **deterministic phrase lexicon** suggests chips back to the person, e.g. "too small" or "under 50 people" → `too_small`; "not in our region" → `wrong_location`; "no reason to buy now" → `not_now`.
  - **Only a confirmed chip becomes a reason.** Unconfirmed text stays a note that reviewers can read. It never counts.
- **A correction about the Brain itself,** e.g. "we never sell to hospitals" or "our target is 50–500 employees", is recognised by the same lexicon. Agentory then offers a **pre-filled existing memory write** (an exclusion, or `icp.company_size`). The person confirms it through the existing conflict-confirmation flow (`user_provided`, B2.3 `confirm_conflict`).
  - This is the only route to an exclusion, and it is the person's own statement, confirmed.
  - Statistics never create exclusions.
- **Model-assisted parsing** is a possible later step. It would need separate spend approval, and its output would still be a suggestion only.

### 5.5 Data model: one additive held migration; `20261224120000` and `f70d7a27` unchanged
New held file `20261225120000_brain_decision_feedback.sql`, with a rollback:

- **`brain_decision_feedback`**, append-only. Members read it through RLS; there are no client writes.

  | Column | Type and rule |
  |---|---|
  | `id` | uuid, primary key |
  | `workspace_id` | uuid |
  | `decision_event_id` | uuid, references `brain_decision_events`, same workspace (composite FK) |
  | `reasons` | `text[]`; a CHECK limits it to the closed list, at most 4 |
  | `note` | `text`, ≤ 280 characters, nullable |
  | `given_by` | uuid |
  | `given_at` | timestamptz |
  | `via` | one of `at_decision` / `later` / `question_answer` |
  | `idempotency_key` | unique per workspace |

- **`brain_decision_feedback_record(ws, actor, session, decision_event_ids[], reasons[], note, via, idempotency_key)`**, service role only.
  - It re-checks session, membership and the `edit` role in the transaction, as `brain_decision_record` does.
  - All decision ids must be in the workspace; at most 20 per call (a question's cluster).
  - It refuses contact data in the note.
- **Learning** reads the latest feedback per decision.
- **Retention** follows the decision it belongs to (cascade), and the prune function stays as it is.
- **Recommendation to the deploy owner:** apply both held files together when TEST gets decision learning, so TEST never collects reason-less decisions only.

### 5.6 API and UI (all in files W7/W8 created or already changed)
- **`company-brain-memory`:**
  - `record_decision` accepts optional `reasons` and `note`.
  - A new `decision_feedback` action (edit role) adds reasons later or answers a question.
  - `learning_run` returns `basis` per proposal, plus questions with their decision ids.
- **`brainStrategy/decisionLearning.ts`:** steps 1–4. The current function stays as the base, and the new checks are layered on top.
- **`decisionEvents.ts` / `decisionActions.ts`:** read the feedback and pass the basis through.
- **UI:**
  - `OrionCardFeedback.tsx`: optional "Why?" chips and a note after a verdict.
  - `LearningPanel.tsx`: "You told us" / "We noticed (alternatives ruled out)" labels, and questions with multi-select answers.
  - `useSignalReviews.ts`: optional reasons on a LISA verdict. The chip row itself lives in the signal card component, which is LISA UI, so a quick ownership check is needed.

### 5.7 Tests
- **Pure, deterministic:**
  - the Software/Austin/size cluster gives a **question**, not proposals;
  - "too small" on 3 decisions gives a stated size proposal and no industry or place proposal;
  - a high baseline (rejects ≥ 80%) gives nothing feature-specific;
  - isolation: Texas accepted outside software rules out place, so software is inferred;
  - product-fit and `not_now` decisions never count for features;
  - reversal flagging;
  - the decider-count confidence rule;
  - the lexicon only suggests chips.
- **Contract lane:**
  - feedback authorisation (editor or above), workspace scoping of decision ids, contact-data refusal in notes, append-only;
  - the end-to-end flow: answering a question turns it into a stated proposal → approval → `strategy.learned` with `basis: stated`.
- **Frontend:** chips optional, nothing changes without confirmation, labels by basis.

### 5.8 What F1 improves
- **Today**, five rejected software companies teach "software is bad, and so is Texas".
- **With F1**, Agentory either learns what the team actually said ("too small"), or proposes only a pattern that survives the alternatives with the ruled-out explanations shown, or asks one short question.
- That changes the learned ranking from a correlation into an evidence-graded, reviewable statement, which W6 (ordering) and W9 (prompts) can then use safely.

---

## 6. Dependency-ordered proposal

1. **F1 — evidence-aware feedback** (this session; offline; no spend).
   - Contents: the held additive migration plus contract tests; learning steps 1–4; the API; ORION and Learning-tab UI; LISA reason chips after an ownership check.
   - **Exit criteria:** the cluster case becomes a question; stated reasons override inference; every test suite stays green; nothing is deployed.
2. **Deploy gate (Codex, on approval):**
   - W1–W4, plus W7/W8/F1 functions and frontend, to Brain TEST;
   - apply both held decision migrations;
   - schedule the prune.

   W3/W4 shadow data and real decisions start accumulating here.
3. **W9 — strategic block for ORION chat, daily brief and LYRA** (after ownership; flag off by default).
   - Prompt-assembly and size-guard tests, run offline.
   - Then one approved model check on TEST, with spend approval, before the flag is turned on for anyone.
4. **W6 — ORION goal-aware ordering** (after reviewing W3 shadow data from step 2).
   - Shadow order first, then a tie-break inside the D2 tier.
   - Concept-based goal text on the card.
   - D2 unchanged.
5. **W5 — LISA goal-driven research** (after reviewing W4 shadow data; LISA ownership).
   - Intent-first themes that replace templates at identical query counts.
   - An estimate-parity test.
   - The offline replay matrix (PB2).
   - A live acceptance only with paid-call approval. Firecrawl and Apify spend stay $0 until then.
6. **W6b / W9-ATLAS** (only with Account 2): per-workspace D2 weights, and strategic sourcing hints as data rather than prompt text in ATLAS's frozen contract.

**Ownership needed before steps 3–6:**
- W9: pilot-chat, daily-brief, run-agent.
- W6: `orionRankedList.ts`, `orionAssessmentReadModel.ts`.
- W5: `lisa/collectors.ts`, `lisa/pipeline.ts`, `monitoringPlan.ts`, `lisa-monitor/handler.ts`.
- W6b/W9-ATLAS: `commercial/*` and the ATLAS Brain contract (Account 2).

F1 touches only Brain/memory files that W7/W8 created or already changed. The one exception is the LISA signal card's chip row.
