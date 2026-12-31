# Quality benchmark plan

## What has been tested so far

**Verified, offline, $0:** ten invented companies in ten industries run through today's path and the proposed one.

```bash
deno run scripts/alexandria-bench/run.ts
```

```bash
deno test --allow-read tests/edge-functions/_shared/alexandriaBench.test.ts
```

| Measure | Today | With Alexandria |
|---|---|---|
| Website known, and correct | 1 of 10 | 8 of 10 |
| Fit decided, and correct | 1 of 10 | 8 of 10 |
| Confirmed by two independent sources | 0 | 1 |
| Contradictions shown | 0 | 1 |
| Recommended, and right | 0 | 3 |
| Recommended wrongly | 0 | 0 |
| Dropped correctly | 0 | 4 |
| Paid for the same question twice | not measured | 0 credits |
| Cost, using invented responses at published prices | $0.004 | $0.144 |

**These figures do not predict real quality.** The answers were written by us, including the mistakes. They show that the rules behave: two companies sharing a name stay unknown, a copied press release is not a second source, a cancelled project is dropped, an empty job board is not read as an error, and an unclear charge stays held.

**Corrected after the first version.** The first set of invented answers used wrong field names for job boards and SEC filings, and treated an amount *offered* in a filing as the amount raised. The answers now follow the providers' published examples and are read by the real mapper (`_shared/lisa/alexandriaMap.ts`).

The run uses the product's real modules for reading provider answers, evidence levels, copied text, record merging and the ledger. It approximates two things: what today's search extracts from a headline, and the final fit decision (country and size only). The "today" column therefore understates today's path when page reading is on.

## Live test: same companies, both ways

**Prepared. Not started. It needs your approval and spends up to $2.90.**

### What is ready, and what is missing

| Part | Status |
|---|---|
| Company list | 24 names proposed, in the agreed mix. **You add six companies under 20 people from your own market** and change any name you like |
| Truth sheets | Empty sheet and checker ready. **Two people fill them in** |
| Limits and verdict | Fixed on 31 December 2026, in code, before any result |
| Highest cost | Calculated from the reviewed prices |
| Scoring | Ready and tested on invented results |
| The script that runs both paths and records the results | **Not built.** I build it after you approve the list and the limits. It reuses the smoke test's ledger, hidden key and hard limit |

Check the list and its cost, offline and free:

```bash
deno run --allow-read scripts/alexandria-bench/paired/paired.ts
```

### The companies

30 real ones, five each from manufacturing, healthcare, software, logistics, construction and professional services. At least eight outside the US, six under 20 people, and four that share their name with something else (proposed: Linear, Mercury, Suffolk Construction, Mace). None comes from a provider's results, and the list gives no websites away.

A person adds the job board address for up to ten, read from the company's own site, and marks up to ten US companies for the SEC check.

### The truth

1. Two people each fill in a sheet: website, country, size band, fit, and real events of the last 180 days. Every answer has a link. "Unknown" is a valid answer.
2. **Fit** is judged against one ideal customer profile, written down before they start.
3. They work alone, before any result exists. Then they settle differences in a third sheet.
4. The checker refuses the sheets if one person filled in both, if a link is missing, if they were finished after the test, or if the two agree on less than 80%. Then the question was unclear, and nothing can be measured against it.

### The two paths

- **Today:** LISA's search and page reading, plus Apify's company record and job search. Unchanged rules.
- **With Alexandria:** the same, plus the tools below.
- Same companies, same day, same limits. Failures count.
- Two judges read every claim, mixed, without knowing which path found it. They mark: does the source support it, and would I act on it?

### Limits

| Measure | Limit | If missed |
|---|---|---|
| Wrong websites accepted | At most 1 | **Stop** |
| Companies wrongly called a fit | No more than today | **Stop** |
| Claims the source supports | At least 90% | **Stop** |
| Claims both judges would act on | 10 points above today | Fix and repeat |
| Claims with a real date | At least half | Fix and repeat |
| The same thing shown twice | None | Fix and repeat |
| Cost of one useful claim | At most twice today | Fix and repeat |
| Slowest 5% of companies | Under 60 seconds | Fix and repeat |
| Bought twice, or failures labelled wrongly | None | Fix and repeat |

**Go on** needs every limit met **and** a gain larger than chance: companies with something useful only with Alexandria, against those only today. Six to none is enough, five to none is not. Otherwise the answer is "too close to call". More coverage never makes up for wrong answers.

**What 30 companies can show:** large differences only. Even zero wrong websites would allow a true error rate of up to about 10%. Results by industry are hints.

**Tool by tool:** a tool is kept only if it brought useful claims that no other tool brought, at no more than twice today's cost each. Expect to keep three to five of twelve.

### The most it can cost

At $0.002 per credit, the highest published rate. Ten job boards and ten SEC checks are included.

| What | At most |
|---|---|
| 30 website lookups | 0 credits |
| 30 PredictLeads event lookups | 300 |
| 30 PredictLeads job lookups | 300 |
| 10 employer job boards | 50 |
| 6 Hirebase searches of 10 jobs, duplicates included | 240 |
| 10 SEC searches and 5 filings | 75 |
| 6 topics in Search Trends, 2 calls each. For LYRA, judged separately | 60 |
| Site checks for the websites, up to 3 per company | 90 |
| Today's path: 30 searches and 60 pages | 180 |
| **Total** | **1,295 credits, $2.59** |
| Apify, 30 company records and 6 job searches | $0.28 |
| **Together** | **$2.87. Hard limits: 1,300 credits ($2.60) and $0.30** |

**In two parts.** The first ten companies cost at most 330 credits ($0.66). If one of the three stop limits already fails, nothing more is bought.

**Cheaper by 75 credits:** leave out the SEC tools and use SEC's free search. **By 60:** leave out Trends until its licence is clear.

Already spent: 59 credits. After this test, at most $2.99 in total, with the two-week trial (500 credits, $1.00) still to be approved on its own.

Not included: a plan upgrade, model use (none is needed) and people's time for the truth and the judging.

### Before it starts

- The free reread of the smoke test answers has been read, and nothing in it contradicts the mappers.
- The list and the truth sheets pass the checker.
- A person has accepted the terms of every provider that is used.

### Stop at once if

- A charge does not match its pinned price.
- A result appears in the wrong workspace.
- Two unclear charges happen.
- A tool's fields differ from what the mapper reads.
