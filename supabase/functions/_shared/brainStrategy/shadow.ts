// COMPANY BRAIN · STRATEGIC INTELLIGENCE — shadow comparison (W2; observe, never decide).
//
// Before ORION (W3) or LISA (W4) switch from word-overlap goal matching to concept matching, the two
// must be compared on real accounts. `shadowGoalMatch` runs BOTH for one company and says where they
// disagree; `summarizeShadow` aggregates a run. Callers only RECORD the result: nothing here changes
// what a card, a score or a prompt says.
//
// Verdicts per goal:
//   both          the word match and the concept match agree the company serves the goal
//   lexical_only  a shared word, but concepts do not support it (often: same word, refuted place/size)
//   concept_only  concepts match with no shared word ("Fort Scott, Kan." serves a "Midwest" goal)
//   neither       no match either way
// PURE.

import { goalLinks, type BrainGoal } from "../orionRecommendations.ts";
import { commercialRelevance, type RelevanceSubject } from "./commercialRelevance.ts";
import type { BrainStrategy } from "./strategy.ts";

export type ShadowVerdict = "both" | "lexical_only" | "concept_only" | "neither";
export interface ShadowGoalRow { goal: string; source: string; verdict: ShadowVerdict; shared_words: string[]; concept_matched: string[] }
export interface ShadowGoalMatch {
  ref: string;
  strategy_id: string;
  rows: ShadowGoalRow[];
  /** The concept relevance the subject WOULD get (not used for ranking yet). */
  relevance_score: number;
}

export function shadowGoalMatch(
  goals: readonly BrainGoal[],
  strategy: BrainStrategy,
  subject: RelevanceSubject,
  companyText: string,
): ShadowGoalMatch {
  const lexical = goalLinks(goals, companyText);
  const rel = commercialRelevance(subject, { goals: strategy.goals, understanding: strategy.understanding, learned: strategy.learned });
  const rows: ShadowGoalRow[] = strategy.goals.map((g) => {
    const lx = lexical.find((l) => l.goal === g.text && l.source === g.source);
    const cs = rel.goals_served.find((x) => x.goal_id === g.id);
    const verdict: ShadowVerdict = lx && cs ? "both" : lx ? "lexical_only" : cs ? "concept_only" : "neither";
    return { goal: g.text, source: g.source, verdict, shared_words: lx?.shared ?? [], concept_matched: cs?.matched ?? [] };
  });
  return { ref: subject.ref, strategy_id: strategy.strategy_id, rows, relevance_score: rel.score };
}

export interface ShadowSummary { subjects: number; both: number; lexical_only: number; concept_only: number; neither: number; agreement: number | null }

/** Counts over every (subject, goal) row; agreement = rows where both methods give the same answer. */
export function summarizeShadow(results: readonly ShadowGoalMatch[]): ShadowSummary {
  const c = { both: 0, lexical_only: 0, concept_only: 0, neither: 0 };
  for (const r of results) for (const row of r.rows) c[row.verdict]++;
  const total = c.both + c.lexical_only + c.concept_only + c.neither;
  return { subjects: results.length, ...c, agreement: total ? Math.round(((c.both + c.neither) / total) * 1000) / 1000 : null };
}
