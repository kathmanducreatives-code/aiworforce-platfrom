# Agent capability upgrades

All flows are **proposed**. Existing functions they call are **verified** to exist. Request and result shapes are in [INTELLIGENCE_ARCHITECTURE.md](INTELLIGENCE_ARCHITECTURE.md#data-contract). Prices are credits, and the likely cost assumes about $0.001 to $0.002 per credit.

One rule covers every agent: spend little on many, then more on a few. Broad search stays with today's cheaper tools. Alexandria is for the shortlist.

## LISA: find and check signals

**Today:** builds search topics from Company Brain, searches Firecrawl, optionally reads pages, checks independence and freshness, saves signals.

**Upgrade:** after today's scan, take the best few signals (5 by default) that lack a website, a date or a second source.

1. Find the website from the name (0). Accept one exact match, confirmed on the site.
2. Ask for that company's events in the signal's category (10).
3. For hiring, read the employer's own board (1 to 5) if its careers page links one. Otherwise ask PredictLeads for openings (10).
4. For US funding, look for a Form D (5).
5. Send everything through today's `markSyndication` and `verify`.
6. Save the signal as confirmed by two sources, stated by the company, single source, or contradicted.

| | |
|---|---|
| **Input** | Shortlisted signals, Company Brain rules, approved credit limit |
| **Output** | The existing signal record, with more evidence. New: what was checked and what was not found |
| **Cost** | About 10 to 25 credits per shortlisted signal, so up to 125 per scan of five |
| **Works with** | ORION through `lisaToOrion`, ATLAS through `signalToAtlas`, LYRA through `lisaToLyra`. No contract change |
| **Must not** | Call an event "confirmed" because two feeds carried one article, or treat a found date as the event date |

**New hiring route:** Hirebase finds companies hiring for a role with their website attached (4 per posting, folded duplicates included, 10 at most by default). Similar titles and recruiting agencies' adverts are dropped. What Hirebase says about size or industry is not used: `ALEXANDRIA_PROVIDER_MATRIX.md`.

**Website monitoring:** for pages the customer approves, a weekly 1-credit read, compared with the last copy. Only a real change becomes a signal.

## ATLAS: find and qualify companies

**Today:** LeadOcean and Apify search, merge, Company Brain exclusions, qualification, website evidence, contacts only with separate authorization.

**Upgrade:** use Alexandria to fill gaps, not to replace the search.

1. Apply exclusions first, as today. An excluded company is never researched.
2. If a company has no website, use the free suggestion and confirm it.
3. Buy the Apify company record as today ($0.004). It remains the proof of HQ and size.
4. If the ideal client includes a trigger ("hiring sales staff"), check it: employer's board, then PredictLeads.
5. Qualify with today's rules. Missing facts stay unknown.

| | |
|---|---|
| **Input** | Approved mission, or a handoff from LISA or ORION |
| **Output** | `atlasToOrion` results as today: qualified, rejected, missing evidence and so on |
| **Cost** | 0 to 10 extra credits per finalist |
| **Works with** | Reuses any answer LISA already bought in the same workspace |
| **Must not** | Qualify on a provider's claim about size, HQ or fit. Buy contacts under a research approval |

**Expected effect:** fewer companies stuck at "waiting on missing facts" because of a missing website. It does not fix missing size or HQ proof; that still depends on the Apify record. Buyer research stays with LeadOcean.

## ORION: decide what matters and what is missing

**Today:** ranks opportunities with separate answers, applies Company Brain, hands work to specialists for approval.

**Upgrade:** turn each weak recommendation into a precise research request.

1. For each top opportunity, list what is unproven: website, date, second source, size, trigger.
2. Pick the one gap that would most change the decision.
3. Show it as a proposed task with an owner and a price: "Ask LISA to check Acme's openings. Up to 10 credits."
4. After approval, the specialist does it and ORION ranks again.

| | |
|---|---|
| **Input** | Signals, ATLAS outcomes, Company Brain, credits left |
| **Output** | Existing recommendation cards, plus `evidence_gap { question, why_it_matters, specialist, max_credits }` |
| **Cost** | None of its own, except search interest (5) when planning content |
| **Works with** | `orionToAtlas`, `atlasToOrion`. The new field is an optional addition for both accounts to agree |
| **Must not** | Buy company data itself, or present a gap as a finding |

This builds on work already open: ORION's commercial assessment is not yet wired, and dashboard cards remain.

## LYRA: content from evidence

**Today (this branch, not integrated):** `contentIntel` turns LISA signals, ATLAS segments, ORION priorities and customer-supplied posts into at most five ideas, each with a source.

**Upgrade:** a weekly topic check.

1. Take up to three topics from Company Brain and this week's signals. Never from a fixed list.
2. Check whether interest is rising, flat or too small to measure (5 for up to five terms).
3. Fetch related searches for the strongest topic (5) and drop unrelated ones.
4. For named competitors, use events LISA has already bought (0), or ask LISA.
5. Write ideas with source, date and what the evidence does not show.

| | |
|---|---|
| **Input** | Brain topics, competitors, LISA signals, ORION priorities |
| **Output** | Today's weekly report, plus a timing sentence on existing ideas and at most three questions people search for |
| **Cost** | About 10 credits a week |
| **Works with** | `lisaToLyra`, ORION's content priorities |
| **Must not** | Call relative interest "volume", or call a limited sample a platform-wide trend |

Search interest may only be used in our own testing until Firecrawl confirms its licence.

### From a search trend to a recommendation

**Built offline** in `_shared/contentIntel/searchIdeas.ts`. No function uses it.

> **Company Brain gives the reason. A source or your own experience gives the facts. Search interest only gives the timing.**

| Step | Rule | If it fails |
|---|---|---|
| 1. Ask | Up to three topics from Company Brain or this week's signals | No question, no cost |
| 2. Validate | Right place and term, enough data, checked within 14 days, clearly rising | Listed under "not offered" with the reason |
| 3. Place | One of the customer's markets. No market in the Brain: shown with a warning | Not offered |
| 4. Reason | Must be about a buyer problem, a goal, an offer or a point of their own. One general word such as "automation" is not enough | Not offered, however popular |
| 5. Rule out | Brain exclusions, competitors' names, searches for jobs, share prices or logins, ideas already covered or turned down | Not offered |
| 6. Facts | A sourced event from the last five weeks that LISA confirmed or the company itself announced, or the customer's own point | It stays a **question**: LYRA first asks what the customer has seen |
| 7. Offer | At most three. Each shows why it fits, why now, its evidence, what may be said and what may not | |
| 8. Approve | A person starts the draft. The usual checks and approval follow | |

If the weekly report already has an idea on the subject, the trend only adds a "why now" sentence to it. It never changes the ranking or the evidence.

**An invented example.** The Brain lists "cost of warehouse robots" as a buyer problem.

- **Title:** Answer what people search for: "warehouse robots cost"
- **Why you:** Your buyers struggle with "cost of warehouse robots".
- **Why now:** Web searches for "warehouse robots cost" in United States grew very fast, which often means it started from almost nothing, among people who also searched for "warehouse automation" (checked 2026-12-31).
- **Facts:** none yet. **Ask first:** What have you seen yourself about warehouse robots cost?

**Never said:** that something is trending on LinkedIn, how many people search, a percentage, or that searches prove the point. `misstatesSearch` finds these in a draft. It is not connected to LYRA's checks yet, because that changes a live path.

**Before connecting it:** a licence for Trends, step 9, and wording for the report with the design session.

## Company Brain: setup from a website

**Today (built, off):** the customer gives a website and LinkedIn page, approves a credit limit, and gets a draft Brain. Up to 8 pages plus a map costs 9 credits.

**Upgrade:** ask for one thing, the company name or website.

1. A name is turned into website choices (0). **The customer picks.** Nothing is chosen for them.
2. Read the site as today (about 9).
3. Show two separate lists:
   - **Facts found:** what the site says, each with its page.
   - **Our suggestions:** ideal client, competitors, positioning, each marked as a guess with its reason.
4. The customer confirms, edits or removes. Only confirmed items become Brain rules.
5. Optionally offer to check named competitors (10 each), priced before approval.

| | |
|---|---|
| **Input** | Name or website, approved credit limit |
| **Output** | Existing draft Brain with provenance, each item labelled fact or suggestion |
| **Cost** | About 9 credits, as today |
| **Works with** | Every agent reads the confirmed Brain |
| **Must not** | Turn a guess into an exclusion or a mandatory rule, or overwrite something the customer confirmed |

The onboarding screens need the design session. The research module belongs to Account B.

## How one finding travels

A manufacturing customer, as an example only:

1. LISA finds "Company X to open a plant" from one local article, with no website.
2. The free lookup gives one exact match, and X's site confirms the name.
3. PredictLeads returns a second article, written independently. LISA marks it confirmed by two sources.
4. ORION sees a strong trigger but no proof of size, and proposes that ATLAS check X. The customer approves.
5. ATLAS reuses the website and events, buys the $0.004 company record and qualifies X.
6. LYRA sees that several qualified companies are opening plants and suggests a post for that audience, citing them only as an anonymous pattern.

Bought once: website 0, events 10, site check 1, company record $0.004. About $0.015 to $0.03 in total.
