// Multi-provider discovery strategy: which provider(s) discover, which verify.
//
//   request ─► GPT mission compiler (leadMissionCompiler, unchanged: the ONLY
//              reader of the user's words) ─► final mission
//           ─► specFromMission        what the request needs, in planner terms
//           ─► planStrategy           every strategy, judged against the
//                                     capability registry below, the workspace's
//                                     connections and permissions, and the budget
//           ─► (optional) GPT advice  the model may PICK among the strategies the
//                                     planner already found feasible, nothing more
//           ─► StrategyPlan           one strategy, its steps, the worst case, the
//                                     limitations, and a hash the approval names
//
// Nothing here authorizes a call or spends anything. The executor
// (`multiProvider.ts`) runs a plan only under an approval naming its hash and
// covering its worst case. The model's choice is advice: it is accepted only
// when the deterministic checks already admitted that strategy, and a rejected
// choice is recorded, never silently swapped. The model never sees or names an
// actor, a price or a credential (the same rule `leadMissionCompiler` enforces).
//
// Discovery is not qualification. Every strategy ends in the shared engine
// (`evaluateEligibility` via `verifyLeads`); a requirement no step can prove is
// listed as a limitation and leaves the lead `pending`, never eligible.
//
// Pure.

import type { DiscoveryRequirements, ProviderId, Range } from "../discoveryProviders/types.ts";
import { requirementsFromMission } from "../discoveryProviders/requirements.ts";
// stableHash: the ICP id (checkpoint identity) only — kept unchanged for checkpoint compatibility.
import { stableHash } from "../discoveryProviders/routing.ts";
import { MISSION_SEMANTICS_VERSION, semanticCriteria } from "../missionSemantics.ts";
import { canonicalJson, sha256Hex } from "../providerInputFingerprint.ts";
import { translate } from "../discoveryProviders/vocabulary.ts";
import type { GenerateJsonFn } from "../intelligence/plannerWrapper.ts";
import { classifyRoleFamily, roleFamilyAliases } from "../roleFamilies.ts";
import { criteriaOf, signalAlternativesOf } from "../missionCriteriaReader.ts";
import { COMPANY_RECORD_ACTOR } from "./canonical.ts";
import { identityStatusOf, isCompanyLinkedinUrl, type StructuredCompany } from "../missionContract/namedCompanies.ts";
import { LOOKUP_RESULTS_PER_NAME, lookupItems, type LookupTarget, namedLookupInput } from "./namedCompanyLookup.ts";
import { canonicalDomain } from "./identity.ts";
import { configureIcp, ICP_A, NON_DECISION_TITLES, type IcpConfig } from "./icp.ts";
import { SIGNAL_ACTORS, worstCaseUsd } from "./signals.ts";
import { COMPANY_SEARCH_ACTOR, PIPELINE_ACTORS, WEBSITE_PAGES_PER_COMPANY, websiteRunsFor } from "./apifyInvoker.ts";
import { jobDiscoveryInput } from "./apifyDiscovery.ts";
import { reviewedBuild } from "./actorBuilds.ts";
import { compileHarvestCompanySearchInput, type HarvestCompanySearchInput } from "../hiringActorInputs.ts";
import { companySizeBandsFor, industryIdsForVertical, industrySuggestions } from "../icpDiscoveryConstraints.ts";
import { sliceInput, type WalkSlice } from "./discoveryWalk.ts";

import { sectorOf } from "./industryEvidence.ts";
import { oncePerLabel, proofNeeded, resolveRequirementRoutes, uncheckedQuestion, uncheckedRequired, type ProofDimension, type RequirementRoute } from "./capabilityResolution.ts";

export const STRATEGY_PLANNER_VERSION = "discovery-strategy-v2" as const;

// ── Strategies ──────────────────────────────────────────────────────────────

export const DISCOVERY_STRATEGIES = [
  /** LeadOcean finds people and companies; nothing verifies them (every HQ / size stays unproven). */
  "leadocean_only",
  /** Apify finds companies by a dated signal (open roles) and verifies them; no people. */
  "apify_only",
  /** LeadOcean finds people and companies; Apify's company record proves identity, HQ and size. */
  "leadocean_plus_apify",
  /** Apify finds companies by a dated signal; LeadOcean finds their decision-makers by domain; Apify verifies. */
  "apify_plus_leadocean",
  /** Apollo finds people; Apify verifies. Disabled until Apollo API access is validated. */
  "apollo_plus_apify",
  /**
   * BOTH discover at once, on the same mission: Apify by the defining signal (open roles),
   * LeadOcean by the mission's filters it can express. Each runs and fails independently;
   * Apify's company record verifies the union; one deterministic merge keeps every source;
   * the shared engine decides. USER-SELECTED ONLY: never chosen by score or model advice.
   */
  "apify_leadocean_concurrent",
] as const;
/** Strategies that run only when the request (or its owner) names them. */
export const USER_SELECTED_ONLY: ReadonlySet<DiscoveryStrategyId> = new Set(["apify_leadocean_concurrent"]);
export type DiscoveryStrategyId = typeof DISCOVERY_STRATEGIES[number];
export const isStrategy = (s: unknown): s is DiscoveryStrategyId => typeof s === "string" && (DISCOVERY_STRATEGIES as readonly string[]).includes(s);

// ── Capability registry ─────────────────────────────────────────────────────
//
// What each provider route can DISCOVER, FILTER, PROVE and what it costs. The
// planner decides from this table alone. Status is a reviewed constant:
//   available                     wired, priced, on the actor / endpoint allowlist
//   disabled_pending_validation   an adapter exists; access is not validated
//   not_approved                  would answer the need, but is not on an allowlist
//                                 (adding one is a reviewed change, never a setting)

export type CapabilityStatus = "available" | "disabled_pending_validation" | "not_approved";
export type CapabilityRole = "discover_people" | "discover_companies" | "people_at_companies" | "verify_company" | "verify_person";
/** Facts a capability can PROVE to the shared engine (evidenceAuthority rules), never mere claims. */
export type Provable = "identity" | "headquarters" | "presence" | "size_band" | "hiring" | "current_employment" | "business_model";
export type SignalKind = "hiring" | "funding" | "social_activity" | "expansion" | "leadership_change" | "other";

export interface DiscoveryCapability {
  id: string;
  provider: ProviderId;
  role: CapabilityRole;
  status: CapabilityStatus;
  /** Discovery filters it applies itself (narrowing only, never proof). */
  filters: ("roles" | "geography" | "employee_range" | "industry" | "domain" | "job_title" | "post_topic")[];
  /** The signal it discovers BY, with a dated event (so a window can be judged). */
  discoversBySignal: SignalKind | null;
  /** Signals its rows carry only as an unproven claim (ranking, never a gate). */
  claims: SignalKind[];
  proves: Provable[];
  /** `minimumUsd`: the actor bills at least this per run (catalogued floor). */
  cost: { unit: "leadocean_record"; perRow: number } | { unit: "usd"; perItem: number; perStart: number; minimumUsd?: number };
  actorKey?: string;
  note: string;
}

/**
 * An Apify capability is available only when its actor is on the pipeline allowlist
 * (`PIPELINE_ACTORS`, which also prices it and caps maxItems at 100). The registry
 * never widens that list: adding an actor is a reviewed change to apifyInvoker.ts.
 */
/** The reviewed Apify build a capability's Actor runs (`${actorId}@${build}`), or null. */
export const buildOf = (capabilityId: string): string | null => {
  const k = DISCOVERY_CAPABILITIES[capabilityId]?.actorKey;
  const b = k ? reviewedBuild(k) : null;
  return b ? `${b.actorId}@${b.build}` : null;
};
export const actorStatus = (key: string): CapabilityStatus => (Object.hasOwn(PIPELINE_ACTORS, key) ? "available" : "not_approved");

/** Apollo People Search returned HTTP 403 (API_INACCESSIBLE) on 2026-10-30. Flipping this is a reviewed change after a validated, approved check. */
export const APOLLO_ACCESS_VALIDATED = false as const;

export const DISCOVERY_CAPABILITIES: Readonly<Record<string, DiscoveryCapability>> = Object.freeze({
  "leadocean.people_search": {
    id: "leadocean.people_search", provider: "leadocean", role: "discover_people", status: "available",
    filters: ["roles", "geography", "employee_range", "industry"], discoversBySignal: null, claims: ["funding"], proves: [],
    cost: { unit: "leadocean_record", perRow: 1 },
    note: "people + employer rows; HQ wrong for ~29% of companies and headcount understated (LEADOCEAN_FINAL_VERDICT) — claims only",
  },
  "leadocean.people_by_domain": {
    id: "leadocean.people_by_domain", provider: "leadocean", role: "people_at_companies", status: "available",
    filters: ["domain", "roles"], discoversBySignal: null, claims: [], proves: [],
    cost: { unit: "leadocean_record", perRow: 1 },
    note: "decision-makers at named company domains (the people search with its exact domain filter)",
  },
  "apify.linkedin_job_search": {
    id: "apify.linkedin_job_search", provider: "apify", role: "discover_companies", status: "available",
    filters: ["job_title", "geography"], discoversBySignal: "hiring", claims: [], proves: ["identity", "hiring"],
    cost: { unit: "usd", perItem: SIGNAL_ACTORS.jobs.perItemUsd, perStart: SIGNAL_ACTORS.jobs.perStartUsd },
    actorKey: SIGNAL_ACTORS.jobs.key,
    note: "employers with a dated open role; titles are fuzzy, so every posting is post-filtered; agency postings dropped",
  },
  "apify.linkedin_company_search": {
    id: "apify.linkedin_company_search", provider: "apify", role: "discover_companies", status: actorStatus(COMPANY_SEARCH_ACTOR.key),
    filters: ["geography", "employee_range", "industry"], discoversBySignal: null, claims: [], proves: ["identity"],
    cost: { unit: "usd", perItem: COMPANY_SEARCH_ACTOR.perItemUsd, perStart: COMPANY_SEARCH_ACTOR.perStartUsd },
    actorKey: COMPANY_SEARCH_ACTOR.key,
    note: "harvestapi/linkedin-company-search, short mode ($0.002/company + $0.001/run): CANDIDATES by LinkedIn industry, declared size band and location filters — input compiled by V2's compileHarvestCompanySearchInput (never a concept in the name index); industry and size are claims the company record and website re-check. Used only with LEAD_PIPELINE_COMPANY_SEARCH",
  },
  "apify.company_lookup": {
    id: "apify.company_lookup", provider: "apify", role: "discover_companies", status: "available",
    filters: [], discoversBySignal: null, claims: [], proves: ["identity"],
    cost: { unit: "usd", perItem: COMPANY_RECORD_ACTOR.perItemUsd, perStart: COMPANY_RECORD_ACTOR.perStartUsd },
    actorKey: COMPANY_RECORD_ACTOR.key,
    note: `the companies the request NAMES without a domain or LinkedIn page, found by name with the company-record actor's search (up to ${LOOKUP_RESULTS_PER_NAME} candidates each): a candidate is that company only when its record has the same name (legal form ignored); two companies of one name are ambiguous and neither is chosen (namedCompanyLookup.ts)`,
  },
  "apify.linkedin_company_record": {
    id: "apify.linkedin_company_record", provider: "apify", role: "verify_company", status: "available",
    filters: [], discoversBySignal: null, claims: [], proves: ["identity", "headquarters", "presence", "size_band"],
    cost: { unit: "usd", perItem: COMPANY_RECORD_ACTOR.perItemUsd, perStart: COMPANY_RECORD_ACTOR.perStartUsd },
    actorKey: COMPANY_RECORD_ACTOR.key,
    note: "the HQ-flagged location, the structured office list (presence) and declared size band (AUTHORITY_RULES), on a record whose identity matches",
  },
  "apify.website_business_model": {
    id: "apify.website_business_model", provider: "apify", role: "verify_company", status: actorStatus("apify_website_content"),
    filters: [], discoversBySignal: null, claims: [], proves: ["business_model"],
    cost: { unit: "usd", perItem: 0, perStart: PIPELINE_ACTORS.apify_website_content.perStartUsd },
    actorKey: "apify_website_content",
    note: "≤3 first-party pages per company (home, about, customers; no link following), one batched compute-bounded run; read by the shared grounded classifier — a clear first-party statement verifies, anything weaker stays pending",
  },
  // ── Catalogued Apify actors from PR #198, NOT on the allowlist (status derived) ──
  "apify.linkedin_post_search": {
    id: "apify.linkedin_post_search", provider: "apify", role: "discover_companies", status: actorStatus("apify_linkedin_post_search"),
    filters: ["post_topic"], discoversBySignal: "social_activity", claims: [], proves: ["identity"],
    cost: { unit: "usd", perItem: 0.002, perStart: 0.00005, minimumUsd: 0.001 },
    actorKey: "apify_linkedin_post_search",
    note: "harvestapi/linkedin-post-search ($0.002/post + $0.00005/start, catalogue verified 2026-08-22): companies posting on a topic, dated. Only a COMPANY-page author names a company (a person's headline is not employment). Not on the pipeline allowlist (PIPELINE_ACTORS)",
  },
  "apify.company_employees": {
    id: "apify.company_employees", provider: "apify", role: "people_at_companies", status: actorStatus("apify_linkedin_company_employees"),
    filters: ["roles", "domain"], discoversBySignal: null, claims: [], proves: ["current_employment"],
    cost: { unit: "usd", perItem: 0.003, perStart: 0.02, minimumUsd: 0.05 },
    actorKey: "apify_linkedin_company_employees",
    note: "harvestapi/linkedin-company-employees ($0.02/run + $0.003/short profile, $0.05 minimum): decision-makers at discovered companies by LinkedIn page; titles fuzzy (re-classified); a wrong profileScraperMode value silently bills the Full price. Not on the pipeline allowlist (PIPELINE_ACTORS)",
  },
  "apify.people_search": {
    id: "apify.people_search", provider: "apify", role: "discover_people", status: actorStatus("apify_people_search"),
    filters: ["roles", "geography"], discoversBySignal: null, claims: [], proves: [],
    cost: { unit: "usd", perItem: 0.004, perStart: 0, minimumUsd: 0.10 },
    actorKey: "apify_people_search",
    note: "harvestapi/linkedin-profile-search ($0.004/profile, $0.10 minimum per run): no industry or size filter and no per-company cap; ~2x company-employees for the same recall. Not on the pipeline allowlist (PIPELINE_ACTORS)",
  },
  "apify.founder_check": {
    id: "apify.founder_check", provider: "apify", role: "verify_person", status: actorStatus("apify_linkedin_company_employees"),
    filters: [], discoversBySignal: null, claims: [], proves: ["current_employment"],
    cost: { unit: "usd", perItem: 0.003, perStart: 0.02, minimumUsd: 0.05 },
    actorKey: "apify_linkedin_company_employees",
    note: "optional independent current-employment check of the discovered decision-maker (founderCheck.ts, ranking only, never a gate); uses company-employees, not on the pipeline allowlist",
  },
  "apify.funding_corroboration": {
    id: "apify.funding_corroboration", provider: "apify", role: "verify_company", status: "not_approved",
    filters: [], discoversBySignal: null, claims: [], proves: [],
    cost: { unit: "usd", perItem: 0.0035, perStart: 0 },
    note: "dated funding corroboration is not wired into this pipeline; a funding-gated mission belongs on the Apify engine's verified funding route (Contract 3)",
  },
  "apollo.people_search": {
    id: "apollo.people_search", provider: "apollo", role: "discover_people", status: APOLLO_ACCESS_VALIDATED ? "available" : "disabled_pending_validation",
    filters: ["roles", "geography", "employee_range", "domain"], discoversBySignal: null, claims: [], proves: [],
    cost: { unit: "leadocean_record", perRow: 0 },
    note: "People API Search returned 403 on this plan (2026-10-30); disabled until access is validated",
  },
} satisfies Record<string, DiscoveryCapability>);

/** The REQUIRED industries the two-source rule can decide (industryEvidence.ts); [] when there are none. */
export function requiredSectors(spec: Pick<DiscoverySpec, "requirements">): string[] {
  return [...new Set(spec.requirements.criteria.filter((c) => c.kind === "hard" && c.dimension === "industry" && !!sectorOf(c.value)).map((c) => String(c.value)))];
}

/**
 * The capability chain a strategy runs for THIS request, in order. Apify-led
 * strategies discover BY the request's defining signal: open roles → job search,
 * posts on a topic → post search. Companies are verified BEFORE their people are
 * bought, so no record is spent on a disproven company.
 */
export function chainFor(strategy: DiscoveryStrategyId, spec: DiscoverySpec, opts: { companySearch?: boolean; twoSourceIndustry?: boolean } = {}): readonly string[] {
  const kinds = new Set(spec.signals.map((x) => x.kind));
  // COMPANY-FIRST, ONLY BEHIND ITS FLAG: with no hiring or post signal, a request defined by
  // industry / size / location is discovered by company search. Off, it falls through to job
  // search exactly as before — which `judge` refuses ("names no hiring signal").
  // With people wanted, only the LeadOcean-by-domain chain takes it: that step buys people for companies
  // already eligible, so company search → record → people is the company-first order (2026-12-26).
  const companyFirst = !!opts.companySearch && (!spec.wantsPeople || strategy === "apify_plus_leadocean") && (spec.industry.length > 0 || spec.geography.length > 0 || !!spec.employees);
  // A NAMED COMPANY IS FOUND BY ITS NAME, not discovered by a search for others (D1 2026-12-19).
  // So is one whose website or LinkedIn page is known, unless a signal defines the request: its record
  // is read and proven first, never a people search that takes a provider's word for the employer.
  const seed = (spec.namedCompanies?.length ?? 0) > 0 || (lookupTargets(spec).length > 0 && !kinds.has("hiring") && !kinds.has("social_activity")) ? "apify.company_lookup"
    : kinds.has("hiring") ? "apify.linkedin_job_search"
    : kinds.has("social_activity") ? "apify.linkedin_post_search"
    : spec.wantsPeople && strategy === "apify_only" ? "apify.people_search"
    : companyFirst ? "apify.linkedin_company_search"
    : "apify.linkedin_job_search";
  const rec = "apify.linkedin_company_record";
  // A REQUIRED business model is checked on the company's own pages, after its record —
  // and so is any other required criterion that business-model evidence decides
  // ("Exclude consumer-only companies", an industry like "B2B SaaS"): proofNeeded says which.
  // Flexible Discovery reads the website for a business-model PREFERENCE too ("B2B", a relaxed
  // "exclude consumer-only"): it ranks by it, within the same approved step.
  const bm = spec.requirements.criteria.some((c) => (c.kind === "hard" || !!spec.flexible) && proofNeeded(c as never).includes("business_model"))
    // TWO-SOURCE INDUSTRY (industryEvidence.ts, own switch): the same pages also answer a required plain sector.
    || (!!opts.twoSourceIndustry && requiredSectors(spec).length > 0) ? ["apify.website_business_model"] : [];
  switch (strategy) {
    case "leadocean_only": return ["leadocean.people_search"];
    case "leadocean_plus_apify": return ["leadocean.people_search", rec];
    case "apollo_plus_apify": return ["apollo.people_search", rec];
    case "apify_plus_leadocean": return [seed === "apify.people_search" ? "apify.linkedin_job_search" : seed, rec, ...bm, "leadocean.people_by_domain"];
    case "apify_only": return seed === "apify.people_search" ? [seed, rec, ...bm] : [seed, rec, ...bm, ...(spec.wantsPeople ? ["apify.company_employees"] : [])];
    case "apify_leadocean_concurrent": return [seed === "apify.people_search" ? "apify.linkedin_job_search" : seed, "leadocean.people_search", rec, ...bm];
  }
}

// ── What the request needs ──────────────────────────────────────────────────

export interface SpecSignal {
  kind: SignalKind;
  /** A hard criterion: the shared engine will require evidence of it. */
  hard: boolean;
  windowDays: number | null;
  /** The literal role words of a hiring signal ("account executives"), for the job search and its post-filter. */
  roleTerms: string[];
  /** Post topics of a social signal ("AI automation"), from the user's own words (required_signal_terms). */
  topics: string[];
  roleFamilies: string[];
  /** Roles the user excluded ("not SDRs"): a posting for one never counts (ATLAS review D1). */
  excludedRoleTerms?: string[];
  phrase: string | null;
}

export interface DiscoverySpec {
  version: typeof STRATEGY_PLANNER_VERSION;
  query: string;
  requestedCount: number;
  /** The request names decision-makers: some step must return people. */
  wantsPeople: boolean;
  roles: string[];
  geography: string[];
  employees: Range | null;
  /**
   * A size the user PREFERRED ("smaller companies preferred"), never a gate: it only
   * orders which discovered companies get the limited verification and people lookups.
   */
  preferredEmployees: Range | null;
  industry: string[];
  /** Signals the request is DEFINED by (required_signals), hard or ranking-only. */
  signals: SpecSignal[];
  /**
   * Signal kinds the request accepts as ALTERNATIVES ("raised funding OR hiring sales"):
   * one hard requirement satisfied by any member, never each member on its own (S2).
   * Read from the criteria's `any_of`; already part of the plan hash through them.
   */
  signalAlternatives?: string[][];
  /** Hard requirements no planner capability models (they stay the shared engine's, and block nothing here). */
  otherHard: string[];
  /**
   * Companies the request names by NAME only (no domain or LinkedIn page): their identity must be
   * found by name and proven (namedCompanyLookup.ts). Empty (or absent on a stored plan) otherwise.
   */
  namedCompanies?: string[];
  /**
   * Companies the request identifies by website or LinkedIn page, with the name an agent's hand-off
   * gave. Absent when there is none.
   */
  identifiedCompanies?: { value: string; name: string | null; domain: string | null; linkedinUrl: string | null }[];
  forbidBroadening: string[];
  /** For the executor and the shared engine: the compiler's requirements, criteria untouched. */
  requirements: DiscoveryRequirements;
  /** FLEXIBLE DISCOVERY (flexibleDiscovery.ts): what was relaxed and the related industries. Absent = strict. */
  flexible?: import("./flexibleDiscovery.ts").FlexibleSpec;
}

interface MissionLike {
  original_user_query?: string;
  requested_count?: number | null;
  target_entity?: string;
  criteria?: { kind?: string; dimension?: string; value?: unknown; time_window?: { days?: number } }[];
  required_signal_terms?: string[];
  required_signals?: { type?: string; event?: string; timeframe_days?: number | null; role_families?: string[]; qualifier?: { role_terms?: string[]; role_families?: string[]; excluded_role_terms?: string[] }; phrase?: string }[];
}

const SIGNAL_OF: Record<string, SignalKind> = {
  hiring: "hiring", funding: "funding", social_activity: "social_activity", post: "social_activity", comment: "social_activity",
  expansion: "expansion", leadership_change: "leadership_change",
};
const kindOf = (s: string | undefined): SignalKind => SIGNAL_OF[String(s ?? "")] ?? "other";

/** Read the compiled mission into planner terms. The compiler already did all the interpreting. */
/**
 * The companies the lookup can find: by name, or by LinkedIn page. A known website is the proof the
 * found record must carry, not something the actor can search by, so a website with no name is not here.
 */
export function lookupTargets(spec: Pick<DiscoverySpec, "namedCompanies" | "identifiedCompanies">): LookupTarget[] {
  return [
    ...(spec.namedCompanies ?? []).map((name) => ({ name })),
    ...(spec.identifiedCompanies ?? []).filter((c) => c.name || c.linkedinUrl)
      .map((c) => ({ name: c.name ?? c.value, ...(c.domain ? { domain: c.domain } : {}), ...(c.linkedinUrl ? { linkedinUrl: c.linkedinUrl } : {}) })),
  ];
}

/** A supplied identifier, with the hand-off's name for the same company when there is one. */
function identifiedCompany(value: string, companies: readonly StructuredCompany[]) {
  const linkedinUrl = isCompanyLinkedinUrl(value) ? value : null;
  const domain = linkedinUrl ? null : canonicalDomain(value);
  const same = companies.find((c) => (domain && canonicalDomain(c.domain) === domain) || (linkedinUrl && c.linkedinUrl === linkedinUrl));
  return { value, name: same?.name.trim() || null, domain, linkedinUrl };
}

export function specFromMission(mission: MissionLike, opts: { defaultCount?: number; companies?: readonly StructuredCompany[] } = {}): DiscoverySpec {
  const req = requirementsFromMission({ ...mission, requested_count: mission.requested_count ?? opts.defaultCount ?? 25 } as never);
  // S2: the one reader (a legacy mission stored without criteria is derived).
  const criteria = criteriaOf(mission as never) as unknown as NonNullable<MissionLike["criteria"]>;
  const hard = criteria.filter((c) => c.kind === "hard");
  const signals: SpecSignal[] = [];
  for (const s of mission.required_signals ?? []) {
    const kind = kindOf(s.event ?? s.type);
    // The signal's OWN criterion: by its dimension, else by a modelled kind. An unmodelled
    // kind ("other": product_launch, headcount_change) used to match ANY criterion whose
    // kind is also "other" — a hard industry or geography — and so turned a ranking-only
    // signal into a hard requirement the planner then refused as unprovable (S2).
    const dim = String(s.event ?? s.type ?? "");
    const criterion = criteria.find((c) => c.dimension === dim) ??
      (kind !== "other" ? criteria.find((c) => kindOf(c.dimension) === kind) : undefined);
    if (signals.some((x) => x.kind === kind)) continue;
    const roleTerms = s.qualifier?.role_terms ?? [];
    let roleFamilies = s.qualifier?.role_families ?? s.role_families ?? [];
    // "hired salespeople": no literal title survived compilation, but the user's own
    // words name a family. The shared role-family library reads them; nothing is invented.
    if (kind === "hiring" && !roleTerms.length && !roleFamilies.length) {
      const fam = classifyRoleFamily(s.phrase ?? "");
      if (fam && fam !== "custom") roleFamilies = [fam];
    }
    signals.push({
      kind, hard: criterion?.kind === "hard",
      windowDays: s.timeframe_days ?? criterion?.time_window?.days ?? null,
      roleTerms, roleFamilies, phrase: s.phrase ?? null,
      ...(s.qualifier?.excluded_role_terms?.length ? { excludedRoleTerms: [...s.qualifier.excluded_role_terms] } : {}),
      topics: kind === "social_activity" ? (mission.required_signal_terms ?? []).filter((t) => typeof t === "string" && t.trim()).slice(0, 3) : [],
    });
  }
  // A hard signal criterion with no required_signals entry still counts.
  for (const c of hard) {
    const kind = kindOf(c.dimension);
    if (kind !== "other" && !signals.some((x) => x.kind === kind)) {
      signals.push({ kind, hard: true, windowDays: c.time_window?.days ?? null, roleTerms: [], roleFamilies: [], phrase: null, topics: [] });
    }
  }
  const values = (k: string) => req.hard.filter((h) => h.key === k).flatMap((h) => (Array.isArray(h.values) ? h.values : []));
  const range = req.hard.find((h) => h.key === "employee_range")?.values as Range | undefined;
  const modelled = new Set(["roles", "geography_hq", "geography_person", "employee_range", "industry", "signal"]);
  return {
    version: STRATEGY_PLANNER_VERSION,
    query: req.originalQuery,
    requestedCount: req.requestedCount,
    wantsPeople: req.targetEntity === "person" || req.roles.length > 0,
    roles: req.roles,
    geography: [...values("geography_hq"), ...values("geography_person")],
    employees: range ?? null,
    preferredEmployees: preferredSize(mission),
    industry: values("industry"),
    signals,
    signalAlternatives: signalAlternativesOf(criteria as never).map((g) => g.map(kindOf)),
    otherHard: req.hard.filter((h) => !modelled.has(h.key)).map((h) => `${h.key}: ${h.label}`),
    ...(() => { const named = values("known_companies").map(String).filter((v) => identityStatusOf(v) === "to_resolve"); return named.length ? { namedCompanies: [...new Set(named)] } : {}; })(),
    ...(() => {
      const ids = [...new Set(values("known_companies").map(String).filter((v) => identityStatusOf(v) === "supplied_identifier"))];
      return ids.length ? { identifiedCompanies: ids.map((v) => identifiedCompany(v, opts.companies ?? [])) } : {};
    })(),
    forbidBroadening: req.forbidBroadening,
    requirements: req,
  };
}

/** The target (soft) size criterion, if the compiler recorded one. Never read from a hard criterion. */
function preferredSize(mission: MissionLike): Range | null {
  for (const c of mission.criteria ?? []) {
    if (c.kind !== "target") continue;
    const v = (c.value ?? {}) as { field?: unknown; value?: unknown; min?: unknown; max?: unknown };
    const r = (c.dimension === "constraint" && v.field === "employee_range" ? v.value : c.dimension === "company_size" ? v : null) as { min?: unknown; max?: unknown } | null;
    if (!r) continue;
    const min = typeof r.min === "number" ? r.min : null, max = typeof r.max === "number" ? r.max : null;
    if (min !== null || max !== null) return { min, max };
  }
  return null;
}

/**
 * How far a declared size band is from the preferred size: 0 inside or overlapping,
 * otherwise the gap in employees; an unknown band sorts after every known one. Ordering
 * only — a band from a discovery row is a claim and decides nothing.
 */
export function sizePreferenceDistance(band: { min: number | null; max: number | null } | null, pref: Range | null): number {
  if (!pref) return 0;
  if (!band || (band.min == null && band.max == null)) return Number.MAX_SAFE_INTEGER;
  const lo = band.min ?? 0, hi = band.max ?? Number.MAX_SAFE_INTEGER;
  const plo = pref.min ?? 0, phi = pref.max ?? Number.MAX_SAFE_INTEGER;
  if (hi < plo) return plo - hi;
  if (lo > phi) return lo - phi;
  return 0;
}

// ── Context: who may do what, with what money ───────────────────────────────

export interface ProviderAccess {
  /** Server-side feature flag. */
  enabled: boolean;
  /** A verified credential for THIS workspace (Apify: the deployment's token). */
  connected: boolean;
  /** The workspace's own permission to use it (allowlist / member role). */
  authorized: boolean;
  /** LeadOcean records left (lifetime on the Free plan); null = unknown. */
  remaining?: number | null;
}

export interface StrategyContext {
  providers: Partial<Record<ProviderId, ProviderAccess>>;
  /** The most a plan may cost; a plan whose worst case exceeds it is shrunk or refused. */
  budget: { maxLeadoceanRecords: number; maxApifyUsd: number };
  /** Company records already held (fresh), by LinkedIn slug: not bought again. */
  cachedCompanyRecords?: number;
  /** What the USER stated about providers. Honoured only when feasible; never silently switched. */
  /**
   * `acceptLikely`: the user's explicit, hash-bound permission to COUNT a company whose only
   * open requirement is the business model and whose own pages make it LIKELY (never
   * "verified"). Absent = only verified companies count (the default).
   */
  user?: { strategy?: DiscoveryStrategyId; excludeProviders?: ProviderId[]; allowReviewOnly?: boolean; acceptLikely?: boolean };
  /** People to look up per discovered company (apify_plus_leadocean). */
  peoplePerCompany?: number;
  /** The website grounding model is configured: business-model verification can run. */
  businessModelGrounding?: boolean;
  /** LEAD_PIPELINE_COMPANY_SEARCH: company-first discovery may seed a chain with no signal. Off by default. */
  companySearch?: boolean;
  /** LEAD_PIPELINE_TWO_SOURCE_INDUSTRY: record + own website together may prove a plain sector. Off by default. */
  twoSourceIndustry?: boolean;
  /** Who the plan is for and under which interpretation contract: bound into the plan hash. */
  /** `signal`: the canonical signal a handoff plan is for, and whether it is a synthetic fixture (absent = no handoff; same hash as before). */
  binding?: { workspaceId: string; contractVersion: string; signal?: { id: string; fixture: boolean } | null };
  /**
   * SCALABLE DISCOVERY (discoveryWalk.ts): the slice of the company search this plan buys. Absent or
   * "all" = the whole search, exactly as before (same input, same hash). Any other slice narrows the
   * search input and is bound into the plan hash, so an approval names one exact slice.
   */
  walkSlice?: WalkSlice | null;
}

// ── The plan ────────────────────────────────────────────────────────────────

export interface Limitation {
  code: "unverifiable_requirement" | "unverified_claim" | "capability_not_approved" | "provider_disabled" | "budget_limited" | "signal_not_discoverable" | "fuzzy_source";
  detail: string;
}

export interface StrategyStep {
  capability: string;
  provider: ProviderId;
  role: CapabilityRole;
  /** Ceiling for this step. */
  maxItems: number;
  estimate: { leadoceanRecords: number; apifyUsd: number };
  why: string;
  /**
   * The EXACT Actor input this step will send, when it can be known at plan time (discovery
   * steps). It is in the plan hash, so the signed approval binds it; the executor sends it
   * verbatim. Verification steps' inputs depend on what discovery finds and are bound by
   * their capability, actor and maxItems instead.
   */
  actor?: string;
  input?: Record<string, unknown>;
}

export interface StrategyCandidate {
  strategy: DiscoveryStrategyId;
  feasible: boolean;
  /** Why it is not feasible; empty when feasible. */
  refusals: string[];
  steps: StrategyStep[];
  limitations: Limitation[];
  estimate: { leadoceanRecords: number; apifyUsd: number };
  /** Hard requirements this strategy can PROVE (to the shared engine). */
  provable: string[];
  /** How each compiled requirement will be checked by THIS chain (capabilityResolution.ts). */
  requirementRoutes: RequirementRoute[];
  score: number;
  rationale: string[];
}

export interface ModelAdvice {
  proposed: DiscoveryStrategyId | null;
  rationale: string;
  accepted: boolean;
  reason: string;
  model: string | null;
}

export interface StrategyPlan {
  version: typeof STRATEGY_PLANNER_VERSION;
  status: "ready" | "blocked";
  blockedReason: string | null;
  strategy: DiscoveryStrategyId | null;
  /** `request`: the user's own words named the provider ("LeadOcean only"), read from the hashed contract. */
  selectedBy: "user" | "request" | "model" | "deterministic" | null;
  rationale: string[];
  steps: StrategyStep[];
  limitations: Limitation[];
  estimate: { leadoceanRecords: number; apifyUsd: number };
  candidates: StrategyCandidate[];
  modelAdvice: ModelAdvice | null;
  /** The chosen chain's route for every requirement (empty when blocked with no chain). */
  requirementRoutes: RequirementRoute[];
  /**
   * One question per REQUIRED requirement no strategy can check (the approval card asks it).
   * Non-empty only when the plan is blocked for that reason.
   */
  questions: string[];
  /**
   * Binds an approval to exactly this plan's MEANING and cost: SHA-256 over the planner
   * and semantics versions, the workspace and interpretation contract, the request,
   * every requirement with its kind / scope / value / window / status, the signals, the
   * size preference, the strategy, steps (providers, capabilities, item ceilings,
   * estimates), limitations, the spending ceilings and the user's provider choices.
   * v1 hashed criterion IDs only, so a US-headquarters and a US-presence plan collided.
   */
  planHash: string;
  /** What the hash binds, for audit (the semantic part has its own fingerprint). */
  binding: { version: typeof STRATEGY_PLANNER_VERSION; semanticsFingerprint: string; workspace: string | null; contract: string | null; ceilings: StrategyContext["budget"] };
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const usd = (c: DiscoveryCapability, items: number) => c.cost.unit === "usd" ? r6(Math.max(c.cost.minimumUsd ?? 0, c.cost.perStart + c.cost.perItem * Math.max(1, items))) : 0;

/** Overfetch for discovery: the shared engine rejects some candidates (Test E: 7 of 10 eligible). */
const OVERFETCH = 2;
const JOB_ROWS_PER_COMPANY = 2;

function access(ctx: StrategyContext, p: ProviderId): string | null {
  if (ctx.user?.excludeProviders?.includes(p)) return `${p} excluded by the request`;
  const a = ctx.providers[p];
  if (!a) return `${p} not connected`;
  if (!a.enabled) return `${p} disabled (feature flag off)`;
  if (!a.connected) return `${p} not connected for this workspace`;
  if (!a.authorized) return `${p} not authorized for this workspace`;
  if (p === "leadocean" && a.remaining != null && a.remaining <= 0) return "leadocean allowance exhausted";
  return null;
}

/**
 * The company-search input for a spec: V2's compiler (`compileHarvestCompanySearchInput`)
 * over the REQUIRED location, industry and size only (preferences never filter). Industry
 * ids come from the reviewed taxonomy bridge; a required industry with none is returned in
 * `unmappedIndustries` (the planner refuses rather than search wider). No `searchQuery` is
 * ever set: it is a company-NAME index, and a concept phrase is a paid empty run.
 */
export function companySearchInput(spec: DiscoverySpec, maxItems: number) {
  const ids = new Set<string>();
  const unmappedIndustries: string[] = [];
  for (const v of spec.industry) {
    const found = industryIdsForVertical(String(v));
    if (found.length) for (const id of found) ids.add(id);
    else unmappedIndustries.push(String(v));
  }
  const bands = companySizeBandsFor(spec.employees);
  const input: HarvestCompanySearchInput = {
    scraperMode: "short", maxItems,
    ...(spec.geography.length ? { locations: spec.geography.map(String) } : {}),
    ...(ids.size ? { industryIds: [...ids] } : {}),
    ...(bands.length ? { companySize: bands } : {}),
  };
  return { input, compiled: compileHarvestCompanySearchInput(input), unmappedIndustries };
}

/** The job-search titles for the request's hiring signal (≤3, the catalogued discovery limit). */
export function hiringTitles(spec: DiscoverySpec): string[] {
  const s = spec.signals.find((x) => x.kind === "hiring");
  if (!s) return [];
  const familyTitles = s.roleFamilies.map((f) => FAMILY_TITLES[f]).filter((t): t is string => !!t);
  if (!s.roleTerms.length) return familyTitles.slice(0, 3);
  // A user's word that is not a job title ("salespeople", "sellers") is searched as its
  // family's title; a real title ("account executives") is searched as written. The
  // post-filter still judges every posting against the requested family either way.
  const isTitle = (t: string) => s.roleFamilies.some((f) => roleFamilyAliases(f as never).some((a) => {
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z ]/g, "").replace(/s$/, "").trim();
    return norm(a) === norm(t);
  }));
  const out = s.roleTerms.map((t) => (isTitle(t) || !familyTitles.length ? t : familyTitles[0]));
  return [...new Set(out)].slice(0, 3);
}
/**
 * The job-search INPUT titles: the requested roles, plus — only when the user stated a
 * small-company preference — a "Founding <role>" variant, because founding roles are posted
 * by early-stage employers. A search bias, never a criterion: postings are still post-filtered
 * to the requested role family, and the founding variant is not added to what qualifies.
 */
export function discoveryJobTitles(spec: DiscoverySpec): string[] {
  const base = hiringTitles(spec);
  const small = spec.preferredEmployees?.max != null && spec.preferredEmployees.max <= 500;
  // No "Founding Sales": the founding variant applies to a named TITLE, not a family search.
  if (!small || !base.length || base.some((t) => /\bfounding\b/i.test(t)) || hiringFunctions(spec).length) return base;
  return [`Founding ${base[0].replace(/s$/i, "")}`, ...base].slice(0, 3);
}

/** The post-search topics for the request's post signal (≤3), the user's own words. */
export function postTopics(spec: DiscoverySpec): string[] {
  return (spec.signals.find((x) => x.kind === "social_activity")?.topics ?? []).slice(0, 3);
}
/**
 * A role FAMILY the user named only as a family ("expanding their sales teams", "salespeople")
 * is searched as the FAMILY, never as one stand-in title (V5 validation 2026-11-20, case 2:
 * "sales teams" became `jobTitles: ["Account Executive"]`). The search query is the family's
 * broad word, narrowed by LinkedIn's job-FUNCTION filter (`functionIds`, an enum in the
 * job-search Actor's input schema, build 0.0.62). Postings are still post-filtered to the family.
 */
const FAMILY_QUERY: Record<string, string> = { gtm_sales: "Sales", sales_operations: "Sales Operations", marketing_growth: "Marketing", growth: "Growth", customer_success: "Customer Success", engineering: "Engineer", finance: "Finance", ops: "Operations" };
/** LinkedIn job-function codes per family (job-search `functionIds` enum). A family with no clean code gets none (no filter, never a wrong one). */
export const FAMILY_FUNCTIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  gtm_sales: ["sale", "bd"], sales_operations: ["sale"], marketing_growth: ["mrkt"], growth: ["mrkt", "bd"],
  customer_success: ["cust"], engineering: ["eng", "it"], finance: ["fin", "acct"],
});
const FAMILY_TITLES = FAMILY_QUERY;

/** The job-function filter for a hiring signal named only as a family (no real job title stated); [] otherwise. */
export function hiringFunctions(spec: DiscoverySpec): string[] {
  const s = spec.signals.find((x) => x.kind === "hiring");
  if (!s || !s.roleFamilies.length) return [];
  const named = hiringTitles(spec);
  const familyOnly = named.every((t) => Object.values(FAMILY_QUERY).includes(t));
  return familyOnly ? [...new Set(s.roleFamilies.flatMap((f) => FAMILY_FUNCTIONS[f] ?? []))] : [];
}

/** The refusal that keeps Auto company-first (one wording: questionsFor recognises it). */
const CONTACTS_FIRST = "buys contacts before their companies are qualified";

function judge(strategy: DiscoveryStrategyId, spec: DiscoverySpec, ctx: StrategyContext): StrategyCandidate {
  const refusals: string[] = [];
  const limitations: Limitation[] = [];
  const rationale: string[] = [];
  // Business-model verification reads pages with the shared grounded classifier: without the
  // model the step is not in the chain, so the requirement routes to not_checkable (a question).
  const chain = chainFor(strategy, spec, { companySearch: ctx.companySearch, twoSourceIndustry: ctx.twoSourceIndustry }).map((id) => DISCOVERY_CAPABILITIES[id])
    // The two-source industry reading asks no model, so it may keep the page step without one.
    .filter((c) => c.id !== "apify.website_business_model" || ctx.businessModelGrounding === true || (!!ctx.twoSourceIndustry && requiredSectors(spec).length > 0));
  const n = spec.requestedCount;

  // 1 every capability in the chain must be available, its provider usable here
  for (const c of chain) {
    if (c.status === "disabled_pending_validation") refusals.push(`${c.id} is disabled pending validation: ${c.note}`);
    else if (c.status === "not_approved") refusals.push(`${c.id} is not approved: ${c.note}`);
    const why = access(ctx, c.provider);
    if (why && !refusals.includes(why)) refusals.push(why);
  }

  // 2 the request's shape
  const discover = chain[0];
  // A company named without a domain or LinkedIn page can only be found by its name: a chain that
  // starts anywhere else would buy other companies, or filter LeadOcean by a name it cannot take.
  if ((spec.namedCompanies?.length ?? 0) > 0 && discover.id !== "apify.company_lookup") {
    refusals.push(`${spec.namedCompanies!.map((n) => `"${n}"`).join(", ")} ${spec.namedCompanies!.length === 1 ? "is" : "are"} named without a website or LinkedIn page; only the Apify company lookup can find a company by name (${strategy} cannot)`);
  }
  if ((spec.namedCompanies?.length ?? 0) > 0 && chain.some((c) => c.id === "leadocean.people_search")) {
    refusals.push(`a LeadOcean people search would buy companies other than the ${spec.namedCompanies!.length === 1 ? "one" : "ones"} named`);
  }
  // A KNOWN COMPANY IS VERIFIED BEFORE ITS PEOPLE ARE BOUGHT (Brain TEST, 2026-12-25: a people search
  // for jnj.com bought two contacts at unrelated employers that claimed its domain). Agentory never
  // chooses that order; the user still can, and the plan says what it risks.
  const identified = spec.identifiedCompanies ?? [];
  const which = identified.map((c) => c.name ?? c.value).join(", ");
  if (identified.length && chain.some((c) => c.id === "leadocean.people_search")) {
    if (ctx.user?.strategy === strategy) {
      limitations.push({ code: "unverified_claim", detail: `LeadOcean contacts for ${which} are bought before the company is verified: a row may belong to another employer that claims the same website` });
    } else {
      refusals.push(`${which} must be verified before its people are bought; a LeadOcean people search buys contacts first and takes the provider's word for their employer` +
        (lookupTargets(spec).length ? "" : " (add the company's name or LinkedIn page so it can be verified first, or choose LeadOcean yourself)"));
    }
  }
  if (identified.length && discover.id === "apify.linkedin_company_search") {
    refusals.push(`a company search would buy companies other than ${which}; add its name or LinkedIn page so its own record can be read`);
  }
  const verifies = chain.filter((c) => c.role === "verify_company");
  const peopleStep = chain.find((c) => c.role === "discover_people" || c.role === "people_at_companies");
  if (spec.wantsPeople && !peopleStep) refusals.push(`the request asks for people (${spec.roles.join(", ") || "decision-makers"}) and ${strategy} has no approved people source`);
  const hiring = spec.signals.find((s) => s.kind === "hiring");
  const defining = spec.signals.find((s) => s.kind === "hiring" || s.kind === "social_activity");
  if (discover.discoversBySignal && !spec.signals.some((x) => x.kind === discover.discoversBySignal)) {
    refusals.push(`${discover.id} finds companies by a ${discover.discoversBySignal} signal; the request names none`);
  }
  if (discover.discoversBySignal === "hiring" && hiring && !hiringTitles(spec).length) refusals.push("the hiring signal names no role to search postings for");
  if (discover.discoversBySignal === "social_activity" && !postTopics(spec).length) refusals.push("the post signal names no topic to search posts for");
  // COMPANY SEARCH NEVER BROADENS SILENTLY. Every REQUIRED industry must narrow the search
  // through a reviewed LinkedIn code (icpDiscoveryConstraints.industryIdsForVertical); one
  // with no code would make the search wider than the request, so the plan is refused, by
  // name. The input is compiled by V2's own compiler, whose refusals (unbounded search, bad
  // size band, too many ids, a concept in the name index) are refusals here.
  if (discover.id === "apify.linkedin_company_search") {
    const cs = companySearchInput(spec, 1);
    if (cs.unmappedIndustries.length) {
      // Suggestions are never filters: restating the industry as a listed label maps it exactly.
      const hint = cs.unmappedIndustries.map((v) => ({ v, s: industrySuggestions(v) })).filter((x) => x.s.length)
        .map((x) => `for "${x.v}" the reviewed LinkedIn industries include ${x.s.map((l) => `"${l}"`).join(", ")}`);
      refusals.push(`company search cannot narrow by industry ${cs.unmappedIndustries.map((v) => `"${v}"`).join(", ")}: no reviewed LinkedIn industry code — searching without it would be broader than the request` +
        (hint.length ? ` (${hint.join("; ")}: restate the industry with one of them)` : ""));
    }
    if (!cs.compiled.ok) refusals.push(`company search input refused: ${cs.compiled.errors.join("; ")}`);
    limitations.push({ code: "fuzzy_source", detail: "company-search rows are CANDIDATES: the LinkedIn industry label and size band are claims; headquarters and size are re-read from each company record" });
  }

  // 3 what can be PROVED (the shared engine decides; this predicts honestly)
  const proves = new Set(chain.flatMap((c) => c.proves));
  const provable: string[] = [];
  // Identity is a fact too: a discovery row's employer can be the wrong company (LeadOcean: 5 of 17 HQs wrong).
  if (proves.has("identity")) provable.push("company identity");
  const need =(label: string, ok: boolean, hard: boolean) => {
    if (ok) provable.push(label);
    else if (hard) limitations.push({ code: "unverifiable_requirement", detail: `${label}: no step of ${strategy} can prove it; leads stay needs_verification on it` });
  };
  if (spec.geography.length) need(`headquarters in ${spec.geography.join(" or ")}`, proves.has("headquarters"), true);
  if (spec.employees) need(`size ${spec.employees.min ?? "?"}–${spec.employees.max ?? "?"} employees`, proves.has("size_band"), true);
  const proven = ctx.twoSourceIndustry && chain.some((c) => c.id === "apify.website_business_model") && chain.some((c) => c.id === "apify.linkedin_company_record") ? requiredSectors(spec) : [];
  if (proven.length) provable.push(`industry ${proven.join(" or ")} (company record and own website together)`);
  if (spec.industry.some((v) => !proven.includes(String(v)))) limitations.push({ code: "unverifiable_requirement", detail: `industry "${spec.industry.join(", ")}": a taxonomy label proves no industry; it narrows discovery only and leads stay needs_verification on it` });
  // S2: an either/or group is ONE requirement, met when ANY member can be proven; its
  // members are judged below as ranking signals, never as hard requirements on their own.
  const inGroup = new Set((spec.signalAlternatives ?? []).flat());
  for (const g of spec.signalAlternatives ?? []) {
    const members = spec.signals.filter((s) => g.includes(s.kind));
    const ok = members.some((s) => s.kind === "hiring" && proves.has("hiring"));
    need(`${g.join(" or ")} signal (any one)`, ok, members.some((s) => s.hard));
  }
  for (const s0 of spec.signals) {
    const s = inGroup.has(s0.kind) ? { ...s0, hard: false } : s0;
    const label = `${s.kind} signal${s.windowDays ? ` (last ${s.windowDays} days)` : ""}`;
    if (s.kind === "hiring") {
      need(label, proves.has("hiring"), s.hard);
      if (!proves.has("hiring") && !s.hard) limitations.push({ code: "signal_not_discoverable", detail: `the request is defined by a ${label}; ${strategy} neither discovers by it nor proves it, so it can only rank — candidates will mostly lack it` });
    }
    else if (s.kind === "funding") {
      need(label, false, s.hard);
      limitations.push({ code: "capability_not_approved", detail: DISCOVERY_CAPABILITIES["apify.funding_corroboration"].note });
      if (chain.some((c) => c.claims.includes("funding"))) limitations.push({ code: "unverified_claim", detail: "LeadOcean company_funding is a claim (a year alone is not a date; public-company securities included) — ranking only" });
    } else if (s.kind === "social_activity") {
      need(label, false, s.hard); // no evidence dimension proves a post signal: it ranks
      const ps = DISCOVERY_CAPABILITIES["apify.linkedin_post_search"];
      if (discover.id !== ps.id) limitations.push({ code: ps.status === "available" ? "signal_not_discoverable" : "capability_not_approved", detail: ps.status === "available"
        ? `the request is defined by a ${label}; ${strategy} does not discover by it, so it can only rank`
        : `post-topic discovery: ${ps.note}; posts can only be read per company after discovery (ranking)` });
    } else need(label, false, s.hard);
  }
  if (spec.otherHard.length) limitations.push({ code: "unverifiable_requirement", detail: `not modelled by the planner, decided by the shared engine only: ${spec.otherHard.join("; ")}` });
  if (chain.some((c) => c.provider === "leadocean") && !verifies.length) {
    limitations.push({ code: "unverified_claim", detail: "LeadOcean HQ, size and funding are claims; with no Apify company record every lead stays needs_verification" });
  }
  if (discover.id === "apify.linkedin_job_search") limitations.push({ code: "fuzzy_source", detail: "job-search titles are fuzzy: each posting must match the requested role and window before it counts" });

  // A hard requirement no step proves means nothing bought can become eligible.
  // MRLE PHASE 0 — A REQUIRED REQUIREMENT NO STEP CAN CHECK BLOCKS NORMAL EXECUTION. The
  // decision is made over the compiled criteria the eligibility engine itself reads (never
  // the sentence), by dimension and capability: every REQUIRED criterion needs a step that
  // proves its dimension. Industry and business model are no longer exempt (audit RC1: a
  // REQUIRED B2B was a "limitation" on a `ready` plan that could only end `pending`).
  // `allowReviewOnly` is the user's explicit, hash-bound decision to buy candidates anyway;
  // those leads stay `needs verification` on the unchecked requirement.
  const provesBy = new Map<ProofDimension, string[]>();
  const site = chain.find((c) => c.id === "apify.website_business_model"), record = chain.find((c) => c.id === "apify.linkedin_company_record");
  const sectors = ctx.twoSourceIndustry && site && record ? requiredSectors(spec) : [];
  for (const c of chain) for (const d of c.proves) if (d !== "business_model" || ctx.businessModelGrounding === true) provesBy.set(d as ProofDimension, [...(provesBy.get(d as ProofDimension) ?? []), c.id]);
  const requirementRoutes = resolveRequirementRoutes(spec.requirements.criteria, provesBy, sectors.length ? { industries: sectors, by: [record!.id, site!.id] } : null);
  const unchecked = uncheckedRequired(requirementRoutes);
  if (unchecked.length && !ctx.user?.allowReviewOnly) {
    refusals.push(`no lead could become qualified: ${oncePerLabel(unchecked).map((r) => `"${r.label}" (${r.explanation.replace(/^required, but /, "")})`).join("; ")} — run it as review-only, change the requirement, or cancel`);
  }

  // THE SAFE AUTOMATIC ORDER IS COMPANY FIRST, FOR EVERY REQUEST. A people search buys contacts at
  // companies nobody has checked (Brain TEST: 10 LeadOcean contacts bought on 2026-12-04, 0 qualified).
  // Agentory never picks that order by itself; the user still can, and the plan says what it risks.
  if (!identified.length && discover.role === "discover_people") {
    if (ctx.user?.strategy === strategy) {
      limitations.push({ code: "unverified_claim", detail: "contacts are bought before their companies are checked: some will belong to companies that do not fit" });
    } else {
      refusals.push(`${strategy} ${CONTACTS_FIRST}; Agentory does not choose that automatically (choose it yourself to accept that, or use a company-first search)`);
    }
  }

  // 4 forbidden broadening: a required filter the discovery step cannot apply
  if (spec.forbidBroadening.includes("geography") && spec.geography.length && !discover.filters.includes("geography") && !proves.has("headquarters")) {
    refusals.push("geography may not be broadened and no step filters or proves it");
  }

  // 5 cost: size the chain for the request, then shrink discovery until the
  // worst case fits both ceilings (stated as budget_limited), or refuse if not even one fits.
  const peoplePer = Math.max(1, Math.min(3, ctx.peoplePerCompany ?? 1));
  const sized = (cap: number) => {
    const out: StrategyStep[] = [];
    let companies = 0;
    for (const c of chain) {
      const remaining = ctx.providers[c.provider]?.remaining ?? Infinity;
      const lo = c.cost.unit === "leadocean_record";
      // LeadOcean steps are bounded by records; Apify steps by the pipeline's 100-item cap.
      const itemCap = lo ? Math.min(ctx.budget.maxLeadoceanRecords, remaining, 150) : 100;
      const price = (items: number) => ({ leadoceanRecords: lo ? items * (c.cost as { perRow: number }).perRow : 0, apifyUsd: lo ? 0 : usd(c, items) });
      if (c.role === "discover_people") {
        const max = Math.max(0, Math.min(cap, itemCap));
        // After a company-discovery step (the concurrent strategy) its employers ADD to the
        // companies to verify; first in a chain (every other strategy) they are all of them.
        companies = out.some((x) => x.role === "discover_companies") ? companies + max : max;
        out.push({ capability: c.id, provider: c.provider, role: c.role, maxItems: max, estimate: price(max), why: "people and employers matching roles, geography, size and industry labels (narrowing only)" });
      } else if (c.id === "apify.company_lookup") {
        // One search per named company, up to LOOKUP_RESULTS_PER_NAME candidates each; at most one
        // company per name survives (namedCompanyLookup.ts), so the later steps are sized for them.
        const looked = lookupTargets(spec);
        const max = Math.max(1, lookupItems(looked));
        companies = looked.length;
        out.push({ capability: c.id, provider: c.provider, role: c.role, maxItems: max, estimate: { leadoceanRecords: 0, apifyUsd: usd(c, max) },
          why: `find ${looked.map((t) => `"${t.name}"`).join(", ")} by name (up to ${LOOKUP_RESULTS_PER_NAME} candidate records each); only a record with the same name counts, and two companies of one name are ambiguous — neither is chosen` +
            (looked.some((t) => t.domain) ? `; ${looked.filter((t) => t.domain).map((t) => `"${t.name}" must also have the website ${t.domain}`).join(", ")}` : ""),
          ...(c.actorKey ? { actor: c.actorKey } : {}), input: namedLookupInput(looked) as unknown as Record<string, unknown> });
      } else if (c.role === "discover_companies") {
        // A company-search row IS a company; a job-search row is one posting (≈2 per employer).
        const rowsPer = c.id === "apify.linkedin_company_search" ? 1 : JOB_ROWS_PER_COMPANY;
        const max = Math.max(1, Math.min(100, cap * rowsPer));
        companies = Math.ceil(max / rowsPer);
        const cs0 = c.id === "apify.linkedin_company_search" ? companySearchInput(spec, max) : null;
        const cs = cs0 && ctx.walkSlice && ctx.walkSlice.key !== "all"
          ? { ...cs0, input: sliceInput(cs0.input, ctx.walkSlice), compiled: compileHarvestCompanySearchInput(sliceInput(cs0.input, ctx.walkSlice)) } : cs0;
        const why = cs
          ? `company candidates by LinkedIn filters ${JSON.stringify({ locations: cs.input.locations ?? [], industryIds: cs.input.industryIds ?? [], companySize: cs.input.companySize ?? [] })} (short mode; claims, re-checked by the record)`
          : c.discoversBySignal === "social_activity"
          ? `companies posting about ${postTopics(spec).join(" / ") || "the topic"}${defining?.windowDays ? ` in the last ${defining.windowDays} days` : ""} (company-page authors only)`
          : `employers with an open ${hiringTitles(spec).join(" / ") || "role"} posting${hiring?.windowDays ? ` in the last ${hiring.windowDays} days` : ""}${discoveryJobTitles(spec).length > hiringTitles(spec).length ? ` (search also uses "${discoveryJobTitles(spec)[0]}" for the stated smaller-company preference; search bias only)` : ""}`;
        const input = cs ? cs.input as unknown as Record<string, unknown>
          : c.id === "apify.linkedin_job_search" ? jobDiscoveryInput(spec, discoveryJobTitles(spec), max, hiringFunctions(spec)) : undefined;
        out.push({ capability: c.id, provider: c.provider, role: c.role, maxItems: max, estimate: price(max), why, ...(c.actorKey ? { actor: c.actorKey } : {}), ...(input ? { input } : {}) });
      } else if (c.role === "people_at_companies") {
        const max = Math.max(0, Math.min(companies * peoplePer, itemCap));
        out.push({ capability: c.id, provider: c.provider, role: c.role, maxItems: max, estimate: price(max), why: `${spec.roles.join(" / ") || "decision-makers"} at the discovered companies, by ${lo ? "exact domain" : "LinkedIn company page"}` });
      } else if (c.role === "verify_company" && c.id === "apify.website_business_model") {
        // Only companies that pass every other check are read, as many as the request still needs.
        // BOUNDED WEBSITE BATCHES: ≤100 pages (33 companies) per run; every run is priced and approved.
        const max = Math.max(1, Math.min(companies, Math.ceil(n * 1.5)));
        const runs = websiteRunsFor(max);
        out.push({ capability: c.id, provider: c.provider, role: c.role, maxItems: max * WEBSITE_PAGES_PER_COMPANY, estimate: { leadoceanRecords: 0, apifyUsd: r6(runs * usd(c, max)) },
          why: `${proven.length ? (spec.requirements.criteria.some((c) => c.kind === "hard" && proofNeeded(c as never).includes("business_model")) ? "the industry and the business model" : "the industry") : "the business model"}, from ≤3 of each company's own pages, for up to ${max} companies that pass every other check (${runs} run${runs === 1 ? "" : "s"} of ≤100 pages)` });
      } else if (c.role === "verify_company") {
        const max = Math.max(0, Math.min(100, companies - (ctx.cachedCompanyRecords ?? 0)));
        out.push({ capability: c.id, provider: c.provider, role: c.role, maxItems: Math.max(1, max), estimate: { leadoceanRecords: 0, apifyUsd: max ? usd(c, max) : 0 }, why: "identity, HQ-flagged location and declared size band for each discovered company (one batched run)" });
      }
    }
    const est = { leadoceanRecords: out.reduce((a, x) => a + x.estimate.leadoceanRecords, 0), apifyUsd: r6(out.reduce((a, x) => a + x.estimate.apifyUsd, 0)) };
    return { steps: out, estimate: est, fits: est.apifyUsd <= ctx.budget.maxApifyUsd + 1e-9 && est.leadoceanRecords <= ctx.budget.maxLeadoceanRecords };
  };
  const wanted = n * OVERFETCH;
  let size = wanted;
  let plan = sized(size);
  while (!plan.fits && size > 1) { size = Math.max(1, Math.floor(size * 0.9)); plan = sized(size); }
  const { steps, estimate } = plan;
  if (!plan.fits) refusals.push(`not even one company fits the ceilings ($${ctx.budget.maxApifyUsd} Apify, ${ctx.budget.maxLeadoceanRecords} LeadOcean records): worst case $${estimate.apifyUsd}, ${estimate.leadoceanRecords} records`);
  if (steps.some((s) => (s.role === "discover_people" || s.role === "people_at_companies") && s.maxItems < 1)) refusals.push("LeadOcean budget or allowance too small for one record");
  const discovered = steps[0]?.capability === "apify.company_lookup" ? lookupTargets(spec).length
    : steps[0]?.role === "discover_companies" ? Math.ceil(steps[0].maxItems / JOB_ROWS_PER_COMPANY) : steps[0]?.maxItems ?? 0;
  if (plan.fits && discovered < wanted && discovered < n) {
    limitations.push({ code: "budget_limited", detail: `the ceilings allow discovering about ${discovered} companies for ${n} requested; fewer leads may result` });
  } else if (plan.fits && size < wanted) {
    limitations.push({ code: "budget_limited", detail: `discovery overfetch reduced to ${discovered} candidates for ${n} requested to fit the ceilings` });
  }

  // 6 score (feasible candidates only are compared)
  let score = provable.length * 10;
  if (defining && discover.discoversBySignal === defining.kind) { score += 25; rationale.push(`discovers BY the requested ${defining.kind} signal (dated), so every candidate already carries it`); }
  if (defining && discover.discoversBySignal !== defining.kind) { score -= 15; rationale.push(`discovers without the ${defining.kind} signal: most candidates will not carry it`); }
  if (!defining && discover.role === "discover_people") { score += 10; rationale.push("structured people search matches roles, geography and size directly"); }
  if (verifies.length) rationale.push("Apify company record proves identity, HQ and size for the shared engine");
  score -= estimate.apifyUsd * 20 + estimate.leadoceanRecords * 0.05;
  score -= limitations.filter((l) => l.code === "unverifiable_requirement" || l.code === "unverified_claim").length * 3;

  return { strategy, feasible: refusals.length === 0, refusals, steps, limitations, estimate, provable, requirementRoutes, score: Math.round(score * 100) / 100, rationale };
}

// ── GPT advice (optional, validated) ────────────────────────────────────────

export const STRATEGY_ADVISOR_SYSTEM_PROMPT = [
  "You choose how Agentory discovers leads for one request.",
  "You are given the request, what it requires, and the discovery strategies that are ALREADY permitted, each with what it can prove, its limitations and its relative cost.",
  "Pick exactly one of the permitted strategy ids. You cannot add a strategy, a provider, an actor, a price or a budget.",
  "Prefer the strategy that discovers by the signal the request is defined by, proves the most hard requirements, and costs least.",
  'Answer JSON only: {"strategy": "<one permitted id>", "rationale": "<one sentence>"}.',
].join("\n");

/** Ask the model to pick among the feasible strategies. Never throws; a failure is no advice. */
export async function adviseStrategy(spec: DiscoverySpec, candidates: readonly StrategyCandidate[], generate: GenerateJsonFn | null, workspaceId?: string): Promise<{ proposed: DiscoveryStrategyId | null; rationale: string; model: string | null; error: string | null }> {
  const permitted = candidates.filter((c) => c.feasible);
  if (!generate || permitted.length === 0) return { proposed: null, rationale: "", model: null, error: generate ? "no permitted strategy" : null };
  const payload = {
    request: spec.query,
    requires: { people: spec.wantsPeople, roles: spec.roles, geography: spec.geography, employees: spec.employees, industry: spec.industry, signals: spec.signals.map((s) => ({ kind: s.kind, hard: s.hard, windowDays: s.windowDays })) },
    permitted: permitted.map((c) => ({ id: c.strategy, proves: c.provable, limitations: c.limitations.map((l) => l.detail), relativeCost: Math.round((c.estimate.apifyUsd * 100 + c.estimate.leadoceanRecords) * 10) / 10 })),
  };
  try {
    const res = await generate({ taskType: "orchestration_plan", jsonMode: true, temperature: 0, maxTokens: 300, systemPrompt: STRATEGY_ADVISOR_SYSTEM_PROMPT, functionName: "lead-pipeline-strategy", workspaceId, messages: [{ role: "user", content: JSON.stringify(payload) }] } as never);
    if (!res.ok) return { proposed: null, rationale: "", model: res.model ?? null, error: res.error ?? "model call failed" };
    const j = (res.json ?? (() => { try { return JSON.parse(res.content); } catch { return null; } })()) as { strategy?: unknown; rationale?: unknown } | null;
    const proposed = j && isStrategy(j.strategy) ? j.strategy : null;
    return { proposed, rationale: typeof j?.rationale === "string" ? j.rationale.slice(0, 400) : "", model: res.model ?? null, error: proposed ? null : `unrecognised strategy ${JSON.stringify(j?.strategy ?? null)}` };
  } catch (e) {
    return { proposed: null, rationale: "", model: null, error: `model call threw: ${(e as Error)?.message ?? e}` };
  }
}

// ── The planner ─────────────────────────────────────────────────────────────

/**
 * Judge every strategy deterministically, then pick: the user's stated strategy
 * (if feasible — otherwise the plan is BLOCKED with the reason, never switched),
 * else the model's advice (if feasible), else the best-scoring feasible one.
 */
/**
 * What the plan MEANS: the request, every requirement as the shared engine will judge it
 * (kind, dimension, value, scope, window, alternatives, status), the signals and the
 * size preference. Display text is excluded. Pure.
 */
export function planSemantics(spec: DiscoverySpec) {
  const sorted = (xs: readonly string[]) => [...xs].map((x) => x.toLowerCase()).sort();
  return {
    v: MISSION_SEMANTICS_VERSION,
    request: { q: spec.query, n: spec.requestedCount, people: spec.wantsPeople },
    requirements: semanticCriteria(spec.requirements.criteria),
    signals: spec.signals.map((x) => ({ kind: x.kind, hard: x.hard, windowDays: x.windowDays, roleTerms: sorted(x.roleTerms), roleFamilies: sorted(x.roleFamilies), topics: sorted(x.topics) }))
      .sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b))),
    preferredEmployees: spec.preferredEmployees ?? null,
    roles: sorted(spec.roles),
    forbidBroadening: sorted(spec.forbidBroadening),
  };
}

export function planStrategy(spec: DiscoverySpec, ctx: StrategyContext, advice?: { proposed: DiscoveryStrategyId | null; rationale: string; model: string | null; error: string | null } | null): StrategyPlan {
  const candidates = DISCOVERY_STRATEGIES.map((s) => judge(s, spec, ctx));
  const feasible = candidates.filter((c) => c.feasible && !USER_SELECTED_ONLY.has(c.strategy)).sort((a, b) => b.score - a.score || DISCOVERY_STRATEGIES.indexOf(a.strategy) - DISCOVERY_STRATEGIES.indexOf(b.strategy));
  let chosen: StrategyCandidate | null = null;
  let selectedBy: StrategyPlan["selectedBy"] = null;
  let blockedReason: string | null = null;
  let modelAdvice: ModelAdvice | null = null;

  const forced = ctx.user?.strategy;
  if (forced) {
    const c = candidates.find((x) => x.strategy === forced)!;
    if (c.feasible) { chosen = c; selectedBy = "user"; }
    else blockedReason = `the requested strategy ${forced} cannot run: ${c.refusals.join("; ")}`;
  } else {
    if (advice) {
      const c = advice.proposed ? candidates.find((x) => x.strategy === advice.proposed) : null;
      const accepted = !!c?.feasible && !USER_SELECTED_ONLY.has(c!.strategy);
      modelAdvice = {
        proposed: advice.proposed, rationale: advice.rationale, accepted, model: advice.model,
        reason: accepted ? "the proposed strategy passed every deterministic check"
          : advice.error ? `no usable advice: ${advice.error}`
          : `rejected: ${c?.refusals.join("; ") ?? "unknown strategy"}`,
      };
      if (accepted) { chosen = c!; selectedBy = "model"; }
    }
    if (!chosen && feasible.length) { chosen = feasible[0]; selectedBy = "deterministic"; }
    if (!chosen) blockedReason = `no strategy can satisfy the request: ${candidates.map((c) => `${c.strategy} — ${c.refusals[0]}`).join(" | ")}`;
  }

  const rationale = chosen ? [
    ...(selectedBy === "user" ? ["the request named this strategy and it passed every check"] : []),
    ...(selectedBy === "model" ? [`model: ${modelAdvice!.rationale || "(no rationale)"}`] : []),
    ...chosen.rationale,
    ...candidates.filter((c) => c !== chosen).map((c) => c.feasible ? `${c.strategy}: feasible, scored ${c.score} vs ${chosen!.score}` : `${c.strategy}: ${c.refusals[0]}`),
  ] : [];
  const meaning = planSemantics(spec);
  const semanticsFingerprint = sha256Hex(canonicalJson(meaning));
  const body = {
    v: STRATEGY_PLANNER_VERSION, workspace: ctx.binding?.workspaceId ?? null, contract: ctx.binding?.contractVersion ?? null,
    meaning, strategy: chosen?.strategy ?? null,
    // Actor and EXACT input are bound (V5 Phase B): a different input at run time is a different hash.
    steps: (chosen?.steps ?? []).map((x) => ({ capability: x.capability, provider: x.provider, role: x.role, maxItems: x.maxItems, estimate: x.estimate,
      ...(x.actor ? { actor: x.actor } : {}), ...(x.input ? { input: x.input } : {}),
      // ...and the reviewed BUILD of every Apify step's Actor (V5 Phase C, actorBuilds.ts): a new
      // reviewed build is a new plan, so an approval never covers an unreviewed Actor version.
      ...(buildOf(x.capability) ? { build: buildOf(x.capability) } : {}) })),
    limitations: (chosen?.limitations ?? []).map((l) => ({ code: l.code, detail: l.detail })), estimate: chosen?.estimate ?? null,
    routes: (chosen?.requirementRoutes ?? []).map((r) => ({ id: r.criterionId, route: r.route, by: [...r.checkedBy].sort() })),
    ceilings: { maxLeadoceanRecords: ctx.budget.maxLeadoceanRecords, maxApifyUsd: ctx.budget.maxApifyUsd },
    user: { strategy: ctx.user?.strategy ?? null, excludeProviders: [...(ctx.user?.excludeProviders ?? [])].sort(), allowReviewOnly: ctx.user?.allowReviewOnly === true,
      // Only when granted, so every plan without it keeps its hash.
      ...(ctx.user?.acceptLikely === true ? { acceptLikely: true } : {}) },
    // FLEXIBLE DISCOVERY: the mode, what it relaxed and GPT's related industries are part of
    // what is approved. Absent in strict mode, so every strict plan keeps its hash.
    ...(spec.flexible ? { flexible: { v: spec.flexible.version, relaxed: spec.flexible.relaxed.map((r) => r.criterionId).sort(), related: spec.flexible.industries.related } } : {}),
    // SIGNAL HANDOFF: the canonical signal and its fixture status are part of what is approved.
    ...(ctx.binding?.signal ? { signal: { id: ctx.binding.signal.id, fixture: ctx.binding.signal.fixture } } : {}),
    // SCALABLE DISCOVERY: which slice of the search is approved (absent for the whole search: same hash as before).
    ...(ctx.walkSlice && ctx.walkSlice.key !== "all" ? { walkSlice: ctx.walkSlice.key } : {}),
  };
  return {
    version: STRATEGY_PLANNER_VERSION,
    status: chosen ? "ready" : "blocked",
    blockedReason,
    strategy: chosen?.strategy ?? null,
    selectedBy: chosen ? selectedBy : null,
    rationale,
    steps: chosen?.steps ?? [],
    limitations: chosen?.limitations ?? [],
    estimate: chosen?.estimate ?? { leadoceanRecords: 0, apifyUsd: 0 },
    candidates,
    modelAdvice,
    requirementRoutes: chosen?.requirementRoutes ?? [],
    questions: chosen ? [] : questionsFor(candidates),
    planHash: sha256Hex(canonicalJson(body)),
    binding: { version: STRATEGY_PLANNER_VERSION, semanticsFingerprint, workspace: body.workspace, contract: body.contract, ceilings: body.ceilings },
  };
}

/**
 * The questions a blocked plan asks: the REQUIRED requirements that NO otherwise-runnable
 * strategy can check. A strategy refused for another reason (provider disabled, budget)
 * does not turn into a requirement question.
 */
function questionsFor(candidates: readonly StrategyCandidate[]): string[] {
  // Refused only for its order: runnable the moment the user chooses it, so it still has a question to ask.
  const contactsFirst = (r: string) => r.includes(CONTACTS_FIRST);
  const own = candidates.filter((c) => c.refusals.length > 0 && c.refusals.every(contactsFirst));
  if (own.length) {
    return [`No company-first search is available for this request. ${own.map((c) => c.strategy).join(" or ")} could run, but it buys contacts before their companies are checked, so some will not fit. Choose it yourself to accept that, or add a hiring signal or a company's website so companies are checked first?`];
  }
  const viable = candidates.filter((c) => c.refusals.some((r) => r.startsWith("no lead could become qualified")) && c.refusals.every((r) => r.startsWith("no lead could become qualified") || contactsFirst(r)));
  if (!viable.length) return [];
  const ids = new Set(uncheckedRequired(viable[0].requirementRoutes).map((r) => r.criterionId));
  for (const c of viable.slice(1)) for (const id of [...ids]) if (!uncheckedRequired(c.requirementRoutes).some((r) => r.criterionId === id)) ids.delete(id);
  return oncePerLabel(viable[0].requirementRoutes.filter((r) => ids.has(r.criterionId))).map(uncheckedQuestion);
}

// ── Bridges to the existing pipeline ────────────────────────────────────────

/** An ICP for ranking and LeadOcean narrowing, from the spec. Narrowing never qualifies. */
export function icpFromSpec(spec: DiscoverySpec): IcpConfig {
  const industry = spec.industry.filter((v) => translate("leadocean", "people_search", { criterionId: "x", key: "industry", values: [v], label: v, representable: true }).ok);
  const icp = configureIcp(ICP_A, {
    label: spec.query.slice(0, 120), query: spec.query, requestedCount: spec.requestedCount,
    employees: { min: spec.employees?.min ?? 1, max: spec.employees?.max ?? 1_000_000 },
    roleTitles: spec.roles.length ? spec.roles : ["Founder", "Co-Founder", "CEO", "Owner"],
    // Decision-maker bands either way: a company request still needs someone to review for outreach.
    leadocean: { industry, seniority: spec.roles.length ? ["owner", "founder", "c_suite", "vp", "head", "partner"] : ["owner", "founder", "c_suite"], excludeTitle: NON_DECISION_TITLES, personCountry: undefined },
    relevance: { positive: spec.industry.map((x) => x.toLowerCase()), negative: [], industryLabels: industry },
  });
  return { ...icp, id: `spec:${stableHash({ q: spec.query, c: spec.requirements.criteria.map((c) => c.id) })}` };
}

/**
 * The requirements a LeadOcean search is planned on: the compiler's requirements
 * minus what LeadOcean cannot filter exactly (signals; an industry word with no
 * exact label). Those are NOT dropped from qualification — `criteria` is the
 * shared engine's input and is passed untouched — they just do not narrow the
 * search. Every one of them is already a limitation on the plan.
 */
export function leadoceanDiscoveryRequirements(spec: DiscoverySpec): DiscoveryRequirements {
  const r = spec.requirements;
  const hard = r.hard.filter((h) => {
    if (h.key === "signal" || h.key === "unmappable") return false;
    if (h.key === "industry") return translate("leadocean", "people_search", h).ok;
    return true;
  });
  return { ...r, targetEntity: "person", hard };
}
