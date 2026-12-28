// Company Brain → ATLAS discovery planning.
//
// The Company Brain is the workspace's own context (who it is, what it sells,
// whom it targets, what it refuses). ATLAS stores what discovery FOUND. They stay
// separate: the Brain is READ here as planning context and never written, and no
// lead is ever stored in it.
//
// Same path the chat agent uses (pilot-chat `companyBrainContextForCompiler` →
// `compileLeadMission({ companyBrain })` → `mergeCompanyBrainIntoMission`), so a
// request means the same thing in chat and in ATLAS:
//   * the user's own words outrank the Brain; the Brain only FILLS a field the
//     user left open, and what it fills is a TARGET (ranks, never rejects)
//   * the one Brain rule that is hard is an explicitly enforced size policy
//     (`employee_policy`), exactly as for every other mission in the workspace
//   * a Brain that is not usable (not onboarded, or empty) is no context at all
//   * the row is read by workspace id with the service client AFTER the caller's
//     membership was checked: one workspace's Brain never informs another's plan
//   * APPROVED MEMORY (Company Brain V2 · B2.3) adds exclusions only, through the shared
//     interface field `excluded_industries_memory` (docs/atlas/ATLAS_V5_SHARED_MEMORY_INTERFACE.md):
//     one entry per industry with its memory id, version and real approval status. ATLAS
//     applies them in BOTH modes (contract and legacy), whole-word matched, as narrowing
//     workspace policy; a request asking for that industry becomes a question. Pending,
//     expired, disputed or unapproved memory serves nothing (the loader's rule, re-checked
//     by ATLAS). A run re-reads this through the same loader and ATLAS G4
//     (`workspaceRulesFingerprint`) refuses an approval whose memories changed since.
//     A memory read failure leaves planning exactly as before.

import { compileCompanyBrainContext } from "../companyBrainCompiler.ts";
import { normalizeCompanyBrain } from "../normalizeCompanyBrain.ts";
import { hasUsableBrain } from "../companyBrainContext.ts";
import { compileLeadMission } from "../leadMissionCompiler.ts";
import type { BrainMergeInput } from "../leadMission.ts";
import type { ContractBrainInput, MemoryIndustryExclusion } from "../missionContract/brain.ts";
import type { MemoryItem } from "../brainMemoryModel.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../companyBrainContextLoader.ts";

export interface BrainPlanningContext {
  /** The compiler's view of the Brain ICP; null when there is no usable Brain. */
  context: BrainMergeInput | null;
  /** Why the Brain was or was not used, for the plan response. */
  status: "used" | "absent" | "not_onboarded" | "empty" | "unreadable";
  /** Which Brain fields were offered as context (never values beyond the ICP lists). */
  fields: string[];
  /** Mission Contract mode only: the same context plus the workspace's industry exclusions. */
  contractInput?: ContractBrainInput | null;
}

/** The Brain input a Mission Contract reads (missionContract/brain.ts): v1 context + exclusions. */
export function contractBrainInput(profile: Record<string, unknown> | null): ContractBrainInput | null {
  if (!profile || typeof profile !== "object") return null;
  const d = compileCompanyBrainContext({ workspace_id: "", profile }).disqualifiers;
  // Buyer personas are shown on the plan as "not applied" (they name people, not companies).
  // Qualification rules are deliberately NOT read here: the Company Brain session pins that
  // completing them never changes what ATLAS reads (companyBrainCompletion.test.ts B2.0).
  const personas = normalizeCompanyBrain(profile).buyer_personas;
  return {
    ...compilerBrainContext(profile),
    ...(personas.length ? { disclosed_only: { buyer_personas: [...personas] } } : {}),
    // Company types and keywords are screened exactly like an industry: against the company's own words.
    // ORION holds a company on them until ATLAS has checked, so ATLAS has to check them.
    excluded_industries_explicit: [...new Set([...(d.industries_explicit ?? []), ...(d.company_types ?? []), ...(d.keywords ?? [])])],
    excluded_industries_generic: [...(d.industries_generic ?? [])],
  };
}

const arr = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean)
  : (typeof v === "string" && v.trim() ? [v.trim()] : []);

/**
 * pilot-chat's mapping, shared: the Brain ICP the compiler may use. The CANONICAL target
 * customer (`target_customer.*`, Company Brain V2) is read first; the legacy `icp.*` copy only
 * where the structured field is empty (a legacy-only profile). Reading `icp.*` alone left a V2
 * Brain whose legacy mirror was absent with no targeting at all — and business models unread.
 */
export function compilerBrainContext(profile: Record<string, unknown> | null): BrainMergeInput {
  const icp = ((profile?.icp ?? {}) as Record<string, unknown>);
  const tc = normalizeCompanyBrain(profile ?? {}).target_customer;
  const pick = (canonical: string[], legacy: unknown) => canonical.length ? [...canonical] : arr(legacy);
  const out: BrainMergeInput = {
    industries: pick(tc.industries, icp.industries ?? icp.industry ?? icp.target_industry),
    stages: pick(tc.funding_stage, icp.company_stage ?? icp.stages ?? icp.funding_stage),
    locations: pick(tc.geography, icp.geography ?? icp.locations ?? icp.location),
    ...(tc.business_models.length ? { business_models: [...tc.business_models] } : {}),
  };
  if (profile && typeof profile === "object") {
    const { company_size_min: min, company_size_max: max } = compileCompanyBrainContext({ workspace_id: "", profile }).icp;
    if (min != null || max != null) Object.assign(out, { employee_min: min ?? null, employee_max: max ?? null, employee_policy: true });
  }
  return out;
}

export function brainPlanningContext(row: { profile?: unknown; onboarding_completed?: boolean | null } | null): BrainPlanningContext {
  if (!row || !row.profile || typeof row.profile !== "object") return { context: null, status: "absent", fields: [] };
  const profile = row.profile as Record<string, unknown>;
  if (row.onboarding_completed !== true) return { context: null, status: "not_onboarded", fields: [] };
  if (!hasUsableBrain(profile as never, true)) return { context: null, status: "empty", fields: [] };
  const context = compilerBrainContext(profile);
  const fields = [
    ...(context.industries?.length ? ["industries"] : []), ...(context.stages?.length ? ["stages"] : []),
    ...(context.locations?.length ? ["locations"] : []), ...(context.business_models?.length ? ["business_models"] : []), ...(context.employee_policy ? ["size_policy"] : []),
  ];
  return { context, status: "used", fields, contractInput: contractBrainInput(profile) };
}

/**
 * One `excluded_industries_memory` entry per industry in each servable exclusion memory
 * (the shared interface, docs/atlas/ATLAS_V5_SHARED_MEMORY_INTERFACE.md). Provenance is
 * kept as it is stored: the memory id, its version, its REAL approval status
 * (`not_required` for a person's own entry, `approved` for a reviewed agent proposal)
 * and lifecycle. ATLAS re-checks and refuses with a visible reason; Brain never relabels.
 */
export type BrainMemoryExclusion = MemoryIndustryExclusion & { version: number; created_by_kind: string };
/** Excluded places, in the same shape: they are matched against the verified headquarters. */
export const memoryPlaceExclusions = (items: readonly MemoryItem[]) => memoryExclusionsOf(items, ["geography"]);
/** Industries, and keywords: both are read in the company's own words. */
export const memoryIndustryExclusions = (items: readonly MemoryItem[]) => memoryExclusionsOf(items, ["industry", "keyword"]);
function memoryExclusionsOf(items: readonly MemoryItem[], types: readonly string[]): BrainMemoryExclusion[] {
  const out: BrainMemoryExclusion[] = [];
  for (const i of items) {
    const v = (i.value ?? null) as { type?: unknown; value?: unknown; values?: unknown } | null;
    const type = typeof v?.type === "string" ? v.type : i.fact_key.replace(/^exclusion\./, "").split(":")[0];
    if (!types.includes(type)) continue;
    const values = typeof v?.value === "string" ? [v.value]
      : Array.isArray(v?.values) ? (v!.values as unknown[]).filter((x): x is string => typeof x === "string") : [];
    for (const raw of values) {
      const value = raw.trim();
      if (!value) continue;
      out.push({
        value, memory_id: i.id, approval_status: i.approval_status, lifecycle_status: i.lifecycle_status,
        scope: i.scope, workspace_id: i.workspace_id, expires_at: i.expires_at,
        version: i.version, created_by_kind: i.created_by_kind,
      });
    }
  }
  return out;
}

/**
 * Approved memory exclusions, sent as their own field (pure). Profile exclusions and
 * targeting are untouched; ATLAS merges and de-duplicates (mergeExclusions). `fields` is
 * not extended: it is also the v1 path's report.
 */
export function withMemoryExclusions(base: BrainPlanningContext, items: readonly BrainMemoryExclusion[], places: readonly BrainMemoryExclusion[] = []): BrainPlanningContext {
  if (base.status !== "used" || !base.contractInput || !(items.length || places.length)) return base;
  return { ...base, contractInput: { ...base.contractInput, ...(items.length ? { excluded_industries_memory: [...items] } : {}), ...(places.length ? { excluded_places_memory: [...places] } : {}) } };
}

/** The servable exclusion memory of one workspace (shared loader). Never throws; failure → none. */
export async function loadMemoryExclusions(admin: unknown, workspaceId: string): Promise<{ words: BrainMemoryExclusion[]; places: BrainMemoryExclusion[] }> {
  try {
    // The caller (handleStrategyRequest) already checked membership; the loader reads this workspace only.
    const r = await loadCompanyBrainContext(admin as LoaderDb, workspaceId, { skipMembershipCheck: true });
    const items = r.ok ? r.context.exclusions?.items ?? [] : [];
    return { words: memoryIndustryExclusions(items), places: memoryPlaceExclusions(items) };
  } catch {
    return { words: [], places: [] };
  }
}

/** Read ONE workspace's Brain (service client, after the membership check). Never throws. */
export async function loadBrainPlanningContext(
  admin: { from(t: string): { select(c: string): { eq(c: string, v: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> } } } },
  workspaceId: string,
): Promise<BrainPlanningContext> {
  try {
    const { data, error } = await admin.from("company_brain").select("profile, onboarding_completed").eq("workspace_id", workspaceId).maybeSingle();
    if (error) return { context: null, status: "unreadable", fields: [] };
    const base = brainPlanningContext(data as never);
    if (base.status !== "used") return base;
    const memory = await loadMemoryExclusions(admin, workspaceId);
    return withMemoryExclusions(base, memory.words, memory.places);
  } catch {
    return { context: null, status: "unreadable", fields: [] };
  }
}

/**
 * Compile the model's proposal with the Brain as context (the compiler merges the
 * Brain's fill-ins itself — `mergeCompanyBrainIntoMission` — so it is not merged twice).
 *
 * USER SIZE OUTRANKS THE BRAIN'S SIZE RULE HERE. The shared merge lets a Brain size
 * rule TIGHTEN a range the user stated ("prefer 20–500" became 20–200 under a Brain
 * 11–200 label). In ATLAS the user's explicit words win: when the request states a
 * size, the Brain's bounds are not offered, and that is reported, never silent. The
 * Brain still fills an open size, industries, stages and locations as before.
 */
export function compileWithBrain(input: { query: string; proposal: unknown; requestedCount: number | null; brain: BrainPlanningContext }): {
  mission: unknown; brainApplied: unknown[]; brainRejected: unknown[];
} {
  const base = { originalUserQuery: input.query, proposal: input.proposal, requestedCount: input.requestedCount };
  if (!input.brain.context) return { mission: compileLeadMission(base).final_mission, brainApplied: [], brainRejected: [] };
  const userSize = (compileLeadMission(base).final_mission as { company_profile?: { employee_range?: unknown } }).company_profile?.employee_range ?? null;
  const ctx: BrainMergeInput = { ...input.brain.context };
  const rejected: unknown[] = [];
  if (userSize && (ctx.employee_min != null || ctx.employee_max != null)) {
    rejected.push({ field: "company_profile.employee_range", values: [`${ctx.employee_min ?? ""}-${ctx.employee_max ?? ""}`], reason: "the request states its own size, which outranks the Company Brain's size rule" });
    delete ctx.employee_min; delete ctx.employee_max; delete ctx.employee_policy;
  }
  const compiled = compileLeadMission({ ...base, companyBrain: ctx });
  const ws = (compiled as { workspace_context?: { categories_applied?: unknown[] } }).workspace_context;
  return { mission: compiled.final_mission, brainApplied: ws?.categories_applied ?? [], brainRejected: rejected };
}
