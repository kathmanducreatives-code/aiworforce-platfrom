// COMPANY BRAIN · STRATEGIC INTELLIGENCE — commercial relevance (proposal; NOT wired).
//
// Today three places decide "does this matter to the customer", each lexically and with fixed
// weights: LISA relevance (a goal word in the event text), ORION goal links (a shared content word),
// and D2's opportunity score (weights constant across every workspace). This module is the one
// relevance model they can converge on — it answers, for a company or signal:
//
//   which GOALS it serves (by objective, segment, place, size and trigger — concepts, not words),
//   whether it matches the business's own BUYING TRIGGERS (businessModel.buying_triggers),
//   which APPROVED learned preferences apply (decisionLearning → approved `learned_ranking` items),
//   and a 0-100 relevance with every point explained.
//
// INVARIANTS: relevance RANKS and EXPLAINS; it never filters, rejects or overrides eligibility (D2
// eligibility and Brain policy stay the gate). Unknown contributes 0, never a penalty. Weights are
// per workspace (defaults below, overridable, normalised) so a logistics seller and a SaaS seller do
// not share one hardcoded notion of value. PURE, deterministic.

import { geoRelation, industryRelation, type Relation, type TriggerType } from "./concepts.ts";
import { sizeBandOf } from "./decisionLearning.ts";
import type { StrategicGoal } from "./goalModel.ts";
import type { BusinessUnderstanding } from "./businessModel.ts";

export interface RelevanceSubject {
  ref: string;
  industry?: string | null;
  location?: string | null;
  employee_count?: number | null;
  /** Trigger types evidenced for the subject (from verified/corroborated signals only). */
  triggers?: TriggerType[];
  /** Days since the newest evidenced trigger. */
  trigger_age_days?: number | null;
  personas_found?: string[];
}

export interface LearnedRanking {
  memory_id: string; feature: string; key: string; direction: "prefer" | "deprioritize"; label: string;
  /** F1: "stated" (the team gave this reason) or "inferred" (a pattern that survived the contrast tests). Absent on older items. */
  basis?: "stated" | "inferred";
}

export const DEFAULT_WEIGHTS = { goal: 40, trigger: 30, freshness: 10, learned: 10, persona: 10 } as const;
export type RelevanceWeights = { -readonly [K in keyof typeof DEFAULT_WEIGHTS]: number };

export interface RelevanceFactor { factor: keyof RelevanceWeights; points: number; max: number; why: string; source: string }
export interface RelevanceResult {
  ref: string;
  score: number;
  factors: RelevanceFactor[];
  goals_served: Array<{ goal_id: string; text: string; matched: string[]; /** W6: this goal's dimensions we could not decide. */ unknown?: string[] }>;
  /** W6: the approved learned preferences that applied (ranking only). */
  learned_applied?: Array<{ label: string; direction: "prefer" | "deprioritize"; basis: "stated" | "inferred" | null }>;
  /** Dimensions we could not decide (shown as "not known", never counted against). */
  unknowns: string[];
}

/** Normalise any per-workspace override to the same 100-point total; negative or junk → default. */
export function resolveWeights(override?: Partial<Record<string, unknown>> | null): RelevanceWeights {
  const w: RelevanceWeights = { ...DEFAULT_WEIGHTS };
  for (const k of Object.keys(DEFAULT_WEIGHTS) as Array<keyof RelevanceWeights>) {
    const v = override?.[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) w[k] = v;
  }
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  for (const k of Object.keys(w) as Array<keyof RelevanceWeights>) w[k] = Math.round((w[k] / sum) * 1000) / 10;
  return w;
}

function goalMatch(g: StrategicGoal, s: RelevanceSubject): { matched: string[]; refuted: boolean; unknown: string[] } {
  const matched: string[] = [], unknown: string[] = [];
  let refuted = false;
  const rel = (r: Relation, label: string) => { if (r === "within") matched.push(label); else if (r === "outside") refuted = true; else unknown.push(label); };
  if (g.targets.industries.length) {
    const rs = g.targets.industries.map((i) => industryRelation(s.industry, i.label));
    rel(rs.includes("within") ? "within" : rs.every((r) => r === "outside") ? "outside" : "unknown", `industry (${g.targets.industries.map((i) => i.label).join(" / ")})`);
  }
  if (g.targets.places.length) {
    const rs = g.targets.places.map((p) => geoRelation(s.location, p));
    rel(rs.includes("within") ? "within" : rs.every((r) => r === "outside") ? "outside" : "unknown", `place (${g.targets.places.join(" / ")})`);
  }
  if (g.targets.company_size) {
    const n = s.employee_count, { min, max } = g.targets.company_size;
    if (typeof n !== "number") unknown.push("size");
    else rel((min == null || n >= min) && (max == null || n <= max) ? "within" : "outside", `size (${min ?? 0}-${max ?? "∞"})`);
  }
  if (g.triggers.length) {
    const hit = g.triggers.filter((t) => s.triggers?.includes(t));
    if (hit.length) matched.push(`trigger (${hit.join(", ")})`);
  }
  return { matched, refuted, unknown };
}

export function commercialRelevance(
  s: RelevanceSubject,
  ctx: { goals: StrategicGoal[]; understanding: BusinessUnderstanding; learned?: LearnedRanking[]; weights?: Partial<Record<string, unknown>> | null },
): RelevanceResult {
  const W = resolveWeights(ctx.weights);
  const factors: RelevanceFactor[] = [];
  const unknowns = new Set<string>();
  const goals_served: RelevanceResult["goals_served"] = [];

  // GOAL: the best-served acquisition-type goal. A goal any of whose stated dimensions is refuted does not count.
  let best = 0, bestWhy = "no goal with a recognisable target", bestSrc = "—";
  for (const g of ctx.goals) {
    if (g.objective === "monitor_competitors" || g.objective === "build_pipeline_content" || g.objective === "hire") continue;
    const m = goalMatch(g, s);
    m.unknown.forEach((u) => unknowns.add(u));
    if (m.refuted || !m.matched.length) continue;
    goals_served.push({ goal_id: g.id, text: g.text, matched: m.matched, unknown: m.unknown });
    const stated = m.matched.length + m.unknown.length;
    const frac = stated ? m.matched.length / stated : 0;
    if (frac > best) { best = frac; bestWhy = `serves "${g.text}" on ${m.matched.join(", ")}${m.unknown.length ? ` (not known: ${m.unknown.join(", ")})` : ""}`; bestSrc = g.source; }
  }
  factors.push({ factor: "goal", points: Math.round(W.goal * best * 10) / 10, max: W.goal, why: bestWhy, source: bestSrc });

  // TRIGGER: the subject shows an event this business itself says makes customers buy.
  const declared = ctx.understanding.buying_triggers;
  const hits = declared.filter((t) => s.triggers?.includes(t.type));
  if (!declared.length) unknowns.add("buying triggers (none declared in the Company Brain)");
  factors.push({
    factor: "trigger", points: hits.length ? W.trigger : 0, max: W.trigger,
    why: hits.length ? `shows "${hits[0].phrase}" (${hits[0].type}), a buying trigger you declared` : declared.length ? "no declared buying trigger evidenced" : "no buying triggers declared",
    source: hits[0]?.source ?? "company_brain.triggers",
  });

  // FRESHNESS: only meaningful when a trigger fired; linear decay to 0 at 180 days.
  const age = s.trigger_age_days;
  const fresh = hits.length && typeof age === "number" && age >= 0 ? Math.max(0, 1 - age / 180) : 0;
  factors.push({ factor: "freshness", points: Math.round(W.freshness * fresh * 10) / 10, max: W.freshness, why: hits.length && typeof age === "number" ? `trigger ${age} days old` : "no dated trigger", source: "signal event_date" });

  // LEARNED: approved learned_ranking preferences. "deprioritize" removes the factor's points, never more.
  let learned = 0.5; const lw: string[] = []; let lsrc = "—";
  const applied: NonNullable<RelevanceResult["learned_applied"]> = [];
  for (const l of ctx.learned ?? []) {
    const applies = (l.feature === "industry_family" && industryRelation(s.industry, l.key.replace(/_/g, " ")) === "within") ||
      (l.feature === "place" && geoRelation(s.location, l.key) === "within") ||
      (l.feature === "size_band" && sizeBandOf(s.employee_count) === l.key) ||
      (l.feature === "trigger" && !!s.triggers?.includes(l.key as TriggerType));
    if (!applies) continue;
    learned += l.direction === "prefer" ? 0.5 : -0.5; lw.push(`${l.direction} ${l.label}`); lsrc = `memory ${l.memory_id}`;
    applied.push({ label: l.label, direction: l.direction, basis: l.basis ?? null });
  }
  learned = Math.min(1, Math.max(0, learned));
  factors.push({ factor: "learned", points: lw.length ? Math.round(W.learned * learned * 10) / 10 : Math.round(W.learned * 0.5 * 10) / 10, max: W.learned,
    why: lw.length ? `your approved preference: ${lw.join("; ")}` : "no learned preference applies (neutral)", source: lsrc });

  // PERSONA: a buyer the Brain names was found at the subject.
  const personas = ctx.understanding.buyers.personas.map((p) => p.toLowerCase());
  const found = (s.personas_found ?? []).filter((p) => personas.some((q) => p.toLowerCase().includes(q) || q.includes(p.toLowerCase())));
  if (!personas.length) unknowns.add("buyer personas (none in the Company Brain)");
  factors.push({ factor: "persona", points: found.length ? W.persona : 0, max: W.persona, why: found.length ? `found ${found[0]}` : "no named buyer found yet", source: "company_brain.buyer_personas" });

  const score = Math.round(Math.min(100, factors.reduce((a, f) => a + f.points, 0)));
  return { ref: s.ref, score, factors, goals_served, unknowns: [...unknowns].sort(), learned_applied: applied };
}
