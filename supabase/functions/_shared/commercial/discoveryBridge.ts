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
import type { StrengthCriterion } from "./criteriaStrength.ts";

export const DISCOVERY_BRIDGE_VERSION = "discovery-bridge-d2-1" as const;

/** The company record proves these dimensions (strategy.ts `apify.linkedin_company_record`). */
export const RECORD_ACTOR = "apify_linkedin_company_details";
const RECORD_PROVES = new Set(["known_companies", "company_size", "geography", "headquarters", "presence"]);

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
  buyer_personas: readonly string[];
  people?: readonly PersonIn[];
  commercial?: CommercialIn;
  user_decision?: CompanyAssessmentInput["user_decision"];
}
export interface BridgeOutput { input: CompanyAssessmentInput; synthetic: boolean; notes: string[] }

export function assessmentInputFromDiscovery(b: BridgeInput): BridgeOutput {
  const notes: string[] = [];
  const pipe = obj(obj(b.row.lead_candidate.raw).agentory_pipeline);
  const checks = (Array.isArray(obj(pipe.qualification).checks) ? obj(pipe.qualification).checks : []) as SavedCheck[];
  const evidence = new Map<string, EvidenceRef>();
  const outChecks: CriterionCheckIn[] = [];
  for (const c of checks) {
    const ids: string[] = [];
    for (const e of c.evidence ?? []) {
      if (!e?.evidence_id) continue;
      ids.push(e.evidence_id);
      if (!evidence.has(e.evidence_id)) evidence.set(e.evidence_id, { id: e.evidence_id, kind: "provider_record", url: e.url ?? null, observed_at: e.observed_at ?? null });
    }
    const fromRecord = (c.actor ?? null) === RECORD_ACTOR && RECORD_PROVES.has(c.dimension);
    outChecks.push({ criterion_id: c.criterion_id, result: c.result, basis: fromRecord ? "proven" : "provider_reported", reason: c.reason, evidence_ids: ids });
  }

  // Provider labels that match an exclusion the engine left unknown → provider-reported possible exclusion.
  const label = [str(b.row.account.industry), ...(Array.isArray(obj(obj(b.row.account.raw).agentory_pipeline).company_facts) ? [] :
    ((obj(obj(obj(obj(b.row.account.raw).agentory_pipeline).company_facts).industry).value as unknown[] | undefined) ?? []).map(String))].filter(Boolean).join(" | ");
  for (const c of b.criteria) {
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
    const evIds: string[] = [];
    if (s.source_url) {
      const id = `lisa:${s.id}`;
      evidence.set(id, { id, kind: str(read.read_at) ? "lisa_source_read" : "lisa_signal", url: s.source_url, observed_at: str(read.read_at) ?? null, excerpt: str(lisa.title) });
      evIds.push(id);
    }
    const prospect = str(obj(lisa.assessment).prospect_status);
    const basis = str(s.occurred_at_basis);
    signals.push({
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
      criteria: b.criteria, checks: outChecks, evidence: [...evidence.values()], signals,
      people: b.people ?? [], buyer_personas: b.buyer_personas,
      commercial: b.commercial ?? { state: "none" },
      user_decision: b.user_decision ?? { state: "none" },
    },
  };
}
