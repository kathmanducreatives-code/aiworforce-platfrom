# Routing and mission-construction correction (2026-12-16)

Branch `claude/routing-mission-correction`, based on `claude/m0-foundation` at `f1a5adfb`, so all of M0 is kept: the M-1 migration files, the pipeline store, `lead-pipeline`'s probe and the installer. The deployed `e5853e8e` revision is the reference for the hosted failures. Every file this correction touches is byte-identical between `e5853e8e` and `f1a5adfb`.

Offline only. No deployment, migration, secret change, flag change, paid model call or provider call was made.

## 1. Root causes

| Hosted finding | Root cause | Where |
|---|---|---|
| **S2**: the same prompt first built an ATLAS verification mission, then on retry got a direct ORION answer | (a) Chat Brain's ask vocabulary had one kind, `qualify`, covering both judging fit and gathering new evidence. Its prompt also said held companies may be ranked from what is held only when already *verified*, which pushed "which of our leads best match our ICP" towards `research`. (b) Nothing checked the reading afterwards: a `research` part over saved leads went straight to ATLAS verification. The model's choice between `research` and `read` varied between attempts, so the route varied too. | `chatBrain.ts`, `understandingCompleteness.ts`, `workforce/normalizeParts.ts` |
| **Test 6**: identity resolution and verification each appeared twice | The mission builder added "resolve identities, then verify" for **each** research ask, without checking which companies the ask was about. | `workforce/route.ts` (`missionDecision`) |
| **Test 6**: no decision-maker step | There was no capability for it. Any research after a discovery became company verification, including research about people. | `workforce/route.ts` (`classifyPart`) |
| **Test 6**: $0.25 verification allowance became $0.50 | One fixed estimate per verification step, multiplied by the duplicated steps. | `workforce/mission.ts` |
| **Test 6**: ORION depended on the duplicated branches | The builder remembered only the *last* verification step, so ORION depended firmly on the first and softly on the second. With Apify missing, ORION would have waited forever on a blocked step. | `workforce/route.ts`, `workforce/mission.ts` |
| **Test 5**: requested roles not visible | The plan builder read only industry, location and size from the request. Hiring searches never used roles, and job titles came only from the Company Brain. | `monitoringPlan.ts`, `lisa/collectors.ts`, `lisa/pipeline.ts`, `lisa/fixtureMode.ts` |
| **Test 5**: 9-credit estimate with the job-posting provider unavailable | The source list showed only "Job postings — not configured", although LISA's news searches for hiring run without it. The estimate was a fixed allowance per category (3 searches), not the searches LISA's planner actually produces. | `monitoringPlan.ts` |

## 2. Corrections

### Analysis of held records is not acquisition (S2)
- **New ask kind `assess_fit`.** It covers judging, ranking or comparing how well records the workspace already holds fit the ICP, and saying what evidence is missing. `qualify` is narrowed to gathering *new* evidence: an explicit "verify / check / research / enrich", or companies this same message will find.
- **Prompt rule.** Held companies can be assessed from what is held even when unverified. Reporting missing evidence, or recommending verification, is not a request to verify.
- **Deterministic correction in `normalizeParts`, step 0.** A `research` part is rewritten to `read` when all of these hold:
  - it references only held records (a saved set or an earlier result);
  - nothing this message discovers comes before it;
  - every ask pointing at it is analytical (`use_existing`, `assess_fit`, `evaluate_recommend` or `opinion`).

  The rewrite is recorded in the trace (`routing_trace.part_rewrites`), and the trace now also records which part each ask points at (`completeness.ask_parts`).
- **What stays the same.** An explicit `qualify` ask keeps research. A reading without an ask inventory routes exactly as before.
- **Completeness check.** Judging the fit of companies this message will find still counts as checking them (research, after the discovery).

### Mission construction (Test 6)
- **New ATLAS capabilities.**
  - `decision_maker_discovery`: work about people, or with a role filter, over companies earlier in the mission or held records.
  - `contact_verification`: only when explicitly asked, after the decision-maker step it checks.
- **Built once per set of companies and research scope.**
  - A set of companies is either what one discovery finds (each part keeps its own set, even when two parts share one LISA scan) or the held records a part references.
  - Identity resolution is shared within a set. Verification is shared only when its required events, freshness, evidence and filters match.
  - Decision-maker steps are keyed by set and roles.
  - Different sets of companies, evidence or freshness stay separate steps, each with its own cap. Equivalent asks share one step, so the allowance is counted once.
- **Dependencies follow the requested outcome.**
  - *Decision-makers*: firmly on company identities; firmly on verification only when the reading orders them after it, otherwise softly (verification labels the result).
  - *Contact checks*: firmly on the decision-makers.
  - *ORION*: firmly on discovery and softly on ATLAS's evidence, so it proceeds labelled. Firmly on verification when the requested outcome demands verified evidence (an evidence or condition qualifier saying "verified" or "confirmed").
  - *Analysis of held records*: needs no discovery.
- **A firm dependency that is blocked now blocks its dependent visibly**, naming the step. It is neither skipped nor left waiting forever. Verification keeps its own rule and reports its own Apify blocker.
- **One ORION step, "Evaluate and prioritise"**, for one logical outcome. A second, explicitly separate ORION ask in the same message stays its own step. A later ask that analyses ORION's result was previously dropped from the mission; it is now kept.
- **Roles for decision-maker steps.** The user's roles come first. Generic words ("decision-makers", "contacts") don't count as roles, so the Company Brain's buyer persona titles are used, marked as editable defaults. A non-blocking role question is then not asked.
- **Unavailable capability.** On Brain TEST, finding people and checking contacts has no deployed service (run-lead-action is not deployed; `peopleCapability` defaults to `not_deployed`). The step shows **blocked** with that reason, no price and no promise to run. If the capability becomes available, the step still needs its own approval.
- **Missions only for this work.** Work about people always becomes a mission (even with a single agent), so its availability and roles are shown, never the old "Scout will search…" promise. The Apify note in a mission's unknowns now appears only when a step is actually blocked by Apify.

### LISA hiring (Test 5)
- **Roles are kept end to end.** Requested roles (role filters, plus the requirements' role terms, without generic words) are:
  - stored in the plan's `scope.roles`;
  - used as the plan's `job_titles` in place of the Brain's titles;
  - carried to the scan by `watchFromPlan`, the collect context and the hiring searches (one per role);
  - used as the job-posting search keywords.
- **Hiring has two sources, listed apart:** "Hiring announcements in news, press and company pages (LISA)", which runs, and "Job postings (dedicated job-posting provider)", which isn't available on Brain TEST. The reply no longer says hiring won't be collected when only job postings are missing.
- **The estimate is computed with LISA's own query planner** (`planQueries`, the function lisa-monitor sizes its run with), within the user's cap. With LISA's provider unconfigured it is 0.
  - Examples: hiring with 2 roles → 2 searches + 6 reads = 8 credits; without roles, 1 industry → 1 search.
  - The plant-only expansion plans in the LISA acceptance tests now estimate **2** searches, which is what LISA runs, instead of 3. The user's cap of 3 is still stored in `scope.max_searches`.

### Acceptance diagnostics
- **New `scripts/test-project/brain-test/routing-acceptance.sql`** (read-only).
  - Assigns every prompt since `:since` to a family by its key words, so wording can vary: S2, explicit verification, Test 6, decision-makers only, Test 5.
  - Numbers attempts within each family and shows asks, parts, rewrites, route, mission steps and allowances.
  - Grades PASS/FAIL on the **first attempt only**; retries are listed as "not counted".
  - Rehearsed locally: a failed S2 first attempt plus a successful retry is graded FAIL with "1 retry not counted".
- **`lisa-planning-acceptance.sql`** now grades the first attempt, not the latest. Its Test 5 and 6 patterns now match both the runbook wording and the wording submitted on Brain TEST.

## 3. Safeguards kept
- Every approval gate is unchanged: LISA plan approval and Run once, ATLAS discovery Start, the verification plan, and a separate approval for any people step.
- No paid step runs from chat. `read` parts still cannot reach a provider; the S2 rewrite only ever removes spend.
- Workspace isolation and evidence authority are untouched, and handoffs still carry references only.
- Mandatory eligibility rules are not changed: ICP qualification isn't made a universal gate for decision-maker research, nor removed where the reading asks for it.

## 4. Deployment scope (not approved; for the next approval)
Using the functions' real import graph (`deno info`):

| Function | Changed files in its bundle | Action |
|---|---|---|
| `pilot-chat` | chatBrain, understandingCompleteness, normalizeParts, route, mission, routingTrace, monitoringPlan, lisa/collectors, pipeline, fixtureMode, types | **deploy** |
| `lisa-monitor` | lisa/collectors, pipeline, fixtureMode, types | **deploy** (role-aware hiring searches and job keywords) |
| `daily-brief`, `agent-collaboration` | `lisa/types.ts` only, where the one change is an optional field (no runtime change) | no deploy needed; `deploy-status` against the new ref may list them as differing |
| `lead-pipeline` | none | unchanged; still waits on ATLAS's readiness confirmation |

None of M0's 9 changed function files (`e5853e8e..f1a5adfb`) is in the `pilot-chat` or `lisa-monitor` bundle. So deploying those two from this branch ships `e5853e8e` plus this correction only. No migration, secret or flag is involved.

## 5. Limitations
- **S2 still depends on the model's ask labels.** If Chat Brain labels "which best match our ICP" as `qualify` instead of `assess_fit`, the request stays research and builds an ATLAS step, as before. The prompt now separates the two kinds explicitly, but how consistently the hosted model follows it can only be measured with hosted repeated runs (bounded planning-model calls), which need approval.
- **Recognising a verified-only requirement** relies on the qualifier text containing "verified" or "confirmed". There is no structured flag for it yet.
- **Finding people stays unavailable on Brain TEST** until a people service is deployed. That is out of scope here.
- **Job-posting provider costs** are still not part of a plan's estimate when that provider is configured (unchanged; it isn't configured on Brain TEST).
- **ORION's ranking still leans on stored fit scores.** This is an expected M1/M2 limitation and not addressed here.

## 6. Test results (offline, this revision)
| Suite | Result |
|---|---|
| Edge (Deno) | 10,892 passed, 0 failed (was 10,865; +27 new: `routingCorrection.test.ts` 25, `routingCorrectionPilotChat.test.ts` 2) |
| UI | 930 / 0 |
| Node | 13 / 0 |
| Infra / deploy-safety | 341 / 0 |
| Contract lane (Postgres 17 + PostgREST, includes the M-1 suite) | 542 / 0 |
| `deno check` of pilot-chat and lisa-monitor | clean |
| ESLint on changed files | no new findings (the 27 `no-explicit-any` hits in `pilot-chat/index.ts` are identical at `f1a5adfb`) |

**Updated expectations** (intended changes, each listed here):
- ORION's evaluate and prioritise are one step: 4 instead of 5 mission steps in `workforceMission`, `workforceRouting` (11, E4, E5), `workforcePilotChat` and `understandingCompleteness`.
- Plant-only expansion plans estimate 2 searches (what LISA runs) instead of 3: `instructionPrecedence`, `instructionUnderstanding.e2e`, `lisaOrionCoexistence.e2e`. The user's cap of 3 is still asserted on `scope.max_searches`.
