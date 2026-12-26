// SIGNALS RECOVERY · MONITORING PLANS — what would be watched, before anything is.
//
// A request to monitor (a named company, or an ICP described in words) becomes a DRAFT plan:
//   target            a named company (identity from the resolver binding) or the Company Brain
//                     targeting (radarTargeting) narrowed by what the request said
//   signal categories canonical LISA types, from the request's events, else the Brain's own
//                     declared buying signals
//   sources           which kind of evidence each category needs, and whether that source is
//                     configured RIGHT NOW (never assumed)
//   frequency         once / daily / weekly (as asked; default once)
//   estimated usage   searches and credits per scan, from the real price table and scan cap
//   constraints       approval required, zero provider calls before approval, exclusions honoured
//
// A plan never runs anything. Approval and activation happen in the database
// (monitoring_plan_decide), by an owner/admin/editor. PURE: no database, no network.
import type { RequestPart, RequestV1 } from "./requestV1.ts";
import type { RadarTargeting } from "./radarScanPlanner.ts";
import { priceFor } from "./creditPricing.ts";
import { MAX_SEARCHES_PER_SCAN } from "./signalScanBudget.ts";
import { looksLikeCompanyIdentity, planTargetProblem, termsOverlap, uniqueTerms } from "./monitorTargetGuard.ts";
import { windowFromRequest } from "./lisa/window.ts";
import { planQueries } from "./lisa/collectors.ts";
import type { WatchSubject } from "./lisa/types.ts";
import type { CompanyBrainContext } from "./companyBrainCompiler.ts";
import { deterministicResearchPlan, goalScopeFor, researchContextFromBrain, triggerCategory, type ResearchPlanV1 } from "./lisa/researchPlan.ts";
import type { GoalInput } from "./brainStrategy/goalModel.ts";
import { placesIn } from "./brainStrategy/concepts.ts";
import { mergeConstraints } from "./workforce/normalizeParts.ts";
import { categoriesFrom, decideCategories, exclusionKind, facilityClassFor, mergeInstructions, PLAN_INSTRUCTIONS_VERSION, readMonitoringInstructions, SIGNAL_CATEGORIES, type CategoryDecision, type SignalCategory } from "./monitoringInstructions.ts";
export { looksLikeCompanyIdentity, planTargetProblem, termsOverlap };
export { categoriesFrom, SIGNAL_CATEGORIES, type SignalCategory };

export const MONITORING_PLAN_VERSION = "monitoring-plan-v1" as const;

/** What evidence a category needs, and which configured source can supply it. */
export interface PlanSource { category: SignalCategory; source: string; ready: boolean; why: string }

/**
 * The stored form of a plan source (`monitoring_plans.sources` is `text[]`): "category:source", plus
 * " [not available: why]" when the source cannot run. Before 2026-12-18 the stored text dropped
 * readiness, so a saved plan could not show that, e.g., job postings had no provider while the chat
 * rendering said so. The executor does not read this column; the Signals page and diagnostics do.
 */
export function storedSource(x: PlanSource): string {
  return `${x.category}:${x.source}${x.ready ? "" : ` [not available: ${x.why}]`}`;
}
export interface ProviderReadiness {
  /** LISA's evidence pipeline (web/news search + independent verification). */
  lisa: boolean;
  /** Job-posting collection (the shared capability engine). */
  jobs: boolean;
  /** Fixture replay only (Brain TEST / local): sources are simulated, never real evidence. */
  fixture_mode: boolean;
  /** V2.2: bounded original-source reading is enabled (LISA_SOURCE_READING_ENABLED). Absent = off. */
  source_reading?: boolean;
}
export function sourcesFor(categories: readonly SignalCategory[], r: ProviderReadiness): PlanSource[] {
  const news = (category: SignalCategory, source: string): PlanSource => ({ category, source, ready: r.lisa,
    why: r.lisa ? (r.fixture_mode ? "fixture replay only — not real market evidence" : "configured") : "LISA's evidence provider is not configured on this project" });
  return categories.flatMap((category): PlanSource[] => {
    if (category === "hiring") {
      // Two different sources, never conflated (2026-12-16): hiring ANNOUNCEMENTS in news and press,
      // which LISA's searches collect (and which the estimate counts), and dedicated JOB POSTINGS,
      // which need their own provider.
      return [
        news(category, "Hiring announcements in news, press and company pages (LISA)"),
        { category, source: "Job postings (dedicated job-posting provider)", ready: r.jobs,
          why: r.jobs ? "configured" : "no job-posting provider is configured on this project" },
      ];
    }
    // Not "independently verified": each signal is labelled by what its sources actually are — a
    // company's own announcement is never presented as independent corroboration.
    return [news(category, "News, press and company pages (LISA; each signal states whether it is company-announced or independently corroborated)")];
  });
}

export interface MonitoringPlanDraft {
  version: typeof MONITORING_PLAN_VERSION;
  kind: "company" | "icp";
  title: string;
  target: { label: string; identifier: string } | (Partial<RadarTargeting> & { label: string; industry_basis?: "request" | "request_text" | "company_brain" | "none" });
  signal_categories: SignalCategory[];
  sources: PlanSource[];
  frequency: "once" | "daily" | "weekly";
  estimated_usage: { scans_per_week: number; max_searches_per_scan: number; credits_per_search: number;
    max_credits_per_scan: number; max_credits_per_week: number; note: string; fixture_mode?: boolean;
    /** V2.2: the four units, kept apart. Platform credits are what the workspace is charged. */
    max_source_reads_per_scan?: number; platform_credits_per_source_read?: number;
    max_firecrawl_credits_per_scan?: number; max_provider_usd_per_scan?: number; max_model_usd_per_scan?: number };
  /** V2.2: what the request scoped (absent on plans drafted before V2.2 — they run as before). */
  scope?: {
    window_days: number | null; facility_types: string[] | null;
    /** Job roles the user asked to watch hiring for, verbatim ("operations managers"). */
    roles?: string[];
    /** The user's explicit limits (monitoringInstructions.ts). Absent on older plans. */
    excluded_categories?: SignalCategory[]; excluded_facility_types?: string[];
    mixed_use_requires_manufacturing?: boolean; max_searches?: number | null; max_source_reads?: number | null;
    /** Categories considered and not watched, and why (shown, never silent). */
    left_out?: CategoryDecision["left_out"];
    /** Round 2 (PLAN_INSTRUCTIONS_VERSION). Absent = drafted before it; run_plan refuses such a draft. */
    instructions_version?: string;
    /** The categories the user asked for ("asked"), the Brain's signals ("brain"), or the default. */
    category_basis?: CategoryDecision["basis"];
    /** Mixed-use sites: "manufacturing_confirmed" = eligible only when the source states production there. */
    mixed_use_policy?: "manufacturing_confirmed" | "any";
    /** Non-category exclusions (geography, company, other) in the user's words. */
    other_exclusions?: Array<{ kind: string; value: string }>;
    max_results?: number | null;
    /** Conditions the user attached, verbatim. */
    conditions?: string[];
    /** lisa-research-1: the research plan drafted from the Company Brain; the run searches exactly these queries. */
    research?: ResearchPlanV1;
  };
  constraints: { requires_approval: true; provider_calls_before_approval: 0; respects_exclusions: string[];
    /** The request's own exclusions in the user's words (categories, kinds of site). Industry exclusions stay in respects_exclusions. */
    request_exclusions?: string[];
    evidence_requirements: string[];
    /** Where evidence_requirements came from: the request (plus the baseline), the Company Brain, or the baseline. */
    evidence_basis?: "request" | "company_brain" | "baseline";
    execution: string };
}

/** V2.2 per-scan source-reading bounds (the run enforces them; see lisa/costModel.ts). */
export const SOURCE_READS_PER_SCAN = 6;
/** Every signal needs these, whatever else is asked. */
const BASELINE_EVIDENCE = ["source_url", "event_date"];
export const MODEL_USD_PER_SCAN = 0.03;
/** Firecrawl search with news + web sources at 5 results: 2 credits per source (lisa/costModel.ts). */
const FIRECRAWL_CREDITS_PER_SEARCH = 4;
const FIRECRAWL_USD_PER_CREDIT = 0.005;

/** Facility classes the request is about ("manufacturing expansion" → plant). Null = not said. */
export function facilityTypesFrom(text: string): string[] | null {
  const out: string[] = [];
  if (/\b(manufactur\w*|factor(y|ies)|plants?|production)\b/i.test(text)) out.push("plant");
  if (/\b(distribution (cent(er|re)s?|hubs?)|warehous\w*|fulfil?ment|logistics (hubs?|cent(er|re)s?))\b/i.test(text)) out.push("distribution_center");
  return out.length ? out : null;
}

/** Words that name people in general, not a role. */
const GENERIC_ROLE = /^(the |relevant |key )?(decision[- ]?makers?|people|persons?|staff|workers?|employees?|roles?|jobs?|positions?)$/i;
/** The job roles the request itself names: role filters and the requirements' role terms (the user's words). */
export function requestedRoles(part: RequestPart): string[] {
  const out: string[] = [];
  for (const f of part.subject.filters ?? []) if (f.field === "role" && f.op !== "not") out.push(...(Array.isArray(f.value) ? f.value : [f.value]).map((x) => String(x ?? "")));
  for (const r of part.requirements ?? []) out.push(...(r.qualifier?.role_terms ?? []).map(String));
  const seen = new Set<string>();
  return out.map((x) => x.trim()).filter((x) => x && !GENERIC_ROLE.test(x) && !seen.has(x.toLowerCase()) && (seen.add(x.toLowerCase()), true));
}

export type PlanRefusal = "not_a_monitor_request" | "no_target" | "target_excluded" | "unresolved_company" | "nothing_to_watch";

// ── TARGET vs EXCLUSION: structurally separate (Brain TEST acceptance, 2026-11-29) ─────────────
// "…US manufacturing and distribution companies… Follow our Company Brain qualification rules and
// exclusions" produced "Watch Consumer retail": the Brain's EXCLUDED industry became the plan's
// named-company TARGET, because the monitor reader took the request's first reference — whatever
// it was — as a company, and stored its raw text as the identifier. Now:
//   • a named-company plan needs a real company identity (a domain or a LinkedIn company URL from
//     the resolver, or typed by the user) that is not an industry term;
//   • industries in the request are ICP targeting (positive filters) or exclusions ("not" filters,
//     the Brain's disqualifiers, approved memory) — never a company;
//   • a plan whose target overlaps its own exclusions is refused (and the database refuses to
//     approve or activate one: migration 20261129120000).
/** Positive and negative targeting stated in the request itself (filters and references). */
/** Word stems, so "manufacturers" names "Manufacturing" and "contractors" names "Contracting". */
const stem = (w: string) => w.toLowerCase().replace(/(?:ing|ers|er|ors|or|ions|ion|es|s)$/, "");
const stems = (t: string) => String(t ?? "").toLowerCase().normalize("NFKD").split(/[^a-z0-9]+/).filter((w) => w.length >= 3).map(stem);
/**
 * Words that describe a kind of SITE, not an industry: "distribution-only", "warehouse sites",
 * "distribution centers". They qualify the facility scope (applied separately), so they never select an
 * industry — whether or not the sentence around them was read as an exclusion.
 */
const SITE_QUALIFIER = /\b([a-z&]+)(?:[\s-]+only\b|\s+(?:sites?|centers?|centres?|hubs?|depots?|facilit(?:y|ies)|locations?|buildings?))/gi;
const withoutSiteQualifiers = (t: string) => t.replace(SITE_QUALIFIER, (m, w: string) => facilityClassFor(w) ? " " : m);
/** Does `text` name every word of the industry `term` (by stem)? */
function namesTerm(text: string, term: string): boolean {
  const have = new Set(stems(text)), need = stems(term);
  return need.length > 0 && need.every((w) => w.length >= 4 && have.has(w));
}
/**
 * EXPLICIT SCOPE BEATS BRAIN DEFAULTS (R3, 2026-12-19). Hosted L1 ("Find US manufacturing expansion
 * announcements …") was read with "manufacturing" inside the event phrase and no industry filter, so the
 * plan took ALL of the Company Brain's industries (Manufacturing, Distribution, Field Services,
 * Contracting) — the Brain broadened what the user had narrowed. The request's industries are now, in
 * order: its industry filters; else the Brain industries the request itself NAMES in what it asked for
 * (requirement phrases and the message without its exclusion clauses — an excluded "distribution-only"
 * never selects Distribution). Only when the request names no industry does the Brain fill the field.
 * Exclusions (Brain and request) are applied unchanged afterwards.
 */
function requestTargeting(part: RequestPart, targeting: RadarTargeting | null, askedTexts: readonly string[] = []) {
  const vals = (v: unknown) => (Array.isArray(v) ? v : [v]).map((x) => String(x ?? "").trim()).filter(Boolean);
  const industries: string[] = [], excluded: string[] = [], locations: string[] = [];
  let size: { min: number | null; max: number | null } | null = null;
  for (const f of part.subject.filters ?? []) {
    const field = String(f.field);
    if (field === "industry") {
      // A "not" value that names a kind of site is a facility exclusion (applied by the facility
      // scope), never an excluded industry (exclusionKind).
      if (f.op === "not") excluded.push(...vals(f.value).filter((v) => exclusionKind({ kind: "industry", value: v }) === "industry"));
      else industries.push(...vals(f.value));
    } else if (field === "geography" && f.op !== "not") {
      locations.push(...vals(f.value));
    } else if (field === "employee_count" && f.op !== "not") {
      const v = f.value as Record<string, unknown> | number[] | null;
      const lo = Array.isArray(v) ? Number(v[0]) : Number((v as Record<string, unknown> | null)?.min ?? (v as Record<string, unknown> | null)?.gte);
      const hi = Array.isArray(v) ? Number(v[1]) : Number((v as Record<string, unknown> | null)?.max ?? (v as Record<string, unknown> | null)?.lte);
      size = { min: Number.isFinite(lo) ? lo : null, max: Number.isFinite(hi) ? hi : null };
    }
  }
  // A "reference" that is really an industry: a target industry narrows the ICP; an excluded one
  // is an exclusion. Neither is ever a company.
  const known = [...(targeting?.industries ?? [])];
  const knownExcluded = [...(targeting?.excluded_industries ?? [])];
  const industryRefs: string[] = [];
  for (const r of part.subject.references ?? []) {
    const v = String(r.value ?? "");
    if (knownExcluded.some((e) => termsOverlap(v, e))) { industryRefs.push(v); excluded.push(v); }
    else if (known.some((k) => termsOverlap(v, k))) { industryRefs.push(v); industries.push(v); }
  }
  let industryBasis: "request" | "request_text" | "company_brain" | "none" = industries.length ? "request" : "none";
  if (!industries.length) {
    const asked = askedTexts.map((t) => withoutSiteQualifiers(String(t ?? ""))).filter((t) => t.trim());
    const named = known.filter((k) => asked.some((t) => termsOverlap(t, k) || namesTerm(t, k)) && !knownExcluded.some((e) => termsOverlap(k, e)));
    if (named.length) { industries.push(...named); industryBasis = "request_text"; }
    else if (known.length) industryBasis = "company_brain";
  }
  return { industries, excluded, locations, size, industryRefs, industryBasis };
}

/**
 * Build the draft from the understood request, the resolver's binding for a named company (the
 * ONLY accepted identity) and the Company Brain targeting. A request with no named company is
 * an ICP plan when the Brain (or the request) describes a market; otherwise it is refused.
 */
export function buildMonitoringPlan(input: {
  request: RequestV1;
  message: string;
  /** The resolver's binding for the named company, if one resolved. */
  company?: { label: string; identifier: string } | null;
  targeting: RadarTargeting | null;
  readiness: ProviderReadiness;
  /**
   * lisa-research-1: the compiled Company Brain. When given (pilot-chat always has one), LISA's
   * searches are planned from it (researchPlan.ts) and stored with the plan. Absent = legacy templates.
   */
  brain?: CompanyBrainContext | null;
  /**
   * The Brain's goals, as a research objective source (lisa-research-1 goal source). Passed only
   * when AGENTORY_LISA_GOAL_RESEARCH is on; absent = the plan is drafted exactly as before.
   */
  goals?: readonly GoalInput[] | null;
  /** AGENTORY_LISA_INDUSTRY_ROTATION: word each search for every target industry and take turns. Absent = first industry only. */
  rotate_industries?: boolean;
  /** The draft time (goal deadlines are read against it). */
  now?: Date;
}): { ok: true; plan: MonitoringPlanDraft } | { ok: false; refusal: PlanRefusal } {
  const part: RequestPart | undefined = input.request.parts.find((p) => p.objective === "monitor");
  if (!part) return { ok: false, refusal: "not_a_monitor_request" };

  // INSTRUCTION PRECEDENCE (monitoringInstructions.ts): an explicit exclusion beats an explicit
  // restriction, which beats what was asked, which beats the Brain's signals and the default. The
  // raw message is never scanned whole: an excluded category's own words must not include it.
  // Structured qualifiers (the understanding's constraints) first; the text reader only narrows.
  const instructions = mergeInstructions(readMonitoringInstructions(input.message), part.constraints, part.requirements ?? []);
  const ready = (c: SignalCategory) => sourcesFor([c], input.readiness)[0].ready;
  const decision = decideCategories({ message: input.message, requirements: part.requirements ?? [],
    // The Brain's declared buying signals, read by their event class too ("Appointing a new CISO" is a
    // leadership change, "New branch openings" an expansion) — not only by the shared keyword list.
    declared: [...new Set([...categoriesFrom(input.targeting?.buying_signals ?? []),
      ...(input.targeting?.buying_signals ?? []).map(triggerCategory).filter((c): c is NonNullable<typeof c> => !!c)])] as SignalCategory[],
    ready, instructions });
  const signal_categories = decision.categories;
  if (!signal_categories.length) return { ok: false, refusal: "nothing_to_watch" };

  const frequency = /\b(daily|every day|each day)\b/i.test(input.message) ? "daily"
    : /\b(weekly|every week|each week)\b/i.test(input.message) ? "weekly" : "once";
  const scans_per_week = frequency === "daily" ? 7 : 1;
  // The user's own search cap, stored on the plan and applied at run time (it only narrows).
  const searchCap = Math.min(MAX_SEARCHES_PER_SCAN, signal_categories.length * 3, instructions.max_searches ?? Infinity);
  const roles = requestedRoles(part);
  // ESTIMATED FROM WHAT CAN RUN (2026-12-16). The searches are counted with LISA's own query planner
  // (the one lisa-monitor runs), for this plan's target, categories, roles and cap — not a per-category
  // allowance. Source reads only when reading is configured and something is searched.
  // GOAL SOURCE (market plans only): the plan's own words win per dimension; a goal narrows only
  // inside the Brain's industries and geography and never names an excluded term.
  const goalFor = (subject: WatchSubject) => input.brain && input.goals?.length && subject.kind === "market" ? goalScopeFor(input.goals, {
    categories: subject.categories as never, declared: input.brain.buying_triggers.declared ?? [],
    excluded_terms: [...(input.brain.disqualifiers.industries ?? []), ...(input.brain.disqualifiers.keywords ?? []), ...excludedAll],
    brain: { industries: input.brain.icp.industries ?? [], geographies: input.brain.icp.locations ?? [] },
    // A place named anywhere in the request counts as stated, even one the request reader did not map
    // to a location ("US manufacturers in Texas"): the user's words are never replaced by a goal.
    stated: { industries: said.industries.length > 0, geographies: said.locations.length > 0 || placesIn(input.message).length > 0 }, now: input.now ?? new Date(),
  }) : null;
  const researchFor = (subject: WatchSubject): ResearchPlanV1 | null => input.brain ? deterministicResearchPlan(researchContextFromBrain(input.brain, {
    kind: subject.kind === "market" ? "market" : "company", categories: subject.categories,
    subject: subject.kind === "market" ? null : { name: subject.name, domain: subject.domain },
    industries: subject.scope?.industries, geographies: subject.scope?.geographies, company_size: subject.scope?.company_size ?? null,
    roles: subject.roles, facility_types: subject.scope?.facility_types ?? null, goal: goalFor(subject),
    ...(input.rotate_industries ? { rotate_industries: true } : {}),
  }), searchCap) : null;
  const usageFor = (subject: WatchSubject) => {
    const searches = input.readiness.lisa ? Math.min(searchCap, planQueries(subject, {
      industries: subject.scope?.industries ?? [], geographies: subject.scope?.geographies ?? [], year: 2000,
      window_days: subject.scope?.window_days ?? null, facility_types: subject.scope?.facility_types ?? null, roles: subject.roles,
    }).length) : 0;
    const credits = priceFor("signal_search");
    // V2.2: bounded original-source reading. Platform credits count searches AND source reads; the
    // Firecrawl credits, provider USD and model USD are internal estimates shown apart from them.
    const reads = input.readiness.source_reading && searches > 0 ? Math.min(SOURCE_READS_PER_SCAN, instructions.max_source_reads ?? Infinity) : 0, readCredits = priceFor("signal_source_read");
    const firecrawl = searches * FIRECRAWL_CREDITS_PER_SEARCH + reads * 1;
    const perScan = searches * credits + reads * readCredits;
    return {
      scans_per_week, max_searches_per_scan: searches, credits_per_search: credits,
      max_credits_per_scan: perScan, max_credits_per_week: perScan * scans_per_week,
      max_source_reads_per_scan: reads, platform_credits_per_source_read: readCredits,
      max_firecrawl_credits_per_scan: firecrawl, max_provider_usd_per_scan: Math.round(firecrawl * FIRECRAWL_USD_PER_CREDIT * 1000) / 1000,
      max_model_usd_per_scan: reads ? MODEL_USD_PER_SCAN : 0,
      note: input.readiness.fixture_mode
        ? "Upper bound for a REAL provider. In fixture mode runs use synthetic test data and charge 0 credits."
        : "Upper bound from LISA's search plan and the scan cap; the workspace's monitoring budget ceiling still applies.",
      fixture_mode: !!input.readiness.fixture_mode,
    };
  };
  const searches = searchCap;
  const reads = input.readiness.source_reading ? Math.min(SOURCE_READS_PER_SCAN, instructions.max_source_reads ?? Infinity) : 0;

  const targeting = input.targeting;
  const constraints: MonitoringPlanDraft["constraints"] = {
    requires_approval: true as const,
    provider_calls_before_approval: 0 as const,
    respects_exclusions: [...(targeting?.excluded_industries ?? [])] as string[],
    // The user's evidence fields when stated (plus the baseline every signal needs); otherwise the
    // Company Brain's; otherwise the baseline. Brain defaults never replace what the user asked for.
    ...(instructions.evidence_fields.length
      ? { evidence_requirements: uniqueTerms([...BASELINE_EVIDENCE, ...instructions.evidence_fields]), evidence_basis: "request" as const }
      : targeting?.evidence_requirements?.length
        ? { evidence_requirements: [...targeting.evidence_requirements], evidence_basis: "company_brain" as const }
        : { evidence_requirements: [...BASELINE_EVIDENCE], evidence_basis: "baseline" as const }),
    execution: frequency === "once"
      ? "Nothing runs until an owner, admin or editor approves this plan and presses Run once (a single scan). It never repeats on its own."
      : `Nothing runs until an owner, admin or editor approves this plan. Run once tries it; Activate starts ${frequency} monitoring, and is the only step that does.`,
  };

  const said = requestTargeting(part, targeting, [instructions.asked_text, ...(part.requirements ?? []).map((r) => r.phrase ?? "")]);
  // V2.2: the requested window ("within the last 90 days") and facility scope, enforced after extraction.
  // Facility scope from what was ASKED (an excluded "warehouse-only" never adds warehouses), minus exclusions.
  const asked_facilities = (facilityTypesFrom([...(part.requirements ?? []).map((r) => r.phrase ?? ""), instructions.asked_text].join(" ")) ?? [])
    .filter((f) => !instructions.excluded_facility_types.includes(f));
  const scope: NonNullable<MonitoringPlanDraft["scope"]> = {
    window_days: windowFromRequest((part.requirements ?? []).map((r) => r.recency_days), input.message),
    facility_types: asked_facilities.length ? asked_facilities : null,
    ...(instructions.excluded_categories.length ? { excluded_categories: instructions.excluded_categories } : {}),
    ...(instructions.excluded_facility_types.length ? { excluded_facility_types: instructions.excluded_facility_types } : {}),
    ...(instructions.mixed_use_requires_manufacturing ? { mixed_use_requires_manufacturing: true } : {}),
    ...(instructions.max_searches != null ? { max_searches: searches } : {}),
    ...(roles.length ? { roles } : {}),
    ...(instructions.max_source_reads != null ? { max_source_reads: reads } : {}),
    ...(decision.left_out.length ? { left_out: decision.left_out } : {}),
    instructions_version: PLAN_INSTRUCTIONS_VERSION,
    category_basis: decision.basis,
    // A plant-only scope (warehouses/distribution out, or not asked) admits a mixed-use site only when
    // its source states production there; the word "manufacturing" alone is not that (lisa/extract.ts).
    ...(asked_facilities.includes("plant") && !asked_facilities.includes("distribution_center")
      ? { mixed_use_policy: "manufacturing_confirmed" as const, mixed_use_requires_manufacturing: true } : {}),
    ...(instructions.other_exclusions.length ? { other_exclusions: instructions.other_exclusions } : {}),
    ...(instructions.max_results != null ? { max_results: instructions.max_results } : {}),
    ...(instructions.conditions.length ? { conditions: instructions.conditions } : {}),
  };
  if (instructions.exclusion_phrases.length) constraints.request_exclusions = instructions.exclusion_phrases;
  constraints.respects_exclusions = uniqueTerms([...constraints.respects_exclusions, ...said.excluded,
    ...instructions.other_exclusions.filter((x) => x.kind === "industry").map((x) => x.value)]);
  const excludedAll = constraints.respects_exclusions;

  // A named company only with a real identity, and never an industry (target or excluded).
  const company = input.company?.identifier ? input.company : null;
  const companyIsIndustry = !!company && (said.industryRefs.some((v) => termsOverlap(v, company.label) || termsOverlap(v, company.identifier))
    || [...(targeting?.industries ?? []), ...excludedAll].some((t) => termsOverlap(t, company.label) || termsOverlap(t, company.identifier)));
  if (company && !companyIsIndustry) {
    const hit = excludedAll.find((e) => termsOverlap(company.label, e) || termsOverlap(company.identifier, e));
    if (hit) return { ok: false, refusal: "target_excluded" };
    if (!looksLikeCompanyIdentity(company.identifier)) return { ok: false, refusal: "unresolved_company" };
    const companySubject: WatchSubject = { kind: "tracked_company", domain: company.identifier, name: company.label, origin: "watchlist",
      categories: signal_categories as WatchSubject["categories"], cadence_minutes: 0, ...(roles.length ? { roles } : {}) };
    const research = researchFor(companySubject);
    if (research) scope.research = research;
    const estimated_usage = usageFor(research ? { ...companySubject, research: research.queries.map(({ category, query }) => ({ category, query })) } : companySubject);
    return { ok: true, plan: {
      version: MONITORING_PLAN_VERSION, kind: "company", title: `Watch ${company.label}`,
      target: { label: company.label, identifier: company.identifier },
      signal_categories, sources: sourcesFor(signal_categories, input.readiness), frequency, estimated_usage, constraints, scope,
    } };
  }
  // ICP-wide: the Brain's targeting is the market; industries, regions and size the request states
  // narrow it (several industries are still ONE ICP-wide plan, never a named-company watch).
  const tIndustries = uniqueTerms(said.industries.length ? said.industries : [...(targeting?.industries ?? [])]);
  const tLocations = said.locations.length ? said.locations : [...(targeting?.locations ?? [])];
  if (!tIndustries.length && !tLocations.length) return { ok: false, refusal: "no_target" };
  if (tIndustries.some((i) => excludedAll.some((e) => termsOverlap(i, e)))) return { ok: false, refusal: "target_excluded" };
  const size = said.size ?? targeting?.company_size ?? { min: null, max: null };
  const sizeText = size.min != null || size.max != null ? ` with ${size.min ?? "?"}–${size.max ?? "?"} employees` : "";
  const label = `${tLocations.join(", ") || "Any region"} ${tIndustries.join(", ") || "companies"}${sizeText}`.trim();
  const marketSubject: WatchSubject = { kind: "market", domain: null, name: label, origin: "icp",
    categories: signal_categories as WatchSubject["categories"], cadence_minutes: 0, ...(roles.length ? { roles } : {}),
    scope: { industries: tIndustries, geographies: tLocations, window_days: scope.window_days, facility_types: scope.facility_types,
      company_size: size.min != null || size.max != null ? { min: size.min ?? null, max: size.max ?? null } : null } };
  const research = researchFor(marketSubject);
  if (research) scope.research = research;
  const estimated_usage = usageFor(research ? { ...marketSubject, research: research.queries.map(({ category, query }) => ({ category, query })) } : marketSubject);
  return { ok: true, plan: {
    version: MONITORING_PLAN_VERSION, kind: "icp", title: `Monitor ${label}`,
    target: { label, industries: tIndustries, locations: tLocations, company_size: size,
      // Where the positive industries came from: the request's filters, industries the request names, or
      // the Company Brain filling a field the request left open (rendered, and checked by acceptance).
      industry_basis: said.industryBasis,
      // The roles the user asked for ARE the watched job titles; the Brain's only when none were asked.
      business_models: targeting?.business_models ?? [], buyer_personas: targeting?.buyer_personas ?? [], job_titles: roles.length ? roles : targeting?.job_titles ?? [],
      qualification: targeting?.qualification ?? { required_evidence: [], reject_if: [], manual_review_if: [] },
      // NEGATIVE criteria, kept apart from the positive target above.
      excluded_industries: excludedAll },
    signal_categories, sources: sourcesFor(signal_categories, input.readiness), frequency, estimated_usage, constraints, scope,
  } };
}

const CATEGORY_LABEL: Record<SignalCategory, string> = {
  hiring: "Hiring", expansion: "Expansion", funding: "Funding", leadership_change: "Leadership changes",
  technology: "Technology adoption", product_launch: "Product launches", partnership: "Partnerships",
  acquisition: "Acquisitions", pricing: "Pricing changes", competitor: "Competitor moves",
};
export const categoryLabel = (c: string) => (CATEGORY_LABEL as Record<string, string>)[c] ?? c.replace(/_/g, " ");

const FACILITY_LABEL: Record<string, string> = {
  plant: "manufacturing plants", distribution_center: "warehouse / distribution sites", office: "offices",
  store: "retail stores", r_and_d: "R&D sites",
};

const LEFT_OUT_REASON: Record<NonNullable<NonNullable<MonitoringPlanDraft["scope"]>["left_out"]>[number]["reason"], string> = {
  excluded_by_user: "you excluded it", not_in_only_list: "you asked for the others only",
  not_grounded_in_request: "not in your request", source_not_configured: "its source is not configured",
};

/**
 * Every category the plan does not watch, with why. A category the user EXCLUDED is listed even when it
 * was never a candidate (hosted T2/T3: hiring and technology were stored as excluded but the plan only
 * showed them inside the raw "Excluded by your request" phrases).
 */
function notWatched(p: MonitoringPlanDraft): NonNullable<NonNullable<MonitoringPlanDraft["scope"]>["left_out"]> {
  const out = [...(p.scope?.left_out ?? [])];
  for (const c of p.scope?.excluded_categories ?? []) {
    if (!out.some((x) => x.category === c) && !p.signal_categories.includes(c)) out.push({ category: c, reason: "excluded_by_user" });
  }
  return out;
}

/** The chat answer for a saved draft. Says plainly that nothing has run. */
export function renderMonitoringPlan(p: MonitoringPlanDraft): string {
  const lines = [
    `Draft monitoring plan saved — nothing is running. **${p.title}**`,
    "",
    `- Watching for: ${p.signal_categories.map(categoryLabel).join(", ")}`,
    p.frequency === "once" ? "- Frequency: a one-time scan" : `- Frequency once activated: ${p.frequency}`,
    `- Sources: ${p.sources.map((s) => `${categoryLabel(s.category)} → ${s.source}${s.ready ? "" : ` (not available: ${s.why})`}`).join("; ")}`,
    p.estimated_usage.fixture_mode
      ? `- Estimated usage: 0 credits here — fixture mode uses synthetic test data and is never charged (with a real provider: up to ${p.estimated_usage.max_searches_per_scan} searches, ${p.estimated_usage.max_credits_per_scan} credits per scan)`
      : `- Estimated usage: up to ${p.estimated_usage.max_searches_per_scan} searches${p.estimated_usage.max_source_reads_per_scan ? ` and ${p.estimated_usage.max_source_reads_per_scan} source reads` : ""} (${p.estimated_usage.max_credits_per_scan} credits) per scan${p.frequency === "once" ? "" : `, ${p.estimated_usage.max_credits_per_week} credits per week at most`}`,
    ...(p.scope?.roles?.length ? [`- Roles: ${p.scope.roles.join(", ")}`] : []),
    ...(p.scope?.window_days ? [`- Time window: announcements from the last ${p.scope.window_days} days (older ones are shown separately)`] : []),
    ...(p.kind === "icp" ? [`- Target: ${p.target.label}${"industry_basis" in p.target && p.target.industry_basis === "company_brain" ? " (industries from your Company Brain: the request named none)" : ""}`] : [`- Company: ${p.target.label}`]),
    ...(p.scope?.research?.rotation ? [`- Industry coverage: the searches take turns through ${p.scope.research.rotation.industries.join(", ")}${p.frequency === "once" ? "" : ", moving on each week"} — the number of searches stays the same`] : []),
    ...(p.constraints.request_exclusions?.length ? [`- Excluded by your request: ${p.constraints.request_exclusions.join("; ")}`] : []),
    ...(notWatched(p).length ? [`- Not watched: ${notWatched(p).map((x) => `${categoryLabel(x.category)} (${LEFT_OUT_REASON[x.reason]})`).join(", ")}`] : []),
    ...(p.scope?.facility_types?.length ? [`- Facilities: ${p.scope.facility_types.map((f) => FACILITY_LABEL[f] ?? f).join(", ")}${p.scope.excluded_facility_types?.length ? `; not ${p.scope.excluded_facility_types.map((f) => FACILITY_LABEL[f] ?? f).join(", ")}` : ""}`] : []),
    ...(p.scope?.mixed_use_requires_manufacturing ? ["- Mixed-use facilities: only when the source explicitly confirms manufacturing there; unclear sites stay unresolved"] : []),
    ...(p.scope?.other_exclusions?.length ? [`- Also excluded: ${p.scope.other_exclusions.map((x) => x.value).join("; ")}`] : []),
    ...(p.scope?.conditions?.length ? [`- Conditions: ${p.scope.conditions.join("; ")}`] : []),
    ...(p.scope?.max_searches != null || p.scope?.max_source_reads != null ? [`- Your limits: ${[p.scope.max_searches != null ? `${p.scope.max_searches} searches` : "", p.scope.max_source_reads != null ? `${p.scope.max_source_reads} source reads` : ""].filter(Boolean).join(", ")} per scan`] : []),
    ...(p.constraints.respects_exclusions.length ? [`- Excludes (Company Brain and request industries): ${p.constraints.respects_exclusions.join(", ")}`] : []),
    `- Evidence required for every signal: ${p.constraints.evidence_requirements.join(", ")}${p.constraints.evidence_basis === "company_brain" ? " (from your Company Brain)" : ""}`,
    "",
    p.frequency === "once"
      ? "Review it on the Signals page: **Approve**, then **Run once** for a single scan (owner, admin or editor). Recurring monitoring is not needed for this plan. Nothing runs before that."
      : `Review it on the Signals page: **Approve**, then **Run once** to try it, or **Activate** to start ${p.frequency} monitoring (owner, admin or editor). Nothing runs before that.`,
  ];
  // Only a category with NO ready source goes uncollected (hiring announcements still run without a job-posting provider).
  const uncollected = p.signal_categories.filter((c) => !p.sources.some((s) => s.category === c && s.ready));
  if (uncollected.length) lines.push("", `${uncollected.map(categoryLabel).join(", ")}: no source is configured yet, so ${p.frequency === "once" ? "a run" : "a run or activated monitoring"} would not collect ${uncollected.length === 1 ? "it" : "them"} until one is.`);
  else if (p.sources.some((s) => !s.ready)) lines.push("", "Sources marked not available are skipped; the estimate counts only the searches and source reads that can run.");
  return lines.join("\n");
}

/** LISA Watch: the request, read as a single monitor part (a named company stays a reference). */
export function asMonitorRequest(request: RequestV1): RequestV1 {
  const first = request.parts[0];
  const refs = request.parts.flatMap((p) => p.subject.references ?? []);
  const named = refs.some((r) => r.kind === "named");
  return { ...request, objective: "monitor" as RequestV1["objective"],
    parts: [{ ...first, objective: "monitor", subject: { ...first.subject, entity: named ? "company" : "market", references: named ? refs : [] },
      requirements: request.parts.flatMap((p) => p.requirements ?? []),
      // Every LISA part's qualifiers stay with the one scan they now qualify.
      ...(request.parts.some((p) => p.constraints) ? { constraints: request.parts.reduce<RequestPart["constraints"]>((acc, p) => mergeConstraints(acc, p.constraints), undefined) } : {}),
      depends_on: [] }] };
}
