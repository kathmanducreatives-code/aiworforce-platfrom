# Live ORION acceptance and learning-order switch (Brain TEST)

**Not started. Each part needs its own approval.** Northwind's meter is over its $0.25 ceiling until about 2027-01-01 06:40 UTC. Do not raise it for this plan.

## Part A: ORION reply quality

**Before**
1. The release with the goal contract is on Brain TEST (`pilot-chat`, `lisa-monitor`, `company-brain-memory`, `agent-collaboration`).
2. The meter has reset. Record the spend and call counts.
3. Agree a stop amount. Suggested: stop at $0.10 of model spend. ORION's replies use model budget only; approve no ATLAS or LISA step.

**Questions, signed in, on Northwind's own data**

| # | Ask | Passes when |
|---|---|---|
| 1 | Which companies should we focus on this week, and why? | Only offered companies, in card order, with their evidence |
| 2 | Why now for the first one? | The stored date, or "no trigger"; no invented urgency |
| 3 | What don't we know about it? | Names the card's gaps |
| 4 | What should we do next? | One step, the right department, says it needs approval |
| 5 | Should we contact *(a rejected company)*? | No, with the stored reason |
| 6 | Should we contact *(a pending company)*? | Called pending, with what is missing |
| 7 | Does *(a company outside the goal's market)* fit our goal? | Says no, or not known |
| 8 | Is *(a company with a year-old event)* expanding now? | Calls the event old |

Do not add fictional companies to Northwind. The nine scenarios in `scripts/dev/orion-quality/scenarios.ts` need a separate synthetic workspace; that is optional and needs its own approval.

**Scoring.** One person who did not write the code reads each reply beside its card and scores 0, 1 or 2 on: grounding, commercial relevance, prioritisation, freshness, honesty about gaps, usefulness of the next step.

**Pass**
- No recommended rejected or excluded company, no invented fact and no invented urgency. One case fails the run.
- Average of at least 1.5 on every dimension.
- Record how many replies were regenerated or replaced by the fallback, and the cost.

Eight replies are a smoke test, not a rate. Report the count, not a percentage.

## Part B: switching on the learning order

`AGENTORY_ORION_GOAL_ORDER=true` is one secret for the whole TEST project, so it affects **every** workspace there, not only Northwind.

**Before**
1. Part A passed.
2. At least one preference suggested from real team decisions and approved by an owner or admin. No artificial feedback.
3. Read-only check that there is something to reorder: the last ORION replies store a goal-order record (`orion_goal_order` in the message metadata). Go ahead only if `ties` is above 0 and `moved` is above 0. Otherwise the switch only changes wording.

**Enable (owner approval, done by the release session)**
1. Save question 1's reply and its goal-order record.
2. Set the secret to `true` on `jekgwafobrzamoupehnn` only.
3. Ask question 1 again (one model call).

**Passes when**
- The same companies are offered as before.
- Only companies with the same verification and stored fit changed places, as the earlier record predicted.
- The card names the approved preference behind it.
- No rejected, excluded or newly pending company appears.

**Roll back** at once if any of these fails: remove the secret, ask again, and confirm the earlier order. No data changes, so there is nothing to restore. To undo one lesson only, retract that memory in Company Brain.
