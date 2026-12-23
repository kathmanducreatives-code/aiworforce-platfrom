// NAMED-COMPANY LOOKUP — find a company the request names WITHOUT a domain or LinkedIn page, and
// prove who it is (D1 acceptance 2026-12-19: "Qualify AmericanMaid Plastics Inc. as a customer").
//
// The company-record actor (harvestapi/linkedin-company, already on the pipeline allowlist) takes
// `searches`: company names. Each returned record is a CANDIDATE, admitted only when its own name
// has the same identity key as the name asked for (case, punctuation and legal form ignored —
// namedCompanies.ts `companyNameKey`; never a prefix, a typo or a translation):
//
//   resolved   exactly one LinkedIn company page has that name → it is the company; its record is
//              read again by URL in the next step, like every discovered company
//   ambiguous  two or more different pages have that name → NONE is admitted. Two companies are
//              never merged and one is never picked: the user is told, nothing qualifies
//   not_found  no returned record has that name → nothing is admitted ("Acme" ≠ "Acme Labs")
//
// Spend is bounded like every Apify step: the worst case is priced in the plan, reserved in the
// ledger before the run, and a failed run is counted at its worst case and never retried.

import type { ActorInvoker } from "../discoveryProviders/adapters/apify.ts";
import type { ProviderCompany } from "../discoveryProviders/types.ts";
import type { EvidenceItem } from "../candidateObservation.ts";
import { observationFromCompany } from "../candidateObservation.ts";
import { normalizeLinkedInCompanyEnriched } from "../hiringActorNormalizers.ts";
import { companyNameKey } from "../missionContract/namedCompanies.ts";
import { COMPANY_RECORD_ACTOR } from "./canonical.ts";
import { failedChargeUsd, rethrowPending, failureDetail, chargeNote } from "./runErrors.ts";

/** Candidates bought per name: enough to see a second company of the same name. */
export const LOOKUP_RESULTS_PER_NAME = 5;
export const NAMED_LOOKUP_ROUTE = "lead_pipeline_named_company_lookup";

export const lookupWorstCaseUsd = (names: number) =>
  Math.round((COMPANY_RECORD_ACTOR.perStartUsd + COMPANY_RECORD_ACTOR.perItemUsd * names * LOOKUP_RESULTS_PER_NAME) * 1e6) / 1e6;

/** The actor input the plan prices and the run sends: one search per name, as written. */
export const namedLookupInput = (names: readonly string[]) => ({ searches: [...names] });

export type NameResolution =
  | { name: string; state: "resolved"; linkedinUrl: string; recordName: string }
  | { name: string; state: "ambiguous"; candidates: { linkedinUrl: string; recordName: string; domain: string | null }[] }
  | { name: string; state: "not_found"; seen: number };

export interface NamedLookup {
  companies: ProviderCompany[];
  /** Identity evidence only, by LinkedIn slug: HQ, size and industry are re-read by the record step. */
  evidence: Map<string, EvidenceItem[]>;
  jobs: Map<string, never[]>;
  resolutions: NameResolution[];
  rows: number;
  dropped: Record<string, number>;
  spentUsd: number;
  stopped: string | null;
  runId: string | null;
}

const slug = (u: unknown) => /linkedin\.com\/company\/([^/?#\s]+)/i.exec(String(u ?? ""))?.[1]?.toLowerCase().replace(/\/+$/, "") ?? null;

export async function lookupNamedCompanies(
  names: readonly string[], invoke: ActorInvoker | null,
  opts: { maxUsd: number; now: Date; idPrefix: string; missionId?: string | null },
): Promise<NamedLookup> {
  const out: NamedLookup = { companies: [], evidence: new Map(), jobs: new Map(), resolutions: [], rows: 0, dropped: {}, spentUsd: 0, stopped: null, runId: null };
  const asked = [...new Map(names.map((n) => [companyNameKey(n), n.trim()])).values()].filter(Boolean);
  if (!asked.length) return out;
  if (!invoke) { out.stopped = "apify_unavailable"; return out; }
  const worst = lookupWorstCaseUsd(asked.length);
  if (worst > opts.maxUsd + 1e-9) { out.stopped = "budget"; return out; }
  let items: unknown[];
  try {
    const run = await invoke(COMPANY_RECORD_ACTOR.key, namedLookupInput(asked), {
      maxItems: asked.length * LOOKUP_RESULTS_PER_NAME, idempotencyKey: `${opts.idPrefix}:${COMPANY_RECORD_ACTOR.key}:lookup:${asked.map(companyNameKey).sort().join(",")}`,
    });
    items = run.items;
    out.runId = run.runId ?? null;
    out.spentUsd = run.chargedUsd ?? Math.round((COMPANY_RECORD_ACTOR.perStartUsd + COMPANY_RECORD_ACTOR.perItemUsd * items.length) * 1e6) / 1e6;
  } catch (e) {
    rethrowPending(e);
    out.spentUsd = failedChargeUsd(e, worst);
    out.stopped = `company lookup failed (${failureDetail(e)}); ${chargeNote(e)}, not retried`;
    return out;
  }
  // Every returned record, by its own page; one page counted once.
  const at = opts.now.toISOString();
  const records = new Map<string, { norm: ReturnType<typeof normalizeLinkedInCompanyEnriched>; key: string }>();
  for (const raw of items) {
    out.rows++;
    const r = (raw ?? {}) as Record<string, unknown>;
    const s = slug(r.linkedinUrl ?? r.url);
    if (!s) { out.dropped.no_company_linkedin = (out.dropped.no_company_linkedin ?? 0) + 1; continue; }
    if (records.has(s)) { out.dropped.duplicate_row = (out.dropped.duplicate_row ?? 0) + 1; continue; }
    const norm = normalizeLinkedInCompanyEnriched(r);
    records.set(s, { norm, key: companyNameKey(norm.company_name ?? "") });
  }
  for (const name of asked) {
    const k = companyNameKey(name);
    const hits = [...records.entries()].filter(([, v]) => v.key && v.key === k);
    if (!hits.length) { out.resolutions.push({ name, state: "not_found", seen: records.size }); continue; }
    if (hits.length > 1) {
      out.resolutions.push({ name, state: "ambiguous", candidates: hits.map(([s, v]) => ({ linkedinUrl: `https://www.linkedin.com/company/${s}`, recordName: v.norm.company_name ?? "", domain: v.norm.canonical_domain ?? null })) });
      continue;
    }
    const [s, v] = hits[0];
    const linkedinUrl = v.norm.linkedin_company_url ?? `https://www.linkedin.com/company/${s}`;
    out.resolutions.push({ name, state: "resolved", linkedinUrl, recordName: v.norm.company_name ?? name });
    const obs = observationFromCompany(v.norm, {
      capability: "company_discovery", actor_key: COMPANY_RECORD_ACTOR.key, provider: "apify", route_id: NAMED_LOOKUP_ROUTE,
      plan_version: null, provider_call_id: out.runId, mission_id: opts.missionId ?? null, observed_at: at,
    }, []);
    // The lookup proves WHICH page is the named company, nothing else: the record step re-reads it.
    out.evidence.set(s, obs.evidence.filter((ev) => ev.dimension === "identity"));
    out.jobs.set(s, []);
    out.companies.push({
      provider: "apify", recordId: v.norm.external_source_id, retrievedAt: at,
      name: v.norm.company_name ?? name, domain: v.norm.canonical_domain, linkedinUrl,
      industry: v.norm.provider_industry ? [v.norm.provider_industry] : null, assertedFilters: [], ignoredFilters: [],
    });
  }
  return out;
}

/** One line per name, for the run's step report. */
export function resolutionSummary(rs: readonly NameResolution[]): string {
  return rs.map((r) => r.state === "resolved" ? `"${r.name}" identified as ${r.linkedinUrl}`
    : r.state === "ambiguous" ? `"${r.name}" is ambiguous: ${r.candidates.length} different companies have that name (${r.candidates.map((c) => c.linkedinUrl).join(", ")}); none was chosen — supply its website or LinkedIn page`
    : `"${r.name}" not found: no company record of ${r.seen} returned has that exact name; nothing was guessed`).join("; ");
}
