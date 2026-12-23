// ATLAS → PRODUCT INTELLIGENCE HAND-OFF (contract atlas-product-handoff-v1). PURE, $0.
//
// One payload per company ATLAS has looked at, for Account 1's consumers (ORION recommendations,
// Company Brain views, LISA). It is BUILT from what ATLAS stored — the saved row (accounts +
// lead_candidates.raw.agentory_pipeline), the LISA signal it came from, the D2 assessment and the
// opportunity score — and adds no fact of its own. Every field says how it is known:
//
//   proven             decided by a provider RECORD the rules let prove it (identity, HQ, size band)
//   provider_reported  a provider's claim (industry labels, discovery rows, a reported role)
//   source_stated      stated by a source LISA read (an article's event, date, plant)
//   inferred           derived by ATLAS from other fields (e.g. a domain from a website URL)
//   unresolved         not known; never filled in
//
// `synthetic: true` (fixtures, reserved domains) overrides everything: nothing in such a payload
// may be shown or used as real-world evidence. See docs/integration/ATLAS_PRODUCT_HANDOFF_CONTRACT.md.

import type { CompanyAssessmentD2 } from "./companyAssessment.ts";
import type { OpportunityScore } from "./opportunityScore.ts";
import { isSyntheticDiscovery, RECORD_ACTOR, type HandoffSignal, type SavedDiscoveryRow } from "./discoveryBridge.ts";

export const ATLAS_HANDOFF_VERSION = "atlas-product-handoff-v1" as const;
export type FieldStatus = "proven" | "provider_reported" | "source_stated" | "inferred" | "unresolved";
export interface Field<T> { value: T | null; status: FieldStatus; source: string | null; evidence_ids: string[] }

export type Eligibility = "eligible" | "pending" | "ineligible";
/** ORION's verdict vocabulary (orionRankedList LeadRow.verdict) for the same state. */
export const ORION_VERDICT: Record<Eligibility, "qualified" | "pending" | "rejected"> = { eligible: "qualified", pending: "pending", ineligible: "rejected" };

export interface NextResearch { department: "ATLAS" | "LISA" | null; action: string; requires_approval: boolean; paid: boolean; reason: string }

export interface AtlasCompanyHandoff {
  version: typeof ATLAS_HANDOFF_VERSION;
  synthetic: boolean;
  workspace_id: string;
  account_id: string;
  identity: {
    name: Field<string>;
    linkedin_url: Field<string>;
    domain: Field<string>;
    provider_ids: string[];
    /** The canonical key ATLAS dedupes on (domain first, else the LinkedIn page). */
    key: string;
  };
  discovery: { source: string | null; route: string | null; run_at: string | null; plan_hash: string | null; providers: string[] };
  firmographics: { headquarters: Field<string>; size_band: Field<string>; industry: Field<string[]> };
  eligibility: { status: Eligibility; orion_verdict: "qualified" | "pending" | "rejected"; basis: string; passed: string[]; open: string[]; failed: string[] };
  assessment: { version: string; buying_trigger: string; buyer_fit: string; product_fit: string; actionable: boolean } | null;
  opportunity: { score: number | null; tier: string; explanation: string } | null;
  signal: { id: string | null; type: string | null; summary: Field<string>; event_date: Field<string>; verification: string | null; source_url: string | null } | null;
  buyer_personas: string[];
  missing: string[];
  confidence: "high" | "medium" | "low";
  next: NextResearch;
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const F = <T>(value: T | null, status: FieldStatus, source: string | null = null, evidence_ids: string[] = []): Field<T> =>
  value === null || value === undefined || (Array.isArray(value) && value.length === 0) ? { value: null, status: "unresolved", source: null, evidence_ids: [] } : { value, status, source, evidence_ids };

export interface HandoffInput {
  row: SavedDiscoveryRow & { account: SavedDiscoveryRow["account"] & { location?: string | null; website_url?: string | null; source?: string | null } };
  account_id: string;
  signal: HandoffSignal | null;
  assessment: CompanyAssessmentD2 | null;
  score: OpportunityScore | null;
  buyer_personas: readonly string[];
}

export function buildCompanyHandoff(i: HandoffInput): AtlasCompanyHandoff {
  const pipe = obj(obj(i.row.lead_candidate.raw).agentory_pipeline);
  // Company facts live on the ACCOUNT's pipeline record (projection.ts); the lead's copy may omit them.
  const facts = { ...obj(obj(obj(i.row.account.raw).agentory_pipeline).company_facts), ...obj(pipe.company_facts) };
  const prov = obj(pipe.provenance);
  const checks = (Array.isArray(obj(pipe.qualification).checks) ? obj(pipe.qualification).checks : []) as { criterion_id: string; dimension: string; result: string; actor?: string | null; reason: string; evidence?: { evidence_id: string }[] }[];
  const ev = (c?: { evidence?: { evidence_id: string }[] }) => (c?.evidence ?? []).map((e) => e.evidence_id);
  const recordCheck = (dim: string) => checks.find((c) => c.dimension === dim && c.actor === RECORD_ACTOR && c.result !== "unknown");
  const synthetic = isSyntheticDiscovery(i.row, i.signal);

  // identity
  const linkedin = str(i.row.account.linkedin_url);
  // An Apify LinkedIn page (search row or record) proves WHICH company it is (strategy.ts `proves: identity`).
  const identityProven = !!linkedin && (!!checks.find((c) => c.actor === RECORD_ACTOR) || str(i.row.account.source)?.includes("apify") === true);
  const domain = str(i.row.account.domain);
  const identity = {
    name: F(str(i.row.account.name), identityProven ? "proven" : "provider_reported", identityProven ? RECORD_ACTOR : "discovery"),
    linkedin_url: F(linkedin, identityProven ? "proven" : "provider_reported", identityProven ? RECORD_ACTOR : "discovery"),
    // A domain is read from the company's own website URL on the record: inferred, not proven.
    domain: F(domain, "inferred", domain ? "website url on the company record" : null),
    provider_ids: (Array.isArray(pipe.company_ids) ? pipe.company_ids : []).map(String),
    key: domain ? `domain:${domain}` : linkedin ? `li:${linkedin.replace(/\/+$/, "").split("/").pop()}` : `name:${String(i.row.account.name).toLowerCase()}`,
  };

  // firmographics: only a RECORD decision is proven
  const hqFact = obj(facts.headquarters), sizeCheck = recordCheck("company_size"), geoCheck = recordCheck("geography");
  const sizeBand = sizeCheck ? (/band (\d+\s*[-–]\s*\d+|\d+\+)/.exec(sizeCheck.reason)?.[1] ?? null) : null;
  const firmographics = {
    headquarters: F(str(hqFact.value) ?? str(i.row.account.location), hqFact.status === "verified" || geoCheck ? "proven" : "provider_reported", str(hqFact.source), ev(geoCheck)),
    size_band: F(sizeBand, "proven", sizeCheck ? RECORD_ACTOR : null, ev(sizeCheck)),
    industry: F((obj(facts.industry).value as string[] | undefined) ?? (str(i.row.account.industry) ? [str(i.row.account.industry)!] : null), "provider_reported", str(obj(facts.industry).source) ?? "provider label"),
  };

  // eligibility: from D2 when present, else the saved qualification
  const a = i.assessment;
  const savedQual = str(obj(pipe.statuses).qualification);
  const status: Eligibility = a ? a.eligibility.status : savedQual === "eligible" ? "eligible" : savedQual === "ineligible" || savedQual === "rejected" ? "ineligible" : "pending";
  const eligibility = {
    status, orion_verdict: ORION_VERDICT[status], basis: a?.eligibility.basis ?? "saved_qualification",
    passed: a ? a.eligibility.passed.map((p) => p.label) : checks.filter((c) => c.result === "pass").map((c) => c.criterion_id),
    open: a ? a.eligibility.pending_on.map((p) => p.label) : checks.filter((c) => c.result === "unknown").map((c) => c.criterion_id),
    failed: a ? [...a.eligibility.failed.map((f) => f.label), ...(a.eligibility.excluded_by ? [a.eligibility.excluded_by.label] : [])] : checks.filter((c) => c.result === "fail").map((c) => c.criterion_id),
  };

  // the signal (LISA → ATLAS hand-off), as LISA stated it
  let signal: AtlasCompanyHandoff["signal"] = null;
  const sigId = i.row.lead_candidate.signal_id ?? null;
  if (sigId || i.signal) {
    const lisa = obj(obj(i.signal?.normalized_value).lisa);
    const basis = str(i.signal?.occurred_at_basis);
    signal = {
      id: sigId ?? i.signal?.id ?? null, type: i.signal?.signal_type ?? null,
      summary: F(str(lisa.title), "source_stated", i.signal?.source_url ?? null),
      event_date: F(basis === "unknown" ? null : str(lisa.event_date) ?? str(i.signal?.occurred_at)?.slice(0, 10) ?? null, basis === "source_reported" || basis === "published" ? "source_stated" : "inferred", basis),
      verification: str(obj(lisa.verification).level) ?? (i.signal ? "unverified" : null),
      source_url: i.signal?.source_url ?? null,
    };
  }

  const missing = [
    ...(identity.domain.status === "unresolved" ? ["company domain"] : []),
    ...(firmographics.headquarters.status === "unresolved" ? ["headquarters"] : []),
    ...(firmographics.size_band.status === "unresolved" ? ["employee size band"] : []),
    ...eligibility.open.map((o) => `requirement not proven: ${o}`),
    ...(a && a.buying_trigger.status === "none" ? ["buying trigger"] : []),
    ...(a && a.buyer_fit.status === "none_found" ? ["decision-maker"] : []),
    ...(a && a.product_fit.status === "not_assessed" ? ["product fit"] : []),
    ...(sigId && !i.signal ? ["the linked signal was not supplied"] : []),
  ];
  const confidence: AtlasCompanyHandoff["confidence"] = synthetic ? "low"
    : status === "eligible" && a?.buying_trigger.status === "present" ? "high" : status === "eligible" ? "medium" : "low";

  return {
    version: ATLAS_HANDOFF_VERSION, synthetic, workspace_id: i.row.lead_candidate.workspace_id, account_id: i.account_id, identity,
    discovery: { source: str(i.row.account.source), route: str(prov.walkId), run_at: str(prov.runAt), plan_hash: str(prov.planHash), providers: (Array.isArray(prov.providers) ? prov.providers : []).map(String) },
    firmographics, eligibility,
    assessment: a ? { version: a.version, buying_trigger: a.buying_trigger.status, buyer_fit: a.buyer_fit.status, product_fit: a.product_fit.status, actionable: a.actionable } : null,
    opportunity: i.score ? { score: i.score.score, tier: i.score.tier, explanation: i.score.explanation } : null,
    signal, buyer_personas: [...i.buyer_personas], missing, confidence,
    next: nextResearch(identity.name.value ?? "the company", domain, status, a, synthetic),
  };
}

/** The next research step, consistent with ORION's next_action (orionRecommendations.nextAction). */
export function nextResearch(name: string, domain: string | null, status: Eligibility, a: CompanyAssessmentD2 | null, synthetic: boolean): NextResearch {
  if (synthetic) return { department: null, action: "none: synthetic test data", requires_approval: false, paid: false, reason: "synthetic" };
  if (status === "ineligible" || (a && !a.actionable)) return { department: null, action: "none: not a recommendation", requires_approval: false, paid: false, reason: "proven ineligible, excluded or rejected" };
  if (status === "pending") return { department: "ATLAS", action: `verify ${name} against the open required rules (${a?.eligibility.pending_on.map((p) => p.label).join(", ") || "pending"})`, requires_approval: true, paid: true, reason: "eligibility not proven" };
  if (!a || a.buying_trigger.status === "none") return { department: "LISA", action: `watch ${name} for a dated buying trigger`, requires_approval: true, paid: false, reason: "no buying trigger" };
  if (a.buying_trigger.status === "unverified") return { department: "LISA", action: `corroborate ${name}'s trigger with an independent dated source`, requires_approval: true, paid: false, reason: "trigger from a single source" };
  return { department: "ATLAS", action: `find the decision-maker at ${domain ?? name} matching the buyer personas (nothing is contacted)`, requires_approval: true, paid: true, reason: "eligible with a corroborated trigger" };
}

/** ATLAS → LISA: a discovered company sent for signal research. Only proven identities, never ineligible ones, never synthetic. */
export interface LisaResearchRequest {
  version: typeof ATLAS_HANDOFF_VERSION;
  kind: "atlas_company_for_signal_research";
  workspace_id: string;
  account_id: string;
  company: { name: string; domain: string | null; linkedin_url: string | null };
  look_for: string[];
  reason: string;
}
export function lisaResearchRequest(h: AtlasCompanyHandoff, lookFor: readonly string[] = ["expansion", "hiring", "funding", "leadership_change", "new_facility"]): { ok: true; request: LisaResearchRequest } | { ok: false; reason: string } {
  if (h.synthetic) return { ok: false, reason: "synthetic test data is never sent for research" };
  if (h.eligibility.status === "ineligible") return { ok: false, reason: "proven ineligible: not researched" };
  if (h.identity.linkedin_url.status !== "proven" && h.identity.domain.status === "unresolved") return { ok: false, reason: "identity not established: LISA cannot know which company to watch" };
  return { ok: true, request: {
    version: ATLAS_HANDOFF_VERSION, kind: "atlas_company_for_signal_research", workspace_id: h.workspace_id, account_id: h.account_id,
    company: { name: h.identity.name.value!, domain: h.identity.domain.value, linkedin_url: h.identity.linkedin_url.value },
    look_for: [...lookFor], reason: h.signal ? "re-check for a newer or corroborating trigger" : "no buying trigger on file",
  } };
}
