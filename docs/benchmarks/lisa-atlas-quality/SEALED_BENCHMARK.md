# LISA: sealed quality benchmark (set 4)

**Status: frozen on 2026-12-26. No engine has read it.** There is no new accuracy result here.

Hash of the articles: in [sealed-v4-labels.json](sealed-v4-labels.json).

## What is in it

78 public articles, labelled before any engine run. No article address and no labelled company was knowingly reused from the earlier sets.

| | Count |
|---|---|
| Events | 67, covering 60 separate stories |
| Expansion / leadership / hiring | 10 / 17 / 6 |
| Funding / product launch / technology | 16 / 8 / 10 |
| Decoys: guides, surveys, round-ups, exhibits | 11 |
| Recent events (90 days) / old / date not known | 26 / 30 / 11 |
| Repeated stories | 6 groups, 14 articles |
| Official website labelled | 51 events |
| Full page available | 60; the other 18 are headline only |

## What is measured

| Question | Measure | Target |
|---|---|---|
| Were events found, per trigger? | `events_found`, `by_trigger` | Beat 44% (headlines) and 53% (with pages) |
| Right company? | `right_company`, list of wrong names | 95% |
| Right website? | `website_found`, `website_correct` | 95% of those given |
| Real source? | `source_traceable` | 100% |
| Old news shown as new? | `freshness_correct`, `stale_shown_as_new`, `undated_shown_as_new` | 0 old or undated events shown as new |
| Repeats? | `duplicates` | under 5% |
| Commercially relevant? | `relevant_found`, `useful_share_of_shown` | 40% of what is shown |

"Relevant" means recent, in the United States, in Northwind's four industries, and not known to be too large. Targets are proposals.

Traps on purpose: a parent named in place of its subsidiary, a website belonging to a different company with the same name, a 2014 story with no year in its text, a page whose metadata has the wrong date, and a company helping job seekers that is not hiring.

## How to use it

```bash
deno run --node-modules-dir=none --no-lock -A scripts/dev/quality-benchmark/sealed.ts
```

This only checks that the set is unchanged. Adding an engine checkout and `--unseal` runs it. **Use it once,** on the final code, with the result committed whatever it is. After that it is a development set.

## Expected discovery volume

From the eight recorded TEST scans, all for expansion:

| Per scan, on average | Value |
|---|---|
| Search results | 17.5 |
| Signals stored | 3.1 |
| Useful signals | 0.6 |
| Provider cost | $0.035 |
| Cost per useful signal | $0.056 |

- At that rate, 10 useful signals take about 16 scans and $0.56.
- 100 stored signals take about 32 scans and $1.12, before page reading.
- These scans ran on older code. Newer code finds more in recorded articles, but its live volume is unmeasured.
- **Five of the six triggers have no live data.** Do not forecast them. Run 10 signals per trigger first.

In this set, 7 of the 60 stories are relevant. The articles were hand-picked, so that share is not a forecast.

## Limits

- One labeller. A second person should check at least the 26 recent events.
- Some triggers are small. Hiring has six events, so one event moves it by 17 points.
- Company size is labelled "over" only where that is widely known. "Unknown" is common.
- Found by web search, not by LISA's own provider, so live result mixes will differ.
- About half the publishers tried refuse automated reading. LISA will meet the same limit.
