// WHAT A FINDING IS WORTH, in four steps that are never mixed up:
//
//   company_development      it happened, and it is about this company
//   relevant_development     and it matters to what this customer sells or watches
//   qualified_opportunity    and the company is known to be the right one, and known to fit
//   buying_intent_evidence   and the event itself is well supported and is one of the triggers the customer named
//
// A real event is not a good customer. A good customer is not one that wants to buy. Each step says what it rests on and what
// is missing. No number is given: nothing here was measured as a probability.

import type { ResearchResult } from "./contract.ts";
import type { EventView } from "./events.ts";

export const STEPS = ["company_development", "relevant_development", "qualified_opportunity", "buying_intent_evidence"] as const;
export type Step = typeof STEPS[number];
export interface Standing { event: EventView; step: Step; because: string[]; /** What keeps it from the next step. */ lacks: string[] }
/** The customer's own rules. This file knows none. */
export interface Judge { relevant(e: EventView): string | null; /** Is this kind of event a buying trigger the customer named? */ trigger(e: EventView): string | null }

export function standing(r: ResearchResult, j: Judge): { shown: Standing[]; left_out: { id: string; why: string }[] } {
  const shown: Standing[] = [], left_out: { id: string; why: string }[] = [];
  for (const e of r.events) {
    if (e.state !== "current" && e.state !== "planned") { left_out.push({ id: e.id, why: e.state }); continue; }
    const because = [`${e.independent_sources || "no"} independent source${e.independent_sources === 1 ? "" : "s"}`], at = (step: Step, lacks: string[]) => shown.push({ event: e, step, because, lacks });
    const why = j.relevant(e); if (!why) { at("company_development", ["nothing_in_the_company_brain_asks_for_this"]); continue; }
    because.push(why);
    const site = r.identity?.site.status ?? "unknown", lacks = [...(site === "verified" || site === "supported" ? [] : ["it_is_not_clear_which_company_this_is"]), ...(r.fit === "fits" ? [] : [r.fit === "unknown" ? "not_known_to_fit" : "does_not_fit"])];
    if (lacks.length) { at("relevant_development", lacks); continue; }
    because.push("the_company_is_known_to_fit");
    // Said, not held against it: for one seller an announced plant is too early, for another it is the best moment. `trigger` decides.
    if (e.state === "planned" || e.attributes.stage === "announced") because.push("announced_not_known_to_be_done");
    const trigger = j.trigger(e), strong = e.support === "corroborated" || e.support === "self_reported";
    // An open vacancy shows that somebody is being hired. It is not a second source for anything else.
    const more = [...(site === "verified" ? [] : ["the_company_is_not_proven_to_be_the_one_meant"]), ...(trigger ? [] : ["not_a_trigger_the_customer_named"]), ...(strong ? [] : ["only_one_source"])];
    if (more.length) at("qualified_opportunity", more); else { because.push(trigger!); at("buying_intent_evidence", []); }
  }
  return { shown: shown.sort((a, b) => STEPS.indexOf(b.step) - STEPS.indexOf(a.step)), left_out };
}
