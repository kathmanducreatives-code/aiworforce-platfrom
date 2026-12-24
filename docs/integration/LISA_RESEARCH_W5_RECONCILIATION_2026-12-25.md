# LISA research: how W5 overlaps with adaptive research (`lisa-research-1`)

**Date:** 2026-12-25
**For:** Codex, reconciling the two LISA research designs into one architecture.
**Companion to:** `BRAIN_STRATEGIC_INTELLIGENCE_CODEX_HANDOFF_2026-12-25.md` (commit `21f9ac65`).

**Owner decision (2026-12-25):** W5 stays **disabled**, and W5b is **not started**.
- `AGENTORY_LISA_GOAL_RESEARCH` must stay unset on Brain TEST.
- Nothing here is deployed, enabled or applied.
- No paid call was made: the comparison below ran offline, on a scratch merge.

---

## 1. The two implementations

| | **W5** (this branch, `eea7209f`) | **`lisa-research-1`** (Account 2, integration `bb383383`) |
|---|---|---|
| Question it answers | **Where** to look, and **which segment** first: from the Brain's *goals* | **What event** to look for: from the Brain's *declared triggers, offer, pains, roles, tools, buyer titles* |
| When it runs | Every scan, at query-planning time (`lisa/pipeline.collectContext` → `goalSearchFocus`) | Once, when the plan is **drafted** (`monitoringPlan.ts` → `researchPlan.deterministicResearchPlan`); stored in `target.scope.research` |
| What it changes | Words in the **legacy templates**: the first geography → the goal place (a US region rotated one state per UTC day); the goal's industry first among already-searched industries | Replaces the templates with **objective-based queries** (`subjectNoun + event + geo`), each with a cited basis; optional model rephrasing (`LISA_RESEARCH_MODEL`, off) |
| Brain inputs | `strategy.goals` (W1 goal model: places, industries, triggers, deadlines) via `lisaResearchIntents`; `geographies`/`industries` as gates | Compiled Brain (`CompanyBrainContext`): `icp.industries`, `icp.locations`, `buying_triggers.*`, offer, buyer titles, tools, disqualifiers. **Goals: only `company_summary.target_outcome`, and only in the objective's explanation text** |
| Count and estimate | Never changes the count (words only) | The drafted count is the approved bound; the model can only replace |
| Precedence | Plan scope > goal place **inside** the Brain's geography > Brain geography; never adds an industry | Plan scope > declared triggers > other Brain fields > generic default |
| Switch | `AGENTORY_LISA_GOAL_RESEARCH` (off) | Always on for plans drafted after `bb383383`; model refinement `LISA_RESEARCH_MODEL` (off) |
| Files | `lisa/goalResearch.ts`, `brainStrategy/placePhrases.ts`, `concepts.regionStates`, `lisa/collectors.ts` (`focus`), `lisa/pipeline.ts` | `lisa/researchPlan.ts`, `monitoringPlan.ts`, `lisa/collectors.ts` (stored-research branch), `lisa/fixtureMode.watchFromPlan`, `lisa/extract.ts` (site terms), `lisa/types.ts` (`WatchSubject.research`) |

### How they meet in the merged tree
- `planQueries` returns the **stored research queries** whenever `subject.research` is present, and the W5 `focus` is never consulted on that path.
- W5 can therefore only touch watches **without** a stored research block:
  - plans drafted before `bb383383`;
  - plans drafted without a compiled Brain;
  - fixture watches built without one.
- With W5 disabled, the merged tree behaves exactly as the integration line does. That was verified on 2026-12-25: 11,292 edge tests, 0 failed.

---

## 2. Side by side on one Brain (offline, scratch merge, $0)

**The Brain:**
- Offer: DockFlow, dock scheduling software for warehouses.
- ICP: industries Manufacturing and Logistics; geography United States.
- Declared trigger: "opening a new warehouse".
- Goal: "Win logistics customers in the Midwest by March".
- The watch covers expansion, hiring and funding.

| Plan | Queries |
|---|---|
| **Legacy templates** (no stored research, W5 off), 7 | `manufacturer announces new manufacturing plant United States` · `Logistics company announces new manufacturing plant United States` · `manufacturer expands production capacity new facility jobs United States` · `Manufacturing company to hire new jobs expansion United States` · `Logistics company to hire new jobs expansion United States` · `Manufacturing company raises funding growth capital United States` · `Logistics company raises funding growth capital United States` |
| **Legacy + W5 on** (2026-12-24 rotation → Kansas), 7 | Same templates, with **Logistics first** and **Kansas** in place of United States |
| **`lisa-research-1` as drafted today**, 3 | `manufacturer hiring expansion new jobs United States` · `manufacturer raises funding United States` · `manufacturer opening a new warehouse United States` |
| `lisa-research-1` with the goal text passed in, 3 | Identical. The goal reaches only the objective's explanation ("…(goal: Win logistics customers in the Midwest by March)"), never the query |

**What this shows:**
1. **They are complementary.**
   - `lisa-research-1` gets the **event** right: the declared trigger becomes the expansion query.
   - W5 gets the **place and segment** right: Midwest and Logistics, from the goal.
   - Neither produces the query the business actually wants, *"logistics company opening a new warehouse [Midwest state]"*.
2. **Goals are not yet used by `lisa-research-1`.**
   - The subject noun is the first ICP industry (`manufacturer`), not the goal's segment.
   - The place is the first ICP geography (`United States`), not the goal's.
   - `monitoringPlan.researchFor` does not pass `goals`, and passing them changes only the explanation text.
3. **W5 on legacy templates keeps the templates' weaknesses.** Example: "Logistics company announces new **manufacturing plant**". That is why `lisa-research-1` replaced those templates.
4. **Plan size differs.**
   - A `lisa-research-1` plan drafts one objective per category when the Brain has nothing more specific (3 queries here).
   - The legacy templates fill up to the per-category caps (7 here).
   - Each is costed and approved on its own count, so this is not a parity problem, but it should be expected in hosted comparisons.
5. **Two trigger classifiers.** `researchPlan.triggerCategory` and `brainStrategy/concepts.triggerTypesIn` gave the same LISA category for 9 of 10 sample phrases. The tenth, "acquired by a competitor", is `null` in one and `acquisition` (a type LISA does not collect) in the other, so the two agree in effect. They are still two vocabularies to maintain.

---

## 3. Recommended reconciliation (for Codex and the owners; not implemented)

**Target: one research architecture, `lisa-research-1` as the planner, with the Brain's strategy as one more objective source.** W5's per-scan rewriting is retired.

| # | Step | Owner | Notes |
|---|---|---|---|
| R1 | **Now:** merge with W5 disabled. Resolve the one `collectors.ts` conflict as in the handoff §2.1. | Codex | No behaviour change; legacy watches keep today's templates |
| R2 | **W5b (later, on approval):** at draft time, `researchContextFromBrain` takes the W1 strategy: `lisaResearchIntents(strategy.goals, strategy.understanding)` gives a goal **segment** (subject noun), a goal **place** and a goal **trigger**, each with a basis such as `{ field: "goals.gtm", value: "…" }` | Account 2 (`researchPlan.ts`, `monitoringPlan.ts`) with this session for the intents API | Precedence: plan scope > goal (only **inside** the Brain's geography and industries; never widens) > declared triggers > other Brain fields > generic |
| R3 | **Regions in stored plans.** A stored plan executes fixed queries, so W5's day rotation does not apply. Options: (a) search the region phrase itself ("Midwest"); (b) spend the category's existing count on the top states; (c) re-draft per run. **Recommended: (a)**, because it needs no approval change and keeps the count. Measure (b) in the live check | Account 2 | Never increase the drafted count |
| R4 | **Retire W5's scan-time path** once R2 lands: remove the `focus` field, `goalResearch.ts` and the switch. Keep `placePhrases.ts` if R3 uses it. Legacy plans keep their approved templates unchanged, which matches `lisa-research-1`'s rule that an approved plan never silently changes what it searches | This session | Until then the code stays, disabled |
| R5 | **One trigger vocabulary:** `researchPlan.triggerCategory` for LISA categories and `concepts.triggerTypesIn` for strategy concepts. Make one call the other, or share a table | Joint | No behaviour change intended |
| R6 | **Inspector honesty:** `lisaView.research_intents` (W2) shows goal-driven intents that no plan uses yet. Until R2, label them "not yet used for searching", or show the stored `research.objectives` instead | This session | Display only |
| R7 | **Measurement before switching** (from the handoff §11 L5): on one fresh watch, compare `lisa-research-1` today against `lisa-research-1 + goals` at the **same drafted count**. Measure the share of collected signals inside the goal's places and segments, using recorded responses where possible | Codex / Account 2 | Firecrawl spend needs approval and a TEST key; worst-case cost in the handoff §12 |

**Must hold through every step:**
- **Spend and approval:** the drafted count is the approved bound and the estimate's basis; the model only replaces.
- **Judging:** `targetFor` is unchanged. Goals choose what to search, never what is accepted.
- **Scope:**
  - The user's plan wins.
  - A goal outside the Brain's scope becomes a question (W8 scope questions), never a search.
  - Exclusions are never searched (`excluded_terms`).
- **Unknown is not a negative:** a missing goal place falls back to the Brain's geography.

---

## 4. What Codex needs to do in this release

1. Merge with the `collectors.ts` resolution from the handoff §2.1.
2. Leave `AGENTORY_LISA_GOAL_RESEARCH` **unset**. Leave `LISA_RESEARCH_MODEL` as the integration line has it (off).
3. In hosted acceptance (handoff §10, H4):
   - a fixture scan of a **new** plan should execute its stored `research` queries;
   - a fixture scan of a **legacy** plan should execute the legacy templates byte-for-byte, with no `focus` on any planned query.
4. Report any LISA planning conflict to this session. This session will not change `researchPlan.ts` or `monitoringPlan.ts`.
