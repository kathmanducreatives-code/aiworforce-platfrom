// COMPANY BRAIN · THE GOAL-MATCH CONTRACT. One rule for LISA (relevance.ts), ORION (its cards and its
// order inside ties) and the shadow record. It replaces "any shared word of 5+ letters", under which
// "within" and "United States" were enough to relate an event to a goal.
//
//   served    the subject is in the goal's MARKET and shows one of the goal's BUYING TRIGGERS
//   market    in the market; no such trigger is evidenced (or none is declared anywhere)
//   unproven  something fits and nothing contradicts, but part of the market is not known
//   no        contradicted, not a goal about this kind of subject, or nothing fits
//
// MARKET. Industry must be proven: the goal's own, else the Company Brain's target industries. A place
// alone is never a market. A place the goal states must be proven; the Brain's geography only rules a
// subject out. A size the goal states must be proven.
// TRIGGER. The goal's own event types, else the triggers the Brain declares.
// WHO. Customer goals are about companies; "monitor competitors" is about competitors; content and
// hiring goals are about neither. Only "served" earns points in LISA. Nothing here filters or rejects:
// eligibility and exclusions are decided elsewhere. PURE, deterministic, no model.

import { geoRelation, industryRelation, type Relation } from "./concepts.ts";
import type { StrategicGoal } from "./goalModel.ts";
import type { BusinessUnderstanding } from "./businessModel.ts";
import type { RelevanceSubject } from "./commercialRelevance.ts";

export const GOAL_MATCH_VERSION = "gmatch1";
export type GoalLevel = "served" | "market" | "unproven" | "no";
export interface GoalMatch { level: GoalLevel; matched: string[]; unknown: string[] }
const NO: GoalMatch = { level: "no", matched: [], unknown: [] };

const anyOf = (rs: Relation[]): Relation => rs.includes("within") ? "within" : rs.length && rs.every((r) => r === "outside") ? "outside" : "unknown";

export function matchGoal(g: StrategicGoal, s: RelevanceSubject, u: BusinessUnderstanding): GoalMatch {
  const types = g.triggers.length ? g.triggers : u.buying_triggers.map((t) => t.type);
  const hits = [...new Set(types)].filter((t) => s.triggers?.includes(t));
  const trigger = hits.length ? [`trigger (${hits.join(", ")})`] : [];
  if (g.objective === "monitor_competitors") {
    return s.kind === "competitor" && g.triggers.length && hits.length ? { level: "served", matched: trigger, unknown: [] } : NO;
  }
  if (s.kind === "competitor" || g.objective === "build_pipeline_content" || g.objective === "hire") return NO;
  // A goal we could not read ("Reduce churn") borrows no market from the Brain.
  if (g.objective === "unknown" && !g.targets.industries.length && !g.targets.places.length && !g.targets.company_size) return NO;

  const matched: string[] = [], unknown: string[] = [];
  let refuted = false;
  const dim = (r: Relation, label: string) => { if (r === "within") matched.push(label); else if (r === "outside") refuted = true; else unknown.push(label); };

  const own = g.targets.industries.map((i) => i.label), inds = own.length ? own : u.buyers.industries;
  if (inds.length) {
    const rs = inds.map((i) => industryRelation(s.industry, i)), r = anyOf(rs);
    // Name the industry that matched, not the whole list.
    dim(r, `industry (${r === "within" ? inds.filter((_, k) => rs[k] === "within").join(" / ") : inds.join(" / ")})`);
  } else unknown.push("industry (no target industry is stated)");
  const industryKnown = matched.length > 0;

  if (g.targets.places.length) dim(anyOf(g.targets.places.map((p) => geoRelation(s.location, p))), `place (${g.targets.places.join(" / ")})`);
  else if (u.buyers.geography.length) {
    const r = anyOf(u.buyers.geography.map((p) => geoRelation(s.location, p)));
    if (r !== "unknown") dim(r, `place (${u.buyers.geography.join(" / ")})`);
  }
  if (g.targets.company_size) {
    const n = s.employee_count, { min, max } = g.targets.company_size;
    dim(typeof n !== "number" ? "unknown" : (min == null || n >= min) && (max == null || n <= max) ? "within" : "outside", typeof n !== "number" ? "size" : `size (${min ?? 0}-${max ?? "∞"})`);
  }
  if (refuted || !matched.length) return NO;
  const level: GoalLevel = !industryKnown || unknown.length ? "unproven" : hits.length ? "served" : "market";
  return { level, matched: [...matched, ...trigger], unknown };
}
