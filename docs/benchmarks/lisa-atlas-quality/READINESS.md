# Discovery readiness, before any further deployment

**Date:** 2026-12-26. **Branch:** `claude/lisa-atlas-quality`. **Code commit:** `4509f19800b0dffc5e7d66a98625baedc9526631`.
Offline work and read-only hosted checks. No Agentory provider was called. No flag, budget, migration or production change.
The holdout headlines came from the coding assistant's own web search, not from Firecrawl or Apify.

> **Superseded in part by [IMPROVEMENT_2026-12-26.md](IMPROVEMENT_2026-12-26.md):** the two-source rule and the Distribution and Contracting codes are now built (sections 1 and 2), and searching industries in turn is available (section 3). **Do not use the release manifest in section 8;** its live versions and rollback targets are out of date.

## Verdict

**Not ready for open discovery.** On headlines it had never seen, LISA found 11 of 47 events (23%). ATLAS has still never qualified a real company.

| Blocker | State | What closes it |
|---|---|---|
| Strict industry | Blocks in discovery | Owner decision on the two-source rule (section 1) |
| Company search | Ready, off | Owner approval for the switch, then a capped pilot (section 2) |
| Trigger coverage | All six searched; reading is weak outside leadership and expansion | Pilot with page text (section 3) |
| Unseen headlines | 23% found | More recall work, measured on a new holdout (section 4) |
| Company websites | 5 of 21 | Lookup by name, after approval (section 5) |

## 1. Why strict manufacturing cannot be verified

- **The data exists.** The approved company-record actor already returns the company's declared LinkedIn industry.
- **Discovery may not use it as proof.** The record step declares identity, headquarters, presence and size, but not industry. The rule `li_record_declared_industry` applies only when an already saved lead is checked and the record matches it.
- **The label alone is not reliable enough.** Recorded real records hold 75 described companies with a "… Manufacturing" label. From their descriptions, 16 do not make things. Ten are car dealers or dealer groups, eight of them in one family. Without that family it is 8 of 67 (12%). One reviewer judged this from short descriptions.
- **It does not show who the customer is.** Food and personal-care brands also carry manufacturing labels.

**Recommendation:** in discovery, count an industry as proven only when two things agree: the declared industry on an identity-matched record, and a quoted statement on the company's own website that it makes products. With one source, keep the lead in review. This needs the owner's approval, because it changes an evidence rule, and the website check needs a model. It is not implemented.

**Works today without a rule change:** search in review-only mode, then check the saved leads.

## 2. Company-first search configuration

**What blocks it:** `LEAD_PIPELINE_COMPANY_SEARCH` is not set on TEST. Strict requests also hit section 1.

| Setting | Value |
|---|---|
| Actor | `harvestapi/linkedin-company-search`, build 0.0.21, short mode |
| Input for 10 manufacturers | United States; industry code 25; sizes 11-50 and 51-200; 20 rows |
| Then | Company record for up to 20 companies, build 0.0.46 |
| Contacts | None |
| Worst case | Search $0.041 + records $0.08005 = **$0.12105** |
| Approval cap | $0.15 for the pilot; $0.25 is the tested maximum |

| Asked for | Rows | Worst case |
|---|---|---|
| 3 | 6 | $0.03705 |
| 5 | 10 | $0.06105 |
| 10 | 20 | $0.12105 |
| 20 or more | 40 | $0.24105, held under the $0.25 cap |

- **Ask for 11-200 people, not 10-200.** Asking from 10 also buys LinkedIn's 1-10 group, and most of those companies are too small.
- **Distribution and Contracting are refused.** They have no reviewed industry code, and the search does not widen by itself. Suggested codes to review: Wholesale, Wholesale Machinery, Wholesale Building Materials; Specialty Trade Contractors, Building Equipment Contractors.
- **Unknown until a paid test:** whether code 25 also returns sub-industries such as Machinery or Plastics.
- **Tests:** `companySearchReadiness.test.ts` covers the switch being off, the exact input, size groups, caps and refusals.

## 3. The six triggers

The planner writes seven searches: one per trigger, plus a second for leadership. It does not rely on expansion. The hosted signals are all expansion because the hosted plans chose only expansion. **Approved plans keep their old searches until they are approved again.**

| Trigger | Holdout events found by the final code | What the searches returned |
|---|---|---|
| Expansion | 2 of 13 | Real projects, plus many roundup articles |
| Leadership | 11 of 20 | The most usable trigger |
| Hiring | 1 of 4 | Many success stories and old articles |
| Funding | 0 of 3 | Real deals, often told from the investor's side |
| Product launch | 1 of 6 | Mixed; many company profiles |
| Technology | 0 of 1 | Almost only software vendors' articles |

- Some rows are very small. They show direction, not a rate.
- **Technology:** do not spend on news searches for this yet. Job posts that name a system are a better source to test.
- Only the first Company Brain industry is searched. Searching the others in turn is a separate change and was not made.
- The searches were run without a date filter, so many events are old. LISA's freshness rules were not tested here.

## 4. Independent holdout

Two sets, 81 real headlines, 47 events to find. Each was labelled and its hash recorded before the engine read it. The set 2 hash was committed first (`5adea55e`). Set 1 used the planner's own searches; set 2 used different ones.

| Headline only | Release `d39f43d0` | `6afe6ab8` | Final code |
|---|---|---|---|
| Development hits | 4 of 31 | 10 of 31 (32%) | 11 of 31 |
| Holdout 1 | 6 of 27 | **7 of 27, 1 wrong name** | 11 of 27, tuned on it |
| Holdout 2 | 3 of 20, 2 wrong | **4 of 20, 2 wrong** | 4 of 20, 0 wrong, names fixed after measuring |
| Both holdouts | 9 of 47 | **11 of 47 (23%), 3 wrong of 14 reported** | not independent |

- **The gap:** 32% on development hits against 23% on unseen ones, using the same kind of input. The gains in the earlier report were partly fitted to its own data: 6 more found in development, 2 more on unseen headlines.
- **First reading of set 2 by the code tuned on set 1:** 4 of 20 with 3 wrong names. Tuning on set 1 did not carry over to set 2.
- **The earlier 20 of 26 is not comparable.** That replay also had search snippets. Headline-only is a lower bound.
- **Not all misses are final.** In set 2, 10 of the 16 misses are kept as "company not confirmed" and would go to page reading. Whether reading resolves them is unmeasured.
- **Limits:** one labeller; web headlines, not Firecrawl results; event dates not checked. Both sets are now used up, so the next claim needs a new set.

The headlines stay in the untracked `.holdout/` folder of the worktree `~/Projects/agentory-quality`, because they are other publishers' text. Hashes, addresses and outcomes are in `holdout-results.json`.

## 5. Company websites: why 5 of 21

A website is stored only when the article is on the company's own site. For the other 16 companies, no recorded text contains an address that spells the company's name, and page text was never stored. **Looser matching cannot raise this number; it could only guess.**

Proposed order, stopping at the first proof:

1. The article is on the company's own site. Works now.
2. The page LISA reads states an address whose host spells the whole company name. Free, but yield is unknown.
3. Look the company up by name with the already approved record actor, at $0.004 per candidate. Accept only one candidate, with the same name and a matching state or city, and take the website from its record.
4. Otherwise the website stays "not confirmed".

Never build an address from a name. Never use the publisher's address. Two plausible candidates mean "not confirmed".
Seven of the 33 companies in the recorded hits also sit behind Google links that hide the article address. Following the link when the page is read would recover them.

## 6. Volume benchmarks

`scripts/dev/quality-benchmark/volume.ts` scores hand-labelled results. A person labels them without seeing Agentory's verdict. Each rate has a 95% range, uncertain charges count as cost, and duplicates never count as useful.

| Measure | LISA | ATLAS |
|---|---|---|
| Size | 100 signals, at least 10 per trigger tested | 50 companies, in two batches of 25 |
| Useful or correct | 40% useful | 90% of "qualified" are right |
| Missed good companies | counted | under 20% wrongly rejected |
| Right company | 95% | 100% |
| Duplicates | under 5% | under 2% |
| Runs completed | 95% | 95% |
| Cost | under $0.06 per useful signal | baseline first; no target until one is measured |
| Repeat purchases | 0 | 0 |

The targets are proposals. With 50 companies the ranges will still be wide. Each ATLAS batch is held under a $0.25 cap, so two batches cost at most $0.50, and website checks add to that. Each stage in REPORT.md section 7 needs its own approval.

## 7. For Account 1: goal matching

There is no direct channel, so this section is the handoff. **It has not been acknowledged.**

- LISA's word rule marked 16 of 25 hosted signals as matching a goal. Common words such as "within" and "United States" were enough.
- `brainStrategy/shadow.ts` (`lisaLexicalGoalWords`) copies that rule on purpose. Changing only one side would make the comparison wrong.
- **Request:** Account 1 owns the replacement. A match should need the goal's trigger plus its market, never a shared common word.
- **Test data offered:** the 25 labelled signals in `scripts/dev/quality-benchmark/`.
- **Not changed here:** goal matching, Company Brain, ORION.

## 8. TEST release manifest (not deployed)

**Outdated. Use section 5 of IMPROVEMENT_2026-12-26.md.** Kept as a record.

**TEST runs the release `d39f43d0` on all five functions.** An approved deployment of `6afe6ab8` was stopped partway on 2026-12-26. The three functions it had updated were rolled back the same day at 06:15 UTC, with the owner's approval. No spend change.

| Function | Live now | In this release | Roll back to |
|---|---|---|---|
| company-brain-memory | `d39f43d0` | `4509f198` | `d39f43d0` |
| daily-brief | `d39f43d0` | `4509f198` | `d39f43d0` |
| lead-pipeline | `d39f43d0` | `4509f198` | `d39f43d0` |
| lisa-monitor | `8b49289d` (same bundle as `d39f43d0`) | `4509f198` | `8b49289d` |
| pilot-chat | `d39f43d0` | `4509f198` | `d39f43d0` |

- **Effect of the rollback:** Auto on TEST can again propose buying contacts before their companies are checked. Each plan still needs the owner's approval. None of this branch's fixes are live.
- **Not included:** migrations, secrets, flags, budgets, frontend, `agent-collaboration` (not installed on TEST).
- **Flags stay as they are:** `LEAD_PIPELINE_COMPANY_SEARCH` off.

Deploy, only after approval:

```bash
scripts/test-env/brain-test deploy-fn --ref 4509f19800b0dffc5e7d66a98625baedc9526631 --confirm jekgwafobrzamoupehnn company-brain-memory daily-brief lead-pipeline lisa-monitor pilot-chat
```

Roll back that deployment, only after approval:

```bash
scripts/test-env/brain-test deploy-fn --ref d39f43d0 --confirm jekgwafobrzamoupehnn company-brain-memory daily-brief lead-pipeline pilot-chat
```

```bash
scripts/test-env/brain-test deploy-fn --ref 8b49289d --confirm jekgwafobrzamoupehnn lisa-monitor
```

**Check after deploying:** `deploy-status` shows all five as current; the spend snapshot is unchanged; an open company search still blocks with a clear question; saved leads and signals still load.
**Roll back if:** any function reports a different commit, any charge appears, or saved results do not load.

## 9. Checks on the final code

| Check | Result |
|---|---|
| LISA and company-search tests | 222 passed |
| Other tests that use LISA | 208 passed |
| Full backend run, before the last small LISA fix | 11,346 passed, 5 failed in three files that share settings when run in parallel. All 28 tests in those files pass when run separately |
| Development benchmark | 20 of 26, 7 of 7 small, 0 wrong names, unchanged |
| Types / lint | 23 known errors, unchanged; no lint errors in the changed files checked |

The frontend was not changed, and its tests were not rerun.
