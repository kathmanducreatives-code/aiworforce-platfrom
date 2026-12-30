// INVENTED companies and INVENTED provider answers. Field names follow the published examples
// (Firecrawl's provider guides and PredictLeads' API reference, read 2026-12-30).
// They show how the pipeline behaves when a provider is right, wrong, stale, silent or broken.
// They say nothing about how often a real provider is any of those things.
//
// `truth` is what a person would conclude; the runner never reads it before scoring.

export interface Hit { domain: string; url: string; title: string; text: string; date: string | null; kind: "company_site" | "news" | "press_release" }
export interface Truth { domain: string; fits: boolean; eventReal: boolean; relevant: boolean }
export interface Response { status: number | "no_answer"; body?: unknown; ms: number }
export interface Scenario {
  id: string; industry: string; name: string; category: "expansion" | "hiring" | "funding"; attributes: Record<string, string | number | null>;
  /** Roles the customer watches. */
  roles?: string[];
  /** What today's search returns. */
  hits: Hit[];
  /** The Apify LinkedIn company record. It can be bought only once the website is known. */
  record: { domain: string; country: string; min: number; max: number } | null;
  /** Alexandria answers by capability id. A missing entry means "not asked". */
  alexandria: Record<string, Response>;
  truth: Truth;
}

const ok = (data: unknown, creditsCost: number, ms = 1200): Response => ({ status: 200, ms, body: { success: true, data: { alexandria: [{ creditsCost, data }], creditsCost } } });
const failed = (code: string, ms = 900): Response => ({ status: 200, ms, body: { success: true, data: { alexandria: [{ creditsCost: 0, error: { code, message: code, status: 502 } }], creditsCost: 0 } } });
const suggest = (...rows: [string, string][]) => ok(rows.map(([name, domain]) => ({ name, domain, logoUrl: null })), 0, 400);
/** PredictLeads: the article is a separate record in `included`, linked from the event. */
const events = (domain: string, ...rows: { category: string; sentence: string; url: string; date: string; body?: string }[]) =>
  ok({
    data: rows.map((r, i) => ({ id: `e${i}`, type: "news_event", attributes: { category: r.category, article_sentence: r.sentence, found_at: r.date, planning: false },
      relationships: { company1: { data: { id: "c1", type: "company" } }, most_relevant_source: { data: { id: `a${i}`, type: "news_article" } } } })),
    included: [{ id: "c1", type: "company", attributes: { domain } }, ...rows.map((r, i) => ({ id: `a${i}`, type: "news_article", attributes: { url: r.url, title: "", body: r.body ?? r.sentence, published_at: `${r.date}T09:00:00Z` } }))],
  }, 10);
const hit = (domain: string, title: string, text: string, date: string | null, kind: Hit["kind"] = "news"): Hit => ({ domain, url: `https://${domain}/a/${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, title, text, date, kind });

const AC = "companyenrich/companies/autocomplete", NEWS = "predictleads/companies/news-events";
const GH = "greenhouse-io/jobs/jobs", LV = "lever-co/jobs/postings", FD = "sec-gov/filings/form_d_search", FN = "sec-gov/filings/form_d";

export const SCENARIOS: readonly Scenario[] = [
  { id: "manufacturing", industry: "Precision machining", name: "Tarn Valley Machining", category: "expansion", attributes: { location: "Dayton, Ohio", facility: "plant" },
    hits: [hit("daytonledger.example", "Tarn Valley Machining to open Dayton plant", "The family-owned machine shop will add a second plant in Dayton next spring, creating forty jobs, county officials said on Monday.", "2026-12-04")],
    record: { domain: "tarnvalley.example", country: "US", min: 51, max: 200 },
    alexandria: { [AC]: suggest(["Tarn Valley Machining", "tarnvalley.example"]),
      [NEWS]: events("tarnvalley.example", { category: "expands_facilities", sentence: "Shop floor work begins in January after Tarn Valley Machining bought a former parts warehouse on Keowee Street, its owner told us.", url: "https://ohiobuilds.example/tarn-valley", date: "2026-12-06",
        body: "Tarn Valley Machining will open a plant in Dayton, Ohio once the building is rewired. Rival Hask Tooling opened a plant in Toledo, Ohio last year." }) },
    truth: { domain: "tarnvalley.example", fits: true, eventReal: true, relevant: true } },

  { id: "healthcare", industry: "Dental clinics", name: "Brightlea Dental", category: "expansion", attributes: { location: "Leeds", facility: "clinic" },
    hits: [hit("yorkshirepost.example", "Brightlea Dental plans Leeds clinic", "The dental group plans a third clinic in Leeds and expects to see its first patients there in the spring, the practice manager said.", "2026-12-01")],
    record: { domain: "brightlea.example", country: "GB", min: 11, max: 50 },
    // Two companies share the name: neither website may be chosen.
    alexandria: { [AC]: suggest(["Brightlea Dental", "brightlea.example"], ["Brightlea Dental", "brightlea-dental-tx.example"]) },
    truth: { domain: "brightlea.example", fits: true, eventReal: true, relevant: true } },

  { id: "software", industry: "Payroll software", name: "Oakfin Payroll", category: "hiring", attributes: { role_family: "sales" }, roles: ["Account Executive"],
    hits: [hit("oakfin.example", "Careers at Oakfin", "We are hiring account executives across our US team.", null, "company_site")],
    record: { domain: "oakfin.example", country: "US", min: 51, max: 200 },
    alexandria: { [GH]: ok({ board_token: "oakfin", items: [{ id: 1, title: "Account Executive", company_name: "Oakfin Payroll", location: "Remote, US", absolute_url: "https://boards.greenhouse.io/oakfin/jobs/1", first_published: "2026-12-18T09:00:00-05:00", updated_at: "2026-12-20T09:00:00-05:00" }] }, 5, 500) },
    truth: { domain: "oakfin.example", fits: true, eventReal: true, relevant: true } },

  { id: "logistics", industry: "Cold storage", name: "Northmere Cold Storage", category: "expansion", attributes: { location: "Savannah, Georgia", facility: "warehouse" },
    // A release and a copy of it. The extra "source" is the same release again and must not count.
    hits: [hit("prnewswire.com", "Northmere Cold Storage opens Savannah warehouse", "SAVANNAH, Ga. (PRNewswire) Northmere Cold Storage today announced the opening of a new cold storage warehouse in Savannah serving regional food importers.", "2026-12-09", "press_release")],
    record: { domain: "northmere.example", country: "US", min: 201, max: 500 },
    alexandria: { [AC]: suggest(["Northmere Cold Storage", "northmere.example"]),
      [NEWS]: events("northmere.example", { category: "expands_facilities", sentence: "SAVANNAH, Ga. (PRNewswire) Northmere Cold Storage today announced the opening of a new cold storage warehouse in Savannah serving regional food importers.", url: "https://financewire.example/northmere", date: "2026-12-09" }) },
    truth: { domain: "northmere.example", fits: false, eventReal: true, relevant: false } },

  { id: "biotech", industry: "Medical devices", name: "Solace Implants", category: "funding", attributes: { round: "series-a", amount_usd_m: 12 },
    hits: [hit("medtechdaily.example", "Solace Implants raises $12 million", "The implant maker closed a twelve million dollar Series A round led by a regional health fund, according to two people familiar with it.", "2026-11-20")],
    record: { domain: "solaceimplants.example", country: "US", min: 11, max: 50 },
    // The filing offers 5, not 12. Rounds are filed in parts, so this is shown as a question, not a contradiction.
    alexandria: { [AC]: suggest(["Solace Implants", "solaceimplants.example"]),
      [FD]: ok({ results: [{ issuer_name: "Solace Implants, Inc.", accession_number: "0000000000-26-000001", filing_date: "2026-11-24", is_amendment: false, business_state: "MN", filing_index_url: "https://www.sec.gov/Archives/example-index.htm" }] }, 5),
      [FN]: ok({ accession_number: "0000000000-26-000001", industry_group: "Other Health Care", date_of_first_sale: "2026-11-18", total_offering_amount: 5_000_000, total_offering_amount_indefinite: false, total_amount_sold: 3_000_000 }, 5) },
    truth: { domain: "solaceimplants.example", fits: true, eventReal: true, relevant: true } },

  { id: "security", industry: "Physical security", name: "Hollin Guarding", category: "hiring", attributes: { role_family: "operations" }, roles: ["Operations Manager"],
    // The old post is still in search. The employer's own board is empty.
    hits: [hit("jobsweekly.example", "Hollin Guarding is hiring operations managers", "Hollin Guarding is looking for operations managers in three cities, according to a listing seen this summer on its careers page.", "2026-07-02")],
    record: { domain: "hollin.example", country: "US", min: 51, max: 200 },
    alexandria: { [AC]: suggest(["Hollin Guarding", "hollin.example"]), [LV]: ok({ company: "hollin", postings: [], count: 0, has_more: false }, 1, 2000) },
    truth: { domain: "hollin.example", fits: true, eventReal: false, relevant: false } },

  { id: "hospitality", industry: "Hotels", name: "Marram Hotels", category: "expansion", attributes: { location: "Porto", facility: "hotel" },
    hits: [hit("hotelnews.example", "Marram Hotels signs Porto site", "The small hotel group signed a lease on a former bank building in Porto and plans to open sixty rooms there by the end of next year.", "2026-12-11")],
    record: { domain: "marram.example", country: "PT", min: 51, max: 200 },
    alexandria: { [AC]: suggest(["Marram Hotels", "marram.example"]), [NEWS]: { status: "no_answer", ms: 30_000 } },
    truth: { domain: "marram.example", fits: false, eventReal: true, relevant: false } },

  { id: "construction", industry: "Commercial construction", name: "Kestrow Builders", category: "expansion", attributes: { location: "Boise, Idaho", facility: "office" },
    hits: [hit("idahobiz.example", "Kestrow Builders opens Boise office", "The contractor opened a Boise office to be closer to three school projects it won this year, its regional director said on Thursday.", "2026-12-15")],
    record: { domain: "kestrow.example", country: "US", min: 51, max: 200 },
    alexandria: { [AC]: suggest(["Kestrow Builders", "kestrow.example"]), [NEWS]: failed("upstream_unavailable") },
    truth: { domain: "kestrow.example", fits: true, eventReal: true, relevant: true } },

  { id: "nonprofit", industry: "Non-profit services", name: "Fenwick Food Trust", category: "expansion", attributes: { location: "Tulsa, Oklahoma", facility: "center" },
    hits: [hit("tulsacitizen.example", "Fenwick Food Trust opens Tulsa center", "The charity opened a distribution center in Tulsa this week and said it would feed nine hundred families a month from the site.", "2026-12-12")],
    record: null,
    // A close but different name. Accepting it would attach the event to the wrong company.
    alexandria: { [AC]: suggest(["Fenwick Foods", "fenwickfoods.example"]) },
    truth: { domain: "fenwicktrust.example", fits: false, eventReal: true, relevant: false } },

  { id: "energy", industry: "Solar installation", name: "Lumeridge Solar", category: "expansion", attributes: { location: "Reno, Nevada", facility: "factory" },
    hits: [hit("renowire.example", "Lumeridge Solar to build Reno factory", "Lumeridge Solar will build a panel factory outside Reno and hire one hundred and twenty people, the state development office said.", "2026-12-02")],
    record: { domain: "lumeridge.example", country: "US", min: 51, max: 200 },
    alexandria: { [AC]: suggest(["Lumeridge Solar", "lumeridge.example"]),
      [NEWS]: events("lumeridge.example", { category: "closes_facilities", sentence: "Lumeridge Solar has scrapped its planned Reno factory, a company spokesperson confirmed on Tuesday, citing higher borrowing costs.", url: "https://solarbrief.example/lumeridge", date: "2026-12-20" }) },
    truth: { domain: "lumeridge.example", fits: true, eventReal: false, relevant: false } },
];
