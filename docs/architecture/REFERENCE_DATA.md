# Automated reference data

Known answers for a benchmark, researched by AI and checked by a script: a company's website, headquarters and size. Any Agentory benchmark can use it. First user: the Alexandria paired test.

> **It is not human-reviewed ground truth.** Every file and every score says so. Nobody's name or approval is filled in. When people have to stand behind the answers, use two people's truth sheets (`alexandria/QUALITY_BENCHMARK_PLAN.md`), whose rules are unchanged.

Code: `scripts/reference-data/reference.ts`. Tests: `referenceData.test.ts`.

## How it works

| Step | Who | What |
|---|---|---|
| 1. Instructions | Script | Writes them for one pass. They name no other pass, no result and no expected answer |
| 2. Research, twice | Two AI passes, apart | Each has its own folder and starts from a different kind of source. Use two different models if you can |
| 3. Check | Script | Opens every link and looks for the quote, word for word. **A quote that is not there counts as no answer** |
| 4. Compare | Script | Coverage, agreement, conflicts, and the fit by fixed rules |
| 5. Only for gaps and conflicts | A third pass | It must find a **different page**. The same page again proves nothing |
| 6. Only what is still open | A person | `manual-review.json` shows the quotes side by side |

## What counts as evidence

- The company's own pages, government records, filings, and reputable news.
- Never the tools under test (the task file lists them), directories, LinkedIn or Wikipedia. They guess, copy each other, or are what the tools read.
- The page must name the company. The quote must carry the answer: the number **and** that it is people who work there; the country **and** that it is the headquarters.
- A date must be possible, and its year must be on the page.

## The rules

- **Size** follows the product's own rule (`companySize.ts`). For 20 to 500 people, "11-50" settles nothing.
- A number without a date, or older than a year, must hold even if the company has halved or doubled since. After three years it counts for nothing. "About" needs 10% room.
- **Fit:** another country or a size outside the limits is "no". "Yes" needs both. Everything else is "unknown".
- **Coverage:** two passes found evidence for at least 80% of the companies, for every question, and the answer is settled. Two times "unknown" is not coverage and not agreement.
- **Agreement:** at least 80% between the **first two** passes, where both answered. A third pass never improves this number.
- **Known not to fit:** at least 3 of the first ten and 8 of all 30, for this benchmark.
- **Material conflicts only.** If both numbers lie on the same side of the limits, nobody is asked. The difference still counts against agreement.
- A person's decision needs a name, a date, a reason, and one of the answers that was found. The dataset stays "not human-reviewed"; it counts how many answers a person decided.

## What it cannot do

- **Two AI passes are not two people.** They can misread a page in the same way, or both trust a company that exaggerates. The file notes where both read exactly the same pages.
- A script can see that a quote is on a page. It cannot see that "our 200 employees" means one plant only. The passes are told to look for the whole company.
- Pages change. Each quote keeps its day and a fingerprint of the page.
- Some sites refuse scripts. Those facts need another page, or stay unknown.

## Using it for another benchmark

Write a task file: a name, the companies with one line on which company is meant, the customer, the hosts that may not be used, and the limits. `scripts/alexandria-bench/paired/automated.ts --task` prints one for that test. Then:

```bash
deno run --no-prompt --allow-read scripts/reference-data/reference.ts --task=task.json --brief=1
```

Give that text to one AI session and the text for `--brief=2` to another. Neither may see the other's folder. Then check each file, and compare:

```bash
deno run --no-prompt --allow-read --allow-write --allow-net --allow-run=pdftotext scripts/reference-data/reference.ts --task=task.json --verify=pass-1.json
```

```bash
deno run --no-prompt --allow-read --allow-write scripts/reference-data/reference.ts --task=task.json --compare=pass-1.checked.json,pass-2.checked.json --out=reference
```

It names what a third pass could still settle, with the exact option for its instructions. The script itself uses no model, no key and no paid service. The two AI sessions use whatever plan they run on.
