# Content and LinkedIn intelligence for LYRA

Status: **architecture and offline prototype** (pasted posts and looking up your own topics are wired into the Content page, the second one switched off; the rest is code that nothing calls yet). This replaces the design part of `LINKEDIN_INTELLIGENCE.md`.

## What a customer would get

One report a week that answers six questions, or says why it cannot.

| Question | What the first version can honestly answer |
|---|---|
| What is happening in my industry this week? | Topics from the public sources we read, with links and dates. **Not "on LinkedIn"** |
| Which topics matter to my ideal customers? | Topics close to the buyers' problems in the Company Brain that several sources covered. It says we cannot see what customers read or react to |
| What are competitors and industry voices saying? | Public competitor announcements, plus posts the customer adds |
| Which conversations should we join? | Only among posts the customer adds |
| What should we publish this week? | Up to five ideas with an angle and sources. In a quiet week, none |
| Why are these relevant? | The exact problem, goal, offer or company viewpoint each idea touches |

Every report opens with what was read, for example: "Based on 6 events from 6 public websites and 2 posts or notes you added (2 from LinkedIn). Agentory does not read LinkedIn itself, so this is not a picture of LinkedIn as a whole."

## Architecture

```mermaid
flowchart LR
  subgraph In["What LYRA may know"]
    L[LISA: current events with a source]
    U[Customer: pasted link and text]
    A[ATLAS: what 3 or more qualified companies share]
    O[ORION: goals and recommended content]
    B[Company Brain: audience, voice, limits]
  end
  L & U & A & O & B --> I[inputs.ts: what passes, and why the rest did not]
  I --> D[topics.ts: one story once, topics, trends]
  D --> R[report.ts: ideas, reasons, six answers]
  R --> P{A person picks}
  P -->|event from LISA| H[Existing handoff, needs approval]
  P -->|pasted post| W[Content page, as the person's own idea]
  H & W --> Y[LYRA drafts] --> C[Phase A checks and approval]
  C --> F[learning.ts: observations, suggestions, questions]
  F -->|a person approves| B
```

All five modules are in `supabase/functions/_shared/contentIntel/` and use no model, so every sentence in a report can be traced to a rule and a source.

## How it decides

| Step | Rule |
|---|---|
| Source and date | An item without a date is never "this week". Items older than five weeks are dropped |
| Same story | Same link, or 60% shared wording, counts once. This reuses LISA's rule |
| Same topic | Shared uncommon words. A competitor's announcement is never merged with other people's remarks |
| Trend | Three separate voices are needed. "Growing" also needs four earlier weeks to compare with, at twice the usual level. Ten posts by one author are one voice |
| Relevant | It must touch a buyer problem, a goal, the offer, the company's own viewpoint or an ORION recommendation. Being in the right industry is not enough |
| Own viewpoint | If the Company Brain holds nothing to say on it, LYRA asks the person a question first |
| Not offered | Excluded markets, topics already covered, ideas turned down before, a second idea making the same point |

## Data access: what is possible

Checked on 30 December 2026.

| Source | What it gives | Limits | Recommendation |
|---|---|---|---|
| **A. Public web and news through LISA** | Industry events, competitor news | Already built, metered and approved per plan | **Start here** |
| **B. Posts the customer pastes in** | The exact conversations they care about | We never open the LinkedIn link. Text is marked "supplied by you". Private people's names and contact details are removed | **Start here.** No provider and no cost |
| **C. LinkedIn's official API** | Results of the customer's own posts and page, with consent | See below. It cannot power topic discovery | Apply later, for own results only |
| **D. Licensed listening tools** | Sprout Social [describes LinkedIn coverage as owned pages and tagged mentions](https://sproutsocial.com/insights/linkedin-social-listening/). I found no supplier that documents broad access to public LinkedIn posts | Expensive, and scope is unproven | Only with written proof of LinkedIn rights |
| **E. Post scrapers** | Broad public posts | LinkedIn [won an injunction against Proxycurl](https://news.linkedin.com/2025/LinkedInWinsLegalBattleToProtectMemberData), which shut down in 2025, and has [sued another supplier](https://news.bloomberglaw.com/artificial-intelligence/linkedins-war-against-bot-scrapers-ramps-up-as-ai-gets-smarter) | **Do not use** |

**Why the official API does not solve discovery.** LinkedIn's rules say member data [may only be used to manage pages or profiles, not for sales or recruiting, and may not be combined with other data to build profiles or leads](https://learn.microsoft.com/en-us/linkedin/marketing/restricted-use-cases?view=li-lms-2026-03). Members' posts and comments [may be stored for 48 hours](https://learn.microsoft.com/en-us/linkedin/marketing/data-storage-requirements?view=li-lms-2026-10). So even with access, this data must stay out of topic discovery, ATLAS and the Company Brain.

**One thing for the owner to check.** Account 2's canonical branch contains research-led onboarding, switched off, that reads a LinkedIn company page through an Apify scraper (`harvestapi/linkedin-company`). It raises the same question as option E.

## Content opportunities and comment opportunities

Two lists, never mixed, built by `contentIntel/opportunities.ts`.

| | Something to write | Someone to answer |
|---|---|---|
| Starts from | News, research, or a pattern in several sources | One post the customer pasted |
| Needs | A reason from the Company Brain and something to say | A problem, offer or goal it touches, and an opening for a reply |
| Stops | Excluded market, already covered, turned down before | Excluded market, competitor's post, sensitive subject, advertisement, over a month old |
| Shows | Reasons, signals used, sources, confidence, what is unsure | Reasons with points, reasons not to, what is unsure |

Popularity counts for neither. There is no fixed list of sales words: what is looked up and what is relevant both come from the company's own problems, offers, goals and viewpoints.

Automatic LinkedIn discovery stays off. `contentMission.ts` names what has to be true first: a source with confirmed rights and a passed validation, the switch, a person's confirmation and a budget. No such source is registered.

## Using the shared research engine

LYRA has no research of its own. It uses `_shared/research/` and adds nothing beside it.

| Need | Shared engine | LYRA's part |
|---|---|---|
| Ask | `researchService.plan()` then `.run()` with `{ agent: "lyra", terms, geo }` | `researchQuestions()` chooses at most three questions from the Company Brain. Goals, company names and long numbers are never sent |
| Approval | The hash of the exact question, sources and limit | Shows the plan; a person approves |
| Providers | `gateway.ts` | Never calls one |
| Cost | The gateway's meter and the purchase ledger | Records nothing of its own |
| Stored evidence | `evidence.ts`: 7 days for a topic source, one workspace, disputes and licence applied on every read | Keeps no copy. An idea holds links |
| Who a company is | `identity.ts` | Topic questions never name a company |
| Result | `ResearchResult` | `fromResearch()` reads `topics`. Each page is one source and unconfirmed |

`fromResearch()` is used instead of `lyraSources()` for ideas, because that one returns the pages as if the person had supplied them.

**What was missing, and is there since 2 January 2027**

1. Each topic source carries `evidence_id`, its row in the evidence store. `fromResearch()` uses it as the source's id, `research_evidence:<id>`. The same page with the same words keeps its id.
2. The Content page has the route: Ideas, "Look up one of your topics". It shows suggestions from the Company Brain, then the plan with its highest price, and runs only what was approved. It stays hidden while shared research is off, which is the default.
3. A day that the source states is `published_on`. What a search result suggests ("3 weeks ago") is `published_about`: shown to a person, never used as a date.

`opportunities.ts` still imports nothing from shared research. The endpoint calls it for suggestions, and the one way into shared research is unchanged.

**Still open:** the weekly list of ideas is not on a screen, and a draft does not yet store which `research_evidence` rows it used. An idea started from a source carries the link in its text, and the draft checks ask the person to confirm its figures.

`shared-research-3` is the version this was written against. A test sends every question through the engine's own request check, so a change there fails here.

## Exact visuals

| Kind | How it is made | Why |
|---|---|---|
| Statistic, bar chart, quotation, infographic, carousel | Drawn by `contentTemplates.ts` as SVG, without a model or a cost | Words and numbers must be right to the letter |
| Concept, scene, joke | Image model, told to render no words or numbers | Nothing in it has to be exact |

A template refuses text that does not fit, a figure without a source and a quotation without a name. Colours come from `brand_visual` in the Company Brain when a team has saved one. The Company Brain has no field for it yet. Until then templates are black on white.

## Contracts between the agents

| From | LYRA receives | LYRA never receives |
|---|---|---|
| LISA | Current events with an openable source: confirmed, the company's own claim, or one source, each labelled | Stale, contradicted, inferred, dismissed or excluded events |
| ATLAS | "3 of 4 qualified companies are in logistics". Counts of three or more, from saved and qualified results | Company names, contacts, rejected companies |
| ORION | Which events it recommended content for, and why. This raises an idea's rank | New facts. Anything ORION blocked or does not trust |
| Company Brain | Audience, problems, offer, viewpoints, voice, claims to avoid, exclusions, approved preferences | Pending or retracted knowledge |

Output uses the **existing** `lyra_content` handoff, unchanged: approval is required, confirmed and unconfirmed claims stay apart, and it can only become an unpublished draft. An idea made only from pasted posts does not become a handoff. The person starts it from the Content page, and Phase A then asks them to confirm its figures.

ORION, ATLAS and LISA were not changed. These contracts read their existing outputs.

## Offline benchmark

`scripts/content-intel-bench/`: 12 invented weeks for 12 businesses, with duplicates, old news, competitor launches, excluded markets, a planted instruction, private names and two quiet weeks. Four weeks were held out.

| Measure | Bar | Development (8 weeks) | Held out (4 weeks) |
|---|---|---|---|
| Ideas that match a story labelled worth using | 70% | 12 of 12 | 4 of 5 |
| Best pick appears in the list | 80% of weeks | 7 of 7 | 3 of 3 |
| Broken hard rules (missing link, competitor news as ours, excluded market, planted text, private name, same story twice, filler) | 0 | 0 | 0 |
| Good stories missed | reported | 0 | 2 |

**The first run failed.** It broke the hard rules seven times: six in development weeks and one held out. The main faults were one story shown twice and a private person's name in an idea. On that run the held-out weeks scored 5 of 5 ideas and missed one story. I fixed faults using the development weeks only; the fixes cost the held-out weeks one idea.

What this does not show: I wrote the weeks, the labels and the rules. Real weeks are messier. The result supports building a small pilot, not a quality claim.

Known weaknesses: matching is by words, so a story told in different vocabulary is missed. English only.

## What LYRA may learn

`learning.ts` keeps three things apart:

| Kind | Example | Effect |
|---|---|---|
| Observation | "You shortened 5 of 6 drafts" | Shown. Changes nothing |
| Suggestion, stated | Three drafts rejected as "too much of a sales pitch" | Waits on the Company Brain page for approval |
| Suggestion, inferred | Hashtags removed from at least four drafts and 80% of those that had them, on more than one day | The same, labelled "we noticed a pattern; you have not said this yourself" |
| Question | Closing question removed from 5 of 9 | Asked, not decided |

- The thresholds are the ones ORION and ATLAS already use.
- An approval alone never becomes a preference. Neither does a reason about one draft, such as "not true" or "bad timing".
- If people start going against an approved preference, it is flagged for review. Only a person removes it.
- A suggestion turned down once is not made again.
- Post results are described only for the customer's own account, with consent, and after 12 finished posts. The text says they do not show the cause.

## Storage it would need

Proposed for a later migration. **Nothing has been created.**

| Table | Holds |
|---|---|
| `content_opportunity` | Idea, reasons, sources, Company Brain version, status (new, used, dismissed, expired), who decided |
| `content_feedback` | Reasons for turning down an idea or draft, linked to the version. Today only approvals are recorded |

Pasted text would be kept for 90 days and deleted with the workspace. The 90 days is my suggestion.
