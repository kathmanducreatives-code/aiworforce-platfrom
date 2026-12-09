// LISA V2.2 → ATLAS VERIFICATION: reuse what LISA already read, research only the gaps. PURE.
//
// A lead that came from a LISA signal may already have company-level facts LISA read from an original
// source (lisa.facts; each with its verbatim passage and URL). ATLAS's verification planner
// (verifyExisting.planLead) uses them BEFORE deciding what to buy:
//   * a fact that settles a hard criterion is evidence (authority rule `lisa_grounded_company_statement`);
//   * when those facts already prove a HARD MISMATCH, nothing is bought for that lead;
//   * when they cover every record dimension the criteria need, the company record is not bought.
// What LISA does NOT establish stays an explicit research gap:
//   unresolved identity (no domain/name match), stale (> HELD_FACT_MAX_AGE_DAYS), contradictory sources,
//   partial scope (a site's or a country's headcount is never the company's), planned/forecast numbers,
//   and dimensions LISA never states for the company (headquarters — a facility's location is not the HQ —
//   and who the company sells to).

import type { EvidenceItem } from "../candidateObservation.ts";
import { EVIDENCE_VALIDITY_DAYS } from "../candidateObservation.ts";
import { authorityForEvidence, authorityRecord, statusForAuthority } from "../evidenceAuthority.ts";
import { HELD_FACT_MAX_AGE_DAYS, type HeldFact, type HeldFactsV1 } from "../signalHandoff.ts";
import { normalizeCompany } from "../lisa/sourceQuality.ts";
import { canonicalDomain } from "./identity.ts";

/** What a lead carries from the LISA signal it came from (loaded by the service; null when none). */
export interface LisaHeldForLead {
  signal_id: string;
  held: HeldFactsV1;
  /** The signal's own sources contradict each other (signalHandoff.evidenceLevel === "contradicted"). */
  contradicted: boolean;
}

export interface LisaEvidence {
  items: EvidenceItem[];
  /** Record dimensions the items settle ("company_size", "industry"). */
  covers: string[];
  /** Why LISA's facts cannot answer a dimension (explicit research gaps; never silently dropped). */
  gaps: { criterion_id: string; dimension: string; reason: string }[];
  /** One line for the plan: what was reused and from where. */
  summary: string | null;
}

export const LISA_SOURCE = "lisa_source_read";
const DAY = 86_400_000;
const COMPANY_SCOPES = new Set(["company", "global"]);

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** A company-wide count as a band, honouring its comparator. Planned numbers are not a size. */
export function sizeBand(f: HeldFact): { min: number; max: number | null } | null {
  const n = Number(f.value);
  if (!Number.isFinite(n) || n <= 0) return null;
  switch (f.qualifier ?? "exact") {
    case "exact": return { min: Math.round(n), max: Math.round(n) };
    case "approximate": return { min: Math.floor(n * 0.9 + 1e-9), max: Math.ceil(n * 1.1 - 1e-9) };
    case "at_least": return { min: Math.round(n), max: null };
    case "less_than": return n > 1 ? { min: 1, max: Math.ceil(n) - 1 } : null;
    default: return null; // "planned" — a forecast is not the company's size
  }
}

export function lisaEvidence(
  lead: { leadId: string; name: string | null; domain: string | null },
  lisa: LisaHeldForLead | null | undefined, now: Date,
): LisaEvidence {
  const none: LisaEvidence = { items: [], covers: [], gaps: [], summary: null };
  if (!lisa?.held) return none;
  const h = lisa.held;
  const gap = (dimension: string, reason: string) => ({ criterion_id: `lisa:${dimension}`, dimension, reason });
  // IDENTITY: LISA's facts are about the lead's company only when the source itself states the lead's
  // domain (a quoted company_domain fact). A matching NAME alone is not identity: the shared engine admits
  // canonical evidence only beside a proven identity item naming the company's own domain.
  const leadDomain = canonicalDomain(lead.domain);
  const heldDomain = canonicalDomain(h.facts.company_domain ? String(h.facts.company_domain.value) : null);
  const heldName = h.facts.company_name ? normalizeCompany(String(h.facts.company_name.value)) : "";
  if (!leadDomain || !heldDomain || leadDomain !== heldDomain) {
    return { ...none, gaps: [gap("identity", heldDomain && leadDomain && heldDomain !== leadDomain
      ? `LISA's source names ${heldDomain}, not ${leadDomain}: its facts are not reused`
      : heldName && heldName === normalizeCompany(lead.name ?? "")
        ? "LISA's source names this company but not its domain: identity unresolved, its facts are not reused"
        : "LISA's source does not establish that it is about this company: its facts are not reused")] };
  }
  const readAt = h.read_at ? Date.parse(h.read_at) : NaN;
  if (!Number.isFinite(readAt)) return { ...none, gaps: [gap("company_size", "LISA's facts carry no read date: re-checked, not reused")] };
  if ((now.getTime() - readAt) / DAY > HELD_FACT_MAX_AGE_DAYS) {
    return { ...none, gaps: [gap("company_size", `LISA read its source on ${h.read_at!.slice(0, 10)}, more than ${HELD_FACT_MAX_AGE_DAYS} days ago: re-checked, not reused`)] };
  }
  if (lisa.contradicted) return { ...none, gaps: [gap("company_size", "the signal's sources contradict each other: LISA's facts are not reused")] };

  const items: EvidenceItem[] = [];
  const covers: string[] = [];
  const gaps: LisaEvidence["gaps"] = [];
  const make = (dimension: "company_size_band" | "industry", claim: "company_size" | "industry", value: unknown, f: HeldFact): EvidenceItem => {
    const d = authorityForEvidence({ claim, source: LISA_SOURCE, field: "grounded_company_statement", observed_at: h.read_at!, now,
      quality: { lisa_company_grounded: true, verify_identity_matched: true } });
    const days = EVIDENCE_VALIDITY_DAYS[dimension];
    return {
      evidence_id: `ev_lisa_${fnv(`${lisa.signal_id}|${dimension}|${JSON.stringify(value)}`)}`,
      company_key: lead.leadId, dimension, value,
      status: statusForAuthority(d.authority),
      source: { provider: "lisa", actor: LISA_SOURCE, provider_call_id: null, url: f.source_url, excerpt: f.excerpt },
      method: "model_extraction", observed_at: h.read_at!,
      valid_until: days == null ? null : new Date(readAt + days * DAY).toISOString(),
      confidence: d.authority === "proven" ? "medium" : "low",
      derived_from: [`signal_events:${lisa.signal_id}`], mission_id: null, origin: "signals", authority: authorityRecord(d),
    };
  };
  const emp = h.facts.employee_count;
  if (!emp) gaps.push(gap("company_size", "LISA's source does not state the company's size"));
  else if (!COMPANY_SCOPES.has(emp.scope ?? "")) gaps.push(gap("company_size", `LISA's source gives ${emp.value} ${emp.scope ?? "unspecified-scope"} employees, not the whole company`));
  else {
    const band = sizeBand(emp);
    if (!band) gaps.push(gap("company_size", `LISA's figure (${emp.value}, ${emp.qualifier}) is not a current company size`));
    else { items.push(make("company_size_band", "company_size", band, emp)); covers.push("company_size", "headcount"); }
  }
  const ind = h.facts.industry;
  if (ind && typeof ind.value === "string" && ind.value.trim()) { items.push(make("industry", "industry", ind.value.trim(), ind)); covers.push("industry"); }
  else gaps.push(gap("industry", "LISA's source does not state the company's industry"));
  gaps.push(gap("geography", "LISA reads event locations, not the company's headquarters: headquarters stays a research need"));
  const proven = items.filter((i) => i.status === "proven");
  // The identity item the shared engine requires before it admits canonical evidence: the source's own
  // statement of the company's domain, quoted.
  const idf = h.facts.company_domain!;
  if (proven.length) {
    proven.unshift({
      evidence_id: `ev_lisa_${fnv(`${lisa.signal_id}|identity|${heldDomain}`)}`, company_key: lead.leadId, dimension: "identity",
      value: { domain: heldDomain, linkedin_company_url: null, name: h.facts.company_name ? String(h.facts.company_name.value) : lead.name },
      status: "proven", source: { provider: "lisa", actor: LISA_SOURCE, provider_call_id: null, url: idf.source_url, excerpt: idf.excerpt },
      method: "model_extraction", observed_at: h.read_at!, valid_until: null, confidence: "medium",
      derived_from: [`signal_events:${lisa.signal_id}`], mission_id: null, origin: "signals",
    });
  }
  return {
    items: proven,
    covers: [...new Set(covers.filter((c) => proven.some((i) => (c === "industry" && i.dimension === "industry") || ((c === "company_size" || c === "headcount") && i.dimension === "company_size_band"))))],
    gaps,
    summary: proven.length ? `LISA grounded facts (${proven.filter((i) => i.dimension !== "identity").map((i) => i.dimension === "industry" ? `industry "${i.value}"` : `size ${JSON.stringify(i.value)}`).join(", ")}; read ${h.read_at!.slice(0, 10)} from ${h.source_url ?? "the original source"})` : null,
  };
}
