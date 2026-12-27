# Opportunity intelligence: audit and proposal

**Status: approved and implemented on the work branch, 2026-12-26. Not deployed.** Sections 1 to 7 are the approved proposal; [section 8](#8-what-was-implemented) records the result and every difference from it.
Baseline: release `857740db`, preflight findings `c185dda8`. Related: [comparison results](COMPARISON.md), [shared contract for Account 2](SHARED_CONTRACT.md).

## 1. Summary

- The number shown as company fit is an outreach-order score. A founder title adds 30 points and a listed phone adds 8.
- Most of what is needed already exists. ATLAS and D2 (Account 2's stored-company assessment) already separate eligibility, preferences, signals and buyers. ORION reads that assessment but does not order by it.
- The proposal adds one small module that keeps the five answers apart and makes one decision. ORION orders by it. There is no new score, table, migration, model call or feature flag.
- Offline, today's order meets 2 of 8 scenarios and the proposed order meets 8 of 8. Changing only the person on file changes today's order or ties for 26 of 31 companies, and the proposed order for none.

## 2. Audit

### How a company is scored today

| Step | What happens | Where |
|---|---|---|
| Company Brain | Supplies industries, exclusions, buyer personas, goals and approved preferences | `companyBrainAgentViews.ts`, `brainStrategy/` |
| ATLAS eligibility | Checks required rules: eligible, pending or ineligible. Unknown stays pending | `candidateEligibility.ts` |
| ATLAS discovery rank | Adds points for title, phone, industry words and signals. Its own header says "ordering only, never admission" | `leadPipeline/ranking.ts` |
| **Saving** | **Writes that rank into `fit_score`, and its explanation into `reason`** | `leadPipeline/projection.ts:81` |
| LISA | Scores each signal on industry, place, goal, age and sources. ORION uses the event, date and verification, not this score | `lisa/relevance.ts` |
| D2 | Separates eligibility, preferences, trigger, buyer and product fit | `commercial/companyAssessment.ts`, `opportunityScore.ts` |
| ORION | Orders by verification tier, **then `fit_score`**, then name. D2 appears on the card but does not affect the order | `orionRankedList.ts:86` |

### Why titles and phones count as company fit

`ranking.ts` gives a founder or chief executive 30 points, a phone flag 8 and each matching industry word 4. For the Northwind companies that gives 42, 34 or 12, and the company part is always 4. The scorer is reasonable for choosing whom to call. The fault is that saving it as `fit_score` made every later reader treat it as company fit.

These places read it as fit:

- ORION's order and its reply checker.
- ORION's evidence text, which says "(fit N)" followed by the title and phone explanation.
- The executive brief ("fit N/100", 60% of the lead's score).
- The ATLAS hand-off result, where it sets high, medium or low confidence.
- The order in which chat memory loads leads.
- The Lead Library and Company Intelligence screens ("Account fit", its filter and its sort).

`memoryWriter.ts:1167` can also overwrite the same field with a model's ranking, so the column has two meanings.

### Other faults found on the same path

| # | Fault | Effect | How confirmed |
|---|---|---|---|
| 1 | A company D2 proves ineligible is removed from the cards but not from the ranked list | ORION's reply check still accepts it | Comparison, "unsuitable-with-contact" |
| 2 | A contradicted hand-off signal still earns half trigger credit in D2 (12.5 of 25) | A disproven event raises the opportunity score | Direct run |
| 3 | An older hand-off event hides a newer event about the same company | "Why now" shows the old event | Comparison, "stale-signals" |
| 4 | Exclusions are matched against text that includes the contact's title | A manufacturer whose contact is "formerly Staffing and Recruiting" matches a staffing exclusion | Direct run |
| 5 | A required rule with no stored check is absent instead of unknown | D2 can say "meets every mandatory rule" when none was checked. ORION hides this only when no checks exist at all | Direct run and code |

### What can be reused

- **Unchanged:** ATLAS eligibility and verification, rule strength (`criteriaStrength.ts`), D2, the evidence-authority rules, Brain exclusions, trigger dates and windows, persona matching, goal matching, approved preferences, and human approval on every next step.
- **Kept for its real purpose:** `ranking.ts` still chooses which eligible people are worth a phone lookup.

## 3. Proposed design

### Five separate answers

Each has a level and a reason. Unknown is its own level.

| Answer | Levels | Decided from |
|---|---|---|
| Company fit | strong, partial, unknown, weak, not eligible | Required rules and Brain preferences. Never the contact |
| Evidence confidence | verified, partly verified, reported only, none, stale, conflicting | Who established those rules, and whether sources disagree |
| Buying intent | confirmed, reported, not current, unknown | The best event from the last 90 days. Contradicted, old and undated events do not count |
| Buyer suitability | matches (verified), matches (reported), other role, unknown | The title on file against the Brain's buyer personas |
| Contact readiness | ready for review, needs check, blocked, unknown | Stored outreach status and blockers |

### ORION's decision

The first matching row wins.

| Decision | When | Next step |
|---|---|---|
| **Exclude** | A Brain exclusion, a team rejection, a current ATLAS rejection, or a required rule proven to fail | None |
| **Qualify further** | A required rule is unknown, only reported by a provider, out of date or in conflict | ATLAS verifies the company |
| **Prioritize for review** | Eligible, with a current reason to act. No contact is needed | Find or check the decision-maker, then your review |
| **Research** | Eligible, but no current reason to act is known | LISA looks for a signal |

### Order

1. Today's gate: verified, then not verified, then excluded.
2. Decision, company fit, buying intent, evidence confidence.
3. Approved preferences and goals, only between companies that are equal on all of the above, and only when the existing switch is on.
4. Name.

Buyer and contact change the next step, never the position. If the stored evidence does not separate companies, ORION says they are tied.

## 4. Changes

**Account 1**

| File (`supabase/functions/_shared/`) | Change |
|---|---|
| `opportunityDimensions.ts` (new) | The module now in `scripts/dev/opportunity/dimensions.ts` |
| `orionAssessmentReadModel.ts` | Return each rule's result. List a required rule with no check as unknown. Drop contradicted signals (faults 2, 5) |
| `evidence/retrieve.ts` | Read contact title and outreach status by name. Take the rank and its explanation out of the evidence text (fault 4) |
| `orionRankedList.ts` | Order, ties and the reply check use the new key. Proven-ineligible companies become excluded (fault 1) |
| `orionRecommendations.ts` | Best current event wins (fault 3). Cards carry the five answers and the decision. Preference ties use the new key |
| `orionEvidenceContext.ts` | Connect the parts |
| `executiveBriefContext.ts`, `collab/atlasMissionLink.ts`, `memoryReader.ts` | Stop reading the discovery rank as fit or confidence |

**Account 2:** relabel the screens, and fix faults 2 and 5 inside D2 for its other callers. Details are in the [contract](SHARED_CONTRACT.md).

**Not changing:** the database, stored rows, ATLAS eligibility, LISA scoring, prices, budgets, flags, approvals. `fit_score` is still written, so old rows and rollback both work.

## 5. What you will notice

- **Northwind's ten companies become one ten-way tie.** They hold the same company evidence, so this is the honest answer. Useful separation needs ATLAS verification, which is paid and needs its own approval.
- **The live acceptance answer key must be redone** if this ships before Tier 1. The key records today's order.
- **Approved preferences will have more room.** Ties get larger, so the learning switch can move more companies once it is turned on. It still cannot cross a gate or a better fit.
- An industry preference will rarely move anything, because industry already counts in company fit. Size and place preferences will.

## 6. Acceptance criteria

1. Changing or removing a contact's title or phone never changes a company's position, tie, fit, confidence, intent or decision.
2. No excluded, rejected or proven-ineligible company is offered in a card, a ranked reply or the fallback text, whatever its signals, contact or approved preferences.
3. A required rule with no stored check appears as unknown, and the company is not called eligible because of it.
4. Contradicted, old and undated events never lead to "prioritize for review". A newer valid event beats an older hand-off event.
5. A verified company with a current event and no contact is prioritized, and its next step is to find the decision-maker.
6. Conflicting or out-of-date evidence leads to "qualify further".
7. Approved preferences change order only inside a tie, and only with the existing switch on.
8. No ORION prompt, reply or brief calls the discovery rank "fit".
9. All 8 comparison scenarios pass as automated tests against the real ORION path, not only the proposal module.
10. Full regression has no new failures against the `857740db` baseline: edge 11,399, database contracts 568, frontend 958 plus 16, 23 type errors, 1,258 lint findings, goal holdouts 9/9 and 7/7, LISA replay 21/26 with 0 wrong names. Existing tests that assert the old fit order are updated one by one, and each is listed with its reason.
11. No migration, flag, budget, paid call or deployment.

**Rollback:** redeploy `857740db`. Stored data does not change.

## 7. Limits of this evidence

- I wrote both the scenarios and the rules. 8 of 8 shows that the design does what was agreed, not that it picks better prospects.
- The comparison passes rule results straight into the proposal module. Criterion 9 closes that gap during implementation.
- The comparison does not cover fault 5 (a required rule with no stored check). The fix lists the rules a person marked as required in the Company Brain, and needs its own tests.
- The levels use fixed rules, not weights learned from results. There is not enough feedback to tune weights yet.
- Events that the discovery run stored only inside the lead (`raw.agentory_pipeline.signals`) do not count as buying intent. ORION sees LISA's stored signals. Before this change those run events were visible only through the rank's explanation text.
- ORION's prompt holds a limited number of evidence records (at least 8). In a small workspace, a prioritized company's event can be named and dated on its card without an [E#] link. This limit existed before.
- One existing rule stays: if any company is ATLAS-verified, ORION recommends only verified ones. A company proven by its discovery run but never verified therefore waits.

## 8. What was implemented

All eight scenarios pass through the real ORION path, and changing only the person on file moves 0 of 31 companies. Each of the five faults has its own test in `tests/edge-functions/_shared/orionOpportunity.test.ts`.

### Differences from the proposal

| Difference | Reason |
|---|---|
| `orionWorkspaceFacts.ts` also changed | **The audit missed it.** ORION's workspace facts counted "leads with a stored fit score". They now say "outreach rank (contact title, phone, industry words; not company fit)" |
| `memoryReader.ts` keeps its order; only its prompt text changed | That order picks who to contact for "draft outreach to the top 5", which is its real purpose. Pilot's prompt no longer shows it as `fit_score` or repeats its explanation |
| `agent-collaboration/handler.ts` also changed | It reads the fields that now set the hand-off's confidence |
| `decision.next` and the reported-phone input were dropped | The card's next step already carries the first. Nothing used the second |
| A lead with a rejected or closed status and no ATLAS verdict is excluded | This covers "team rejection". **Corrected on integration:** a person's decision or a closed status now beats a positive ATLAS verdict too (section 9) |
| Long ties are written as "tied with 9 others" | Ten names on each of ten rows add nothing |

### Still using the outreach order, on purpose

- "Draft outreach to the top N" and "enrich the top N" in chat pick leads in this order and pass its explanation to the draft writer. Since section 9, only from companies that may be contacted.
- The Lead Library and Company Intelligence screens still say "Account fit" until Account 2 relabels them ([contract](SHARED_CONTRACT.md), section 4).

### Existing tests that changed

| Test | Why |
|---|---|
| `orionRankedList` | Its order came from stored scores. The same six companies now differ by what is established about them. Wording and version updated |
| `orionD1Evaluation` | Unverified companies that only the score separated are now tied. Tiers, counts and rejection rules are unchanged |
| `orionGoalOrder` | The company that stayed on top because of its score now does so because it has a current event |
| `orionRecommendations` | The verified company with a dated, current event moves from third to first |
| `orionScenarioQuality` and its scenarios | Scores removed. The check "a higher stored fit is never overridden" is gone with the score; "a current reason to act is never overridden" remains |
| `companyBrainShadowRecording` | Evidence items no longer carry a score |
| `workforce/orionR11Digest` | New label for the outreach rank |
| `orionBrainLearningLoop` (database) | The leader now has a two-source event instead of a higher score. The trigger preference is tested between two companies that both have a current event, because a preference cannot outweigh having one |

### Regression

| Check | Baseline `857740db` | Now |
|---|---|---|
| Edge tests | 11,399 passed | 11,420 passed, 0 failed (21 new) |
| Database contract tests (real Postgres and PostgREST) | 568 passed | 568 passed, 0 failed |
| Frontend | 958 + 16 passed | 958 + 16 passed, 0 failed |
| Type errors in the frontend project | 23 | 23 |
| Lint errors | 1,258 | 1,258 |
| Goal holdouts | 9/9 and 7/7 right | 9/9 and 7/7 right |
| LISA replay | 21/26, 0 wrong names | 21/26, 0 wrong names |

The three changed functions pass `deno check`. No paid call was made.

### Before a release

- Functions that change: see `RELEASE_CANDIDATE.md` section 17. No migration, secret or flag.
- The live acceptance answer key is redone: `docs/benchmarks/orion-quality/MANUAL_TEST_GUIDE.md`.
- Rollback is a redeploy of `857740db`.

## 9. Found and fixed on integration

The acceptance criteria in section 6 and the limits in section 7 are unchanged. Checking them against a real database found cases the first version did not meet.

| Found | Now |
|---|---|
| ORION never read a person's "Not a fit". Only learning did | The latest decision about a company stands. "Not a fit" excludes it until "Good fit" |
| A positive ATLAS verdict overrode a closed lead | A closed lead stays out. The one exception is ATLAS's own out-of-date rejection, which is checked again |
| An exclusion nobody had checked could still reach "prioritize for review" (raised by Account 2) | "Qualify further", unless ATLAS currently says qualified. A current pending ATLAS verdict also gives "qualify further" |
| No outreach or enrichment path checked eligibility | One gate, `companyGate.ts`, used before every selection |

### The gate

It uses ORION's own ranking rules, so there is one definition of "out": a Company Brain exclusion, a person's rejection, a closed lead, a current ATLAS rejection, or a required rule proven to fail. An unverified company is not out. **If the records cannot be read, nothing starts.**

| Path | When a company is out |
|---|---|
| Chat: draft outreach, enrich, enrich and draft, find decision-makers | Skipped. "Top 5" means the top 5 that may be contacted, in outreach order. The reply names who was left out |
| `orchestrate`, outreach on named leads | Refused before a plan exists |
| `run-lead-action`: research, find decision-makers, find contact details, draft | Refused before anything is charged. The message names the company |
| `unlock-founders` | Refused before credits are reserved |
| PENN draft saving | That draft is dropped; the others keep their own lead |
| Daily brief (shows companies, starts nothing) | A company a person rejected is left out |
| ORION to ATLAS hand-off | Refused for a company a person rejected |

### Limits added

- `lead-pipeline` (Account 2) has its own eligibility check. It does not read "Not a fit" yet: requested in the [contract](SHARED_CONTRACT.md).
- A company known only by name is matched on the exact name or LinkedIn page. A different spelling with no LinkedIn page is not recognised.
- Chat-requested outreach stops at `orchestrate` with "mission_not_compiled" in the current mission mode, before this change as well. So the gate there protects any request that does carry a mission.
- The daily brief ranks a company that matches an approved exclusion lower and says why; it does not remove it, as before. It does not check exclusions written only in the Company Brain profile. Nothing can be sent or bought from the brief without passing the gate.
- A decision applies to a company by domain or saved account. A company with neither cannot be matched.

## 10. A provider's label means "verify first"

**Owner's decision, 27 December 2026.** ORION used to exclude a company when the provider's industry label matched a Company Brain exclusion. Account 2 found 16 of 75 labels wrong. Discovery already treats such a label as a reason to review.

| What matches the exclusion | Result |
|---|---|
| The company itself, its website or a keyword in its name | **Excluded**, as before |
| A place | **Excluded** once ATLAS has verified the headquarters there; a provider's place means "qualify further" |
| A name that differs only by its legal form, or the same name on another website | **Qualify further** |
| Only an industry label, lead text or news text | **Qualify further.** The label is the reason. ORION calls it neither excluded nor eligible |
| ATLAS's current check proves the match | **Excluded** |
| ATLAS's current check rules that exclusion out | Cleared |

- **An older "qualified" verdict does not clear it.** ATLAS must have checked that same exclusion, so a rule added later is checked again.
- **Outreach and paid lookups wait** until ATLAS has checked the company. "Good fit" does not replace that check.
- Such a company ranks below other unverified companies, because its label counts against it.

**Limits**

- ATLAS checks excluded industries, not excluded keywords. A label that matches only an excluded *keyword* stays "verify first" until the rule changes.
- The place and near-name rules were added when ORION and ATLAS were given one shared rule (`SHARED_CONTRACT.md`, section 8).
- LISA's own screening of news events is unchanged.
