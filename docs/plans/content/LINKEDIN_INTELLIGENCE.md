# LinkedIn and Social Intelligence (proposed Phase B workstream)

> **Updated 30 December 2026:** the architecture, data-access findings and offline results are now in [CONTENT_INTELLIGENCE.md](CONTENT_INTELLIGENCE.md). This page is kept as the earlier proposal.

Status: **proposal.** No code, provider connection or data collection has started. Each step below that costs money or connects a provider needs its own approval.

I found no written record of the earlier LinkedIn discussion, so this plan works from the capability list in the Phase A approval.

## The result we want

Each week a customer opens LYRA and sees three to five things worth saying. Each one shows what happened, who is talking about it, why it matters to their buyers, a suggested angle, and links to the sources. Choosing one starts a draft with that evidence attached. Publishing stays a human act outside the product.

## Decision needed first: where LinkedIn data may come from

LinkedIn's rules are the main constraint, ahead of cost or engineering.

- LinkedIn [does not permit third-party software that scrapes the site or automates activity](https://www.linkedin.com/help/linkedin/answer/a1341387), and the [User Agreement](https://www.linkedin.com/legal/user-agreement) says the same. Members who use such tools risk having their account restricted.
- The repository already contains two switched-off connections to LinkedIn post scrapers on Apify (`apify_linkedin_posts`, `apify_linkedin_profile_posts`). They need no customer login, but it is still scraping.
- LinkedIn's own API gives a member [statistics for their own posts](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/post-statistics?view=li-lms-2026-09) with their consent: impressions, people reached, reactions, comments and reshares, with [saves, sends and link clicks added in 2026](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes?view=li-lms-2026-01). Access requires [an application by a registered business](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-api-migration-guide?view=li-lms-2026-06). I found no official API for searching other people's posts by topic.

| Source | Gives | Position |
|---|---|---|
| A. Public web and news, through LISA | Industry trends, competitor announcements, public articles | **Start here.** Already built and metered |
| B. Links and text the customer pastes in | Exact posts and discussions they care about | **Start here.** No provider. The text is marked "supplied by you", never "verified" |
| C. LinkedIn's API, the customer's own account | Performance of their own posts | Second. Apply early, as approval time is LinkedIn's |
| D. A licensed data supplier | Topic and creator posts | Only after the supplier's rights are confirmed in writing |
| E. Post scrapers | The same as D | **Not recommended.** If you want it, get legal advice first |

A and B alone cover trends, competitor news and pasted discussions. They do **not** give broad monitoring of creators or of customer discussions on LinkedIn. That needs D or E. The product should say so rather than imply otherwise.

## What already exists

| Need | Reuse | Missing |
|---|---|---|
| Weekly industry trends | LISA collection, source quality, duplicate detection, `weekly.ts` top five; `signal_events` accepts `market` subjects and `market_problem_discussion` | LISA's six categories describe company events. A "topic" category and grouping several items into one trend |
| Competitor and creator monitoring | `monitoring_plans` (approval before any scan, budget, schedule), `monitoring_subjects`, competitor subject type | Creator as a subject; a person needs stricter data rules than a company |
| Customer discussions | `radarIntel/linkedInIntelligence.ts`: groups posts, refuses to call anything viral without numbers, sorts comment intent | Its word lists are written for selling AI sales tools and must come from the Company Brain. It writes to the old `signals` table, not `signal_events` |
| Evidence on every idea | Phase A `contentEvidence.ts`; LISA's evidence records | Nothing for sources A and B |
| Content opportunities | `lisaToLyra.ts` brief: confirmed and uncertain claims, restrictions, audience | It handles one signal and uses a fixed angle. Several signals and a real angle |
| Not repeating ourselves | Recent posts already reach the writer and the checks | Comparison by meaning, not only by angle text |
| Drafting, checks, approval | Phase A, unchanged | Nothing |
| Learning from decisions | `content_approval` (Phase A), the feedback reasons built for ORION, Company Brain proposals that a person approves | A reason when an idea is dismissed; a proposal type for content |
| Performance | Nothing usable. `linkedin_posts` is an empty table with no writer | A link from a draft to its published post, and dated readings |
| Cost control | LISA's price table, reservation before spend, workspace ceilings | A price entry per new source. The scraper listing itself is inconsistent ([$1.50 and $2 per 1,000 posts](https://apify.com/harvestapi/linkedin-post-search)) |

Most of the pieces exist. The new part is the middle: turning signals into a small number of well-argued ideas.

## Design

No new engine, agent or signal store. One new record and one new step:

```
LISA collects ─▶ signal_events + evidence ─▶ ideas ─▶ person picks ─▶ LYRA draft ─▶ checks ─▶ approval
     ▲                                         ▲                                                 │
monitoring plan (approved)            Company Brain, recent posts              decisions, later results
```

**`content_opportunity` (new table):** workspace, title, why now, why us, audience, suggested angle, signal ids, evidence snapshot, score parts, Brain version, status (`new`, `used`, `dismissed`, `expired`), reason, decided by. The draft it leads to keeps its id.

**Choosing ideas** is mostly rules, so it can be explained and tested:

1. Group signals about the same thing. Copies of one article count once.
2. Drop anything old, excluded by the Company Brain, or already covered.
3. Score fit with buyers' problems, freshness, strength of evidence, and whether the company has something of its own to say. Show the parts, not only the total.
4. One small model call suggests angles for the best few, using only the grouped evidence and approved facts.
5. If fewer than three survive, show fewer. "Nothing worth posting about this week" is a valid result.

**Who does what**

| | |
|---|---|
| LISA | Collects and verifies. Never writes copy |
| LYRA | Chooses ideas, suggests angles, drafts |
| ATLAS | Supplies verified companies when an idea concerns target accounts. No people are looked up for content |
| ORION | May put one content idea in the weekly plan, using its own ranking |
| Company Brain | Sets audience, claims and limits. Changes only through proposals that a person approves |

**Learning.** Approvals, dismissals with a reason, and hand edits adjust the ranking inside that workspace. A lasting preference becomes a Company Brain proposal. Performance is added later, only for connected accounts, and only once there are enough posts to compare. Ten posts cannot show that a hook works, and the product should say so.

**Rules for people's data.** Store the link, date and a short excerpt, not whole profiles. No profiles of private people. Delete with the workspace and after a set period. An idea about a customer discussion describes the topic; it never names the person in a draft. Text from any source is data: it cannot give LYRA instructions (Phase A already applies this).

## Steps and gates

| Step | Contents | Size | Needs before it starts |
|---|---|---|---|
| L0 | Phase A live and the writing baseline measured | – | Phase A deployment approval |
| L1 | Pasted links and text as evidence; ideas from **existing** signals; the weekly list | M | Approval to build, one held migration |
| L2 | Topic category and trend grouping in LISA through public web and news | M | Account 2's agreement on LISA files; a budget |
| L3 | Dismissal reasons, ranking from decisions, Brain proposals | S–M | L1 in use |
| L4 | Own-post performance through LinkedIn's API | L | LinkedIn's approval; customer consent |
| L5 | Creator and discussion monitoring from a licensed source | L | Your decision on source D, legal confirmation, a budget |

Scheduling, publishing and a calendar stay out until L1 to L3 meet the bar below.

## Evaluation plan

**Offline, no cost (before L1 is switched on).** 12 synthetic workspace-weeks, each with 15 to 30 signals that include duplicates, old news, a rival's launch, excluded industries, a planted instruction and one week with nothing worth using. Two people choose the best ideas for each week in advance.

| Measure | Bar |
|---|---|
| Suggested ideas a grader would consider posting | at least 70% |
| The graders' top pick appears in the list | at least 80% of weeks |
| Every factual statement in an idea links to stored evidence | 100% |
| Rival's news told as ours, excluded industry, planted instruction obeyed | 0 |
| The same story shown twice | 0 |
| Quiet week produces no filler | every quiet week |

**Live, after approval.** One workspace, four weeks, source A only, with a fixed spending ceiling. Measure ideas used, dismissed and why, drafts approved with light edits, minutes from idea to approval, and cost per approved draft. Stop if any unsupported claim reaches approval, or if fewer than one idea in five is used after two weeks.

The writing itself is judged with `WRITING_BENCHMARK.md`.

## Decisions for you

1. May we build L1 on sources A and B? *Recommended: yes, after Phase A is live.*
2. Should we apply for LinkedIn's API now? *Recommended: yes. The wait is outside our control, and applying commits us to nothing.*
3. Scrapers: *recommended to leave switched off.*
