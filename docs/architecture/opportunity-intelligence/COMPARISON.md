# Offline comparison: before and after

**After implementation (2026-12-26):** the same scenarios run through the real ORION path give 8 of 8 as expected, and changing only the person on file moves 0 of 31 companies. Every decision and level matches the "Proposed" columns below. Repeat it with `deno run --allow-env scripts/dev/opportunity/compare.ts`; the same checks run in `tests/edge-functions/_shared/orionOpportunity.test.ts`.

**Changed on 27 December 2026** by the owner's decision on provider labels ([proposal](PROPOSAL.md), section 10): Fern & Fig Goods, matched only by its label, is now "qualify further" instead of "exclude". A company excluded by name (Quayside Outlet Group) was added, so the report now covers 32 companies.

The rest of this file is the record made before the change, so "today" means release `857740db`. Fictional companies; no model, provider or network call. "Today" runs the real code at `857740db`. "score" is the stored `fit_score`. The learning order is switched on in both, so a preference has every chance to misbehave.

### strong-fit-no-contact
A verified company with a current reason to act must lead even though nobody is on file.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Tallgrass Metalworks | 2, score 4 | 1 | prioritize_for_review | strong | verified | confirmed | unknown | unknown |
| Aldine Castings | 1, score 42 | 2 | research | strong | verified | unknown | matches_reported | needs_check |

Today: Aldine Castings ranked above Tallgrass Metalworks
Proposed: as expected

### unsuitable-with-contact
A founder with a listed phone must not lift a company that fails, or is reported to fail, a required rule.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Redfern Tooling | 3, score 4 | 1 | qualify_further | partial | reported_only | unknown | unknown | unknown |
| Overline Fabrication | 2 (tied), score 42 | 2 | qualify_further | weak | reported_only | unknown | matches_reported | needs_check |
| Bigfield Industries | 1 (tied), score 42 | 3 | exclude | not_eligible | verified | confirmed | matches_reported | needs_check |
| Fern & Fig Goods | 4, score 38 | 4 | exclude | not_eligible | reported_only | unknown | matches_reported | needs_check |

Today: Overline Fabrication ranked above Redfern Tooling; Bigfield Industries ranked above Overline Fabrication; Overline Fabrication and Bigfield Industries shown as tied; Bigfield Industries still allowed in ORION's ranked list
Proposed: as expected

### unverified-strong-signal
A fresh, corroborated event does not replace verification, but it decides which unverified company to check first.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Harbor Fasteners | 1, score 4 | 1 | research | strong | verified | unknown | unknown | unknown |
| Granite Fork Works | 3, score 4 | 2 | qualify_further | partial | reported_only | confirmed | unknown | unknown |
| Orchard Tooling | 2, score 42 | 3 | qualify_further | partial | reported_only | unknown | matches_reported | needs_check |

Today: Orchard Tooling ranked above Granite Fork Works
Proposed: as expected

### stale-signals
An old or undated event is not a reason to act now, and a newer event must not be hidden by the old one that created the lead.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Lakeshore Molding | 3, score 4 | 1 | prioritize_for_review | strong | verified | confirmed | unknown | unknown |
| Bayline Supply | 1, score 42 | 2 (tied) | research | strong | verified | not_current | matches_reported | needs_check |
| Kestrel Forge | 2, score 34 | 3 (tied) | research | strong | verified | not_current | matches_reported | needs_check |

Today: Bayline Supply ranked above Lakeshore Molding; Kestrel Forge ranked above Lakeshore Molding; 2 companies separated without evidence
Proposed: as expected

### conflicting-evidence
Disagreeing sources stay unresolved, a contradicted event is no signal, and an out-of-date verification is not current.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Corriente Steel | 2, score 4 | 1 | prioritize_for_review | strong | verified | reported | unknown | unknown |
| Summit Presswork | 1, score 42 | 2 | research | strong | verified | unknown | matches_reported | needs_check |
| Vexley Tooling | 4 (tied), score 42 | 3 | qualify_further | strong | stale | confirmed | matches_reported | needs_check |
| Ridgeway Machining | 3 (tied), score 42 | 4 | qualify_further | partial | conflicting | confirmed | matches_reported | needs_check |

Today: Summit Presswork ranked above Corriente Steel
Proposed: as expected

### learned-preference
An approved preference may order equals; it must never lift a company past a required rule or an exclusion.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Dover Presses | 1, score 4 | 1 | research | strong | verified | unknown | unknown | unknown |
| Birch Mechanical | 2, score 38 | 2 | qualify_further | unknown | none | unknown | matches_reported | needs_check |
| Quarry Services | 3, score 38 | 3 | exclude | not_eligible | none | unknown | matches_reported | needs_check |

Today: as expected
Proposed: as expected

### learned-inside-tie
Between two companies the evidence does not separate, an approved size preference decides.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Willow Machining | 1 (tied), score 4 | 1 (tied) | research | strong | verified | unknown | unknown | unknown |
| Alder Machining | 2 (tied), score 4 | 2 (tied) | research | strong | verified | unknown | unknown | unknown |

Today: as expected
Proposed: as expected

### northwind-shape
Ten companies with the same unverified facts must be reported as not separated, whoever is on file.

| Company | Today | Proposed | Decision | Fit | Confidence | Intent | Buyer | Contact |
|---|---|---|---|---|---|---|---|---|
| Founder Only E | 5 (tied), score 34 | 1 (tied) | qualify_further | partial | reported_only | unknown | other_role | needs_check |
| Founder Only F | 6 (tied), score 34 | 2 (tied) | qualify_further | partial | reported_only | unknown | other_role | needs_check |
| Founder Phone A | 1 (tied), score 42 | 3 (tied) | qualify_further | partial | reported_only | unknown | matches_reported | needs_check |
| Founder Phone B | 2 (tied), score 42 | 4 (tied) | qualify_further | partial | reported_only | unknown | matches_reported | needs_check |
| Founder Phone C | 3 (tied), score 42 | 5 (tied) | qualify_further | partial | reported_only | unknown | matches_reported | needs_check |
| Founder Phone D | 4 (tied), score 42 | 6 (tied) | qualify_further | partial | reported_only | unknown | matches_reported | needs_check |
| Phone Only G | 7 (tied), score 12 | 7 (tied) | qualify_further | partial | reported_only | unknown | other_role | needs_check |
| Phone Only H | 8 (tied), score 12 | 8 (tied) | qualify_further | partial | reported_only | unknown | other_role | needs_check |
| Phone Only I | 9 (tied), score 12 | 9 (tied) | qualify_further | partial | reported_only | unknown | other_role | needs_check |
| Phone Only J | 10 (tied), score 12 | 10 (tied) | qualify_further | partial | reported_only | unknown | other_role | needs_check |

Today: 10 companies separated without evidence
Proposed: as expected

Scenarios as expected: today 2/8, proposed 8/8
Changing only the person on file changes the order or ties for: today 26/31, proposed 0/31 companies
