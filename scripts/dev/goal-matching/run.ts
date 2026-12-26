// GOAL-MATCHING BENCHMARK (offline, no model, no provider). Old word rule against goalMatch.ts.
//   deno run -A --no-check scripts/dev/goal-matching/run.ts [path to the untracked holdout headlines.json]
// Without the headlines only the labelled development set runs.
import { lisaLexicalGoalWords } from "../../../supabase/functions/_shared/brainStrategy/shadow.ts";
import { matchGoal, type GoalLevel } from "../../../supabase/functions/_shared/brainStrategy/goalMatch.ts";
import { parseGoal } from "../../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { businessUnderstanding } from "../../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import type { TriggerType } from "../../../supabase/functions/_shared/brainStrategy/concepts.ts";
import { DEV, GOALS, type GoalKey } from "./devSet.ts";

export interface Pair { id: string; goal: GoalKey; text: string; category: string | null; expected: "yes" | "unproven" | "no" }
const NOW = new Date("2026-12-26T00:00:00Z");
export function predict(p: Pair): { word: boolean; level: GoalLevel } {
  const g = GOALS[p.goal], u = businessUnderstanding(g.brain);
  return { word: lisaLexicalGoalWords(g.text, p.text).length > 0,
    level: matchGoal(parseGoal({ text: g.text, source: "goal" }, NOW), { ref: p.id, industry: p.text, location: p.text, triggers: p.category ? [p.category as TriggerType] : [] }, u).level };
}
export function score(pairs: Pair[]) {
  const rows = pairs.map((p) => ({ p, ...predict(p) }));
  const m = (claim: (r: typeof rows[number]) => boolean) => {
    const claimed = rows.filter(claim), right = claimed.filter((r) => r.p.expected === "yes").length, yes = rows.filter((r) => r.p.expected === "yes").length;
    return { claimed: claimed.length, right, wrong: claimed.length - right, yes, precision: claimed.length ? Math.round(100 * right / claimed.length) : null, recall: yes ? Math.round(100 * right / yes) : null };
  };
  return { pairs: rows.length, word_rule: m((r) => r.word), contract: m((r) => r.level === "served"),
    errors: rows.filter((r) => (r.level === "served") !== (r.p.expected === "yes")).map((r) => `${r.p.id}/${r.p.goal}: expected ${r.p.expected}, got ${r.level}`) };
}
export const devPairs = (): Pair[] => DEV.flatMap((d) => (Object.entries(d.expect) as Array<[GoalKey, Pair["expected"]]>).map(([goal, expected]) => ({ id: d.id, goal, text: d.text, category: d.category, expected })));

if (import.meta.main) {
  const out: Record<string, unknown> = { development: score(devPairs()) };
  if (Deno.args[0]) {
    const raw = await Deno.readTextFile(Deno.args[0]);
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const frozen = await Promise.all(["holdout-labels.json", "holdout-2-labels.json"].map(async (f) => JSON.parse(await Deno.readTextFile(new URL(`../../../docs/benchmarks/goal-matching/${f}`, import.meta.url))).sha256));
    if (!frozen.includes(hash)) throw new Error("these are not the frozen headlines");
    const hs = JSON.parse(raw) as Array<{ id: string; headline: string; category: string | null; labels: Record<GoalKey, Pair["expected"]> }>;
    const pairs = hs.flatMap((h) => (Object.keys(GOALS) as GoalKey[]).map((goal) => ({ id: h.id, goal, text: h.headline, category: h.category, expected: h.labels[goal] })));
    out.holdout = score(pairs);
    out.holdout_by_goal = Object.fromEntries((Object.keys(GOALS) as GoalKey[]).map((g) => { const { errors: _e, ...r } = score(pairs.filter((p) => p.goal === g)); return [g, r]; }));
  }
  console.log(JSON.stringify(out, null, 1));
}
