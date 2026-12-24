// LISA · W5 — goal-driven research focus. PURE (the switch is read by the caller).
//
// LISA's query templates fill in "the Brain's first geography and first industry". With the switch on,
// the Brain's goals and declared buying triggers choose WHICH place and industry fill them:
//
//   * the first research intent (goals by deadline, then declared triggers) whose trigger is a
//     category this watch already runs — the plan's approved categories are never changed;
//   * its place, as a search phrase (a region rotated one state per day), and only when the plan
//     itself names no geography (the user's words win) and the place is INSIDE the Brain's own
//     geography (a goal never widens where LISA looks);
//   * its industry, only as a reordering of the industries LISA already searches (never a new one),
//     and only when the plan itself names no industry.
//
// It changes WORDS, never the number of queries: the price approved before a run was counted from
// the same templates. Judging (targetFor) is untouched, so a signal is accepted exactly as today.

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { strategyOf } from "../companyBrainAgentViews.ts";
import { lisaResearchIntents } from "../brainStrategy/agentContext.ts";
import { geoRelation, industryRelation } from "../brainStrategy/concepts.ts";
import { rotationOf, searchPlace } from "../brainStrategy/placePhrases.ts";
import type { WatchSubject } from "./types.ts";

export const LISA_GOAL_RESEARCH_FLAG = "AGENTORY_LISA_GOAL_RESEARCH";
export const LISA_GOAL_RESEARCH_VERSION = "lisa-goal-research-1" as const;
export function goalResearchEnabled(read: (k: string) => string | undefined = (k) => {
  try { return Deno.env.get(k); } catch { return undefined; }
}): boolean {
  return /^(true|1|on)$/i.test(String(read(LISA_GOAL_RESEARCH_FLAG) ?? "").trim());
}

export interface SearchFocus {
  version: typeof LISA_GOAL_RESEARCH_VERSION;
  /** Search phrase replacing the first geography in query text (null = keep the geography). */
  place: string | null;
  /** The region the place was rotated from ("Midwest"), if any. */
  place_of_region: string | null;
  /** One of the industries LISA already searches, moved first (null = keep the order). */
  industry: string | null;
  trigger: string;
  goal_id: string | null;
  why: string;
}

export function goalSearchFocus(
  brain: SharedBrainContext | null, subject: WatchSubject | undefined, ctx: { industries: string[]; geographies: string[] }, now: Date,
): SearchFocus | null {
  try {
    if (!brain || brain.status === "missing" || subject?.kind !== "market") return null;
    const s = strategyOf(brain);
    const intents = lisaResearchIntents(s.goals, s.understanding, now);
    const scope = subject.scope;
    const it = intents.find((i) => (subject.categories as string[]).includes(i.trigger));
    if (!it) return null;
    // Place: never when the user's plan names geographies; never outside the Brain's geography.
    let place: string | null = null, of_region: string | null = null;
    if (it.place && !scope?.geographies.length) {
      const inside = !ctx.geographies.length || ctx.geographies.some((g) => geoRelation(it.place, g) === "within");
      if (inside) ({ phrase: place, of_region } = searchPlace(it.place, rotationOf(now)));
    }
    // Industry: only a reordering of what is already searched.
    const industry = it.industry && !scope?.industries.length
      ? ctx.industries.find((i) => i.trim() && industryRelation(i, it.industry!) === "within") ?? null : null;
    if (!place && !industry) return null;
    return { version: LISA_GOAL_RESEARCH_VERSION, place, place_of_region: of_region, industry, trigger: it.trigger, goal_id: it.goal_id, why: it.why };
  } catch {
    return null;
  }
}
