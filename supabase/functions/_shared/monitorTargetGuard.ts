// MONITORING PLAN TARGET GUARD — positive target and exclusions kept apart (Brain TEST acceptance,
// 2026-11-29: "Watch Consumer retail", the Brain's excluded industry stored as a named-company
// target). One check, shared by the plan builder (monitoringPlan.ts), lisa-monitor run_plan and the
// Signals page; the database repeats it in monitoring_plan_decide (migration 20261129120000).
// PURE and import-free (the web app imports it too).
const normTerm = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
/** Same industry/segment, allowing plural and "consumer retail" ⊃ "retail". */
export function termsOverlap(a: string, b: string): boolean {
  const x = normTerm(a).replace(/s\b/g, ""), y = normTerm(b).replace(/s\b/g, "");
  if (!x || !y) return false;
  return x === y || ` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `);
}
const DOMAIN_RE = /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i;
const LINKEDIN_RE = /linkedin\.com\/company\/[^/\s]+/i;
/** A company identity a monitor can actually watch: a domain or a LinkedIn company URL. */
export function looksLikeCompanyIdentity(identifier: string | null | undefined): boolean {
  const v = String(identifier ?? "").trim();
  return !!v && !/\s/.test(v) && (DOMAIN_RE.test(v) || LINKEDIN_RE.test(v));
}

/** Why a plan must not be approved or run, or null. Shared by the builder, lisa-monitor and the UI. */
export function planTargetProblem(plan: {
  kind: string; target: Record<string, unknown>; constraints?: Record<string, unknown> | null;
}): { code: "target_excluded" | "target_not_a_company"; detail: string } | null {
  const list = (v: unknown) => Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  const excluded = [...list(plan.target.excluded_industries), ...list(plan.constraints?.respects_exclusions)];
  if (plan.kind === "company") {
    const label = String(plan.target.label ?? ""), id = String(plan.target.identifier ?? "");
    const hit = excluded.find((e) => termsOverlap(label, e) || termsOverlap(id, e));
    if (hit) return { code: "target_excluded", detail: `The plan watches "${label}", which your Company Brain excludes (${hit}).` };
    if (!looksLikeCompanyIdentity(id)) {
      return { code: "target_not_a_company", detail: `"${label || id}" is not a company LISA can identify (no website or LinkedIn page).` };
    }
    return null;
  }
  const industries = list(plan.target.industries);
  for (const i of industries) {
    const hit = excluded.find((e) => termsOverlap(i, e));
    if (hit) return { code: "target_excluded", detail: `The plan targets ${i}, which your Company Brain excludes (${hit}).` };
  }
  return null;
}


/** Case- and spacing-insensitive de-duplication that keeps the first spelling ("Consumer retail" = "consumer  retail"). */
export function uniqueTerms(xs: readonly string[]): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const x of xs) {
    const k = normTerm(String(x ?? ""));
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(String(x).trim());
  }
  return out;
}
