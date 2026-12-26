// D2 · FROM A D1 DISCOVERY RESULT TO THE FOUR-QUESTION ASSESSMENT. PURE.
//
// D1 saves one row per company (leadPipeline/projection.ts PipelineRow): the account, the lead
// candidate (with `signal_id` when a LISA hand-off started it) and `raw.agentory_pipeline.qualification.checks`
// with the evidence each check used. D2 (companyAssessment.ts) answers eligibility, preferred
// alignment, buying trigger, buyer fit and product fit separately. This module is the join, and it
// decides only what the evidence BASIS is — never a verdict:
//
//   * a check is `proven` only when the company RECORD (apify_linkedin_company_details) decided a
//     dimension the record is allowed to prove (strategy.ts: identity, HQ/presence, size band);
//     every other check (industry labels, discovery rows) is `provider_reported`, so it can make a
//     company pending but never reject it (companyAssessment rule);
//   * the LISA signal that started the hand-off IS the buying trigger (the saved row's own
//     `signals` list is empty for a hand-off — audit 2026-12-23), at the verification level LISA
//     gave it: a grounded single source is "unverified", never upgraded;
//   * synthetic rows (reserved `.example` domains, fixture signals, `_synthetic` records) are
//     flagged and the flag travels with everything built from them.

import type { CriterionInput } from "./criteriaStrength.ts";
import type { CommercialIn, CompanyAssessmentInput, CriterionCheckIn, EvidenceRef, PersonIn, SignalIn } from "./companyAssessment.ts";
import { isDisproven } from "./companyAssessment.ts";
import { uncheckedMandatory, type StrengthCriterion } from "./criteriaStrength.ts";
import { authorityForEvidence, type AuthorityClaim, type AuthorityField } from "../evidenceAuthority.ts";

export const DISCOVERY_BRIDGE_VERSION = "discovery-bridge-d2-1" as const;

/** The company record proves these dimensions (strategy.ts `apify.linkedin_company_record`). */
export const RECORD_ACTOR = "apify_linkedin_company_details";
const RECORD_PROVES = new Set(["known_companies", "company_size", "geography", "headquarters", "presence"]);

/**
 * ATLAS VERIFICATION (verify_run, leadPipeline/verifyExisting.ts VERIFY_VERSION). When a lead's
 * checks ARE a fresh verification's checks, each is weighed by the SAME evidence-authority rules the
 * verification used (evidenceAuthority.ts) — not by which actor wrote it — so what verification
 * established from the company's own record and website reaches the assessment:
 *   * the identity-matched record's declared industry → `li_record_declared_industry` (source-backed;
 *     not when the record and the website disagree: `contested` stays provider-reported);
 *   * the company's own website, quoted and accepted by the grounder → `grounded_website_statement`
 *     (business model, consumer and other exclusions, industry);
 *   * anything else, a stale verification, or one superseded by a newer discovery → provider-reported.
 */
export const VERIFIED_BY = "lead-verify-v1";
const GROUNDED_SOURCES = new Set(["grounded_evidence_evaluation", "firecrawl"]);
interface StoredVerificationView {
  version?: unknown; stale?: unknown;
  record?: { identity?: unknown } | null;
  website?: { item?: { status?: unknown } | null; quote?: unknown; url?: unknown } | null;
  facts?: { industry?: { status?: unknown } } | null;
}
function verifiedBasis(c: SavedCheck, v: StoredVerificationView, now: Date): { basis: "proven" | "provider_reported"; rule: string } {
  if (c.result === "unknown") return { basis: "provider_reported", rule: "undecided" };
  const actor = c.actor ?? c.evidence?.[0]?.actor ?? null;
  const observed = c.evidence?.[0]?.observed_at ?? null;
  const dim = c.dimension;
  let claim: AuthorityClaim | null = null, field: AuthorityField | null = null;
  const quality: Record<string, unknown> = {};
  if (actor === RECORD_ACTOR && (dim === "industry" || dim === "exclusion")) {
    if (v.facts?.industry?.status === "contested") return { basis: "provider_reported", rule: "industry_contested" };
    claim = "industry"; field = "industry_taxonomy"; quality.verify_identity_matched = v.record?.identity === "match";
  } else if (actor && GROUNDED_SOURCES.has(actor) && (dim === "business_model" || dim === "exclusion" || dim === "industry")) {
    claim = dim === "industry" ? "industry" : "business_model"; field = "grounded_statement";
    quality.grounding = v.website?.item?.status === "proven" ? "accepted" : "not_accepted";
  }
  if (!claim || !field || !actor) return { basis: "provider_reported", rule: "no_authority_rule" };
  const d = authorityForEvidence({ claim, source: actor, field, observed_at: observed, quality: quality as never, now });
  return { basis: d.authority === "proven" ? "proven" : "provider_reported", rule: d.rule };
}

/** The parts of a saved D1 row this bridge reads (projection.ts PipelineRow, structurally). */
export interface SavedDiscoveryRow {
  account: { workspace_id: string; name: string; domain: string | null; linkedin_url?: string | null; industry?: string | null; raw?: Record<string, unknown> };
  lead_candidate: { workspace_id: string; signal_id?: string | null; status: string; raw?: Record<string, unknown> };
}
interface SavedCheck { criterion_id: string; dimension: string; result: "pass" | "fail" | "unknown"; reason: string; actor?: string | null;
  evidence?: { evidence_id: string; actor?: string | null; url: string | null; observed_at: string | null }[] }

/** The parts of the LISA signal row this bridge reads (signalHandoff CanonicalSignalRow, structurally). */
export interface HandoffSignal {
  id: string; workspace_id: string; signal_type: string; source_url: string | null;
  occurred_at?: string | null; occurred_at_basis?: string | null; is_fixture?: boolean;
  lifecycle_status?: string | null;
  normalized_value?: Record<string, unknown> | null;
}

/** A mission contract requirement, structurally (missionContract/contract.ts). */
export interface ContractRequirementIn {
  id: string; dimension: string; necessity: "required" | "preferred" | string; polarity?: string;
  display: { label: string }; origin: { source: string };
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The contract's requirements as D2 criteria inputs (necessity → kind; exclusions stay exclusions). */
export function criteriaFromContract(reqs: readonly ContractRequirementIn[]): CriterionInput[] {
  return reqs
    .filter((r) => r.dimension !== "unsupported")
    .map((r) => ({
      id: r.id,
      kind: r.necessity === "required" ? "hard" : "target",
      dimension: r.dimension === "excluded_company_types" || r.polarity === "exclude" ? "exclusion" : r.dimension,
      label: r.display.label,
      source: r.origin.source,
    }));
}

/** Is anything about this row synthetic test data? Then nothing built from it may read as real. */
export function isSyntheticDiscovery(row: SavedDiscoveryRow, signal: HandoffSignal | null): boolean {
  const domain = (row.account.domain ?? "").toLowerCase();
  const reserved = /\.(example|test|invalid|localhost)$/.test(domain) || domain === "example.com" || domain.endsWith(".example.com");
  const rawText = JSON.stringify(row.account.raw ?? {});
  return reserved || signal?.is_fixture === true || rawText.includes('"_synthetic":true') || /syn-|synthetic-/.test(String(row.account.linkedin_url ?? ""));
}

/**
 * PROVIDER LABELS THAT MATCH AN EXCLUSION. A LinkedIn industry label proves no industry, so the
 * engine leaves every exclusion "unknown" (broad acceptance 2026-12-23: a company labelled "Retail"
 * looked exactly like a manufacturer). Here such a label becomes a PROVIDER-REPORTED possible
 * exclusion: the assessment keeps the company pending (never rejects on it) and says why, and the
 * opportunity score ranks it below clean candidates. Keyed by the exclusion's slug.
 */
export const EXCLUSION_LABELS: Readonly<Record<string, RegExp>> = Object.freeze({
  consumer_retail: /\b(retail|consumer goods|e-?commerce|supermarkets?|grocery)\b/i,
  staffing_and_recruiting: /\b(staffing|recruit\w*|talent acquisition|employment agenc\w*)\b/i,
  cryptocurrency: /\b(crypto\w*|blockchain|bitcoin|web3|digital assets?)\b/i,
  gambling: /\b(gambling|casinos?|betting)\b/i,
});

const LEVEL_TO_D2: Record<string, SignalIn["verification"]> = {
  verified: "verified", corroborated: "corroborated", multi_source: "corroborated",
  self_reported: "self_reported", single_source: "unverified", unverified: "unverified",
};

export interface BridgeInput {
  row: SavedDiscoveryRow;
  /** The LISA signal the lead's `signal_id` names (null when the lead did not come from a hand-off). */
  signal: HandoffSignal | null;
  account_id: string;
  criteria: readonly StrengthCriterion[];
  /**
   * The Company Brain. When given, a rule a person marked mandatory that `criteria` does not list is
   * added with no check, so the assessment says "pending" instead of leaving the rule out.
   */
  profile?: Record<string, unknown> | null;
  buyer_personas: readonly string[];
  people?: readonly PersonIn[];
  commercial?: CommercialIn;
  user_decision?: CompanyAssessmentInput["user_decision"];
  /** Validity of verified evidence is judged at this time (default: now). */
  now?: Date;
}
export interface BridgeOutput { input: CompanyAssessmentInput; synthetic: boolean; notes: string[] }

export function assessmentInputFromDiscovery(b: BridgeInput): BridgeOutput {
  const notes: string[] = [];
  const pipe = obj(obj(b.row.lead_candidate.raw).agentory_pipeline);
  const checks = (Array.isArray(obj(pipe.qualification).checks) ? obj(pipe.qualification).checks : []) as SavedCheck[];
  const ver = obj(pipe.company_verification) as StoredVerificationView;
  const verified = ver.version === VERIFIED_BY && obj(pipe.qualification).decided_by === VERIFIED_BY;
  const now = b.now ?? new Date();
  if (ver.version === VERIFIED_BY && ver.stale === true) notes.push("the ATLAS verification is stale: its checks count as provider-reported until the company is verified again");
  let verifiedProven = 0;
  const missing = b.profile ? uncheckedMandatory(b.criteria, b.profile) : [];
  const criteria = [...b.criteria, ...missing];
  if (missing.length) notes.push(`required but never checked: ${missing.map((c) => c.label).join(", ")}`);
  const evidence = new Map<string, EvidenceRef>();
  const outChecks: CriterionCheckIn[] = [];
  for (const c of checks) {
    const ids: string[] = [];
    for (const e of c.evidence ?? []) {
      if (!e?.evidence_id) continue;
      ids.push(e.evidence_id);
      if (!evidence.has(e.evidence_id)) {
        // What the evidence IS: after verification, the company's own website (with its quote) or
        // the verified company record; otherwise a provider record.
        const site = verified && !!e.actor && GROUNDED_SOURCES.has(e.actor);
        const kind: EvidenceRef["kind"] = site ? "website" : verified && e.actor === RECORD_ACTOR ? "verification_record" : "provider_record";
        evidence.set(e.evidence_id, { id: e.evidence_id, kind, url: e.url ?? (site ? str(ver.website?.url) : null), observed_at: e.observed_at ?? null,
          ...(site && str(ver.website?.quote) ? { excerpt: str(ver.website?.quote) } : {}) });
      }
    }
    const fromRecord = (c.actor ?? null) === RECORD_ACTOR && RECORD_PROVES.has(c.dimension);
    const byVerification = !fromRecord && verified && ver.stale !== true ? verifiedBasis(c, ver, now) : null;
    if (byVerification?.basis === "proven") verifiedProven++;
    outChecks.push({ criterion_id: c.criterion_id, result: c.result, basis: fromRecord || byVerification?.basis === "proven" ? "proven" : "provider_reported", reason: c.reason, evidence_ids: ids });
  }

  if (verifiedProven) notes.push(`${verifiedProven} check(s) rest on ATLAS verification of the company's own record or website (evidence-authority rules)`);

  // Provider labels that match an exclusion the engine left unknown → provider-reported possible exclusion.
  // company_facts.industry.value is a LIST after discovery and a STRING after verification (FactsView).
  const factValue = obj(obj(obj(obj(b.row.account.raw).agentory_pipeline).company_facts).industry).value;
  const factLabels = Array.isArray(factValue) ? factValue.map(String) : typeof factValue === "string" ? [factValue] : [];
  const label = [...new Set([str(b.row.account.industry), ...factLabels].filter((x): x is string => !!x))].join(" | ");
  for (const c of criteria) {
    if (c.strength !== "excluded" || !label) continue;
    const key = c.id.replace(/^exclusion:industry:/, "");
    const re = EXCLUSION_LABELS[key];
    if (!re || !re.test(label)) continue;
    const existing = outChecks.find((x) => x.criterion_id === c.id);
    if (existing && existing.result !== "unknown") continue;
    const id = `label:${c.id}`;
    evidence.set(id, { id, kind: "provider_record", url: b.row.account.linkedin_url ?? null, observed_at: null, excerpt: label });
    const check: CriterionCheckIn = { criterion_id: c.id, result: "fail", basis: "provider_reported", reason: `the provider's industry label "${label}" matches the exclusion`, evidence_ids: [id] };
    if (existing) Object.assign(existing, check); else outChecks.push(check);
    notes.push(`possible exclusion "${c.label}" from the provider label "${label}" (not proven)`);
  }

  // The hand-off signal: the reason this company is being looked at.
  const signals: SignalIn[] = [];
  const s = b.signal;
  if (b.row.lead_candidate.signal_id && !s) notes.push(`the lead names signal ${b.row.lead_candidate.signal_id}, but it was not supplied: no buying trigger is assumed`);
  if (s) {
    if (s.workspace_id !== b.row.lead_candidate.workspace_id) throw new Error("signal and lead belong to different workspaces");
    if (b.row.lead_candidate.signal_id && b.row.lead_candidate.signal_id !== s.id) throw new Error("the supplied signal is not the one the lead names");
    const lisa = obj(obj(s.normalized_value).lisa);
    const level = str(obj(lisa.verification).level) ?? "unverified";
    const read = obj(lisa.facts);
    const disproven = isDisproven(level) || isDisproven(s.lifecycle_status);
    if (disproven) notes.push(`signal ${s.id} is ${isDisproven(s.lifecycle_status) ? s.lifecycle_status : level}: it is not a buying trigger`);
    const evIds: string[] = [];
    if (s.source_url && !disproven) {
      const id = `lisa:${s.id}`;
      evidence.set(id, { id, kind: str(read.read_at) ? "lisa_source_read" : "lisa_signal", url: s.source_url, observed_at: str(read.read_at) ?? null, excerpt: str(lisa.title) });
      evIds.push(id);
    }
    const prospect = str(obj(lisa.assessment).prospect_status);
    const basis = str(s.occurred_at_basis);
    if (!disproven) signals.push({
      id: s.id, kind: str(lisa.category) ?? s.signal_type,
      event_date: basis === "unknown" ? null : (str(lisa.event_date) ?? str(s.occurred_at)?.slice(0, 10) ?? null), date_basis: basis,
      verification: LEVEL_TO_D2[level] ?? "unverified", in_scope: true, prospect_status: prospect, evidence_ids: evIds,
    });
  }
  const synthetic = isSyntheticDiscovery(b.row, s);
  if (synthetic) notes.push("synthetic test data: nothing here is real-world evidence");
  return {
    synthetic, notes,
    input: {
      workspace_id: b.row.lead_candidate.workspace_id, account_id: b.account_id,
      company: { name: b.row.account.name, domain: b.row.account.domain },
      criteria, checks: outChecks, evidence: [...evidence.values()], signals,
      people: b.people ?? [], buyer_personas: b.buyer_personas,
      commercial: b.commercial ?? { state: "none" },
      user_decision: b.user_decision ?? { state: "none" },
    },
  };
}
