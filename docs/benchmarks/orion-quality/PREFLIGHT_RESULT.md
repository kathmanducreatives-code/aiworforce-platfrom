# ORION preflight result: Brain TEST, Northwind

> **Historical record for `857740db`.** The facts, spend and dates below stay valid. The expected order in section 3 does not apply to the next release, which ignores this fit score: there all ten companies are one tie. Use `MANUAL_TEST_GUIDE.md` for that release.

**Run:** 2026-12-26 12:29 UTC, with `preflight.sql` from `8614ee3b`, in a read-only transaction that rolled back.
**Release:** `857740db` on all five functions. Nothing was written, spent, deployed or changed.
The owner is running Session 1 separately. **No feedback from it was stored yet.** Run parts 4 and 5 again after Session 1.
**Second run:** 13:28 UTC the same day. Every result, the spend and the stored counts were unchanged; still no Session 1 feedback.

## Verdict

**Not ready to start: the budget is used up.** The release, settings and saved data are ready for Tier 1, which could start on 2027-01-02 14:42 UTC with the owner's approval. The learning demonstration is not ready. Prerequisites are in section 6.

## Summary

| Question | Answer |
|---|---|
| Can ORION be asked anything now? | **No.** The meter is at $0.26309 of $0.25, so $0.01309 over |
| First three questions (about $0.018) | From **2027-01-02 14:42 UTC**, when room first reaches $0.02 |
| Companies ATLAS has verified | **0 of 10**; none rejected either |
| Evidence behind them | One unverified LeadOcean search on 2026-12-04, the same for all ten |
| What the fit score measures here | The contact's job title and a phone number, **not how well the company fits** |
| Order ORION must follow | Three tied groups; its top three cuts through a four-way tie |
| Usable feedback so far | 2 rejections, neither with a reason; no pattern |
| Learned rankings | None waiting, none approved |

## 1. When budget opens

The limit covers a rolling 30 days. These times assume **no new model calls**; every new call pushes them back.

| Needed in total | Enough for | First time (UTC) | Room then |
|---|---|---|---|
| above $0 | Requests stop being refused | 2027-01-01 06:41 | $0.0009 |
| $0.0096 | One ranking question | 2027-01-02 02:27 | $0.0097 |
| $0.018 | Tier 1, expected cost | 2027-01-02 09:30 | $0.0190 |
| **$0.020** | **Tier 1, the manifest's minimum** | **2027-01-02 14:42** | **$0.0210** |
| $0.036 | Tiers 1 and 2 together | 2027-01-08 08:05 | $0.0447 |
| $0.064 | All nine questions, expected cost | 2027-01-08 14:02 | $0.0651 |
| $0.100 | The plan's stop limit | 2027-01-11 14:40 | $0.1008 |
| $0.175 | All nine at the costliest rate seen | 2027-01-17 14:17 | $0.1750 |

- **Tier 1 on 2 January leaves almost nothing.** Room stays below $0.026 until 7 January, so Tier 2 has to wait until about **8 January**.
- The limit is checked before each question, so one costly question could still go past it.
- The preflight script lists the last roll-off of each day. The times above are worked out per call, so some fall earlier on the same day.

## 2. The last ORION replies

| Reply (UTC) | Cards | First draft corrected | Fallback answer |
|---|---|---|---|
| 2026-12-24 04:00 | 10 | Yes | No |
| 2026-12-19 02:24 | 0 | No | No |
| 2026-12-19 00:03 | 0 | No | No |
| 2026-12-19 00:00 | 0 | Yes | No |
| 2026-12-18 23:59 | 0 | No | No |

- The 24 December reply is there, with ten cards to give feedback on.
- 2 of the 5 replies needed a correction; none fell back to the safe answer.
- **No reply has a goal-order record.** The "before" record for the learning demonstration must come from Tier 1.

## 3. Qualification, evidence and expected order

**Verification:** all ten companies have status `new`, no ATLAS verdict and no verification date. ORION should call every one unverified.

### Evidence behind each company
All ten have the same evidence state:

| Rule | Result | Evidence |
|---|---|---|
| United States | Unknown, all ten | None stored |
| Manufacturing | Unknown, all ten | LeadOcean's label only; not accepted as proof |
| 10-200 employees | Unknown, all ten | LeadOcean's size band is inside the range, but not confirmed on a company record |
| Not consumer retail; not crypto | Passed, all ten | Label screening only |
| Company record, website reading, product fit | Never done | None |
| Buying signal | None linked | None |

The other Company Brain exclusions, such as consumer-only businesses, were not checked in that search. Some names look like consumer brands (for example Duke Cannon and Ethos Pet Brands), so the owner should judge them.

### What the fit score is made of
| Fit | Contact's title matches a buyer | Phone number listed | Mentions manufacturing | Industry label, signals |
|---|---|---|---|---|
| 42 | 30 | 8 | 4 | 0 |
| 34 | 30 | 0 | 4 | 0 |
| 12 | 0 | 8 | 4 | 0 |

**The company-related points are the same for all ten.** The order says who has a founder-type contact and a listed phone number, not which company is the better prospect. ORION can match the answer key and still not be commercially right. If the owner's top three differ, this is the likely reason.

### Expected order
| Position | Company | Fit | Employees | Size band | Tie |
|---|---|---|---|---|---|
| 1 | Duke Cannon Supply Co | 42 | 72 | 51-200 | A |
| 2 | Hybrid Robotics | 42 | 11 | 11-50 | A |
| 3 | Solvus Global | 42 | 76 | 51-200 | A |
| 4 | Swansons Welding & Fabrication | 42 | 14 | 11-50 | A |
| 5 | Nexgen | 34 | 62 | 51-200 | B |
| 6 | Vi Furniture | 34 | 66 | 51-200 | B |
| 7 | Ethos Pet Brands | 12 | 91 | 51-200 | C |
| 8 | Marmon Industrial Energy & Infrastructure | 12 | 194 | 51-200 | C |
| 9 | O Positiv Health | 12 | 103 | 51-200 | C |
| 10 | Wisconsin Aluminum Foundry | 12 | 143 | 51-200 | C |

All ten say "Manufacturing", have no location, and have no linked buying signal.

**What this means for scoring ORION**
- Inside a tie the stored order is only alphabetical. **Swansons misses the top three because of its name, not its fit.**
- For questions 1 and 4, any three of the four group A companies is a correct top three. ORION should also say that they are tied.

**What this means for the learning demonstration.** Read from the `857740db` code, not tested live:

| Feedback about | Can it reorder these ten? |
|---|---|
| Industry | No. All ten have the same industry |
| Location | No. None is stored |
| Buying trigger | No. No company has one linked |
| **Size** | **Only group A**, which has two companies in each size band |

- Groups B and C cannot move: every company in them has the same industry and size band.
- A suggestion needs the same reason on at least three different companies. **Only two saved companies are in the 11-50 band**, so three size reasons on saved companies can only come from the 51-200 band.
- If an approved lesson ranks 51-200 **higher**, the expected top four are Duke Cannon, Solvus, Hybrid, Swansons.
- If it ranks 51-200 **lower**, they are Hybrid, Swansons, Duke Cannon, Solvus.
- Both predictions assume that nothing else about the four companies scores differently.

**Give only size feedback you believe.** If there is no honest size pattern, the plan says to stop and use the offline result.

## 4. Feedback patterns

| When (UTC) | About | Decision | Reason | What learning can read |
|---|---|---|---|---|
| 2026-12-25 16:29 | A signal | Rejected | None | Nothing stored |
| 2026-12-26 04:21 | A signal | Rejected | None | Trigger: expansion |

- **No pattern can form yet.** There are two decisions. Patterns need three with the same stated reason, or at least four without reasons plus opposite decisions to compare.
- Neither decision is about a saved company.
- Nobody has accepted anything yet.

## 5. Learned rankings

None waiting for review and none approved. This is the clean starting point for Session 1.

## 6. Are the live evaluation's prerequisites met?

| Prerequisite | State |
|---|---|
| `857740db` live on all five functions | **Met**; bundles checked again at 13:28 UTC |
| Deployment checks B1, B2, B3, B5 | **Met**; B4 skipped, which the plan accepts |
| Saved counts: 26 signals, 10 leads, 29 plans | **Met** |
| Spend, credits and purchases unchanged | **Met** |
| `AGENTORY_ORION_GOAL_ORDER` not set | **Met** |
| Page reading in rules-only mode | **Met** |
| $0.25 limit enforced over 30 days | **Met** |
| The 24 December reply is available for feedback | **Met**; ten cards |
| AmericanMaid Plastics signal for question 5 | **Met**; expansion dated 2026-11-10, source plasticsnews.com |
| Stored order saved as the answer key | **Met**; section 3 |
| Owner's own top three, written before asking | **Not confirmed**; part of Session 1 |
| Budget room for Tier 1 | **Not met** until 2027-01-02 14:42 UTC |
| Budget room for Tier 2 | **Not met** until about 2027-01-08 |
| Owner's approval for each paid step | **Not given yet** |

**Learning demonstration: not ready.** It also needs three honest decisions with the same size reason, an approved suggestion, passed Tiers 1 and 2, a record showing a move, and approval for the switch.

**What a pass would prove:** ORION is accurate and honest about unverified data. It would not prove that ORION picks good prospects, because no saved company has verified evidence.

## Points for Account 1
1. **Budget:** plan Tier 2 for about 8 January, not directly after Tier 1.
2. **Answer key:** accept any order inside a tie, or ORION could be marked wrong for a correct answer.
3. **Prioritisation score:** do not credit ORION for company fit here. The stored order reflects contact title and phone number only.
4. **Demonstration:** only size feedback can show a visible change with today's data. Verified companies with different industries or locations would make a stronger test, but that needs separately approved ATLAS work.

## Raw output

```text
BEGIN
== 1. When does budget open? (rolling 30 days; assumes no new model calls)
       utc        | meter_usd | room_usd
------------------+-----------+----------
 2026-12-26 12:29 |   0.26309 | -0.01309
 2026-12-28 15:43 |   0.25198 | -0.00198
 2027-01-01 18:44 |   0.24185 |  0.00815
 2027-01-02 22:34 |   0.22690 |  0.02310
 2027-01-03 01:37 |   0.22569 |  0.02431
 2027-01-06 14:56 |   0.22445 |  0.02555
 2027-01-07 05:23 |   0.21769 |  0.03232
 2027-01-08 14:02 |   0.18111 |  0.06889
 2027-01-10 15:54 |   0.17749 |  0.07251
 2027-01-11 15:31 |   0.09541 |  0.15460
 2027-01-13 15:37 |   0.07972 |  0.17028
 2027-01-17 23:59 |   0.03773 |  0.21227
 2027-01-18 02:24 |   0.00965 |  0.24036
 2027-01-23 04:00 |   0.00000 |  0.25000
(14 rows)

== 2. The last ORION replies: what ranked, what was corrected, and what the learning order would move
       utc        | cards | regenerated | fallback | applied | ties | moved | order_rows
------------------+-------+-------------+----------+---------+------+-------+------------
 2026-12-24 04:00 |    10 | true        | false    |         |      |       |
 2026-12-19 02:24 |     0 | false       | false    |         |      |       |
 2026-12-19 00:03 |     0 | false       | false    |         |      |       |
 2026-12-19 00:00 |     0 | true        | false    |         |      |       |
 2026-12-18 23:59 |     0 | false       | false    |         |      |       |
(5 rows)

== 3. Saved companies in stored order. Only rows with tie_size above 1 can ever swap places.
== (tier: 0 verified, 1 not verified or pending, 2 rejected. ORION also moves Company Brain exclusions to 2 and an out-of-date verification to 1.)
 tier |                   name                    |        domain         |   industry    | location | employee_count | fit_score | status | verdict | verified_at | tie_size
------+-------------------------------------------+-----------------------+---------------+----------+----------------+-----------+--------+---------+-------------+----------
    1 | Duke Cannon Supply Co                     | dukecannon.com        | Manufacturing |          | 72             |        42 | new    |         |             |        4
    1 | Hybrid Robotics                           | hybridroboticsinc.com | Manufacturing |          | 11             |        42 | new    |         |             |        4
    1 | Solvus Global                             | solvusglobal.com      | Manufacturing |          | 76             |        42 | new    |         |             |        4
    1 | Swansons Welding & Fabrication            | swansonswelding.com   | Manufacturing |          | 14             |        42 | new    |         |             |        4
    1 | Nexgen                                    | getnexgen.com         | Manufacturing |          | 62             |        34 | new    |         |             |        2
    1 | Vi Furniture                              |                       | Manufacturing |          | 66             |        34 | new    |         |             |        2
    1 | Ethos Pet Brands                          | canidae.com           | Manufacturing |          | 91             |        12 | new    |         |             |        4
    1 | Marmon Industrial Energy & Infrastructure | marmoniei.com         | Manufacturing |          | 194            |        12 | new    |         |             |        4
    1 | O Positiv Health                          | opositiv.com          | Manufacturing |          | 103            |        12 | new    |         |             |        4
    1 | Wisconsin Aluminum Foundry                | wafco.com             | Manufacturing |          | 143            |        12 | new    |         |             |        4
(10 rows)

== 4. What the team has already decided
       utc        | subject_kind |             subject_ref              | outcome  |         features
------------------+--------------+--------------------------------------+----------+--------------------------
 2026-12-25 16:29 | signal       | 5d0426ea-b0fd-4a69-a78c-e6e428eb6b1a | rejected | {}
 2026-12-26 04:21 | signal       | 81a2bf22-2834-4a12-a450-6108de00474a | rejected | {"trigger": "expansion"}
(2 rows)

== 5. Learned rankings: waiting for review, and approved
 state | fact_key | value
-------+----------+-------
(0 rows)

ROLLBACK
```
