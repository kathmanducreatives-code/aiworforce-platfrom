// COMPANY BRAIN · STRATEGIC INTELLIGENCE — shadow comparison (W2-W4; observe, never decide).
//
// Before ORION (W3) or LISA (W4) switch from word-overlap goal matching to concept matching, the two
// are compared on real runs. Each surface keeps its own word rule (passed in as `lexical`); this
// module runs the concept match beside it and records, per goal, where they disagree. Callers only
// STORE the record: nothing here changes what a card, a score, a reason or a prompt says.
//
// 2026-12-26: LISA and ORION now USE the contract in goalMatch.ts (gshadow2). The record keeps the
// retired word rule beside it, so the change stays measurable on real runs.
//
// Verdicts per goal ("concept" = in the goal's market, with or without a trigger):
//   both          the word rule and the concept match agree the subject serves the goal
//   lexical_only  a shared word, but concepts do not support it (often: same word, refuted place/size)
//   concept_only  concepts match with no shared word ("Fort Scott, Kan." serves a "Midwest" goal)
//   neither       no match either way
//
// STORED SHAPE. A record holds goal REFS (letters only, like brain_context_id, so no stored id can
// look like a phone number), verdicts and matched dimensions — never the goal text, which the
// strategy already has. Kill switch: AGENTORY_BRAIN_SHADOW=false stops recording everywhere.
// PURE (the switch reads an injected env reader).

import { commercialRelevance, type RelevanceSubject } from "./commercialRelevance.ts";
import type { BrainStrategy } from "./strategy.ts";

export const BRAIN_SHADOW_VERSION = "gshadow2";
export const BRAIN_SHADOW_FLAG = "AGENTORY_BRAIN_SHADOW";

export type ShadowVerdict = "both" | "lexical_only" | "concept_only" | "neither";
export interface ShadowGoalRow { goal_ref: string; verdict: ShadowVerdict; shared_words: string[]; concept_matched: string[] }
/** What a surface stores beside its own (unchanged) output. */
export interface GoalShadowRecord {
  version: typeof BRAIN_SHADOW_VERSION;
  strategy_id: string;
  rows: ShadowGoalRow[];
  /** The concept relevance the subject WOULD get (0-100; not used for ranking). */
  relevance_score: number;
}

/** On unless explicitly switched off. */
export function brainShadowEnabled(read: (k: string) => string | undefined = (k) => {
  try { return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k); } catch { return undefined; }
}): boolean {
  return String(read(BRAIN_SHADOW_FLAG) ?? "").trim().toLowerCase() !== "false";
}

/** Letters-only goal reference: "goal:1a2b3c4d" → "gref-bcadbcde". */
export function goalRef(goalId: string): string {
  const hex = goalId.replace(/^goal:/, "").replace(/[^0-9a-f]/g, "").slice(0, 8).padStart(8, "0");
  return `gref-${[...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("")}`;
}

/**
 * The concept match beside any word rule. `lexical(goal)` returns the words the surface's own rule
 * matched for that goal (empty/null = no match). Null when there is nothing to compare (no goals).
 */
export function shadowGoalRecord(
  strategy: BrainStrategy,
  subject: RelevanceSubject,
  lexical: (goal: { text: string; source: string }) => string[] | null,
): GoalShadowRecord | null {
  if (!strategy.goals.length) return null;
  const rel = commercialRelevance(subject, { goals: strategy.goals, understanding: strategy.understanding, learned: strategy.learned });
  const rows = strategy.goals.map((g): ShadowGoalRow => {
    const words = lexical({ text: g.text, source: g.source }) ?? [];
    const cs = rel.goals_served.find((x) => x.goal_id === g.id && x.level !== "unproven");
    const verdict: ShadowVerdict = words.length && cs ? "both" : words.length ? "lexical_only" : cs ? "concept_only" : "neither";
    return { goal_ref: goalRef(g.id), verdict, shared_words: [...new Set(words)].slice(0, 8), concept_matched: cs?.matched ?? [] };
  });
  return { version: BRAIN_SHADOW_VERSION, strategy_id: strategy.strategy_id, rows, relevance_score: rel.score };
}

/**
 * The word rule LISA used until 2026-12-26 (kept for the comparison only): a goal "relates" when any of its words of 5+
 * letters appears in the event text. Returns those words.
 */
export function lisaLexicalGoalWords(goalText: string, eventText: string): string[] {
  const t = eventText.toLowerCase();
  return goalText.split(/[^a-z0-9]+/i).filter((w) => w.length >= 5 && t.includes(w.toLowerCase())).map((w) => w.toLowerCase());
}

export interface ShadowSummary { subjects: number; both: number; lexical_only: number; concept_only: number; neither: number; agreement: number | null }

/** Counts over every (subject, goal) row; agreement = rows where both methods give the same answer. */
export function summarizeShadow(results: ReadonlyArray<GoalShadowRecord | null | undefined>): ShadowSummary {
  const c = { both: 0, lexical_only: 0, concept_only: 0, neither: 0 };
  let subjects = 0;
  for (const r of results) { if (!r) continue; subjects++; for (const row of r.rows) c[row.verdict]++; }
  const total = c.both + c.lexical_only + c.concept_only + c.neither;
  return { subjects, ...c, agreement: total ? Math.round(((c.both + c.neither) / total) * 1000) / 1000 : null };
}
