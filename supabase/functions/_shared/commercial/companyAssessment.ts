// D2 · ONE COMPANY, FOUR SEPARATE QUESTIONS (architecture rev 3 §6; deterministic part). PURE.
//
// Built from what ATLAS and LISA already stored — no provider call, no model call:
//
//   eligibility     MANDATORY criteria and exclusions only (criteriaStrength.ts). A proven failure
//                   → ineligible; anything unknown → pending; a failure resting only on a
//                   provider's claim → pending with basis "provider_reported" (rev 3 D11: a
//                   provider claim never makes a company ineligible).
//   alignment       PREFERRED criteria: aligned / deviation / unknown. Never rejects.
//   buying_trigger  the LISA signals for this company: present (verified), unverified, or none.
//                   A signal LISA marked out of scope or not a prospect is never a trigger.
//   buyer_fit       people whose title matches the Brain's buyer personas. Provider-reported people
//                   are "reported, not verified"; nobody is invented.
//   product_fit     only from a CURRENT shared commercial assessment (M2) whose reasons cite known
//                   evidence; otherwise "not_assessed".
//
// Every statement carries evidence ids that exist in `evidence`; an id that does not resolve is
// dropped and counted, never shown. "Qualified" is not a field: nothing here claims full
// commercial qualification.

import type { StrengthCriterion } from "./criteriaStrength.ts";

export const COMPANY_ASSESSMENT_VERSION = "company-assessment-d2-1" as const;

export type EvidenceKind = "verification_record" | "website" | "lisa_signal" | "lisa_source_read" | "provider_record" | "commercial_assessment";
export interface EvidenceRef { id: string; kind: EvidenceKind; url: string | null; observed_at: string | null; excerpt?: string | null }

export type CheckOutcome = "pass" | "fail" | "unknown";
export type CheckBasis = "proven" | "provider_reported";
export interface CriterionCheckIn { criterion_id: string; result: CheckOutcome; basis: CheckBasis; reason: string; evidence_ids: string[] }

export interface SignalIn {
  id: string; kind: string; event_date: string | null; date_basis: string | null;
  verification: "verified" | "corroborated" | "self_reported" | "unverified" | string;
  in_scope: boolean; prospect_status?: string | null; evidence_ids: string[];
}
/** Sources disagree about the event, or it was withdrawn (LISA `verification.level` / `lifecycle_status`). */
export const isDisproven = (level: string | null | undefined): boolean => level === "contradicted" || level === "retracted";
export interface PersonIn { name: string | null; title: string | null; source: string; company_domain: string | null; evidence_ids: string[]; verified?: boolean }
export interface CommercialIn {
  state: "none" | "current" | "stale" | "failed" | "not_assessed_budget";
  assessment_id?: string | null;
  product_fit?: { summary: string; evidence_ids: string[] } | null;
}

export interface CompanyAssessmentInput {
  workspace_id: string;
  account_id: string;
  company: { name: string; domain: string | null };
  criteria: readonly StrengthCriterion[];
  checks: readonly CriterionCheckIn[];
  evidence: readonly EvidenceRef[];
  signals: readonly SignalIn[];
  people: readonly PersonIn[];
  buyer_personas: readonly string[];
  commercial: CommercialIn;
  user_decision: { state: "none" | "pursue" | "rejected" | "snoozed"; reason?: string | null };
}

export interface CompanyAssessmentD2 {
  version: typeof COMPANY_ASSESSMENT_VERSION;
  workspace_id: string; account_id: string; company: { name: string; domain: string | null };
  eligibility: {
    status: "eligible" | "pending" | "ineligible";
    basis: CheckBasis;
    failed: { criterion_id: string; label: string; reason: string; evidence_ids: string[] }[];
    /** Mandatory criteria passed on PROVEN evidence (added 2026-12-23 for partial credit in ranking). */
    passed: { criterion_id: string; label: string; evidence_ids: string[] }[];
    pending_on: { criterion_id: string; label: string; reason: string }[];
    excluded_by: { criterion_id: string; label: string; evidence_ids: string[] } | null;
    warnings: string[];
  };
  alignment: { items: { criterion_id: string; label: string; status: "aligned" | "deviation" | "unknown"; reason: string; evidence_ids: string[] }[];
    summary: { aligned: number; deviation: number; unknown: number } };
  buying_trigger: { status: "present" | "unverified" | "none";
    signals: { id: string; kind: string; event_date: string | null; date_basis: string | null; verification: string; evidence_ids: string[] }[] };
  buyer_fit: { status: "reported_unverified" | "verified" | "none_found";
    people: { name: string | null; title: string; persona: string; source: string; verified: boolean; evidence_ids: string[] }[] };
  product_fit: { status: "not_assessed" | "assessed"; summary: string | null; evidence_ids: string[]; reason: string };
  user_decision: CompanyAssessmentInput["user_decision"];
  actionable: boolean;
  evidence: EvidenceRef[];
  dropped_evidence_refs: number;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const ABBREV: Record<string, string> = { ceo: "chief executive officer", coo: "chief operating officer", vp: "vice president", ops: "operations", cofounder: "co founder" };
const STOP = new Set(["of", "the", "and", "for", "&"]);
function titleTokens(t: string): Set<string> {
  const out = new Set<string>();
  for (const w of norm(t.replace(/co-founder/gi, "cofounder")).split(" ")) {
    for (const x of (ABBREV[w] ?? w).split(" ")) if (x && !STOP.has(x)) out.add(x);
  }
  return out;
}
const PAST_ROLE_RE = /\b(?:former|formerly|previously|retired|past|emeritus|ex)\b[\s-]|\bex-|\(\s*\d{4}\s*[–-]\s*\d{4}\s*\)/i;
/** A title matches a persona when it contains every word of the persona (order and "of" ignored). */
export function personaFor(title: string | null, personas: readonly string[]): string | null {
  if (!title || !title.trim()) return null;
  // A PAST ROLE IS NOT A BUYER (2026-12-23): "Former COO", "Ex-Head of Operations", "COO (2015–2019)",
  // "Retired CEO" describe someone who no longer holds the role — stale employment never matches.
  if (PAST_ROLE_RE.test(title)) return null;
  const t = titleTokens(title);
  for (const p of personas) {
    const want = titleTokens(p);
    if (want.size === 0) continue;
    // "Founder" also matches "Co-Founder"; "Head of Operations" never matches "Head of Sales".
    const ok = [...want].every((w) => t.has(w) || (w === "founder" && t.has("cofounder")));
    if (ok) return p;
  }
  return null;
}

export function assessCompany(i: CompanyAssessmentInput): CompanyAssessmentD2 {
  const known = new Map(i.evidence.map((e) => [e.id, e]));
  let dropped = 0;
  const refs = (ids: readonly string[]) => ids.filter((id) => { const ok = known.has(id); if (!ok) dropped++; return ok; });
  const checkFor = new Map(i.checks.map((c) => [c.criterion_id, c]));

  const failed: CompanyAssessmentD2["eligibility"]["failed"] = [];
  const passed: CompanyAssessmentD2["eligibility"]["passed"] = [];
  const pending: CompanyAssessmentD2["eligibility"]["pending_on"] = [];
  const warnings = i.criteria.flatMap((c) => c.warnings);
  let excluded: CompanyAssessmentD2["eligibility"]["excluded_by"] = null;
  let providerOnlyFailure = false;
  const alignment: CompanyAssessmentD2["alignment"]["items"] = [];

  for (const c of i.criteria) {
    const ch = checkFor.get(c.id);
    const ev = ch ? refs(ch.evidence_ids) : [];
    // A check with no resolvable evidence cannot pass or fail anything: it is unknown.
    const result: CheckOutcome = !ch ? "unknown" : ch.result !== "unknown" && ev.length === 0 ? "unknown" : ch.result;
    if (c.strength === "excluded") {
      // For an exclusion, "fail" means the company MATCHES the excluded value.
      if (result === "fail" && ch!.basis === "proven") excluded = { criterion_id: c.id, label: c.label, evidence_ids: ev };
      else if (result === "fail") { providerOnlyFailure = true; pending.push({ criterion_id: c.id, label: c.label, reason: `possible exclusion reported by a provider: ${ch!.reason}` }); }
      // An exclusion nobody has ruled out keeps the company pending, as ATLAS eligibility does.
      else if (result === "unknown") pending.push({ criterion_id: c.id, label: c.label, reason: ch?.reason || "not ruled out yet" });
      continue;
    }
    if (c.strength === "mandatory") {
      if (result === "fail" && ch!.basis === "proven") failed.push({ criterion_id: c.id, label: c.label, reason: ch!.reason, evidence_ids: ev });
      else if (result === "fail") { providerOnlyFailure = true; pending.push({ criterion_id: c.id, label: c.label, reason: `reported by a provider, not proven: ${ch!.reason}` }); }
      else if (result === "unknown") pending.push({ criterion_id: c.id, label: c.label, reason: ch?.reason || "not established yet" });
      else if (result === "pass" && ch!.basis === "proven") passed.push({ criterion_id: c.id, label: c.label, evidence_ids: ev });
      else if (result === "pass") pending.push({ criterion_id: c.id, label: c.label, reason: `reported by a provider, not proven: ${ch!.reason}` });
      continue;
    }
    alignment.push({ criterion_id: c.id, label: c.label, reason: ch?.reason || "not established yet", evidence_ids: ev,
      status: result === "pass" ? "aligned" : result === "fail" ? "deviation" : "unknown" });
  }

  // NOTHING CHECKED IS NOT "ELIGIBLE". With no gate rule and no established check there is nothing to pass.
  if (!excluded && !failed.length && !passed.length && !pending.length && !alignment.some((a) => a.status !== "unknown")) {
    pending.push({ criterion_id: "eligibility:unchecked", label: "required rules", reason: "no required rule has been checked for this company" });
  }
  const status: CompanyAssessmentD2["eligibility"]["status"] = excluded || failed.length ? "ineligible" : pending.length ? "pending" : "eligible";
  const basis: CheckBasis = status === "ineligible" ? "proven" : providerOnlyFailure ? "provider_reported" : "proven";

  // A contradicted or retracted event evidences nothing: it is never a trigger, not even an unverified one.
  const triggers = i.signals
    .filter((s) => !isDisproven(s.verification) && s.in_scope && s.prospect_status !== "not_a_prospect")
    .map((s) => ({ id: s.id, kind: s.kind, event_date: s.event_date, date_basis: s.date_basis, verification: s.verification, evidence_ids: refs(s.evidence_ids) }))
    .filter((s) => s.evidence_ids.length > 0);
  const verifiedTrigger = triggers.some((s) => s.verification === "verified" || s.verification === "corroborated");

  const people = i.people
    .map((p) => ({ p, persona: personaFor(p.title, i.buyer_personas) }))
    .filter((x) => x.persona && x.p.title)
    .map(({ p, persona }) => ({ name: p.name, title: p.title!, persona: persona!, source: p.source, verified: p.verified === true, evidence_ids: refs(p.evidence_ids) }))
    .filter((p) => p.evidence_ids.length > 0);

  const pf = i.commercial.state === "current" && i.commercial.product_fit ? { ...i.commercial.product_fit, evidence_ids: refs(i.commercial.product_fit.evidence_ids) } : null;
  const product_fit: CompanyAssessmentD2["product_fit"] = pf && pf.evidence_ids.length > 0
    ? { status: "assessed", summary: pf.summary, evidence_ids: pf.evidence_ids, reason: "from the current shared commercial assessment" }
    : { status: "not_assessed", summary: null, evidence_ids: [], reason: i.commercial.state === "current" ? "the assessment cited no evidence for product fit"
      : i.commercial.state === "not_assessed_budget" ? "not assessed within the approved budget" : i.commercial.state === "stale" ? "the assessment is out of date"
      : i.commercial.state === "failed" ? "the assessment failed validation" : "no commercial assessment has been made" };

  return {
    version: COMPANY_ASSESSMENT_VERSION, workspace_id: i.workspace_id, account_id: i.account_id, company: i.company,
    eligibility: { status, basis, failed, passed, pending_on: pending, excluded_by: excluded, warnings },
    alignment: { items: alignment, summary: { aligned: alignment.filter((a) => a.status === "aligned").length,
      deviation: alignment.filter((a) => a.status === "deviation").length, unknown: alignment.filter((a) => a.status === "unknown").length } },
    buying_trigger: { status: verifiedTrigger ? "present" : triggers.length ? "unverified" : "none", signals: triggers },
    buyer_fit: { status: people.some((p) => p.verified) ? "verified" : people.length ? "reported_unverified" : "none_found", people },
    product_fit,
    user_decision: i.user_decision,
    // rev 3 §6.2: never actionable when proven ineligible, excluded or rejected by the user.
    actionable: status !== "ineligible" && !excluded && i.user_decision.state !== "rejected",
    evidence: [...known.values()],
    dropped_evidence_refs: dropped,
  };
}
