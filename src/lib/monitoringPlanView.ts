// Display words for monitoring-plan categories (mirrors supabase/functions/_shared/monitoringPlan.ts).
const CATEGORY_LABEL: Record<string, string> = {
  hiring: 'Hiring', expansion: 'Expansion', funding: 'Funding', leadership_change: 'Leadership changes',
  technology: 'Technology adoption', product_launch: 'Product launches', partnership: 'Partnerships',
  acquisition: 'Acquisitions', pricing: 'Pricing changes', competitor: 'Competitor moves',
};
export const categoryLabel = (c: string) => CATEGORY_LABEL[c] ?? c.replace(/_/g, ' ');

const FACILITY_LABEL: Record<string, string> = {
  plant: 'manufacturing plants', distribution_center: 'warehouse / distribution sites', office: 'offices',
  store: 'retail stores', r_and_d: 'R&D sites',
};
const LEFT_OUT: Record<string, string> = {
  excluded_by_user: 'you excluded it', not_in_only_list: 'you asked for the others only',
  not_grounded_in_request: 'not in your request', source_not_configured: 'its source is not configured',
};
type Scope = {
  window_days?: number | null; facility_types?: string[] | null; excluded_categories?: string[]; excluded_facility_types?: string[];
  mixed_use_requires_manufacturing?: boolean; max_searches?: number | null; max_source_reads?: number | null;
  left_out?: Array<{ category: string; reason: string }>; other_exclusions?: Array<{ kind: string; value: string }>; conditions?: string[];
};

/**
 * The plan's explicit instructions as the chat reply states them (monitoringPlan.ts renderMonitoringPlan):
 * exclusions, what is not watched and why, facility and mixed-use policy, the user's limits, evidence.
 * Same stored fields, so the chat, this panel and the run agree. Absent fields → no line.
 */
export function planInstructionLines(p: { target?: unknown; constraints?: Record<string, unknown> | null }, compact = false): string[] {
  const scope = ((p.target ?? {}) as { scope?: Scope }).scope ?? {};
  const c = (p.constraints ?? {}) as { request_exclusions?: string[]; evidence_requirements?: string[]; evidence_basis?: string };
  const fac = (xs: string[]) => xs.map((f) => FACILITY_LABEL[f] ?? f).join(', ');
  const lines: string[] = [];
  if (c.request_exclusions?.length) lines.push(`Excluded by the request: ${c.request_exclusions.join('; ')}`);
  if (scope.left_out?.length) lines.push(`Not watched: ${scope.left_out.map((x) => `${categoryLabel(x.category)} (${LEFT_OUT[x.reason] ?? x.reason})`).join(', ')}`);
  if (!compact && scope.window_days) lines.push(`Time window: last ${scope.window_days} days`);
  if (!compact && scope.facility_types?.length) lines.push(`Facilities: ${fac(scope.facility_types)}${scope.excluded_facility_types?.length ? `; not ${fac(scope.excluded_facility_types)}` : ''}`);
  else if (scope.excluded_facility_types?.length) lines.push(`Facilities excluded: ${fac(scope.excluded_facility_types)}`);
  if (scope.mixed_use_requires_manufacturing) lines.push('Mixed-use sites: only when the source confirms manufacturing there');
  if (scope.other_exclusions?.length) lines.push(`Also excluded: ${scope.other_exclusions.map((x) => x.value).join('; ')}`);
  if (scope.conditions?.length) lines.push(`Conditions: ${scope.conditions.join('; ')}`);
  const lim = [scope.max_searches != null ? `${scope.max_searches} searches` : '', scope.max_source_reads != null ? `${scope.max_source_reads} source reads` : ''].filter(Boolean);
  if (lim.length) lines.push(`Your limits: ${lim.join(', ')} per scan`);
  if ((!compact || c.evidence_basis === 'company_brain') && c.evidence_requirements?.length) lines.push(`Evidence required: ${c.evidence_requirements.join(', ')}${c.evidence_basis === 'company_brain' ? ' (from your Company Brain)' : ''}`);
  return lines;
}

// Mirror lisa-monitor v30 (d0ec685c) until the shared guard lands on this branch.
const PLAN_INSTRUCTIONS_VERSION = "lisa-instructions-2";
export function planInstructionProblem(plan: { signal_categories?: readonly string[] | null; target?: Record<string, unknown> | null }):
  { code: "plan_predates_instruction_contract" | "excluded_category_watched" | "excluded_facility_in_scope" | "limit_invalid"; detail: string } | null {
  const scope = ((plan.target ?? {}) as { scope?: Record<string, unknown> }).scope ?? null;
  if (!scope || scope.instructions_version !== PLAN_INSTRUCTIONS_VERSION) {
    return { code: "plan_predates_instruction_contract", detail: "This plan was drafted before explicit instructions were stored with it. Ask LISA for a new draft and approve that one." };
  }
  const arr = (v: unknown) => Array.isArray(v) ? v.map(String) : [];
  const cats = arr(plan.signal_categories);
  const bad = arr(scope.excluded_categories).filter((c) => cats.includes(c));
  if (bad.length) return { code: "excluded_category_watched", detail: `The plan watches ${bad.join(", ")}, which the request excluded.` };
  const fac = arr(scope.excluded_facility_types).filter((f) => arr(scope.facility_types).includes(f));
  if (fac.length) return { code: "excluded_facility_in_scope", detail: `The plan's facility scope includes ${fac.join(", ")}, which the request excluded.` };
  for (const k of ["max_searches", "max_source_reads"] as const) {
    const v = scope[k];
    if (v != null && !(typeof v === "number" && Number.isInteger(v) && v >= 0)) return { code: "limit_invalid", detail: `${k} is not a valid limit.` };
  }
  return null;
}

export function instructionBlock(plan: Parameters<typeof planInstructionProblem>[0] & { status: string }, brainTest: boolean) {
  if (!brainTest || !['draft', 'approved', 'paused', 'active', 'degraded'].includes(plan.status)) return null;
  return planInstructionProblem(plan);
}
