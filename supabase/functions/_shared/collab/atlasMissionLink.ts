// ORION → ATLAS LAUNCH, AND ATLAS → ORION FROM SAVED RECORDS. PURE.
//
// LAUNCH. An approved research handoff becomes a mission ONLY through the
// existing Leads workflow: the packet below is the message the user sends to
// ORION, which compiles the mission, shows its cost, and waits for the user's
// own mission approval and credit reservation. Approving the handoff approved
// research of one company; it did not approve spend. This module calls nothing.
//
// SYNC. ATLAS's verdict is read from what ATLAS SAVED — the workspace's
// lead_candidates row for that company, written after the handoff was
// approved. No caller supplies the verdict, so a browser cannot fabricate one
// (the service-key `atlas_report` hook stays the path for ATLAS's own reports).

import { RECORD_ACTOR } from "../commercial/discoveryBridge.ts";
import { companyNameKey } from "../missionContract/namedCompanies.ts";
import { atlasResultFromMission, type AtlasResearchResult } from "./atlasToOrion.ts";
import type { HandoffStatus } from "./contract.ts";
import type { HeldFact, HeldFactsV1, ResearchNeed } from "../signalHandoff.ts";

// ── LISA V2.2 · REUSE BEFORE RESEARCH ────────────────────────────────────────────────────────────
// A research handoff that carries LISA's held facts (signalHandoff.heldFacts) tells ATLAS what is
// already established, with the quoted passage and source for each, and which fields remain to be
// researched. ATLAS plans paid research ONLY for `research` — never for a fact already held, current
// and of the right scope. With nothing left to research, no paid lookup is planned at all.
export interface AtlasReusePlan {
  version: "atlas-reuse-plan-v1";
  /** Facts reused as-is (each cites LISA's source). */
  reuse: Array<{ field: string; value: string | number; scope: string | null; qualifier: string | null; source_url: string; excerpt: string }>;
  /** Fields ATLAS still has to establish, and why. */
  research: ResearchNeed[];
  /** True when at least one field needs research (which may need a paid step, under mission approval). */
  paid_research_needed: boolean;
}

export function atlasReusePlan(payload: Record<string, unknown> | null | undefined): AtlasReusePlan | null {
  const sh = (payload?.signal_handoff ?? null) as { held_facts?: HeldFactsV1 | null; research_needs?: ResearchNeed[] } | null;
  const held = sh?.held_facts ?? (payload?.held_facts as HeldFactsV1 | null | undefined) ?? null;
  const needs = sh?.research_needs ?? (payload?.research_needs as ResearchNeed[] | undefined) ?? null;
  if (!held && !needs) return null;
  const needed = new Set((needs ?? []).map((n) => n.field));
  const reuse = Object.entries(held?.facts ?? {}).filter(([field]) => !needed.has(field))
    .map(([field, f]: [string, HeldFact]) => ({ field, value: f.value, scope: f.scope, qualifier: f.qualifier, source_url: f.source_url, excerpt: f.excerpt }));
  return { version: "atlas-reuse-plan-v1", reuse, research: needs ?? [], paid_research_needed: (needs ?? []).length > 0 };
}

function reuseText(plan: AtlasReusePlan): string {
  const known = plan.reuse.slice(0, 8).map((r) => `${r.field.replace(/_/g, " ")}: ${r.qualifier === "approximate" ? "≈" : ""}${r.value}${r.scope && r.scope !== "company" && r.scope !== "global" ? ` (${r.scope})` : ""}`);
  const todo = plan.research.map((n) => `${n.field.replace(/_/g, " ")} (${n.reason.replace(/_/g, " ")})`);
  return [known.length ? ` Already established by LISA from the source (reuse, do not re-buy): ${known.join("; ")}.` : "",
    todo.length ? ` Research only: ${todo.join("; ")}.` : " Nothing else needs research."].join("");
}

export const ATLAS_MISSION_LINK_VERSION = "atlas-mission-link-v1" as const;

export interface LinkableHandoff {
  id: string;
  kind: string;
  status: HandoffStatus;
  signal_ids: string[];
  company: { name?: string | null; domain?: string | null } | null;
  decided_at: string | null;
  payload: Record<string, unknown>;
}

export interface LaunchPacket {
  version: typeof ATLAS_MISSION_LINK_VERSION;
  collab_handoff_id: string;
  /** Sent to ORION as an ordinary chat message; the mission card that follows is approved separately. */
  message: string;
  requested_count: 1;
  company_domain: string | null;
  guardrails: { mission_approval_required: true; contact_enrichment: false; outreach: false };
  /** V2.2: what LISA already holds (reused) and what is left to research. Absent without LISA facts. */
  reuse?: AtlasReusePlan;
}

export type LaunchRefusal = { ok: false; reason: "not_research" | "not_approved" | "no_prefill"; status?: string };

export function launchPacketFor(h: LinkableHandoff): { ok: true; packet: LaunchPacket } | LaunchRefusal {
  if (h.kind !== "atlas_research") return { ok: false, reason: "not_research" };
  if (h.status !== "approved") return { ok: false, reason: "not_approved", status: h.status };
  const pre = (h.payload?.prefilled_mission ?? null) as { query?: unknown; company_domain?: unknown } | null;
  const query = typeof pre?.query === "string" ? pre.query.trim() : "";
  if (!query) return { ok: false, reason: "no_prefill" };
  const reuse = atlasReusePlan(h.payload);
  return {
    ok: true,
    packet: {
      version: ATLAS_MISSION_LINK_VERSION, collab_handoff_id: h.id,
      message: (query.slice(0, 500) + (reuse ? reuseText(reuse) : "")).slice(0, 1200), requested_count: 1,
      company_domain: typeof pre?.company_domain === "string" ? pre.company_domain : null,
      guardrails: { mission_approval_required: true, contact_enrichment: false, outreach: false },
      ...(reuse ? { reuse } : {}),
    },
  };
}

export interface SavedLeadRow {
  id: string;
  status: string | null;
  reason: string | null;
  /** ATLAS's stored company verification; a saved status alone is weaker. */
  atlas_verdict?: string | null; atlas_verification_stale?: string | null; checks?: unknown;
  created_at: string;
  account_id: string | null;
  accounts?: { domain?: string | null; name?: string | null } | null;
}

/** How well the result is established, never the discovery rank (title and phone): a current ATLAS verdict, else proven or reported checks. */
function confidenceOf(l: SavedLeadRow): "high" | "medium" | "low" {
  if (l.atlas_verdict && l.atlas_verdict !== "pending" && l.atlas_verification_stale !== "true") return "high";
  return Array.isArray(l.checks) && l.checks.some((c) => (c as { actor?: unknown } | null)?.actor === RECORD_ACTOR && (c as { result?: unknown }).result !== "unknown") ? "medium" : "low";
}

const plainDomain = (v: string | null | undefined) => String(v ?? "").toLowerCase().replace(/^www\./, "");
/**
 * The ATLAS result a saved lead row supports, or null when ATLAS has not
 * finished (no row since approval, or a row still `new`). Only rows written
 * AFTER the handoff was approved count: an older lead is not this mission's work.
 */
export function resultFromSavedLead(h: LinkableHandoff, rows: readonly SavedLeadRow[]): AtlasResearchResult | null {
  const since = h.decided_at ? Date.parse(h.decided_at) : NaN;
  // Without a proven address only a lead with the same NAME can be this mission's. Any other lead saved in the meantime is not.
  const domain = plainDomain(h.company?.domain), name = companyNameKey(h.company?.name ?? "");
  const mine = rows
    .filter((r) => Number.isFinite(since) && Date.parse(r.created_at) >= since)
    .filter((r) => domain ? plainDomain(r.accounts?.domain) === domain : !!name && companyNameKey(r.accounts?.name ?? "") === name)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const lead = mine.find((r) => r.status === "qualified" || r.status === "rejected");
  if (!lead) return null;
  // Two companies of this name were saved: which one the handoff meant is for a person to say.
  if (!domain && new Set(mine.map((r) => plainDomain(r.accounts?.domain)).filter(Boolean)).size > 1) return null;
  return atlasResultFromMission({
    handoff_id: h.id, signal_id: h.signal_ids[0] ?? null,
    company: { name: String(h.company?.name ?? lead.accounts?.name ?? ""), domain: h.company?.domain ?? null },
    verdict: lead.status === "qualified" ? "pass" : "fail",
    lead_candidate_id: lead.id, account_id: lead.account_id,
    reasons: lead.reason ? [lead.reason] : [],
    evidence: [{ ref: `lead_candidates:${lead.id}` }],
    confidence: confidenceOf(lead),
    stages_completed: ["sourced", "qualified", "saved"],
    persisted: true,
  });
}
