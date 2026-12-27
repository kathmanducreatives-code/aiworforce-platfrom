// ORION's answer for one company of exclusionCases.ts, through the gate every outreach path uses.
import { loadCompanyBrainContext } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { gateInputs } from "../../supabase/functions/_shared/companyGate.ts";
import type { EvidenceItem } from "../../supabase/functions/_shared/evidence/model.ts";
import type { LeadRow } from "../../supabase/functions/_shared/orionRankedList.ts";
import { buildLeadTable } from "../../supabase/functions/_shared/orionRankedList.ts";
import { rankTable } from "../../supabase/functions/_shared/orionRecommendations.ts";
import { loadTeamRejections } from "../../supabase/functions/_shared/teamRejections.ts";
import { NOW, type Outcome, WS } from "./exclusionCases.ts";

export interface Known {
  name: string; domain: string; label: string; place: string;
  /** What ATLAS stored: its verdict, its checks and the headquarters its record proved. */
  atlas?: { verdict: "qualified" | "pending" | "rejected"; checks: readonly unknown[]; hq: string | null; stale?: boolean };
}
export async function orionBrain(db: never) {
  const r = await loadCompanyBrainContext(db, WS, { skipMembershipCheck: true, now: NOW });
  if (!r.ok) throw new Error("no Company Brain in the fixture");
  return r.context;
}
export async function orionRows(db: never, companies: readonly Known[]): Promise<LeadRow[]> {
  const items = companies.map((k, n): EvidenceItem => ({
    id: `lead:L${n}`, workspace_id: WS, source_type: "lead", source_url: null, published_at: null, retrieved_at: "2026-12-26T00:00:00Z",
    subject: { name: k.name, domain: k.domain }, content: `Lead new ${k.label}`, verification: "inference", confidence: "medium",
    permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: "lead_candidates", record_id: `L${n}` },
    atlas: { verdict: k.atlas?.verdict ?? null, verified_at: k.atlas ? "2026-12-26T00:00:00Z" : null, stale: k.atlas?.stale ?? false, signal_id: null },
    d2: { account_id: `A${n}`, linkedin_url: null, industry: k.label, location: k.place, employee_count: null, eligibility: null, qualification_checks: [],
      verification_checks: k.atlas?.checks ?? [], verification_facts: k.atlas?.hq ? { headquarters: { value: k.atlas.hq, status: "verified" } } : null },
  }));
  const inputs = gateInputs({ items, brain: await orionBrain(db), team: await loadTeamRejections(db, WS), now: NOW });
  return rankTable({ table: buildLeadTable(items, items), sample: items, all: items, goals: [], now: NOW, ...inputs } as never).rows;
}
/** Nobody may be contacted unless this is "allowed". */
export const outcomeOf = (r: LeadRow): Outcome => r.tier === 2 ? "excluded" : r.tier === 1 || r.possible_exclusion ? "pending" : "allowed";
