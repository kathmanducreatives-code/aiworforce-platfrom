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
export function planInstructionLines(p: { target?: unknown; constraints?: Record<string, unknown> | null }): string[] {
  const scope = ((p.target ?? {}) as { scope?: Scope }).scope ?? {};
  const c = (p.constraints ?? {}) as { request_exclusions?: string[]; evidence_requirements?: string[]; evidence_basis?: string };
  const fac = (xs: string[]) => xs.map((f) => FACILITY_LABEL[f] ?? f).join(', ');
  const lines: string[] = [];
  if (c.request_exclusions?.length) lines.push(`Excluded by the request: ${c.request_exclusions.join('; ')}`);
  if (scope.left_out?.length) lines.push(`Not watched: ${scope.left_out.map((x) => `${categoryLabel(x.category)} (${LEFT_OUT[x.reason] ?? x.reason})`).join(', ')}`);
  if (scope.window_days) lines.push(`Time window: last ${scope.window_days} days`);
  if (scope.facility_types?.length) lines.push(`Facilities: ${fac(scope.facility_types)}${scope.excluded_facility_types?.length ? `; not ${fac(scope.excluded_facility_types)}` : ''}`);
  else if (scope.excluded_facility_types?.length) lines.push(`Facilities excluded: ${fac(scope.excluded_facility_types)}`);
  if (scope.mixed_use_requires_manufacturing) lines.push('Mixed-use sites: only when the source confirms manufacturing there');
  if (scope.other_exclusions?.length) lines.push(`Also excluded: ${scope.other_exclusions.map((x) => x.value).join('; ')}`);
  if (scope.conditions?.length) lines.push(`Conditions: ${scope.conditions.join('; ')}`);
  const lim = [scope.max_searches != null ? `${scope.max_searches} searches` : '', scope.max_source_reads != null ? `${scope.max_source_reads} source reads` : ''].filter(Boolean);
  if (lim.length) lines.push(`Your limits: ${lim.join(', ')} per scan`);
  if (c.evidence_requirements?.length) lines.push(`Evidence required: ${c.evidence_requirements.join(', ')}${c.evidence_basis === 'company_brain' ? ' (from your Company Brain)' : ''}`);
  return lines;
}
