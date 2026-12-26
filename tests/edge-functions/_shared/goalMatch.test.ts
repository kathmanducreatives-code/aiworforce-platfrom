// THE GOAL-MATCH CONTRACT (brainStrategy/goalMatch.ts), 2026-12-26. Offline; no model.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { INDUSTRY_FAMILIES } from "../../../supabase/functions/_shared/companyIcpFilter.ts";
import { industryFamilies, placesIn, triggerTypesIn } from "../../../supabase/functions/_shared/brainStrategy/concepts.ts";
import { businessUnderstanding } from "../../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import { commercialRelevance } from "../../../supabase/functions/_shared/brainStrategy/commercialRelevance.ts";
import { matchGoal } from "../../../supabase/functions/_shared/brainStrategy/goalMatch.ts";
import { parseGoal } from "../../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { devPairs, score } from "../../../scripts/dev/goal-matching/run.ts";
import { GOALS } from "../../../scripts/dev/goal-matching/devSet.ts";

const goal = (text: string) => parseGoal({ text, source: "g" }, new Date("2026-12-26T00:00:00Z"));
const U = businessUnderstanding(GOALS.northwind.brain);

Deno.test("development set: precision and recall stay at the measured level, far above the word rule", () => {
  const r = score(devPairs());
  assert(r.contract.precision! >= 94 && r.contract.recall! === 100, JSON.stringify(r));
  assert(r.word_rule.precision! < 30, "the retired rule, for comparison");
  // Known: a university's degree "in manufacturing" reads as manufacturing.
  assertEquals(r.errors, ["d16/northwind: expected no, got served"]);
});

Deno.test("a match needs the market AND a trigger; shared common words or a place alone never do", () => {
  const g = goal(GOALS.northwind.text);
  assertEquals(g.triggers, [], "\"Acquire customers\" is not an acquisition event");
  const m = (industry: string | null, location: string | null, triggers: Array<"expansion" | "layoffs"> = ["expansion"]) => matchGoal(g, { ref: "x", industry, location, triggers }, U).level;
  assertEquals(m("Machinery Manufacturing", "Dayton, Ohio"), "served");
  assertEquals(m("Machinery Manufacturing", "Dayton, Ohio", []), "market");
  assertEquals(m("Machinery Manufacturing", "Dayton, Ohio", ["layoffs"]), "market", "an event the Brain does not call a trigger");
  assertEquals(m("Machinery Manufacturing", null), "unproven");
  assertEquals(m(null, "United States"), "unproven", "a place alone is not a market");
  assertEquals(m("Hospitals and Health Care", "Dayton, Ohio"), "no");
  assertEquals(m("Machinery Manufacturing", "Munich, Germany"), "no");
});

Deno.test("each kind of goal is about its own kind of subject", () => {
  const s = { ref: "x", industry: "Manufacturing", location: "Ohio", triggers: ["funding" as const] };
  const watch = goal(GOALS.monitor.text);
  assertEquals(matchGoal(watch, s, U).level, "no");
  assertEquals(matchGoal(watch, { ...s, kind: "competitor" }, U).level, "served");
  assertEquals(matchGoal(goal(GOALS.northwind.text), { ...s, kind: "competitor" }, U).level, "no");
  assertEquals(matchGoal(goal("Publish 3 educational LinkedIn posts per week about workflow automation"), s, U).level, "no");
  assertEquals(matchGoal(goal("Reduce churn"), s, U).level, "no", "an unread goal borrows no market");
});

Deno.test("industries and places are read by whole word, and a vendor is not its customers", () => {
  for (const [t, f] of [["Facilities maintenance", ["field_services"]], ["HVAC technicians", ["field_services"]], ["Hospitality", ["hospitality"]], ["Construction scheduling software", ["software"]],
    ["Wholesale distributor", ["retail", "distribution"]], ["Opens a distribution center", []], ["Truck Transportation", ["logistics"]], ["Boiler and foil supply", []]] as const) assertEquals(industryFamilies(t), [...f], t);
  for (const [t, p] of [["opens a site, in 2027", []], ["join us", []], ["Latin America", ["latam"]], ["US expansion", ["united states"]], ["Columbus, OH", ["ohio"]], ["JACKSON, Miss**", ["mississippi"]], ["columbus, oh", ["ohio"]]] as const) assertEquals(placesIn(t), [...p], t);
  assertEquals(triggerTypesIn("Leadership changes"), ["leadership_change"]);
});

Deno.test("an approved preference about ANY industry family applies to a company in it", () => {
  for (const { family, tokens } of INDUSTRY_FAMILIES) {
    const learned = [{ memory_id: "m", feature: "industry_family", key: family, direction: "deprioritize" as const, label: family }];
    const r = commercialRelevance({ ref: "x", industry: tokens[0] }, { goals: [], understanding: U, learned });
    assertEquals(r.learned_applied?.length, 1, family);
  }
});
