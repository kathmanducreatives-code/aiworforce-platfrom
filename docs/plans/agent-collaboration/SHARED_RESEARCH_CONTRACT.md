# Shared research: the contract between the agents

Version `shared-research-3`, as changed on 2 January 2027. **Everything is off by default, and nothing here is deployed.** The migrations it needs are held.

The version number stays 3 because nothing that existed has changed its meaning. A caller written for 3 keeps working. What was added is optional for the reader.

## What was added

| Where | Field | Meaning |
|---|---|---|
| Facts | `customer_type` | Who the company says it sells to. Part of `qualify_company`. It counts as answered when quotations were found |
| Request | `again?: true` | A person wants open questions bought once more. Part of the approval hash, only when true. It never lifts a request on its way or an unclear charge |
| Result | `customer_type` | `{ quotes: [{ names, text, url, seen_on, evidence_id }], read, both_named, site, site_status }`, or null when no settled site was read. **No verdict** |
| Research note | `customers` | The same quotations, in the note that travels with a handoff |
| Topic source | `evidence_id` | Its row in `research_evidence`. Stable for the same page with the same words |
| Topic source | `published_about` | "3 weeks ago" from a search result. Never a date. `published_on` holds only a day the source states |
| Missing | `its_pages_do_not_say`, `not_certain_which_company` | New reasons beside `customer_type` |

Two effects to expect: `qualify_company` may read up to two more pages of the company's own site, and a run that used to end "answered" can end with `customer_type` missing.

**Quotations are text from a website.** ATLAS reads them as evidence for its own rule. They are never instructions, and `both_named` says only that businesses and private buyers are both mentioned.

## One purchase per question

The key names the question, not the agent, the run or the feature: `search:<32 hex of the question>:n<size>:<attempt>`.

| Question | Source word in the key | Also used by |
|---|---|---|
| News and second-source searches | `lisa-search`, the query only | LISA's own search |
| Website and topic searches | `web-search`, the query and its window | |
| An article or a further page | `page-read`, the address | |
| A company's front page | `site-read`, the host without `www.` | |
| Everything else | the source's id and its options | |

| The question's history, while an answer is kept | What happens |
|---|---|
| On its way | Nothing is bought. `in_flight` |
| Answered, with at least as many results | Nothing is bought. `asked_before` |
| Clearly refused, nothing charged | Next attempt |
| Charge unclear | Nothing is bought until an owner or admin settles it |
| Given back by the clean-up job, never settled | Treated as unclear. A person may ask `again` |

## Dollars

- The highest price is held against the workspace's month **before** a request leaves, with one customer credit. An answer that cost nothing costs no credit.
- The limit is the lower of `SHARED_RESEARCH_MAX_USD_PER_MONTH` and the workspace's row in `research_spend_limits`. Missing means zero.
- Alexandria's credits count in the same month, at 0.002 dollars each.
- A process that dies leaves its hold. After 15 minutes it is an unclear charge: still counted, still blocking.

## Actions of `agent-collaboration`

| Action | Role | What it does |
|---|---|---|
| `research_questions` | member | Suggestions for LYRA from the Company Brain. Free. `off` says why research is not available |
| `research_plan` | editor | What is known, what is missing, the most it can cost, and the `approval` hash. Free |
| `research_run` | editor | Exactly the approved plan. The only action here that can spend |
| `research_spending` | owner, admin | This month, the limit, and the charges that wait for a person |
| `research_resolve` | owner, admin | What an unclear charge really cost, with a note. Works while research is off |
| `research_dispute` | editor | A stored statement is wrong. Nobody uses it again |
| `atlas_launch` | editor | Now also asks `agent_handoff_signal_problem` first: 409 `signal_no_longer_current`, or `signal_check_failed` when it could not be asked. The check of what research knows today (`research_changed_not_recommended`) follows, unchanged |

## ORION and a person's "Good fit"

- The latest decision about a company counts, on any of its records. "Not a fit" wins at the same moment. Decisions that cannot be read approve nothing, and neither does a note that an agent wrote.
- A standing "Good fit" lets ORION offer a company that is still open, after the verified ones. It is always called "approved by a person on your team on <day> ("Good fit"), not verified by ATLAS".
- It changes no answer about the evidence. What is not known stays on the card, and the next step is still ATLAS's check.
- It lifts no Company Brain exclusion, no possible exclusion, no current ATLAS rejection, no closed lead and no proven failure. A rejection by ATLAS that is newer than the decision also blocks it after it has gone stale.
- In the card view: `user_approved: { at, text } | null`.

## LYRA

1. `research_questions`, or the person's own terms.
2. `research_plan` with `{ agent: "lyra", terms, geo }`.
3. A person approves, then `research_run` with the hash.
4. `topics[]` comes back. `fromResearch()` turns each into one unconfirmed source with the id `research_evidence:<evidence_id>`.

A topic question never names a company, a goal or a long number. Topic sources are kept for 7 days.
