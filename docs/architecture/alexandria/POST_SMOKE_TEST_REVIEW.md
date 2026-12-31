# After the smoke tests: what the first real answers changed

31 December 2026. C1, C2 and C3 are done. Everything here was worked out offline: nothing was bought, sent, deployed or switched on.

**Two kinds of evidence are used, and kept apart:**

- **Measured:** your totals, and the public originals (employers' own job boards, SEC's free register, Firecrawl's and PredictLeads' published formats).
- **Not yet measured:** anything that needs the stored answers on your Mac. The free reread now prints it as counts. Those places say **needs the reread**.

## 1. Costs

| Stage | Tools answered | Credits | Running total | Balance after |
|---|---|---|---|---|
| C1 | CompanyEnrich 0, Lever 1 | 1 | 1 | 8,111 |
| C2 | Hirebase: 1 job + 1 folded duplicate, at 4 each | 8 | 9 | 8,103 |
| C3 | PredictLeads events 10, openings 10, Greenhouse 5, Ashby 5, Workable 5, SEC search 5, Trends 5 + 5 | 50 | 59 | 8,053 |
| C3 | SEC Form D, failed | 0 | 59 | 8,053 |

Planned for C3: 55. The only failure would have cost 5, and a failed call is free: 55 − 5 = 50. The balance, the test key and our record all agree. **59 credits is $0.118. Nothing is unexplained.** The split per tool follows from the reviewed prices and your total; the report itself has not reached me, so the reread should confirm it line by line.

## 2. The SEC failure and the six rejected results

**The failure was our mistake.** The filing number came from an example in Firecrawl's description of the tool. SEC's register has no such filing: that issuer has two, with other numbers. The answer "not found" was right.

Fixed:

- The test now uses a filing that SEC's register lists.
- The issuer's SEC number is now sent too. Without it, a notice filed by an agent can be missed, because its filing number then starts with the agent's number, not the company's.
- The error code of a failed call is shown in the report. Before, it said only that it failed.

**The six rejections were right, for a reason we did not show.** SEC's own free search for "Anduril Industries" also returns exactly six Form D notices, from four issuers: `MWSI VC Anduril Industries-I, LLC`, `MW LSV Anduril Industries-II, LLC`, and two one-deal funds of `CGF2021 LLC`. Their names show funds set up to buy the company's shares. Money raised by such a fund is not money raised by the company. Counting them would have invented six funding rounds.

They are now counted as `fund_named_after_company`, apart from `other_company`. Two more cases are handled: a company that is the second of several joint issuers is found, and two different companies with one name are refused.

**Not solved:** an exact name match is still a match by name. SEC gives no website. A person, or an address check, must confirm it.

## 3. The same job from several tools

PredictLeads and Hirebase collect jobs from employers' own boards and give them their own ids. So one vacancy came back twice, looking like two.

**It was never counted as independent evidence:** no job advert has any independent weight in LISA's rules, and a test now holds that for any number of copies. But it was listed twice. Now each vacancy is listed once. In order of certainty, two adverts are the same when they have:

1. the same number on the employer's job system, wherever it is written in the address;
2. the same address;
3. the same requisition number, for one job advertised in several towns;
4. from two **different** tools only: the same company, title and place.

The employer's board is always the one kept, and it notes where else the job was seen. Two adverts with different numbers on one system stay two vacancies.

**Measured on GitLab's real public board:** its 243 adverts are 240 vacancies. A made-up second listing of all 243, under new ids, was recognised completely: every one matched the right job when the address carried its number, and 237 of 243 when only title and place were left. The six others matched a different advert with the same title and place. How many of PredictLeads' real GitLab jobs overlap: **needs the reread**.

**Cost:** the normal plan asks one source per company, the employer's board if its address is confirmed and PredictLeads otherwise. The smoke test asked both on purpose.

## 4. Mapper corrections

| Tool | What was wrong or missing | Now |
|---|---|---|
| PredictLeads jobs | `recruiter_data` can hold a recruiter's name and contact. **It was not on our removal list, so your stored test answers may contain some** | Removed before anything is stored. The reread counts what is there |
| PredictLeads jobs | `last_seen_at` was ignored | A job not seen for 30 days is not called open |
| PredictLeads events | The article's `author` and a `contact` were kept. One article under two events counted twice | Removed. Counted once |
| All jobs | Descriptions could carry e-mail addresses and phone numbers into the excerpt | Removed |
| Greenhouse | One job advertised in several towns looked like several | Folded by the employer's own number |
| SEC Form D | See section 2 | |
| CompanyEnrich | A tie gave no information | See section 6 |
| Trends | No reader at all | See section 5 |

## 5. Quality of the three main sources

| | PredictLeads | Greenhouse | Hirebase |
|---|---|---|---|
| **Source** | Events: the linked article is the source, PredictLeads is not. Jobs: the employer's careers page | The employer itself | The employer's page, but some adverts come from agencies. Those are dropped |
| **Company identity** | Every record names a company by its website. Records about another one are dropped | Every one of GitLab's 243 jobs names the employer | Website and LinkedIn page per job. Strong for finding, still to be confirmed |
| **Freshness** | Jobs often have no posting date, only "first seen". We say so | Real first-published date on all 243. Only 106 are from the last 30 days | Asked for the last 30 days only |
| **Trap** | Its own confidence score and category are not used as proof | `updated_at` is worthless for freshness: all 137 older jobs were "updated" within 30 days | Similar titles, folded duplicates that are billed |
| **Relevance** | One lookup returns every kind of event; LISA keeps the kind it asked about | Whole board. On the first page of 100, 10 matched the test's three roles and were recent | Only the titles asked for |
| **Verdict for now** | Best candidate for a second source. Unproven | Best proof that a job is open. Use when the board address is known | For finding companies by role. Dear at $0.008 to $0.016 each |
| **Needs the reread** | Share of articles that are the company's own or a press wire, age of events, which of LISA's categories have anything | Same counts, on the answer itself | One job is far too few to judge. Only the benchmark can |

The GitLab figures are from its public board on 31 December, not from the bought answer.

## 6. Which website belongs to the company

GitLab has several addresses in CompanyEnrich's list under exactly its name. **None is chosen for you, and that stays so.** What is new:

- All candidates are returned, with what speaks for each: our own records that already carry that address (a LinkedIn page, a company record, an e-mail address, a job advert), and whether the address is the name itself.
- This only sets the **order**. First place is a suggestion to check.
- A tie is settled only when **every** candidate's own site was looked at and exactly one is left. One unread site, or two that carry the name, and it stays a question for a person.

Looking at a site costs 1 plain Firecrawl credit each and is not built into any automatic step.

## 7. Search trends for LYRA

`_shared/contentIntel/searchInterest.ts` reads both answers. It was checked against Firecrawl's full published examples and an invented answer in the size of yours (53 points, 3 rising, 12 top).

| Case | What happens |
|---|---|
| Latest week unfinished | Never used, even if the mark is missing. It would look like a fall every time |
| No data for a week | Not treated as zero. Any gap in the last four weeks: no direction |
| Too few searches | "Not enough data", never "no interest" |
| Direction | Middle value of the last 4 full weeks against the 12 before. At least 25% up or 20% down, at least 5 points, and three of the four weeks agree |
| One strong week | A spike, not a rise |
| Place or term differs from the question | Answer refused |
| Dates | UTC. The written date and the number beside it must agree |
| Breakout | No percentage. Told as "grew very fast, often from almost nothing" |
| Rising and top overlap | One entry per search |
| Season | One year of data cannot show a yearly pattern. The sentence says so |

How LYRA uses it: `AGENT_CAPABILITY_UPGRADES.md`, section LYRA. **Still blocked for customers:** no licence terms for Trends have been found, and the code refuses customer use.

## 8. What the reread showed

The owner ran it on 31 December 2026 and sent these totals, not the full file.

| Tool | Kept for LISA | What it says |
|---|---|---|
| Greenhouse | 10 | Exactly what GitLab's public board gives for the same roles, 30 days and first page. **The reader is right** |
| PredictLeads jobs | 36 | GitLab's whole public board has only **26** jobs of these roles from the last 30 days. So at least 10 of the 36 are older there, or already gone. PredictLeads often gives only the day it first saw a job |
| Both together | 37 the same | Counted on the full lists, before roles and dates are applied. That is why it can be more than 36 or 10 |
| PredictLeads events | 1 | Readable. One company says nothing about how useful it is |
| Hirebase, Lever | 1 and 1 | As expected |
| Trends | 53 points, 12 searches | As expected |

**For the 30-company test:** nothing in these totals contradicts the readers. PredictLeads jobs carry the risk of being called new when they are not. Our own rule already marks "first seen" days as not a real date, the limit of "at least half with a real date" counts them, and the judges open the links. Nothing in the method was changed.

**Not sent:** the reasons for what was left out, the age of the events, and the count of recruiter fields.

## What remains uncertain

1. **The attached reports did not arrive.** Everything marked "needs the reread" above.
2. Whether the corrected Form D call works. It was not repeated. One call costs 5 credits, or it can wait for the benchmark.
3. Whether Trends' warnings look as documented: no real warning has been seen.
4. Whether any of this is better than today's path. Only the 30-company test answers that.
5. Licences: Trends, job boards, and showing PredictLeads, CompanyEnrich and Hirebase results to customers.
