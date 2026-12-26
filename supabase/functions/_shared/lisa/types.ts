// LISA V2 — the normalized signal record and the shapes the pipeline passes.
//
// Collection → Extraction → Validation → Evidence → Deduplication → Relevance
// → Persistence. Every stage is pure except Collection (a SearchSource) and
// Persistence (a SignalStore); both are injected, so the whole pipeline replays
// offline from recorded fixtures.
//
// STORAGE COMPATIBILITY. A LisaSignal persists as an ordinary `signal_events`
// row (canonical signal_type/category, subject, dedupe_key, occurred_at,
// verification_status, lifecycle_status, source_url) with the extra V2 fields
// under `normalized_value.lisa`. Every existing consumer (Signals feed, ORION,
// clustering) keeps reading the columns it already reads.
//
// PURE. No network, database or Deno APIs.

/**
 * The categories LISA collects (real-world engine, 2026-12-01): expansion, hiring (news AND job
 * postings), funding, leadership changes, technology adoption, product launches. Competitor events
 * are any category observed for a competitor subject. Remaining extension points are declared in
 * collectors.ts and never send a query.
 */
export const LISA_CATEGORIES = ["hiring", "funding", "expansion", "product_launch", "leadership_change", "technology"] as const;
export type LisaCategory = typeof LISA_CATEGORIES[number];

/** One search hit as a provider returns it (Firecrawl /v2/search shape). */
export interface SearchHit {
  url?: string | null;
  title?: string | null;
  description?: string | null;
  markdown?: string | null;
  /** Publication date when the provider reports one (ISO). */
  published_at?: string | null;
  /** Which provider result list it came from (Firecrawl `news` vs `web`). */
  kind?: "news" | "web" | null;
  /** How exact `published_at` is: a provider date, or one derived from "3 months ago" (approximate). */
  published_precision?: "exact" | "approximate" | null;
}

/** One job posting as a structured provider returns it (normalized; provider-neutral). */
export interface JobPosting {
  company: string | null;
  company_domain: string | null;
  company_linkedin: string | null;
  title: string | null;
  url: string | null;
  posted_at: string | null;
  location: string | null;
  employment_type: string | null;
  description: string | null;
  provider_job_id: string | null;
  /** Provider marks the posting closed / expired (only when the provider says so). */
  closed: boolean;
}
export interface JobSearchResult { postings: JobPosting[]; error: string | null; results_billed: number }
/** The job-posting seam (Apify LinkedIn jobs actor in production; recorded fixtures in tests). */
export interface JobPostingSource {
  readonly provider: string;
  search(i: { keywords: string[]; location: string | null; max_results: number; posted_within_days: number; signal?: AbortSignal }): Promise<JobSearchResult>;
}

export interface SearchResult {
  hits: SearchHit[];
  /** Null on success; a short machine reason otherwise (timeout, http_502, invalid_response…). */
  error: string | null;
  /** Provider credits the call consumed (0 when refused before sending). */
  credits: number;
}

/** The one provider seam. Firecrawl in production; recorded fixtures in tests. */
export interface SearchSource {
  readonly provider: string;
  search(query: string, opts: { limit: number; signal?: AbortSignal; window_days?: number; country?: string | null }): Promise<SearchResult>;
}

/** What LISA watches: a named company (competitor / tracked) or the market (ICP). */
export interface WatchSubject {
  kind: "competitor" | "tracked_company" | "market";
  /** Canonical domain for named subjects; null for market watches. */
  domain: string | null;
  /** Display name; for market watches, a short label of the query. */
  name: string;
  /** Where this watch came from: a monitoring_subjects row, an approved Brain competitor, or the ICP. */
  origin: "watchlist" | "brain_competitor" | "icp";
  categories: LisaCategory[];
  /** Minutes between scans (default weekly). */
  cadence_minutes: number;
  /** Market watches from an approved ICP plan: the plan's own target, which overrides the Brain's. */
  scope?: WatchScope;
  /** The plan's own limits, stated by the user (absent = deployment caps only). They only narrow. */
  limits?: { max_searches?: number | null; max_source_reads?: number | null };
  /** Job roles the user asked LISA to watch hiring for ("operations managers"). Absent = the Brain's titles. */
  roles?: string[];
  /**
   * lisa-research-1: the APPROVED research queries stored on the plan (researchPlan.ts). When present,
   * they are the search plan — no template is consulted. Absent on legacy plans (templates run).
   */
  research?: Array<{ category: LisaCategory; query: string; /** The same search for the other target industries (rotation). */ variants?: string[] }>;
  /** Template searches step through the target industries instead of always using the first (switch, default off). */
  rotate_industries?: boolean;
  /** Place-of-business words from the Brain ("clinic", "branch") the expansion extractor accepts for this plan. */
  site_terms?: string[];
}

/**
 * What an approved plan asked for, carried to the run (V2.2). Every field is optional: a watch built
 * before V2.2 (or from the Brain alone) behaves exactly as before.
 */
export interface WatchScope {
  industries: string[];
  geographies: string[];
  /** The requested discovery window in days ("last 90 days"). Null/absent = no strict window. */
  window_days?: number | null;
  /** Facility classes the request is about (e.g. ["plant"] for manufacturing expansions). Absent = any. */
  facility_types?: string[] | null;
  /** The target company size (employees), when the plan states one. */
  company_size?: { min: number | null; max: number | null } | null;
  /** Kinds of site the user excluded ("warehouse-only" → distribution_center). Absent = none. */
  excluded_facility_types?: string[] | null;
}

/** A claim extracted from one source. Never invented: every field comes from the hit text. */
export interface Observation {
  category: LisaCategory;
  company_name: string;
  company_domain: string | null;
  title: string;
  description: string;
  /** Category-specific identity of the real-world event (round, location, product, role family…). */
  attributes: Record<string, string | number | null>;
  /** When the source says it happened (ISO), or null when the text gives no date. */
  event_date: string | null;
  source_url: string;
  source_domain: string;
  /**
   * company_site      the subject's own domain
   * press_release     an official release on a wire service (the company's own words)
   * news              independent reporting
   * syndicated        a reprint / near-identical copy of a source already counted (never independent)
   * provider_structured  a structured record from a data provider (job posting)
   */
  source_type: "company_site" | "press_release" | "news" | "syndicated" | "job_board" | "provider_structured" | "other";
  excerpt: string;
  /** Denial / retraction / contradiction language found in the source. */
  negation: string | null;
  /**
   * V2.2 · How sure the headline-derived company name is. `unresolved` names (a government body, a
   * publisher, a category word, a stray capitalised word) are KEPT as candidates for source reading
   * but can never become a canonical company identity on their own.
   */
  identity?: CandidateIdentity;
  /** V2.2: the URL exactly as the provider returned it (fetched for source reading); source_url is normalised. */
  fetch_url?: string;
  /** V2.2 · Precision of `event_date`: a provider date, a relative "3 months ago", or a date stated in text. */
  date_precision?: "day" | "month" | "year" | "approximate" | null;
}

export interface CandidateIdentity {
  status: "candidate" | "unresolved";
  /** What the name looks like: a company, a government announcer, a publisher, a generic word. */
  role_hint: "company" | "government" | "publisher" | "generic";
  reason: string | null;
}

export type VerificationLevel =
  | "corroborated"     // ≥ 2 independent sources (domains), none contradicting
  | "self_reported"    // the company's own announcement only
  | "single_source"    // one independent source
  | "contradicted"     // sources disagree, or a source denies it
  | "provider_structured" // a structured provider record (a live job posting): the posting exists; nothing more
  | "model_inference"; // reserved: an AI reading with no quotable source (never produced by V2's deterministic path)

export interface Verification {
  level: VerificationLevel;
  independent_sources: number;
  sources: string[];
  contradictions: string[];
  /** True when a source retracts / cancels the claim (lifecycle 'retracted', never current). */
  retracted: boolean;
  /**
   * The value for the signal_events.verification_status column. That column's
   * vocabulary is pinned across the codebase (provider_verified | self_reported |
   * unverified), so `corroborated` is PROJECTED to `provider_verified` for
   * compatibility with every existing reader. The authoritative level is always
   * `normalized_value.lisa.verification.level`, which is counted, never asserted.
   */
  column_status: "provider_verified" | "self_reported" | "unverified";
  confidence: "high" | "medium" | "low";
}

export interface Relevance {
  score: number;
  band: "high" | "medium" | "low" | "excluded";
  reasons: string[];
  why_now: string;
  why_it_matters: string;
  suggested_action: string;
  excluded_by: string | null;
  /** The Company Brain version this was judged against (loader fingerprint). */
  brain_fingerprint: string | null;
  /** Company Brain V2 · B2.4: the shared context id the verdict was computed against. */
  brain_context_id?: string | null;
  computed_at: string;
  /**
   * W4 shadow (record only): LISA's word goal rule beside the concept match, per goal. Never part of
   * the score, the reasons or why_it_matters. Absent when there is no Brain, no goal, or it is off.
   */
  goal_shadow?: import("../brainStrategy/shadow.ts").GoalShadowRecord;
}

/** The normalized V2 signal. */
export interface LisaSignal {
  workspace_id: string;
  category: LisaCategory;
  signal_type: string;
  signal_category: string;
  subject_type: "competitor" | "company";
  subject_key: string;
  company_name: string;
  company_domain: string | null;
  title: string;
  description: string;
  event_date: string | null;
  /**
   * D1 · How exact `event_date` is. "approximate" = derived by Agentory from a relative provider date
   * ("3 months ago") and the retrieval time — NOT a date the source supplied, so it is never stored
   * as the event date (occurred_at stays null, basis "unknown"). Absent on older signals.
   */
  date_precision?: "day" | "month" | "year" | "approximate" | null;
  discovered_at: string;
  source_url: string;
  source_type: Observation["source_type"];
  evidence: Array<{
    url: string; domain: string; excerpt: string; observed_at: string; negation: string | null;
    source_type: Observation["source_type"]; attributes: Observation["attributes"];
  }>;
  verification: Verification;
  relevance: Relevance | null;
  dedupe_key: string;
  /** The same event's key in the previous format, when it differs (looked up before recording). */
  legacy_dedupe_key?: string | null;
  event_instance: string;
  lifecycle_status: "active" | "stale" | "contradicted" | "retracted";
  collection_method: "lisa_v2_scheduled" | "lisa_v2_on_demand";
  provider: string;
  processing_status: "new" | "updated" | "duplicate";
  watch_origin: WatchSubject["origin"];
  /** V2.2 · Grounded facts read from the original source (null when no source was read). */
  facts?: import("./eventFacts.ts").EventFactsV1 | null;
  /** V2.2 · Event confidence, ICP fit, timing and opportunity, judged separately. */
  assessment?: import("./assessment.ts").AssessmentV1 | null;
  /** V2.2: earlier (snippet-stage / V2.1) event keys this event covers; readers hide rows stored under them. */
  supersedes_keys?: string[];
  /** V2.2 · The discovery window the run was asked for (null = none stated). */
  window?: { days: number; start: string; end: string } | null;
}

/** Why an observation or signal was not kept — every drop is counted, none is silent. */
export type DropReason =
  | "missing_source" | "no_company" | "not_an_event" | "generic_page" | "stale"
  | "excluded" | "below_significance" | "invalid_hit"
  // real-world engine (2026-12-01)
  | "speculative"                 // "considering", "may open", "in talks": not a confirmed event
  | "vacancy_not_appointment"     // an open executive role is hiring, not a leadership change
  | "skill_mention_not_adoption"  // a skill in a job ad is not a technology purchase
  | "expired_posting"             // closed, or older than the posting window
  | "duplicate_posting"           // the same posting reached twice
  | "undated"                     // a job posting with no posting date cannot be shown as current
  | "out_of_window"               // dated before the scan window
  // V2.2
  | "identity_unresolved"         // no company could be established (headline and, if read, source)
  // D1
  | "redirect_not_original"       // a search-engine/social redirect whose publisher URL cannot be recovered
  | "facility_out_of_scope";      // e.g. a warehouse on a request about manufacturing plants
