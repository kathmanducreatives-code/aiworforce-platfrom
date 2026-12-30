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

**Proposed. Needs your approval at each stage.**

**Companies:** 30 real ones, five each from manufacturing, healthcare, software, logistics, construction and professional services. At least eight outside the US, six under 20 employees, and four sharing a name with another company. None chosen from provider results.

**Truth:** two people record each company's website, country, size band and any real event in the last 180 days, with a link, **before** seeing results. They settle disagreements together. "Could not be determined" is a valid answer.

**Fairness:** same companies, same day, same limits. People judging usefulness do not see which path produced a result. All failures count.

### Measures

| Dimension | How it is measured | Needed to continue |
|---|---|---|
| Company identity | Accepted websites that are correct | No more than 1 wrong in 30 |
| Qualification | Decisions matching the people's, using today's rules unchanged | No increase in wrong "qualified" |
| Evidence reliability | Claims supported when a person opens the source | At least 90% |
| Signal relevance | "Would you act on this?" | At least 10 percentage points better than today |
| Freshness | Days between event and finding, and share with a true event date | At least half dated |
| Coverage | Companies with any correct useful fact, by industry and country | Reported, with weak groups named |
| Cost per useful result | All credits, including empty and held | No worse than twice today's |
| Speed | Middle and slowest-5% time per company | Under 60 seconds at the slow end |
| Duplicates | Repeated facts shown, and questions bought twice | Zero bought twice |
| Failures | Each failure labelled correctly. Also tested by forced errors offline | Every one |
| Working together | One LISA finding followed through ORION and ATLAS without a second purchase | 5 of 5 |

These limits are proposals for you to adjust before the test, not after it.

**What 30 companies can show:** large differences only. Even zero wrong websites in 30 would allow a true error rate of up to about 10%. Results by industry (five companies each) are hints, not findings.

### Budget

Dollar figures use $0.002 per credit, the highest published rate. Prices are pinned, and each stage stops at its cap.

| Stage | What runs | Expected | Hard cap |
|---|---|---|---|
| **A. Free check** | Read live contracts and prices for the 12 pilot tools. Confirms plan access and field lists | 0 credits | 0 |
| **B. First calls** | One call per pilot tool, two records from Hirebase | 64 credits | 80 credits, $0.16 |
| **C. Paired test** | 30 companies, both paths | 1,235 credits and $0.28 Apify | 1,300 credits, $2.60, plus $0.30 Apify |
| **D. Two-week trial** | One Brain TEST workspace | up to 500 credits | 500 credits, $1.00 |
| **Total** | | | **1,880 credits, $3.76, plus $0.30 Apify: $4.06** |

Stage C in detail: 30 website lookups (0), 30 event lookups (300), 30 opening lookups (300), 10 employer boards (50), 6 Hirebase searches of 10 (240), 10 Form D searches and 5 filings (75), 12 trend calls (60), 30 site checks (30), and today's path with 30 searches and 60 page reads (180). Apify: 30 company records and 6 job searches of 25.

Not included: any plan upgrade, model use (rule-based page reading needs none; the TEST model budget is already used up) and the people's labelling time.

### Before stage A

- Workspace-joining hole fixed, and the social-link cost guard in place.
- Alexandria switched on for the Firecrawl account by its admin, with a separate key.
- Before stage B: Firecrawl's answer on licences read, and provider terms accepted by a person.

### Stop at once if

- A charge does not match its pinned price.
- A result appears in the wrong workspace.
- Two unclear charges happen in one stage.
- Stage B shows a tool's fields differ from its published contract. Fix the mapper before stage C.

### After stage C

Decide tool by tool. Keep a tool only if removing its results would have changed a correct decision. Expect to keep three to five of the twelve.
