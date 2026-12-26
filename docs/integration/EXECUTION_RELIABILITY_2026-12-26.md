# Execution reliability and discovery validation, 26 December 2026

Branch `claude/execution-reliability`, based on `c185dda8`. Nothing was deployed, bought or enabled. Pilot stage 1, approved later the same day, recorded one failed check on one saved lead on TEST. Production was not accessed.

## Release readiness

| Item | State |
|---|---|
| Approval lifecycle fix | Ready for review. Not deployed |
| ATLAS consumer-exclusion fix and qualification tests | Ready for review. Not deployed |
| ATLAS pilot, stages 1 and 2 (saved companies) | Blocked by Apify billing. Stage 1 was approved and tried; $0 of Apify spent |
| ATLAS pilot, stage 3 (discovery) | Not ready: needs a deployment and three switches |
| LISA live accuracy claims | Not ready: the sealed set has not been run and five triggers have no live data |
| Opportunity scoring | Waiting for the owner's decision on Account 1's proposal |

## Completed

**Approvals (`ac7ee430`).** The reported fault was real: approving a paused task said "done" and nothing continued. The saved approval and the code that reads it used different field names.
- Approving now starts the remaining work once. Repeated or simultaneous approvals do not start it again.
- Rejecting cannot overwrite finished work. Failures are recorded and never re-sent automatically.
- A spent model budget leaves the approval waiting.
- Approvals saved before this fix cannot be resumed safely. They return a clear message instead of a guess.
- 41 tests cover approval, resumption, repeats, cancellation, failures and budget.

**ATLAS (`94c52b8d`).** 15 qualification scenarios, each changing one fact about a company that otherwise fits: 1 qualified, 4 rejected, 10 held for review, all as expected.
- Contacts are looked up only for a qualified company. A model cannot choose a contacts-first strategy, tested for every strategy it can name.
- Found and fixed: with Northwind's "Consumer Retail" exclusion, no discovered company could ever qualify, because the website that answers it was never read.
- Plans: [PILOT_PLAN.md](../benchmarks/lisa-atlas-quality/PILOT_PLAN.md).

**LISA.** A new sealed set of 78 articles, with a tested scorer. No engine has read it: [SEALED_BENCHMARK.md](../benchmarks/lisa-atlas-quality/SEALED_BENCHMARK.md).

**Scoring.** Account 1's proposal was reviewed, not implemented. Two changes are requested: [reply](OPPORTUNITY_SCORING_REPLY_2026-12-26.md).

## Unresolved

| Blocker | Owner |
|---|---|
| Account 1's proposal, and whether a provider's label may exclude a company | Owner |
| Apify refuses all runs: "Too many outstanding invoices" (found in pilot stage 1) | Owner, in Apify billing |
| Pilot stages 2 and 3, companies and limits | Owner |
| Website reading in the lead pipeline is outside the $0.25 monthly model ceiling | Owner decision, then Account 2 |
| No stored LISA signal is linked to a saved company, so buying intent will be unknown | Account 2 |
| Approved tool actions such as sending email have no executor. They now say so and stay unsent | Later work |
| If the server stops between claiming a plan and starting it, the plan stays "executing" and needs a person | Later work |
| `run-agent` and `approve-and-continue` are not deployed on Brain TEST, so the approval fix has only been tested offline | Next deployment |
| Two earlier rules still need a decision: two-source industry, and label-only industry on saved leads | Owner |

## Deployment notes, for when it is approved

- `run-agent` and `approve-and-continue` must go together. The first writes what the second reads.
- `lead-pipeline`, and every other function that uses the shared eligibility code, takes the ATLAS change.
- No migration, no new switch, no new secret.
- `src/lib/orchestration.ts` changed slightly, to show the server's message. The design branch should take this when it merges.
- Rollback for the functions now on TEST: `857740db`.


## Regression

| Suite | Result |
|---|---|
| Backend and engine tests | 11,453, all pass (see note) |
| Frontend tests | 958 and 16, all pass |
| Database contract tests | 567 of 568 pass. The one failure (`fencedWrite.contract.test.ts:122`) also failed in the last release run |
| Type check, changed functions, production build | Pass, 23 known type findings, unchanged |
| Lint | 1,258 findings, baseline 1,259 |
| Test merge with the design branch `7286ee7f` | No conflicts. Not merged |

**Note:** five tests in `startupSourceOrdering.test.ts` fail when the file runs without certain other files. The older release checkout `04b31304` does the same. They failed in one of today's groupings and pass in the last release's grouping. This hides nothing here, but the file should set up its own state.
