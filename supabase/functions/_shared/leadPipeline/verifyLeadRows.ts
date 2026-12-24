// One stored ATLAS lead (lead_candidates + its accounts row) as verification reads it. PURE: the
// hosted reader (lead-pipeline/index.ts loadVerifyLeads) and the offline discovery → verification
// chain both build VerifyLead with exactly this, so a test of the chain tests the real mapping.
import type { LisaHeldForLead } from "./lisaHeldEvidence.ts";
import type { VerifyLead } from "./verifyExisting.ts";

export interface StoredLeadRow {
  id: string; account_id: string | null; contact_id: string | null; status: string; plan_id: string | null; lead_type: string | null;
  raw: Record<string, unknown> | null; created_at?: string | null; signal_id?: string | null;
}
export interface StoredAccountRow {
  id: string; name?: string | null; domain?: string | null; linkedin_url?: string | null; industry?: string | null;
  employee_count?: unknown; location?: string | null; raw?: Record<string, unknown> | null;
}

/** null when the lead has no account in this workspace (never verified without one). */
export function verifyLeadFromRows(r: StoredLeadRow, a: StoredAccountRow | undefined, lisa: LisaHeldForLead | null = null): VerifyLead | null {
  if (!r.account_id || !a) return null;
  const emp = Number(String(a.employee_count ?? "").replace(/[^0-9.]/g, ""));
  return {
    leadId: r.id, accountId: r.account_id, contactId: r.contact_id, status: r.status, planId: r.plan_id, leadType: r.lead_type,
    name: a.name ?? null, domain: a.domain ?? null, linkedinUrl: a.linkedin_url ?? null,
    providerIndustry: a.industry ?? null, providerEmployees: Number.isFinite(emp) && String(a.employee_count ?? "").trim() ? emp : null,
    providerLocation: a.location ?? null, leadRaw: r.raw ?? {}, accountRaw: a.raw ?? {},
    lisa, createdAt: r.created_at ?? null,
  };
}
