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
| Opportunity scoring, Account 2 part | Ready for review, see [Second pass](#second-pass-contract-section-4-and-the-failed-pilot). Not deployed |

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

**Scoring.** Account 1 implemented its proposal at `a352d67e`. Our part is below; open points are in the [reply](OPPORTUNITY_SCORING_REPLY_2026-12-26.md).

## Second pass: contract section 4 and the failed pilot

**Assessment (`commercial/*`).**
- A required rule with no check is pending. If nothing at all was checked, the company is pending, not eligible.
- An exclusion nobody has ruled out also keeps the company pending.
- A contradicted or retracted signal is not a trigger and is not kept as evidence. The notes say why.
- `assessmentInputFromDiscovery` takes an optional `profile`. With it, a rule a person made mandatory that was never listed is added as pending. ORION already does this itself, so it is unaffected.
- Field names and values are unchanged. `ranking.ts` and `projection.ts` changed only in comments.

**Verification errors.** The response has a new `problems` list: provider, step, the provider's reason, what to do, and whether anything was charged. The panel shows it. An unknown charge is never called free.

**Verification limits.** The default limit is now the plan's own worst case, rounded up to a cent: $0.02 Apify and $0.01 model for one company, instead of $0.25 and $0.10. A person can type other limits, up to $1.00 and $0.50. A new limit needs a new plan and a new approval. The monthly model ceiling is unchanged.

**Paused tasks.** TEST has 2 plans and no paused task or approval, so nothing needs repair. If the server stops after an approval claims a plan but before the next task exists, approving again now starts that step once. It waits 15 minutes first, which is longer than a function can run. No screen offers this yet.

**Screens.** On `claude/outreach-order-ui`, cut from the canonical design branch: see `docs/integration/OUTREACH_ORDER_CONTRACT_2026-12-26.md` there.

## Third pass, 27 December 2026: Account 1's requests

**Rejected companies are skipped in ATLAS discovery.**
- When discovery finds a company the team marked "Not a fit", it buys no company record, website, people, signal or phone lookup for it, and does not save it again.
- A company named by its website or LinkedIn page is skipped before the first lookup. One known only by name needs that one lookup to be identified.
- "Good fit" makes the company available again the next time a search finds it. The run's summary names who was skipped.
- If the decisions cannot be read, the run stops with `rejections_unavailable` before any provider is called.
- Matching uses the website, LinkedIn page or provider id, on the saved account or any of its leads. The decisions come from Account 1's `loadTeamRejections`, unchanged.
- Found while doing this: workspace history was read in one request, which the API can cap at 1,000 rows. It is now read page by page.

**Checking saved leads (owner's decision, 27 December).**
- When Agentory picks the companies (a whole discovery, its batches, or the pending ones), rejected companies are left out before the batch is filled. The plan lists them in `rejected_by_team` and the panel names them.
- A company a person selects is still checked.
- If every company is rejected, or the decisions cannot be read, nothing is planned.
- The decision is read when the plan is made. A company rejected after that is still checked if the plan is then approved.

**Card feedback.** Reject, accept, reject again is now three decisions, so the last click stands. A double-click is still one. Each new decision also gets its own "Why?" key, which had the same fault.

**Wording.** "Not a fit" now answers: This company won't be recommended again until someone marks it "Good fit".

## Unresolved

| Blocker | Owner |
|---|---|
| Apify refuses all runs: "Too many outstanding invoices" (found in pilot stage 1) | Owner, in Apify billing |
| Pilot stages 2 and 3, companies and limits | Owner |
| Website reading in the lead pipeline is outside the $0.25 monthly model ceiling | Owner decision, then Account 2 |
| No stored LISA signal is linked to a saved company, so buying intent will be unknown | Account 2 |
| Approved tool actions such as sending email have no executor. They now say so and stay unsent | Later work |
| A plan left "executing" by a server stop can now be continued by approving again, but no screen offers that button | Later work |
| `run-agent` and `approve-and-continue` are not deployed on Brain TEST, so the approval fix has only been tested offline | Next deployment |
| Two earlier rules still need a decision: two-source industry, and label-only industry on saved leads | Owner |

## Deployment notes, for when it is approved

- `run-agent` and `approve-and-continue` must go together. The first writes what the second reads.
- `lead-pipeline`, and every other function that uses the shared eligibility code, takes the ATLAS change.
- No migration, no new switch, no new secret.
- `src/lib/orchestration.ts` changed slightly, to show the server's message. The design branch should take this when it merges.
- Rollback for the functions now on TEST: `857740db`.


## Regression, third pass (27 December, with Account 1's `d1e89ffa` merged)

Backend 11,504, frontend 962 and 16: all pass. Database contracts 581 of 582, with the same known failure as below. Type findings 23, lint 1,258, function checks and production build pass.

`companyGate.contract.test.ts:63` (Account 1) has a type error, so its group only runs with `--no-check`. Its tests pass that way.

## Regression, second pass

Second pass. "Trial merge" is this branch, Account 1's `a352d67e` and `claude/outreach-order-ui` together. It had no conflicts and was not kept.

| Suite | This branch | Trial merge |
|---|---|---|
| Backend and engine tests | 11,461, all pass (see note) | 11,482, all pass |
| Frontend tests | 960 and 16, all pass | 1,021 and 16, all pass |
| Database contract tests | 567 of 568 | 568 of 569 |
| Type check, changed functions, production build | Pass, 23 known type findings | Same |
| Lint, baseline 1,259 | 1,258 | 1,250 |

The one database failure in both is `fencedWrite.contract.test.ts:122`, which also failed in the last release run.

**Note:** five tests in `startupSourceOrdering.test.ts` fail when the file runs without certain other files. They failed in one of this branch's groupings and passed in two others, including the trial merge. The file should set up its own state.
