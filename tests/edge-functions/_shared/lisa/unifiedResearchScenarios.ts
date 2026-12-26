// Six synthetic businesses for the UNIFIED LISA research planner (lisa-research-1 + the Brain's goals,
// 2026-12-25). SYNTHETIC: Brains, goals and search results are test data, not evidence about any
// real market. Materially different on purpose: offer, industry, country, trigger vocabulary, and
// how the goal relates to the Brain (inside it, outside it, unparseable, linked by its own trigger).
import type { SearchHit } from "../../../../supabase/functions/_shared/lisa/types.ts";

export interface UnifiedScenario {
  key: string;
  profile: Record<string, unknown>;
  /** The monitoring request; it does NOT restate the ICP unless the scenario tests precedence. */
  message: string;
  asks: Array<{ event: string; phrase: string }>;
  categories: string[];
  expect: {
    /** The goal narrows at least one query. */
    applied: boolean;
    /** Categories whose queries the goal narrows (others keep the Brain's scope, byte-for-byte). */
    narrowed: string[];
    /** Every narrowed query contains these words. */
    narrowedWords: string[];
    /** No query contains these. */
    never: RegExp | null;
    /** Exact queries that must be drafted (category → query). */
    exact?: Record<string, string>;
    left_out?: Array<{ what: "place" | "industry"; reason: string }>;
    link?: "goal_trigger" | "declared_trigger" | "all_watched";
  };
}

const v2 = (o: Record<string, unknown>) => ({ schema_version: 2, qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: [], manual_review_if: [] }, ...o });
const none = { industries: [], company_types: [], domains: [], keywords: [], titles: [] };

export const UNIFIED: UnifiedScenario[] = [
  {
    // The reconciliation document's own case (LISA_RESEARCH_W5_RECONCILIATION §2).
    key: "dock-scheduling-midwest",
    profile: v2({
      company: { name: "DockFlow", description: "Dock scheduling software for warehouses", product_name: "DockFlow", value_prop: "appointment scheduling for inbound and outbound docks" },
      target_customer: { industries: ["Manufacturing", "Logistics"], geography: ["United States"], company_size: { min: 50, max: 2000 }, business_models: ["B2B"], disqualifiers: none },
      triggers: ["Opening a new warehouse"],
      goals: { gtm: "Win logistics customers in the Midwest by March" },
    }),
    message: "Watch our market for expansion, hiring and funding news",
    asks: [{ event: "expansion", phrase: "expansion" }, { event: "hiring", phrase: "hiring" }, { event: "funding", phrase: "funding" }],
    categories: ["expansion", "hiring", "funding"],
    expect: {
      applied: true, narrowed: ["expansion"], narrowedWords: ["logistics", "Midwest"], never: /\bKansas\b/, link: "declared_trigger",
      exact: { expansion: "logistics company opening a new warehouse Midwest", hiring: "manufacturer to hire workers OR hiring new jobs United States", funding: "manufacturer receives investment OR funding United States" },
    },
  },
  {
    key: "dental-software-texas",
    profile: v2({
      company: { name: "BrightChart", description: "Practice-management software for independent dental clinics", product_name: "BrightChart", value_prop: "scheduling, billing and patient recall in one system" },
      target_customer: { industries: ["Dental practices"], geography: ["United States"], company_size: { min: 5, max: 80 }, business_models: ["B2B"],
        disqualifiers: { ...none, industries: ["Hospital systems"] } },
      buyer_personas: ["Practice Owner", "Office Manager"],
      triggers: ["Opening a new dental clinic", "Hiring office managers", "Switching practice management software"],
      goals: { gtm: "Sign 20 dental practices in Texas this quarter" },
    }),
    message: "Watch our market for new clinic openings, hiring and software changes",
    asks: [{ event: "expansion", phrase: "new clinic openings" }, { event: "hiring", phrase: "hiring" }, { event: "technology", phrase: "software changes" }],
    categories: ["expansion", "hiring", "technology"],
    // The goal names no industry the parser recognises (segment stays the Brain's), only a place.
    expect: { applied: true, narrowed: ["expansion", "hiring", "technology"], narrowedWords: ["dental practices", "Texas"], never: /\bhospital\b/i, link: "declared_trigger" },
  },
  {
    key: "credit-union-security-ohio",
    profile: v2({
      company: { name: "VaultLine", description: "Managed cybersecurity and compliance for credit unions", value_prop: "NCUA-ready security monitoring without an in-house SOC" },
      target_customer: { industries: ["Credit unions"], geography: ["United States"], company_size: { min: 20, max: 400 }, business_models: ["B2B"],
        disqualifiers: { ...none, industries: ["Cryptocurrency"] } },
      buyer_personas: ["CISO", "VP of IT"],
      triggers: ["Switching core banking systems", "Appointing a new CISO"],
      goals: { gtm: "Win 5 credit unions in Ohio by Q2" },
    }),
    message: "Watch our market for technology changes and leadership changes",
    asks: [{ event: "technology", phrase: "technology changes" }, { event: "leadership_change", phrase: "leadership changes" }],
    categories: ["technology", "leadership_change"],
    expect: { applied: true, narrowed: ["technology", "leadership_change"], narrowedWords: ["credit unions", "Ohio"], never: /crypto/i, link: "declared_trigger" },
  },
  {
    // A goal OUTSIDE the Brain's geography: recorded, never searched (it becomes a question, not a search).
    key: "restaurant-pos-uk-goal-outside",
    profile: v2({
      company: { name: "TableTurn", description: "Point-of-sale and kitchen display systems for multi-site restaurant groups", value_prop: "one POS across every location" },
      target_customer: { industries: ["Restaurants"], geography: ["United Kingdom"], company_size: { min: 50, max: 2000 }, business_models: ["B2B"], disqualifiers: none },
      triggers: ["Opening a new restaurant location", "Launching a new menu"],
      goals: { gtm: "Land restaurant groups in Canada" },
    }),
    message: "Watch our market for openings and launches",
    asks: [{ event: "expansion", phrase: "openings" }, { event: "product_launch", phrase: "launches" }],
    categories: ["expansion", "product_launch"],
    expect: { applied: true, narrowed: ["expansion", "product_launch"], narrowedWords: ["restaurants", "United Kingdom"], never: /canada/i,
      left_out: [{ what: "place", reason: "outside_brain_scope" }] },
  },
  {
    // A goal place the parser cannot read: unknown is not a negative — the Brain's geography stands.
    key: "hr-saas-germany-unknown-place",
    profile: v2({
      company: { name: "PeopleLoop", description: "HR and payroll software for software scale-ups", value_prop: "onboarding and payroll for fast-hiring teams" },
      target_customer: { industries: ["Software"], geography: ["Germany"], company_size: { min: 50, max: 500 }, business_models: ["B2B SaaS"],
        disqualifiers: { ...none, industries: ["Gambling"] } },
      triggers: ["Raising a Series A", "Hiring engineers"],
      goals: { gtm: "Close 10 software scale-ups in Bavaria in 90 days" },
    }),
    message: "Watch our market for funding and hiring",
    asks: [{ event: "funding", phrase: "funding" }, { event: "hiring", phrase: "hiring" }],
    categories: ["funding", "hiring"],
    expect: { applied: true, narrowed: ["funding", "hiring"], narrowedWords: ["software company", "Germany"], never: /bavaria|gambling/i },
  },
  {
    // The goal names its OWN trigger ("hiring"): only that category is narrowed.
    key: "trucking-telematics-own-trigger",
    profile: v2({
      company: { name: "FleetPulse", description: "Telematics and driver safety software for trucking fleets", value_prop: "fewer incidents and lower insurance premiums" },
      target_customer: { industries: ["Trucking", "Logistics"], geography: ["United States"], company_size: { min: 20, max: 1000 }, business_models: ["B2B"], disqualifiers: none },
      triggers: ["Hiring truck drivers", "Raising growth funding", "Opening a new terminal"],
      goals: { gtm: "Win trucking companies in Texas that are hiring by Q3" },
    }),
    message: "Watch our market for hiring, funding and expansion",
    asks: [{ event: "hiring", phrase: "hiring" }, { event: "funding", phrase: "funding" }, { event: "expansion", phrase: "expansion" }],
    categories: ["hiring", "funding", "expansion"],
    expect: { applied: true, narrowed: ["hiring"], narrowedWords: ["Texas"], never: null, link: "goal_trigger" },
  },
];

/** Recorded responses for the R7 measurement (dock scenario). Synthetic, `.example` sources. */
const h = (title: string, description: string, slug: string): SearchHit => ({ title, description, url: `https://news.example.test/${slug}`, published_at: "2026-12-10" } as SearchHit);
export const DOCK_HITS: Array<{ when: RegExp; hits: SearchHit[] }> = [
  // A national warehouse-opening search: mostly outside the goal (two of five in the Midwest, logistics).
  { when: /opening a new warehouse United States$/i, hits: [
    h("Lakeshore Freight opens new warehouse in Joliet, Illinois", "Lakeshore Freight, a logistics provider, will open a new warehouse in Joliet, Illinois.", "lakeshore-joliet"),
    h("Gulfline Plastics opens new warehouse in Houston, Texas", "Gulfline Plastics, a manufacturer, will open a new warehouse in Houston, Texas.", "gulfline-houston"),
    h("Pacific Crate opens new warehouse in Fresno, California", "Pacific Crate, a manufacturer, will open a new warehouse in Fresno, California.", "pacific-fresno"),
    h("Harbor Steelworks opens new warehouse in Savannah, Georgia", "Harbor Steelworks will open a new warehouse in Savannah, Georgia.", "harbor-savannah"),
    h("Prairie Logistics opens new warehouse in Omaha, Nebraska", "Prairie Logistics, a logistics company, will open a new warehouse in Omaha, Nebraska.", "prairie-omaha"),
  ] },
  // The goal's search: the Midwest, logistics.
  { when: /logistics company opening a new warehouse Midwest$/i, hits: [
    h("Lakeshore Freight opens new warehouse in Joliet, Illinois", "Lakeshore Freight, a logistics provider, will open a new warehouse in Joliet, Illinois.", "lakeshore-joliet"),
    h("Prairie Logistics opens new warehouse in Omaha, Nebraska", "Prairie Logistics, a logistics company, will open a new warehouse in Omaha, Nebraska.", "prairie-omaha"),
    h("Buckeye Transfer opens new warehouse in Columbus, Ohio", "Buckeye Transfer, a logistics company, will open a new warehouse in Columbus, Ohio.", "buckeye-columbus"),
    h("Northstar Cartage opens new warehouse in Minneapolis, Minnesota", "Northstar Cartage, a logistics company, will open a new warehouse in Minneapolis, Minnesota.", "northstar-minneapolis"),
    h("Gulfline Plastics opens new warehouse in Houston, Texas", "Gulfline Plastics, a manufacturer, will open a new warehouse in Houston, Texas.", "gulfline-houston"),
  ] },
];
export const MIDWEST = /\b(Illinois|Nebraska|Ohio|Minnesota|Indiana|Iowa|Kansas|Michigan|Missouri|Wisconsin|North Dakota|South Dakota)\b/;
