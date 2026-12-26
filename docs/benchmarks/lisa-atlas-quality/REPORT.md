# LISA and ATLAS quality benchmark, before Apify activation

**Date:** 2026-12-26. **Branch:** `claude/lisa-atlas-quality`, from `60c39596`. **Hosted release measured:** `d39f43d0` on Brain TEST.
At the time of this benchmark nothing was scanned, bought, deployed, migrated or switched on. Three functions were deployed afterwards (READINESS.md section 8). Hosted reads were read-only.

## 1. Verdict

**Not ready for volume. Ready to propose a one-company pilot, once the prerequisites in section 7 are met.**

- **LISA:** 5 of the 25 hosted signals (20%) were worth a company check. That is $0.056 per useful signal.
- **ATLAS:** the safety rules hold in offline tests, but no real company has ever been qualified. The 10 hosted leads are all pending, so the live cost per qualified company is **undefined**.
- **Fixed on this branch, not deployed:** five LISA problems and one ATLAS problem (section 5).
- **Largest open limit:** discovery blocks a strict "manufacturing" request. The company record does return the declared industry, but only the check of an already saved lead may use it as proof. See [READINESS.md](READINESS.md), which also has the independent holdout result.

### How to read the numbers

| Kind | Source | What it can show |
|---|---|---|
| **Hosted** | Stored Brain TEST records | What really happened, on a small sample |
| **Replay** | 87 recorded search hits, run through the code again | What the code reads from the same text. The fixes were developed on these hits, so the "after" score is optimistic |
| **Simulated** | Invented provider answers | That the rules work. Nothing about provider accuracy |
| **Unknown** | No data | Needs a live pilot |

Labels were made by one reviewer from stored text. The size of well-known companies is general knowledge, not provider evidence.

## 2. Scorecard

| Measure | Hosted | Replay: release → branch | Simulated | Live accuracy |
|---|---|---|---|---|
| Signal yield | 25 from 140 hits, 8 scans | 15 → 21 signals from 87 hits | n/a | unknown for the new searches |
| Useful signals | 5 of 25 (20%) | n/a | n/a | unknown |
| False positives | 20 of 25 (80%) | wrong names 1 → 0 | 0 false qualified of 17 | unknown |
| Correct company name | 20 of 25 | 14 of 15 → 21 of 21 | n/a | unknown |
| Companies found, of those present in openable hits | n/a | 13 → 20 of 26 | n/a | unknown |
| Same, for companies not known to be too large | n/a | 4 → 7 of 7 | n/a | unknown |
| Website known | 1 of 25; leads 9 of 10 | 0 of 15 → 5 of 21 | n/a | unknown |
| Duplicates | 1 of 25; leads 0 of 10 | n/a | repeated delivery saved once | unknown |
| Cost per stored / useful signal | $0.011 / $0.056 | n/a | n/a | unknown |
| Qualified leads | 0 of 10 | n/a | 17 of 53 | unknown |
| Cost per qualified company | undefined | n/a | $0.015 at listed prices | unknown |
| Saved successfully | 25 of 26 signals; 10 of 10 leads | n/a | failed and partial saves reported as such | unknown |

"False positive" means not worth a check: wrong company, weak or wrong evidence, duplicate, or too large.

## 3. LISA: the 25 hosted signals

### Why all 25 are expansion
Every scan that returned results was asked to watch expansion only. The one plan that also included funding was the first scan, which stored nothing. The Company Brain declares six triggers, but none of the other five has produced a stored signal. This is a coverage gap, not evidence that those events are missing.

### Why only one has a website
Market signals never stored a website, even when the source page **was** the company's own site. Six of the 25 came from the company's own site; only the Johnson & Johnson signal whose page was read kept it.

### Findings by dimension

| Dimension | Finding |
|---|---|
| Source credibility | 1 opaque Google link, 1 Facebook video, 3 monthly roundups. None corroborated by a second source |
| Freshness | 15 of 25 have no event date. Roundups stored the first day of the month |
| Evidence accuracy | 16 supported, 6 weak, 3 wrong. Two of the wrong ones are lines in another article's reference list |
| Company identity | 5 wrong names: "Technology", "Slated", "Group", "Energy", "Trump Administration" |
| ICP relevance | 14 are clearly over 200 employees and 2 probably are |
| Commercial intent | 16 of 25 claimed to match a customer goal, often through words such as "within" or "United States" |
| Ranking | Only 1 of the 5 signals ranked "high" was useful |
| Duplicates | Bayer's Ohio plant is stored twice |
| Next step | Every signal gave the same advice, whether or not the website or size was known |

### Can it find smaller companies?
**Yes, when it searches for them.** The one scan that used small-company searches returned Brunk Industries, AmericanMaid, Westerman and similar firms. General searches returned mostly large enterprises. The release has a regression here: a newly drafted plan would search "manufacturer market expansion United States" and ignore company size.


## 4. ATLAS

| Check | Result | Basis |
|---|---|---|
| Direct Workforce Chat discovery | Works for hiring-based and company searches in review-only mode. **Strict manufacturing requests always block** | Simulated |
| LISA to ATLAS handoff | Company, website and source carry over. The company is looked up, then checked | Simulated |
| Identity matching | Same name with another website is refused; two companies with one name are not guessed between | Simulated |
| Qualification and exclusions | Unknown size stays pending; a large investment never counts as size; excluded industries are refused | Simulated |
| Evidence completeness | Hosted leads: 0 of 10 complete; several consumer brands were labelled "Manufacturing" | **Hosted** |
| Company checked before contacts | **Failed on the release for open searches; fixed on this branch** | Planner |
| Decision makers | Looked up only at companies already eligible. Live accuracy unknown | Simulated |
| Provider refusal | Costs $0, and the reason is kept. One real refusal (23 December) behaved this way | Simulated + **Hosted** |
| Partial and empty results | Reported as partial or empty, never as complete | Simulated |
| Spending limits | An approval that is missing, too small or for another plan buys nothing | Simulated |
| Duplicate purchases | None in 1,000 random interruptions | Simulated |
| Saving | Total failure is reported as failed, partial as partial. All 10 hosted leads are linked to accounts | Simulated + **Hosted** |

**Contacts-first problem.** With both providers connected, Auto chose LeadOcean people first for open searches. The 4 December LeadOcean batch shows the cost of that order: 10 records bought, 10 contacts, 0 qualified companies.

## 5. Fixes on this branch

| Area | Change |
|---|---|
| LISA website | Stored when the page's address spells the company's full name. Partial matches are refused |
| LISA extraction | "U.S." no longer cuts a sentence; "to create 135 jobs" and "to break ground" are read; places such as "Fort Scott, Kan." are read; reference lists are ignored |
| LISA searches | Targets up to 500 employees get small-company searches for all six triggers, with the same number of searches |
| LISA ranking | A project of $100M or 500 jobs lowers the rank for small targets and says why. It never rejects |
| LISA next step | Says whether to confirm the website, check size, or ask ATLAS |
| ATLAS Auto | Never buys contacts before checking companies. The user can still choose that order, and the plan states the risk |

**Effect to know before deploying:** company search is switched off on TEST. With it off, Auto now blocks open searches and asks, where the release would have bought contacts. Company search needs the owner's approval (`LEAD_PIPELINE_COMPANY_SEARCH`).

### Still open

1. No approved **discovery** step can prove an industry, so strict manufacturing requests block. Checking saved leads can (corrected 2026-12-26, see READINESS.md section 1).
2. Seven of the 33 companies in the recorded hits were lost because their only link was an opaque Google redirect. Three are small. Fix: resolve the address when the page is read.
3. Six companies present in the replay are still not reported. East Penn and Nestlé are too old for the 180-day window, and John Deere names no plant. La-Z-Boy, nVent and GlobalFoundries are real misses.
4. Only the first Brain industry is searched. Distribution, Field Services and Contracting are not.
5. Goal matching is still noisy (section 8).
6. Existing hosted signals are unchanged. Correcting them would need an approved write.

## 6. Benchmark targets

Measure per scan, and again over the last four scans. A reviewer labels every signal until 100 are labelled, then a random 25 per week.

| Measure | Hosted today | Pass for a pilot | Target for regular use |
|---|---|---|---|
| Useful signals | 20% | 40% | 60% |
| Useful signals per week | not measurable | 5 | 15 |
| Correct company name | 80% | 95% | 98% |
| Wrong evidence | 12% | 0 | under 2% |
| Known to be too large | 56% | under 30% | under 15% |
| Website known, among useful signals | 0 of 5 | 50% | 80% |
| Event date known | 40% | 70% | 85% |
| Duplicates | 4% | under 5% | under 2% |
| Trigger types with a useful signal | 1 | 3 | 5 |
| Cost per useful signal | $0.056 | under $0.06 | under $0.03 |
| Companies checked that qualify | 0 of 10 | 20% | 35% |
| Wrongly qualified, checked by hand | none qualified | 0 | under 5% |
| Results saved | 96% | 100% | 100% |
| Duplicate purchases | 0 found | 0 | 0 |

These targets are proposals, not industry standards.

## 7. Live pilot stages

Each stage needs its own approval. **Stop at once** on a duplicate purchase, a charge above the cap, a wrong company marked qualified, or an unsaved paid result.

**Before stage 1**
- Check two Apify attempts in the Apify console: 23 December 12:41 UTC (refused) and 25 December 14:03 UTC (up to $0.00805, uncertain).
- Decide on deploying this branch to TEST.
- Model limit: $0.2631 of $0.25 is used until about 1 January 2027. Any step that needs a model waits.

| Stage | What runs | Spending cap | Passes when |
|---|---|---|---|
| 1. One company | One small company with a known website: lookup, then record. No contacts | $0.02 | Right company; size and location match its own site; saved once; charge matches Apify; a repeat buys nothing |
| 2. Three companies | One likely fit, one too large, one with an ambiguous name | $0.05 | All three verdicts are right; nothing is guessed |
| 3. One LISA scan | New small-company searches, at least three triggers | $0.05 | Pilot targets in section 6, all signals labelled by hand |
| 4. Five handoffs | The best five signals from stage 3 | $0.05 | No identity errors; every pending lead says what is missing |
| 5. Ten-company search | Company search on, review-only, no contacts | $0.15 | At least 2 of 10 fit by hand check; none wrongly qualified |
| 6. First contacts | One decision maker at each of up to 3 qualified companies | 3 LeadOcean records | Right person, right employer, current role |
| 7. Small batches | 25 companies, twice | set from stages 1–6 | Targets hold in both batches |

Stage 6 also needs strict industry checking solved, or the owner's decision to treat industry as a preference. Caps are proposals based on listed prices.

## 8. Coordination with Account 1 (ORION and Company Brain)

Account 1's branch `claude/agentory-audit-roadmap-64uq8n` was read at `1b6cb5d8`. It has no LISA or ATLAS changes beyond the shared release. There is no direct channel to that account, so this section is the handoff.

- **Not touched here:** ORION, Company Brain, `brainStrategy`, migrations, interface.
- **For Account 1:** LISA's word-based goal rule marked 16 of the 25 hosted signals as goal matches. `brainStrategy/shadow.ts` copies that rule on purpose, so it was left unchanged here. This is evidence for moving LISA to concept matching.
- **Affects ORION's text:** LISA's next steps now differ by signal. ORION and Company Brain tests pass with them.
- **Affects learning:** more signals will carry a website, which the decision recorder uses to match an account.

## 9. Checks

| Check | Result |
|---|---|
| Backend tests, parallel | 11,335 passed, 2 failed. Which tests fail varies by run, and the unchanged release does the same (3 failed), because parallel tests share settings. Every affected file passes when run one at a time |
| Frontend | 958 + 16 passed |
| Developer and infrastructure | 344 passed, 3 failed; the same 3 fail in the unchanged release |
| Types / lint | 23 / 1,258 known errors, unchanged |
| ATLAS scenarios | 73 ran; the 16-scenario baseline was re-recorded, with verdicts unchanged |

Three baseline fingerprints changed because LeadOcean-first plans now state their risk. An older approval of such a plan would have to be given again.

Re-run: `deno run --node-modules-dir=none -A scripts/dev/quality-benchmark/run.ts`. Full numbers: `results.json`.

## Appendix: the 25 signals

| # | Stored as | Real company | Evidence | Size vs 10–200 | Useful | Note |
|---|---|---|---|---|---|---|
| 1 | DTNA | same | supported | over | no | stored under its abbreviation, DTNA |
| 2 | Oobotic | same | supported | unknown | **yes** | headline only; Melbourne is not resolved to a state |
| 3 | Bayer | same | supported | over | no | governor's release; same project as 4075d99c |
| 4 | Bayer | same | supported | over | no | the company's own release |
| 5 | Johnson & Johnson | same | supported | over | no | own release stored as independent news |
| 6 | Technology | King Technology | weak | unknown | no | name lost: stored as "Technology"; monthly roundup, date is the month's first day |
| 7 | Slated | Fastenal | supported | over | no | stored as "Slated" |
| 8 | Continental | same | supported | over | no | a warehouse |
| 9 | Framery | same | supported | probably over | no | own release; Finnish company, first US factory |
| 10 | Trump Administration | none | weak | n/a | no | stored as "Trump Administration"; the prospects are grant recipients in the body |
| 11 | Toyota | same | weak | over | no | monthly roundup; date is the month's first day |
| 12 | Jabil | same | supported | over | no | state announcement |
| 13 | Future Form | same | supported | unknown | **yes** | company release on a newspaper site; warehouse space |
| 14 | Group | stow Group | supported | probably over | no | stored as "Group" |
| 15 | Energy | none | wrong | n/a | no | stored as "Energy"; the text is about Pirelli and others |
| 16 | Myer Industries | same | supported | unknown | **yes** | $2.3M, 24 jobs |
| 17 | Mayville Engineering | same | weak | over | no | the snippet calls it Belgium-based: the text conflicts with the company |
| 18 | PG Technologies | same | weak | unknown | no | the source is an opaque Google redirect; the original was never identified |
| 19 | Lockheed Martin | same | supported | over | no | own release |
| 20 | Fuyao Glass | same | wrong | over | no | a line in a reference list, dated March 2025, Illinois; stored in Alabama |
| 21 | Eaton | same | wrong | over | no | a line in a reference list, Arkansas; stored in Ohio |
| 22 | Johnson & Johnson | same | supported | over | no | own release, page read; the only stored website |
| 23 | Brunk Industries | same | supported | unknown | **yes** | $31.7M, 64 jobs; page read |
| 24 | AmericanMaid Plastics Inc. | same | supported | unknown | **yes** | about 200 jobs; page read |
| 25 | Gould Industries | same | weak | over | no | Facebook video; the text states over 400 workers already on site |
