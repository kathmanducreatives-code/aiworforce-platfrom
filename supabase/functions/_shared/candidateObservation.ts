// LEAD V2 P4 — ONE SHAPE FOR EVERYTHING A ROUTE SAYS ABOUT A COMPANY.
//
// Before P4 each discovery branch wrote a `NormalizedHiringCompany` straight
// into the pool, and the first writer won: `source_provenance` was one string,
// so a company found by the job route and again by a profile route kept one
// source and lost the other's evidence. Canary 2a215d44 could say which actor
// found an employer only by reading the provider attempts.
//
// A CandidateObservation is one route's statement about one company, carrying
// the route, actor, provider call, plan version and source record, plus the
// facts as EvidenceItems in the frozen plan's model (dimension / status /
// method / source / validity). Observations are never merged into each other;
// the union (`entityResolution.ts`) groups them under one canonical company and
// the evidence graph (`evidenceGraph.ts`) reads every one of them.
//
// GPT never writes an observation. Every item here is a provider field or a
// deterministic derivation of one. Pure.

import { usableHeadcount } from "./headcountValue.ts";
import { sha256Hex } from "./providerInputFingerprint.ts";
import type { NormalizedHiringCompany, NormalizedHiringJob } from "./hiringActorNormalizers.ts";
import { normalizeCompanyLinkedInUrl, normalizeWebsite } from "./structuredCompanyEnrichment.ts";
import {
  authorityForEvidence, authorityRecord, statusForAuthority,
  type AuthorityClaim, type AuthorityField, type AuthorityQuality,
} from "./evidenceAuthority.ts";

export const CANDIDATE_OBSERVATION_VERSION = "candidate-observation-v1" as const;

/** The frozen plan's evidence dimensions (LEAD_V2_SIGNAL_FIRST_FINAL_IMPLEMENTATION_PLAN, Evidence Model). */
export type EvidenceDimension =
  | "identity" | "geography" | "industry" | "business_model"
  /** An EXACT staff count. No catalogued source proves one (companySize.ts). */
  | "headcount"
  /** The company's DECLARED size band — what an "N–M employees" criterion reads. */
  | "company_size_band"
  /** LinkedIn associated members. Informational: never a size fact. */
  | "linkedin_member_count"
  | "headcount_growth"
  | "funding" | "company_stage" | "hiring" | "job" | "team_composition" | "marketing_function"
  | "founder_led_gtm" | "product_launch" | "expansion" | "leadership_change" | "technology" | "web_claim";

export type EvidenceStatus = "proven" | "disproven" | "plausible" | "unknown";
export type EvidenceMethod = "provider_field" | "deterministic_derivation" | "model_extraction";
export type EvidenceOrigin = "lead_mission" | "signals" | "enrichment" | "web";

export interface EvidenceItem {
  /** Same provider row's structured offices, kept apart from its HQ claim. */
  geography_presence?: { value: string; status: EvidenceStatus; authority: EvidenceItem["authority"] };
  evidence_id: string;
  /** Null until the union assigns the canonical company. */
  company_key: string | null;
  dimension: EvidenceDimension;
  value: unknown;
  status: EvidenceStatus;
  source: {
    provider: string;
    actor: string;
    /** The ONE paid call this item came from. Null when none — or when several did (see below). */
    provider_call_id: string | null;
    /**
     * Every paid call the item rests on, when that is more than the single call
     * above can say — a verdict derived from two purchases names both. Absent on
     * single-source items.
     */
    provider_call_ids?: string[];
    url: string | null;
    excerpt: string | null;
  };
  method: EvidenceMethod;
  /** When WE saw it (a fetch, a provider read). Never the date the event happened. */
  observed_at: string;
  /**
   * Q2 — when the EVENT happened, as the source dates it (a posting's date, an
   * article's publication, a round's announcement). Absent when the source
   * gives none. A customer's time window is judged against this, never
   * against `observed_at`.
   */
  occurred_at?: string | null;
  valid_until: string | null;
  confidence: "high" | "medium" | "low";
  derived_from: string[];
  mission_id: string | null;
  origin: EvidenceOrigin;
  /**
   * How the status was decided: the claim the fact was weighed for, the
   * authority it earned, and the rule (`evidenceAuthority`). Absent on items
   * whose status is decided elsewhere (a verdict, a derivation).
   */
  authority?: {
    version: string;
    claim: string;
    level: "proven" | "plausible" | "insufficient";
    rule: string;
    reason: string;
  };
  /**
   * P5.2 — the assessment that produced a model-extracted item, carried so
   * eligibility can say what a claim rests on. Absent on provider fields.
   */
  assessment?: {
    /** The grounder's verdict on the WHOLE company — recorded, not used as proof. */
    decision: "pass" | "review" | "fail";
    grounding_score: number;
    validated_claims: number;
    /** The business-model claim's own decision (`businessModelDecision`). This is what proves. */
    business_model_decision?: "accepted" | "review";
    business_model_reasons?: string[];
    /** The business-model facets the quotes state (`statedFacets`) — the proof, itemised. */
    business_model_facets?: string[];
    /** The verified quotes those facets were read from, bounded (`businessModelDecision.quotes`). */
    business_model_quotes?: Array<{ claim_type: string; evidence_id: string; excerpt: string }>;
  };
}

/** What a source says the company IS, before resolution decides which company that is. */
export interface EntityHint {
  /** Namespaced provider ids ("li_company:123", "yc:705"). */
  external_ids: string[];
  linkedin_company_url: string | null;
  domain: string | null;
  website: string | null;
  name: string | null;
  country: string | null;
}

export interface ObservationContext {
  capability: string;
  actor_key: string;
  /** "apify", "firecrawl", "engine". */
  provider: string;
  route_id: string | null;
  plan_version: number | null;
  provider_call_id: string | null;
  mission_id: string | null;
  observed_at: string;
  origin?: EvidenceOrigin;
}

export interface CandidateObservation {
  version: typeof CANDIDATE_OBSERVATION_VERSION;
  observation_id: string;
  capability: string;
  actor_key: string;
  provider: string;
  route_id: string | null;
  plan_version: number | null;
  provider_call_id: string | null;
  source_record_id: string | null;
  source_url: string | null;
  observed_at: string;
  entity_hint: EntityHint;
  evidence: EvidenceItem[];
}

const DAY = 86_400_000;
/** How long a fact of this kind stays true enough to act on. Null = durable. */
export const EVIDENCE_VALIDITY_DAYS: Readonly<Partial<Record<EvidenceDimension, number>>> = Object.freeze({
  job: 30, hiring: 30, headcount: 90, company_size_band: 90, linkedin_member_count: 90, headcount_growth: 90, funding: 365, company_stage: 365,
  team_composition: 90, marketing_function: 90, product_launch: 90, expansion: 180,
  leadership_change: 180, technology: 180, web_claim: 180,
});

function validUntil(dim: EvidenceDimension, observedAt: string): string | null {
  const days = EVIDENCE_VALIDITY_DAYS[dim];
  const t = Date.parse(observedAt);
  return days == null || !Number.isFinite(t) ? null : new Date(t + days * DAY).toISOString();
}

const str = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t ? t : null;
};

/** "https://www.acme.com/about" → "acme.com". Null for anything not a website. */
export function domainOf(v: unknown): string | null {
  const w = normalizeWebsite(v) ?? (str(v) && !/\s/.test(String(v)) ? `https://${String(v).replace(/^https?:\/\//i, "")}` : null);
  if (!w) return null;
  const host = w.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0].toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
}

/** The last comma part of a headquarters string, when it reads as a country. */
function countryOf(geography: string | null): string | null {
  if (!geography) return null;
  const last = geography.split(",").map((x) => x.trim()).filter(Boolean).pop() ?? "";
  if (/^(us|usa|united states( of america)?)$/i.test(last)) return "US";
  if (/^[A-Z]{2}$/.test(last)) return last;
  return last.length >= 3 && last.length <= 40 ? last.toLowerCase() : null;
}

function item(
  ctx: ObservationContext, dimension: EvidenceDimension, value: unknown,
  o: {
    status: EvidenceStatus; method?: EvidenceMethod; confidence: EvidenceItem["confidence"];
    url?: string | null; excerpt?: string | null; derived_from?: string[]; source_record_id?: string | null;
    authority?: EvidenceItem["authority"];
    geography_presence?: EvidenceItem["geography_presence"];
    occurred_at?: string | null;
  },
): EvidenceItem {
  const source = {
    provider: ctx.provider, actor: ctx.actor_key, provider_call_id: ctx.provider_call_id,
    url: o.url ?? null, excerpt: o.excerpt ? o.excerpt.slice(0, 280) : null,
  };
  return {
    evidence_id: `ev_${sha256Hex(JSON.stringify([ctx.actor_key, ctx.provider_call_id, o.source_record_id ?? null, dimension, value, o.url ?? null])).slice(0, 24)}`,
    company_key: null, dimension, value, status: o.status, source,
    method: o.method ?? "provider_field", observed_at: ctx.observed_at,
    valid_until: validUntil(dimension, ctx.observed_at), confidence: o.confidence,
    derived_from: o.derived_from ?? [], mission_id: ctx.mission_id, origin: ctx.origin ?? "lead_mission",
    ...(o.authority ? { authority: o.authority } : {}),
    ...(o.geography_presence ? { geography_presence: o.geography_presence } : {}),
    ...(o.occurred_at ? { occurred_at: o.occurred_at } : {}),
  };
}

export function entityHintFromCompany(c: NormalizedHiringCompany): EntityHint {
  const li = normalizeCompanyLinkedInUrl(c.linkedin_company_url);
  const website = normalizeWebsite(c.website);
  return {
    external_ids: c.external_source_id && !/:unknown$/.test(c.external_source_id) ? [c.external_source_id] : [],
    linkedin_company_url: li,
    domain: domainOf(c.canonical_domain) ?? domainOf(c.website),
    website,
    name: str(c.company_name),
    country: countryOf(c.geography),
  };
}

/**
 * One route's statement about one company, from the normalized row the engine
 * already builds. `jobs` are the open roles the same row carried.
 */
export function observationFromCompany(
  c: NormalizedHiringCompany, ctx: ObservationContext, jobs: readonly NormalizedHiringJob[] = [],
): CandidateObservation {
  const hint = entityHintFromCompany(c);
  const rec = c.raw_ref?.source_id != null ? String(c.raw_ref.source_id) : null;
  const trust = c.field_trust ?? {};
  const ev: EvidenceItem[] = [];
  const base = { source_record_id: rec };
  if (hint.linkedin_company_url || hint.domain) {
    ev.push(item(ctx, "identity", {
      linkedin_company_url: hint.linkedin_company_url, domain: hint.domain, name: hint.name,
    }, { ...base, status: "proven", confidence: hint.linkedin_company_url ? "high" : "medium", url: hint.linkedin_company_url ?? hint.website }));
  }
  // ── STATUS IS THE AUTHORITY LAYER'S, NOT THIS ADAPTER'S ─────────────────
  //
  // This function reports WHAT the row says and which field said it; how much
  // that proves for the claim the dimension answers is `authorityForEvidence`.
  // A discovery row (company search, job search, a YC record) proves none of
  // these — no rule names it — and the company record read after identity
  // resolution proves exactly what its rules allow.
  // Judged AS OF the observation (its own clock, never the reader's): what a record proved when it
  // was read does not depend on when the code runs. Whether it is still fresh NOW is the evidence
  // graph's call (`isStale` against `valid_until`), so an old observation never speaks for today.
  const observedAt = Number.isFinite(Date.parse(ctx.observed_at)) ? new Date(ctx.observed_at) : undefined;
  const weigh = (claim: AuthorityClaim, field: AuthorityField, quality: AuthorityQuality = {}) =>
    authorityForEvidence({ claim, source: ctx.actor_key, field, observed_at: ctx.observed_at, quality, ...(observedAt ? { now: observedAt } : {}) });
  if (c.geography) {
    const entries = c.location_entries ?? [];
    // A COMPANY IS WHERE IT IS HEADQUARTERED. When the provider flags exactly one
    // location as headquarters, that location is the geography the hard claim
    // reads. The office list used to be the value, so a Toronto-headquartered
    // company with an Austin office passed a hard US requirement (quality run
    // T07): the joined text "Toronto…; Austin, TX, United States" mentions the US.
    const hq = entries.filter((e) => e.is_headquarters);
    if (hq.length === 1) {
      const a = weigh("headquarters", "headquarters_flag", { single_headquarters_flag: true });
      const presence = weigh("country", "location_entries", {
        structured_country: entries.length > 0 && entries.every((e) => !!e.country),
      });
      ev.push(item(ctx, "geography", hq[0].text, {
        ...base, status: statusForAuthority(a.authority), authority: authorityRecord(a),
        geography_presence: { value: c.geography, status: statusForAuthority(presence.authority), authority: authorityRecord(presence) },
        confidence: a.authority === "proven" ? "high" : "medium",
      }));
    } else {
      // NO SINGLE HEADQUARTERS FLAG: PRESENCE, as before — the rendered list of
      // every office. Proving needs each entry's structured country, so nothing
      // is read from text.
      const a = weigh("country", "location_entries", {
        structured_country: entries.length > 0 && entries.every((e) => !!e.country),
      });
      ev.push(item(ctx, "geography", c.geography, {
        ...base, status: statusForAuthority(a.authority), authority: authorityRecord(a),
        confidence: a.authority === "proven" ? "high" : trust.geography === "direct" ? "high" : "medium",
      }));
    }
  }
  // ── SIZE: THE DECLARED BAND, AND ONLY THE BAND ──────────────────────────
  //
  // Two LinkedIn numbers, two facts (companySize.ts). The band answers a size
  // criterion; the associated-member count is kept as its own dimension so it
  // can be shown and ranked on, and so nothing can mistake it for staff.
  if (c.company_size_band) {
    const a = weigh("company_size", "declared_size_band");
    ev.push(item(ctx, "company_size_band", c.company_size_band, {
      ...base, status: statusForAuthority(a.authority), authority: authorityRecord(a),
      confidence: a.authority === "proven" ? "high" : "medium",
    }));
  }
  if (usableHeadcount(c.linkedin_associated_member_count) != null) {
    const a = weigh("associated_members", "associated_member_count");
    ev.push(item(ctx, "linkedin_member_count", c.linkedin_associated_member_count, {
      ...base, status: statusForAuthority(a.authority), authority: authorityRecord(a),
      confidence: a.authority === "proven" ? "high" : "medium",
    }));
  }
  if (c.provider_industry) {
    // A taxonomy label: plausible here, in every flow. Only verifying an existing lead lifts the
    // declared industry on its identity-matched company record to source-backed
    // (evidenceAuthority `li_record_declared_industry`, leadPipeline/verifyExisting.ts).
    const a = weigh("industry", "industry_taxonomy");
    ev.push(item(ctx, "industry", c.provider_industry, {
      ...base, status: statusForAuthority(a.authority), authority: authorityRecord(a), confidence: a.authority === "proven" ? "medium" : "low",
    }));
  }
  const cohort = c.startup_evidence && typeof c.startup_evidence === "object"
    ? str((c.startup_evidence as Record<string, unknown>).batch) : null;
  if (cohort) {
    ev.push(item(ctx, "company_stage", { cohort: "y_combinator", batch: cohort }, { ...base, status: "proven", confidence: "high" }));
  }
  for (const j of jobs.slice(0, 3)) {
    ev.push(item(ctx, "job", { title: j.title, posted_date: j.posted_date, location: j.location }, {
      status: "proven", confidence: "high", url: j.job_url, excerpt: j.title, source_record_id: j.job_id,
    }));
  }
  if (c.hiring_status === true) {
    ev.push(item(ctx, "hiring", true, {
      ...base, status: "proven", confidence: jobs.length > 0 ? "high" : "medium",
      method: jobs.length > 0 ? "deterministic_derivation" : "provider_field",
      derived_from: jobs.slice(0, 5).map((j) => j.job_url ?? j.job_id ?? "").filter(Boolean),
    }));
  }
  return {
    version: CANDIDATE_OBSERVATION_VERSION,
    observation_id: `obs_${sha256Hex(JSON.stringify([ctx.route_id, ctx.actor_key, ctx.provider_call_id, rec, hint.linkedin_company_url, hint.domain, hint.name])).slice(0, 24)}`,
    capability: ctx.capability, actor_key: ctx.actor_key, provider: ctx.provider,
    route_id: ctx.route_id, plan_version: ctx.plan_version, provider_call_id: ctx.provider_call_id,
    source_record_id: rec, source_url: hint.linkedin_company_url ?? hint.website,
    observed_at: ctx.observed_at, entity_hint: hint, evidence: ev,
  };
}

/** A web page's deterministic claim about a company (e.g. a careers page naming a role). */
export function observationFromWebClaim(
  hint: EntityHint, ctx: ObservationContext,
  claim: {
    dimension: EvidenceDimension; value: unknown; url: string; excerpt: string | null; method: EvidenceMethod;
    confidence: EvidenceItem["confidence"];
    /** The event's own date, when the page states one (Q2). */
    occurred_at?: string | null;
  },
): CandidateObservation {
  const ev = item({ ...ctx, origin: ctx.origin ?? "web" }, claim.dimension, claim.value, {
    status: claim.method === "model_extraction" ? "plausible" : "proven",
    method: claim.method, confidence: claim.confidence, url: claim.url, excerpt: claim.excerpt,
    source_record_id: claim.url, occurred_at: claim.occurred_at ?? null,
  });
  return {
    version: CANDIDATE_OBSERVATION_VERSION,
    observation_id: `obs_${sha256Hex(JSON.stringify([ctx.route_id, ctx.actor_key, ctx.provider_call_id, claim.url, claim.dimension])).slice(0, 24)}`,
    capability: ctx.capability, actor_key: ctx.actor_key, provider: ctx.provider,
    route_id: ctx.route_id, plan_version: ctx.plan_version, provider_call_id: ctx.provider_call_id,
    source_record_id: claim.url, source_url: claim.url, observed_at: ctx.observed_at,
    entity_hint: hint, evidence: [ev],
  };
}

/** Bounds an observation for a checkpoint: facts kept, excerpts already capped. */
export function compactObservation(o: CandidateObservation, maxEvidence = 8): CandidateObservation {
  return o.evidence.length <= maxEvidence ? o : { ...o, evidence: o.evidence.slice(0, maxEvidence) };
}

const DAY_MS = 86_400_000;

/**
 * Q2 — IS THIS EVENT INSIDE THE CUSTOMER'S WINDOW?
 *
 * Judged on the event's own date (`occurred_at`), never on when it was
 * fetched or observed. A missing or unparseable date, or one more than a day
 * in the future, is NOT inside any window: it answers `unknown`, not `pass`.
 */
export function eventWithinWindow(
  occurredAt: string | null | undefined, days: number, now: number = Date.now(),
): { inside: boolean; reason: string } {
  if (!occurredAt) return { inside: false, reason: "the event's own date is not established" };
  const t = Date.parse(occurredAt);
  if (!Number.isFinite(t)) return { inside: false, reason: `the event date "${occurredAt}" cannot be read` };
  if (t > now + DAY_MS) return { inside: false, reason: `the event date ${occurredAt} is in the future` };
  const age = Math.floor((now - t) / DAY_MS);
  return age <= days
    ? { inside: true, reason: `dated ${occurredAt.slice(0, 10)}, inside the ${days}-day window` }
    : { inside: false, reason: `dated ${occurredAt.slice(0, 10)}, ${age} days ago — outside the ${days}-day window` };
}
