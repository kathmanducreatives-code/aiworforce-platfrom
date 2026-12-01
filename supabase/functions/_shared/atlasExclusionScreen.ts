// ATLAS EXCLUSION SCREENING for a recorded company (specialist qualification, 2026-12-01).
//
// ONE rule, shared with discovery: whole words plus the reviewed aliases (exclusionPhrase.ts).
// It answers five different things and never collapses them:
//
//   not_applicable      the Company Brain has no exclusions and no rejected accounts
//   unknown             the Company Brain context could not be read
//   needs_verification  exclusions exist, but there is no industry evidence to screen against
//   passed              evidence exists and no exclusion matches it
//   rejected            the evidence (or the company itself) matches an exclusion — with its source
//
// The exclusions come from the canonical ATLAS Brain contract (atlasView): the profile's ICP
// disqualifiers and the APPROVED, servable memory exclusions, each with its provenance, plus the
// accounts a person rejected. Pure.

import { exclusionMatches, normalizePhrase } from "./exclusionPhrase.ts";

export type ExclusionKind = "industry" | "company_type" | "company" | "domain" | "keyword";
export interface ExclusionRef {
  kind: ExclusionKind;
  value: string;
  /** "profile": the Company Brain's ICP; "memory": an approved, servable memory (with its id). */
  source: "profile" | "memory";
  memory_id: string | null;
}
export type ScreenStatus = "not_applicable" | "unknown" | "needs_verification" | "passed" | "rejected";
export interface ScreenResult { status: ScreenStatus; matched: ExclusionRef | null; evidence: string; checked: ExclusionRef[] }

export interface ScreenInput {
  /** The ATLAS Brain contract's exclusions; null = the Brain context could not be read. */
  exclusions: ExclusionRef[] | null;
  rejectedAccountRefs: readonly string[];
  company: { name: string | null; domain: string | null; account_id: string | null };
  /** Industry evidence actually recorded for the company (provider label, LISA's industry match…). */
  industryEvidence: readonly string[];
  /**
   * Text that may NAME an excluded industry (the recorded event's title) but is not industry
   * evidence: it can reject ("opens a consumer retail store"); it never makes screening "passed".
   */
  contextText?: readonly string[];
}

const host = (d: string | null) => (d ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

export function screenExclusions(i: ScreenInput): ScreenResult {
  if (i.exclusions === null) return { status: "unknown", matched: null, checked: [], evidence: "Company Brain context unavailable: exclusions could not be checked" };
  const refs = i.exclusions;
  if (!refs.length && !i.rejectedAccountRefs.length) return { status: "not_applicable", matched: null, checked: [], evidence: "no exclusions are configured in your Company Brain" };
  const say = (r: ExclusionRef) => `${r.kind.replace("_", " ")} "${r.value}" (${r.source === "memory" ? `approved memory ${r.memory_id}` : "Company Brain profile"})`;
  // The company itself: an explicit company / domain exclusion, or an account a person rejected.
  if (i.company.account_id && i.rejectedAccountRefs.includes(i.company.account_id)) {
    return { status: "rejected", matched: null, checked: refs, evidence: "an account a person rejected" };
  }
  const d = host(i.company.domain);
  for (const r of refs) {
    if (r.kind === "domain" && d && (d === host(r.value) || d.endsWith(`.${host(r.value)}`))) return { status: "rejected", matched: r, checked: refs, evidence: `excluded ${say(r)}` };
    if (r.kind === "company" && i.company.name && normalizePhrase(i.company.name) === normalizePhrase(r.value)) return { status: "rejected", matched: r, checked: refs, evidence: `excluded ${say(r)}` };
  }
  // Industry-like exclusions need industry EVIDENCE; a name is not evidence of an industry.
  const industryRefs = refs.filter((r) => r.kind === "industry" || r.kind === "company_type" || r.kind === "keyword");
  const ev = i.industryEvidence.map((x) => x.trim()).filter(Boolean);
  for (const r of industryRefs) {
    const hit = ev.find((e) => exclusionMatches(e, r.value)) ?? (i.contextText ?? []).find((t) => exclusionMatches(t, r.value))
      ?? (r.kind === "keyword" && i.company.name && exclusionMatches(i.company.name, r.value) ? i.company.name : undefined);
    if (hit) return { status: "rejected", matched: r, checked: refs, evidence: `"${hit}" matches ${say(r)}` };
  }
  if (industryRefs.length && !ev.length) {
    return { status: "needs_verification", matched: null, checked: refs, evidence: `no industry evidence is recorded for this company to screen against ${industryRefs.length} exclusion${industryRefs.length === 1 ? "" : "s"}` };
  }
  return { status: "passed", matched: null, checked: refs, evidence: ev.length ? `screened against ${refs.length} exclusion${refs.length === 1 ? "" : "s"}: "${ev.join('", "')}" matches none` : "screened: no exclusion names this company" };
}
