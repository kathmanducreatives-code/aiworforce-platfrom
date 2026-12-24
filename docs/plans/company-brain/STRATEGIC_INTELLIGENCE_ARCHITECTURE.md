# Company Brain · Strategic Intelligence — architecture and implementation plan

**Date:** 2026-12-24 · **Base:** `claude/agentory-intelligence-integration` @ `73f1f2cf` (Product + Discovery + frontend redesign, 11,171 edge tests green)
**Status:** design + reference modules with tests (P0, `a69b70d1`). **W1–W4 done in shadow mode** (§5a–§5c); **W7 + W8 wired** (§5d–§5e, needs the held migration): the loader attaches `strategy`; views, blocks, stamps and the inspector exist; ORION cards and LISA relevance **record** word-vs-concept goal matching. No agent prompt, card text, score or ranking uses it yet. Nothing deployed, no migration applied, no secret touched, no provider or model call made.

---

## 0. Summary

The Company Brain is a well-governed **store**: typed memory with provenance, approval and expiry, a single membership-checked loader, a strict precedence model, and the rule that the Brain can never broaden a request. It is not yet a **strategic** layer. Every agent reads goals as raw text and matches words. Buying triggers that the Brain already holds never reach LISA or ORION. Relevance uses fixed weights. User decisions only hide the one record they were made on.

This plan adds a **strategic layer between the store and the agents**. It reads the same Brain (it is never a second source of truth) and has five parts:

| Area | What changes | Reference module (new, pure, unwired) |
|---|---|---|
| Dynamic business understanding | The offer, problems, buyers and **typed buying triggers** are compiled from the Brain with provenance. Each gap is reported with the agent capability it degrades. | `brainStrategy/businessModel.ts` |
| Semantic goal reasoning | Free-text goals become `{objective, targets{industries, places, size, named}, triggers, metric, horizon}` and are matched by **concept** (taxonomy, place hierarchy, trigger types), not by word. | `brainStrategy/concepts.ts`, `brainStrategy/goalModel.ts` |
| Agent-specific context | Context is task-scoped (`atlas.sourcing`, `lisa.monitoring`, `orion.brief`, `lyra.draft`), with per-task priority, a hard budget, provenance on every line and a deterministic id. LISA gets **goal-driven research intents** in place of the manufacturing-shaped templates. | `brainStrategy/agentContext.ts` |
| Commercial relevance | One explainable 0–100 relevance score built from goals served, declared triggers, freshness, approved learned preferences and personas found. Weights are **per workspace**, and an unknown is never a penalty. | `brainStrategy/commercialRelevance.ts` |
| Learning from decisions | Patterns across decisions become **approval-gated ranking proposals** in the existing `ProposalInput` shape. Each needs an evidence threshold and gets no-broadening checks. Out-of-scope patterns become questions for a person. | `brainStrategy/decisionLearning.ts` |

17 tests cover the modules (`tests/edge-functions/brainStrategy.test.ts`), using two deliberately non-manufacturing businesses (a logistics SaaS and a credit-union consultancy). Full edge suite: **11,188 passed, 0 failed**.

---

## 1. Where the Brain is today (evidence)

| # | Finding | Evidence |
|---|---|---|
| E1 | Goals reach agents only as `{text, source}`, from `profile.goals.*`, `founder.first_help_goal` and `goals`/`sales_priority` memory. | `companyBrainContextLoader.ts:321-330` |
| E2 | ORION's goal "links" are shared **content words**. The code itself says a link is not proof the company serves the goal. | `orionRecommendations.ts:100-130` (and header lines 10-12) |
| E3 | LISA counts a goal when **any ≥5-letter word** of it appears in the event text (+10). | `lisa/relevance.ts:138-139` |
| E4 | LISA expansion queries are manufacturing-shaped: industry → headline noun ("Manufacturing" → "manufacturer"), plant/facility classes. | `lisa/collectors.ts:54-86` |
| E5 | The canonical Brain **already holds** `triggers {declared, hiring, funding, technology, competitor, workflow_pain}`, `pain_points`, `jobs_to_watch`, positive and negative examples. LISA reads only `jobs_to_watch` and `triggers.hiring`, as role words. Nothing reads `triggers.declared` for planning. | `companyBrainCompiler.ts:49-57`, `getCompiledCompanyBrainForWorkspace.ts:52-58`, `lisa/pipeline.ts:142-150` |
| E6 | Agent views are **field subsets**: `atlasView`, `orionView` (raw goals), `lisaView` (`priorities = goals.map(text)`), `lyraView`. There is one generic memory block of ≤1,800 chars, in the same order for every agent. | `companyBrainAgentViews.ts:64-182`, `:183` |
| E7 | D2 opportunity weights are constants across every workspace: eligibility 35 / trigger 25 / alignment 20 / buyer 12 / product 8. | `commercial/opportunityScore.ts:23` |
| E8 | Decisions are memory of kind `decision`. Agents use only the negative ones, and only to hide **that record** again (`decidedAgainst` by scope_ref). Workspace-wide decisions are limited to five categories. | `brainMemoryModel.ts:54`, `:274-285`; `brainMemoryPayloads.ts:58-63` |
| E9 | Agents can only **propose** (kind fact/preference, source model_inference / agent_suggestion / provider_returned, rationale required). Agent-created items are served only once approved. | `brainMemoryModel.ts:48-51`, `:137`, `:182`, `:301-326` |
| E10 | Precedence: user explicit > Brain policy > Brain preference (ranks only) > history > defaults. A mission may narrow a hard Brain constraint, never widen it. | `missionContract/brain.ts:8-26`; `companyBrainEffectivePolicy.ts` header |
| E11 | The industry taxonomy already exists, with a contradiction-vs-insufficiency rule (same family → unknown, not mismatch). | `companyIcpFilter.ts:62-118` |

The deep audit (`docs/integration/AGENTORY_CURRENT_STATE_DEEP_AUDIT.md`, §5/§7/§10) lists the same gaps as M-6 (lexical goals/industries), M-8, H-1/H-3 (manufacturing templates), H-13 (fixed weights) and "decisions are refs only".

---

## 2. Invariants the strategic layer must keep

1. **One source of truth.** The layer reads `SharedBrainContext` (loader output). It never reads `company_brain.profile` directly and never writes the Brain.
2. **Ranks and explains, never gates.** Nothing in the layer filters, rejects or changes eligibility. D2 eligibility, Brain policy and mission policy stay the gates. In precedence terms everything here is a *Brain preference* (level 3) or weaker.
3. **No broadening.** A goal, learned pattern or relevance score cannot widen industries, geography, size or exclusions. A behavioural signal pointing outside the scope becomes a **question for a person** (`scope_questions`), never a proposal.
4. **Unknown ≠ negative.** Every relation is `within | outside | unknown`, and `outside` needs both sides recognised and disjoint. That mirrors the taxonomy rule in E11.
5. **Nothing invented.** Absent dimensions stay absent, not "any". A business that declared no triggers gets a gap, not defaults. A vague goal stays `objective: unknown, confidence: low`.
6. **Learning is approval-gated.** Learned items enter only through the existing proposal path (E9) and are served only after approval. Exclusions are never learned from behaviour.
7. **Deterministic and provenance-tagged.** The same Brain gives the same output. Every line and every point cites its Brain field or memory id.

---

## 3. Design by area

### 3.1 Dynamic business understanding — `businessModel.ts`

`businessUnderstanding(canonical, facts)` returns:
- `offer {summary, products, use_cases, differentiators}`: from `company_summary.value_prop/description/product_name`, `positioning.promise/proof_themes`, `normalized.positioning.{offer,use_cases,differentiators}`, and approved `products` facts.
- `buyers {industries, segments, personas, geography}`, `problems` (pain points), `watch_roles`, `anti_signals`.
- `buying_triggers[]`: each Brain trigger phrase **typed** to an event type (`concepts.triggerTypesIn`), with its source field and whether LISA collects that type today. Phrases with no recognisable type go to `untyped_triggers`; they are shown, not used.
- `gaps[]`: each missing section and *the capability it degrades* (e.g. "buying triggers → LISA watches generic categories, not the events that make YOUR customers buy").
- `level`: `none | partial | working`.

"Dynamic" means: the understanding is **recomputed from the current Brain on every load**, identified by (`context_id`, `strategy.version`). When a person approves a fact, corrects a trigger or approves a learned preference, every agent's understanding changes on its next run. No cache sits outside the loader's fingerprint.

The next step (P3 below) is to let LISA and ATLAS *propose* understanding updates: a trigger type that keeps preceding accepted accounts, or a product fact from the website reader. These go through the same proposal path.

### 3.2 Semantic goal reasoning — `concepts.ts` + `goalModel.ts`

`concepts.ts` provides the shared vocabulary:
- **Industries:** reuses `companyIcpFilter.industryFamilies` (no second taxonomy).
- **Places:** US states (with abbreviations after a comma: "Fort Scott, Kan."), US regions (Midwest, Northeast, South, West, Southeast, Pacific Northwest, New England), countries and groups (Nordics, DACH, Benelux, EU, Europe, North America, LATAM, APAC, Middle East), adjective aliases ("Nordic") and a small set of unambiguous cities. Relations: `geoRelation(place, target)`. A *larger* place ("United States" against target "Midwest") is `unknown`, not `within`.
- **Trigger types:** the six collected LISA categories plus declared extensions (acquisition, partnership, contract_win, regulatory, layoffs), which are recognised but flagged `collected: false`.
- **Objectives:** acquire_customers, enter_market, expand_accounts, monitor_competitors, build_pipeline_content, hire, unknown.

`parseGoal` produces `StrategicGoal {id, objective, targets{industries(with families), places, company_size, named_companies}, triggers, metric, horizon, confidence}`. For example: "Win 10 new logistics customers in the Midwest with 50-500 employees by Q2 2027" → acquire_customers, logistics family, `midwest`, 50–500, `{10, customer}`, deadline 2027-06-30, high.

**How goals are used (after wiring):**
- ORION `goalLinks` → `goals_served` from `commercialRelevance`, which cites the matched dimensions ("industry (logistics), place (midwest)"). It replaces "shares: manufacturing".
- LISA relevance's +10 "relates to your goal" → goal served by concept (an event in Columbus, OH now serves a Midwest goal; a Texas event does not).
- LISA planning → `lisaResearchIntents` (3.3).
- ORION briefs can state goal progress against `metric` and `horizon` ("188 days left").

**Limits:** recognition is deterministic patterns plus the taxonomy, not a model. It is precise on stated structure and silent otherwise. A model-assisted parser can come later behind the same `StrategicGoal` type. It would need separate approval, because it is a live LLM call, and its output must be confirmed by the user before it acts as a Brain preference.

### 3.3 Agent-specific context — `agentContext.ts`

`compileAgentContext(task, {goals, understanding, learned, maxChars})`:

| Task | Section priority | Default budget |
|---|---|---|
| `atlas.sourcing` | buyers → goals → learned → anti-signals → triggers → gaps | 1,200 |
| `lisa.monitoring` | triggers (prioritised) → goals → buyers → learned → anti → gaps | 1,200 |
| `orion.brief` | goals → offer → triggers → problems → buyers → learned → gaps | 1,800 |
| `lyra.draft` | offer → problems → buyers → goals → anti | 1,500 |

Every line carries `[source]`. The budget is filled greedily in priority order: an over-long line is skipped rather than ending the block, and the block states how many lines were omitted. `context_id = sctx1:<hash(text)>` records which strategic context a run saw, alongside the loader's `context_id` (B2.4).

This block is **appended** next to the existing COMPANY BRAIN and MEMORY blocks; it does not replace them. Existing views keep their contracts (`atlas-brain-v1` etc.).

`lisaResearchIntents(goals, understanding)` gives an ordered, bounded list (default 12) of `{trigger, place, industry, why, goal_id}`:
- each goal's own triggers first, soonest deadline first; then the business's declared triggers;
- places and industries come **only** from the goal, or else from the Brain. Never invented, never wider;
- only collectable trigger types are included;
- **empty when nothing is known**, so LISA keeps its current behaviour rather than guessing a vertical.

This is the vertical-neutral replacement for E4. A credit-union consultancy gets "leadership change × credit unions × United States". A logistics SaaS gets "expansion × Ohio × logistics".

### 3.4 Commercial relevance — `commercialRelevance.ts`

`commercialRelevance(subject, {goals, understanding, learned, weights})` → `{score 0-100, factors[], goals_served[], unknowns[]}`.

| Factor | Default | Rule |
|---|---|---|
| goal | 40 | The best-served acquisition-type goal × the fraction of its stated dimensions matched. A goal with any **refuted** dimension does not count. |
| trigger | 30 | The subject shows a trigger type that **this business declared**. |
| freshness | 10 | Only when a declared trigger fired; linear decay to 0 at 180 days. |
| learned | 10 | Approved `learned_ranking` items: prefer → full, deprioritize → 0, none → neutral half. |
| persona | 10 | A Brain persona was found at the subject. |

`resolveWeights(override)`: the per-workspace override (stored as a Brain preference, see §4) is normalised to 100. Negative, non-numeric or all-zero values fall back to the defaults.

**Relationship to D2.** D2's `opportunityScore` stays the authority for *eligibility-aware* opportunity: its eligibility component encodes the mandatory rules. Relevance answers a different question: "does this matter to *this* business's goals and buying triggers?" Convergence plan (P4):
- D2's `alignment` component (20) gets its alignment from `goals_served`;
- D2's `trigger` component weights declared triggers above generic ones;
- D2's weights become overridable through the same per-workspace preference, with eligibility's weight floor-locked so a workspace cannot down-weight its own mandatory rules.

### 3.5 Learning from user decisions — `decisionLearning.ts`

**Input:** `DecisionEvent {subject_kind, subject_ref, outcome accepted|rejected, reason_code, decided_at, decided_by, features{industry, location, employee_count, trigger, persona}}`. These are the features the person *saw* when deciding.

**Algorithm:**
1. Keep events in the window (120 days). Drop record-level reasons (duplicate, bad_data, wrong_contact, already_customer, already_contacted, test). Take the **latest decision per record**, so a changed mind counts once.
2. Aggregate per feature: industry family, the most specific place, size band, trigger type, persona family.
3. Thresholds: ≥4 agreeing decisions, ≥3 distinct records, ≥80% agreement. Otherwise the pattern is `held` with a reason.
4. A positive pattern **outside** the Brain's scope (an excluded or non-target family, a place outside the target geography, a size outside the limits) becomes a `scope_question` ("You accepted 5 hospitality records, which sit outside your Company Brain's target. Should hospitality become part of who you sell to?"). Never a proposal.
5. A pattern already stated in the Brain, or one whose `dedupe_key` a person rejected before, is held.
6. Otherwise emit a `LearnedProposal`: kind `preference`, category `learned_ranking`, scope workspace, source `agent_suggestion`, a rationale ending "This changes ordering only…", and up to 10 decision refs as evidence. It **passes the existing `proposalError` validator unchanged** (tested).

**What learning never does:** create exclusions, change policy, auto-apply, or learn from one record.

---

## 4. Data model (decision events: written as a held migration 2026-12-24; NOT applied to any hosted project)

The decision-event store below now exists as the **held** migration `supabase/migrations-held/20261224120000_brain_decision_events.sql`, with a rollback, applied only in the local contract lane (§5d). The sketch is kept as the original design; the held file is authoritative. Only the deploy owner applies it to Brain TEST, after review.

```sql
-- Decision events: append-only, workspace-scoped, RLS = workspace members read; writes only via a
-- SECURITY DEFINER function that re-checks membership (same pattern as company_brain_memory_write).
create table public.brain_decision_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  subject_kind text not null check (subject_kind in ('lead','account','signal','recommendation')),
  subject_ref text not null,
  outcome text not null check (outcome in ('accepted','rejected')),
  reason_code text,
  features jsonb not null default '{}'::jsonb,   -- snapshot of what the person saw
  decided_by uuid not null,
  decided_at timestamptz not null default now(),
  source_surface text not null                     -- 'orion_card' | 'atlas_review' | 'lisa_signal' | …
);
create index on public.brain_decision_events (workspace_id, decided_at desc);
```

- Learned proposals use the **existing** `company_brain_memory_proposals` table. The `learned_ranking` category must be allowed by `company_brain_memory_write` / the proposal function's category check (verify; the client regex already accepts it).
- Relevance weights are a Brain **preference** memory item: category `commercial_weights`, value_type `object`. No new table.
- The `learned_ranking` category: **verified**. The proposal function accepts it (its category regex only), and the contract lane approves one end to end (§5d).
- Retention: `brain_decision_events_prune(interval)`, service role only, default 365 days. It refuses anything under 130 days, because the learning window is 120. Scheduling it is part of the deploy. Nothing is aggregated: learned patterns already live on as reviewed proposals.

Alternative without a new table: derive events from existing `decision` memory items plus `assessment` rows. This is possible for rejections (E8), but acceptances are not recorded today. That is why a dedicated append-only table is recommended.

---

## 5. Coordination map: overlapping runtime files (NOT edited)

Wiring touches these shared runtime files. Each needs an owner assigned before anyone edits it.

| Step | File (current line) | Change | Risk |
|---|---|---|---|
| W1 ✅ | `companyBrainContextLoader.ts` | **Done (§5a).** `SharedBrainContext.strategy = {version, strategy_id, goals, understanding, learned}`, computed once per load. `context_id` deliberately unchanged. | Every agent loads through it. Additive field; failure degrades to an empty strategy. |
| W2 ✅ | `companyBrainAgentViews.ts`, `company-brain-memory/index.ts` (one response field) | **Done (§5b).** Views gain parsed goals, watch triggers and research intents; `strategicContextBlock`, `agentStrategyStamp`, `strategicInspection`; `brainStrategy/shadow.ts`. | View contracts (`atlas-brain-v1`), the memory block and the B2.4 stamp unchanged (tested). |
| W3 (shadow ✅) | `orionRecommendations.ts`, `orionEvidenceContext.ts`, `pilot-chat/index.ts` (one metadata field) | **Shadow done (§5c):** each card records `goal_shadow`; the turn stores `orion_goal_shadow`. **Switch pending:** `goalLinks` → concept `goals_served` after the shadow data is reviewed. | ORION card copy and tests; recommendation dashboard. |
| W4 (shadow ✅) | `lisa/relevance.ts`, `lisa/types.ts` | **Shadow done (§5c):** `Relevance.goal_shadow` stored with each signal. **Switch pending:** goal word match → concept match; declared-trigger bonus. | LISA scoring tests and urgency wording (c9de49a4). |
| W5 ✅ | `lisa/goalResearch.ts` (new), `brainStrategy/placePhrases.ts` (new), `lisa/collectors.ts`, `lisa/pipeline.ts` (`collectContext`), `concepts.ts` (`regionStates`) | **Done (§5i), behind `AGENTORY_LISA_GOAL_RESEARCH` (off by default):** goals choose the place and industry order that fill LISA's existing templates; a region is rotated one state per day. Same query count, categories, judging target and scope. | Live quality check needs Firecrawl spend approval. The offline replay matrix (PB2) is still open. |
| W6 ✅ | `orionRecommendations.ts`, `orionEvidenceContext.ts`, `pilot-chat` (metadata), `commercialRelevance.ts` (additive fields) | **Done (§5h), behind `AGENTORY_ORION_GOAL_ORDER` (off by default: record only):** inside ties (same ATLAS tier and stored fit) ORION orders by concept goals, declared triggers and approved learned preferences; the card names goals served by concept, with deadline and days left. D2, eligibility, exclusions, tiers and `orionRankedList.ts` unchanged. | Review the `orion_goal_order` records from TEST before switching on. W6b (D2 weights) stays with Account 2. |
| W7 ✅ | `company-brain-memory/index.ts` + `src/lib/companyBrain/memoryApi.ts` + ORION/LISA decision UIs | **Done (§5e):** `record_decision` action; features read server-side from the stored record. LISA signal verdicts and ORION "Good fit / Not a fit" record events. ATLAS: no human lead accept/reject screen exists yet (the `atlas_review` surface is ready for it). | UI and edge; held migration. |
| W8 ✅ | `company-brain-memory` `learning_run` + Company Brain page "Learning" tab | **Done (§5e):** preview (read) and submit (edit), capped at 3 per run and 5 per day. Patterns already waiting for review are skipped, and scope questions are shown. Scheduled runs are not added: a person starts each run. | Proposal volume: capped. |
| F1 ✅ | `brainStrategy/decisionLearning.ts`, `feedbackLexicon.ts`, `decisionEvents.ts`, `decisionActions.ts`, `brainMemoryRequest.ts`, `company-brain-memory`, ORION card feedback, Learning tab | **Done (§5f):** evidence-aware learning: optional reasons and notes; stated vs inferred suggestions; baseline, contrast and isolation tests; "which mattered?" questions; review flags on approved learned rankings. Held migration `20261225120000`. | LISA signal reason chips wait for the LISA UI owner. |
| W9 ✅ | `brainStrategy/promptBlock.ts` + `pilot-chat` (ORION converse + draft), `daily-brief`, `run-agent` (LYRA) | **Done (§5g), behind `AGENTORY_BRAIN_STRATEGY_PROMPT` (off by default):** the strategic block plus a fact rule, inside the task budget; stamp on the answer / brief. `specialistTurns.ts` and LISA make no model call; ATLAS keeps its frozen contract. | Quality not yet judged: needs an approved model check on TEST. |

Recently active on these files (git log): the product line (ORION D2 read model `219346f6`, LISA `c9de49a4`, recommendations `10e87a70`) and the discovery line (`faaba1d0` ATLAS hand-off, `88231173`). **Suggested split:** W1–W3 and W6 to whoever owns ORION/D2, W4–W5 to the LISA owner, W7–W8 to the Brain/memory owner. Do W1 first and alone, because every other step reads it.

---

## 5a. W1 as implemented (2026-12-24)

Owner: this session (assigned by the user). Files: `companyBrainContextLoader.ts` (additive), new `brainStrategy/strategy.ts`, `brainStrategy/goalModel.ts` (horizon anchoring), and tests in `tests/edge-functions/_shared/companyBrainStrategyLoader.test.ts`.

- **Shape.** `strategy: { version: "bstrat1", strategy_id, goals: StrategicGoal[], understanding: BusinessUnderstanding, learned: LearnedRanking[] }`. It is built from exactly what the context serves: the same `goals`, the canonical Brain compiled from the effective profile, servable facts and servable preferences. `ctx.goals`, `ctx.facts` and `ctx.preferences` keep their shapes and values.
- **Identity (a change from the plan's "fold into context_id").** `context_id` already identifies every input, and the strategy is a pure function of those inputs plus its parser version. Changing `context_id` would make every id already stored beside signals and drafts incomparable. So the strategy is identified by (`context_id`, `strategy.version`), and `strategy_id` is a letters-only hash of both.
- **Deadlines anchored to writing time.** "By March" or "in 90 days" resolves against when the goal was written: the last revision that changed `goals`/`founder`, or the memory item's `updated_at`. It does not resolve against the load time, so the deadline is stable across loads. `horizon.anchor` says `written` or `load_time` (writing time unknown, so approximate).
- **Learned preferences.** Only servable (approved) workspace-scoped `learned_ranking` preferences with a valid `{feature, key, direction prefer|deprioritize}` value are included. Anything else is skipped.
- **Failure.** Any error while building degrades to `emptyStrategy()` plus a `strategy_unavailable` warning. A load never fails because of the strategy.
- **Verified.** 6 new loader tests. All loader-consuming functions type-check (company-brain-memory, run-agent, run-monitoring-scan, run-radar-scan, pilot-chat, lisa-monitor, daily-brief, lead-pipeline, workforce-dashboard). The 7 loader DB-contract files (79 tests) pass on local PG17. Full edge suite in the commit message.
- **Not done (W2+).** No view, prompt or score reads `strategy`. Agent behaviour is unchanged.

## 5b. W2 as implemented (2026-12-24, shadow mode)

Owner: this session. Nothing an agent already receives changes. The tests check that the memory block for all four agents is byte-identical with and without `strategy`, and that the B2.4 stamp keeps its exact keys.

- **Views (additive).** `orionView` gains `strategic_goals` and `strategy_id`. `lisaView` gains `strategic_goals`, `watch_triggers` (collectable declared triggers), `research_intents` and `strategy_id`. `goals`, `priorities` and every other field are unchanged. `atlasView` (the `atlas-brain-v1` contract) and `lyraView` are untouched.
- **Blocks.** `strategicContextBlock(ctx, task)` gives the per-task strategic block. When there is no Brain it returns a fixed "none" line. It is **not appended to any prompt**; that is W9.
- **Stamps.** `agentStrategyStamp(ctx, task)` → `{strategy_id, strategy_version, strategic_context_id, goals_parsed, understanding_level}`. It is separate from `AgentBrainStamp`, which is a stored, tested contract and is not changed.
- **Inspector (the visible shadow surface).** The `company-brain-memory` `context` action returns one new field, `strategic`, from `strategicInspection`: the four agents' strategic blocks, the parsed goals with deadlines and anchors, the understanding level and gaps, the learned count and the research intents. This is display only. The frontend type ignores unknown keys, and no UI renders it yet.
- **Shadow comparison.** `brainStrategy/shadow.ts`: `shadowGoalMatch(goals, strategy, subject, companyText)` runs ORION's current `goalLinks` and the concept match side by side, per goal (`both | lexical_only | concept_only | neither`). `summarizeShadow` aggregates a run. On the test fixtures, Fort Scott, Kan. is `concept_only` for a Midwest goal; a Texas logistics company is `lexical_only`, since it shares the word "logistics" but the place is outside the goal; Columbus, OH is `both`.
- **Robustness.** `strategyOf(ctx)` serves an empty strategy for any context built without one (old fixtures, fakes), so the views never throw.
- **Not done, on purpose.** Recording `shadowGoalMatch` on real runs needs a call in ORION's recommendation path (W3, `orionRecommendations.ts` / `executiveBriefContext.ts`) and LISA's relevance path (W4). Appending blocks to prompts is W9. Each needs its owner.

## 5c. W3 + W4 as implemented (2026-12-24, shadow mode: record only)

Owner: this session. ORION and LISA **record** both goal-matching methods beside their unchanged output. Tests check that ORION's cards (minus the new field), the prompt fact, the rendered text and the stored panel view are byte-identical with and without the shadow. They also check that LISA's score, band, reasons and why_it_matters are identical with the flag on and off.

- **ORION (W3).** `buildRecommendations` takes `strategy` and `leadFacts` (stored D2 `industry`/`employee_count`) and adds `goal_shadow` to each card through `orionGoalShadow`. Subject facts come from D2 when stored, otherwise from the card text; the place from the text; the trigger type from the trigger summary. `orionEvidenceContext.ts` passes them in. pilot-chat stores one message-metadata entry, `orion_goal_shadow` (`orionGoalShadowMeta`): version, strategy_id, a summary (`both / lexical_only / concept_only / neither / agreement`) and per-card rows, capped at 50 cards. Cards render named fields only, so the shadow never reaches a prompt, the panel or the reply.
- **LISA (W4).** `evaluateRelevance` adds `goal_shadow` to non-excluded verdicts when a Brain with goals exists (`lisaGoalShadow`). The word rule is LISA's own, verbatim (`lisaLexicalGoalWords`: any goal word of 5+ letters in the event text). The event category is the trigger type. The record is stored with the signal's `relevance` JSON. The database places no constraints on it, and the DB-contract persistence tests pass.
- **Stored shape.** `gshadow1` rows hold a letters-only `goal_ref` (`gref-…`), the verdict, the shared words (≤8) and the matched dimensions. They **never hold the goal text** (the strategy has it). It is contact-safe (tested with `containsContactData`).
- **Kill switch.** `AGENTORY_BRAIN_SHADOW=false` stops recording on both surfaces. It is on by default. Recording costs no queries and no provider or model calls.
- **Type fix.** `SharedBrainContext.strategy` is now **optional**. The loader always sets it, and `strategyOf()` reads it. The required field from W1 had broken type-checking of a hand-built context in `companyBrainSharedIntelligence.test.ts`. CI type-checks only entry points, so CI was not affected.
- **Reviewing the data (next).** On Brain TEST after deploy:
  - ORION turns: read `metadata.orion_goal_shadow.summary` on assistant messages;
  - LISA signals: read `relevance->goal_shadow` on signal rows.

  Look at `lexical_only` rows (the word rule over-claims) and `concept_only` rows (it misses) before the switch (P2).

## 5d. P5 foundation as built (2026-12-24: held migration + unwired module)

Owner: this session. Not wired: no edge function imports `brainStrategy/decisionEvents.ts`, and the migration is held.

- **Held migration `20261224120000_brain_decision_events.sql`** (rollback in `rollback/`).
  - `brain_decision_events` is append-only. Members read their own workspace (RLS). Nobody updates or deletes rows, and clients have no write grant.
  - `brain_decision_record(ws, actor, session, payload, idempotency_key)` is service role only. It re-checks the live session, membership and role ('edit' = owner/admin/editor) in the writing transaction. A viewer's decision is refused, so it never teaches the Brain.
  - The writer is idempotent per (workspace, key): a retried call replays and records once.
  - `features` is an allow-list: industry, location, employee_count, trigger (closed list) and persona. Unknown keys and wrong types are dropped, text is capped at 120 characters, and the whole object at 2 KB. Contact details cannot be stored.
  - `brain_decision_events_prune(interval)` keeps at least 130 days.
  - Re-applying the migration is safe (checked twice). Rollback drops only these three objects, and learned proposals stay.
- **`brainStrategy/decisionEvents.ts`:**
  - `recordDecision` and `readDecisionEvents` (120-day window, at most 2,000 rows).
  - `brainScopeOf(ctx)`: targets, profile disqualifiers plus approved exclusions, size and personas.
  - `learningPass`: `learnFromDecisions` plus the client-side proposal validator. It skips patterns that are already approved and served. It writes nothing.
  - `rejectedLearnedKeys` and `submitLearned` (agent `orion`, into the existing proposal queue).
- **Contract lane (local PG17, 7 tests, `tests/db-contract/brainDecisionEvents.contract.test.ts`):**
  - Authorization: owner and editor allowed; viewer, non-member and dead session refused.
  - Clients cannot insert, update, delete or call the writer, and RLS isolates workspaces.
  - Idempotency, malformed input, the feature allow-list and retention.
  - **End to end:** five rejections → a `learned_ranking` *deprioritize* proposal → a person approves → the loader serves it in `strategy.learned`. No exclusion is created, and it is not proposed again.
  - A person's rejection of a proposal is final, both in `learningPass` and in the database (`previously_rejected`), and it does not affect another workspace.

  The bootstrap now loads the file after B2.3. The other Brain contract files still pass.
- **Remaining for P5 (not this session's files):**
  - W7: an edge action, e.g. `company-brain-memory` `record_decision`, plus the decision buttons in the ORION, ATLAS and LISA UIs.
  - W8: the trigger for the learning pass, with a per-run and per-day proposal cap, and scope questions on the Company Brain page.
  - The deploy owner applies the migration to Brain TEST and schedules the prune.

## 5e. W7 + W8 as wired (2026-12-24)

Owner: this session. It works only where the held migration is applied. Without it, both actions answer **503 `decisions_unavailable`**, and the UI says learning is not enabled; nothing else changes.

- **`record_decision` (edit role, live session).**
  - The request names a record: a lead, account or signal by uuid, or an ORION recommendation by company domain. It also gives a verdict, a surface and an idempotency key. **A request that supplies features is refused.**
  - The server reads the features from the stored rows of **this workspace** (`brainStrategy/decisionSubject.ts`): the account's industry, location and employee count, the trigger type from the signal's category, and the persona from the contact's title. It selects only those columns, never email, phone or LinkedIn.
  - Unknown stays unknown: a range like "51-200" is not given a size.
  - A record in another workspace, or a domain with no stored account, is a 404 and nothing is written. The SQL writer then re-checks session, membership and role in its own transaction.
- **`learning_run`.**
  - `preview` (read role) shows what the decisions suggest and writes nothing.
  - `submit` (edit role, re-checked by the handler) queues proposals, strongest evidence first, at most **3 per run and 5 per workspace per 24 hours**. The rest is deferred, not dropped. Patterns already waiting for review are skipped, so they never take a run's slots (a bug the contract test caught and the fix covers).
  - Out-of-scope patterns come back as **questions**, never proposals.
  - The flows live in `brainStrategy/decisionActions.ts`, so the DB-contract lane runs exactly what the edge function runs.
- **UI.**
  - LISA signal review: *ignored* records a rejection; *saved* or *actioned* records an acceptance. *new* and *reviewed* record nothing, and neither do bulk changes, since clearing an inbox is not a verdict on each signal.
  - ORION cards: a "Teach the Brain: Good fit / Not a fit" row, only for real (non-synthetic) companies with a domain and only for editors. It is a separate `OrionCardFeedback` component passed into the panel by the chat, so the panel stays display-only (pinned by its render test).
  - Company Brain page: a new **Learning** tab with *Check what we've learned*, *Send for review* (editors) and *Questions for your team*.
  - Learned proposals read as "Rank X higher/lower (ordering only; nobody is added or removed)".
- **Tests.**
  - Edge: 6 tests for parsing, server-side features, workspace scoping, no contact columns and caps.
  - Frontend: 3 Deno tests and 1 render test.
  - Contract lane: 2 more tests (9 in the file):
    - the action reads features from storage; another workspace, an unknown domain and a viewer write nothing;
    - preview writes nothing; submit gives 3, then 2, then 0; everything waits as `pending`; nothing is served before approval.
- **Still open.**
  - The deploy owner applies the held migration to Brain TEST and schedules `brain_decision_events_prune`.
  - Deploy `company-brain-memory` and the frontend.
  - An ATLAS lead-review screen, when one exists, should call `recordDecisionEvent` with `atlas_review`.

## 5f. F1 evidence-aware feedback as built (2026-12-25)

Design: `STRATEGIC_INTELLIGENCE_W5_W6_W9_AND_FEEDBACK_REASONING.md` §5. Nothing is deployed or applied; the held migration runs only in the local contract lane.

- **Why.** Before F1, every feature of a decision was counted on its own. Five rejected Software / Austin / 40-employee companies produced "rank software lower" AND "rank Texas lower" (the old contract test asserted exactly that). A count is not a reason.
- **Held migration `20261225120000_brain_decision_feedback.sql`.** Optional reasons (closed list, at most 4, each must fit the decision's outcome) and a note (≤ 280 characters, no contact data). Append-only; the latest feedback per decision is what learning reads. Written only by `brain_decision_feedback_record` (service role; re-checks session, membership and the `edit` role). Same-workspace composite foreign key; removed with its decision.
- **Learning (`decisionLearning.ts`).**
  - *Stated:* a reason is evidence about that one feature (`too_small` → that record's size band). It needs at least 3 decisions about at least 2 records, and is held when the team's other decisions on that feature disagree. Confidence is high only with 2+ deciders or 5+ decisions.
  - *Explained decisions never count for other features.* Reasons about no ranking feature (`poor_product_fit`, `not_now`, `no_trigger`, `stale_trigger`, `other`) explain the decision and teach nothing about industry, place or size.
  - *Inferred*, from unexplained decisions only: the W8 thresholds plus lift ≥ 1.5 over the team's usual rate, at least 2 opposite-outcome decisions for contrast, and **isolation** when features travel together (A holds where B is known to be absent, and B does not hold where A is absent). Inferred confidence is never high, and the rationale lists what was ruled out.
  - *Questions:* features that cannot be told apart become one "which mattered?" question. The answer is recorded as stated feedback on exactly those decisions (found again by the server, never sent by the browser).
  - *Suppression:* an inference the team's stated reasons contradict is not proposed.
  - *Review:* approved learned rankings are flagged when at least 4 newer decisions agree with them less than 60% of the time, and after 90 days. Only a person retracts them.
  - *Disclosure:* every rationale says it rests only on records Agentory showed, and when one person made all the decisions.
  - Learned items carry `basis: stated | inferred` in the value; `strategy.learned` exposes it so agents and W9 can say "you told us" rather than "we guessed".
- **Words (`feedbackLexicon.ts`, no model).** A note only SUGGESTS chips; unconfirmed text is never a reason. Statements about the Brain ("we never sell to hospitals", "our target is 50-500 employees") are offered as a pre-filled Company Brain change. Saving it is the normal memory write with its conflict confirmation, the only route from words to an exclusion.
- **API (`company-brain-memory`).** `record_decision` accepts optional `reasons` and `note` (the decision stands even if feedback fails) and returns suggestions. New `decision_feedback` (edit): reasons/note on one decision, or `{question_key, choices}`. `learning_run` returns basis per suggestion, questions (without decision ids), reviews and an evidence summary.
- **UI.** ORION card: optional "Why?" chips, a note, "Did you mean…?" suggestions, and "Add to Company Brain" for corrections. Learning tab: "You told us" / "We noticed" badges, an evidence line, "Which mattered?" questions with multi-select answers, and review flags.
- **Not done, on purpose.** LISA signal reason chips: `useSignalReviews` already records the verdict, but the chip row belongs in the signal card (LISA UI owner). No model-assisted parsing (spend approval needed). No scheduled learning runs.
- **Tests.** Pure: 9 F1 learning/lexicon tests (cluster → question; stated reason → that feature only; product fit / timing teach nothing; high baseline; isolation; suppression; reason mapping; review flags; lexicon). Parser: 2. Frontend: 3 (chip list mirrors the server's list). Contract (PG17 + PostgREST): 4 new (feedback authorization and scoping; append-only, replay, latest-wins, retention cascade; question end to end; notes never counted), and the 3 W7/W8 learning tests now use stated reasons.

## 5g. W9 strategic context in prompts as built (2026-12-25)

- **Switch.** `AGENTORY_BRAIN_STRATEGY_PROMPT=true` turns it on (`true`, `1` or `on`). With the switch off, every prompt is byte-for-byte what it was, and a test pins this.
- **Block (`brainStrategy/promptBlock.ts`).** `strategicContextBlock` (W2) for the task, then one fixed rule: use it to explain and order; it never changes who is eligible, excluded or included; quote goals, deadlines and days left exactly; never invent a goal, deadline, target or progress; learned lines say whether the team told us or Agentory noticed.
  - A Brain with nothing strategic gets one fixed line ("…Do not assume any."). No Brain gets nothing.
  - Size guard: at most the task budget (ORION 1,800, LYRA 1,500 characters) plus the rule line.
  - Learned lines no longer carry memory ids, and they show F1's basis.
  - Only what the loader serves reaches it: approved memory and the profile. Pending proposals, shadow records and decision events never do.
- **Where.**
  - `pilot-chat`: the two ORION ANSWER prompts only (`converseSystemPrompt`, `orionDraftSystemPrompt`), as `orionAnswerContext`. Understanding/routing, LISA and ATLAS planning prompts keep `workspaceContextBlock` unchanged, and `contractBrainInput` (the frozen ATLAS contract) is untouched. The stamp goes in message metadata as `brain_strategy_prompt`.
  - `daily-brief`: added inside `brainBlock`, which `modelFacts` turns into FACTS, so the existing wording checker holds the model to it. The stamp is stored on the brief (`brain_strategy_prompt`); the B2.4 `brain` stamp line is unchanged.
  - `run-agent` (LYRA): appended to the memory block, so the existing content gate (`contentGate && useBrain`) still decides whether any Brain text is used. The stamp is logged; storing it with the draft needs `memoryWriter.ts` (shared) and is left for its owner.
- **Not done, on purpose.** No live model check (spend approval needed): turn the switch on only after one approved TEST comparison. ATLAS strategy hints stay data-only work with Account 2 (W9-ATLAS).
- **Tests.** `tests/edge-functions/_shared/brainStrategyPrompt.test.ts` (8): the switch, block content and fact rule, learned basis without ids, pending proposals never present, size guard on an overfull Brain, empty and missing Brains, and source-level wiring (ORION answers only; understanding, LISA and ATLAS unchanged; the brief uses facts; LYRA rides the content gate; LISA/ATLAS never import the block).

## 5h. W6 goal-aware ORION order as built (2026-12-25)

- **What moves.** Only rows the ranked-list contract already calls a tie: the same ATLAS verification tier and the same stored fit. Inside a tie, ORION orders by `commercialRelevance` (W2): concept goals served, the buying triggers the business declared, and approved learned preferences. A company never crosses a tier or a different stored fit, and none is added or dropped. Equal relevance keeps today's order.
- **Unknown is not a negative.** A company whose place is unknown still earns the segment it matches. It ranks above one whose place rules the goal out, and below one that matches both.
- **Switch.** `AGENTORY_ORION_GOAL_ORDER=true` applies the order and the concept wording. Off (the default), the order, card text, prompt fact and panel are byte-for-byte unchanged, and a test checks this. When the W3 shadow switch is on, message metadata records `orion_goal_order` (`applied: false`): which positions would move, as numbers and scores only, with no names, at most 50 rows.
- **Card text when on.** "serves your goal "…" (matches industry (Logistics), place (midwest); due 2027-03-31, 97 days left)", plus "not known: …" for undecided dimensions, or "serves no stated Company Brain goal…". Learned lines read "ranked higher by your approved preference "texas" (the team told us)". The word-link rule in ORION's prompt fact is replaced by a concept rule plus "ranking only, never eligibility".
- **Where.** `applyGoalOrder` runs in `orionEvidenceContext.ts` after the table and cards are built, so the ranked-list contract, `checkRankedList`, the cards and the panel all see one order. `orionRankedList.ts`, `orionAssessmentReadModel.ts` and D2 (`commercial/*`) are not touched.
- **Not done, on purpose.** Turning it on needs the W3/W6 records from Brain TEST to be reviewed first (deploy gate). Per-workspace D2 weights (W6b) need Account 2.
- **Tests.** `tests/edge-functions/_shared/orionGoalOrder.test.ts` (9): the switch; off is byte-identical; on reorders only inside the tie and passes `checkRankedList` (a cross-fit swap still fails); concept text with the deadline and no shared-word claims; unknown vs refuted vs matched; learned preferences with their basis; exclusions stay not recommendable; a bounded, name-free record (none without a strategy); source wiring and untouched D2 files. The W3 shadow test now also removes `strategic_fit` before comparing.

## 5i. W5 goal-driven LISA research as built (2026-12-25)

**Owner decision (2026-12-25): W5 stays disabled; W5b not started.** The integration line's `lisa-research-1` (`bb383383`) plans searches at draft time and bypasses this path for new plans. Reconciliation: `docs/integration/LISA_RESEARCH_W5_RECONCILIATION_2026-12-25.md`.

- **What changes.** The words that fill LISA's existing query templates. `goalSearchFocus` takes the first research intent (`lisaResearchIntents`: goals by deadline, then declared triggers) whose trigger is a category the watch already runs. That intent decides:
  - **place**: a search phrase that replaces the first geography in query text. A US region is rotated one state per UTC day (`placePhrases.ts`), so a "Midwest" goal reaches all 12 states over 12 days without adding a query;
  - **industry**: one of the industries LISA already searches, moved first.
- **What never changes.**
  - The number of queries. Tests compare it across category sets, roles, small targets, facility scope, the user's search cap and 12 rotation days, and against a real pass.
  - Which categories run, and the job-search keywords and result bound.
  - `targetFor` (what a signal is judged against), so acceptance is exactly as today.
  - The pre-approval estimate in `monitoringPlan.ts` and the plan text (`monitoringPlanView.ts`).
- **Precedence and scope.** The user's plan wins: named geographies or industries are never replaced. A goal place outside the Brain's geography is never searched; it is a scope question. A goal segment the Brain does not search is never added. Company watches, missing Brains and Brains without goals or triggers are untouched.
- **Switch.** `AGENTORY_LISA_GOAL_RESEARCH=true` (`true`, `1` or `on`), read once in `collectContext`, the one composition point. Off = today's plan exactly. When on, each planned query carries `focus: { goal_id, why }` so the inspector and the W4 shadow review can see why those words were chosen.
- **Not done, on purpose.** Live Firecrawl comparison: Firecrawl spend stays $0 until approved. The offline acceptance matrix (PB2) still has to measure the share of collected signals inside goal places and segments; recorded fixtures answer per query, so a meaningful replay needs recorded responses for both plans.
- **Tests.** `tests/edge-functions/_shared/lisa/lisaGoalResearch.test.ts` (9).

## 6. Phased roadmap

| Phase | Scope | Gate to start | Deploy |
|---|---|---|---|
| **P0 (this change)** | Pure modules + tests + this document. | — | none |
| P1 | W1 ✅ + W2 ✅: compute `strategy` in the loader (done); views/blocks/inspector/shadow helpers (done); append the strategic block to ORION and LISA prompts only. Shadow-log `goals_served` beside the existing `goalLinks` (no behaviour change). | Owners assigned for W1/W2 | Codex → Brain TEST |
| P2 | W3 + W4: shadow recording done ✅; next, ORION and LISA switch to concept goal matching. | Shadow data from TEST reviewed (§5c) | Codex → TEST |
| P3 | W5: goal-driven LISA research intents behind a flag, templates as fallback. Offline acceptance matrix with replay rows first. | Paid-call approval, query budget | TEST, flag off by default |
| P4 | W6: D2 alignment from goals; per-workspace weights (eligibility floor-locked). | D2 owner sign-off | TEST |
| P5 | W7 + W8 + §4 migration: decision events → learned proposals and scope questions. **Built (§5d, §5e):** held migration, server actions, LISA/ORION decision capture, Learning tab. | Held migration reviewed and applied to TEST by the deploy owner; deploy `company-brain-memory` + frontend | TEST |

Each phase has rollback. P1–P2 are additive fields and fallbacks; P3 is flagged; P5 proposals are inert until approved.

---

## 7. Tests

**Done:** `tests/edge-functions/brainStrategy.test.ts`, 17 tests:
- **Concepts:** place hierarchy ("Fort Scott, Kan." ⊂ Midwest; US ⊄ Midwest = unknown; D.C. is not Washington state); taxonomy reuse; trigger types and objectives.
- **Goals:** full parse; nothing invented for a vague goal; deduplication; relative horizons; named companies.
- **Business:** typed triggers with provenance and collected status; untyped phrases kept separately; empty Brain → gaps only.
- **Learning:**
  - a valid proposal (passes `proposalError`), never an exclusion;
  - threshold, mixed, record-reason, same-record and window cases;
  - scope questions instead of broadening;
  - already-stated and previously-rejected patterns.
- **Relevance:** goal + trigger drive the score; refuted goals don't count; unknown is no penalty; learned preferences stay bounded; weight normalisation and fallback.
- **Context:** task priority, provenance, hard budget, deterministic id.
- **Research intents:** goal-driven, never wider than the Brain, uncollected types excluded, empty when nothing is known.

**Needed at wiring:**
- loader shape plus `context_id` change on a goal edit (W1);
- ORION card copy snapshots (W3);
- LISA query budget per run unchanged or lower (W5);
- D2 contract tests with the eligibility floor (W6);
- DB-contract tests for `brain_decision_events` RLS and the write function on local PG17 (W7);
- proposal cap per run (W8).

---

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Pattern-based recognition misses phrasing ("going after mid-size freight firms in the heartland") | It returns `unknown`/low confidence and falls back to today's text behaviour. A model parser can come later behind the same type, with separate approval. |
| Concept matching creates false positives (city-name collisions) | The city list is short and unambiguous. State abbreviations count only after a comma. Unknown is the default. |
| Learned preferences entrench bias (a person rejects a whole segment on a bad week) | 4+/3+/80% thresholds, a 120-day window, latest-per-record, approval required, and ranking only, never exclusion. A rejected proposal is never re-proposed. |
| Broadening through the back door | `scope_questions` are never proposals; relevance never filters; precedence is unchanged (E10). |
| LISA paid query growth (W5) | Intents are bounded (12), with a fallback to the current templates. Offline replay acceptance runs before any paid call; spend stays $0 until approved. |
| Two relevance numbers confuse users (D2 opportunity vs relevance) | P4 converges them: relevance feeds D2's alignment and trigger components, and the UI shows one opportunity score with its factors. |
| Prompt budget pressure | Hard per-task budgets with greedy fill and an "omitted" note; the existing blocks are untouched. |

---

## 9. Files in this change

- `supabase/functions/_shared/brainStrategy/concepts.ts`: places, industries (reused), trigger types, objectives
- `supabase/functions/_shared/brainStrategy/goalModel.ts`: `StrategicGoal`, `parseGoal(s)`, `daysLeft`
- `supabase/functions/_shared/brainStrategy/businessModel.ts`: `businessUnderstanding`, `triggerPriorities`
- `supabase/functions/_shared/brainStrategy/decisionLearning.ts`: `learnFromDecisions`, thresholds
- `supabase/functions/_shared/brainStrategy/commercialRelevance.ts`: `commercialRelevance`, `resolveWeights`
- `supabase/functions/_shared/brainStrategy/agentContext.ts`: `compileAgentContext`, `lisaResearchIntents`
- `tests/edge-functions/brainStrategy.test.ts`
- `docs/plans/company-brain/STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` (this file)

No existing file was modified. No runtime entry point imports `brainStrategy/`.
