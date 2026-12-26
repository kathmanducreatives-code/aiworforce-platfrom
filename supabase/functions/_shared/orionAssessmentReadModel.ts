// ORION ASSESSMENT READ MODEL: D2 for a stored lead, read-only, $0, no model.
//
// D2 (commercial/*, Account 2) answers eligibility, preferred alignment, buying trigger, buyer fit
// and product fit separately, and opportunityScore ranks them. Until now ORION never read it: its
// cards and named-company facts showed the lead's `status` ("qualified"), the discovery rank
// (`fit_score`, 0 for a hand-off) and "product fit: not assessed". This module runs Account 2's OWN
// chain on what a lead already stores — no second scoring, no new verdict:
//
//   stored checks   ATLAS's verification record (`company_verification.checks`) when it is current,
//                   else the discovery run's (`qualification.checks`). Both are the run's HARD checks;
//                   their strength is resolved by criteriaStrength against the Company Brain, with the
//                   origin read from the criterion id (`brain:` = a Brain rule, else the request).
//   preferred       Brain target industries → alignment, through the existing taxonomy
//                   (companyIcpFilter `industryFamilies`): same family = aligned, a different family
//                   = deviation, no family = unknown. Provider-reported basis: it never rejects.
//   trigger         the LISA signal the lead names (hand-off), as retrieved for this workspace.
//   buyer fit       only stored people; ORION's retrieval holds none, so "none found" (never invented).
//   product fit     only a current shared commercial assessment (M-1, model-made, approval-gated). None
//                   exists here, so "not assessed" WITH the reason, never a guess.
//
// Synthetic rows (reserved domains, fixture signals) carry `synthetic: true` into every line.

import type { EvidenceItem } from "./evidence/model.ts";
import { assessCompany, type CompanyAssessmentD2, type CriterionCheckIn, type EvidenceRef } from "./commercial/companyAssessment.ts";
import { brainStrengths, resolveStrengths, type CriterionInput, type StrengthCriterion } from "./commercial/criteriaStrength.ts";
import { assessmentInputFromDiscovery, type HandoffSignal, type SavedDiscoveryRow } from "./commercial/discoveryBridge.ts";
import { opportunityScore, type OpportunityScore } from "./commercial/opportunityScore.ts";
import { industryFamilies } from "./companyIcpFilter.ts";
import type { RuleStanding } from "./opportunityDimensions.ts";

export const ORION_ASSESSMENT_READ_MODEL_VERSION = "orion-assessment-read-1" as const;

/** What ORION's lead retrieval carries for D2 (evidence/retrieve.ts `d2`), read as stored. */
export interface StoredLeadD2 {
  account_id: string | null;
  linkedin_url: string | null;
  industry: string | null;
  /** The account's stored place ("Austin, Texas"); absent on older hand-built rows. */
  location?: string | null;
  employee_count: string | null;
  /** `raw.agentory_pipeline.statuses.qualification`: the run's eligibility word (eligible / pending / ineligible). */
  eligibility: string | null;
  qualification_checks: unknown;
  verification_checks: unknown;
  verification_facts: unknown;
  /** `qualification.decided_by`: "lead-verify-v1" when ATLAS verification wrote the verdict. */
  decided_by?: string | null;
  /** The verification record's named fields the D2 bridge weighs (evidenceAuthority); null when none. */
  verification?: { version: string | null; identity: string | null; website: { status: string | null; quote: string | null; url: string | null } } | null;
}

export type IdentityStatus = "record_verified" | "domain_unverified" | "name_only";
export interface OrionAssessmentView {
  version: typeof ORION_ASSESSMENT_READ_MODEL_VERSION;
  synthetic: boolean;
  identity: { status: IdentityStatus; text: string };
  eligibility: { status: CompanyAssessmentD2["eligibility"]["status"]; basis: CompanyAssessmentD2["eligibility"]["basis"]; text: string; checks_from: "atlas_verification" | "discovery_run" | "none" };
  alignment: CompanyAssessmentD2["alignment"]["summary"];
  /** Every rule with its own result (opportunityDimensions.ts); a required rule nobody checked is "unknown". */
  rules: RuleStanding[];
  opportunity: Pick<OpportunityScore, "score" | "tier" | "explanation" | "capped"> & { valid: boolean };
  product_fit: { status: "assessed" | "not_assessed"; text: string };
  buyer_fit: { status: CompanyAssessmentD2["buyer_fit"]["status"]; text: string };
  size: { value: string | null; status: "verified" | "provider_reported" | "unknown"; text: string };
  actionable: boolean;
  warnings: string[];
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? v as Raw : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === "string" ? (() => { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; } })() : []);
const parsed = (v: unknown): Raw => (typeof v === "string" ? (() => { try { return obj(JSON.parse(v)); } catch { return {}; } })() : obj(v));
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

const DIMENSION_LABEL: Record<string, string> = {
  known_companies: "company identity", company_size: "company size", geography: "geography", headquarters: "headquarters",
  presence: "presence", industry: "industry", business_model: "business model", excluded_company_types: "excluded company type",
};
/** A stored HARD check as a D2 criterion: origin from its id, never guessed from its wording. */
function criterionOf(c: Raw): CriterionInput {
  const id = String(c.criterion_id ?? "");
  const dim = String(c.dimension ?? "unknown");
  return {
    id, kind: "hard", dimension: dim === "excluded_company_types" ? "exclusion" : dim,
    label: `${DIMENSION_LABEL[dim] ?? dim.replace(/_/g, " ")}${str(c.reason) ? ` (${String(c.reason).slice(0, 80)})` : ""}`,
    source: id.startsWith("brain:") ? "company_brain_policy" : "user_explicit",
  };
}

/** Brain target industries, as preferred criteria (they never reject). */
function brainIndustries(profile: Raw | null): string[] {
  const tc = obj(profile?.target_customer);
  return arr(tc.industries).map((x) => String(x ?? "").trim()).filter(Boolean);
}
/** The taxonomy relation between a company's industry and a Brain target industry. */
export function industryRelation(company: string | null, target: string): { result: "pass" | "fail" | "unknown"; reason: string } {
  if (!company) return { result: "unknown", reason: "no industry on file" };
  const c = industryFamilies(company), t = industryFamilies(target);
  if (company.toLowerCase().includes(target.toLowerCase()) || target.toLowerCase().includes(company.toLowerCase())) {
    return { result: "pass", reason: `"${company}" is "${target}"` };
  }
  if (!c.length || !t.length) return { result: "unknown", reason: `"${company}" vs "${target}": the taxonomy names no family for ${!c.length ? "the company's label" : "the target"}` };
  const shared = c.filter((f) => t.includes(f));
  return shared.length
    ? { result: "pass", reason: `"${company}" is in the ${shared[0]} family, like "${target}"` }
    : { result: "fail", reason: `"${company}" (${c.join(", ")}) is outside "${target}" (${t.join(", ")})` };
}

/** Stored check dimensions that answer a Brain rule on the same subject. */
const ANSWERS: Record<string, readonly string[]> = { geography: ["geography", "headquarters", "presence"], headquarters: ["headquarters", "geography"] };
/**
 * A rule a PERSON marked mandatory in the Company Brain that this lead holds no check for. It was
 * absent, so an assessment over the other checks read "meets every mandatory rule". It is unknown.
 */
function uncheckedRules(profile: Raw | null, checks: readonly Raw[]): CriterionInput[] {
  const have = new Set(checks.map((c) => String(c.dimension ?? "")));
  return Object.keys(brainStrengths(profile))
    .filter((d) => !(ANSWERS[d] ?? [d]).some((x) => have.has(x)))
    .map((d) => ({ id: `brain:unchecked:${d}`, kind: "hard", dimension: d, label: `${DIMENSION_LABEL[d] ?? d.replace(/_/g, " ")} (not checked)`, source: "company_brain_policy" }));
}
const CONFLICT_RE = /equally authoritative sources disagree/i;

function signalOf(e: EvidenceItem): HandoffSignal {
  // Only a source-stated date is an event date (retrieval sets published_at only then).
  // The retrieved class is all ORION holds: verified stays verified, one source stays single_source, else unverified.
  const level = e.verification === "verified" ? "verified" : e.verification === "single_source" ? "single_source" : "unverified";
  return {
    id: e.provenance.record_id, workspace_id: e.workspace_id, signal_type: "signal", source_url: e.source_url,
    occurred_at: e.published_at, occurred_at_basis: e.published_at ? "source_reported" : "unknown", is_fixture: e.synthetic === true,
    normalized_value: { lisa: { verification: { level }, title: e.content.slice(0, 160) } },
  };
}

function sizeOf(d: StoredLeadD2, checks: Raw[]): OrionAssessmentView["size"] {
  const f = obj(parsed(d.verification_facts).company_size);
  const v = f.value;
  const fs = str(f.status);
  if (v != null && v !== "" && (fs === "verified" || fs === "provider_reported")) {
    const value = typeof v === "object" ? JSON.stringify(v) : String(v);
    return { value, status: fs, text: `${value} employees (${fs === "verified" ? "verified on the company record" : "provider-reported"})` };
  }
  if (d.employee_count) return { value: d.employee_count, status: "provider_reported", text: `${d.employee_count} employees (account record, provider-reported)` };
  const sc = checks.find((c) => c.dimension === "company_size" && c.result !== "unknown");
  if (sc) {
    const proven = sc.actor === "apify_linkedin_company_details";
    return { value: str(sc.reason), status: proven ? "verified" : "provider_reported", text: `size check ${sc.result}: ${str(sc.reason) ?? "no detail"} (${proven ? "company record" : "provider-reported"})` };
  }
  return { value: null, status: "unknown", text: "company size unknown" };
}

/** D2 for one stored lead, through Account 2's own bridge, assessment and score. */
export function orionAssessmentFor(i: {
  lead: EvidenceItem; d2: StoredLeadD2; signal: EvidenceItem | null; profile: Raw | null; buyerPersonas: readonly string[]; now: Date;
}): OrionAssessmentView {
  const vChecks = arr(i.d2.verification_checks).map(obj).filter((c) => c.criterion_id);
  const qChecks = arr(i.d2.qualification_checks).map(obj).filter((c) => c.criterion_id);
  const useVerification = vChecks.length > 0 && i.lead.atlas?.verdict != null && !i.lead.atlas.stale;
  const checks = useVerification ? vChecks : qChecks;
  const checks_from = useVerification ? "atlas_verification" as const : qChecks.length ? "discovery_run" as const : "none" as const;

  const row: SavedDiscoveryRow = {
    account: { workspace_id: i.lead.workspace_id, name: i.lead.subject.name ?? i.lead.subject.domain ?? "unnamed", domain: i.lead.subject.domain, linkedin_url: i.d2.linkedin_url, raw: {} },
    lead_candidate: { workspace_id: i.lead.workspace_id, signal_id: i.lead.atlas?.signal_id ?? null, status: /^Lead (\S+)/.exec(i.lead.content)?.[1] ?? "unknown",
      raw: { agentory_pipeline: useVerification ? {
        // ATLAS VERIFICATION REACHES D2 AS VERIFIED (2026-12-24). The bridge weighs a verified check
        // by evidenceAuthority only when it can see the verification record: who decided, which
        // verifier, the identity match and the website reading. Without them an ATLAS-qualified
        // company read as "pending" here. Only stored values pass; nothing is inferred.
        qualification: { checks, decided_by: i.d2.decided_by ?? null },
        company_verification: {
          version: i.d2.verification?.version ?? null, stale: i.lead.atlas?.stale === true,
          record: { identity: i.d2.verification?.identity ?? null },
          website: i.d2.verification?.website ? { item: { status: i.d2.verification.website.status }, quote: i.d2.verification.website.quote, url: i.d2.verification.website.url } : null,
          facts: parsed(i.d2.verification_facts),
        },
      } : { qualification: { checks } } } },
  };
  // ATLAS's current "qualified" already covers the whole Brain; anything less lists what was never checked.
  const covered = i.lead.atlas?.verdict === "qualified" && !i.lead.atlas.stale;
  const hard = [...checks.map(criterionOf), ...(covered ? [] : resolveStrengths(uncheckedRules(i.profile, checks), i.profile).filter((c) => c.strength === "mandatory")
    .map((c): CriterionInput => ({ id: c.id, kind: "hard", dimension: c.dimension, label: c.label, source: "company_brain_policy" })))];
  // The Brain's target industries are ALTERNATIVES: one preference, aligned when any of them matches.
  const industries = brainIndustries(i.profile);
  const preferred: CriterionInput[] = industries.length
    ? [{ id: "brain_pref:industry", kind: "target", dimension: "industry", label: `Industry preference: ${industries.join(" / ")}`, source: "company_brain_preference" }] : [];
  const criteria: StrengthCriterion[] = resolveStrengths([...hard, ...preferred], i.profile);
  const signal = i.signal && i.signal.workspace_id === i.lead.workspace_id && i.signal.verification !== "contradicted" ? signalOf(i.signal) : null;
  // The bridge refuses a signal that is not the one the lead names; a same-company signal is not the hand-off.
  const handoff = signal && (!row.lead_candidate.signal_id || row.lead_candidate.signal_id === signal.id) ? signal : null;
  const b = assessmentInputFromDiscovery({ row, signal: handoff, account_id: i.d2.account_id ?? i.lead.provenance.record_id, criteria, buyer_personas: i.buyerPersonas, now: i.now });

  // Preferred industry alignment: one provider-reported check each, citing the account record.
  const industryEvidence: EvidenceRef = { id: `account:${i.d2.account_id ?? i.lead.provenance.record_id}:industry`, kind: "provider_record", url: null, observed_at: i.lead.retrieved_at, excerpt: i.d2.industry };
  const prefChecks: CriterionCheckIn[] = i.d2.industry && preferred.length ? [(() => {
    const rs = industries.map((t) => industryRelation(i.d2.industry, t));
    const hit = rs.find((r) => r.result === "pass");
    const result = hit ? "pass" as const : rs.every((r) => r.result === "fail") ? "fail" as const : "unknown" as const;
    return { criterion_id: preferred[0].id, result, basis: "provider_reported" as const, reason: hit?.reason ?? rs.map((r) => r.reason).join("; "), evidence_ids: [industryEvidence.id] };
  })()] : [];
  const input = { ...b.input, checks: [...b.input.checks, ...prefChecks], evidence: i.d2.industry ? [...b.input.evidence, industryEvidence] : b.input.evidence };
  const a = assessCompany(input);
  const evidenceIds = new Set(input.evidence.map((e) => e.id));
  const contested = obj(parsed(i.d2.verification_facts).industry).status === "contested";
  const rules: RuleStanding[] = criteria.map((c) => {
    const ch = input.checks.find((x) => x.criterion_id === c.id), raw = checks.find((x) => x.criterion_id === c.id);
    const supported = !!ch && ch.evidence_ids.some((id) => evidenceIds.has(id));
    const conflict = String(raw?.blocked ?? "").startsWith("conflict:") || CONFLICT_RE.test(String(raw?.reason ?? "")) || (contested && c.dimension === "industry" && useVerification);
    return {
      label: c.strength === "preferred" ? c.label.toLowerCase() : DIMENSION_LABEL[c.dimension] ?? (c.dimension === "exclusion" ? c.label : c.dimension.replace(/_/g, " ")),
      strength: c.strength, basis: ch?.basis ?? "provider_reported", ...(c.dimension === "known_companies" ? { identity: true } : {}), ...(conflict ? { conflict: true } : {}),
      result: !supported || ch!.result === "unknown" ? "unknown" : ch!.result === "pass" ? "met" : "not_met",
    };
  });
  const synthetic = b.synthetic || i.lead.synthetic === true || (i.signal?.synthetic === true);
  const op = opportunityScore(a, { now: i.now, synthetic });

  const proven = checks.some((c) => c.dimension === "known_companies" && c.result === "pass" && c.actor === "apify_linkedin_company_details");
  const identity: OrionAssessmentView["identity"] = proven
    ? { status: "record_verified", text: `identity verified on the company record${i.lead.subject.domain ? ` (${i.lead.subject.domain})` : ""}` }
    : i.lead.subject.domain ? { status: "domain_unverified", text: `domain ${i.lead.subject.domain} on file; identity not verified on a company record` }
    : { status: "name_only", text: "name only: no domain or verified record, so signals are matched by name" };
  const el = a.eligibility;
  const elText = checks_from === "none" ? "no stored checks: eligibility unknown"
    : el.status === "eligible" ? `eligible: meets every mandatory rule on ${el.basis === "proven" ? "proven" : "provider-reported"} evidence (${checks_from === "atlas_verification" ? "ATLAS verification" : "discovery run"}) — eligibility, not a sales qualification`
    : el.status === "pending" ? `pending: ${el.pending_on.map((p) => p.label).join("; ")}`
    : `ineligible: ${el.excluded_by ? `excluded by ${el.excluded_by.label}` : el.failed.map((f) => `${f.label} — ${f.reason}`).join("; ")}`;
  return {
    version: ORION_ASSESSMENT_READ_MODEL_VERSION, synthetic, identity,
    eligibility: { status: checks_from === "none" ? "pending" : el.status, basis: el.basis, text: elText, checks_from },
    alignment: a.alignment.summary, rules,
    opportunity: { score: op.score, tier: op.tier, explanation: op.explanation, capped: op.capped, valid: op.score !== null && checks_from !== "none" },
    product_fit: { status: a.product_fit.status, text: a.product_fit.status === "assessed" ? `assessed: ${a.product_fit.summary}` : `not assessed — ${a.product_fit.reason}` },
    buyer_fit: { status: a.buyer_fit.status, text: a.buyer_fit.status === "none_found" ? `no decision-maker on file${i.buyerPersonas.length ? ` (personas: ${i.buyerPersonas.join(", ")})` : " and no buyer persona in the Company Brain"}` : `${a.buyer_fit.people.length} matching ${a.buyer_fit.status === "verified" ? "verified" : "provider-reported"} decision-maker(s)` },
    size: sizeOf(i.d2, checks),
    actionable: a.actionable,
    warnings: [...el.warnings, ...b.notes],
  };
}
