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

**Ready to run. Not started.** You approved the 24 names and the limits on 31 December 2026. Spending is a separate approval: the first ten companies cost at most **415 credits ($0.83) and $0.20 of Apify**. The other twenty need a higher Apify limit than the one approved.

### What is ready, and what is missing

| Part | Status |
|---|---|
| Company list | Complete: 30 names. Eight were replaced on 31 December 2026, with the owner's approval and before any test |
| Ideal customer, job titles, topics | Approved on 31 December 2026: US headquarters, 20 to 500 people, watching for expansion (`profile.proposed.json`) |
| Truth sheets | An offline review page with links to read, and a stricter checker. **Two people fill them in** |
| Automated reference, instead of truth sheets | **A separate mode**, built and tested. **The reference is ready for all 30.** See "The automated mode" below |
| Limits and verdict | Approved and fixed on 31 December 2026, in code, before any result |
| Highest cost | Calculated from the reviewed prices, and corrected (below) |
| Scoring | Ready and tested on invented results |
| The script that runs both paths and records the results | **Built and tested on invented answers only.** It has never called a provider. It reuses the smoke test's ledger, hidden key and hard limit |

Check the list and its cost, offline and free:

```bash
deno run --allow-read scripts/alexandria-bench/paired/paired.ts
```

### The companies

30 real ones, five each from manufacturing, healthcare, software, logistics, construction and professional services. At least eight outside the US, six under 20 people, and four that share their name with something else (proposed: Linear, Mercury, Suffolk Construction, Mace). None comes from a provider's results, and the list gives no websites away.

A person adds the job board address for up to ten, read from the company's own site, and marks up to ten US companies for the SEC check.

### The truth

Two people each write down what is true, alone, before any result exists. Then they settle their differences together.

**Questions per company:** website, headquarters country and size, each with a link. The fit follows from the answers. News is not scored, so nobody collects it.

**The checker refuses the sheets if:**

| Rule | Why |
|---|---|
| Either person has not approved every company themselves | Links found by an AI are only places to look |
| Both sheets are by one person, or have exactly the same answers, links and quotes | That is one judgment, counted twice |
| A sheet was finished after the test started | The truth comes first |
| **Coverage:** both people found evidence for fewer than 80% of the companies, on any question | Two people who both know nothing agree on nothing |
| **Agreement:** where both answered, fewer than 80% of the answers match | The question was unclear |
| Fewer than 3 of the first ten, or 8 of all, are shown **not** to fit | Otherwise "wrongly called a fit" could never fail |
| A settled answer that neither person had, or that drops what both had, without a reason | Settling is for differences |
| The list says "under 20 people" or "outside the US", and the evidence says otherwise | The company is replaced before the test |

Coverage and agreement are shown separately, for the first ten and for all 30, because the first ten decide whether anything more is bought.

**Corrected on 31 December 2026.** Before, two "unknown" answers counted as agreement, so 30 empty companies would have passed. The scoring also skips unknown truth, so the limits for wrong websites and wrong fits would have passed too. The score now also says how many results the truth cannot judge.

**11 to 50 people.** This band lies on both sides of the customer's minimum of 20. The product never settles it from the band: it answers "unknown". That stays as it is. The truth needs more, because it must know the right answer:

- a number of people, the sentence that says it, a link, and a date within the last 12 months
- from the company, an official record or a news report
- or 20 and more named staff, counted on the company's own team page. Fewer names show nothing, because such pages leave people out
- never from LinkedIn profiles or directories: profiles are not staff, and directories guess

Without that, the fit stays "unknown" and is not scored. A test compares this rule with the product's own for every size band.

**A known weak point:** if a size comes only from LinkedIn, an error there goes unnoticed, because today's path reads LinkedIn too. The checker names those companies.

### The automated mode

Instead of the truth sheets, AI can research the answers and a script checks every quote (`../REFERENCE_DATA.md`). It is a separate mode with its own command (`automated.ts`), file and flag (`--automated`). The same limits apply. Every result says that it was **not** measured against human-reviewed truth. The rules for people's sheets are unchanged, and one test cannot switch between the two.

**All 30, 31 December 2026: every limit is met.** This is AI research with quotes checked by a script. No person has reviewed it.

| Question | First ten (8 needed) | All 30 (24 needed) | Passes 1 and 2 agree, where both answered |
|---|---|---|---|
| Website | 10 | 30 | 30 of 30 |
| Country | 10 | 30 | 28 of 28 |
| Size | 10 | 27 | 27 of 27 |
| Fit | 10 | 25 | 25 of 25 |
| Shown not to fit | 6 (3 needed) | 19 (8 needed) | |

- **Shown to fit, only 7:** Marlin Steel, Danuser, Owlet, Electromed, 37signals, Linear, Skender. So one wrongly refused company weighs a lot, and "missed fits" is a weak measure here.
- **Fit unknown, 4:** Mercury, Buttondown, Flock Freight, thoughtbot. They are not scored for fit. Their websites are.
- **Why 25 above and 26 here (7 + 19):** the table counts companies where two passes could each work out the fit alone. 37signals is the 26th: passes 1 and 2 agree on its size, and passes 1 and 3 on its country. Every part has two sources, but no two passes hold both parts. It is scored, and it does not count towards the 80%.
- **Why those 4:** Mercury's own number has no date, and only one pass found a dated one (about 1,100). Buttondown's founder mentions "eight people" without saying that this is everyone. Flock Freight's last number is 387 from 2023, before more cuts. thoughtbot's numbers are over three years old.
- Zencargo's yearly accounts say 137 people, but as a scan that no script can check. Its size stays unknown. It does not fit anyway, because it is British.
- No conflict was left for a person to decide.

**Eight companies were replaced, all with the owner's approval and before any test:**

| Out | In | Why |
|---|---|---|
| Tormach, Zocdoc, Cerebral | Danuser, Owlet, Electromed | No staff number that two passes could prove |
| Better Health Physical Therapy, Zion Transport, Albion Construction, Northline Growth | HealthLynked, Toppoint Holdings, Range Impact, Specificity | The name belongs to several companies, and nothing said which one was meant |
| AGAR Machining & Welding | Tofutti Brands | Its page says 10 employees in the text and 20 in its hidden description, both without a date |

**What to keep in mind:**

- **The list became easier than real life.** Seven of the eight new companies file official reports. Small private companies usually do not. A tool can look better here than on ordinary leads.
- **Toppoint:** its report counts 16 people, of whom 11 are contract staff overseas. About 100 independent drivers are left out. Counting those, the company would not be small.
- **Range Impact** is only loosely a construction company: it now restores its own land.
- **Tofutti** has 5 people and lets others make most of its products. Its latest report doubts that it can stay in business.
- **Mace** Construct takes the name Forco, with a new website, on 1 January 2027. Look at that address again when scoring.
- **Stord** says its "network includes" 4,000 people, which may count partner staff. It is above 500 either way.
- The first ten were researched before the rule on shared names was added to the instructions. For Tofutti and HealthLynked it applied.
- Some numbers rest on one source that both passes read, such as a yearly report.

**Web addresses:** an answer that differs from the known website is now checked before the score, with proof from the sites themselves (`../REFERENCE_DATA.md`). `electromed.com` counts for `smartvest.com`. Doctolib refuses scripts much of the time: `doctolib.com` led to `doctolib.fr` in one try and was blocked in the next. If a tool answers with another Doctolib address, run the check again. If it stays unproven, a person decides. The same rule holds for both paths and both kinds of truth. The limit for wrong websites is unchanged.

The dataset is in `scripts/alexandria-bench/paired/reference/`. A reference can be used for a test only while its companies are the same as in the list.

**What this mode does not replace:** the two judges who read the claims after the paid test.

### The two paths

- **Today:** the product's own code. Apify finds the company record by name, LISA does one search and reads up to two pages, and the normal rules decide the fit.
- **With Alexandria:** exactly the same answers, bought once, plus the tools below. A website found only by name counts after the company's own site gives that name. If the two paths name different websites, the result is "unknown".
- Same companies, same day, same limits. Failures count.
- Two judges read every claim, mixed, without knowing which path found it. They mark: does the source support it, and would I act on it? Both must say yes. For a repeat, one is enough. They see no path, tool or price, but a link can still give a hint.
- At most six claims per company from today's path, and at most six more from Alexandria.

**Where the comparison is not even.** Today's path has no job check for one company, so job openings can only help Alexandria. The result is therefore also shown for news events alone. Role searches and topics are not about the 30 companies: they run in the second part and are shown separately.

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
| Apify, 30 company lookups and 6 job searches | $0.72 |
| **Together** | **$3.31. Hard limits: 1,300 credits ($2.60) and $0.30 of Apify** |

**Two corrections to the first version of this page:**

- **Apify was too low: $0.28, and is at most $0.72.** The product's lookup buys up to five companies per name to tell them apart, and I had counted one. The approved limit stays at $0.30. The first ten companies fit ($0.20). The script refuses the rest until you approve a higher limit.
- **The first ten were too low: 330 credits, and are at most 415.** That is if all the job boards and SEC checks are among them. Without any, it is 290.

**In two parts.** If one of the three stop limits already fails after the first ten, the script refuses the other twenty.

**Cheaper by 75 credits:** leave out the SEC tools and use SEC's free search. **By 60:** leave out Trends until its licence is clear.

Already spent: 59 credits ($0.12). After this test, at most $3.43 in total, with the two-week trial (500 credits, $1.00) still to be approved on its own.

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

The script stops by itself for prices, unclear charges, a rejected key and the limits. It uses no workspace. For fields, read `failures.json` and the counts after the first ten.

### Running it

`LIVE_TEST_RUNBOOK.md`, part E.
