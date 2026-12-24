# LISA research: one planner, with the Brain's goals as an objective source

**Date:** 2026-12-25
**Branch:** `claude/lisa-research-unified`, built from:
- the integration line `claude/agentory-intelligence-integration` at `54352736`;
- the strategic-intelligence line `claude/agentory-audit-roadmap-64uq8n` at `92cf5444`, merged in.

**Reconciles:** `LISA_RESEARCH_W5_RECONCILIATION_2026-12-25.md` (R1–R7).

**Status: offline only, $0.**
- **Spend:** no Firecrawl, Apify, LeadOcean or model call was made.
- **Nothing deployed:** no deploy, no secret change, no migration applied.
- **Switch off:** `AGENTORY_LISA_GOAL_RESEARCH` stays **unset**, so goal research is disabled.

---

## 1. Final architecture

```
draft time (pilot-chat → monitoringPlan.buildMonitoringPlan)           run time (lisa-monitor)
┌──────────────────────────────────────────────────────────────┐   ┌───────────────────────────┐
│ compiled Brain ─┐                                              │   │ watchFromPlan(stored row) │
│ plan's own words├─► researchContextFromBrain ─► researchObjectives │ │ planQueries: the STORED  │
│ goals (flag on) ┘   (+ goalScopeFor)            ─► queries         │ │ research.queries, exactly │
│                                                 ─► optional model  │ │ (legacy plan: templates)  │
│                              stored in target.scope.research ─────┼──►                          │
└──────────────────────────────────────────────────────────────┘   └───────────────────────────┘
```

- **One canonical planner:** `lisa/researchPlan.ts` (`lisa-research-1`). W5's scan-time rewriting is retired: `goalResearch.ts` is removed, and the collectors are byte-identical to the integration line.
- **Goals are one more objective source, read once when the plan is drafted.** `goalScopeFor` reads the Brain's goals with W1's parser (`brainStrategy/goalModel.parseGoals`). It picks the soonest goal (by deadline; undated next; past deadlines last) that narrows anything, and returns a `GoalScope`:
  - **segment:** one of the Brain's *own* industries that the goal names;
  - **place:** the goal's place as a search phrase. A region is searched as its own phrase, such as "Midwest" (R3a). There is no daily rotation and no extra query;
  - **categories:** the watched categories it narrows. They come from the goal's own trigger words, else the Brain's declared triggers, else every watched category;
  - **left_out:** what it could not use, and why: `plan_states_it`, `outside_brain_scope` or `excluded`.
- **Precedence, per dimension:**
  1. the plan's own words;
  2. the goal, only inside the Brain's industries and geography, never an excluded term;
  3. the Brain's declared triggers;
  4. the Brain's other fields;
  5. the generic default.
  Any place named anywhere in the request counts as stated, even one the request reader did not map to a location, so a goal never replaces the user's place.
- **Words, not count:** a goal narrows the *same* objectives. The objective ids, the number of queries, the estimate and the signal categories are identical with the switch on or off.
- **Each narrowed objective says so:** it carries `scope: {goal_id, segment, place}` and a `goals (<source>)` basis. The plan stores `research.goal_scope`.
- **Model refinement** (`LISA_RESEARCH_MODEL`, off) may rephrase a narrowed query. It is told what it `must_include`, and `queryProblem` refuses any query that drops the goal's place or segment (`goal_scope_dropped:*`). The deterministic query then stands.
- **Run time is unchanged:** the run executes the stored queries exactly, on any day, whatever the Brain says since. A plan drafted before `lisa-research-1` runs its legacy templates byte-for-byte.
- **Judging is untouched:** `targetFor` doesn't change. Goals choose what to search, never what is accepted.

### No industry-specific code
There is no per-industry branch. All industry knowledge comes from:
- the Brain's own words;
- W1's concept taxonomy (`industryRelation`, `geoRelation`, `placesIn`);
- LISA's verb and noun event classes.

The only vocabulary change is generic: a mass noun ending in "-ics" ("Logistics") is phrased as "logistics company", like any other non-plural industry.

---

## 2. R1–R7

| # | Recommendation | Done here |
|---|---|---|
| R1 | Merge with W5 disabled; resolve the `collectors.ts` conflict as in handoff §2.1 | **Done.** Merge commit `573b9684`, one conflict resolved as written. The merged tree passed 11,301 edge tests before any further change |
| R2 | The strategy as an objective source, at draft time | **Done** (`goalScopeFor`, behind the switch, with the precedence above). One difference from the sketch: it uses W1's `parseGoals` directly, not `lisaResearchIntents`, so that one goal's segment, place and trigger stay together, and each is checked against the Brain separately |
| R3 | Regions in stored plans: (a) search the region phrase | **(a) done:** "Midwest" is searched as written. Option (b), spending the existing count on top states, is not built; it needs the live measurement |
| R4 | Retire W5's scan-time path | **Done.** `lisa/goalResearch.ts` and its test are removed; the collectors' `focus` is gone; `collectContext` is back to the integration form. `placePhrases.ts` is kept because R3a uses `placePhrase` |
| R5 | One trigger vocabulary | **Done for search.** `researchPlan.triggerCategories` (all classes) and `triggerCategory` (the first) are the only readers LISA search planning uses; a test pins that `researchPlan.ts` never reads `concepts.triggerTypesIn`. The concepts vocabulary stays for strategy ranking and explanation. Known differences it misses include "Appointing a new CISO", "core banking systems" and "distribution center"; merging the two tables is left to the owners, because it would change W1's ranking behaviour |
| R6 | Inspector honesty | **Done.** `strategicInspection` now returns `research_intents_use: "explanation_only"` and a note that intents are not searched. A plan's searches are its stored `research` (objectives, queries and `goal_scope`) |
| R7 | Measure before switching | **Offline only:** recorded responses, same drafted count (3 searches). Share of kept signals inside the goal (Midwest, logistics): **2 of 5 with goals off, 4 of 5 with goals on**. These responses are synthetic and show the mechanism, not live accuracy. The live comparison still needs a TEST Firecrawl key and approval |

---

## 3. Tests (offline, $0)

**`tests/edge-functions/_shared/lisa/unifiedResearchPlanning.test.ts`: 25 tests.** Scenarios live in `unifiedResearchScenarios.ts`.

| Business | Brain | Goal | Result |
|---|---|---|---|
| **DockFlow** (dock scheduling) | Manufacturing + Logistics, US; trigger "Opening a new warehouse" | "Win logistics customers in the Midwest by March" | expansion → **`logistics company opening a new warehouse Midwest`**; hiring and funding unchanged (`manufacturer … United States`) |
| BrightChart (dental software) | Dental practices, US | "Sign 20 dental practices in Texas this quarter" | all three declared categories narrowed to Texas (`dental practices opening a new dental clinic Texas`) |
| VaultLine (credit-union security) | Credit unions, US; excludes Cryptocurrency | "Win 5 credit unions in Ohio by Q2" | technology and leadership narrowed to Ohio (`credit unions switching core banking systems Ohio`) |
| TableTurn (restaurant POS) | Restaurants, UK | "Land restaurant groups in Canada" | Canada is **outside the Brain**: recorded as `outside_brain_scope`, never searched; the queries keep the United Kingdom |
| PeopleLoop (HR SaaS) | Software, Germany | "Close 10 software scale-ups in Bavaria in 90 days" | Bavaria is not recognised. Unknown is not a negative: the queries keep Germany |
| FleetPulse (trucking telematics) | Trucking + Logistics, US | "Win trucking companies in Texas that are hiring by Q3" | the goal's **own trigger** links only hiring (`trucking company hiring truck drivers Texas`); funding and expansion unchanged |

**For each business** (3 tests each):
- the goal narrows only inside the Brain, with the same objectives, count, estimate and categories;
- the categories the goal doesn't link to are byte-identical;
- with the switch off, the plan is byte-identical to the pre-unification call;
- the run sends exactly the stored queries, also on a later day, and no query carries a scan-time `focus`.

**Cross-cutting tests:**
- **Precedence:** "Watch US manufacturing companies in Texas…" keeps the user's words; the goal is recorded as `plan_states_it`.
- **`goalScopeFor`:**
  - the soonest goal wins;
  - content goals are ignored;
  - an excluded industry is never a segment;
  - an industry the Brain doesn't search, or a place outside its geography, is recorded, not searched;
  - the switch is parsed strictly.
- **Model refinement:** a rephrasing that drops the place or segment is refused, and the count never grows.
- **Legacy plan:** it runs the seven templates of reconciliation §2, unchanged.
- **R7:** the offline measurement above.
- **R5:** the single LISA vocabulary is pinned.
- **R4:** the scan-time path is gone.

**Regression (merged tree, after all changes):**

| Check | Result |
|---|---|
| Edge functions | **11,317 passed, 0 failed** |
| Deno frontend | 945 passed, 0 failed |
| Node render tests | 16 passed, 0 failed |
| ESLint ratchet | 1,259, equal to the baseline (see note) |
| tsc ratchet | 23, equal to the baseline |
| `deno check` on all nine functions | all clean: company-brain-memory, pilot-chat, lisa-monitor, run-monitoring-scan, run-radar-scan, daily-brief, run-agent, lead-pipeline, agent-collaboration |

The strategic line brought seven findings into the merged tree: `no-explicit-any` in two Supabase client fakes (three findings) and in two tests, plus a doubled `!!` in one test. Those lines are annotated (`eslint-disable-line`, next to their existing `deno-lint-ignore`) or fixed, so the ratchet is at baseline. Behaviour is unchanged.

---

## 4. Costs

| | This work | Per plan, switch on |
|---|---|---|
| Firecrawl / Apify / LeadOcean / model | **$0**: nothing called | **No change.** The goal changes words; the drafted search count, and so the approved estimate, is identical (tested for all six businesses) |
| Model refinement | not called | unchanged: `LISA_RESEARCH_MODEL` is off; when on, it is one planning call per draft, as before |

---

## 5. Remaining limitations

1. **Live accuracy is unmeasured.** R7 used synthetic recorded responses. Turning the switch on should wait for the live comparison at the same drafted count, which needs a TEST Firecrawl key and approval.
2. **Goal parsing is W1's.**
   - Places it doesn't know (Bavaria, Queensland) fall back to the Brain's geography.
   - "Scotland" reads as the United Kingdom.
   - Some industry phrases aren't recognised ("dental group"), so the Brain's own segment is kept.
   - All of these fail safe (never wider), but the goal narrows less than a person would expect.
3. **Profile goals only at draft time.** pilot-chat reads `profile.goals.*` and `founder.first_help_goal`. Goals stored as memory items (`goals` and `sales_priority`) need the shared loader at draft time, which isn't wired.
4. **One goal per plan.** The soonest goal that narrows anything. Several goals are not blended, so as not to change the count.
5. **Regions are searched as a phrase**, such as "Midwest". Whether news uses the phrase, or state-level queries (R3b) find more, is part of the live measurement.
6. **Two trigger vocabularies remain** for different jobs: search uses LISA's reader, strategy uses W1's concepts. Unifying the tables is an owner decision.
7. **Only new drafts are affected.** Existing approved plans keep their stored queries; a plan with no research block keeps its legacy templates. Re-drafting is a person's choice.
8. **Not yet on the integration line.** It lives on `claude/lisa-research-unified`, the integration line plus the strategic line plus these changes. Merging it into `claude/agentory-intelligence-integration`, or anything else, needs separate approval.
