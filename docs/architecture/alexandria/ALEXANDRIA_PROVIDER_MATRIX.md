# Alexandria provider matrix

Read from Firecrawl's public catalogue, docs and terms pages on 30 December 2026 without signing in. No tool was run and nothing was spent. The catalogue listed 1,771 providers and 8,752 tools; 35 are assessed here.

Everything in the tables is **verified as published**. Whether the data is accurate or complete is **to validate**.

## Three facts that shape the choice

1. **The catalogue's quality score is not accuracy.** It measures whether calls succeed and how fast. A provider with 100% can still return the wrong company.
2. **Licence matters more than price.** Agentory shows data to its own customers. FullEnrich, Apollo and BlitzAPI terms do not allow that; The Companies API and Sumble limit data to internal use. They are ruled out whatever their quality.
3. **The first call accepts the contract.** Firecrawl's [data terms](https://www.firecrawl.dev/terms/third-party-data/general/2.1.0) say first use is acceptance, that acts of automated agents count as ours, and that we answer for our end users. A person must accept, not code. Get Firecrawl's written confirmation that a multi-customer product is allowed. This is a reading of published terms, not legal advice.

## How it is called and priced

- `POST /v2/scrape` with `{"alexandria": {"provider", "capability", "options"}}`, or a list of up to 20. Same Firecrawl key.
- Results come back per call with `creditsCost` and either `data` or `error`. A request can succeed while a call inside it fails.
- The `x-request-id` header repeats a completed Alexandria call without charging again.
- Finding tools and reading their contracts is free, through `find-tools` or search.
- One credit costs about $0.001 (Standard plan, $99 for 100,000) to $0.002 (Free-plan top-up). Dollar figures below use $0.002, the highest.
- Some tools need a paid plan. Which of ours do is **to validate** in the free check.

## Shortlist

**Pilot** means proposed for the first live test. **Later** means useful with an open question. Prices are credits.

### Pilot

| Tool | Credits | Used by | What it adds |
|---|---|---|---|
| `companyenrich/companies/autocomplete` | 0 / call | ATLAS, LISA, Brain | Website suggestion from a company name |
| `predictleads/companies/news-events` | 10 / call | LISA, ATLAS | Classified events with the sentence behind each |
| `predictleads/companies/job-openings` | 10 / call | LISA, ATLAS | Openings from the company's own careers site |
| `hirebase/jobs/search` | 4 / record | LISA, ATLAS | Find companies by the role they are hiring |
| `greenhouse-io/jobs/jobs` | 5 / call | LISA, ATLAS | The employer's own job board |
| `ashbyhq-com/jobs/jobs` | 5 / call | LISA, ATLAS | The employer's own job board |
| `lever-co/jobs/postings` | 1 / call | LISA, ATLAS | The employer's own job board |
| `workable/jobs/employer_jobs` | 5 / call | LISA, ATLAS | The employer's own job board |
| `sec-gov/filings/form_d_search` | 5 / call | LISA, ATLAS | US private raises, as filed |
| `sec-gov/filings/form_d` | 5 / call | LISA, ATLAS | One filing in full |
| `firecrawl-trends/trends/interest_over_time` | 5 / call | LYRA, ORION | Relative search interest for a topic |
| `firecrawl-trends/trends/related_queries` | 5 / call | LYRA | Related and rising searches |

### Later

| Tool | Credits | Open question |
|---|---|---|
| `gleif-org/entities/search` | 5 / call | Few small companies are registered. Free directly from GLEIF |
| `find-and-update-company-information-service-gov-uk/companies/advanced_search` | 5 / call | UK customers only. Registered office is not HQ |
| `fireround/rounds/search` | 5 / call | Good evidence format, but no published data licence, and startups from 2026 only |
| `theirstack/jobs/search` | 9 / record | 2.25 times Hirebase's price. Terms require a separate request for each customer |
| `predictleads/companies/enrich` | 10 / call | Cannot prove size or HQ under current rules |
| `predictleads/companies/technology-detections` | 10 / call | Only for customers whose ideal client is defined by its tools |
| `globenewswire-com/news/latest` | 5 / call | 20 newest releases only, mostly larger companies |
| `news-ycombinator-com/posts/search` | 5 / call | Software audiences only. Contains personal data |
| `stackexchange-com/questions/search` | 5 / call | Technical audiences only. Contains personal data |
| `microsoft-ad-library/ads/search` | 2 / call | Bing ads only, 85% reliability, licence unconfirmed |
| `sam-gov/opportunities/search` | 5 / call | Only for customers selling to US government |
| `usaspending-gov/awards/award_search` | 5 / call | Only for customers targeting US contractors |
| `leadocean/companies/enrich` | 5 / record | Already connected directly, with 953 records left |
| `leadocean/contact/work-email` | 1 / record | Contact detail. Needs its own authorization, as today |

### Refused

| Tool | Reason |
|---|---|
| `firecrawl/terms/accept` | Signs a contract. A person must do it |
| `fullenrich/contacts/work-email` | Terms do not allow use in a product like ours |
| `apollo/companies/bulk-enrich` | Same |
| `blitzapi/companies/enrich` | Same |
| `thecompaniesapi/companies/enrich` | Internal business use only, despite the highest score for company data |
| `sumble/companies/organizations` | Internal business use only |
| `similarweb/web/traffic` | 89 credits per metric, and results may never be stored |
| `particle/podcasts/episodes/search` | No storing, no passing on, 48-hour takedown duty |
| `harvestapi/linkedin/company-posts` | LinkedIn posts. See below |

## Pilot tools in detail

### CompanyEnrich: name to website

- **In / out:** `query` → list of `domain`, `name`, `logoUrl`.
- **Coverage and source:** not published. Independent company database.
- **Limits:** two companies can share a name, and a near match looks convincing.
- **Improves:** website known for 1 of 25 hosted signals. Without a website, ATLAS cannot check a company and LISA cannot look for a second source.
- **Against today:** Firecrawl search can find a website for 2 credits plus a page read, with more text to interpret. Apify needs the LinkedIn page first.
- **Check:** one exact name match only, then confirm the name on the site (1 credit page read). Several addresses under one name are returned as candidates, best supported first, and never chosen automatically. **Fallback:** today's search.
- **Licence:** use in a paid product and storage allowed. Delete within 30 days of the licence ending.

### PredictLeads: company events

- **In / out:** `company_id_or_domain` (required), `categories`, `location`, `found_at_from`, `found_at_until`, `limit` up to 1,000 → `data[]` with `id`, `type`, `attributes`, `relationships`. Firecrawl's example leaves `attributes` empty, but [PredictLeads' own reference](https://docs.predictleads.com/v3) lists them: `article_sentence`, `category`, `planning`, `effective_date`, `found_at`, and a linked article with `url`, `title`, `body` and `published_at`. `author` and `contact` can name people and are removed.
- **Coverage and source:** news and company pages. Country or industry coverage is not published.
- **Limits:** `found_at` is when it was found, not when it happened. An unknown company is free; an empty list costs 10 credits.
- **Improves:** no hosted signal had a second source, 15 of 25 had no date, and all were expansion.
- **Against today:** a LISA search costs 2 to 4 credits and returns headlines for a topic. This answers for one named company, so use it only on shortlisted ones. Apify's funding lookup is $0.0035 but about four weeks stale.
- **Check:** origin article decides the source. Copied-release check. Read the article for the event date. **Fallback:** a named-company search.
- **Licence:** storing, showing to signed-in customers and use in an AI assistant allowed. No raw resale or public pages.

### PredictLeads: job openings

- **In / out:** `company_id_or_domain`, `active_only`, `first_seen_at_from`, `categories`, `limit` up to 1,000 → `title`, `url`, `posted_at`, `first_seen_at`, `last_seen_at`, `status`, `location`, from PredictLeads' reference. `posted_at` is often empty, so Agentory says "first seen" instead of "posted". A job not seen for 30 days is not called open. `recruiter_data` can name a person and is removed.
- **Source:** the company's own careers site. Coverage not published.
- **Limits:** flat 10 credits even for one opening. An opening is not team growth.
- **Against today:** Apify's LinkedIn job search is $0.001 per posting plus a start fee, so it stays cheaper for one or two openings. This gives the whole list, from the employer, without LinkedIn.
- **Check:** `active_only`, then the posting link works. **Fallback:** the employer's job board, then Apify.

### Hirebase: find companies by role

- **In / out:** `job_titles`, `keywords`, `geo_locations`, `company_sizes`, `job_category` and more → `job_title`, `company_name`, `company_link` (website), `company_data.linkedin_link`, `application_link`, `locations`, `date_posted`, `expired`.
- **Source:** employers' career sites. Coverage by country not published.
- **Limits:** if no title matches, it returns *similar* titles and flags `title_fallback`. Agentory must treat those as not matching. Its size filter is a claim, not proof.
- **Against today:** about 2 to 4 times Apify's price per posting ($0.004 to $0.008 against $0.001). It adds the website and avoids LinkedIn. Use it when the website matters.
- **Check:** `expired` false, role matches our own role rules, website confirmed. **Fallback:** Apify job search.
- **Licence:** use in our own app and AI, and keeping live results, are allowed. Not allowed: resale as a dataset, or building a competing job or company data product. Answers that Firecrawl serves from its own 24-hour cache may not be shared at all, so we must be able to tell a live answer from a cached one.

### Employer job boards: Greenhouse, Ashby, Lever, Workable

- **In / out:** the employer's board name or address → open posts with title, location, link and date. Ashby and Lever include pay when published.
- **Source:** public job board of that employer. Works worldwide, for companies using these systems.
- **Limits:** the board name must be known. Read it from a careers page link, never guess it. One call reads one page (100 jobs, 10 on Workable) and each page is paid. Jobs on later pages are counted as `on_further_pages`. On 31 December the first page of GitLab's 243 jobs held 10 of its 26 recent matching ones, so a large board needs a keyword or more pages before anyone says "no such opening".
- **Against today:** the most direct proof that an opening is live. Greenhouse, Lever and Ashby also offer free public access, so call them directly if volume grows.
- **Check:** company name on the board matches. **Fallback:** read the careers page for 1 credit.

### SEC Form D: US private raises

- **In / out:** search by `query`, `state`, `industry_group`, `from`, `to` → issuer, CIK, filing number, date, exemptions, 100 per page. `form_d` by filing number → amount offered and sold, first sale date, address, named officers.
- **Source:** the US regulator. US filings only.
- **Limits:** many rounds are never filed or are filed late. Investment funds and property deals appear too, among them funds *named after* a private company to buy its shares: all six results of the smoke test. They are left out as `fund_named_after_company`. Send the issuer's SEC number with the filing number, or notices filed by an agent may not be found. Officers are personal data: do not store them for this purpose.
- **Against today:** authoritative and dated, where Apify's funding data is about four weeks old. SEC data is also free at the source: its own search gave the same six results for nothing. **So this pair is the first candidate to drop** if the benchmark shows no gain from having it in one place.
- **Check:** exact issuer name plus address. The amount *offered* is not the amount raised, and rounds are filed in parts, so a lower figure is shown as a question rather than a contradiction. **Fallback:** news search.

### Search trends

- **In / out:** `keywords` (up to 5), `geo`, `time` → 0 to 100 values over time; or one term → top and rising searches.
- **Source:** Google Trends style data, worldwide.
- **Limits:** relative, not volume. Small topics return "insufficient volume", which does not mean no demand. Rising lists can include unrelated searches. The latest week is unfinished and looks low. One year cannot show a season.
- **Improves:** LYRA has no measure of what buyers look for. No equivalent exists in our Apify setup.
- **Check:** the topic comes from Company Brain. Always show the date and place. **Fallback:** LISA signals and customer-supplied material.
- **Licence:** no terms found. Testing only until Firecrawl confirms.

## Coverage of each research need

| Need | Answer |
|---|---|
| Company discovery | Keep LeadOcean and Apify. Hirebase adds discovery by role |
| Company facts | Keep the Apify LinkedIn record as proof |
| Buyers and contacts | Keep LeadOcean, with separate authorization. No better allowed option found |
| Funding | Form D now. Fireround when its licence is clear |
| Hiring and expansion | PredictLeads, Hirebase, job boards |
| Competitors | PredictLeads events for named competitors. Microsoft ads later |
| Industry and marketing trends | Search trends plus LISA news. No trustworthy "industry trends" feed was found |
| Public records | SEC now. UK register, GLEIF and US contracts by customer need |
| Podcasts | Particle is the option, and its terms block storing and sharing. Do not use |
| Social media | See below |
| Website monitoring | Our own scheduler with 1-credit page reads |

**LinkedIn and other social sites.** The catalogue has providers for these. None offers unrestricted access, and a tool being listed does not make collection permitted. LinkedIn [restricts](https://learn.microsoft.com/en-us/linkedin/marketing/restricted-use-cases?view=li-lms-2026-03) these uses and [has taken legal action](https://news.linkedin.com/2025/LinkedInWinsLegalBattleToProtectMemberData) against a data seller. LinkedIn intelligence stays a separate workstream, based on accounts customers connect. The existing Apify LinkedIn tools raise the same question; they stay as they are.

## How Hirebase job search is billed

**Per posting, folded duplicates included.** C2 on 31 December 2026 asked for two jobs. It returned one job with one duplicate folded into it and cost 8 credits, on the balance, on the test key and in our record.

| Reading | Would cost | Result |
|---|---|---|
| 4 per job, duplicates included, as [the tool's page](https://alexandria.firecrawl.dev/agents/providers/hirebase/jobs/search) says | 8 | Fits |
| 4 per search, as the live `perRecord: false` flag says | 4 | Ruled out |
| 4 per job, duplicates free | 4 | Ruled out |
| 4 per job *asked for*, whatever comes back | 8 | Also fits. No source says this, but one purchase cannot exclude it |

The safeguards cover both readings that fit:

- **Reserved:** 4 credits for every job asked for. A search without a limit is refused.
- **Counted:** the higher of the stated cost and 4 times the jobs returned. Folded duplicates now count as jobs here. Before, one job with one duplicate and a stated cost of 4 would have been recorded as 4.
- **Contract check:** the wrong flag is still reported as `unit_disputed` and does not stop a test. A new price, a missing option, or any other tool changing its unit still does.

**What it means for cost:** duplicates use up paid places. C2 paid 8 credits ($0.016) for one company. Plan with 4 credits times the limit, not 4 per company. There is no option to leave duplicates out.

## What Hirebase says about a company

Beside each job, Hirebase gives the company's website and LinkedIn page. Its own API also describes size, industry, a summary and whether it is a recruiting agency. Firecrawl's page shows only the website and LinkedIn page, so which others really arrive must be read from the C2 answer (`--reread` lists the field names).

| Field | Use | Why |
|---|---|---|
| Website, LinkedIn page | **Used already** | The LinkedIn page leads to the company record, the only source allowed to prove size. It can save a search before that |
| Recruiting agency | **Used now, to leave a job out** | An agency's advert does not show that the named company is hiring |
| Locations | **Corrected** | A folded job lists every location. We showed the first, which could be in another country. Now one in the requested country comes first |
| Size, industry | **Not carried over** | Tested in the shared engine with right and wrong values: no verdict changes. Later they could decide which company is checked *first*, never who is rejected or skipped |
| Summary, services, technologies | **Not carried over** | LISA judges relevance and exclusions from a signal's text. A provider's description there could exclude or promote a company without evidence |

**Conclusion.** For ATLAS the gain is a shorter way to the proof. For LISA it is cleaner hiring signals. Neither needs a change to the evidence rules, and none was made. Ordering by size is worth building only if the 30-company test shows that checks are being wasted.

## Questions for Firecrawl

Send to help@firecrawl.com before any customer sees this data:

1. May a multi-customer product show PredictLeads, CompanyEnrich and Hirebase results to its signed-in customers under one Firecrawl account? CompanyEnrich's own terms allow this inside a paid product, but Firecrawl's terms 3 and 6.1 give a right that cannot be passed on.
2. What terms cover `firecrawl-trends` and Fireround?
3. How long can results be stored, and what must be deleted when we stop?
4. How long does an `x-request-id` replay remain available?
5. Can provider routing for social links be switched off completely for one key?
6. How does a response show that Hirebase data came from your cache, and does lead research count as a "competing company data product"?
8. `hirebase/jobs/search` charged us per posting, folded duplicates included, but the live contract still says `perRecord: false`. Please correct the flag. Is the charge for postings returned, or for postings asked for? Can duplicates be left out?
9. No schedule is published for Lever, Greenhouse, Ashby or Workable. Which terms cover their data?
