// ROUTING TRACE — what each stage of one chat turn decided, so a wrong answer names its first wrong
// stage instead of being guessed at (2026-12-08).
//
//   understanding  → did Chat Brain read it, which models, was it repaired
//   request        → the RequestV1 STRUCTURE: part ids, objectives, entities, evidence requirements,
//                    reference KINDS and cardinality, depends_on (never the user's words or values)
//   workforce      → decideWorkforce: kind, agent, capability, basis (understanding/fallback/directive)
//   router         → the objective router's decision, when the turn reached it
//   surface        → what the handler actually did (native card, draft plan, mission, text, brief)
//   functions      → edge functions invoked for this turn
//   fallback       → why a fallback was used, if one was
//   flags          → the feature switches that change the outcome (on/off only)
//
// Stored on the reply's metadata (`routing_trace`) and logged as one `[pilot-chat][trace]` line.
// No secrets, no message text, no company names, no reference values. PURE.
import type { RequestV1 } from "../requestV1.ts";
import type { WorkforceDecision } from "./route.ts";
import type { Directives } from "./directives.ts";

export const ROUTING_TRACE_VERSION = "routing-trace-1" as const;

export interface RoutingTrace {
  version: typeof ROUTING_TRACE_VERSION;
  understanding: { ok: boolean; reason: string | null; repaired: boolean; repairs: number; models: string[];
    /** The semantic completeness check (ask KINDS and counts only — never the user's words). */
    completeness?: { checked: boolean; asks: string[]; ask_parts?: string[]; work_requested?: string[]; lost?: string[]; restored?: string[]; repair_sent: boolean; repair_result: string | null; remaining: number } | null };
  request: {
    objective: string;
    parts: Array<{ id: string; objective: string; entity: string; output: string; count: number | null;
      requirements: string[]; references: Array<{ kind: string; cardinality: string | null }>; filters: string[]; depends_on: string[];
      /** The qualifiers' STRUCTURE: exclusion kinds/events, the "only" flag, numeric limits, counts — no user words. */
      constraints?: { exclusions: string[]; requirements_exclusive: boolean; limits: Record<string, number>; evidence: number; conditions: number } | null }>;
    execution?: { plan_only: boolean; agent_restriction: string | null } | null;
  } | null;
  /** Parts normalizeParts folded or merged (ids and why). */
  part_merges?: Array<{ into: string; from: string; why: string }>;
  /** Parts whose objective was corrected from the ask inventory (held-records analysis → read). */
  part_rewrites?: Array<{ part: string; from: string; to: string; why: string; dropped_roles?: string[] }>;
  /** R3: the mission checked against the ask inventory (missionCompleteness.ts), when a mission was built. */
  mission_check?: { checked: boolean; ok: boolean; missing: string[]; unsupported: string[]; constraints: string[]; dependencies: string[] };
  addressed: string | null;
  panel_mode: string | null;
  directives: Directives | null;
  workforce: { kind: string; agent: string; capability: string; basis: string; reason: string; tasks?: Array<{ id: string; task: string; depends_on: string[] }> } | null;
  router: { objective: string | null; route: string | null } | null;
  surface: string | null;
  functions: string[];
  fallback: string | null;
  flags: Record<string, boolean>;
}

export function traceRequest(r: RequestV1): NonNullable<RoutingTrace["request"]> {
  return {
    objective: r.objective,
    parts: r.parts.map((p) => ({
      id: p.id, objective: p.objective, entity: p.subject.entity, output: p.output.shape, count: p.output.count ?? null,
      requirements: (p.requirements ?? []).map((q) => `${q.event}${q.recency_days ? `/${q.recency_days}d` : ""}`),
      references: (p.subject.references ?? []).map((x) => ({ kind: x.kind, cardinality: x.cardinality ?? null })),
      filters: (p.subject.filters ?? []).map((f) => f.field),
      depends_on: p.depends_on ?? [],
      constraints: p.constraints ? {
        exclusions: (p.constraints.exclusions ?? []).map((x) => x.event ? `${x.kind}:${x.event}` : x.kind),
        requirements_exclusive: !!p.constraints.requirements_exclusive,
        limits: Object.fromEntries(Object.entries(p.constraints.limits ?? {}).filter(([, v]) => typeof v === "number")) as Record<string, number>,
        evidence: (p.constraints.evidence ?? []).length,
        conditions: (p.constraints.conditions ?? []).length,
      } : null,
    })),
    execution: r.execution ?? null,
  };
}

export function traceDecision(d: WorkforceDecision | null): RoutingTrace["workforce"] {
  if (!d) return null;
  return {
    kind: d.kind, agent: d.agent, capability: d.capability, basis: d.basis, reason: d.reason,
    ...(d.kind === "mission" ? { tasks: d.tasks.map((t) => ({ id: t.id, task: `${t.agent}:${t.capability}`, depends_on: t.depends_on })) } : {}),
  };
}

/** Where a workforce decision is served (pilot-chat's switch). The router path is named by the router. */
export function surfaceFor(d: WorkforceDecision | null, verifyEnabled: boolean): string | null {
  if (!d) return null;
  switch (d.kind) {
    case "plan_control": return "plan_control_reply";
    case "lisa_analysis": return `lisa_analysis:${d.mode}`;
    case "atlas_plan": return "atlas_planning_text";
    case "atlas_verify": return verifyEnabled ? "atlas_native_verification" : "atlas_verification_disabled_reply";
    case "lyra_ideas": return "lyra_ideas";
    case "lisa_discovery": return "lisa_monitoring_draft";
    case "mission": return d.first.capability === "market_event_discovery" ? "mission_card+lisa_monitoring_draft"
      : d.first.capability === "company_discovery" ? "mission_card+atlas_discovery_preview" : "mission_card";
    case "router": return null;
  }
}

/** The switches that change a turn's outcome, as on/off — never their values. */
export function traceFlags(read: (k: string) => string | undefined): Record<string, boolean> {
  const on = (k: string) => ["1", "true", "yes", "on", "enabled"].includes((read(k) ?? "").trim().toLowerCase());
  return {
    LEAD_PIPELINE_VERIFY_ENABLED: read("LEAD_PIPELINE_VERIFY_ENABLED") === "enabled",
    LEAD_PIPELINE_ENABLED: on("LEAD_PIPELINE_ENABLED"),
    LISA_V2_ENABLED: on("LISA_V2_ENABLED"),
    AGENT_COLLAB_ENABLED: on("AGENT_COLLAB_ENABLED"),
  };
}
