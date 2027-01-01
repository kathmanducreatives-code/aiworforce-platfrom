// WHAT A FINDING IS WORTH, in five steps that are never mixed up:
//
//   reported                 a source says it. Something basic is open: which company, which day, or whether it is so
//   company_development      it happened, and it is about this company
//   relevant_development     and it matters to what this customer sells or watches
//   qualified_opportunity    and the company is known to be the right one, and known to fit
//   buying_intent_evidence   and the event itself is well supported and is one of the triggers the customer named
//
// A real event is not a good customer. A good customer is not one that wants to buy. Each step says what it rests on and what
// is missing. No number is given: nothing here was measured as a probability.
//
// Nothing that a source supports is thrown away for being uncertain: it stands on the lowest step with the reason. And
// nothing climbs because it is the only thing that was found: the two upper steps ask for everything they always asked for.

import type { ResearchResult } from "./contract.ts";
import type { EventView } from "./events.ts";
import { contested } from "./identity.ts";

export const STEPS = ["reported", "company_development", "relevant_development", "qualified_opportunity", "buying_intent_evidence"] as const;
export type Step = typeof STEPS[number];
/** What a person reads beside a finding. */
export const LABEL: Record<Step, string> = {
  reported: "Reported, not confirmed. Check it before you use it.", company_development: "Happened at this company. Nothing in the Company Brain asks for it.",
  relevant_development: "Relevant news. Not a lead: the company is not known to fit.", qualified_opportunity: "The company fits. What is still open is listed.", buying_intent_evidence: "The company fits, and a trigger you named is well supported.",
};
/** On these steps a finding may be used as market news, whoever the company is. */
export const MARKET_STEPS: ReadonlySet<Step> = new Set(["company_development", "relevant_development", "qualified_opportunity", "buying_intent_evidence"]);
export interface Standing { event: EventView; step: Step; because: string[]; /** What keeps it from the next step. */ lacks: string[] }
/** The customer's own rules. This file knows none. */
export interface Judge { relevant(e: EventView): string | null; /** Is this kind of event a buying trigger the customer named? */ trigger(e: EventView): string | null }

export function standing(r: ResearchResult, j: Judge): { shown: Standing[]; left_out: { id: string; why: string }[] } {
  const shown: Standing[] = [], left_out: { id: string; why: string }[] = [], site = r.identity?.site, known = site?.status === "verified" || site?.status === "supported";
  for (const e of r.events) {
    // Over, or called off: history, not news.
    if (e.state === "outdated" || e.state === "cancelled") { left_out.push({ id: e.id, why: e.state }); continue; }
    const because = [`${e.independent_sources || "no"} independent source${e.independent_sources === 1 ? "" : "s"}`], at = (step: Step, lacks: string[]) => shown.push({ event: e, step, because, lacks }), why = j.relevant(e);
    if (e.date_precision === "approximate") because.push("the_day_is_only_approximate");
    const open = [...(known ? [] : ["it_is_not_clear_which_company_this_is"]), ...(e.state === "undated" ? [e.date ? "only_a_rough_date_that_may_be_too_old" : "no_source_gives_a_day"] : []), ...(e.state === "disputed" ? ["the_sources_contradict_each_other"] : [])];
    if (open.length) { if (why) because.push(why); at("reported", open); continue; }
    if (!why) { at("company_development", ["nothing_in_the_company_brain_asks_for_this"]); continue; }
    because.push(why);
    // Somebody else states another address for this name, and nothing ruled it out: the news is real, the lead is not proven.
    const lacks = [...(contested(site!) ? ["another_company_may_be_meant"] : []), ...(r.fit === "fits" ? [] : [r.fit === "unknown" ? "not_known_to_fit" : "does_not_fit"])];
    if (lacks.length) { at("relevant_development", lacks); continue; }
    because.push("the_company_is_known_to_fit");
    // Said, not held against it: for one seller an announced plant is too early, for another it is the best moment. `trigger` decides.
    if (e.state === "planned" || e.attributes.stage === "announced") because.push("announced_not_known_to_be_done");
    const trigger = j.trigger(e), strong = e.support === "corroborated" || e.support === "self_reported";
    // An open vacancy shows that somebody is being hired. It is not a second source for anything else.
    const more = [...(site!.status === "verified" ? [] : ["the_company_is_not_proven_to_be_the_one_meant"]), ...(trigger ? [] : ["not_a_trigger_the_customer_named"]), ...(strong ? [] : ["only_one_source"])];
    if (more.length) at("qualified_opportunity", more); else { because.push(trigger!); at("buying_intent_evidence", []); }
  }
  return { shown: shown.sort((a, b) => STEPS.indexOf(b.step) - STEPS.indexOf(a.step)), left_out };
}
