// COMPANY BRAIN · STRATEGIC INTELLIGENCE — agent-specific, task-scoped context. Served to the inspector (W2)
// and, behind AGENTORY_BRAIN_STRATEGY_PROMPT, to ORION and LYRA answer prompts (W9, promptBlock.ts).
//
// Today each agent gets a FIELD SUBSET of the Brain (companyBrainAgentViews: atlasView, orionView,
// lisaView, lyraView) plus one generic MEMORY block (renderBrainMemoryBlock, ≤1,800 chars, the same
// priority order for every agent). Every agent therefore reads goals as raw text, LISA never learns
// which events make this customer buy, and ORION cannot say WHY an account matters in business terms.
//
// This compiler builds the context an agent needs FOR THE TASK IN FRONT OF IT, from the strategic
// layer (parsed goals, business understanding, approved learned preferences), with:
//   · a per-task section priority (what LISA monitoring needs first differs from LYRA drafting);
//   · a hard character budget — lowest-priority lines are dropped first and the block says so;
//   · provenance on every line (which Brain field or memory item it came from);
//   · a deterministic id (same inputs → same text → same id), for "which Brain did this run see".
// Plus `lisaResearchIntents`: goal- and trigger-driven research intents to replace the fixed,
// manufacturing-shaped expansion templates (lisa/collectors.ts) — vertical-neutral, bounded, and
// never wider than the Brain (places and industries come only from goals or the Brain).
// PURE, deterministic. It adds context; it does not change any gate.

import { COLLECTED_TRIGGERS, type TriggerType } from "./concepts.ts";
import { daysLeft, type StrategicGoal } from "./goalModel.ts";
import { triggerPriorities, type BusinessUnderstanding } from "./businessModel.ts";
import type { LearnedRanking } from "./commercialRelevance.ts";

export type AgentTask = "atlas.sourcing" | "lisa.monitoring" | "orion.brief" | "lyra.draft";
type Section = "goals" | "offer" | "buyers" | "triggers" | "problems" | "learned" | "anti" | "gaps";

const PRIORITY: Record<AgentTask, Section[]> = {
  "atlas.sourcing": ["buyers", "goals", "learned", "anti", "triggers", "gaps"],
  "lisa.monitoring": ["triggers", "goals", "buyers", "learned", "anti", "gaps"],
  "orion.brief": ["goals", "offer", "triggers", "problems", "buyers", "learned", "gaps"],
  "lyra.draft": ["offer", "problems", "buyers", "goals", "anti"],
};
export const DEFAULT_BUDGET: Record<AgentTask, number> = { "atlas.sourcing": 1200, "lisa.monitoring": 1200, "orion.brief": 1800, "lyra.draft": 1500 };

export interface ContextLine { section: Section; text: string; source: string }
export interface AgentContext { task: AgentTask; context_id: string; text: string; lines: ContextLine[]; dropped: number }

const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
const cap = (s: string, n = 160) => s.length > n ? `${s.slice(0, n - 1)}…` : s;

function linesFor(section: Section, task: AgentTask, i: { goals: StrategicGoal[]; u: BusinessUnderstanding; learned: LearnedRanking[]; now: Date }): ContextLine[] {
  const { goals, u, learned, now } = i;
  switch (section) {
    case "goals": return goals
      .filter((g) => task !== "lisa.monitoring" || g.objective !== "build_pipeline_content")
      .map((g) => {
        const bits = [g.objective !== "unknown" ? g.objective.replace(/_/g, " ") : null,
          g.targets.industries.length ? `industries: ${g.targets.industries.map((x) => x.label).join(", ")}` : null,
          g.targets.places.length ? `places: ${g.targets.places.join(", ")}` : null,
          g.triggers.length ? `triggers: ${g.triggers.join(", ")}` : null,
          g.metric ? `target: ${g.metric.count} ${g.metric.unit}s` : null,
          g.horizon ? `due ${g.horizon.deadline} (${daysLeft(g, now)} days)` : null].filter(Boolean);
        return { section, text: `Goal: "${cap(g.text, 120)}"${bits.length ? ` → ${bits.join("; ")}` : ""}`, source: g.source };
      });
    case "offer": return [
      ...(u.offer.summary ? [{ section, text: `We sell: ${cap(u.offer.summary)}`, source: "company_summary" }] : []),
      ...u.offer.products.slice(0, 4).map((p) => ({ section, text: `Product: ${cap(p, 100)}`, source: "products" })),
      ...u.offer.differentiators.slice(0, 3).map((d) => ({ section, text: `Differentiator: ${cap(d, 100)}`, source: "positioning" })),
    ] as ContextLine[];
    case "buyers": return [
      ...(u.buyers.industries.length ? [{ section, text: `Target industries: ${u.buyers.industries.join(", ")}`, source: "target_customer.industries" }] : []),
      ...(u.buyers.geography.length ? [{ section, text: `Target geography: ${u.buyers.geography.join(", ")}`, source: "target_customer.geography" }] : []),
      ...(u.buyers.personas.length ? [{ section, text: `Buyers: ${u.buyers.personas.slice(0, 6).join(", ")}`, source: "buyer_personas.titles" }] : []),
    ] as ContextLine[];
    case "triggers": return task === "lisa.monitoring"
      ? triggerPriorities(u).map((t) => ({ section, text: `Watch for ${t.type.replace(/_/g, " ")}: ${t.because.slice(0, 2).map((b) => `"${cap(b, 60)}"`).join(", ")}`, source: "triggers" }))
      : u.buying_triggers.slice(0, 5).map((t) => ({ section, text: `Buying trigger: ${cap(t.phrase, 80)} (${t.type})`, source: t.source }));
    case "problems": return u.problems.slice(0, 4).map((p) => ({ section, text: `Customer problem: ${cap(p, 110)}`, source: "pain_points" }));
    // No memory ids in the text (letters-only provenance; ids are not for a model). F1: who said so.
    case "learned": return learned.map((l) => ({ section,
      text: `Learned (approved${l.basis === "stated" ? ", the team told us" : l.basis === "inferred" ? ", Agentory noticed" : ""}): rank ${l.label} ${l.direction === "prefer" ? "higher" : "lower"} — ranking only`,
      source: "learned_ranking" }));
    case "anti": return u.anti_signals.length ? [{ section, text: `Avoid: ${u.anti_signals.slice(0, 8).join(", ")}`, source: "disqualifiers" }] : [];
    case "gaps": return u.gaps.slice(0, 3).map((g) => ({ section, text: `Not known: ${g.section} — ${cap(g.impact, 110)}`, source: "brain completeness" }));
  }
}

export function compileAgentContext(
  task: AgentTask,
  input: { goals: StrategicGoal[]; understanding: BusinessUnderstanding; learned?: LearnedRanking[]; now?: Date; maxChars?: number },
): AgentContext {
  const now = input.now ?? new Date();
  const max = input.maxChars ?? DEFAULT_BUDGET[task];
  const all: ContextLine[] = PRIORITY[task].flatMap((s) => linesFor(s, task, { goals: input.goals, u: input.understanding, learned: input.learned ?? [], now }));
  const header = `STRATEGIC CONTEXT (${task}; ranking context only — never widens Brain policy)`;
  const render = (ls: ContextLine[], dropped: number) =>
    [header, ...ls.map((l) => `- ${l.text} [${l.source}]`), ...(dropped ? [`- (${dropped} lower-priority line${dropped === 1 ? "" : "s"} omitted for length)`] : [])].join("\n");
  // Greedy in priority order: a line that does not fit is skipped (not the end of the block), and
  // room is always left for the "omitted" note.
  const kept: ContextLine[] = [];
  for (const l of all) {
    const trial = [...kept, l];
    const omitted = all.length - trial.length;
    if (render(trial, omitted).length <= max) kept.push(l);
  }
  const dropped = all.length - kept.length;
  const text = kept.length ? render(kept, dropped) : "";
  return { task, context_id: `sctx1:${fnv(text)}`, text, lines: kept, dropped };
}

// ── LISA research intents ───────────────────────────────────────────────────────────────────────
export interface ResearchIntent { trigger: TriggerType; place: string | null; industry: string | null; why: string; goal_id: string | null }

/**
 * Goal-driven research intents for LISA. Order: each goal's own triggers (soonest deadline first),
 * then the business's declared triggers; places/industries from the goal, else from the Brain.
 * Only collectable trigger types; deduplicated; bounded by `limit`. Empty when nothing is known —
 * the caller keeps its current behaviour, it never invents a vertical.
 */
export function lisaResearchIntents(goals: StrategicGoal[], u: BusinessUnderstanding, now: Date = new Date(), limit = 12): ResearchIntent[] {
  const out: ResearchIntent[] = [];
  const seen = new Set<string>();
  const push = (r: ResearchIntent) => {
    const k = `${r.trigger}|${r.place ?? ""}|${(r.industry ?? "").toLowerCase()}`;
    if (seen.has(k) || out.length >= limit || !COLLECTED_TRIGGERS.includes(r.trigger)) return;
    seen.add(k); out.push(r);
  };
  const ordered = goals.filter((g) => g.objective !== "build_pipeline_content" && g.objective !== "hire")
    .slice().sort((a, b) => (daysLeft(a, now) ?? 1e9) - (daysLeft(b, now) ?? 1e9));
  const brainPlaces = u.buyers.geography.length ? u.buyers.geography : [null];
  const brainInds = u.buyers.industries.length ? u.buyers.industries : [null];
  const declared = triggerPriorities(u).map((t) => t.type);
  for (const g of ordered) {
    const trig = g.triggers.length ? g.triggers : declared;
    const places = g.targets.places.length ? g.targets.places : brainPlaces;
    const inds = g.targets.industries.length ? g.targets.industries.map((x) => x.label) : brainInds;
    for (const t of trig) for (const p of places) for (const ind of inds) push({ trigger: t, place: p, industry: ind, goal_id: g.id, why: `goal "${cap(g.text, 80)}"` });
  }
  for (const t of declared) for (const p of brainPlaces) for (const ind of brainInds) push({ trigger: t, place: p, industry: ind, goal_id: null, why: "declared buying trigger" });
  return out;
}
