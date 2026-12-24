// Five synthetic customers for LISA's adaptive research planning (lisa-research-1). SYNTHETIC: these
// Brains, the model replies and the search results below are test data, not evidence about any
// real market. They exist to prove the planner adapts with NO source change per industry.
import { compileCompanyBrainContext, type CompanyBrainContext } from "../../../../supabase/functions/_shared/companyBrainCompiler.ts";
import type { SearchHit } from "../../../../supabase/functions/_shared/lisa/types.ts";

export interface Scenario {
  key: string;
  profile: Record<string, unknown>;
  message: string;
  categories: string[];            // the events the monitoring request asks for
  /** The request as the understanding layer reads it: each event with the user's own phrase (grounded in `message`). */
  asks: Array<{ event: string; phrase: string }>;
  facility_types?: string[];
  /** Words that must NOT appear in this customer's queries (another industry's vocabulary). */
  foreign: RegExp;
  /** A synthetic model reply: domain-language rewrites + deliberately bad proposals. */
  modelReply: (objectiveIds: string[]) => { queries: Array<{ objective_id: string; query: string }> };
  /** Synthetic Firecrawl hits keyed by a word the matching query contains. */
  hits: Array<{ when: RegExp; hit: SearchHit }>;
  /** An event the extractor must keep for this customer. */
  expectCompany: string;
}

const v2 = (o: Record<string, unknown>) => ({ schema_version: 2, qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: [], manual_review_if: [] }, ...o });
const hit = (title: string, description: string, url: string, published_at = "2026-12-10"): SearchHit => ({ title, description, url, published_at } as SearchHit);
const INDUSTRIAL = /\b(manufactur\w*|plant|factory|ERP|WMS|warehouse|production capacity)\b/i;

export const SCENARIOS: Scenario[] = [
  {
    key: "dental-software",
    profile: v2({
      company: { name: "BrightChart", description: "Practice-management software for independent dental clinics", product_name: "BrightChart", value_prop: "scheduling, billing and patient recall in one system" },
      target_customer: { industries: ["Dental practices"], geography: ["United States"], company_size: { min: 5, max: 80 }, business_models: ["B2B"],
        disqualifiers: { industries: ["Hospital systems"], company_types: [], domains: [], keywords: [], titles: [] } },
      buyer_personas: ["Practice Owner", "Office Manager"],
      triggers: ["Opening a new dental clinic", "Hiring office managers", "Switching practice management software"],
      jobs_to_watch: ["Office Manager", "Dental Hygienist"],
    }),
    message: "Watch US dental practices for new clinic openings, hiring and software changes",
    categories: ["expansion", "hiring", "technology"],
    asks: [{ event: "expansion", phrase: "new clinic openings" }, { event: "hiring", phrase: "hiring" }, { event: "technology", phrase: "software changes" }],
    foreign: INDUSTRIAL,
    modelReply: (ids) => ({ queries: [
      { objective_id: ids.find((i) => i.startsWith("expansion"))!, query: "dental group opens second dental clinic location United States" },
      { objective_id: ids.find((i) => i.startsWith("expansion"))!, query: "extra query beyond the drafted bound dental clinic" },   // over bound
      { objective_id: ids.find((i) => i.startsWith("technology"))!, query: "hospital systems switch practice management software" },  // excluded term
      { objective_id: "nope:1", query: "dental practice news" },                                                                  // unknown objective
    ] }),
    hits: [
      { when: /clinic/i, hit: hit("Smile Harbor Dental opens new dental clinic in Austin, Texas", "Smile Harbor Dental announced it will open a new dental clinic in Austin, Texas next month.", "https://localnews.example.test/smile-harbor-austin") },
    ],
    expectCompany: "Smile Harbor Dental",
  },
  {
    key: "credit-union-security",
    profile: v2({
      company: { name: "VaultLine", description: "Managed cybersecurity and compliance for credit unions", value_prop: "NCUA-ready security monitoring without an in-house SOC" },
      target_customer: { industries: ["Credit unions"], geography: ["Ohio"], company_size: { min: 20, max: 400 }, business_models: ["B2B"],
        disqualifiers: { industries: ["Cryptocurrency"], company_types: [], domains: [], keywords: [], titles: [] } },
      buyer_personas: ["Chief Information Security Officer", "VP of IT"],
      triggers: ["New branch openings", "Core banking system conversion", "Appointing a new CISO"],
    }),
    message: "Monitor Ohio credit unions for branch openings, core system conversions and new security leaders",
    categories: ["expansion", "technology", "leadership_change"],
    asks: [{ event: "expansion", phrase: "branch openings" }, { event: "technology", phrase: "core system conversions" }, { event: "leadership_change", phrase: "new security leaders" }],
    foreign: INDUSTRIAL,
    modelReply: (ids) => ({ queries: [
      { objective_id: ids.find((i) => i.startsWith("technology"))!, query: "credit union completes core banking conversion Ohio" },
      { objective_id: ids.find((i) => i.startsWith("leadership"))!, query: "cryptocurrency exchange names new CISO" },             // excluded term
      { objective_id: ids.find((i) => i.startsWith("expansion"))!, query: "site:linkedin.com credit union branch" },               // operator
    ] }),
    hits: [
      { when: /branch/i, hit: hit("Lakeshore Federal Credit Union opens new branch in Columbus", "Lakeshore Federal Credit Union opened a new branch in Columbus, Ohio on December 8.", "https://ohiobiz.example.test/lakeshore-columbus") },
    ],
    expectCompany: "Lakeshore Federal Credit Union",
  },
  {
    key: "restaurant-pos",
    profile: v2({
      company: { name: "TableTurn", description: "Point-of-sale and kitchen display systems for multi-site restaurant groups", value_prop: "one POS across every location" },
      target_customer: { industries: ["Restaurants"], geography: ["United Kingdom"], company_size: { min: 50, max: 2000 }, business_models: ["B2B"],
        disqualifiers: { industries: [], company_types: [], domains: [], keywords: [], titles: [] } },
      buyer_personas: ["Operations Director"],
      triggers: ["Opening new restaurant locations", "Raises funding to expand"],
    }),
    message: "Watch UK restaurant groups for new restaurant openings and funding",
    categories: ["expansion", "funding"],
    asks: [{ event: "expansion", phrase: "new restaurant openings" }, { event: "funding", phrase: "funding" }],
    foreign: INDUSTRIAL,
    modelReply: () => { throw new Error("model down"); },       // provider failure → deterministic plan stands
    hits: [
      { when: /restaurant/i, hit: hit("Ember & Oak to open new restaurant in Manchester", "Ember & Oak will open a new restaurant in Manchester, adding to its 14 sites.", "https://hospitality.example.test/ember-oak-manchester") },
    ],
    expectCompany: "Ember & Oak",
  },
  {
    key: "hr-saas",
    profile: v2({
      company: { name: "PeopleLoop", description: "HR and payroll software for software scale-ups", value_prop: "onboarding and payroll for fast-hiring teams" },
      target_customer: { industries: ["Software"], geography: ["Germany"], company_size: { min: 50, max: 500 }, business_models: ["B2B SaaS"],
        disqualifiers: { industries: ["Gambling"], company_types: [], domains: [], keywords: [], titles: [] } },
      buyer_personas: ["Head of People"],
      triggers: ["Raises Series A or Series B", "Hiring people operations manager"],
      jobs_to_watch: ["People Operations Manager"],
    }),
    message: "Monitor German software companies for funding rounds and people-team hiring",
    categories: ["funding", "hiring"],
    asks: [{ event: "funding", phrase: "funding rounds" }, { event: "hiring", phrase: "people-team hiring" }],
    foreign: /\b(manufactur\w*|plant|factory|clinic|restaurant|branch)\b/i,
    modelReply: (ids) => ({ queries: [
      { objective_id: ids.find((i) => i.startsWith("funding"))!, query: "Berlin software startup closes Series A round" },
      { objective_id: ids.find((i) => i.startsWith("hiring"))!, query: "the weather this weekend" },                                // not anchored
    ] }),
    hits: [
      { when: /series|funding|round/i, hit: hit("Kodewerk raises €18 million Series A", "Berlin-based software company Kodewerk raised €18 million in a Series A round led by Example Ventures.", "https://startups.example.test/kodewerk-series-a") },
    ],
    expectCompany: "Kodewerk",
  },
  {
    key: "industrial-field-service",
    profile: v2({
      company: { name: "Northwind Synthetic", description: "Scheduling and dispatch software for field-service and manufacturing businesses" },
      target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200 }, business_models: ["B2B"],
        disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] } },
      buyer_personas: ["VP Operations"],
      triggers: ["Market expansion", "New production facility"],
    }),
    message: "Find US manufacturing plant expansions",
    categories: ["expansion"],
    asks: [{ event: "expansion", phrase: "manufacturing plant expansions" }],
    facility_types: ["plant"],
    foreign: /\b(clinic|restaurant|credit union|dental)\b/i,
    modelReply: (ids) => ({ queries: [{ objective_id: ids[0], query: "family-owned manufacturer expands plant adds jobs United States" }] }),
    hits: [
      { when: /plant|facility|expan/i, hit: hit("Gould Industries to open new manufacturing plant in Ohio", "Gould Industries will open a new manufacturing plant in Toledo, Ohio, creating 60 jobs.", "https://econdev.example.test/gould-toledo") },
    ],
    expectCompany: "Gould Industries",
  },
];

export const compiled = (s: Scenario): CompanyBrainContext => compileCompanyBrainContext({ workspace_id: `ws-${s.key}`, profile: s.profile });
