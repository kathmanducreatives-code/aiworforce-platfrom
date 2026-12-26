// Pipeline leads → the rows the existing Leads dashboard and ATLAS read
// (`accounts`, `contacts`, `lead_candidates`), the same shape as the provider
// discovery projection (discoveryProviders/leadProjection.ts), attribution in
// `raw.agentory_pipeline`.
//
//   existing Lead     never re-created: the row is an UPDATE of that Lead's
//                     attribution only (its id, stage, status are untouched)
//   ineligible        not projected
//   phone             the number is written to contacts.phone only when the
//                     enrichment authorization returned one AND its class is
//                     person-associated or verified; its class, verification,
//                     provenance and do-not-call flag go in raw. A switchboard
//                     goes in raw only. Nothing here sends anything.
//   mission (plan)    a NEW lead carries `plan_id` = the run's task_plans row, which is
//                     what the Workbench Leads table reads. An EXISTING lead keeps its
//                     row and plan_id; the run's plan is in its attribution
//                     (`raw.agentory_pipeline.plan_id`), which the table also matches.
//
// Pure: returns rows; the caller writes them.

import type { PipelineLead, PipelineRun } from "./pipeline.ts";

export const PIPELINE_ATTRIBUTION_VERSION = "lead-pipeline-v1" as const;

export interface PipelineRow {
  /** When set, update this existing Lead's attribution; do not insert. */
  existingLeadId: string | null;
  account: { workspace_id: string; name: string; domain: string | null; website_url: string | null; linkedin_url: string | null; location: string | null; industry: string | null; employee_count: string | null; source: string; raw: Record<string, unknown> };
  contact: { workspace_id: string; full_name: string | null; title: string | null; linkedin_url: string | null; company: string | null; location: string | null; email: null; phone: string | null; source: string; raw: Record<string, unknown> } | null;
  lead_candidate: { workspace_id: string; plan_id?: string; signal_id?: string; lead_type: string; status: string; fit_score: number | null; priority: number | null; reason: string; next_action: string | null; raw: Record<string, unknown> };
}

export function projectPipelineLead(l: PipelineLead, ctx: { workspaceId: string; values: PipelineRun["contactValues"]; planId?: string | null; signalId?: string | null }): PipelineRow | null {
  // Rejected leads never reach the Leads tables; neither does a lead screened
  // out before verification (nothing was verified, nothing is for review).
  if (l.statuses.qualification === "ineligible" || l.statuses.screening === "screened_out") return null;
  const v = l.person ? ctx.values.find((x) => x.personKey === l.person!.key) : undefined;
  const writable = v && (v.class === "unverified_person_associated" || v.class === "verified_person_direct") && !l.phone?.doNotCall;
  const attribution = {
    version: PIPELINE_ATTRIBUTION_VERSION, icp: l.icpId, statuses: l.statuses, qualification: l.qualification, canonical_record: l.canonicalRecord,
    rank: { score: l.rank.score, lane: l.rank.lane, explanation: l.rank.explanation, factors: l.rank.factors },
    signals: l.signals.map((s) => ({ id: s.signalId, type: s.type, source_url: s.sourceUrl, event_date: s.eventDate, collected_at: s.collectedAt, recency: s.recency, confidence: s.confidence, provider: s.provider, actor: s.actor, cost: s.cost, corroboration: s.corroboration, excerpt: s.evidence.excerpt })),
    outreach_blockers: l.outreachBlockers, provenance: l.provenance, company_ids: l.company.providerCompanyIds,
    // `status: qualified` below is the COMPANY's verdict; the contact's role is verified separately.
    contact_verification: l.person?.verification ?? null,
    business_model: l.businessModel ?? null,
    ...(l.acceptedAsLikely ? { accepted_as_likely: true } : {}),
    ...(ctx.planId ? { plan_id: ctx.planId } : {}),
  };
  const loc = [l.company.hq.city, l.company.hq.region, l.company.hq.country].filter(Boolean).join(", ") || null;
  return {
    existingLeadId: l.existingLeadIds[0] ?? null,
    account: {
      workspace_id: ctx.workspaceId, name: l.company.name ?? l.company.domain ?? "Unknown company", domain: l.company.domain,
      website_url: l.company.domain ? `https://${l.company.domain}` : null, linkedin_url: l.company.linkedinUrl, location: loc,
      industry: l.company.industry[0] ?? null, employee_count: l.company.employeeCount != null ? String(l.company.employeeCount) : null,
      source: `lead_pipeline:${l.provenance.providers.join("+")}`, raw: { agentory_pipeline: { ...attribution,
        // Each company fact with its status: verified only by company evidence (the LinkedIn record),
        // provider_reported when only a discovery row says it, unknown when nobody does.
        company_facts: {
          headquarters: loc ? { value: loc, status: l.company.hq.source === "apify_linkedin_company_details" ? "verified" : "provider_reported", source: l.company.hq.source } : { value: null, status: "unknown", source: null },
          industry: l.company.industry.length ? { value: l.company.industry, status: "provider_reported", source: l.provenance.providers.join("+") } : { value: null, status: "unknown", source: null },
          employee_count: l.company.employeeCount != null ? { value: l.company.employeeCount, status: "provider_reported", source: l.provenance.providers.join("+") } : { value: null, status: "unknown", source: null },
        } } },
    },
    contact: l.person ? {
      workspace_id: ctx.workspaceId, full_name: l.person.name, title: l.person.title, linkedin_url: l.person.linkedinUrl, company: l.company.name,
      // The PERSON's location as the provider reports it — kept on the contact, never on the account
      // (the account's location is the company's headquarters, from company evidence only).
      location: l.person.location ?? null, email: null, phone: writable ? v!.e164 : null, source: "lead_pipeline:leadocean",
      raw: { agentory_pipeline: { version: PIPELINE_ATTRIBUTION_VERSION, person_key: l.person.key,
        person_location: l.person.location ? { value: l.person.location, status: "provider_reported", source: "leadocean" } : null, provider_person_id: l.person.providerPersonId, role_family: l.person.roleFamily, role_family_source: l.person.verification.role, verification: l.person.verification, phone: l.phone } },
    } : null,
    lead_candidate: {
      workspace_id: ctx.workspaceId, ...(ctx.planId ? { plan_id: ctx.planId } : {}),
      // D1 · A LISA → ATLAS hand-off lead names its canonical signal (ORION links the buying trigger by it);
      // persistRows stores it in the lead's provenance, never in the legacy column (leadSignal.ts).
      ...(ctx.signalId ? { signal_id: ctx.signalId } : {}),
      lead_type: "lead_pipeline",
      status: l.statuses.qualification === "eligible" ? "qualified" : "new",
      // OUTREACH ORDER (ranking.ts), never company fit. The column name is historical.
      fit_score: l.rank.score, priority: null,
      reason: l.rank.explanation,
      // A contact whose role rests on a provider's claim is verified before anything else.
      next_action: l.person && l.person.verification.status === "requires_role_verification" ? "verify_contact_role"
        : l.statuses.outreachReadiness === "ready_for_review" ? "review_before_outreach" : null,
      raw: { agentory_pipeline: attribution },
    },
  };
}
