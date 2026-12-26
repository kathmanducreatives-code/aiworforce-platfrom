# LISA and ATLAS quality: improvement results and release candidate

**Date:** 2026-12-26. **Branch:** `claude/lisa-atlas-quality`. **Code commit:** `38cfad7986fd9a6d845ebad3f453581f81b5257e`.
**Baseline:** `dedf8900` (`4509f198` merged with the deployed ORION and Company Brain release `2e604109`).
The evaluation was offline. The candidate was deployed to Brain TEST afterwards, with approval (section 8). No flag, budget, migration, provider, model or production change.

## 1. Verdict

**Better, but not ready for open discovery.** On new articles LISA now finds 44% of events from headlines, up from 32%. Reading pages by rules raises that to 53%. ATLAS can now prove an industry in offline tests, but it has still never qualified a real company.

| Still weak | Evidence |
|---|---|
| Funding and technology triggers | 3 of 14 and 1 of 7 events found, even with page reading |
| Company websites | 8 of 52 found companies; 0 without page reading |
| Real reach of the industry rule | Tested on invented companies and short descriptions only |

## 2. LISA: baseline against improved

118 articles, 98 events to find. The labels were fixed and their hash committed (`282d9246`) before any engine change. Measured once, at `988f73b6`.

| Measure | Live release `d39f43d0` | Baseline | Improved, headlines | Improved, pages read by rules |
|---|---|---|---|---|
| Events found (recall) | 27 (28%) | 31 (32%) | **43 (44%)** | **52 (53%)** |
| Reported events that are right, with the right company | 27 of 29 (93%) | 31 of 32 (97%) | 43 of 46 (93%) | 52 of 58 (90%) |
| Companies with a website | 0 | 0 | 0 | 8, none wrong |
| Useful signals, of 49 | 15 | 19 | 22 | 29 |
| Search cost, estimated | $1.18 | $1.18 | $1.18 | $1.485 |
| Cost per useful signal | $0.079 | $0.062 | $0.054 | $0.051 |

**Precision slipped:** 1 wrong name in the baseline, 3 with improved headlines, 6 with page reading.
**Fixed after measuring:** at the final commit those 6 names are gone and recall is the same. That result is not independent, because the fixes were made after seeing the errors. The figures to quote are the ones in the table.

| Trigger | Baseline | Improved | With page reading |
|---|---|---|---|
| Expansion | 14 of 40 | 16 | 22 |
| Leadership | 8 of 16 | 13 | 13 |
| Hiring | 4 of 13 | 7 | 8 |
| Product launch | 3 of 8 | 4 | 5 |
| Funding | 1 of 14 | 2 | 3 |
| Technology | 1 of 7 | 1 | 1 |

| Industry | Baseline | Improved | With page reading |
|---|---|---|---|
| Manufacturing | 10 of 38 | 13 | 19 |
| Distribution | 5 of 30 | 10 | 11 |
| Contracting | 12 of 23 | 14 | 16 |
| Field Services | 4 of 7 | 6 | 6 |

### Page reading

- **What it adds:** 9 events, 7 useful signals and 8 websites for 99 pages. That is about $0.034 per extra event and $0.044 per extra useful signal, at $0.005 a page.
- **No model is used.** The company must be named in the article's own sentences. The website must be linked or stated beside the name. If two companies are plausible, it names neither.
- **A live run reads fewer pages.** The default limit is 6 pages a run ($0.03). The test let every unresolved article be read.
- **Not measured:** a model reading the pages rules cannot resolve. That needs an approved model test.

### Industry and trigger coverage

- **Industries take turns** when the new switch is on. One plan covers all four industries with the same number of searches, so the cost does not change. Only approved wordings are searched.
- **Trigger wording** is better in newly drafted plans. **Approved plans keep their old searches** until they are drafted and approved again.
- **Search coverage itself is unproven.** The test shows how well LISA reads articles, not whether the new searches find them.
- **Market relevance stays separate from qualification.** LISA can only mark a company "not a prospect" or "unqualified". A test now holds this.

## 3. ATLAS

### Industry codes

| Request | Searches LinkedIn industries |
|---|---|
| Manufacturing | Manufacturing |
| Distribution | Wholesale; Wholesale Machinery; Wholesale Building Materials; Wholesale Hardware, Plumbing and Heating |
| Field Services | the existing three reviewed codes |
| Contracting | Construction; Nonresidential Building Construction; Specialty Trade Contractors; Building Equipment Contractors |

- Phrases that sell to a sector no longer search it, such as "software for manufacturers".
- Phrases that are not the sector are refused, such as "government contractors" and "film distribution".
- **Unknown until a paid test:** whether a parent code also returns its sub-industries.

### Two-source rule (built, off)

An industry counts as proven only when both agree:

1. The company record, already matched to the company, declares a reviewed industry.
2. The website named in that record says so in the company's own words, quoted exactly.

One source, or a website that says otherwise, leaves the company pending. The rule never rejects. It uses no model.

| Offline check | Result |
|---|---|
| 24 invented companies, 11 fitting, rule off | 0 qualified |
| Same companies, rule on | **9 qualified, 0 wrong**, 0 fitting rejected; 2 stay pending because their site is silent or unreadable |
| 75 recorded "Manufacturing" companies, description used in place of a website | 8 of 59 makers proven, **0 of 16 non-makers** |
| Worst case for 5 companies | $0.06105 before, $0.07439 with website checks |

- The 75-company check was used to tune the rule. The first blind run proved 3 makers, one for a bad reason.
- Narrow phrases such as "aerospace manufacturing" are not covered and stay in review.

### Contacts

Tests confirm that contacts are bought only when requested, only from an authorised source, and only for companies already proven. With the new rule on, websites are read before contacts are bought.

## 4. Regression and compatibility with Account 1

| Check | Result |
|---|---|
| All backend and replay tests, each file run alone (959 files) | 11,653 passed, 6 failed |
| The 6 failures, in two job-source test files | Same failures on the deployed `2e604109`; not caused by this work |
| Frontend tests | 958 passed; no frontend change |
| Types, six functions | Clean |
| Types, test files | Older errors only, in two test files |
| Lint | Changed files clean, except older errors in `pilot-chat/index.ts` |

The full run was on `fe4fca12`. The final commit only removes an unneeded character; LISA's 250 tests and the type checks were repeated on it.

**No conflict found** with `2e604109`, which is already merged here. For Account 1 to review; there is no direct channel, so **this has not been acknowledged**:

- **`monitoringPlan.ts` and `pilot-chat/index.ts`:** one optional setting, `rotate_industries`, and one extra line in the plan text. No change while the switch is off.
- **`icpDiscoveryConstraints.ts`:** the new industry codes also reach ORION and `run-agent` when those are next deployed.
- **`evidenceAuthority.ts`:** one new rule, `two_source_industry`.
- **Goal matching:** not changed. The request in READINESS.md section 7 is still open: a match should need the goal's trigger and market, not a shared common word.

## 5. Deployment manifest

**Deployed 2026-12-26; see section 8.** The table shows the state before that deployment.

| Function | Live on TEST | Candidate | Roll back to |
|---|---|---|---|
| lisa-monitor | `8b49289d` | `38cfad79` | `8b49289d` |
| lead-pipeline | `d39f43d0` | `38cfad79` | `d39f43d0` |
| daily-brief | `d39f43d0` | `38cfad79` | `d39f43d0` |
| pilot-chat | `2e604109` | `38cfad79` | `2e604109` |
| company-brain-memory | `2e604109` | `38cfad79` | `2e604109` |

The live column is from the last recorded deployment check. Confirm it with `deploy-status` first.
**Not included:** migrations, secrets, budgets, frontend, `run-agent`.

**Changes as soon as it is deployed:** better headline reading, better wording in new plans, the industry codes, and websites taken from a company's own matched record. The ATLAS fix from the earlier candidate, which checks companies before contacts, also goes live.

**Stays off until approved separately:**

| Switch | Effect | Cost |
|---|---|---|
| `AGENTORY_LISA_INDUSTRY_ROTATION` | Industries take turns | None |
| `LISA_SOURCE_READING_MODE=rules` | Reads unresolved articles by rules, with no model | Up to $0.03 a run |
| `LEAD_PIPELINE_TWO_SOURCE_INDUSTRY` | Two-source rule | About $0.013 more for 5 companies |
| `LEAD_PIPELINE_COMPANY_SEARCH` | Company-first discovery | $0.061 for 5 companies |

**Correction:** page reading itself is already on for TEST. `LISA_SOURCE_READING_ENABLED` has been `true` since 2026-12-11. With no mode set, it uses a paid model, as before this release: at most 6 pages and $0.03 of model spend a run. The mode was set to `rules` after deployment, which removes that model cost (section 8).

Deploy, only after approval:

```bash
scripts/test-env/brain-test deploy-fn --ref 38cfad7986fd9a6d845ebad3f453581f81b5257e --confirm jekgwafobrzamoupehnn company-brain-memory daily-brief lead-pipeline lisa-monitor pilot-chat
```

Roll back, only after approval:

```bash
scripts/test-env/brain-test deploy-fn --ref 2e604109a5c672ba066a715694b7aff61278febb --confirm jekgwafobrzamoupehnn company-brain-memory pilot-chat
```

```bash
scripts/test-env/brain-test deploy-fn --ref d39f43d0 --confirm jekgwafobrzamoupehnn daily-brief lead-pipeline
```

```bash
scripts/test-env/brain-test deploy-fn --ref 8b49289d --confirm jekgwafobrzamoupehnn lisa-monitor
```

**Check after deploying:** all five report the candidate commit; spend is unchanged; saved leads and signals load; an open company search still blocks with a clear question.
**Roll back if:** a function reports another commit, any charge appears, or saved results do not load.

## 6. Decisions for the owner

1. **Deploy the candidate to TEST** with every new switch off. Recommended.
2. **Accept the two-source rule** as proof of industry. Recommended; it is stricter than the saved-lead rule below.
3. **Saved leads:** checking an already saved lead still accepts the company record's label alone. In the recorded data 16 of 75 such labels were wrong. Recommended: apply the two-source rule there too. Not changed here.
4. **Then a capped pilot** for 5 manufacturers, worst case $0.075, to learn the real reach.

## 7. Limits of this evidence

- One labeller, who also wrote the code and saw the titles while labelling.
- The articles came from the assistant's own web search, not from Firecrawl.
- 36 of the 98 events had no page text, so page reading could not help them.
- Each article was treated as read about 10 days after its date.
- Majority-stake purchases were counted as funding.
- This set is now used up. The next claim needs a new one.

Outcomes per article are in `fresh-results.json`. Publishers' text is not committed.

## 8. Deployment record

Deployed to Brain TEST on 2026-12-26, 11:45 UTC, with the owner's approval.

| Function | Version | Commit |
|---|---|---|
| company-brain-memory | v28 | `38cfad79` |
| daily-brief | v29 | `38cfad79` |
| lead-pipeline | v32 | `38cfad79` |
| lisa-monitor | v34 | `38cfad79` |
| pilot-chat | v45 | `38cfad79` |

| Check | Result |
|---|---|
| Deployed bundles match the candidate | Pass, all five |
| Functions start; calls without sign-in are refused | Pass, all five |
| Spend, credits, scans and provider purchases | No change |
| Saved rows: 26 signals, 10 leads, 29 plans | No change |
| New switches | None set at deployment |
| Saved signals and leads load for a signed-in user | Pass: 10 leads; 24 recorded signals, 4 verified, 3 in the default feed |
| Signed-in calls to the new `lisa-monitor` | Pass: 15 of 15 succeeded |
| Signed-in calls to the other four functions | **Not exercised**: they start and refuse unsigned calls; using them can write data or spend |
| Open company search still blocks with a clear question | **Not checked live**; covered by offline tests |

**Setting changed the same day, with the owner's approval:** `LISA_SOURCE_READING_MODE=rules`. It was not set before. The running function reports mode `rules`, a $0 model limit and at most 6 pages a run. No other setting changed, and nothing was spent. To undo it, remove that one setting; page reading then uses the paid model again.
