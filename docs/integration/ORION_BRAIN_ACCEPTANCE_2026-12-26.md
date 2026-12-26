# ORION + Company Brain acceptance, 2026-12-26

**Not deployed.** Fixes and tests are on `claude/agentory-audit-roadmap-64uq8n`, and in the release candidate at `2e604109` on `claude/pre-apify-rc` (`RELEASE_CANDIDATE.md` section 13). Brain TEST still runs `d39f43d0`. No provider, model, LISA scan, migration, secret or flag change was made, and no feedback was written to Northwind.

## Revisions tested

| Part | Revision |
|---|---|
| Backend deployed to Brain TEST | `d39f43d0` (`RELEASE_CANDIDATE.md` section 12) |
| Frontend | `claude/agentory-canonical` `c7dbc498`: contains `d39f43d0`, functions identical, differs in Signals / dossier UI only |
| Fixes | `d39f43d0` + this change; it applies to `c7dbc498` without conflicts, and the UI tests and build pass there |

## Three kinds of evidence

- **Deterministic:** real Postgres 17 + PostgREST 12.2.3 and the production functions; model replies are fixed strings given to the real checkers.
- **Hosted:** done by the release session on Northwind (`d39f43d0`), not repeated here: this session has no Brain TEST access.
- **Model quality:** none. The Northwind meter is over its ceiling.

## What works on `d39f43d0`

| Requirement | Evidence |
|---|---|
| Context, ICP, rules, expiry and approved memory reach agents | `companyBrainAcceptance`, `companyBrainMemory*` contracts |
| Waiting, rejected, retracted memory has no effect | same, plus `orionBrainLearningLoop` test 3, which compares ORION's whole text before and after |
| Roles, approval, workspace isolation, replay, append-only history | `companyBrainMemory`, `brainDecisionEvents` contracts |
| ATLAS qualified / pending / rejected | `orionStoredAtlasQualification`, `orionD2Reads`, loop test 1 |
| Cards cite their own evidence, date the trigger, say what is missing | loop test 5 (passes on `d39f43d0` too) |
| Two decisions suggest nothing; three stated reasons make one suggestion; no duplicates; a person must approve | loop test 1, `brainDecisionEvents` |
| Hosted: a decision is recorded with its trigger; the approval token is refused when malformed | H5, H5b |

## Defects found and fixed

`tests/db-contract/orionBrainLearningLoop.contract.test.ts`: 4 of its 5 tests fail on `d39f43d0`; all pass now.

| # | Severity | Defect | Fix |
|---|---|---|---|
| 1 | High | **ORION chat recommended companies the Brain excludes.** It matched exclusions against the lead's text, not the stored account industry or place, and never read exclusions stated in the profile. The daily brief already used the account industry for approved exclusions | `brainExclusionFor` (reuses the existing merged exclusion list); ORION's lead read also selects `accounts.location` |
| 2 | High | **Nothing caught it.** The ranked list, reply check and fallback text did not know about exclusions, so the fallback itself offered an excluded company as "verified eligible" | Excluded companies go to the last tier beside rejected ones: listed, labelled, never offered |
| 3 | High | **Approved "place" and "size" preferences did nothing.** The person approved a ranking change that no ranking read | Place uses the stored location; size bands are applied |
| 4 | Medium | **Default search terms were presented as the customer's own.** For a software seller the compiler adds funding and sales-hiring events; ORION treated them as "a buying trigger you declared", which also outweighed an approved "that event doesn't matter" | Only stated triggers count. `STRATEGY_VERSION` is now `bstrat2` |
| 5 | Medium | **"Strong buying trigger" on a card could never count**: card decisions stored no trigger | The trigger of the event that lead came from is recorded |

## Still incomplete (not changed)

1. **Learning is not visible yet.** `AGENTORY_ORION_GOAL_ORDER` is off by default, so an approved preference is recorded as what would move, and the ranking stays. Owner decision.
2. **Even when on, learning only orders companies with the same verification tier and the same stored fit.** A workspace whose fit scores all differ will see no change. This is the agreed rule; check Northwind's stored fits before the demonstration.
3. **"Right buyer" / "Wrong buyer" on a card teach nothing**, although the card thanks the user: ORION's cards hold no person. Hide the two chips or change the message (frontend; Account 2's branch).
4. **Invented facts are not caught by code.** A simulated reply saying a company "raised $40M and has 900 employees" passed both checks. The cards beside the reply are built from stored records and stay correct. Measure this in the model evaluation before adding a rule.
5. Recommendation cards need at least two held companies; with one, ORION answers without them.
6. A geography exclusion matches the stored place's words: excluding "Texas" does not match a place stored as "Austin, TX".

## Blocked until the model budget is available (about 2027-01-01 06:40 UTC)

H6 and H7 of the release plan, and:

1. ORION's wording: why it matters, why now and next step match the card, with correct citations.
2. Whether real replies invent facts or urgency, and how often the check has to regenerate or fall back.
3. A question naming an excluded, pending or rejected company.
4. The loop on TEST with real decisions by the team (not artificial ones).
5. The daily brief's wording.

## Regression with the fixes

| Suite | Result |
|---|---|
| Edge functions | 11,330 passed, 0 failed |
| Database contracts (all 59 files) | 568 passed, 0 failed |
| Frontend, this branch / on canonical | 958 / 984 passed, plus 16 Node; 0 failed |
| Types / lint | 23 / 1,258, unchanged |
| Function type check | Pass: `pilot-chat`, `company-brain-memory`, `daily-brief`, `lead-pipeline`, `lisa-monitor`, `run-agent` |
| Production build on canonical | Pass |

## For Account 2 and Codex

- Shared files touched: `evidence/retrieve.ts` (one more column), `evidence/answer.ts`, `orionAssessmentReadModel.ts` (one optional field), `companyBrainCompiler.ts` (two constants exported, no behaviour change). No remote branch had newer function changes when this was made.
- Eleven functions bundle a changed file, but only `pilot-chat` and `company-brain-memory` behave differently, so only those two need deploying. `RELEASE_CANDIDATE.md` section 13 lists the rest.
- No migration, secret or flag is needed to deploy.
