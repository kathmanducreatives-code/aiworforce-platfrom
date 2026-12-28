// VERIFY EXISTING LEADS — the native ATLAS verification step for companies already in the
// Lead Library (owner direction 2026-12-05). NOT another engine: it connects the modules the
// strategy run already uses, for leads that were discovered earlier and left pending.
//
//   identity + HQ + size + industry   canonical.ts readCompanyRecordsCached (Apify LinkedIn
//                                     company record, per-workspace evidence cache)
//   identity gate                     sharedQualification.evidenceIdentity (the record must name
//                                     the lead's own domain / LinkedIn URL)
//   business model (who it sells to)  businessModelCheck.checkBusinessModels with the Apify
//                                     website crawler and the grounded model classifier — read
//                                     ONLY for an identity-matched company
//   verdict                           sharedQualification.qualifyCompany on the mission's current
//                                     Company Brain criteria (evidenceAuthority decides strength)
//
// Pure apart from the injected invoker, cache and grounder. LeadOcean is never involved: the
// input has no LeadOcean dependency at all, so verification cannot buy a LeadOcean record.
//
// EVIDENCE IS NEVER ERASED BY A FAILED CALL. For each kind of evidence the newest VALID one wins:
// a fresh read, else what the lead already holds (`company_verification`), else the workspace
// cache. A record or website read that fails, or finds nothing, leaves earlier valid evidence in
// place, and the verdict is computed on that merged evidence — so the stored verdict, status and
// facts always describe the same evidence.

import { providerProblem, type ProviderProblem } from "./runErrors.ts";
import type { ActorInvoker } from "../discoveryProviders/adapters/apify.ts";
import type { CanonicalCompany } from "../discoveryProviders/normalize.ts";
import { evidenceIdentity, qualifyCompany, type SharedQualification } from "../discoveryProviders/sharedQualification.ts";
import type { EvidenceItem } from "../candidateObservation.ts";
import { authorityForEvidence, authorityRecord, statusForAuthority } from "../evidenceAuthority.ts";
import type { MissionCriterion } from "../missionCriteria.ts";
import type { CompanyExclusions } from "../companyExclusions.ts";
import type { ExclusionHit } from "../companyBrainAgentViews.ts";
import type { QualificationHold } from "../qualificationHold.ts";
import { excludedPlaces } from "../candidateEligibility.ts";
import { possibleExclusionHold } from "./pipeline.ts";
import { matchBusinessModel } from "../businessModelMatch.ts";
import { COMPANY_RECORD_ACTOR, readCompanyRecordsCached, type CanonicalFacts } from "./canonical.ts";
import { apifyPageFetcher, checkBusinessModels, type BusinessModelFinding, type BusinessModelStatus, type Grounder } from "./businessModelCheck.ts";
import { WEBSITE_PAGES_WORST_USD, websiteRunsFor, websiteWorstUsd } from "./apifyInvoker.ts";
import { isFresh, type CachedCompanyRecord, type EvidenceCache } from "./evidenceCache.ts";
import { canonicalDomain, linkedinCompanySlug } from "./identity.ts";
import { lisaEvidence, type LisaEvidence, type LisaHeldForLead } from "./lisaHeldEvidence.ts";

export const VERIFY_VERSION = "lead-verify-v1" as const;
/** One verification covers at most this many companies (one record run; website batches of ≤100 pages, priced per batch). */
export const VERIFY_MAX_LEADS = 25;
/** The proposed pilot limits. A plan may ask for less; never more than the hard ceilings. */
export const VERIFY_PROPOSED_CAPS = Object.freeze({ apifyUsd: 0.25, modelUsd: 0.10 });
export const VERIFY_HARD_CEILINGS = Object.freeze({ apifyUsd: 1, modelUsd: 0.5 });
/**
 * The limits offered when the person set none: this plan's own worst case, rounded up to a cent,
 * and never above VERIFY_PROPOSED_CAPS. One $0.0174 check used to ask for a $0.25 approval.
 */
export function proposedCaps(est: { apifyUsd: number; modelUsd: number }): { apifyUsd: number; modelUsd: number } {
  const cent = (v: number, max: number) => Math.min(max, Math.ceil(v * 100 - 1e-6) / 100);
  return { apifyUsd: cent(est.apifyUsd, VERIFY_PROPOSED_CAPS.apifyUsd), modelUsd: cent(est.modelUsd, VERIFY_PROPOSED_CAPS.modelUsd) };
}
/**
 * The grounded classifier's worst case per company (≈3 pages ≤ 18k chars in, ≤ 1k tokens out).
 * The model call returns no receipt here, so this is an ESTIMATE, enforced as a call count:
 * floor(model cap / this) companies at most.
 */
export const GROUNDING_WORST_USD = 0.01;

/**
 * FACT-SPECIFIC FRESHNESS (days): how long a verified fact is reused before it is bought again.
 * Identity and headquarters move rarely; a declared size band drifts fastest.
 */
export const VERIFY_FRESHNESS_DAYS = Object.freeze({ identity: 365, headquarters: 365, company_size: 90, industry: 180, business_model: 180 });

export type VerifySelection =
  | { kind: "lead_ids"; ids: string[] }
  | { kind: "account_ids"; ids: string[] }
  /**
   * One discovery's leads. `batch` (1–VERIFY_MAX_LEADS): only its leads still awaiting a verdict
   * (qualification pending, no fresh verification), oldest first, at most `batch` — so a discovery
   * larger than one verification is worked through in bounded batches, each planned and approved.
   */
  | { kind: "plan"; planId: string; batch?: number }
  | { kind: "pending_batch"; limit: number };

/** One existing lead, as loaded from THIS workspace's rows (service read after the membership check). */
export interface VerifyLead {
  leadId: string; accountId: string; contactId: string | null; status: string; planId: string | null; leadType: string | null;
  name: string | null; domain: string | null; linkedinUrl: string | null;
  providerIndustry: string | null; providerEmployees: number | null; providerLocation: string | null;
  leadRaw: Record<string, unknown>; accountRaw: Record<string, unknown>;
  /** LISA V2.2: facts LISA already read for the signal this lead came from (lisaHeldEvidence.ts). */
  lisa?: LisaHeldForLead | null;
  /** When the lead was saved (orders a discovery's verification batches). */
  createdAt?: string | null;
}

export type IndustryStatus = "unknown" | "provider_reported" | "source_backed" | "corroborated" | "contested";
export type Verdict = "qualified" | "pending" | "rejected";

export interface StoredRecord { evidence: EvidenceItem[]; facts: CanonicalFacts | null; observed_at: string; identity: "match" | "conflict" | "none" }
export interface StoredWebsite { item: EvidenceItem | null; status: BusinessModelStatus; quote: string | null; url: string | null; observed_at: string; reason: string }

export interface FactsView {
  headquarters: { value: string | null; country: string | null; status: "verified" | "unknown"; source: string | null; observed_at: string | null; note?: string };
  company_size: { value: unknown; status: "verified" | "provider_reported" | "unknown"; source: string | null; observed_at: string | null };
  industry: { value: string | null; provider_value: string | null; status: IndustryStatus; source: string | null; observed_at: string | null; reason: string };
  business_model: { value: string | null; status: BusinessModelStatus | "not_checked"; quote: string | null; url: string | null; observed_at: string | null; reason: string };
}

/** What a lead stores at raw.agentory_pipeline.company_verification. */
export interface CompanyVerification {
  version: typeof VERIFY_VERSION;
  verified_at: string;
  plan_hash: string;
  criteria_hash: string;
  record: StoredRecord | null;
  website: StoredWebsite | null;
  facts: FactsView;
  eligibility: SharedQualification["eligibility"];
  verdict: Verdict;
  checks: SharedQualification["checks"];
  remaining_gaps: { criterion_id: string; dimension: string; reason: string }[];
  steps: { step: "record" | "website"; outcome: "bought" | "reused" | "skipped" | "failed" | "not_needed"; reason: string | null }[];
}

// ── what the criteria need ───────────────────────────────────────────────────

const RECORD_DIMS: Readonly<Record<string, number>> = Object.freeze({
  geography: VERIFY_FRESHNESS_DAYS.headquarters, company_size: VERIFY_FRESHNESS_DAYS.company_size, headcount: VERIFY_FRESHNESS_DAYS.company_size,
  industry: VERIFY_FRESHNESS_DAYS.industry, exclusion: VERIFY_FRESHNESS_DAYS.industry, business_model: VERIFY_FRESHNESS_DAYS.identity,
});

export function criteriaNeeds(criteria: readonly MissionCriterion[]): { record: boolean; recordMaxAgeDays: number; website: boolean } {
  const hard = criteria.filter((c) => c.kind === "hard");
  const ages = hard.map((c) => RECORD_DIMS[c.dimension]).filter((x): x is number => typeof x === "number");
  // Who a company sells to is the company's own words: an exclusion or a business-model rule
  // needs the website (a sector label can never answer it — candidateEligibility).
  // An excluded place is read on the company record: no page answers it.
  const website = hard.some((c) => c.dimension === "business_model" || (c.dimension === "exclusion" && !excludedPlaces(c)));
  return { record: ages.length > 0 || website, recordMaxAgeDays: ages.length ? Math.min(...ages) : VERIFY_FRESHNESS_DAYS.identity, website };
}

const ageDays = (iso: string | null | undefined, now: Date) => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? (now.getTime() - t) / 86_400_000 : Infinity; };

export function storedVerification(l: VerifyLead): CompanyVerification | null {
  const v = (l.leadRaw?.agentory_pipeline as { company_verification?: unknown } | undefined)?.company_verification;
  return v && typeof v === "object" && (v as { version?: unknown }).version === VERIFY_VERSION ? v as CompanyVerification : null;
}

const domainOf = (l: VerifyLead) => canonicalDomain(l.domain);
const idsOf = (l: VerifyLead) => ({ domains: domainOf(l) ? [domainOf(l)!] : [], linkedinUrls: l.linkedinUrl ? [l.linkedinUrl] : [] });
const siteSlug = (domain: string) => `site:${domain}`.slice(0, 200);

/** Evidence already available for free: the lead's own stored verification, then the workspace cache. */
export interface Available {
  record: { source: "stored" | "cache"; value: StoredRecord } | null;
  website: { source: "stored" | "cache"; value: StoredWebsite } | null;
  /** LISA V2.2: grounded company facts reused before anything is bought, and what they cannot answer. */
  lisa?: LisaEvidence;
}

export async function availableEvidence(
  l: VerifyLead, workspaceId: string, needs: ReturnType<typeof criteriaNeeds>, cache: EvidenceCache | null, now: Date,
): Promise<Available & { cacheErrors: string[] }> {
  const cacheErrors: string[] = [];
  const stored = storedVerification(l);
  let record: Available["record"] = null;
  if (stored?.record && ageDays(stored.record.observed_at, now) <= needs.recordMaxAgeDays) record = { source: "stored", value: stored.record };
  const slug = linkedinCompanySlug(l.linkedinUrl);
  if (!record && cache && slug) {
    try {
      const hit = await cache.get(workspaceId, slug);
      if (hit && hit.workspaceId === workspaceId && isFresh(hit, now, needs.recordMaxAgeDays)) {
        record = { source: "cache", value: { evidence: hit.evidence, facts: hit.facts, observed_at: hit.observedAt, identity: evidenceIdentity(hit.evidence, idsOf(l)) } };
      }
    } catch (e) { cacheErrors.push(`cache read: ${(e as Error)?.message ?? e}`); }
  }
  let website: Available["website"] = null;
  // A website read that found nothing usable is not evidence: it does not stop a new read.
  if (stored?.website?.item && ageDays(stored.website.observed_at, now) <= VERIFY_FRESHNESS_DAYS.business_model) website = { source: "stored", value: stored.website };
  const d = domainOf(l);
  if (!website && cache && d) {
    try {
      const hit = await cache.get(workspaceId, siteSlug(d));
      const w = hit?.facts as unknown as StoredWebsite | null;
      if (hit && hit.workspaceId === workspaceId && w?.item && isFresh(hit, now, VERIFY_FRESHNESS_DAYS.business_model)) website = { source: "cache", value: w };
    } catch (e) { cacheErrors.push(`cache read: ${(e as Error)?.message ?? e}`); }
  }
  return { record, website, lisa: lisaEvidence(l, l.lisa, now), cacheErrors };
}

// ── the plan ─────────────────────────────────────────────────────────────────

export interface LeadPlan {
  leadId: string; accountId: string; name: string | null; domain: string | null;
  /** Buy the company record (identity, HQ, size, declared industry). */
  record: "buy" | "reuse" | "not_needed" | "impossible";
  /** Read the official website for who it sells to. `if_identity_matches`: decided after the record. */
  website: "buy" | "if_identity_matches" | "reuse" | "not_needed" | "impossible";
  reused: string[];
  /** Why a step cannot run (no LinkedIn URL, no domain, identity conflict). */
  blockers: string[];
  /** The criteria still open on the evidence available now, with the engine's reason. */
  gaps: { criterion_id: string; dimension: string; reason: string }[];
}

export interface VerifyEstimate { apifyUsd: number; modelUsd: number; leadoceanRecords: 0; firecrawlCalls: 0; records: number; websites: number; lines: string[] }

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** The record dimensions the hard criteria need (geography, size, industry, …). */
const recordDims = (criteria: readonly MissionCriterion[]) =>
  [...new Set(criteria.filter((c) => c.kind === "hard" && RECORD_DIMS[c.dimension] !== undefined).map((c) => c.dimension))];

export function planLead(l: VerifyLead, criteria: readonly MissionCriterion[], av: Available, now: Date): LeadPlan {
  const needs = criteriaNeeds(criteria);
  const blockers: string[] = [];
  const reused: string[] = [];
  const lisa = av.lisa ?? null;
  // LISA V2.2: what LISA already read decides first. A hard mismatch it proves ends the lead's
  // verification with nothing bought; facts covering every record dimension make the record unnecessary.
  const lisaFirst = lisa?.items.length ? qualifyWith(l, criteria, av.record?.value ?? null, av.website?.value ?? null, now, lisa.items) : null;
  const lisaMismatch = !!lisaFirst && lisaFirst.eligibility === "ineligible"
    && lisaFirst.checks.some((c) => c.result === "fail" && lisa!.covers.includes(c.dimension));
  if (lisaMismatch) {
    reused.push(`${lisa!.summary}: already proves a hard mismatch — nothing bought`);
    return { leadId: l.leadId, accountId: l.accountId, name: l.name, domain: domainOf(l), record: "not_needed", website: "not_needed",
      reused, blockers, gaps: openGaps(lisaFirst!) };
  }
  // "Covers" is what the engine actually DECIDES with LISA's facts, not what LISA states: a dimension
  // whose check stays unknown (e.g. a provider label outranks the extracted industry) is still researched.
  const lisaCoversRecord = !!lisaFirst && !needs.website && recordDims(criteria).every((d) => lisa!.covers.includes(d)
    && lisaFirst.checks.some((c) => c.dimension === d && c.result !== "unknown"));
  let record: LeadPlan["record"] = "not_needed";
  if (needs.record) {
    if (av.record) { record = "reuse"; reused.push(`company record (${av.record.source}, observed ${av.record.value.observed_at.slice(0, 10)})`); }
    else if (lisaCoversRecord) { record = "not_needed"; reused.push(`${lisa!.summary}: covers every record dimension — company record not bought`); }
    else if (!l.linkedinUrl) { record = "impossible"; blockers.push("no LinkedIn company URL: identity, HQ and size cannot be verified"); }
    else record = "buy";
  }
  let website: LeadPlan["website"] = "not_needed";
  if (needs.website) {
    const identity = av.record?.value.identity ?? null;
    if (av.website && identity === "match") { website = "reuse"; reused.push(`website reading (${av.website.source}, observed ${av.website.value.observed_at.slice(0, 10)})`); }
    else if (!domainOf(l)) { website = "impossible"; blockers.push("no company domain: the official website cannot be read"); }
    else if (record === "impossible") { website = "impossible"; blockers.push("the website is read only after the company record proves identity"); }
    else if (identity === "conflict") { website = "impossible"; blockers.push("identity conflict: the LinkedIn record names another website — kept for review, website not read"); }
    else if (identity === "none" && record === "reuse") { website = "impossible"; blockers.push("the company record does not confirm this domain — kept for review, website not read"); }
    else website = identity === "match" ? "buy" : "if_identity_matches";
  }
  if (lisa?.summary && !reused.some((r) => r.startsWith(lisa.summary!))) reused.push(lisa.summary);
  const q = qualifyWith(l, criteria, av.record?.value ?? null, av.website?.value ?? null, now, lisa?.items ?? []);
  // What LISA could not answer stays an explicit research gap (identity, stale, contradictory, partial scope, HQ).
  const gaps = [...openGaps(q), ...(lisa?.gaps ?? []).filter((g) => q.checks.some((c) => c.result === "unknown" && (c.dimension === g.dimension || g.dimension === "identity")))];
  return { leadId: l.leadId, accountId: l.accountId, name: l.name, domain: domainOf(l), record, website, reused, blockers, gaps };
}

export function estimate(plans: readonly LeadPlan[]): VerifyEstimate {
  const records = plans.filter((p) => p.record === "buy").length;
  const websites = plans.filter((p) => p.website === "buy" || p.website === "if_identity_matches").length;
  const recordUsd = records ? COMPANY_RECORD_ACTOR.perStartUsd + COMPANY_RECORD_ACTOR.perItemUsd * records : 0;
  // Bounded website batches: every ≤100-page run is priced at its own worst case.
  const siteRuns = websiteRunsFor(websites);
  const siteUsd = websiteWorstUsd(websites);
  const modelUsd = websites * GROUNDING_WORST_USD;
  const lines = [
    ...(records ? [`Apify company record × ${records}: ≤ $${r6(recordUsd).toFixed(4)} (worst case)`] : []),
    ...(websites ? [`Apify website crawler, ${siteRuns} run${siteRuns === 1 ? "" : "s"} of ≤ 100 pages for ${websites} compan${websites === 1 ? "y" : "ies"} (≤ 3 pages each): ≤ $${siteUsd.toFixed(4)} (worst case, $${WEBSITE_PAGES_WORST_USD} per run)`,
      `Grounded model reading × ${websites}: ≤ $${r6(modelUsd).toFixed(4)} (estimate; read only for identity-matched companies)`] : []),
    "LeadOcean: 0 records (verification never buys LeadOcean)",
    "Firecrawl: 0 calls",
  ];
  return { apifyUsd: r6(recordUsd + siteUsd), modelUsd: r6(modelUsd), leadoceanRecords: 0, firecrawlCalls: 0, records, websites, lines };
}

// ── the verdict ──────────────────────────────────────────────────────────────

const claim = <T>(value: T, field: string, l: VerifyLead) => ({ value, provider: "leadocean" as const, recordId: `account:${l.accountId}`, sourceField: field, retrievedAt: new Date(0).toISOString() });

/**
 * The lead as the discovery provider reported it — provider-reported claims only. The stored
 * account location is NOT offered as the company's HQ: it may be the contact's (defect 2).
 */
export function canonicalFromLead(l: VerifyLead): CanonicalCompany {
  const d = domainOf(l);
  return {
    key: l.leadId, name: l.name ? [claim(l.name, "name", l)] : [], domain: d ? [claim(d, "domain", l)] : [],
    linkedinUrl: l.linkedinUrl ? [claim(l.linkedinUrl, "linkedin_url", l)] : [], industry: l.providerIndustry ? [claim([l.providerIndustry], "industry", l)] : [],
    naicsSector: [], naicsPrimary: [], keywords: [], hqCountry: [], hqRegion: [], hqCity: [],
    employeeCount: l.providerEmployees != null ? [claim(l.providerEmployees, "employee_count", l)] : [], employeeRange: [], foundedYear: [], funding: [],
    sources: [], conflicts: [], identityConflicts: [],
  } as unknown as CanonicalCompany;
}

/**
 * The record's evidence as VERIFICATION weighs it. The declared LinkedIn industry is read
 * plausible everywhere (and cached that way); here, and only for a record whose identity names
 * this lead, it is re-weighed under `li_record_declared_industry` (source-backed). Stored items
 * are re-weighed too, so stored, cached and fresh records are judged by the same rule.
 */
export function verifyRecordEvidence(record: StoredRecord | null, now?: Date): EvidenceItem[] {
  if (!record) return [];
  if (record.identity !== "match") return record.evidence;
  return record.evidence.map((e) => {
    if (e.dimension !== "industry" || e.source.actor !== COMPANY_RECORD_ACTOR.key) return e;
    const a = authorityForEvidence({ claim: "industry", source: e.source.actor, field: "industry_taxonomy", observed_at: e.observed_at, quality: { verify_identity_matched: true }, now });
    return { ...e, status: statusForAuthority(a.authority), authority: authorityRecord(a), confidence: a.authority === "proven" ? "medium" : "low" };
  });
}

export function qualifyWith(l: VerifyLead, criteria: readonly MissionCriterion[], record: StoredRecord | null, website: StoredWebsite | null, now: Date,
  lisa: readonly EvidenceItem[] = [], holds: readonly QualificationHold[] = []): SharedQualification {
  // The website reading rides on the record's PROVEN identity: never admitted otherwise.
  const site = record?.identity === "match" && website?.item ? [website.item] : [];
  // LISA V2.2: grounded company facts (identity = the source states this lead's domain; lisaHeldEvidence).
  // Never beside a record whose identity is in conflict or unconfirmed: LISA's identity item must not
  // lend that record's facts an identity it does not have.
  const lisaOk = !record || record.identity === "match";
  const evidence = [...verifyRecordEvidence(record, now), ...site, ...(lisaOk ? lisa : [])];
  return qualifyCompany(canonicalFromLead(l), [], { criteria: [...criteria], missionId: null, now, canonicalEvidence: () => evidence, holds: () => holds });
}

/**
 * The Company Brain exclusion this saved company matches (companyExclusions.ts), on its name, its website and
 * its place: the headquarters its own record proves, else the provider's.
 */
export function brainHit(l: VerifyLead, record: StoredRecord | null, rules: CompanyExclusions | null | undefined): ExclusionHit | null {
  if (!rules) return null;
  const hq = record?.identity === "match" ? record.facts?.hq?.text ?? null : null;
  return rules.of({ name: l.name, domain: domainOf(l), location: hq ?? l.providerLocation, location_verified: !!hq });
}

const openGaps = (q: SharedQualification) => q.checks.filter((c) => c.result === "unknown").map((c) => ({ criterion_id: c.criterion_id, dimension: c.dimension, reason: c.reason }));

export function verdictOf(e: SharedQualification["eligibility"]): Verdict {
  return e === "eligible" ? "qualified" : e === "ineligible" ? "rejected" : "pending";
}

const stem = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 5).map((w) => w.replace(/(?:ing|ers|er|s)$/, ""));

/**
 * HOW WELL IS THE INDUSTRY ESTABLISHED? (owner decisions 1–5, 2026-12-05)
 *   provider_reported  only the discovery provider's label (LeadOcean)
 *   source_backed      the company's declared industry on its identity-matched LinkedIn record
 *   corroborated       that, AND the company's own grounded website agrees
 *   contested          the record and the website disagree → review
 */
export function industryStatus(l: VerifyLead, criteria: readonly MissionCriterion[], record: StoredRecord | null, website: StoredWebsite | null, now?: Date): FactsView["industry"] {
  const rec = record?.identity === "match" ? verifyRecordEvidence(record, now).find((e) => e.dimension === "industry" && e.status === "proven") ?? null : null;
  const value = rec ? String(rec.value) : null;
  const base = { value, provider_value: l.providerIndustry, source: rec ? COMPANY_RECORD_ACTOR.key : l.providerIndustry ? "leadocean" : null, observed_at: rec?.observed_at ?? null };
  if (!rec) {
    return l.providerIndustry
      ? { ...base, status: "provider_reported", reason: `"${l.providerIndustry}" is the discovery provider's label; the company's own record has not confirmed it` }
      : { ...base, status: "unknown", reason: "no industry evidence" };
  }
  const site = record?.identity === "match" && website?.item?.status === "proven" ? website.item : null;
  if (!site) return { ...base, status: "source_backed", reason: `the company declares "${value}" on its identity-matched LinkedIn record (one source, not independently corroborated)` };
  const wanted = criteria.filter((c) => c.kind === "hard" && c.dimension === "industry").map((c) => String(c.value));
  const quote = `${String(site.value ?? "")} ${site.source.excerpt ?? ""}`.toLowerCase();
  // CORROBORATION IS OF THE RECORD'S OWN VALUE (2026-12-24). A website that matches the REQUESTED
  // industry while the record declares something else ("Retail") does not corroborate "Retail": the
  // two sources disagree, and that is a review item, never a confirmation of either.
  const says = (t: string) => matchBusinessModel(t, site.value) === "pass" || stem(t).some((s) => quote.includes(s));
  const agreesRecord = says(value!);
  const agreesWanted = wanted.some(says);
  const contradicted = wanted.length > 0 && wanted.every((w) => matchBusinessModel(w, site.value) === "fail");
  if (agreesRecord) return { ...base, status: "corroborated", reason: `the LinkedIn record ("${value}") and the company's own website agree` };
  if (agreesWanted) return { ...base, status: "contested", reason: `the LinkedIn record says "${value}" but the company's own website describes ${wanted.filter(says).join(" / ")} ("${site.value}"): review` };
  if (contradicted) return { ...base, status: "contested", reason: `the LinkedIn record says "${value}" but the company's own website says "${site.value}": review` };
  return { ...base, status: "source_backed", reason: `the company declares "${value}" on its LinkedIn record; its website neither confirms nor contradicts it` };
}

export function factsView(l: VerifyLead, criteria: readonly MissionCriterion[], record: StoredRecord | null, website: StoredWebsite | null, now?: Date,
  lisa: readonly EvidenceItem[] = []): FactsView {
  const matched = record?.identity === "match";
  const f = matched ? record!.facts : null;
  const lisaSize = lisa.find((e) => e.dimension === "company_size_band" && e.status === "proven") ?? null;
  return {
    headquarters: f?.hq
      ? { value: f.hq.text, country: f.hq.country, status: "verified", source: COMPANY_RECORD_ACTOR.key, observed_at: record!.observed_at }
      : { value: null, country: null, status: "unknown", source: null, observed_at: null,
        ...(l.providerLocation ? { note: `the provider's location "${l.providerLocation}" may be the contact's, not the company's headquarters` } : {}) },
    company_size: f?.sizeBand
      ? { value: f.sizeBand, status: "verified", source: COMPANY_RECORD_ACTOR.key, observed_at: record!.observed_at }
      : lisaSize ? { value: lisaSize.value, status: "verified", source: `${lisaSize.source.actor} (${lisaSize.source.url})`, observed_at: lisaSize.observed_at }
      : l.providerEmployees != null ? { value: l.providerEmployees, status: "provider_reported", source: "leadocean", observed_at: null } : { value: null, status: "unknown", source: null, observed_at: null },
    industry: industryStatus(l, criteria, record, website, now),
    business_model: website && matched
      ? { value: website.item ? String(website.item.value ?? "") : null, status: website.status, quote: website.quote, url: website.url, observed_at: website.observed_at, reason: website.reason }
      : { value: null, status: "not_checked", quote: null, url: null, observed_at: null, reason: matched ? "the website has not been read" : "the website is read only after the company record proves identity" },
  };
}

// ── execution ────────────────────────────────────────────────────────────────

export interface VerifyRunInput {
  workspaceId: string;
  planHash: string;
  criteriaHash: string;
  criteria: readonly MissionCriterion[];
  leads: readonly VerifyLead[];
  /** Approved, but rejected by the team since: nothing is bought, read by the model or written for them. */
  leaveOut?: ReadonlySet<string>;
  /** The Company Brain's mandatory exclusions, asked again once a record proves the headquarters. */
  exclusions?: CompanyExclusions | null;
  /** The APPROVED per-lead steps (from the signed token). A step not approved never runs. */
  approvedSteps: readonly { leadId: string; record: LeadPlan["record"]; website: LeadPlan["website"] }[];
  caps: { apifyUsd: number; modelUsd: number };
  /** Ledgered (reserve → settle; a settled key replays its items at $0), capped at caps.apifyUsd. */
  apify: ActorInvoker | null;
  cache: EvidenceCache | null;
  ground: Grounder | null;
  now: () => Date;
}

export interface LeadOutcome {
  leadId: string; accountId: string; name: string | null; domain: string | null;
  verification: CompanyVerification;
}

export interface VerifyRun {
  version: typeof VERIFY_VERSION;
  planHash: string;
  outcomes: LeadOutcome[];
  spend: { apifyUsd: number; modelUsd: number; modelCalls: number; leadoceanRecords: 0; firecrawlCalls: 0; basis: "worst_case_estimate" };
  stopped: string[];
  /** Provider steps that did not run or failed, each with its reason and next step. */
  problems: ProviderProblem[];
  cacheErrors: string[];
}

export async function runVerification(input: VerifyRunInput): Promise<VerifyRun> {
  const now = input.now;
  const out = input.leaveOut ?? new Set<string>();
  const at = now().toISOString();
  const needs = criteriaNeeds(input.criteria);
  const step = new Map(input.approvedSteps.map((s) => [s.leadId, s]));
  const cacheErrors: string[] = [];
  const stopped: string[] = [];
  const problems: ProviderProblem[] = [];
  const avail = new Map<string, Available>();
  for (const l of input.leads) {
    const a = await availableEvidence(l, input.workspaceId, needs, input.cache, now());
    cacheErrors.push(...a.cacheErrors);
    avail.set(l.leadId, a);
  }
  const hash24 = input.planHash.slice(0, 24);

  // 1 company records — only those the approval named, minus any that became available since.
  const recordTargets = input.leads.filter((l) => step.get(l.leadId)?.record === "buy" && !avail.get(l.leadId)!.record && l.linkedinUrl)
    .map((l) => ({ companyKey: l.leadId, linkedinUrl: l.linkedinUrl! }));
  const fresh = new Map<string, StoredRecord>();
  const recordStatus = new Map<string, { state: string; reason: string | null }>();
  let apifySpent = 0;
  if (recordTargets.some((t) => !out.has(t.companyKey))) {
    const run = await readCompanyRecordsCached(recordTargets, input.apify, {
      maxUsd: input.caps.apifyUsd, now: now(), idPrefix: `verify:${hash24}`, cache: input.cache, workspaceId: input.workspaceId, maxAgeDays: needs.recordMaxAgeDays, leaveOut: out,
    });
    apifySpent += run.spentUsd;
    if (run.stopped) {
      stopped.push(`company records: ${run.stopped}`);
      problems.push(providerProblem({ step: "company records", stopped: run.stopped, detail: run.detail ?? run.statuses.find((s) => s.reason && s.state !== "read")?.reason }));
    }
    cacheErrors.push(...run.cacheErrors);
    for (const s of run.statuses) recordStatus.set(s.companyKey, { state: s.state, reason: s.reason });
    for (const l of input.leads) {
      const ev = run.evidence.get(l.leadId);
      if (ev?.length) fresh.set(l.leadId, { evidence: ev, facts: run.facts.get(l.leadId) ?? null, observed_at: ev[0].observed_at, identity: evidenceIdentity(ev, idsOf(l)) });
    }
  }
  const recordOf = (l: VerifyLead): StoredRecord | null => fresh.get(l.leadId) ?? avail.get(l.leadId)!.record?.value ?? null;

  // 2 official websites — identity-matched only, inside the model cap.
  const maxModelCalls = Math.floor(input.caps.modelUsd / GROUNDING_WORST_USD + 1e-9);
  const wantSite = input.leads.filter((l) => {
    const s = step.get(l.leadId)?.website;
    return (s === "buy" || s === "if_identity_matches") && !avail.get(l.leadId)!.website && recordOf(l)?.identity === "match" && !!domainOf(l);
  });
  const siteTargets = wantSite.slice(0, maxModelCalls);
  // A company its own record now proves excluded gets no website or model reading.
  const noSite = new Set([...out, ...input.leads.filter((l) => brainHit(l, recordOf(l), input.exclusions)?.basis === "stated").map((l) => l.leadId)]);
  const readSites = siteTargets.some((l) => !noSite.has(l.leadId));
  const overCap = wantSite.slice(maxModelCalls).filter((l) => !out.has(l.leadId));
  if (overCap.length) stopped.push(`model cap: ${overCap.length} website reading(s) not run (cap $${input.caps.modelUsd})`);
  const freshSite = new Map<string, StoredWebsite>();
  let modelCalls = 0;
  let siteFailure: string | null = null;
  if (readSites && !input.ground) siteFailure = "the grounded model is not available on this deployment";
  else if (readSites && !input.apify) siteFailure = "Apify is not connected for this workspace";
  else if (readSites) {
    const ground: Grounder = async (registry, company) => {
      if (modelCalls >= maxModelCalls) return null;
      modelCalls++;
      return await input.ground!(registry, company);
    };
    const r = await checkBusinessModels(
      siteTargets.map((l) => ({ companyKey: l.leadId, name: l.name, domain: domainOf(l)!, linkedinUrl: l.linkedinUrl, description: recordOf(l)?.facts?.description ?? null })),
      "B2B", { fetchPages: apifyPageFetcher(input.apify, now), ground },
      { maxUsd: Math.max(0, input.caps.apifyUsd - apifySpent), idempotencyKey: `verify:${hash24}:website:${siteTargets.map((l) => l.leadId).sort().join(",")}`, missionId: null, now, leaveOut: noSite },
    );
    apifySpent += r.spentUsd;
    if (r.stopped) { stopped.push(`websites: ${r.stopped}`); problems.push(providerProblem({ step: "company websites", stopped: r.stopped })); siteFailure = r.stopped; }
    for (const f of r.findings) {
      const w = toStoredWebsite(f, at);
      // Only a reading that produced evidence is kept as evidence (and cached for reuse).
      freshSite.set(f.companyKey, w);
      const l = siteTargets.find((x) => x.leadId === f.companyKey)!;
      if (w.item && input.cache && domainOf(l)) {
        try { await input.cache.put({ workspaceId: input.workspaceId, slug: siteSlug(domainOf(l)!), evidence: [w.item], facts: w as unknown as CachedCompanyRecord["facts"], observedAt: w.observed_at }); }
        catch (e) { cacheErrors.push(`cache write: ${(e as Error)?.message ?? e}`); }
      }
    }
  }
  // A failed or empty reading never replaces a valid earlier one.
  const websiteOf = (l: VerifyLead): StoredWebsite | null => {
    const f = freshSite.get(l.leadId);
    const a = avail.get(l.leadId)!.website?.value ?? null;
    if (f?.item) return f;
    return a ?? f ?? null;
  };

  // 3 the verdict, on the merged evidence
  const outcomes: LeadOutcome[] = input.leads.filter((l) => !out.has(l.leadId)).map((l) => {
    const record = recordOf(l);
    const website = websiteOf(l);
    const a = avail.get(l.leadId)!;
    const hit = brainHit(l, record, input.exclusions);
    const q = qualifyWith(l, input.criteria, record, website, now(), a.lisa?.items ?? [], hit?.basis === "reported" ? [possibleExclusionHold(hit.label)] : []);
    const s = step.get(l.leadId);
    const rs = recordStatus.get(l.leadId);
    const steps: CompanyVerification["steps"] = [
      { step: "record", ...(fresh.has(l.leadId) ? { outcome: "bought" as const, reason: rs?.reason ?? null }
        : a.record ? { outcome: "reused" as const, reason: `${a.record.source} evidence observed ${a.record.value.observed_at.slice(0, 10)}` }
        : s?.record === "buy" ? { outcome: "failed" as const, reason: rs?.reason ?? "not read" }
        : s?.record === "impossible" ? { outcome: "skipped" as const, reason: "no LinkedIn company URL" }
        : a.lisa?.summary ? { outcome: "not_needed" as const, reason: `answered by ${a.lisa.summary}` }
        : { outcome: "not_needed" as const, reason: null }) },
      { step: "website", ...(freshSite.get(l.leadId)?.item ? { outcome: "bought" as const, reason: null }
        : a.website ? { outcome: "reused" as const, reason: `${a.website.source} reading observed ${a.website.value.observed_at.slice(0, 10)}` }
        : noSite.has(l.leadId) ? { outcome: "not_needed" as const, reason: "your Company Brain excludes this company" }
        : overCap.includes(l) ? { outcome: "skipped" as const, reason: "model cap reached" }
        : siteTargets.includes(l) ? { outcome: "failed" as const, reason: freshSite.get(l.leadId)?.reason ?? siteFailure ?? "not read" }
        : (s?.website === "buy" || s?.website === "if_identity_matches") ? { outcome: "skipped" as const, reason: record?.identity === "conflict" ? "identity conflict: website not read" : "identity not proven: website not read" }
        : s?.website === "impossible" ? { outcome: "skipped" as const, reason: "no domain or identity not proven" }
        : { outcome: "not_needed" as const, reason: null }) },
    ];
    const verification: CompanyVerification = {
      version: VERIFY_VERSION, verified_at: at, plan_hash: input.planHash, criteria_hash: input.criteriaHash,
      record, website, facts: factsView(l, input.criteria, record, website, now(), a.lisa?.items ?? []),
      eligibility: q.eligibility, verdict: verdictOf(q.eligibility), checks: q.checks, remaining_gaps: openGaps(q), steps,
    };
    // A MANDATORY EXCLUSION, established: rejected whatever else is proven.
    if (hit?.basis === "stated") {
      verification.verdict = "rejected";
      verification.eligibility = "ineligible";
      if (!verification.checks.some((c) => c.dimension === "exclusion" && c.result === "fail")) {
        verification.checks = [...verification.checks, { criterion_id: "brain:exclusion:company", dimension: "exclusion", result: "fail", reason: `your Company Brain excludes it (${hit.label})`, actor: null, evidence: [] }];
      }
    }
    // CONTESTED EVIDENCE IS A REVIEW, whatever the engine concluded from the parts.
    if (verification.facts.industry.status === "contested" && verification.verdict === "qualified") {
      verification.verdict = "pending";
      verification.remaining_gaps.push({ criterion_id: "evidence:industry", dimension: "industry", reason: verification.facts.industry.reason });
    }
    return { leadId: l.leadId, accountId: l.accountId, name: l.name, domain: domainOf(l), verification };
  });
  return {
    version: VERIFY_VERSION, planHash: input.planHash, outcomes,
    spend: { apifyUsd: r6(apifySpent), modelUsd: r6(modelCalls * GROUNDING_WORST_USD), modelCalls, leadoceanRecords: 0, firecrawlCalls: 0, basis: "worst_case_estimate" },
    stopped, problems, cacheErrors,
  };
}

function toStoredWebsite(f: BusinessModelFinding, at: string): StoredWebsite {
  return { item: f.item, status: f.status, quote: f.quote, url: f.url, observed_at: f.item?.observed_at ?? f.fetchedAt ?? at, reason: f.reason };
}

// ── hashing (binds the approval) ─────────────────────────────────────────────

async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The criteria VERSION an approval binds: what each hard and soft criterion asks, in a stable order. */
export async function criteriaHash(criteria: readonly MissionCriterion[]): Promise<string> {
  const norm = [...criteria].map((c) => ({ id: c.id, kind: c.kind, dimension: c.dimension, value: c.value, source: c.source, status: c.status }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return await sha256(JSON.stringify(norm));
}

/** The plan hash: workspace, the exact leads, the criteria version, every step and both caps. */
export async function verifyPlanHash(p: { workspaceId: string; leadIds: readonly string[]; criteriaHash: string; steps: readonly { leadId: string; record: string; website: string }[]; caps: { apifyUsd: number; modelUsd: number } }): Promise<string> {
  return await sha256(JSON.stringify({
    v: VERIFY_VERSION, ws: p.workspaceId, leads: [...p.leadIds].sort(), criteria: p.criteriaHash,
    steps: [...p.steps].map((s) => [s.leadId, s.record, s.website]).sort((a, b) => a[0].localeCompare(b[0])),
    caps: [r6(p.caps.apifyUsd), r6(p.caps.modelUsd)],
  }));
}

// ── lead status follows the verdict ──────────────────────────────────────────

/** Statuses the pipeline owns. A human's own status (watch, archived, deprioritized…) is never overwritten. */
export const PIPELINE_STATUSES: ReadonlySet<string> = new Set(["new", "qualified", "rejected"]);

export function statusForVerdict(v: Verdict, current: string | null | undefined): string {
  const c = String(current ?? "new");
  if (!PIPELINE_STATUSES.has(c)) return c;
  return v === "qualified" ? "qualified" : v === "rejected" ? "rejected" : "new";
}
