// COMPANY BRAIN · STRATEGIC INTELLIGENCE — the strategy the loader attaches to every context (W1).
//
// `loadCompanyBrainContext` calls `buildBrainStrategy` once per load, from the SAME inputs it already
// serves (goals, the canonical Brain, servable facts and preferences), and attaches the result as
// `SharedBrainContext.strategy`. Nothing reads it yet (W2+ wire consumers); attaching it changes no
// agent behaviour.
//
// IDENTITY. The loader's `context_id` already identifies every INPUT (profile version + every served
// memory item), and the strategy is a pure function of those inputs plus `STRATEGY_VERSION`. So
// `(context_id, strategy.version)` identifies a strategy exactly; `context_id` itself is deliberately
// NOT changed (ids already stored beside signals and drafts stay comparable). `strategy_id` is a
// convenience hash of both.
//
// FAILURE. Every agent loads through the loader, so the strategy must never break a load: the loader
// catches any error here and serves `emptyStrategy()` with a warning.
// PURE, deterministic, no I/O.

import type { MemoryItem } from "../brainMemoryModel.ts";
import { businessUnderstanding, type BusinessUnderstanding } from "./businessModel.ts";
import { parseGoals, type GoalInput, type StrategicGoal } from "./goalModel.ts";
import type { LearnedRanking } from "./commercialRelevance.ts";

export const STRATEGY_VERSION = "bstrat3";

export interface BrainStrategy {
  version: typeof STRATEGY_VERSION;
  /** `bstrat3-` + hash of (context_id, version): same Brain + same parser = same id. */
  strategy_id: string;
  goals: StrategicGoal[];
  understanding: BusinessUnderstanding;
  /** Approved `learned_ranking` preferences, already validated. Ranking only. */
  learned: LearnedRanking[];
}

const FEATURES = new Set(["industry_family", "place", "size_band", "trigger", "persona"]);

/** Approved learned-ranking preferences in a shape relevance can use; malformed items are skipped. */
export function learnedRankingsOf(preferences: ReadonlyArray<MemoryItem>): LearnedRanking[] {
  const out: LearnedRanking[] = [];
  for (const p of preferences) {
    if (p.kind !== "preference" || p.category !== "learned_ranking" || p.scope !== "workspace") continue;
    const v = p.value as Record<string, unknown> | null;
    if (!v || typeof v !== "object") continue;
    const { feature, key, direction, label, basis } = v as Record<string, unknown>;
    if (typeof feature !== "string" || !FEATURES.has(feature) || typeof key !== "string" || !key.trim()) continue;
    if (direction !== "prefer" && direction !== "deprioritize") continue;
    out.push({ memory_id: p.id, feature, key: key.trim(), direction, label: typeof label === "string" && label.trim() ? label.trim() : key.trim(),
      ...(basis === "stated" || basis === "inferred" ? { basis } : {}) });
  }
  return out.sort((a, b) => a.memory_id.localeCompare(b.memory_id));
}

function strategyId(contextId: string): string {
  let h = 0x811c9dc5;
  const s = `${STRATEGY_VERSION}|${contextId}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  // Letters only, like brainContextId: no digit runs a contact-data guard could read as a phone number.
  return `${STRATEGY_VERSION}-${[...h.toString(16).padStart(8, "0")].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("")}`;
}

export function buildBrainStrategy(input: {
  context_id: string;
  goals: ReadonlyArray<GoalInput>;
  canonical: unknown;
  facts: ReadonlyArray<MemoryItem>;
  preferences: ReadonlyArray<MemoryItem>;
  now: Date;
}): BrainStrategy {
  return {
    version: STRATEGY_VERSION,
    strategy_id: strategyId(input.context_id),
    goals: parseGoals(input.goals, input.now),
    understanding: businessUnderstanding(input.canonical, input.facts),
    learned: learnedRankingsOf(input.preferences),
  };
}

/** What a context carries when the strategy could not be built: honest emptiness, never a guess. */
export function emptyStrategy(contextId: string): BrainStrategy {
  return { version: STRATEGY_VERSION, strategy_id: strategyId(contextId), goals: [], understanding: businessUnderstanding({}), learned: [] };
}
