# Company Brain Strategic Intelligence: handoff to Codex (W1–W9, F1)

**Date:** 2026-12-25
**For:** Codex, building one consolidated Brain TEST release from both accounts' work.
**Target:** Brain TEST `jekgwafobrzamoupehnn` only. Never production `ohsdatpvfdjdemstoiuj`.

**Status: documentation only.**
- Nothing in this document has been deployed, applied, enabled or paid for.
- Every step marked **[approval]** needs the owner's explicit go-ahead at the time it is run.
- Model and Firecrawl spend for this work has been $0 so far.

---

## 1. References

| What | Value |
|---|---|
| Repository | `kathmanducreatives-code/aiworforce-platfrom` |
| Strategic-intelligence branch | `claude/agentory-audit-roadmap-64uq8n` |
| Handoff commit | **`eea7209f`**. Everything below is in this commit. The handoff document itself is committed on top of it. |
| Unified integration branch | `claude/agentory-intelligence-integration`, head **`08e21c2f`** (2026-12-24) |
| Merge base with integration | `51bd6d51` (last integration merge into this line: `40d567b2`) |
| Integration commits not yet in this branch | `bb383383` LISA adaptive research (`lisa-research-1`) · `b0845d25` ATLAS broad qualification · `ab043e29` ORION reads ATLAS verification · `08e21c2f` **Priority 4 scalable discovery (Account 2)** |
| Currently on Brain TEST | Candidate `08d81031`: lisa-monitor v31, lead-pipeline v26, pilot-chat v40. Other functions are older (see §5). Source: `docs/integration/HOSTED_OFFLINE_ACCEPTANCE_PLAN_2026-12-24.md` §10–§12. Re-check before deploying. |

**Commits in this handoff** (in order; merges of the integration branch omitted):

| Commit | Package |
|---|---|
| `a69b70d1` | Architecture plan and pure reference modules (`brainStrategy/*`: concepts, goal model, business model, agent context, commercial relevance, decision learning). Not wired. |
| `1df2de27` | **W1**: the shared loader attaches the strategic layer to every Brain context |
| `b40e6ba3` | **W2**: agent views, strategic blocks, strategy stamps, inspector, shadow comparison (shadow mode) |
| `6dfc0801` | **W3 + W4**: ORION cards and LISA relevance record word vs concept goal matching (shadow, record only) |
| `25e0737a` | **P5 foundation**: held decision-events migration, learning module, contract tests |
| `f70d7a27` | **W7 + W8**: record people's decisions; learn ranking suggestions from them (approval-gated) |
| `0335d8c8` | Docs: W5/W6/W9 review and feedback design |
| `741ee18a` | **F1**: evidence-aware learning (stated vs inferred reasons, questions, review), second held migration |
| `575ece36` | **W9**: strategic context in ORION and LYRA answer prompts (switch, off) |
| `0cfc2382` | **W6**: goal-aware ORION order inside ties (switch, off; record only) |
| `eea7209f` | **W5**: goal-driven LISA research words (switch, off; same query count) |

Design and as-built notes: `docs/plans/company-brain/STRATEGIC_INTELLIGENCE_ARCHITECTURE.md` §5a–§5i, and `docs/plans/company-brain/STRATEGIC_INTELLIGENCE_W5_W6_W9_AND_FEEDBACK_REASONING.md`.

---

## 2. Integrating with the unified branch

### 2.1 Trial merge (done in a scratch worktree, not pushed)

Merging `origin/claude/agentory-intelligence-integration` (`08e21c2f`) into `eea7209f` gives **one textual conflict**, in `supabase/functions/_shared/lisa/collectors.ts` inside `planQueries`.
- The integration line introduced a `windowFor(c)` helper.
- W5 added an optional `focus` field to the same `out.push`.

Resolution (keep both):

```ts
      out.push({ category: c.category, query, window_days: windowFor(c),
        // W5: why these words (only when a goal chose them; market watches only).
        ...(ctx.focus && subject.kind === "market" ? { focus: { goal_id: ctx.focus.goal_id, why: ctx.focus.why } } : {}) });
```

`lisa/types.ts` and `pilot-chat/index.ts` change on both lines and merge automatically.

**Merged tree, offline, $0:**

| Check | Result |
|---|---|
| Edge suite | **11,292 passed, 0 failed** |
| Deno frontend | 945 passed |
| Node render tests | 16 passed |
| `deno check` (9 functions) | all OK: company-brain-memory, pilot-chat, lisa-monitor, run-monitoring-scan, run-radar-scan, daily-brief, run-agent, lead-pipeline, agent-collaboration |
| App `tsc` | 23 errors (the unchanged baseline in `src/lib/scrapers`) |

The four integration commits add **no migrations and no `src/` changes**.

### 2.2 How the two lines interact

1. **LISA (W5 vs `bb383383`).**
   - From `bb383383`, LISA plans drafted in chat store a research plan (`target.scope.research`, `lisa-research-1`). `planQueries` executes those stored queries and returns early.
   - **So in the merged tree W5 only affects watches without a stored research plan** (legacy plans and Brain-only ICP watches).
   - **Owner decision (2026-12-25): W5 stays disabled and W5b is not started.** Keep `AGENTORY_LISA_GOAL_RESEARCH` unset on TEST.
   - The full overlap analysis, a side-by-side comparison and the reconciliation steps are in `docs/integration/LISA_RESEARCH_W5_RECONCILIATION_2026-12-25.md`.
   - Follow-up (W5b, needs an owner decision because `researchPlan.ts` is the integration line's file): feed `lisaResearchIntents` (goal places, segments, deadlines) into `researchPlan.ts` as one more objective source, as `ab043e29`'s notes suggest.
2. **ORION (W6 vs `b0845d25` / `ab043e29`).**
   - D2 now reads ATLAS-verified companies as eligible on proven evidence, so W3/W6 records on TEST will show more eligible companies with no stored trigger.
   - W6 only reorders ties of ATLAS tier and stored fit, so this changes how many ties there are, not the rule.
3. **F1 vs the new exclusion rules (`b0845d25`).**
   - Learning reads only **people's** decisions: ORION card verdicts and LISA signal reviews.
   - No ATLAS verification verdict is recorded as a decision, because the `atlas_review` surface exists but nothing calls it.
   - If an ATLAS review screen later records decisions, a verification rejection should count as the company's own evidence, not a label.
4. **Priority 4: scalable discovery is Account 2's work and is not duplicated here.**
   - This branch does not touch `leadPipeline/discoveryWalk.ts`, `multiProvider.ts`, `service.ts`, `strategy.ts`, `LEAD_PIPELINE_DISCOVERY_WALKS`, `alreadyInWorkspace` or the walk state.
   - `lead-pipeline` appears in §5 only because its import graph includes the W1 loader. **One deploy of `lead-pipeline` from the merged tree carries both accounts' changes.**

---

## 3. Capabilities delivered

**Invariants that hold throughout:**
- The strategic layer ranks and explains; it never gates.
- It never broadens scope: out-of-scope patterns become questions.
- Unknown is never a negative.
- Learning is approval-gated and produces `learned_ranking` preferences, never exclusions.
- Precedence: user explicit > policy > preference > history > defaults.
- The `AgentBrainStamp` (B2.4) and ATLAS Brain contract (`atlas-brain-v1`) are unchanged.

| Package | Capability | Live effect with every switch at its default |
|---|---|---|
| Reference modules | **Concepts** (industry families, place hierarchy, trigger types, objectives); **goal model** (objective, targets, triggers, metric, horizon with deadline anchoring); **business understanding**; **agent context** (per-agent blocks within budgets); **commercial relevance** (0–100 with each point explained, unknowns listed); **decision learning** | None by themselves |
| **W1** | `SharedBrainContext.strategy = { version "bstrat1", strategy_id, goals, understanding, learned }`, built once per load from what the context already serves. `context_id` unchanged. Deadlines anchored to when the goal was written. On any error, an empty strategy plus a warning; a load never fails. | Additive field only |
| **W2** | Views gain parsed goals, watch triggers and research intents. `strategicContextBlock`, `agentStrategyStamp`, the inspector (`company-brain-memory` `context` returns `strategic`), and the shadow comparison. | One additive response field; no prompt changes |
| **W3** | Each ORION card records `goal_shadow` (word vs concept match per goal); the turn stores `orion_goal_shadow` in message metadata. Goal text is never stored, only `gref-…` ids. Contact-safe. | **Recording on** (kill switch `AGENTORY_BRAIN_SHADOW=false`) |
| **W4** | LISA relevance stores `goal_shadow` in the signal's relevance JSON. Score, band, reasons and wording are byte-identical. | **Recording on** (same kill switch) |
| **P5 / W7** | `record_decision` (edit role, live session). Features are read **server-side** from this workspace's stored record; a request carrying features is refused. LISA review: *ignored* records a rejection, *saved* or *actioned* an acceptance; bulk changes record nothing. ORION cards: "Good fit / Not a fit" for editors, real companies only. | Needs migration 1. Without it: 503 `decisions_unavailable` and the UI says learning is not enabled. |
| **W8** | `learning_run` preview (read role, writes nothing) and submit (edit role). At most 3 proposals per run and 5 per workspace per 24 h. Proposals wait in the existing review queue; nothing is served before a person approves it. Out-of-scope patterns become questions. Company Brain page: **Learning** tab. | Needs migration 1 |
| **F1** | Optional reasons (closed list of 24, at most 4, each must fit the outcome) and a note (≤ 280 characters, no contact data). A stated reason is evidence about that one feature. Inference uses unexplained decisions only, and must clear lift ≥ 1.5, contrast and isolation. Features that cannot be told apart become a "which mattered?" question. Stated reasons suppress contradicting inferences. Approved items are flagged for review (≥ 4 newer disagreeing decisions, or after 90 days). Every rationale discloses its basis. Notes only *suggest* chips (`feedbackLexicon.ts`, no model); a Brain correction is only *offered* as a normal memory write. | Needs migrations 1 + 2. Without migration 2, learning runs with feedback treated as absent. |
| **W9** | ORION converse and draft prompts, the daily brief (inside the brief's facts, so its wording check applies) and LYRA drafts (through the existing content gate) can carry the strategic block plus a fact rule: quote goals and deadlines exactly; never invent; ranking only. Size-capped. Stamp `brain_strategy_prompt`. Routing, understanding, LISA and ATLAS prompts are untouched. | **Off**: prompts byte-identical |
| **W6** | `strategic_fit` per card (concept goals served, not-known dimensions, deadline and days left, learned preferences with basis). `applyGoalOrder` reorders **only** ties of the same ATLAS tier and stored fit; equal relevance keeps today's order. When on, cards name the goal served by concept, not by shared word. Records `orion_goal_order` (positions and scores only). | **Off**: order and text byte-identical; record only (when the W3 shadow is on) |
| **W5** | Goals choose the **words** (place phrase with a region rotated one state per UTC day; the goal's segment first among already-searched industries) of LISA's existing templates. Query count, categories, judging target (`targetFor`), estimate and plan text never change. The user's plan wins; a goal place outside the Brain's geography is never searched. | **Off**: plan byte-identical |

---

## 4. Frontend changes

All of these are in `src/` at `eea7209f`, in 9 files.

| File | Change |
|---|---|
| `src/lib/companyBrain/memoryApi.ts` | `recordDecisionEvent`, `runLearning`, `sendDecisionFeedback`, `answerLearningQuestion` + types |
| `src/lib/companyBrain/decisionEvents.ts` | Reason chips (mirror of the server list), note limit, labels, basis labels, evidence line |
| `src/lib/companyBrain/memoryView.ts` | Learned-ranking wording ("ordering only; nobody is added or removed") |
| `src/components/chat/workspace/bubbles/OrionCardFeedback.tsx` | "Teach the Brain" row: Good fit / Not a fit, optional "Why?" chips, note, "Did you mean…?" suggestions, "Add to Company Brain" for corrections |
| `src/components/chat/workspace/bubbles/OrionRecommendationsPanel.tsx` | Accepts the feedback row as an injected prop; the panel stays display-only (render test pins it) |
| `src/components/chat/workspace/ChatView.tsx` | Passes `OrionCardFeedback` into the panel |
| `src/components/company-brain/memory/LearningPanel.tsx` | New Learning tab: check, send for review, questions, "You told us" / "We noticed" badges, review flags |
| `src/components/company-brain/memory/BrainMemoryPanel.tsx` | Adds the Learning tab |
| `src/hooks/useSignalReviews.ts` | LISA single-signal review records a decision (ignored → rejected; saved / actioned → accepted) |

The UI degrades cleanly without the migrations: decision calls get 503 and the Learning tab says learning is not enabled.

**Preview:** Brain TEST has no hosted frontend. Use the existing preview (`scripts/test-env/brain-test ui`, entry `agentory-integrated-brain-test`, see the 2026-12-24 plan §7) from the merged tree.

**Merge note:** two UI branches (`codex/application-typography`, `codex/premium-ui-latest-intelligence`) touch nearby UI. This branch does not change `src/lib/monitoringPlanView.ts`.

---

## 5. Edge function deployments

Each function's import graph was walked (`deno info`) and intersected with the files the commits in §1 changed.

| Function | Hosted (2026-12-24) | Strategic-intelligence files in its graph | Deploy? |
|---|---|---|---|
| **company-brain-memory** | v21 (`49df27c1`) | W1/W2 loader and views, W7/W8/F1 actions (`decisionActions`, `decisionEvents`, `decisionLearning`, `decisionSubject`, `feedbackLexicon`), `brainMemoryRequest`, handler | **Yes**: decisions, learning, feedback, inspector |
| **pilot-chat** | v40 (`08d81031`) | W1–W3, W6 (`orionRecommendations`, `orionEvidenceContext`), W9 (`promptBlock`), handler | **Yes** (also carries integration `bb383383` drafting) |
| **lisa-monitor** | v31 (`08d81031`) | W1, W4 (`lisa/relevance`), W5 (`goalResearch`, `collectors`, `pipeline`) | **Yes** |
| **lead-pipeline** | v26 (`08d81031`) | W1 loader only | **Yes, as part of the merged release** (Account 2's Priority 2/4 changes) |
| **daily-brief** | v23 | W1/W2, W9 (`promptBlock`), handler | **Yes** (W9 inert while off; W1/W2 additive) |
| **workforce-dashboard** | v6 | W1 loader | Yes (additive loader field only); low risk, may be deferred |
| **run-radar-scan** | v23 | W1/W2 | Yes (additive); low risk, may be deferred |
| run-monitoring-scan | v23 | W1/W2 | **No.** Unreachable on TEST (no caller, no cron), as decided on 2026-12-24 |
| run-agent / orchestrate | not hosted | W1/W2, W9 (LYRA) | **No.** Not hosted; W9-LYRA therefore cannot be validated on TEST |
| agent-collaboration | not hosted | W1/W2, W4 | **No.** Not invoked by the app |

**Procedure** (as on 2026-12-24):
1. Bundle each function from a clean merged tree: `node scripts/test-project/build-pilot-chat-bundle.mjs <out>/<fn> <fn> brain-test`. The header must name the merged commit.
2. Deploy with `--use-api`.
3. Download the deployed bundle and confirm it is byte-identical to the candidate.
4. Check `verify_jwt = true`.
5. Check that an unauthenticated POST returns 401 and a CORS preflight returns 200.

**Order:** company-brain-memory → lisa-monitor → lead-pipeline → pilot-chat → daily-brief → workforce-dashboard / run-radar-scan.

**Migrations first or functions first?** Either order is safe.
- Functions without the tables answer 503 `decisions_unavailable`, and learning treats missing feedback as absent.
- **Recommended:** apply both migrations (§6) before deploying company-brain-memory, so the first decision a tester records is stored together with its feedback.

**New environment variables:** none are required. Every new switch is read with an off default (§8). No secret changes.

---

## 6. Held database migrations [approval]

Both are in `supabase/migrations-held/`. Neither has been applied anywhere hosted; both run in the local contract lane (PG17 + PostgREST). **Apply both together, in this order, so TEST never collects decisions without reasons.**

| # | File | Creates | Depends on |
|---|---|---|---|
| 1 | `20261224120000_brain_decision_events.sql` | table `brain_decision_events` (append-only; RLS member read; no client writes); `brain_decision_record(uuid,uuid,uuid,jsonb,text)` (SECURITY DEFINER, service_role only; re-checks session, membership, `edit` role; idempotent per workspace and key; feature allow-list ≤ 2 KB); `brain_decision_events_prune(interval)` (service_role only; refuses < 130 days) | `company_brain_memory_authorize(uuid,uuid,uuid,text)` (20261110120000), `public.workspaces`, `public.has_workspace_access` |
| 2 | `20261225120000_brain_decision_feedback.sql` | unique index `brain_decision_events_ws_id (workspace_id, id)`; table `brain_decision_feedback` (append-only; composite FK to the event, on delete cascade; RLS member read); `brain_decision_feedback_record(uuid,uuid,uuid,jsonb,text)` (service_role only; same checks; ≤ 20 decision ids, all in the workspace; reasons fit the outcome; refuses contact data in notes) | migration 1 |

### Pre-checks (read-only)

```sql
select to_regprocedure('public.company_brain_memory_authorize(uuid,uuid,uuid,text)') is not null as authorize_ok,
       to_regprocedure('public.has_workspace_access(uuid,uuid)') is not null as access_ok,
       to_regclass('public.brain_decision_events') is null as events_absent,
       to_regclass('public.brain_decision_feedback') is null as feedback_absent;
```

All four must be true. The baseline signature is `has_workspace_access(_user_id uuid, _workspace_id uuid)`; if it differs on TEST, stop and check `\df public.has_workspace_access`.

### Apply

Run each file in its own transaction against TEST only, stopping on the first error:

```bash
psql "$BRAIN_TEST_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/20261224120000_brain_decision_events.sql
```

```bash
psql "$BRAIN_TEST_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/20261225120000_brain_decision_feedback.sql
```

`$BRAIN_TEST_DB_URL` stands for Codex's existing TEST connection, taken from the Keychain. Never write it to disk. Both files can be re-applied safely (re-application was checked in the contract lane).

### Verify

```sql
select relname, relrowsecurity from pg_class where relname in ('brain_decision_events','brain_decision_feedback');  -- both true
select proname from pg_proc where proname in ('brain_decision_record','brain_decision_feedback_record','brain_decision_events_prune'); -- 3 rows
select has_table_privilege('authenticated','public.brain_decision_events','insert');  -- false
select has_function_privilege('authenticated','public.brain_decision_record(uuid,uuid,uuid,jsonb,text)','execute'); -- false
notify pgrst, 'reload schema';
```

### Rollback (reverse order)

```bash
psql "$BRAIN_TEST_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/rollback/20261225120000_brain_decision_feedback.down.sql
```

```bash
psql "$BRAIN_TEST_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/rollback/20261224120000_brain_decision_events.down.sql
```

- Rollback 2 drops the writer, the table and the index; decision events stay.
- Rollback 1 drops the prune function, the writer and the table.
- Learned proposals and approved `learned_ranking` memory are untouched. To remove an approved learned item, a person retracts it in the Company Brain.
- Unschedule the prune job (§7) before rollback 1.
- After rollback, the deployed functions answer 503 `decisions_unavailable`. No redeploy is needed.

Update `docs/plans/company-brain/MIGRATION_OWNERSHIP.md` (rows 16–17) and the held README when applied.

---

## 7. Cleanup scheduling [approval, after §6]

- Learning reads a **120-day** window.
- `brain_decision_events_prune(p_older_than default '365 days')` deletes older events, and their feedback by cascade. It refuses anything under 130 days.
- `pg_cron` is present on TEST (`cron.job` holds the credit-release and stuck-run jobs).
- The job is pure SQL: no HTTP and no secret.

```sql
do $$ begin
  if exists (select 1 from cron.job where jobname = 'brain-decision-events-prune') then
    perform cron.unschedule('brain-decision-events-prune');
  end if;
end $$;
select cron.schedule('brain-decision-events-prune', '17 3 * * 0',
  $job$ select public.brain_decision_events_prune(interval '365 days') $job$);
```

The schedule is weekly, Sunday 03:17 UTC.

**Verify:**
- `select jobname, schedule, active from cron.job where jobname = 'brain-decision-events-prune';`
- After the first run, `cron.job_run_details` shows `succeeded`.

**Rollback:** `select cron.unschedule('brain-decision-events-prune');`

Scheduled learning runs are **not** part of this release: `learning_run` runs only when a person clicks it.

---

## 8. Feature flags

| Variable | Default (unset) | Read by | Effect when on | Activation requirement |
|---|---|---|---|---|
| `AGENTORY_BRAIN_SHADOW` | **on** (only `false` disables) | pilot-chat (W3, W6 record), lisa-monitor (W4) | Records word-vs-concept goal matching and the would-be W6 order. No queries, provider or model calls. | Leave on. Set `false` only as a kill switch [approval: secret change] |
| `AGENTORY_BRAIN_STRATEGY_PROMPT` | **off** (`true`/`1`/`on`) | pilot-chat (ORION converse + draft), daily-brief, run-agent (LYRA; not hosted) | Strategic block + fact rule in those prompts | One approved A/B model comparison on TEST (§11, V1) and owner review of the answers [approval: secret + spend] |
| `AGENTORY_ORION_GOAL_ORDER` | **off** (`true`/`1`/`on`) | pilot-chat (via `orionEvidenceContext`) | Applies the tie reorder and concept goal wording on cards | Review of ≥ 1 week of `orion_goal_order` / `orion_goal_shadow` records on TEST, then V2 [approval] |
| `AGENTORY_LISA_GOAL_RESEARCH` | **off** (`true`/`1`/`on`); **disabled by owner decision 2026-12-25** | lisa-monitor, pilot-chat, company-brain-memory (via `lisa/pipeline.collectContext`) | Goal place / segment words in template queries (legacy plans only after the merge, §2.2) | Owner decision on W5b vs `lisa-research-1`; Firecrawl key and spend approval for V3 |
| *(none)* W7 / W8 / F1 | gated by §6 | company-brain-memory | Decisions, learning, feedback | Migrations applied |

**Existing switches these features depend on** (unchanged by this work):
- `AGENTORY_ORION_EVIDENCE_CONTEXT`: on only with `true`. It is present on TEST, and the cards, W3 and W6 need it.
- `AGENTORY_ORION_EVIDENCE_WORKSPACES`: optional scope.
- `AGENTORY_ORION_RECOMMENDATION_CARDS`: on unless `off`.
- `MODEL_SPEND_CEILING_USD` (0.25 on TEST) and `MODEL_SPEND_ENFORCEMENT` (`enforce`).
- `LISA_FIXTURE_MODE` / `LISA_FIXTURE_WORKSPACES`: present on TEST.

**Integration-line switches (not this branch's):** `LISA_RESEARCH_MODEL` (off) and `LEAD_PIPELINE_DISCOVERY_WALKS` (off, Account 2).

---

## 9. Offline acceptance evidence ($0, no hosted calls)

| Run | Edge | Deno frontend | Node | DB contract (PG17 + PostgREST) | `deno check` (9 functions) | App tsc | Build |
|---|---|---|---|---|---|---|---|
| `eea7209f` | **11,249 / 0 failed** | 945 | 16 | see below | all OK | 23 (baseline) | OK |
| Merged with `08e21c2f` (scratch) | **11,292 / 0 failed** | 945 | 16 | not re-run (no migration changes on the integration side) | all OK | 23 | — |

**DB contract at `eea7209f`** (re-run 2026-12-25), all 0 failed:

| Contract file | Passed |
|---|---|
| `brainDecisionEvents` | 13 |
| `companyBrainMemory` | 29 |
| `companyBrainMemoryActivation` | 8 |
| `companyBrainMemoryEndToEnd` | 9 |
| `companyBrainSharedIntelligence` | 4 |
| `companyBrainProvenance` | 8 |
| `companyBrainAcceptance` | 8 |
| `lisaSignalEngine` | 22 |
| `signalsEndToEnd` | 4 |

**Tests per package:**

| Package | Test files (tests) | What they prove |
|---|---|---|
| Reference modules + F1 pure | `tests/edge-functions/brainStrategy.test.ts` (26 tests, with steps) | Concepts, goals, relevance, learning, clusters → questions, isolation, suppression, lexicon |
| W1 | `_shared/companyBrainStrategyLoader.test.ts` (6) | Additive strategy, stable deadlines, failure degrades |
| W2 | `_shared/companyBrainStrategyViews.test.ts` (6) | Memory block and B2.4 stamp byte-identical; blocks, stamps, inspector |
| W3/W4 | `_shared/companyBrainShadowRecording.test.ts` (6) | Every rendered, prompted and stored view byte-identical; records are bounded, text-free, contact-safe |
| W7/W8/F1 wiring | `_shared/brainDecisionWiring.test.ts` (8), `tests/frontend/brainDecisionLearning.test.ts` (6), panel render test | Server-side features, workspace scope, no contact columns, caps, parser |
| W7/W8/F1 SQL | `tests/db-contract/brainDecisionEvents.contract.test.ts` (13) | Authorization (viewer, non-member, dead session refused); RLS isolation; idempotency; allow-list; retention; end to end decisions → proposal → approval → every agent ranks with it; rejection is final; feedback scoping, append-only, latest-wins; question → stated feedback |
| W9 | `_shared/brainStrategyPrompt.test.ts` (8) | Off byte-identical; fact rule; size cap; no ids or pending content; ORION answer prompts only; LISA and ATLAS never import it |
| W6 | `_shared/orionGoalOrder.test.ts` (9) | Off byte-identical; reorder only inside ties; `checkRankedList` passes and still refuses cross-fit swaps; unknown vs refuted vs matched; exclusions hold; record has no names |
| W5 | `_shared/lisa/lisaGoalResearch.test.ts` (9) | Off byte-identical; same count across 6 variants × 12 days; never widens; user scope wins; judging unchanged; real pass sends the same number of queries |

---

## 10. Hosted acceptance procedures (Brain TEST)

**For every step:**
- Run on workspace Northwind (or a dedicated TEST workspace), signed in as the TEST owner, through the merged-tree preview.
- **Pass baseline:** no 5xx; no provider-ledger row with a charge; no outreach, enrichment or delegation; the spend snapshot (`scripts/test-env/d1-spend-snapshot.sh`) is unchanged except for approved [model] steps.

### H0: deploy checks (no spend)
Run the §5 procedure for every deployed function: byte-identical bundle, 401 unauthenticated, CORS 200.

### H1: regression with every switch at its default (no spend)
- lisa-monitor `status` / `signals` / `weekly`: 200, same shapes as 2026-12-24.
- Company Brain page loads.
- `company-brain-memory` `context` returns the existing fields plus `strategic`. Its goals, deadlines and research intents must match the Brain.

### H2: decisions, feedback and learning, after §6 (no spend, no model)
1. **LISA review.** Mark one signal *ignored* and one *saved* → 2 rows in `brain_decision_events` (rejected / accepted), `source_surface = 'lisa_signal'`. A bulk change writes 0 rows.
2. **Viewer.** As a viewer, the same action is refused and writes 0 rows.
3. **Feedback.** `decision_feedback` on one decision with a fitting reason → 1 row. A reason that does not fit the outcome is refused. A note with an email is refused.
4. **Learning, preview.** Learning tab → *Check what we've learned*. Preview writes nothing.
5. **Learning, submit.** With ≥ 3 consistent decisions on ≥ 2 records, *Send for review* queues at most 3 proposals.
   - Approving one makes it appear in `strategy.learned` (H1 inspector).
   - Nothing is served before approval.
   - A rejected proposal is not offered again.
6. **Isolation.** Rows from another workspace are not visible.

### H3: prune (no spend)
- `select public.brain_decision_events_prune(interval '365 days');` → 0 on a fresh table.
- `select public.brain_decision_events_prune(interval '100 days');` → error 22023.
- Cron job listed (§7).

### H4: LISA fixture runs (no spend)

**Corrected 2026-12-25:** TEST is recorded as having `LISA_FIRECRAWL_API_KEY` set and LISA in provider mode. Confirm fixture mode before any scan, or it will call Firecrawl.
- With `LISA_FIXTURE_MODE` for the test workspace, one market scan stores signals whose `relevance->goal_shadow` holds `gshadow1` rows with no goal text.
- Query counts equal the 2026-12-24 baseline for the same watch.

### H5: ORION recording [model: about $0.0032 per turn, approval]
- One ORION ranking question ("Which of our saved leads should we prioritise this week, and why?").
- **Check:** `metadata.orion_goal_shadow.summary`, and `metadata.orion_goal_order` with `applied: false`.
- **Check:** the cards and text are identical in kind to the 2026-12-24 E1 result (no goal-order wording).

**Spend-ceiling blocker for any [model] step:**
- Northwind's 30-day model meter ($0.26309) is above the restored ceiling ($0.25).
- So metered calls there are refused until about **2027-01-01 06:40 UTC**.
- Options: wait; use another TEST workspace with headroom; or raise the ceiling [approval: secret change].

H6 and later steps are the live validations in §11.

---

## 11. Remaining limitations that need real model or Firecrawl testing

| # | Limitation | Why offline tests cannot settle it | Proposed controlled check |
|---|---|---|---|
| L1 | **W9 answer quality:** whether ORION and the brief use goals and deadlines correctly, quote them exactly and never over-claim | Offline tests prove assembly, size and placement; no model was called | **V1:** 5 fixed ORION questions + 1 brief, switch off vs on, same workspace and data; review side by side |
| L2 | **W9 LYRA** | `run-agent` is not hosted on TEST | Only if run-agent is deployed (separate decision) |
| L3 | **W6 on real data:** how many ties exist and whether the concept wording reads well | Synthetic ties only | Review ≥ 1 week of `orion_goal_order` records (H5), then **V2:** 2 ORION turns with the switch on |
| L4 | **W3/W4 shadow review:** where words over-claim or miss on real records | Needs real ORION turns and LISA signals | Read accumulated records; no extra spend beyond normal use |
| L5 | **W5 search yield:** whether goal-place queries return more in-goal signals at the same count | Recorded fixtures answer per query; LISA reads `LISA_FIRECRAWL_API_KEY`, recorded as set on TEST; W5 applies only to watches without stored research after the merge | **V3:** 1 legacy market watch (expansion + hiring, at most 5 queries), one pass off and one on, same day |
| L6 | **F1 with real people:** reason usage, question clarity, review flags | Needs weeks of real decisions | No spend: normal use after §6 |
| L7 | Model-assisted note parsing / LISA reason chips | Not built (spend approval / LISA UI owner) | Out of scope |

---

## 12. Estimated costs for future controlled live validation

Prices are the repo's own:
- **Model:** the measured ORION rate on TEST, $0.00964 for 3 calls, ≈ **$0.0032 per turn** (2026-12-24 §11).
- **Firecrawl:** `lisa/costModel.ts`, worst documented rate $0.005 per credit. A search is `2 sources × ceil(5 results / 10) × 2` = **4 credits = $0.02**; a source read is 1 credit.
- **LISA source reading:** at most 6 reads per scan; model cap $0.03 per run (`DEFAULT_MAX_MODEL_USD`).

| Check | Calls | Estimated | Worst case (cap) |
|---|---|---|---|
| H5 ORION recording | 1 ORION turn | $0.003 | per-call route cap |
| V1 W9 A/B | 10 ORION turns + 2 briefs | ≈ $0.04 (brief cost not yet measured; assumed ≤ an ORION turn) | **$0.10** (suggested approval) |
| V2 W6 on | 2 ORION turns | ≈ $0.007 | $0.02 |
| V3 W5 A/B (1 watch, 2 passes) | ≤ 10 searches (40 credits) + ≤ 12 reads (12 credits) + reading model ≤ 2 × $0.03 | ≈ $0.20–0.26 | **$0.32** at the worst rate; $0 within the Firecrawl Free plan (1,000 credits a month) |
| **Total** | | **≈ $0.25–0.31** | **≈ $0.45** |

**Not included and not needed:**
- Apify and LeadOcean: $0. No discovery or decision-maker purchase is involved; Priority 4 validation belongs to Account 2.
- Decisions, learning, prune and fixture runs: $0.

**Prerequisites** [approval each]:
- Model headroom (see the H5 blocker).
- **Corrected 2026-12-25:** V3 needs no new key. LISA reads `LISA_FIRECRAWL_API_KEY`, recorded as set on TEST, so a live scan there can spend.
- Turning each switch on for the duration of its check, then back off.

---

## 13. Out of scope for this release

- Production, `launch/hardening`, pull requests and force-pushes.
- Turning any switch on without the checks above.
- Scheduled learning runs.
- An ATLAS decision screen.
- LISA reason chips.
- W5b (stored research objectives from goals).
- W6b (per-workspace D2 weights) and W9-ATLAS (strategy hints in the ATLAS contract): both need Account 2.
- Priority 4 scalable discovery: Account 2.
