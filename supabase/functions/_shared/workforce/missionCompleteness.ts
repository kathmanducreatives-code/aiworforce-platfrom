// MISSION COMPLETENESS (R3, 2026-12-19). PURE.
//
// The understanding has its own completeness check (understandingCompleteness.ts): every kind of work the
// user asked for is carried by an ask and a part. Nothing checked the step after it — that the MISSION
// built from those parts still does that work and nothing else. Hosted L6 passed every understanding
// check (discover_new:p1, qualify:p2, evaluate_recommend:p3) while the mission planned decision-maker
// discovery for qualify:p2 and no company verification at all.
//
// This compares the mission's tasks with the model's own ask inventory, structurally:
//   • MISSING: a work ask whose part is served by no task of a capability that does that kind of work;
//   • UNSUPPORTED: a task that serves no ask of its kind and is not a documented structural dependency
//     (identity resolution before company work on companies known only from market events);
//   • CONSTRAINTS: a part's requested output count is carried by the steps that serve it;
//   • DEPENDENCIES: each part's depends_on is kept between the steps that serve them, and every step's
//     dependencies exist and come before it.
// No inventory (older readings, fallback): nothing to judge from, `checked: false`.
import type { RequestV1 } from "../requestV1.ts";
import type { TaskSpec, WorkforceCapability } from "./route.ts";

export const MISSION_COMPLETENESS_VERSION = "mission-completeness-1" as const;

export interface MissionAsk { kind: string; part_id: string | null }
export interface MissionCompleteness {
  version: typeof MISSION_COMPLETENESS_VERSION;
  checked: boolean;
  ok: boolean;
  missing: string[];
  unsupported: string[];
  constraints: string[];
  dependencies: string[];
}

/** The capabilities that DO each kind of work. A kind not listed here (use_existing, opinion) needs no step. */
const DOES: Record<string, ReadonlySet<WorkforceCapability>> = {
  discover_new: new Set(["market_event_discovery", "company_discovery"]),
  qualify: new Set(["company_verification", "company_research_planning", "signal_analysis"]),
  assess_fit: new Set(["company_verification", "company_research_planning", "opportunity_evaluation", "opportunity_prioritisation", "signal_analysis"]),
  find_people: new Set(["decision_maker_discovery"]),
  verify_contacts: new Set(["contact_verification"]),
  evaluate_recommend: new Set(["opportunity_evaluation", "opportunity_prioritisation", "signal_analysis"]),
  produce_content: new Set(["content_draft", "content_ideas"]),
};
/** Answering from what is held (use_existing, opinion) needs no step of its own, but justifies an analysis step. */
const ANALYSIS: ReadonlySet<WorkforceCapability> = new Set(["opportunity_evaluation", "opportunity_prioritisation", "signal_analysis", "workspace_answer"]);
const justifies = (kind: string): ReadonlySet<WorkforceCapability> => DOES[kind] ?? (kind === "use_existing" || kind === "opinion" ? ANALYSIS : new Set());
/** Steps only ever added to serve another step (route.ts missionDecision), never an objective of their own. */
const STRUCTURAL: ReadonlySet<WorkforceCapability> = new Set(["identity_resolution"]);

export function checkMissionCompleteness(request: RequestV1, asks: readonly MissionAsk[] | null | undefined, tasks: readonly TaskSpec[],
  opts: { no_verify?: boolean; only_agent?: string | null } = {}): MissionCompleteness {
  const out: MissionCompleteness = { version: MISSION_COMPLETENESS_VERSION, checked: false, ok: true, missing: [], unsupported: [], constraints: [], dependencies: [] };
  const partIds = new Set(request.parts.map((p) => p.id));
  const onParts = (asks ?? []).filter((a) => a.part_id && partIds.has(a.part_id) && a.kind !== "instruction");
  const work = onParts.filter((a) => DOES[a.kind]);
  const idx = new Map(tasks.map((t, i) => [t.id, i]));

  // Dependencies are checked with or without an inventory.
  for (const t of tasks) {
    for (const d of [...t.depends_on, ...t.soft_depends_on]) {
      if (!idx.has(d)) out.dependencies.push(`${t.id} depends on ${d}, which is not in the mission`);
      else if ((idx.get(d) ?? 0) >= (idx.get(t.id) ?? 0)) out.dependencies.push(`${t.id} depends on ${d}, which comes after it`);
    }
  }
  const upstream = (id: string, seen = new Set<string>()): Set<string> => {
    const t = tasks.find((x) => x.id === id);
    for (const d of t ? [...t.depends_on, ...t.soft_depends_on] : []) if (!seen.has(d)) { seen.add(d); upstream(d, seen); }
    return seen;
  };
  const servingPart = (pid: string) => tasks.filter((t) => t.part_ids.includes(pid));
  for (const p of request.parts) {
    const mine = servingPart(p.id);
    if (!mine.length) continue;
    for (const d of p.depends_on ?? []) {
      const theirs = servingPart(d);
      if (!theirs.length) continue;
      const ok = mine.some((t) => theirs.some((u) => u.id === t.id || upstream(t.id).has(u.id)));
      if (!ok) out.dependencies.push(`${p.id} depends on ${d}, but no step serving ${p.id} waits for a step serving ${d}`);
    }
    // Requested output count.
    const count = typeof p.output?.count === "number" && p.output.count > 0 ? p.output.count : null;
    if (count) for (const t of mine.filter((x) => !STRUCTURAL.has(x.capability))) {
      if (t.inputs?.count !== count) out.constraints.push(`${p.id} asks for ${count}, but ${t.id} (${t.capability}) carries ${t.inputs?.count ?? "no count"}`);
    }
  }

  if (work.length) {
    out.checked = true;
    for (const a of work) {
      if (a.kind === "qualify" && opts.no_verify) continue;
      const needs = DOES[a.kind];
      const served = tasks.some((t) => t.part_ids.includes(a.part_id!) && needs.has(t.capability));
      // An agent restriction may narrow the plan to one agent's work: the other agents' asks are not missing.
      const restricted = !!opts.only_agent && !tasks.some((t) => t.part_ids.includes(a.part_id!));
      if (!served && !restricted) {
        const got = tasks.filter((t) => t.part_ids.includes(a.part_id!)).map((t) => t.capability);
        out.missing.push(`${a.kind}:${a.part_id} is served by ${got.length ? got.join(", ") : "no step"}, which does not do ${a.kind} work`);
      }
    }
    for (const t of tasks) {
      if (STRUCTURAL.has(t.capability)) {
        const serves = tasks.some((u) => u.id !== t.id && (u.depends_on.includes(t.id) || u.soft_depends_on.includes(t.id)) && !STRUCTURAL.has(u.capability));
        if (!serves) out.unsupported.push(`${t.id} (${t.capability}) serves no later step`);
        continue;
      }
      const justified = onParts.some((a) => t.part_ids.includes(a.part_id!) && justifies(a.kind).has(t.capability));
      if (!justified) {
        const on = onParts.filter((a) => t.part_ids.includes(a.part_id!)).map((a) => `${a.kind}:${a.part_id}`);
        out.unsupported.push(`${t.id} (${t.capability}) was not asked for${on.length ? ` (its part carries ${on.join(", ")})` : ""}`);
      }
    }
  }
  out.ok = !out.missing.length && !out.unsupported.length && !out.constraints.length && !out.dependencies.length;
  return out;
}
