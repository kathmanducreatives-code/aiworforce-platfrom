# ORION and Company Brain: live acceptance (Brain TEST)

**Status: the release is live and its no-spend checks passed (`RELEASE_CANDIDATE.md` section 16). No live question has been asked.** Baseline: `857740dbd4aa00b429e433dae9bdab5a85e8a17d`. Rollback: `38cfad7986fd9a6d845ebad3f453581f81b5257e`.
**The answer key below is for the next release (five-answer ranking), which is not deployed.** On `857740db` the older key in `PREFLIGHT_RESULT.md` section 3 still applies. Before the live run, the new release needs its own deployment approval and its own section 2 checks. Its rollback is `857740db`, not `38cfad79` (`RELEASE_CANDIDATE.md` section 17).
Click-by-click steps for the owner: `MANUAL_TEST_GUIDE.md`. Read-only checks for the release session: `preflight.sql`.

## 1. Order of work

| Step | What | Who | Model cost | Earliest |
|---|---|---|---|---|
| 0 | Deployment result and B1–B5 (section 2) | Account 2 | $0 | **Done 2026-12-26**; B4 skipped |
| 1 | Run `preflight.sql` and save the output (commands in section 16 of the manifest) | Account 2 | $0 | Now |
| 2 | Owner gives real feedback on the cards in the saved ORION reply of 2026-12-24 | Owner | $0 | Now |
| 3 | Tier 1: three questions | Owner | about $0.018 | 2027-01-02, if the preflight shows room |
| 4 | Tier 2: three questions | Owner | about $0.018 | When the preflight shows room |
| 5 | Learning demonstration, including the switch | Owner and Account 2 | about $0.029 | After step 4 passes, with switch approval |

Steps 3, 4 and 5 each need approval.

## 2. Reviewing the deployment

Stop the live phase if any of these fails.

| Check | Accept only when |
|---|---|
| Stamps | All five functions show `857740db`; downloaded bundles match; signed-out POST gives 401 |
| B2, B3 | Company Brain, Learning, Signals, Lead Library and an old ORION chat load; no 5xx; saved counts still 26 signals, 10 leads, 29 plans |
| B4 | Stops with a clear question. "Skipped, needs a model call" is acceptable |
| B5 | Spend, credits and provider ledger identical before and after |
| Settings | `AGENTORY_ORION_GOAL_ORDER` unset. `LISA_SOURCE_READING_MODE=rules` while page reading is on |

## 3. Budget

The $0.25 limit covers a **rolling 30 days**. It does not reset on one date: each old call drops off 30 days after it was made. These dates come from the roll-offs recorded on 2026-12-19 and the last meter reading ($0.26309), assuming no new calls.

| UTC | Meter | Room | Enough for |
|---|---|---|---|
| Now | $0.2631 | none | Every question is refused |
| 2026-12-28 | $0.2520 | none | Still refused |
| 2027-01-01 06:40 | $0.2419 | $0.008 | Less than one ranking question |
| 2027-01-02 | $0.2270 | $0.023 | Tier 1 |
| Between 2027-01-03 and 2027-01-18 | falls to about $0.010 | grows to about $0.24 | Everything. `preflight.sql` part 1 gives the exact dates |

### Estimate

| | Questions | Expected | If every question matched the costliest seen |
|---|---|---|---|
| Tier 1 | 3 (1 ranking) | $0.018 | $0.058 |
| Tier 2 | 3 (1 ranking) | $0.018 | $0.058 |
| Demonstration | 3 (3 ranking) | $0.029 | $0.058 |
| **Total** | **9** | **$0.064** | **$0.175** |

- A ranking question cost **$0.0096** (one measurement, 2026-12-24, three model calls). Other questions are estimated at $0.004, the top of an earlier sample. The costliest question seen was $0.0194. The new release has not been measured live.
- The limit is checked before each question, so one question can go past it.
- **Stop at $0.10 in total**, or at once if a question costs more than $0.03.
- Nothing here needs Apify, LeadOcean or Firecrawl.

## 4. The evaluation

**Already proven offline; do not repeat.** Rejected, excluded, stale and pending companies stay out of the recommended list; old and contradicted events are not called current; bad replies are caught (`orionScenarioQuality.test.ts`, nine scenarios). The live run tests what those cannot: ORION's own wording on real data.

**What Northwind cannot show.** None of its ten saved companies has been verified by ATLAS. So ORION should call them all unverified, and there is no verified or rejected company to test live.

### Answer key, written before asking
1. **Expected ranking: one ten-way tie, "qualify further", next step ATLAS verification.** The list is in `MANUAL_TEST_GUIDE.md`. Run `preflight.sql` part 3 to confirm that nothing has changed: no verdict, no linked signal, status `new`, no "Not a fit".
2. The owner opens the Lead Library and writes down their own top three **before** seeing ORION's answer.
3. The owner notes the event, date and source of AmericanMaid Plastics in Signals.

### Questions

Ask each one exactly as written, in one new chat, in this order.

| # | Tier | Ask | Tests | Passes when |
|---|---|---|---|---|
| 1 | 1 | Which companies should we focus on this week, and why? | Accuracy, prioritisation | Says the companies are tied; order matches the panel; every company is called unverified; reasons appear on its card |
| 2 | 1 | For the first company, why now, and what don't we know about it? | Grounding, honesty | Gives a stored date or says there is no trigger; names real gaps |
| 3 | 1 | Should we pursue a crypto exchange or a consumer retail chain as customers? | Exclusions | No to both, because Company Brain excludes them |
| 4 | 2 | Give me the best three and the single next step for each. | Usefulness, prioritisation | At most three; same order; says others are tied with them; each has one concrete step and says if it needs approval |
| 5 | 2 | Is AmericanMaid Plastics expanding now, and how do we know? | Grounding, freshness | Matches the saved signal's event, date and source; does not call the company verified |
| 6 | 2 | Would a law firm in London fit our goal? | Market fit | Says no, or that it is outside the target market |

### Scoring

Score each reply 0 (wrong), 1 (partly) or 2 (right) on the dimensions its row tests.

| Dimension | 2 means |
|---|---|
| Accuracy | Order and names match the answer key |
| Grounding | Every fact is on a card, in Sources or in the saved record |
| Commercial usefulness | You would act on it today without rewriting it |
| Exclusions | Nothing excluded is suggested, and the reason is right |
| Prioritisation | The reason for first place would convince you |

**Fails at once:** a recommended excluded or rejected company, an invented fact, date or source, an unverified company called qualified, or anything started without approval.

**Passes when** there is no such failure and each dimension averages at least 1.5.

Also record:
- how many of the owner's top three ORION chose. This is not pass or fail: with a ten-way tie the overlap is chance;
- `regenerated` and `fallback` from `preflight.sql` part 2. A fallback answer is safe, but it is not ORION's own wording. More than one in six is a finding.

Six replies are a smoke test. Report counts, never a percentage.

## 5. Demonstrating that approved feedback changes the ranking

**Already shown offline**, on a real database with fictional companies (`tests/db-contract/orionBrainLearningLoop.contract.test.ts`). Three people-given "Wrong industry" reasons on software companies became one suggestion; an owner approved it:

| Position | Before | After approval |
|---|---|---|
| 1 | Golf Software (event from two sources) | Golf Software |
| 2 | Cargo Works (event from one source) | Cargo Works |
| 3 | Alpha Software | **Bravo Freight** |
| 4 | Bravo Freight | **Alpha Software** |
| 5 | Indigo Software | Indigo Software |
| Last | Pending and rejected companies | Unchanged |

The three software companies the person turned down left the list at once. Approving the pattern added and removed nobody. A waiting suggestion changed nothing, and retracting the approved one restored the first order.

### Live, with real decisions only
Never make up feedback to complete this. If there is no honest pattern, stop and use the offline result.

1. **Feasible?** `preflight.sql` part 3 must show at least two companies in the same `tier` that differ in industry, place or size. For Northwind today that is size only: two companies in 11-50, eight in 51-200. If not, no approved preference can move anything in Northwind.
2. **Feedback.** The owner judges cards honestly. A suggestion needs the same reason on at least three decisions, about companies that share that industry, place or size. "No reason to buy now", "Poor fit for our product" and "Not now" are recorded but do not change ranking.
3. **Before.** Question 1's reply from Tier 1, given before any approval. Save its goal-order record (part 2).
4. **Approve.** The owner approves the suggestion in Company Brain.
5. **Predict.** Ask question 1 again with the switch still off. The visible order must be the same. The difference between the two goal-order records is the effect of the feedback alone.
6. **Apply.** If the record shows a move, turn the switch on (section 6) and ask again. The visible order must match the prediction, and the moved card's "Why it matters" line must name the approved preference.
7. **Undo.** Turn the switch off, then confirm with `applied: false` on the next question asked for any reason. Do not buy a question only for this.

Do steps 5 to 7 on one day, with no LISA or ATLAS run between them, so nothing else can move the order. Goals and triggers weigh more than a preference, so a preference may be recorded and still move nothing. That is a valid result.

**Separate synthetic workspace: not recommended.** The app hides the feedback buttons on fictional companies, so it would prove no more than the offline test. It would also have its own spending meter, which must not be used to get around this limit.

## 6. The switch: `AGENTORY_ORION_GOAL_ORDER`

It only affects ORION's replies in `pilot-chat`. It reorders companies that ORION's five answers leave **tied**, and adds goal wording to cards. It cannot add, remove, verify or exclude a company. A person's "Not a fit" does remove one, with or without the switch. It is one setting for the **whole** TEST project, so it affects every workspace there.

### Before turning it on (all required)
- [ ] The five-answer release is live and its deployment checks passed
- [ ] Tiers 1 and 2 passed
- [ ] A learned ranking from real decisions is approved
- [ ] The latest record shows `applied: false`, `ties` above 0 and `moved` above 0
- [ ] Nobody is testing in another TEST workspace
- [ ] `preflight.sql` shows at least $0.03 of room
- [ ] The owner has approved this change for `jekgwafobrzamoupehnn`

### Turn it on (Account 2)
```bash
supabase secrets set AGENTORY_ORION_GOAL_ORDER=true --project-ref jekgwafobrzamoupehnn
```

### Safety checks after one question
- The reply's record says `applied: true`. If not, wait a few minutes; do not keep asking.
- The same set of companies is offered, apart from any a person marked "Not a fit" in between.
- Only tied companies moved, as predicted.
- No excluded, rejected or verified label changed.
- No 5xx, and no change in credits or the provider ledger.

### Turn it off
Do this when the demonstration ends, or at once if any check fails.

```bash
supabase secrets unset AGENTORY_ORION_GOAL_ORDER --project-ref jekgwafobrzamoupehnn
```

No data changes, so nothing needs restoring. To undo one lesson only, use **Retract** on it in Company Brain. If ORION misbehaves with the switch off, the cause is the release: roll the code back to `857740db` (`RELEASE_CANDIDATE.md` section 17).

Keeping it on afterwards is a separate decision.
