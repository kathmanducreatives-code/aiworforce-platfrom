// Radar Scan Planner — turns the compiled Company Brain into a concrete, capped,
// Company-Brain-justified scan plan. It asks "what market changes matter to THIS
// workspace?", not "what can a provider find?". Pure / Deno-testable. It never
// generates queries that violate disqualifiers (those go in negative_terms), never
// exceeds caps, and attaches a Brain-derived reason to every source.

import { uniqueTerms } from "./monitorTargetGuard.ts";
import type { CompanyBrainContext } from "./companyBrainCompiler.ts";
import { effectiveIndustryExclusions } from "./brainIndustryExclusions.ts";

export type RadarSource =
  | "hiring" | "funding" | "linkedin_posts" | "linkedin_comments" | "competitor" | "workflow_trends";

/**
 * Staged query tiers for a source. Execution tries `exact` first and only widens
 * to `synonym`/`adjacent` when it needs more high-quality candidates. Every tier
 * is Brain-seeded and preserves the same hard filters (geography is baked into the
 * query text; disqualifiers ride along in `negative_terms`; the required evidence
 * and company-identity gates live in the scorer). No tier is ever a bare generic
 * search — `adjacent` still carries an ICP category seed.
 */
export interface StagedQueries {
  /** Stage 1 — exact ICP category + exact signal/role. */
  exact: string[];
  /** Stage 2 — synonym / expanded Brain terms, same hard filters. */
  synonym: string[];
  /** Stage 3 — adjacent relevant signal, ICP category preserved. */
  adjacent: string[];
}

export interface RadarSourcePlan {
  source: RadarSource;
  provider_preference: "apify" | "firecrawl" | "manual";
  enabled: boolean;
  reason: string;
  cap: number;
  queries: string[];
  staged_queries: StagedQueries;
  negative_terms: string[];
  required_proof: string[];
}

export interface RadarScanPlan {
  workspace_id: string;
  brain_confidence: "strong" | "medium" | "weak";
  /** true when the Brain lacks a workable ICP — scan runs degraded, no verified Top Signals. */
  setup_required: boolean;
  source_plan: RadarSourcePlan[];
  warnings: string[];
  /**
   * THE TARGETING THE WHOLE PLAN WAS BUILT FROM, from the Company Brain only (Signals recovery).
   * Every consumer — the radar's queries and gates, LISA's ICP watches, a monitoring plan shown
   * for approval — reads the same definition, so "what are we watching for?" has one answer.
   */
  targeting: RadarTargeting;
}

export interface RadarTargeting {
  industries: string[];
  locations: string[];
  company_size: { min: number | null; max: number | null };
  business_models: string[];
  buyer_personas: string[];
  /** The buying signals the workspace declared ("Hiring growth", "Market expansion"…). */
  buying_signals: string[];
  /** Job titles whose hiring is a buying signal. */
  job_titles: string[];
  qualification: { required_evidence: string[]; reject_if: string[]; manual_review_if: string[] };
  /** Excluded industries the workspace stated (profile + approved memory, already folded in). */
  excluded_industries: string[];
  /** Every signal must carry at least this proof before it can be shown as verified. */
  evidence_requirements: string[];
}

/** The plan's targeting block (pure; shared with LISA's ICP watch and monitoring plans). */
export function radarTargeting(brain: CompanyBrainContext): RadarTargeting {
  return {
    industries: [...brain.icp.industries],
    locations: [...brain.icp.locations],
    company_size: { min: brain.icp.company_size_min ?? null, max: brain.icp.company_size_max ?? null },
    business_models: [...brain.icp.business_models],
    buyer_personas: [...brain.buyer_personas.titles],
    buying_signals: [...(brain.buying_triggers.declared ?? [])],
    job_titles: uniq([...brain.jobs_to_watch, ...brain.buying_triggers.hiring]),
    qualification: {
      required_evidence: [...brain.qualification_rules.required_evidence],
      reject_if: [...brain.qualification_rules.reject_if],
      manual_review_if: [...brain.qualification_rules.manual_review_if],
    },
    excluded_industries: uniqueTerms(brain.disqualifiers.industries_explicit),
    evidence_requirements: uniq(["source_url", "event_date", ...brain.qualification_rules.required_evidence]),
  };
}

export interface ScanPlanOptions {
  firecrawlReady?: boolean;
  apifyReady?: boolean;
  /** Per-source enable flags (Apify sources are opt-in; default off). */
  flags?: Partial<Record<RadarSource, boolean>>;
  mode?: "default" | "load_more";
}

const CAPS: Record<RadarSource, number> = {
  hiring: 10, funding: 10, linkedin_posts: 10, linkedin_comments: 30, competitor: 15, workflow_trends: 10,
};

function uniq(xs: string[]): string[] { return [...new Set(xs.filter((x) => x && x.trim()))]; }
function dedupeQueries(xs: string[], cap: number): string[] { return uniq(xs).slice(0, cap); }

/** Pick the strongest ICP category/industry terms to seed queries. */
function seedCategories(brain: CompanyBrainContext): string[] {
  const cats = uniq([...brain.icp.industries, ...brain.icp.categories]);
  // Prefer concise SaaS-style seeds; fall back to a conservative generic seed.
  const preferred = cats.filter((c) => /saas|software|b2b|ai|sales|revenue|crm|pipeline/i.test(c));
  const seeds = (preferred.length ? preferred : cats).slice(0, 3);
  return seeds.length ? seeds : ["B2B software startup"];
}

export function buildRadarScanPlan(brain: CompanyBrainContext, options: ScanPlanOptions = {}): RadarScanPlan {
  const firecrawlReady = options.firecrawlReady ?? true;
  const apifyReady = options.apifyReady ?? false;
  const flags = options.flags ?? {};
  const setupRequired = brain.meta.setup_required;
  // An incomplete Brain runs the same conservative, low-cap path as a weak Brain.
  const weak = brain.meta.confidence === "weak" || setupRequired;
  const capScale = weak ? 0.5 : options.mode === "load_more" ? 1.6 : 1;
  const capOf = (s: RadarSource) => Math.max(3, Math.round(CAPS[s] * capScale));

  // Generic default exclusions the workspace's own ICP overrules are removed
  // from the negative terms too (they were merged in by the compiler).
  const industryExcl = effectiveIndustryExclusions(brain);
  const overruled = new Set(industryExcl.suppressed.map((x) => x.term.toLowerCase()));
  const negatives = uniq([...brain.query_strategy.negative_terms.filter((t) => !overruled.has(t.toLowerCase())), ...industryExcl.industries]);
  const seeds = seedCategories(brain);
  const roles = brain.query_strategy.hiring_role_terms.length ? brain.query_strategy.hiring_role_terms : ["Founding Account Executive", "RevOps"];
  const watchlist = brain.competitors_and_tools.watchlist;
  const workflowTerms = uniq([...brain.query_strategy.workflow_terms, ...brain.buying_triggers.content_topics]);
  const linkedinTerms = uniq([...brain.query_strategy.linkedin_topic_terms, ...brain.buying_triggers.content_topics, ...(brain.buying_triggers.declared ?? [])]);
  // Explicit geography is a HARD filter — bake it into the query text so no stage
  // (exact/synonym/adjacent) can silently drop it. Empty when the Brain has none.
  const geo = (brain.icp.locations[0] ?? "").trim();
  const geoSuffix = geo ? ` ${geo}` : "";
  const primaryRoles = roles.slice(0, 3);
  const expandedRoles = roles.slice(3, 8); // wider Brain-derived role terms (synonym tier)

  const warnings = [...brain.meta.warnings];
  if (setupRequired) warnings.push("Company Brain incomplete — complete setup for a high-quality scan. Running conservative, low-cap queries and no verified Top Signals until then.");
  else if (weak) warnings.push("Company Brain is weak — running conservative, low-cap queries. Fill ICP for precise radar.");

  // ---- query builders (Brain-derived, never disqualifier-violating) ----
  // Every tier bakes in `geoSuffix`, so explicit geography is never dropped when
  // execution widens from exact → synonym → adjacent.
  const exactCap = weak ? 3 : 5;
  const wideCap = weak ? 2 : 4;

  const hiringStaged: StagedQueries = {
    exact: dedupeQueries(primaryRoles.flatMap((role) => seeds.slice(0, 2).map((cat) => `${cat} hiring "${role}"${geoSuffix}`)), exactCap),
    synonym: dedupeQueries(expandedRoles.flatMap((role) => seeds.slice(0, 2).map((cat) => `${cat} hiring "${role}"${geoSuffix}`)), wideCap),
    // Adjacent still carries an ICP category seed — never a bare "hiring" search.
    adjacent: dedupeQueries(seeds.slice(0, 3).map((cat) => `${cat} startup hiring${geoSuffix}`), wideCap),
  };
  const fundingStaged: StagedQueries = {
    exact: dedupeQueries(seeds.slice(0, 3).flatMap((cat) => ["raised seed funding", "raised Series A funding"].map((f) => `${cat} ${f} 2026${geoSuffix}`)), exactCap),
    synonym: dedupeQueries(seeds.slice(0, 3).map((cat) => `${cat} announces funding round 2026${geoSuffix}`), wideCap),
    adjacent: dedupeQueries(seeds.slice(0, 2).map((cat) => `${cat} rapid growth 2026${geoSuffix}`), wideCap),
  };
  const competitorStaged: StagedQueries = {
    exact: dedupeQueries(watchlist.slice(0, 5).map((c) => `${c} product launch`), exactCap),
    synonym: dedupeQueries(watchlist.slice(0, 5).flatMap((c) => [`${c} pricing update`, `${c} changelog`]), weak ? 3 : 6),
    adjacent: dedupeQueries(watchlist.slice(0, 3).map((c) => `${c} alternative OR comparison`), wideCap),
  };
  const workflowStaged: StagedQueries = {
    exact: dedupeQueries(workflowTerms.slice(0, 6).map((t) => `"${t}" 2026`), weak ? 3 : 6),
    synonym: dedupeQueries(workflowTerms.slice(0, 6).map((t) => `"${t}" guide OR trend`), wideCap),
    adjacent: dedupeQueries(seeds.slice(0, 2).map((cat) => `${cat} workflow trends 2026`), wideCap),
  };
  const postStaged: StagedQueries = {
    exact: dedupeQueries(linkedinTerms.slice(0, 6), weak ? 3 : 6),
    synonym: dedupeQueries(linkedinTerms.slice(0, 4).map((t) => `${t} lessons`), wideCap),
    adjacent: dedupeQueries(seeds.slice(0, 2).map((cat) => `${cat} founder insights`), wideCap),
  };

  // Backward-compatible flat `queries` = the exact tier (existing consumers/tests).
  const hiringQueries = hiringStaged.exact;
  const fundingQueries = fundingStaged.exact;
  const competitorQueries = competitorStaged.exact;
  const workflowQueries = workflowStaged.exact;
  const postQueries = postStaged.exact;

  const source_plan: RadarSourcePlan[] = [
    {
      source: "hiring",
      provider_preference: (apifyReady && flags.hiring) ? "apify" : "firecrawl",
      // ── PHASE 3H: RETIRED, BECAUSE THE ENGINE ANSWERS THIS BETTER ────────
      //
      // Radar looked for hiring by SEARCHING THE WEB and could resolve neither
      // company identity nor role family from what came back. That is why
      // `mapRadarSignalToV2` refuses a `hiring` row outright: it cannot be given
      // an honest subject, so it never reached `signal_events` and — since
      // Phase 3G — never reaches the feed either. It was spend on a question
      // whose answer was discarded.
      //
      // The shared capability engine resolves the company against LinkedIn,
      // enriches it, runs a real job search and has `assessHiring` judge actual
      // postings. Phase 3F proved that live end to end, from a stored
      // monitoring subject to a canonical `sales_hiring` event.
      //
      // The plan entry STAYS, disabled, with its reason visible. Deleting it
      // would make the source vanish from the diagnostics, and "we stopped
      // doing this and here is why" is what a reader needs — not silence.
      enabled: false,
      reason:
        "Retired in Phase 3H — hiring is collected by the shared capability " +
        "engine, which resolves the company and reads real job postings. " +
        "Radar's web-search version could not establish company identity, so " +
        "its rows never reached the canonical store.",
      cap: capOf("hiring"),
      queries: hiringQueries,
      staged_queries: hiringStaged,
      negative_terms: negatives,
      required_proof: ["job_url", "company_domain_or_website"],
    },
    {
      source: "funding",
      provider_preference: "firecrawl",
      // RETIRED WITH HIRING, AND FOR THE SAME REASON. A funding row needs the
      // company it is about; a web search result cannot supply one, so
      // `mapRadarSignalToV2` refuses it too. `funding_signal_discovery` is an
      // engine-driven capability with a carded provider, a bounded compiler, a
      // normalizer and a cost model — the four things this path never had.
      enabled: false,
      reason:
        "Retired in Phase 3H — funding is collected by the shared capability " +
        "engine's `funding_signal_discovery`, against a provider that can keep " +
        "its claim. Radar's web-search version could not name the company, so " +
        "its rows never reached the canonical store.",
      cap: capOf("funding"),
      queries: fundingQueries,
      staged_queries: fundingStaged,
      negative_terms: negatives,
      required_proof: ["funding_source_url"],
    },
    {
      source: "linkedin_posts",
      provider_preference: (apifyReady && flags.linkedin_posts) ? "apify" : "firecrawl",
      enabled: (apifyReady && !!flags.linkedin_posts) || firecrawlReady,
      reason: `Posts about ${linkedinTerms[0] ?? "your category"} reveal buyer pain and content angles (Company Brain).`,
      cap: capOf("linkedin_posts"),
      queries: postQueries,
      staged_queries: postStaged,
      negative_terms: negatives,
      required_proof: ["post_url"],
    },
    {
      source: "linkedin_comments",
      provider_preference: "apify",
      enabled: apifyReady && !!flags.linkedin_comments, // no Firecrawl fallback
      reason: "Comments under relevant posts surface active buyer pain — runs only from known post URLs.",
      cap: capOf("linkedin_comments"),
      queries: [],
      staged_queries: { exact: [], synonym: [], adjacent: [] },
      negative_terms: negatives,
      required_proof: ["parent_post_url"],
    },
    {
      source: "competitor",
      provider_preference: "firecrawl",
      enabled: firecrawlReady && watchlist.length > 0,
      reason: watchlist.length ? `Track movement from your watchlist: ${watchlist.slice(0, 3).join(", ")} (Company Brain).` : "No competitors in Company Brain — add some to enable competitor tracking.",
      cap: capOf("competitor"),
      queries: competitorQueries,
      staged_queries: competitorStaged,
      negative_terms: negatives,
      required_proof: ["source_url"],
    },
    {
      source: "workflow_trends",
      provider_preference: "firecrawl",
      enabled: firecrawlReady && workflowTerms.length > 0,
      reason: workflowTerms.length ? `Category trends around ${workflowTerms[0]} inform content and timing (Company Brain).` : "No workflow/content topics in Company Brain — add pain points to enable trend tracking.",
      cap: capOf("workflow_trends"),
      queries: workflowQueries,
      staged_queries: workflowStaged,
      negative_terms: negatives,
      required_proof: ["source_url"],
    },
  ];

  return {
    workspace_id: brain.workspace_id,
    brain_confidence: brain.meta.confidence,
    setup_required: setupRequired,
    source_plan,
    warnings: uniq(warnings),
    targeting: radarTargeting(brain),
  };
}
