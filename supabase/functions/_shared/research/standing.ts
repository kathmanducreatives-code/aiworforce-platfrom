// WHAT A FINDING IS WORTH, in five steps that are never mixed up:
//
//   reported                 a source says it. Something basic is open: which company, which day, or whether it is so
//   company_development      it happened, and it is about this company
//   relevant_development     and it matters to what this customer sells or watches
//   qualified_opportunity    and it is PROVEN which company this is, that company is known to fit, and the event is well supported
//   buying_intent_evidence   and the event is one of the triggers the customer named
//
// A real event is not a good customer. A good customer is not one that wants to buy. Each step says what it rests on and what
// is missing. No number is given: nothing here was measured as a probability.
//
// THE TWO UPPER STEPS CARRY NO DOUBT. A "supported" website is our best guess. A guess is enough to show the news and to look
// further, never to call somebody a customer: what we know about size and country then belongs to the company we GUESSED. So
// with any doubt about who it is, whose record it is, whether it fits or whether the event is so, a finding stays news.
//
// Nothing that a source supports is thrown away for being uncertain: it stands on the lowest step with the reason. And
// nothing climbs because it is the only thing that was found.

import type { ResearchResult } from "./contract.ts";
import type { EventView } from "./events.ts";
import { contested, proven } from "./identity.ts";
import { plainlySame } from "./sites.ts";

export const STEPS = ["reported", "company_development", "relevant_development", "qualified_opportunity", "buying_intent_evidence"] as const;
export type Step = typeof STEPS[number];
/** What a person reads beside a finding. */
export const LABEL: Record<Step, string> = {
  reported: "Reported, not confirmed. Check it before you use it.", company_development: "News about this company. Nothing in the Company Brain asks for it.",
  relevant_development: "Relevant news, not a lead. What is missing is listed.", qualified_opportunity: "The right company, and it fits. This kind of event is not one of the triggers you named.", buying_intent_evidence: "The right company, it fits, and a trigger you named is well supported.",
};
/** The steps on which somebody may be called a possible customer. */
export const LEAD_STEPS: ReadonlySet<Step> = new Set(["qualified_opportunity", "buying_intent_evidence"]);
/** On these steps a finding may be used as market news, whoever the company is. */
export const MARKET_STEPS: ReadonlySet<Step> = new Set(["company_development", "relevant_development", "qualified_opportunity", "buying_intent_evidence"]);
export interface Standing { event: EventView; step: Step; because: string[]; /** What keeps it from the next step. */ lacks: string[] }
/** The customer's own rules. This file knows none. */
export interface Judge { relevant(e: EventView): string | null; /** Is this kind of event a buying trigger the customer named? */ trigger(e: EventView): string | null }

/** Why it is not proven that this is the company that was meant. Null: proven. One reason, the one that weighs most. */
export function openAboutWho(r: Pick<ResearchResult, "identity">): string | null {
  const s = r.identity?.site; if (proven(s)) return null;
  return !s || s.status !== "supported" ? "it_is_not_clear_which_company_this_is" : contested(s) ? "another_company_may_be_meant" : "the_company_is_not_proven_to_be_the_one_meant";
}
/** Size, country and industry come from one company record. It has to be tied to what is proven, not to another guess. */
export function recordIsTheirs(r: Pick<ResearchResult, "identity" | "record">): boolean {
  const i = r.identity, x = r.record; if (!i || !x) return false;
  return (proven(i.linkedin) && x.linkedin === i.linkedin.value) || (proven(i.site) && x.site !== null && [i.site.value!, ...i.alternates].some((y) => plainlySame(x.site!, y) !== null));
}
/** Does it fit, as far as that may be said about the company that was MEANT? `r.fit` speaks about the company that was found. */
export const provenFit = (r: Pick<ResearchResult, "identity" | "record" | "fit">): ResearchResult["fit"] => openAboutWho(r) === null && (recordIsTheirs(r) || (!r.record && r.fit === "does_not_fit")) ? r.fit : "unknown"; // without a record only a person or an exclusion says no

export function standing(r: ResearchResult, j: Judge): { shown: Standing[]; left_out: { id: string; why: string }[] } {
  const shown: Standing[] = [], left_out: { id: string; why: string }[] = [], who = openAboutWho(r), known = who !== "it_is_not_clear_which_company_this_is";
  for (const e of r.events) {
    // Over, or called off: history, not news.
    if (e.state === "outdated" || e.state === "cancelled") { left_out.push({ id: e.id, why: e.state }); continue; }
    const because = [`${e.independent_sources || "no"} independent source${e.independent_sources === 1 ? "" : "s"}`], at = (step: Step, lacks: string[]) => shown.push({ event: e, step, because, lacks }), why = j.relevant(e), doubt = who ? [who] : [];
    if (e.date_precision === "approximate") because.push("the_day_is_only_approximate");
    const open = [...(known ? [] : doubt), ...(e.state === "undated" ? [e.date ? "only_a_rough_date_that_may_be_too_old" : "no_source_gives_a_day"] : []), ...(e.state === "disputed" ? ["the_sources_contradict_each_other"] : [])];
    if (open.length) { if (why) because.push(why); at("reported", known ? [...open, ...doubt] : open); continue; }
    if (!why) { at("company_development", ["nothing_in_the_company_brain_asks_for_this", ...doubt]); continue; }
    because.push(why);
    // Everything that keeps it from being a lead, and not only the first thing. An open vacancy shows that somebody is being
    // hired. It is not a second source for anything else.
    const tied = recordIsTheirs(r), strong = e.support === "corroborated" || e.support === "self_reported";
    const lacks = [...doubt, ...(r.fit === "unknown" ? ["not_known_to_fit"] : r.fit === "does_not_fit" ? ["does_not_fit"] : []), ...(!who && !tied && (r.fit === "fits" || (r.fit === "does_not_fit" && r.record)) ? ["the_company_record_is_not_proven_to_be_theirs"] : []), ...(strong ? [] : ["only_one_source"])];
    if (lacks.length) { at("relevant_development", lacks); continue; }
    because.push("the_company_is_known_to_fit");
    // Said, not held against it: for one seller an announced plant is too early, for another it is the best moment. `trigger` decides.
    if (e.state === "planned" || e.attributes.stage === "announced") because.push("announced_not_known_to_be_done");
    const trigger = j.trigger(e);
    if (!trigger) at("qualified_opportunity", ["not_a_trigger_the_customer_named"]); else { because.push(trigger); at("buying_intent_evidence", []); }
  }
  return { shown: shown.sort((a, b) => STEPS.indexOf(b.step) - STEPS.indexOf(a.step)), left_out };
}
