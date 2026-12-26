# Goal matching, learning order and ORION quality, 2026-12-26

**Not deployed.** Everything here was measured offline: no model, provider, LISA scan, migration, secret or flag change. It does not measure ORION's writing; that needs the live plan in [`../orion-quality/LIVE_ACCEPTANCE_PLAN.md`](../orion-quality/LIVE_ACCEPTANCE_PLAN.md).

## 1. Hosted acceptance

Account 2 deployed `2e604109` to Brain TEST and A1-A4 passed with no spend (release record, section 14, `04b31304`). No acceptance failure to resolve. Not covered there: a signed-in chat message.

## 2. The goal-match contract

Before: any shared word of five or more letters. "within" and "United States" were enough.

Now one rule, `_shared/brainStrategy/goalMatch.ts` (`gmatch1`), for LISA scoring, ORION's cards and order, and the shadow record:

| Level | Meaning |
|---|---|
| `served` | In the goal's market **and** shows one of its buying triggers. The only level that earns LISA's +10 |
| `market` | In the market; no named trigger is current |
| `unproven` | Something fits, nothing contradicts, part of the market is not known |
| `no` | Contradicted, or a goal about something else (content, hiring, competitors) |

Industry must be proven. A place alone is not a market. A place or size the goal states must be proven. Triggers are the goal's own, else those the Company Brain declares. It ranks and explains; it never rejects.

### Results

A claim is right when the labelled answer is "relates to this goal". Pairs are headline x goal.

| Set | Pairs (yes) | Word rule: right / claimed, recall | Contract: right / claimed, recall |
|---|---|---|---|
| Development (24 fictional), first reading | 96 (16) | 3 / 14, 19% | 5 / 5, 31% |
| Development, final | 96 (16) | same | 16 / 17, 100% |
| Holdout 1 (49 real headlines), **first reading** | 196 (20) | 3 / 20, 15% | 1 / 1, 5% |
| Holdout 1, after the fix below | 196 (20) | same | 9 / 9, 45% |
| **Holdout 2 (35 real headlines), first reading** | 140 (16) | 0 / 23, 0% | **7 / 7, 44%** |

- **Holdout 2 is the number to use.** Its labels were frozen by hash after the contract was committed and before it read the headlines. Final code gives the same result.
- Holdout 1 stopped being unseen after its first reading. The fix it led to ("Acquire 20 customers" was read as an acquisition event) was visible in the development set too.
- **Limits:** the same author wrote the labels and the rule. 16 claims without an error is a small sample. Headlines only: LISA also has page text, so live recall should differ.
- **What it misses:** about half, nearly all because the headline names no industry ("Crossland Construction" is read, "McKinstry" is not) or no readable place. These are reported as not known, not as a no.
- **Known error:** a university's degree "in manufacturing" is read as a manufacturer.

### The 25 hosted signals (Account 2's labels)

| | Word rule | Contract |
|---|---|---|
| Signals related to a goal | 16 | 20 |
| Of the 5 useful signals | 3 | 4 |

**The contract does not reduce matches here, and this set cannot show precision:** almost all 25 are US manufacturing expansions, which is Northwind's stated market and trigger. The remaining problems are company size and weak evidence (7 of the 20), which Account 2's size hint and verification work address. No goal states a size.

### Defects fixed on the way

| Defect | Effect |
|---|---|
| "competitors" (plural) was not recognised | Northwind's competitor goal was unread |
| "Acquire customers" read as an acquisition event | Its main goal could never be served |
| Industry words matched inside other words; vendors read as their customers' industry | Wrong markets, and lessons filed under the wrong industry |
| Approved preferences about some industries applied to nobody | Approved feedback without effect |
| ", in" read as Indiana; "Latin America" as the US | Wrong places |
| ORION guessed the event type from words and ignored its age | A year-old expansion counted as a current trigger |
| A card said "no current buying trigger is stored" beside a recent event of a kind nobody named | Contradictory card |

## 3. Learning and ordering

`AGENTORY_ORION_GOAL_ORDER` is off and stays off.

| Claim | Evidence |
|---|---|
| Approved feedback changes the ranking with the switch on; with it off it is only recorded | `orionScenarioQuality` (learning), `orionBrainLearningLoop` test 1 |
| Waiting, rejected and retracted memory changes nothing | loop test 3: ORION's whole text is compared |
| It never adds or removes a company | every scenario compares both settings |
| Exclusions, rejected and pending companies stay out, even with a fresh trigger and an approved preference | scenario `dist-gates`, loop test 4 |
| A higher stored fit is never overridden; a served goal outweighs a preference | `orionScenarioQuality` (learning) |

**Limit:** it only orders companies with the same verification tier and the same stored fit. If Northwind's fits all differ, switching it on changes the wording but not the order.

## 4. ORION scenarios

Nine scenarios in `scripts/dev/orion-quality/scenarios.ts` (manufacturing 2, distribution 2, field services 2, contracting 3): priority, freshness, place, contradicted and incomplete evidence, stale verification, pending-only, rejected-only, and gates.

- **Deterministic, run here:** which companies are offered, their order, goal level, freshness, citations, next step and approval. All pass.
- **Model quality, not run:** each scenario carries the question and what a good reply must and must not say.
- **Known gap:** an invented fact beside true ones ("raised $40M") passes the reply checks. Only the live evaluation can measure how often it happens.
- With no verified company, ORION may list pending ones, but must call them pending.

## 5. Cross-agent

`orionLisaContract.test.ts` runs LISA's real writer into ORION's real reader: event type, date, source and company arrive unchanged; computed dates never become event dates; contradicted events are never a reason to act; ATLAS's verdict decides who is offered.

Trial merge with `claude/lisa-atlas-quality` (`282d9246`): no conflicts, edge tests pass, and Account 2's offline benchmark runs (replay 20/26 found). The merge was local and was not pushed.

**For Account 2**
- Overlap is `lisa/relevance.ts` only: the goal block and `goalSubject()` are ours; the size hint and next step are yours.
- The reason still starts "Relates to your goal:", so your benchmark's check keeps working.
- `lisa.category` is now read by ORION. It must stay one of the six collected trigger types; a test enforces it.
- Yours to decide: the +20 industry match in `relevance.ts` still matches parts of words, so "Field Services" never matches an HVAC company. `industryRelation` in `concepts.ts` would fix it.
- Your frozen `fresh-labels.json` was not opened.

## 6. Regression

| Suite | Result |
|---|---|
| Edge functions, this branch | 11,350 passed, 0 failed |
| Edge functions, trial merge with Account 2 | 11,372 passed, 0 failed |
| Database contracts (all 59 files) | 568: 567 passed, 1 failed on goal wording. The wording was corrected; all 147 Company Brain and ORION contracts then passed |
| Frontend | 958 passed, plus 16 Node; 0 failed |
| Types / lint | 23 / 1,258, the existing baseline |
| Function type check | Pass for all 14 functions; `lisa-monitor`, `pilot-chat` and `lead-pipeline` also on the trial merge |

## 7. Release

- **Behaviour changes in** `pilot-chat` (cards, order), `lisa-monitor` (goal points and reasons) `company-brain-memory` (which industry a decision is filed under) and `agent-collaboration` (re-scores signals for the weekly LISA reports).
- Ten more functions bundle a changed file without using the changed behaviour; all 14 type-check.
- **Release:** combined with the LISA/ATLAS work and pinned at `857740db`; see `RELEASE_CANDIDATE.md` section 15 for the functions, checks and rollback. `agent-collaboration` was not installed on TEST at the last check, so it is not in that deployment.
- No migration, secret or flag.
- Goal scores stored on existing signals keep the old rule until LISA sees them again.
