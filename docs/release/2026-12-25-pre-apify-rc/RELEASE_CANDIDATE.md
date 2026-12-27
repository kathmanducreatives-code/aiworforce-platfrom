# Pre-Apify release candidate (2026-12-25)

> **Live on Brain TEST: `857740db`** on all five functions, deployed 2026-12-26 (section 16). Rollback baseline: `38cfad79`. The status below and sections 1 to 14 describe earlier releases.

Status: **deployed to Brain TEST `jekgwafobrzamoupehnn` on 2026-12-26 with the owner's approval** (results in section 12). Nothing in production.
Spend while preparing this: Apify $0, LeadOcean 0 records, Firecrawl $0, models $0. No secret, flag, ceiling, migration or hosted data was changed.

## 1. What is released

| | |
|---|---|
| Backend and functions | **`d39f43d05369ac38cd4140de44a8121a77f9d12e`** on `claude/pre-apify-rc` |
| Hosted today | `8b49289df142c5d3763280def69d0fb29b1fe2fc` (all four functions below, built 2026-12-24 16:05 UTC) |
| Targeted fixes | `claude/pre-apify-acceptance-fixes` at `d632f982` (pushed) |
| Previous pin | `4dc51f20` (and `ba98acd6`, the same function code). Superseded: it lacks the signal-decision fixes. Do not deploy it |
| Contents | `8b49289d` + industry synonyms and test fix (`58e5f419`) + Refined Titanium (`097780cd`) + `d632f982` + browser-acceptance fixes (`4dc51f20`) + signal-decision fixes (`44ecf99d`, merged without conflicts in `d39f43d0`) |
| Frontend | Not hosted: it runs locally against Brain TEST. This branch has Refined Titanium **without** the signal dossier. The owner chose to include the dossier in the design session (2026-12-25), which merges this commit into `claude/agentory-canonical`; that merge needs its own regression and browser pass before it replaces this frontend. |

The SHA above is what is deployed. It has since been replaced: see section 16.

**Repinned 2026-12-25** from `4dc51f20` to `d39f43d0`, on the owner's instruction. Between the two, the only function code that differs is `_shared/brainStrategy/decisionSubject.ts` and `decisionActions.ts`, bundled only by `company-brain-memory`. The browser code differs in `useSignalReviews.ts` and `signalReviews.ts`, which `claude/agentory-canonical` must also take.

## 2. Functions

Read from the hosted `x-agentory-build` stamps and by building both versions with the deployer's own bundler (`brain-test deploy-status`, read-only).

| Function | Why it must be deployed |
|---|---|
| `lead-pipeline` | Lead save (the foreign-key failure), Apify charge accounting and refusals, company-first routing, website match, outcome wording |
| `pilot-chat` | ORION reads the signal from the lead's provenance; same refusal rules; industry synonyms |
| `company-brain-memory` | Same signal lookup for decision subjects; decisions on LISA signals record the trigger, and match the company to an account by its stored domain |
| `daily-brief` | Same signal lookup in the executive brief |

**Not deployed:** `provider-connections`, `generate-company-brain-draft` (identical bundle). `setup-company-brain` differs from hosted, but no file in it changed since `8b49289d`; the drift is older. `lisa-monitor`, `run-radar-scan`, `workforce-dashboard` contain no changed file. `run-monitoring-scan` gains only the industry synonyms and has no caller on TEST. `run-agent`, `orchestrate`, `provider-discovery`, `enqueue-lead-mission`, `continue-workflow`, `resume-stalled-leads`, `unlock-founders` also bundle the synonyms and are not functions this tool deploys.

Migrations: none. Secrets and flags: none.

## 3. Before deploying

1. Owner: the stored Supabase management token is rejected (401). Create a new one in the Supabase account settings, then store it yourself:
   `scripts/test-env/brain-test store-token`
2. Clean checkout containing `d39f43d0`, with `npm ci` done.
3. `scripts/test-env/brain-test deploy-status --ref d39f43d05369ac38cd4140de44a8121a77f9d12e lead-pipeline pilot-chat company-brain-memory daily-brief` must still say all four are at `8b49289d`. If not, stop: someone deployed in between.
4. `scripts/test-env/d1-spend-snapshot.sh` and keep the output.

## 4. Deploy (only after approval)

One function at a time, in this order. Readers go first: they understand leads saved both the old and the new way, so nothing is misread in between.

```bash
scripts/test-env/brain-test deploy-fn --ref d39f43d05369ac38cd4140de44a8121a77f9d12e --confirm jekgwafobrzamoupehnn company-brain-memory
scripts/test-env/brain-test deploy-fn --ref d39f43d05369ac38cd4140de44a8121a77f9d12e --confirm jekgwafobrzamoupehnn daily-brief
scripts/test-env/brain-test deploy-fn --ref d39f43d05369ac38cd4140de44a8121a77f9d12e --confirm jekgwafobrzamoupehnn pilot-chat
scripts/test-env/brain-test deploy-fn --ref d39f43d05369ac38cd4140de44a8121a77f9d12e --confirm jekgwafobrzamoupehnn lead-pipeline
```

After each: the stamp shows `d39f43d0`, and an unauthenticated POST answers 401. Without `--confirm` the command only prints its plan (checked).

## 5. Rollback

Triggers: a 5xx, a missing or wrong stamp, a sign-in failure, any provider-ledger row during the no-spend steps, or a lead saved for the wrong company.

```bash
scripts/test-env/brain-test deploy-fn --ref 8b49289df142c5d3763280def69d0fb29b1fe2fc --confirm jekgwafobrzamoupehnn lead-pipeline pilot-chat company-brain-memory daily-brief
```

There is no database step. Rolling back brings back the lead-save failure, so do not run a signal hand-off while rolled back. Leads the new code saved stay readable, but the old readers will not show their originating signal.

## 6. Hosted no-spend acceptance

Signed in as the TEST owner. Never press **Run**. Take the spend snapshot before and after; the two must match.

| # | Step | Pass |
|---|---|---|
| H1 | Stamps and unauthenticated POST for the four functions | `d39f43d0`, 401 |
| H2 | Two tabs open, reload both, then switch between them | Both stay signed in; agent statuses load, none stuck |
| H3 | Dashboard, Signals, Lead Library, an old conversation | They load; no 5xx |
| H4 | Open a saved lead and its Workbench from a past run | Rows load; nothing runs |
| H5 | `strategy_run` with a made-up approval token | Refused before any provider call |
| H5b | Save or Ignore one LISA signal with no verdict yet, **not Johnson & Johnson** (section 11) (writes one review and one decision; no model) | 200; the response has `identity`, and `features.trigger` is LISA's category; Learning count up by one |
| H6 | **Uses a model, so not no-spend.** Signals → Qualify with ATLAS → Auto, plan only | Apify lookup, then record; 0 LeadOcean records |
| H7 | **Uses a model.** Same signal, LeadOcean first, plan only | Amber warning above the approval box |

H6 and H7 each make a small model call. Northwind's meter is $0.26309 against the $0.25 ceiling, so they are refused until about 2027-01-01. Do not raise the ceiling for them; both pass locally (section 7).

A paid Apify pilot is a separate approval and is not part of this release.

## 7. Evidence

### Regression on `d39f43d0` (the release SHA)
| Suite | Result |
|---|---|
| Edge functions | 11,330 passed, 0 failed |
| Frontend | 958 passed + 16 (Node), 0 failed |
| Type check, functions | Pass (`company-brain-memory`, `daily-brief`, `pilot-chat`, `lead-pipeline`, `lisa-monitor`) |
| Types / lint | 23 / 1258, as on the previous pin |
| Production build | Pass |
| Database contract | Full suite: 562 passed, 1 failed (the known `fencedWrite` test, section 10, which passes on PostgREST 12.2.3) |

Rerun in full by the release session on `d39f43d0`, on this Mac. One database shard could not start: the new ORION contract test pulls in `mrleFixtures.ts`, whose fake dependencies lacked the required `advisor` field, so type checking failed. Fixed in the fixture only (`advisor: null`); no product code changed, and the deploy SHA stays `d39f43d0`.

**Repeated on `d39f43d0`, local rig:** signal-to-lead persistence 7 of 7 on a fresh database; browser: LeadOcean warnings (shown for all three choices, not for Auto), failed start, empty result, Workbench in front with the saved lead, a tab staying signed in through 20 lock steals, agent status Unknown then Ready. Saving a signal review stores it and logs why no decision was recorded (the rig does not run `company-brain-memory`). Not repeated: sign-out in one tab signing out the other.

### Regression on `4dc51f20` (previous pin)
| Suite | Result |
|---|---|
| Edge functions | 11,328 passed, 0 failed |
| Frontend | 956 passed + 16 (Node), 0 failed |
| Type check, functions | Pass |
| Types ratchet | 23, equal to the baseline |
| Lint ratchet | Failed on one line of the new check script; fixed in `ba98acd6` and rerun: 1258, below the baseline of 1259 |
| Production build | Pass |
| Database contract | 559 passed, 1 failed: the known `fencedWrite` test (section 10) |

`ba98acd6` adds one lint comment to that script and nothing else, so the other suites were not rerun on it. CI has not run on this branch: it runs on pull requests, and none is open.

### Browser, local (`scripts/dev/acceptance-local`, simulated providers)
Real app and unmodified `lead-pipeline` over PostgREST and a throwaway Postgres built from the repository schema.

| Test | Result |
|---|---|
| Workbench navigation and result hydration | **Failed first:** it opened behind the signal panel. Fixed; opens in front with the saved lead |
| Empty result | Pass: no Workbench button, why the company was not confirmed, what to do next |
| Failed start | Pass: Apify's reason, "No provider spend", what to do next |
| Sign-in across tabs | Pass: no lock left held; a tab stays signed in while the other steals the lock 32 times; sign-out in one tab signs out the other |
| Agent status recovery | Pass: retries a stolen lock, says "Unknown" when it keeps failing, recovers when the tab is shown again |
| Automatic company-first plan | Pass: Apify lookup, then record; 0 LeadOcean records; planning calls no provider |
| LeadOcean explicit choice | **Failed first:** the warning was never displayed. Fixed; shown for LeadOcean, LeadOcean then Apify, and Both |

The website-match fix (`jobs.acme.com` counts as `acme.com`) came after the browser pass. Tests and the persistence check below cover it.

### Signal-to-lead persistence — PASS (7 of 7, fresh database, `4dc51f20`)
Real constraints and row security, simulated provider answers: one lead for the right company, its signal in provenance, its plan linked; the same approval again buys and duplicates nothing; an invalid approval does nothing; a same-named company with another website is not saved; a refused start costs $0.

### What this does not prove
Live Apify output, hosted configuration, sign-in with a real password, and Supabase Realtime. Simulated answers are not evidence of provider accuracy.

## 8. Company-record actor: keep build 0.0.46

`harvestapi/linkedin-company`; pinned 0.0.46 (reviewed 2026-11-21), latest 0.0.49 (`yghT7ojsON6DB4JOz`, 2026-12-05). Public metadata only; no run.

| | 0.0.49 | Compatible |
|---|---|---|
| Input | `companies`, `searches`, both lists of text | Yes: exactly what we send |
| Output | The publisher's README example, run through our normalizer | Mostly: name, LinkedIn page, website, size, type, founding year and headquarters all read. **Industry does not:** the example lists it as plain text (`"Entertainment Providers"`); we read objects with an ID and name |
| Price | $0.00005 per start, $0.004 per company | Same as the plan assumes |

- **Not compared:** 0.0.46 itself. Its build cannot be read without an Apify account, and its source is private.
- **Industry is an open question, not a proven break.** The README example dates from about July 2025, and our recorded runs from September 2026 return objects, so the example is probably just old. If 0.0.49 really returns text, the company would lose its industry and stay unconfirmed on that point; it would not be wrongly qualified by it.
- **Risk to the pin:** Apify deletes builds that are untagged and unused for over 90 days. 0.0.46 is no longer tagged. If it is gone, the start fails with a 404 at $0 (tested) and the app says so.
- **Owner check, free:** run `docs/integration/atlas-readiness/actor-compat-check.sh`, or open the actor's Builds tab and look for 0.0.46.
- **To upgrade later:** change `build` and `reviewedAt` in `actorBuilds.ts`, run the actor, receipt and simulator tests, then approve one paid lookup (at most $0.02005) and compare its record, industry included, with our recorded ones.

## 9. `tool-availability`: do not deploy with this release

- **Today:** not on Brain TEST (404). The app falls back to built-in defaults and now asks at most every 5 minutes.
- **What it reads:** global environment keys, not each workspace's connection. Deployed as is, it would report Apify "not configured" for a workspace whose own Apify key is connected, and the app would believe it. It writes nothing and calls no provider.
- **Who uses it:** Workflows, the workflow panel, the dashboard checklist, the confirmation card and three Workbench banners. Neither signal qualification nor lead saving depends on it.
- **Recommendation, as its own release:** (1) read the caller's workspace connection status; (2) test a connected, a disconnected and a foreign workspace; (3) add it to the `ALLOWED` list in `scripts/test-env/brain-test`; (4) deploy it alone; (5) roll back by deleting the function, which returns the app to its defaults.

## 10. Pre-existing test failures

Kept apart because neither comes from this release.

| Test | Cause | State |
|---|---|---|
| `tests/db-contract/fencedWrite.contract.test.ts:122` "documents the 42703 the first D1 version hit" | It expects an error that PostgREST v12.2.3 (pinned in CI) returns; it passed there on 2026-12-19. This Mac has 16.4, which does not return it. Fails the same on untouched `8b49289d` | Open locally: run with the pinned version. The test documents an old error; the product does not use that query |
| `tests/edge-functions/_shared/gptPackExecution.test.ts:98` "no_approved_capability_available" | It relied on settings another test file left behind, so it failed only when run alone | Fixed by `58e5f419` (test only), included here |

## 11. Open items

**Frontend:** `claude/agentory-canonical` at `43662544` has both browser fixes (the LeadOcean warning, and the Workbench opening in front), including in the dossier. It does **not** have the two signal-review changes in `useSignalReviews.ts` and `signalReviews.ts` from `44ecf99d`. `d39f43d0` merges into it without conflicts.

**Brain TEST data, read 2026-12-25 (Q1 to Q3, Northwind)**
- **Q1:** one review (Ignored, Framery, 16:29 UTC) and one recorded decision. Recording works on the hosted version, but the decision learned nothing: its features are empty. This is the defect `44ecf99d` fixes; the stored event is not backfilled.
- **Q2:** 25 LISA signals, all expansion; 25 have a company name, 1 has a website, 0 are linked to an account. So a new decision will record its trigger, but company matching can apply to one signal only.
- **Q3:** the 10 stored leads (2026-12-04) have no ATLAS verification fields. ORION will correctly show them as pending.

**Do not Save or Ignore the Johnson & Johnson signal** until the wrong account below is removed. It is the one signal with a website, `jnj.com`, and that matches the account "Gco" (134 employees). The Brain would learn the wrong company's industry and size. Use another signal for H5b; expect `identity: name_only` and `features.trigger: expansion`.

**Before a paid pilot**
1. Did Apify charge for the run on 2026-12-25 at 14:03 UTC? $0.00805 is reserved as uncertain; only the owner's Apify console can say.
2. Confirm build 0.0.46 still exists (section 8).
3. That run left an orphan account `93c4d345-7ecc-4bbe-a30d-17cf7f9b29cf` and contact `bdd82ab6-…` for the wrong employer. Deleting them needs approval.

**Seen, not changed**
- A qualified company without a contact appears under "In review" in the Workbench, while ATLAS says "1 qualified".
- A lead can show "Strongest signal: lead_pipeline".
- The dashboard header says "No live work" while statuses are Unknown.
- `/auth` shows the sign-in form to someone already signed in until a sign-in event arrives.
- A plan can list "Company to qualify" twice.

## 12. Deployment and hosted results (2026-12-26)

Deployed from `d39f43d0` between 01:56:20 and 01:56:56 UTC, one at a time; each stamp and its 401 were checked before the next.

| Function | Before | Now |
|---|---|---|
| `company-brain-memory` | v23 | v24 |
| `daily-brief` | v25 | v26 |
| `pilot-chat` | v42 | v43 |
| `lead-pipeline` | v28 | v29 |

`deploy-status` reports all four as the same bundle as `d39f43d0`. Before deploying it reported them as the same bundle as `8b49289d`, so the rollback in section 5 restores exactly what was there.

| # | Result |
|---|---|
| H1 | Pass |
| H2 | Pass: two tabs signed in, four agents Ready. Also, after the Mac slept past the session's expiry, a reload renewed the sign-in |
| H3 | Pass: dashboard, Signals, Lead Library, an old ORION chat and its cards |
| H4 | Pass, with one simulated step: a saved lead opens, and the Workbench opens the real hosted run of 2026-12-04 (10 leads, no errors, no writes). No stored chat carries a lead-results card, so the card was added in the browser only |
| H5 | Pass: 409 `approval_invalid`, "malformed approval token" |
| H5b | Pass: Ignored "Trump Administration" (a USDA grant notice). 200, `features.trigger: expansion`, `identity: name_only`; Learning counts 2 decisions. The earlier decision stays empty |
| H6, H7 | Not run: they use a model, and the meter is over its ceiling |

Spend snapshot before and after: identical. No provider, model, LISA or credit use.

H5b left two records on TEST by design: the review, and a Brain memory that tells ORION to stop briefing that signal. Undoing the Ignore in the app reverses the memory.

**Found, older than this release, not changed:** the "Open Workbench" button at the top of Workforce Chat does nothing in a chat that has no lead results.

### Pre-Apify readiness (2026-12-26, later)

- **Gco cleanup, approved by the owner:** account `93c4d345` and contact `bdd82ab6` deleted from Northwind. No other table held either id. Search run `91c9b160`, the provider ledger and the review and decision records are unchanged. Northwind has 10 accounts, 10 contacts, 10 leads, and no account for jnj.com.
- **Canonical frontend:** `claude/agentory-canonical` now contains `d39f43d0` (at `c7dbc498`, local only, not pushed), with functions and migrations identical to the deployed release. The design session reports its regression passed; an earlier trial merge here passed 971 + 16 UI tests and the build.
- **Actor build 0.0.46: available.** The owner ran Apify's free input check for that build with their own key on 2026-12-26 and reported it valid. No run was started. The current build is 0.0.49; the pin stays at 0.0.46.
- **Two past Apify attempts are unexplained:** 2026-12-23 12:41 UTC was refused before starting (HTTP 409, released at $0, reason lost); 2026-12-25 14:03 UTC got no clear answer (up to $0.00805, still held as uncertain). A removed build does not explain the first, since 0.0.46 is available. This release records the refusal reason.

## 13. Next candidate: ORION and Company Brain acceptance fixes (not deployed)

| | |
|---|---|
| Deploy SHA | **`2e604109a5c672ba066a715694b7aff61278febb`** |
| Contents | `d39f43d0` + `febffbbd` (merged without conflicts) + the test-fixture fix already on this branch |
| Functions to deploy | `company-brain-memory`, then `pilot-chat` |
| Migrations, secrets, flags, frontend | None |
| Details and evidence | `docs/integration/ORION_BRAIN_ACCEPTANCE_2026-12-26.md` |

**Why before a paid pilot:** on `d39f43d0` ORION chat can recommend a company the Company Brain excludes, when only the stored account's industry or place shows the match.

**Why two functions:** eleven bundle a changed file. In the other nine (`agent-collaboration`, `daily-brief`, `lead-pipeline`, `lisa-monitor`, `orchestrate`, `run-agent`, `run-monitoring-scan`, `run-radar-scan`, `workforce-dashboard`) no decision or visible text changes while `AGENTORY_BRAIN_STRATEGY_PROMPT` is off; only their recorded strategy changes (version `bstrat2`, and default triggers left out), and nothing compares the versions. `deploy-status` will show those nine as different: expected. Deploy them before turning that flag on.

### Regression on `2e604109`
| Suite | Result |
|---|---|
| Edge functions | 11,330 passed, 0 failed |
| Database contracts, Brain and ORION | 147 passed, 0 failed (PostgREST 12.2.3) |
| Function type check | Pass (`pilot-chat`, `company-brain-memory`, `daily-brief`, `lead-pipeline`, `lisa-monitor`, `run-agent`) |

Run on `febffbbd`, whose code differs only by the test fixture: all 568 database contracts, 958 + 16 frontend tests (984 with the fixes on canonical `c7dbc498`), types 23, lint 1,258. The production build passed on canonical.

### Deploy (only after approval)
`deploy-status` must first show both functions at `d39f43d0`. If not, stop.

```bash
scripts/test-env/brain-test deploy-status --ref 2e604109a5c672ba066a715694b7aff61278febb company-brain-memory pilot-chat
```

```bash
scripts/test-env/brain-test deploy-fn --ref 2e604109a5c672ba066a715694b7aff61278febb --confirm jekgwafobrzamoupehnn company-brain-memory
```

```bash
scripts/test-env/brain-test deploy-fn --ref 2e604109a5c672ba066a715694b7aff61278febb --confirm jekgwafobrzamoupehnn pilot-chat
```

### Rollback
Triggers are those in section 5. No database step.

```bash
scripts/test-env/brain-test deploy-fn --ref d39f43d05369ac38cd4140de44a8121a77f9d12e --confirm jekgwafobrzamoupehnn pilot-chat company-brain-memory
```

### Hosted no-spend checks
| # | Step | Pass |
|---|---|---|
| A1 | Stamps and unauthenticated POST for both functions | `2e604109`, 401 |
| A2 | Open the Company Brain page and its Learning panel | Loads; the decision count is unchanged |
| A3 | Open an old ORION chat with cards | Loads; no 5xx |
| A4 | Spend snapshot before and after | Identical |

Whether ORION's live answers respect an exclusion needs a model, so it waits for the budget (about 2027-01-01). Do not create artificial feedback in Northwind for these checks.

## 14. Deployed: `2e604109` on Brain TEST, 2026-12-26

**A1 to A4 pass. No rollback trigger occurred.** Only the two functions in section 13 were deployed, one at a time.

| Function | Before | After | Build stamp |
|---|---|---|---|
| `company-brain-memory` | v26, `d39f43d0` | v27 | `2e604109a5c672ba066a715694b7aff61278febb@2026-12-26T06:24:43Z` |
| `pilot-chat` | v43, `d39f43d0` | v44 | `2e604109a5c672ba066a715694b7aff61278febb@2026-12-26T06:25:04Z` |

Unchanged: `daily-brief` v28 and `lead-pipeline` v31 at `d39f43d0`; `lisa-monitor` v33 at `8b49289d`, the same bundle as `d39f43d0`. Before this deployment, `company-brain-memory`, `daily-brief` and `lead-pipeline` had briefly run `6afe6ab8`; they were rolled back to `d39f43d0` at 06:15 UTC.

**Before deploying:** both functions matched `d39f43d0`; `d39f43d0` is an ancestor; `accounts.location`, which the new code reads, exists on TEST.

| # | Result | Evidence |
|---|---|---|
| A1 | Pass | Both stamps show `2e604109`; signed-out POST returns 401 on both |
| A2 | Pass | Company Brain page loads. Learning panel, read-only check: "Based on 2 decisions from the last 120 days", no pattern yet. The request returned 200. Decisions 2 before and after; feedback 0, memory 3, proposals 3, history 3, requests 3, all unchanged |
| A3 | Pass | The 24 December ORION chat loads with all 10 recommendation cards and its sources. No 5xx in the function logs from 06:24:40 to 06:38 UTC |
| A4 | Pass | The full spend snapshots before and after are identical |

**Spend snapshot, before and after** (since 2026-12-25 00:00 UTC)

| Item | Value |
|---|---|
| Model meter, 30 days | $0.2631 of $0.25; 0 calls, $0.00 since |
| Platform credits | 19, 0 reserved |
| LISA runs since | 0 |
| Provider ledger | Apify: 1 uncertain, up to $0.00805 (from 25 December). LeadOcean: 1 settled, 2 records |
| LeadOcean remaining | 953 |
| New signals or leads | 0 |

**Limits of these checks**
- A3 reads stored messages. No signed-in message was sent to `pilot-chat`, because that needs a model. ORION's live handling of exclusions is still untested on TEST.
- A2 and A3 used the interface at `60c39596`. The canonical copy on port 8105 fails on the Company Brain page with a duplicate-React error. Its dev server's package cache was overwritten by another local server; no TEST function had been called when it failed.
- The interface calls `tool-availability` and `integration-readiness`, which return 404 because they are not installed on TEST. This is not part of this change.

## 15. Goal matching and the improved LISA/ATLAS engine (deployed, results in section 16)

| | |
|---|---|
| Deploy SHA | **`857740dbd4aa00b429e433dae9bdab5a85e8a17d`** |
| Contents | `04b31304` + ORION and goal matching (`6e1eda34`) + LISA/ATLAS (`14941d5b`, code `38cfad79`), merged without conflicts |
| Functions to deploy | `company-brain-memory`, `daily-brief`, `lead-pipeline`, `lisa-monitor`, `pilot-chat` |
| Migrations, secrets, flags, frontend | None |
| Details | `docs/benchmarks/goal-matching/REPORT.md`, `docs/benchmarks/lisa-atlas-quality/IMPROVEMENT_2026-12-26.md` |

**Before this release,** `38cfad79` was live on all five functions (deployed 2026-12-26 11:45 UTC, `IMPROVEMENT_2026-12-26.md` section 8 on `claude/lisa-atlas-quality`). It is the rollback baseline. Do not deploy the older pin `4509f198`.

### What changes on deployment
- LISA adds goal points only when a company is in the goal's market and shows a named buying trigger. Common words no longer count.
- ORION's cards use the same rule, the stored event type and the event's age.
- LISA reads headlines better, and large projects rank lower for small-company targets.
- ATLAS uses reviewed industry codes, and Agentory no longer chooses a search that buys contacts before checking their companies.

**Company-first behaviour:** some searches that ran before will now stop and ask. That is intended.

### Switches: leave all of them as they are
`AGENTORY_ORION_GOAL_ORDER`, `AGENTORY_LISA_INDUSTRY_ROTATION`, `LEAD_PIPELINE_TWO_SOURCE_INDUSTRY`, `LEAD_PIPELINE_COMPANY_SEARCH`, `LISA_SOURCE_READING_ENABLED`, `LISA_SOURCE_READING_MODE`, `AGENTORY_BRAIN_STRATEGY_PROMPT`.

Page reading is already on in TEST (`LISA_SOURCE_READING_ENABLED=true`), limited to rules with no model. Without `LISA_SOURCE_READING_MODE=rules` it would use a paid model, so confirm the mode is `rules` before deploying. If it is not, stop.

### Not deployed with it
Twelve other functions bundle a changed file. `agent-collaboration` re-scores signals with the new rule but was not installed on TEST at the last check. The rest (`continue-workflow`, `enqueue-lead-mission`, `orchestrate`, `provider-connections`, `provider-discovery`, `resume-stalled-leads`, `run-agent`, `run-monitoring-scan`, `run-radar-scan`, `unlock-founders`, `workforce-dashboard`) will show as different in `deploy-status`: expected. The new industry codes reach them only when they are next deployed.

### Regression on `857740db`
| Suite | Result |
|---|---|
| Edge functions | 11,399 passed, 0 failed |
| Database contracts (all 59 files) | 568 passed, 0 failed |
| Frontend | 958 passed, plus 16 Node; 0 failed |
| Types / lint | 23 / 1,258, the existing baseline |
| Function type check | Pass for all 17 functions that bundle a changed file |
| Goal-matching holdouts | Unchanged: 9 of 9 and 7 of 7 claims right; 45% and 44% found |
| LISA development replay | 21 of 26 found, 0 wrong names |

All offline. ORION's live wording, LISA's live reach and ATLAS's real qualification rate are not measured.

### Deploy (only after approval)
`deploy-status` must first show `38cfad79` on all five functions. If not, stop.

```bash
scripts/test-env/brain-test deploy-status --ref 857740dbd4aa00b429e433dae9bdab5a85e8a17d company-brain-memory daily-brief lead-pipeline lisa-monitor pilot-chat
```

```bash
scripts/test-env/brain-test deploy-fn --ref 857740dbd4aa00b429e433dae9bdab5a85e8a17d --confirm jekgwafobrzamoupehnn company-brain-memory daily-brief lead-pipeline lisa-monitor pilot-chat
```

### Rollback
Triggers: those in section 5, any charge, or saved leads or signals that do not load. No database step.

```bash
scripts/test-env/brain-test deploy-fn --ref 38cfad7986fd9a6d845ebad3f453581f81b5257e --confirm jekgwafobrzamoupehnn company-brain-memory daily-brief lead-pipeline lisa-monitor pilot-chat
```

### Hosted no-spend checks
| # | Step | Pass |
|---|---|---|
| B1 | Stamps and signed-out POST for all five functions | `857740db`, 401 |
| B2 | Open the Company Brain page and its Learning panel | Loads; decision count unchanged |
| B3 | Open saved signals, leads and an old ORION chat with cards | Load; no 5xx |
| B4 | Draft, but do not approve, an open company search | Stops with a clear question. Skip it if drafting needs a model call |
| B5 | Spend snapshot before and after | Identical |

Do not start a LISA scan. Signals already stored keep their old goal score until LISA sees them again. Live ORION acceptance follows `docs/benchmarks/orion-quality/LIVE_ACCEPTANCE_PLAN.md`. The budget is a rolling 30 days, so it opens gradually: about $0.008 on 2027-01-01 and $0.023 on 2027-01-02.

## 16. Deployed: `857740db` on Brain TEST, 2026-12-26

**B1, B2, B3 and B5 pass; B4 was skipped.** Deployed by Account 2 with the owner's approval. These results were confirmed by the owner on 2026-12-26. Function versions, build times and spend snapshots are below.

| # | Result | Detail |
|---|---|---|
| B1 | Pass | All five functions: `company-brain-memory`, `daily-brief`, `lead-pipeline`, `lisa-monitor`, `pilot-chat` |
| B2 | Pass | Company Brain and Learning load; 2 recorded decisions, unchanged |
| B3 | Pass | Stored signals, leads and ORION cards load |
| B4 | Skipped | Drafting a search needs a model call |
| B5 | Pass | Spend unchanged |

| Setting | State |
|---|---|
| Rollback baseline | `38cfad7986fd9a6d845ebad3f453581f81b5257e` for all five functions (command in section 15) |
| LISA page reading | On, rules only, $0 model limit |
| Production, saved data, other settings | Unchanged |

**Not proven by these checks:** ORION's live wording, and the company-first question that B4 would have shown. Both need a model call.

### Deployed versions
Read from Brain TEST at 12:29 UTC. Every bundle was built at 2026-12-26 12:03:50 UTC, and `deploy-status` found all five identical to a fresh build of `857740db`.

| Function | Version | Live since (UTC) | Build stamp |
|---|---|---|---|
| `company-brain-memory` | v30 | 2026-12-26 12:03:53 | `857740db`, response header |
| `daily-brief` | v31 | 2026-12-26 12:03:56 | `857740db`, response header |
| `lead-pipeline` | v34 | 2026-12-26 12:04:02 | `857740db`, response header |
| `lisa-monitor` | v36 | 2026-12-26 12:04:05 | `857740db`, inside the bundle (it sends no header) |
| `pilot-chat` | v47 | 2026-12-26 12:04:11 | `857740db`, response header |

### Spend before and after
| Measure | Before, 12:00 UTC | After, 12:06 UTC |
|---|---|---|
| Model spend, rolling 30 days | $0.2631 | $0.2631 |
| Room under the $0.25 limit | -$0.0131 | -$0.0131 |
| Model calls since 11:45 | 0 | 0 |
| `lead-pipeline` model calls in the logs since 11:45 | 0 | 0 |
| Platform credits: balance / reserved | 19 / 0 | 19 / 0 |
| LISA scans since 11:45 | 0 | 0 |
| Apify and LeadOcean purchases since 11:45 | 0 | 0 |
| LeadOcean records left | 953 | 953 |

Row counts in every table and all settings were also identical before and after.

### Read-only preflight (Account 2)
**Done 2026-12-26 12:29 UTC:** `docs/benchmarks/orion-quality/PREFLIGHT_RESULT.md`. Tier 1 can start from 2027-01-02 14:42 UTC and Tier 2 from about 2027-01-08, if no other model calls are made. All ten companies are unverified, and only size feedback can change their order.

**Prerequisites:** release, settings and data are ready for Tier 1; budget room and the owner's approval are missing. The learning demonstration is not ready (sections 3 and 6 of that file).

**Checked again at 13:28 UTC:** the same versions, bundles, spend and saved counts.

It reads five things from Northwind: when budget opens, the last ORION replies, the stored company order and ties, past decisions, and learned rankings. It runs in a read-only transaction and calls no model or provider.

```bash
cd ~/agentory-brain-test && git fetch origin claude/pre-apify-rc && git show origin/claude/pre-apify-rc:docs/benchmarks/orion-quality/preflight.sql > /tmp/orion-preflight.sql
```

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w -X -v ON_ERROR_STOP=1 -f /tmp/orion-preflight.sql
```

Commit the output as `docs/benchmarks/orion-quality/PREFLIGHT_RESULT.md`. It holds company names, outreach scores and decisions, and no contact details or keys.

| Part | What it decides |
|---|---|
| 1 | The first date with at least $0.02 of room, for the first three ORION questions |
| 2 | Whether the 24 December reply is there to give feedback on |
| 3 | The answer key for ORION's order, and whether any tied companies could swap |
| 4, 5 | The starting point before new feedback: 2 decisions expected |

Then follow `docs/benchmarks/orion-quality/LIVE_ACCEPTANCE_PLAN.md`. The owner's steps are in `MANUAL_TEST_GUIDE.md` in the same folder; Session 1 is free and can start now.

## 17. Next candidate: five-answer ranking with Account 2's reliability work

**Status: replaced by section 18. Not deployed.** Account 2's `9fd0d092` (`docs/integration/FINAL_CANDIDATE_2026-12-27.md`) came after it. Any deploy instruction that names `a352d67e` is withdrawn: that commit ignores "Not a fit" (`docs/architecture/opportunity-intelligence/PROPOSAL.md`, section 9).

| Part | Commit |
|---|---|
| Live on Brain TEST | `857740db` |
| Five-answer ranking | `a352d67e` |
| Account 2, `claude/execution-reliability` | `dc1328e4`, merged without conflicts. Includes its contract section 4 fixes, and skips companies the team rejected in discovery and its contact lookups |
| Account 2, `claude/lisa-atlas-quality` | `944e6b05`, merged without conflicts |
| Not included | The frontend release line: `claude/agentory-canonical` (`c2bb1f40`) and `claude/outreach-order-ui` (`f4c314a0`, renames "Fit" to "Outreach order") |

### Functions that change, and their rollback

The first ranking commit changed three functions: `pilot-chat`, `daily-brief` and `agent-collaboration`. With Account 2's work, the company gate and the label rule (`PROPOSAL.md`, section 10), 16 now bundle a changed file.

| Function | Last recorded on Brain TEST | Rollback |
|---|---|---|
| `pilot-chat` | v47, `857740db` | Redeploy `857740db` |
| `daily-brief` | v31, `857740db` | Redeploy `857740db` |
| `lead-pipeline` (Account 2's eligibility, verification limit, error message and team-rejection changes) | v34, `857740db` | Redeploy `857740db` |
| `agent-collaboration` | **Not installed** at the last check, and the deploy tool does not accept it | No earlier version exists: do not deploy it, or remove it |
| `run-lead-action`, `orchestrate`, `unlock-founders`, `run-agent`, `approve-and-continue` | Not installed, and the deploy tool does not accept them | Same. `run-agent` and `approve-and-continue` must be released together |
| `setup-company-brain`, `run-monitoring-scan`, `provider-connections` | Not part of the 26 December release. They bundle changed shared code; their own code is unchanged | Read the installed build first. No need to redeploy for this change |
| `provider-discovery` | Not recorded | Same |

`company-brain-memory`, `lisa-monitor` and `run-radar-scan` bundle the file that holds the label rule (`companyBrainAgentViews.ts`) but never call that rule, so they behave the same and can stay at `857740db`.

**So the TEST deployment would be `pilot-chat`, `daily-brief` and `lead-pipeline`, all with rollback `857740db`.** These versions come from Codex's records of 26 December (section 16). This session cannot read Brain TEST, so Codex must confirm them with `deploy-status` just before deploying. If any differs, use the build it reports as the rollback.

Deploying only these three is enough for ORION, the brief and chat. No migration, secret, flag or budget change.

### Combined regression

Run on `e6cf5b51`, which holds the owner's label rule (`PROPOSAL.md`, section 10) and Account 2's `dc1328e4`. Only this section was changed after it.

| Check | `857740db` | `e6cf5b51` |
|---|---|---|
| Edge tests | 11,399 | 11,508 passed, 0 failed |
| Database contract tests (real Postgres and PostgREST) | 568 | 583 passed, 0 failed, 61 files |
| Frontend | 958 + 16 | 963 + 16 passed, 0 failed |
| Deployment safety tests | Not recorded | 341 passed, 0 failed |
| Type check of 20 functions, including all 16 affected | Not comparable | Pass |
| Type errors in the frontend project | 23 | 23 |
| Lint errors | 1,258 | 1,258 |
| Goal holdouts | 9/9 and 7/7 right | 9/9 and 7/7 right |
| LISA replay | 21/26, 0 wrong names | 21/26, 0 wrong names |
| Ranking scenarios | Not applicable | 8/8; changing only the contact moves 0 of 32 companies |
| Largest function bundle | Not recorded | `run-agent`, 3.36 MB (limit 4 MB) |

`fencedWrite.contract.test.ts:122`, which fails in Account 2's environment, passes here. No paid call was made.

## 18. Next candidate: one exclusion rule for ORION and ATLAS

**Status: Account 1's half is committed and tested. The final integration commit waits for Account 2 to apply `docs/architecture/opportunity-intelligence/atlas-exclusions.patch`. Not deployed.**

The rule, the precedence and Account 2's questions are in `docs/architecture/opportunity-intelligence/SHARED_CONTRACT.md`, section 8.

| Part | Commit |
|---|---|
| Live on Brain TEST | `857740db` |
| Base: Account 2's candidate | `323e0c3c` (code `9fd0d092`) |
| Shared rule and ORION | `112044f7` |
| ATLAS | The patch: 12 source files, 2 test files, 1 golden file |

Do not deploy `a352d67e`, `3c69319f` or `9fd0d092` instead. The functions to deploy stay `pilot-chat`, `daily-brief` and `lead-pipeline`, with rollback `857740db`. The final commit needs its own approval. No migration, secret, flag or budget change.

### Combined regression

Both runs are of the whole suite. Only documentation was changed after `112044f7`.

| Check | `112044f7` | With the ATLAS patch |
|---|---|---|
| Edge tests | 11,538 passed, 0 failed | 11,566 passed, 0 failed |
| Database contract tests, 61 files | 584 passed, 0 failed | 584 passed, 0 failed |
| Frontend | 963 + 16 passed, 0 failed | 963 + 16 passed, 0 failed |
| Deployment safety tests | 341 passed, 0 failed | 341 passed, 0 failed |
| Type check of 20 functions | Pass | Pass |
| Type errors in the frontend project / lint errors | 23 / 1,258 | 23 / 1,258 |
| LISA replay | 21/26, 0 wrong names | Same |
| Ranking scenarios | 8/8; changing only the contact moves 0 of 32 companies | Same |

No paid call was made. To confirm that the patch was applied exactly as tested, run this straight after applying it to `112044f7`. It must print `747ce7d9eee3f7f694fcec90d2f8b93cfa875b14`:

```bash
git write-tree
```
