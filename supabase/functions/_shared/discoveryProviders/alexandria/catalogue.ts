// THE REVIEWED LIST: which Alexandria tools exist for Agentory, which agent may ask for them, what
// they cost, and what their licence allows. A tool that is not here cannot be called, whatever a
// model or a caller suggests. It is the machine-readable side of
// docs/architecture/alexandria/ALEXANDRIA_PROVIDER_MATRIX.md; a test keeps the two in step.
//
// Read from the public catalogue on 2026-12-30 with unauthenticated page reads. No tool was run.
// Prices and terms change: `reviewedAt` is checked before any use, and a live price that differs
// from the one here must refuse the call (`price_changed`).

export const REVIEWED_AT = "2026-12-30";

export type Agent = "atlas" | "lisa" | "orion" | "lyra" | "brain";
export type Unit = "call" | "record";
/** pilot: proposed for the first live test. later: useful, blocked on a named question. refused: must not be called. */
export type Decision = "pilot" | "later" | "refused";
/**
 * May a customer-facing product show the data to its own customers?
 *   allowed        the published terms say so
 *   unconfirmed    no published terms found, or they do not address it
 *   internal_only  the published terms limit the data to our own staff
 *   public_source  a public website or register; its own terms apply
 */
export type ProductUse = "allowed" | "unconfirmed" | "internal_only" | "public_source";
/** What a returned record can be, at most, before the shared engine checks it. */
export type EvidenceClass = "identity_hint" | "provider_claim" | "job_board" | "company_statement" | "public_register" | "search_interest" | "public_discussion" | "contact_value";

export interface Capability {
  id: string; // "<provider>/<capability>", exactly as the API takes it
  credits: number;
  unit: Unit;
  /** Largest `limit` we would ever send for a per-record price. */
  maxRecords: number;
  decision: Decision;
  productUse: ProductUse;
  evidence: EvidenceClass;
  agents: Agent[];
  personalData: boolean;
  /** Days a result is kept, and reused inside the same workspace, before it is deleted. 0 = never store. */
  reuseDays: number;
  why: string;
}

const c = (id: string, credits: number, unit: Unit, maxRecords: number, decision: Decision, productUse: ProductUse, evidence: EvidenceClass, agents: Agent[], reuseDays: number, why: string, personalData = false): Capability =>
  ({ id, credits, unit, maxRecords, decision, productUse, evidence, agents, personalData, reuseDays, why });

export const CATALOGUE: readonly Capability[] = [
  // ── first live test ────────────────────────────────────────────────────────────────────────
  c("companyenrich/companies/autocomplete", 0, "call", 1, "pilot", "allowed", "identity_hint", ["atlas", "lisa", "brain"], 30, "Free name to website suggestion. 24 of 25 hosted signals had no website."),
  c("predictleads/companies/news-events", 10, "call", 100, "pilot", "allowed", "provider_claim", ["lisa", "atlas"], 7, "Classified events for one company, with the sentence that triggered each."),
  c("predictleads/companies/job-openings", 10, "call", 100, "pilot", "allowed", "provider_claim", ["lisa", "atlas"], 7, "Openings read from the company's own careers site. Flat price for up to 1,000."),
  c("hirebase/jobs/search", 4, "record", 10, "pilot", "allowed", "provider_claim", ["lisa", "atlas"], 7, "Finds companies by open role, and returns their website. Billed per job returned, folded duplicates included; an empty page is free. See DISPUTED_UNIT in contract.ts."),
  c("greenhouse-io/jobs/jobs", 5, "call", 1, "pilot", "public_source", "job_board", ["lisa", "atlas"], 7, "The employer's own board."),
  c("ashbyhq-com/jobs/jobs", 5, "call", 1, "pilot", "public_source", "job_board", ["lisa", "atlas"], 7, "The employer's own board."),
  c("lever-co/jobs/postings", 1, "call", 1, "pilot", "public_source", "job_board", ["lisa", "atlas"], 7, "The employer's own board."),
  c("workable/jobs/employer_jobs", 5, "call", 1, "pilot", "public_source", "job_board", ["lisa", "atlas"], 7, "The employer's own board."),
  c("sec-gov/filings/form_d_search", 5, "call", 1, "pilot", "public_source", "public_register", ["lisa", "atlas"], 30, "US private raises, as filed by the company."),
  c("sec-gov/filings/form_d", 5, "call", 1, "pilot", "public_source", "public_register", ["lisa", "atlas"], 90, "One filing in full: amount, dates, address.", true),
  c("firecrawl-trends/trends/interest_over_time", 5, "call", 1, "pilot", "unconfirmed", "search_interest", ["lyra", "orion"], 7, "Relative search interest for the customer's own topics."),
  c("firecrawl-trends/trends/related_queries", 5, "call", 1, "pilot", "unconfirmed", "search_interest", ["lyra"], 7, "What people search around a topic, and what is rising."),

  // ── later: useful, with a named open question ──────────────────────────────────────────────
  c("gleif-org/entities/search", 5, "call", 1, "later", "public_source", "public_register", ["atlas"], 90, "Legal entity names. Most small companies have no LEI."),
  c("find-and-update-company-information-service-gov-uk/companies/advanced_search", 5, "call", 1, "later", "public_source", "public_register", ["atlas"], 90, "UK companies only."),
  c("fireround/rounds/search", 5, "call", 1, "later", "unconfirmed", "provider_claim", ["lisa"], 7, "Funding rounds with sources. Startups, 2026 onward. Reuse of its data is not stated."),
  c("theirstack/jobs/search", 9, "record", 10, "later", "allowed", "provider_claim", ["lisa", "atlas"], 7, "Richest hiring filters, at 2.25 times Hirebase's price. Needs paid plan and one request per customer."),
  c("predictleads/companies/enrich", 10, "call", 1, "later", "allowed", "provider_claim", ["atlas"], 30, "Second opinion on company facts. Cannot prove size or HQ under current rules."),
  c("predictleads/companies/technology-detections", 10, "call", 100, "later", "allowed", "provider_claim", ["atlas"], 30, "For customers whose ICP names tools."),
  c("globenewswire-com/news/latest", 5, "call", 1, "later", "public_source", "company_statement", ["lisa", "lyra"], 1, "Company releases by industry. Mostly larger companies."),
  c("news-ycombinator-com/posts/search", 5, "call", 1, "later", "public_source", "public_discussion", ["lyra"], 7, "Public discussion. Software customers only.", true),
  c("stackexchange-com/questions/search", 5, "call", 1, "later", "public_source", "public_discussion", ["lyra"], 7, "Public questions. Technical customers only.", true),
  c("microsoft-ad-library/ads/search", 2, "call", 1, "later", "unconfirmed", "provider_claim", ["lyra", "orion"], 7, "Competitors' Bing ads."),
  c("sam-gov/opportunities/search", 5, "call", 1, "later", "public_source", "public_register", ["lisa"], 7, "For customers who sell to US government."),
  c("usaspending-gov/awards/award_search", 5, "call", 1, "later", "public_source", "public_register", ["lisa"], 30, "Contract wins, as a growth signal for contractors."),
  c("leadocean/companies/enrich", 5, "record", 1, "later", "allowed", "provider_claim", ["atlas"], 30, "Already connected directly. Only as a fallback if the direct account is used up."),
  c("leadocean/contact/work-email", 1, "record", 1, "later", "allowed", "contact_value", ["atlas"], 0, "Contact value. Needs its own named authorization, as today.", true),

  // ── refused ────────────────────────────────────────────────────────────────────────────────
  // Named in Firecrawl's API reference, not in the public tool list, so its price could not be checked.
  c("firecrawl/terms/accept", 0, "call", 0, "refused", "unconfirmed", "provider_claim", [], 0, "Signs a contract. A person must do it."),
  c("fullenrich/contacts/work-email", 30, "record", 0, "refused", "internal_only", "contact_value", [], 0, "Terms forbid use in a product or a shared workspace.", true),
  c("apollo/companies/bulk-enrich", 25, "record", 0, "refused", "internal_only", "provider_claim", [], 0, "Terms forbid showing it outside our own organization, or in a product feature."),
  c("blitzapi/companies/enrich", 1, "record", 0, "refused", "internal_only", "provider_claim", [], 0, "Terms forbid access through our own product."),
  c("thecompaniesapi/companies/enrich", 1, "record", 0, "refused", "internal_only", "provider_claim", [], 0, "Terms allow internal business purposes only."),
  c("sumble/companies/organizations", 9, "record", 0, "refused", "internal_only", "provider_claim", [], 0, "Terms allow internal business purposes only."),
  c("similarweb/web/traffic", 89, "call", 0, "refused", "allowed", "provider_claim", [], 0, "May be shown but never stored, so it cannot be evidence. Expensive."),
  c("particle/podcasts/episodes/search", 15, "call", 0, "refused", "internal_only", "public_discussion", [], 0, "Terms forbid giving it to others or reusing a stored result.", true),
  c("harvestapi/linkedin/company-posts", 2, "call", 0, "refused", "unconfirmed", "public_discussion", [], 0, "Scraped LinkedIn posts: excluded by the LinkedIn decision in LINKEDIN_INTELLIGENCE.md.", true),
];

/** The provider part of an id: licences and terms are per provider. */
export const providerOf = (id: string): string => id.split("/")[0];
export const byId = (id: string): Capability | null => CATALOGUE.find((x) => x.id === id) ?? null;
/** The most one call can cost, in credits. */
export const worstCase = (k: Capability, records = k.maxRecords): number => k.unit === "call" ? k.credits : k.credits * records;

/** Published pay-as-you-go and plan rates (USD per credit), 2026-12-30. */
export const USD_PER_CREDIT = { free_topup: 5 / 2500, hobby: 19 / 15000, standard: 99 / 100000 } as const;
