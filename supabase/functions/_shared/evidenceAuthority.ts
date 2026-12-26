// HOW STRONG IS THIS FACT, FOR THIS CLAIM?
//
// A normalized provider field is not "proven" or "plausible" in itself. The
// same LinkedIn company record carries the company's own declared size band —
// its statement of how big it is — and a free-text
// description that says nothing a hard business-model rule may rest on. Status
// was decided inside the adapter (`observationFromCompany`) as one blanket
// verdict per dimension, so every LinkedIn fact was `plausible` and no hard
// profile criterion could ever pass: canary 6e4a93b9 left 3CX pending on
// "headcount 184 is advisory, not proven".
//
// This module owns that judgement, and nothing else does:
//
//   provider observation → normalized field (adapters: facts only)
//     → authorityForEvidence(claim, source, field, observed_at, quality)
//     → EvidenceItem status               (this module)
//     → PASS / FAIL / PENDING             (candidateEligibility: grounding)
//
// ── THE RULES ──────────────────────────────────────────────────────────────
//
// Authority is never "provider === LinkedIn → proven". It is a row in
// AUTHORITY_RULES naming the SOURCE, the FIELD and the CLAIM together, plus the
// quality the fact must have. Anything not named is at most `plausible`, and a
// field that does not speak to the claim at all is `insufficient`.
//
// DISCOVERY STAYS DISCOVERY. The company-search, job-search and YC directory
// rows are candidate generation: they appear in no proving rule, so a search
// result alone can never make a company eligible. Facts are proven by the
// record read AFTER identity resolution (company details by canonical URL), by
// the canonical funding pair, by job evidence, or by a grounded website read.
//
// FRESHNESS is the canonical validity table (`EVIDENCE_VALIDITY_DAYS`), not a
// second copy: a proving fact older than its dimension's validity is
// `plausible`, and the evidence graph retires it as stale once `valid_until`
// passes.
//
// Pure. No network, no clock beyond the caller's `now`.

import { EVIDENCE_VALIDITY_DAYS, type EvidenceDimension, type EvidenceItem } from "./candidateObservation.ts";

export const EVIDENCE_AUTHORITY_VERSION = "evidence-authority-v1" as const;

export type EvidenceAuthority = "proven" | "plausible" | "insufficient";

/**
 * The claims a fact can be weighed for.
 *
 * `company_size` — "the company has N–M employees": answered by a DECLARED
 * size band. `headcount` — an EXACT staff count ("exactly 27 employees"): no
 * catalogued source reports staff, so nothing proves it. `associated_members`
 * — how many LinkedIn members list the company: informational, and never a
 * size claim (companySize.ts).
 */
export type AuthorityClaim =
  | "country" | "headquarters" | "headcount" | "company_size" | "associated_members"
  | "industry" | "business_model" | "funding_stage" | "recently_funded" | "open_role";

/** What a normalized fact IS — not where it came from. */
export type AuthorityField =
  /** Structured company locations (offices). Presence, never headquarters. */
  | "location_entries"
  /** The provider's own headquarters flag, on exactly one location. */
  | "headquarters_flag"
  /** The company's own declared size band (LinkedIn About tab, `employeeCountRange`). */
  | "declared_size_band"
  /**
   * LinkedIn associated members (`employeeCount`): members who list the company
   * as a current position. Speaks to NO size claim — not staff, not a band.
   */
  | "associated_member_count"
  /** A provider industry taxonomy label / id. */
  | "industry_taxonomy"
  /** Self-description text on a profile: description, tagline, specialties. */
  | "profile_text"
  /** A business-model statement checked against the company's own website text. */
  | "grounded_statement"
  /** A dated funding record (rounds, completeness). */
  | "funding_record"
  /** An open job posting. */
  | "job_posting"
  /**
   * LISA V2.2: a company-level fact LISA read from an original source and validated against the page
   * (verbatim passage + URL; lisa/eventFacts.ts). Company/global scope only — a site's headcount never.
   */
  | "grounded_company_statement";

/** The evidence dimension each claim is read from — whose validity applies. */
const CLAIM_DIMENSION: Readonly<Record<AuthorityClaim, EvidenceDimension>> = Object.freeze({
  country: "geography", headquarters: "geography", headcount: "headcount",
  company_size: "company_size_band", associated_members: "linkedin_member_count", industry: "industry", business_model: "business_model",
  funding_stage: "funding", recently_funded: "funding", open_role: "hiring",
});

/** Which claims a field can speak to AT ALL. Anything else is `insufficient`. */
const FIELD_SPEAKS_TO: Readonly<Record<AuthorityField, readonly AuthorityClaim[]>> = Object.freeze({
  location_entries: ["country"],
  headquarters_flag: ["headquarters", "country"],
  // A band answers a band claim. It never answers an exact staff count.
  declared_size_band: ["company_size"],
  // Members are not staff: this field speaks to size in NO form.
  associated_member_count: ["associated_members"],
  industry_taxonomy: ["industry"],
  profile_text: ["business_model", "industry"],
  grounded_statement: ["business_model", "industry"],
  funding_record: ["funding_stage", "recently_funded"],
  job_posting: ["open_role"],
  grounded_company_statement: ["company_size", "industry"],
});

export interface AuthorityQuality {
  /** Every entry carries a structured country, so the country is read, not guessed. */
  structured_country?: boolean;
  /** Exactly one entry is flagged headquarters by the provider. */
  single_headquarters_flag?: boolean;
  /** The grounder's own decision on a website statement. */
  grounding?: "accepted" | "review";
  /**
   * The record was read for VERIFYING an existing lead, and its identity item names that lead
   * (leadPipeline/verifyExisting.ts `verifyRecordEvidence`). Never set by discovery.
   */
  verify_identity_matched?: boolean;
  /**
   * The declared industry on an identity-proven company record AND a verbatim statement on the website that
   * record names agree (leadPipeline/industryEvidence.ts). Set only there, and only behind its own switch.
   */
  two_source_industry?: boolean;
  /**
   * LISA V2.2: the fact is about the WHOLE company (scope company/global), its passage was found verbatim
   * on the page, it is not contradicted by another source, and its company is the lead's (same domain, or
   * the same name with no conflicting domain). Set only by leadPipeline/lisaHeldEvidence.ts.
   */
  lisa_company_grounded?: boolean;
}

/** One proving rule: this source's field proves this claim, given this quality. */
interface AuthorityRule {
  id: string;
  sources: readonly string[];
  field: AuthorityField;
  claims: readonly AuthorityClaim[];
  requires?: (q: AuthorityQuality) => boolean;
  why: string;
}

/**
 * The company record read by canonical LinkedIn URL AFTER identity resolution.
 * Not the company-search or job-search row: those are discovery.
 */
const COMPANY_RECORD = ["apify_linkedin_company_details"] as const;
const FUNDING_PAIR = ["apify_funding_atomus", "apify_funding_pvalyou", "funding_corroboration"] as const;

export const AUTHORITY_RULES: readonly AuthorityRule[] = Object.freeze([
  { id: "li_record_declared_size_band", sources: COMPANY_RECORD, field: "declared_size_band", claims: ["company_size"],
    why: "the company's own declared size band on its LinkedIn record (About tab) — a band, not a staff count" },
  { id: "li_record_associated_members", sources: COMPANY_RECORD, field: "associated_member_count", claims: ["associated_members"],
    why: "LinkedIn's count of members who list the company as a current position — not staff, and no size claim" },
  { id: "li_record_structured_country", sources: COMPANY_RECORD, field: "location_entries", claims: ["country"],
    requires: (q) => q.structured_country === true,
    why: "structured company locations, each with its country — presence in a market, not headquarters" },
  { id: "li_record_flagged_headquarters", sources: COMPANY_RECORD, field: "headquarters_flag", claims: ["headquarters", "country"],
    requires: (q) => q.single_headquarters_flag === true,
    why: "exactly one location flagged headquarters by the provider" },
  // SOURCE-BACKED, NOT CORROBORATED (owner decision 2026-12-05) — VERIFY FLOW ONLY (owner
  // decision 2026-12-08). When ATLAS verifies a lead it already found, the company's own declared
  // LinkedIn industry, on the record read by canonical URL and identity-matched to that lead, may
  // establish its industry classification. Discovery never sets `verify_identity_matched`: there
  // the label stays plausible, exactly as before, and the per-workspace record cache stores it
  // plausible for both flows (verifyExisting re-weighs it at use). It is ONE
  // source: "corroborated" needs the company's own website to agree (leadPipeline/verifyExisting.ts
  // `industryStatus`). A taxonomy label still never decides WHO the company sells to, so a
  // consumer exclusion is answered by business-model evidence, never by this rule
  // (candidateEligibility `screenWorkspaceExclusion`).
  { id: "li_record_declared_industry", sources: COMPANY_RECORD, field: "industry_taxonomy", claims: ["industry"],
    requires: (q) => q.verify_identity_matched === true,
    why: "source-backed: the company's own declared industry on its identity-matched LinkedIn record (one source, not independently corroborated)" },
  // TWO SOURCES (2026-12-26; default off, needs owner sign-off): the record's label AND the company's own
  // website, about the same company. The only rule that lets DISCOVERY prove an industry.
  { id: "two_source_industry", sources: COMPANY_RECORD, field: "industry_taxonomy", claims: ["industry"],
    requires: (q) => q.two_source_industry === true,
    why: "two sources agree: the industry declared on the company's identity-proven record and a verbatim statement on its own website" },
  { id: "grounded_website_statement", sources: ["grounded_evidence_evaluation", "firecrawl"], field: "grounded_statement",
    claims: ["business_model", "industry"], requires: (q) => q.grounding === "accepted",
    why: "the company's own website text, quoted and verified by the grounder" },
  { id: "canonical_funding_pair", sources: FUNDING_PAIR, field: "funding_record", claims: ["funding_stage", "recently_funded"],
    why: "the canonical funding route (atomus completeness, pvalyou citation)" },
  { id: "job_evidence", sources: ["apify_linkedin_job_search", "apify_yc_companies_memo23", "job_board"], field: "job_posting",
    claims: ["open_role"], why: "a dated open job posting" },
  // LISA V2.2 · EVIDENCE REUSE (2026-12-09; needs owner sign-off like the rules above). ATLAS verification
  // may reuse what LISA already read: a company-wide size or industry stated in an original source, quoted
  // verbatim, for the SAME company. Only for verification of an existing lead; never discovery.
  { id: "lisa_grounded_company_statement", sources: ["lisa_source_read"], field: "grounded_company_statement", claims: ["company_size", "industry"],
    requires: (q) => q.lisa_company_grounded === true && q.verify_identity_matched === true,
    why: "a company-wide fact LISA read from an original source, quoted verbatim, about this same company" },
]);

/**
 * Sources that cannot speak to a claim WHATEVER field they carry.
 *
 * A company profile is not a funding history and not a job board: whatever a
 * LinkedIn record says about rounds or openings is a snapshot of a profile, not
 * evidence of an event. The canonical routes (the funding pair, job evidence)
 * answer those claims; the record is `insufficient` for them.
 */
export const SOURCE_CANNOT_SPEAK: readonly { sources: readonly string[]; claims: readonly AuthorityClaim[]; why: string }[] =
  Object.freeze([
    { sources: [...COMPANY_RECORD, "apify_linkedin_company_search"], claims: ["funding_stage", "recently_funded"],
      why: "a company profile is not a funding history; the canonical funding route answers this" },
    { sources: [...COMPANY_RECORD, "apify_linkedin_company_search"], claims: ["open_role"],
      why: "a company profile is not a job posting; canonical job evidence answers this" },
  ]);

export interface AuthorityInput {
  claim: AuthorityClaim;
  /** The actor/source key that produced the fact (`EvidenceItem.source.actor`). */
  source: string;
  field: AuthorityField;
  observed_at: string | null;
  quality?: AuthorityQuality;
  now?: Date;
}

export interface AuthorityDecision {
  version: typeof EVIDENCE_AUTHORITY_VERSION;
  claim: AuthorityClaim;
  authority: EvidenceAuthority;
  /** The rule that proved it, or why none did. */
  rule: string;
  reason: string;
  /** When a proving fact stops proving, by the canonical validity table. Null = durable. */
  valid_until: string | null;
}

const DAY = 86_400_000;

/**
 * How strong this normalized fact is for this claim.
 *
 * `insufficient` — the field does not speak to the claim (company enrichment
 * for a funding stage). `plausible` — it speaks, but no rule lets it prove
 * (a LinkedIn industry label, a discovery row's size band, a stale fact).
 * `proven` — a named rule's source, field, claim and quality all hold, and the
 * fact is within its validity.
 */
export function authorityForEvidence(i: AuthorityInput): AuthorityDecision {
  const q = i.quality ?? {};
  const dim = CLAIM_DIMENSION[i.claim];
  const days = EVIDENCE_VALIDITY_DAYS[dim];
  const observed = i.observed_at ? Date.parse(i.observed_at) : NaN;
  const valid_until = days == null || !Number.isFinite(observed) ? null : new Date(observed + days * DAY).toISOString();
  const base = { version: EVIDENCE_AUTHORITY_VERSION, claim: i.claim, valid_until };

  const mute = SOURCE_CANNOT_SPEAK.find((m) => m.sources.includes(i.source) && m.claims.includes(i.claim));
  if (mute) {
    return { ...base, authority: "insufficient", rule: "source_cannot_speak_to_claim", reason: mute.why };
  }
  if (!FIELD_SPEAKS_TO[i.field]?.includes(i.claim)) {
    return { ...base, authority: "insufficient", rule: "field_does_not_speak_to_claim",
      reason: `${i.field} says nothing about ${i.claim}` };
  }
  // Several rules may cover one field: the one whose quality holds decides; otherwise the first explains why not.
  const rules = AUTHORITY_RULES.filter((r) =>
    r.field === i.field && r.claims.includes(i.claim) && r.sources.includes(i.source));
  const rule = rules.find((r) => !r.requires || r.requires(q)) ?? rules[0];
  if (!rule) {
    return { ...base, authority: "plausible", rule: "no_proving_rule",
      reason: `${i.source} ${i.field} can suggest ${i.claim} but no rule lets it prove it` };
  }
  if (rule.requires && !rule.requires(q)) {
    return { ...base, authority: "plausible", rule: `${rule.id}:quality_not_met`,
      reason: `${rule.why} — but this fact lacks the required quality (${JSON.stringify(q)})` };
  }
  const now = (i.now ?? new Date()).getTime();
  if (valid_until && Date.parse(valid_until) < now) {
    return { ...base, authority: "plausible", rule: `${rule.id}:stale`,
      reason: `${rule.why} — observed ${i.observed_at}, past its ${days}-day validity` };
  }
  return { ...base, authority: "proven", rule: rule.id, reason: rule.why };
}

/** The EvidenceItem status an authority grants. `insufficient` speaks for nothing. */
export function statusForAuthority(a: EvidenceAuthority): EvidenceItem["status"] {
  return a === "proven" ? "proven" : a === "plausible" ? "plausible" : "unknown";
}

/** The record an item carries of how its status was decided. */
export function authorityRecord(d: AuthorityDecision): NonNullable<EvidenceItem["authority"]> {
  return { version: d.version, claim: d.claim, level: d.authority, rule: d.rule, reason: d.reason };
}

/**
 * MAY A DECLARED SIZE BAND REJECT A CANDIDATE BEFORE ENRICHMENT?
 *
 * Only when its authority for company size is PROVEN. A discovery row's band
 * (company search, a job's employer record) is PLAUSIBLE: it may rank a
 * candidate down, never out, because the company record read after identity
 * resolution settles the claim for a few tenths of a cent. A member count is
 * not a size fact at all and is never asked this question.
 */
export function mayRejectOnReportedSize(source: string, observed_at: string | null = new Date().toISOString()): AuthorityDecision {
  return authorityForEvidence({ claim: "company_size", source, field: "declared_size_band", observed_at });
}
