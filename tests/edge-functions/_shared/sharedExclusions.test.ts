// ONE RULE FOR WHAT THE COMPANY BRAIN EXCLUDES (owner, 2026-12-27): established → excluded, only possible → pending.
// ORION's half of the table; ATLAS answers the same table in leadPipeline/sharedExclusionsAtlas.test.ts.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { screenExclusions } from "../../../supabase/functions/_shared/atlasExclusionScreen.ts";
import { atlasView, brainExclusionFor, placeOf } from "../../../supabase/functions/_shared/companyBrainAgentViews.ts";
import { brainDb, CASES, decision, NOW, PROFILE, WS } from "../../fixtures/exclusionCases.ts";
import { loadCompanyExclusions } from "../../../supabase/functions/_shared/companyExclusions.ts";
import { orionBrain, orionRows, outcomeOf } from "../../fixtures/exclusionOrion.ts";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_");
for (const c of CASES) {
  Deno.test(`ORION: ${c.what} → ${c.before}, then ${c.after}`, async () => {
    const db = brainDb(c.rules);
    const [before] = await orionRows(db, [c.company]);
    assertEquals(outcomeOf(before), c.before, JSON.stringify(before));
    // ATLAS has read the record: its verdict and checks, as it stores them.
    const checks = c.rules.filter(([t]) => t === "industry" || t === "keyword")
      .map(([, v]) => ({ criterion_id: `memory:exclusion:industry:${slug(v)}`, dimension: "exclusion", result: c.after === "excluded" ? "fail" : "pass", reason: "r" }));
    const own = checks.some((x) => x.result === "fail");
    const [after] = await orionRows(db, [{ ...c.company, atlas: { verdict: own ? "rejected" : "qualified", checks, hq: c.record.hq } }]);
    assertEquals(outcomeOf(after), c.after, JSON.stringify(after));
  });
}

Deno.test("the ATLAS chat check gives the same three answers, and never calls a place checked without a headquarters", async () => {
  for (const c of CASES) {
    const refs = atlasView(await orionBrain(brainDb(c.rules))).exclusion_refs;
    const s = screenExclusions({ exclusions: refs, rejectedAccountRefs: [], company: { ...c.company, account_id: null }, industryEvidence: [c.company.label] });
    if (c.before === "excluded") assertEquals(s.status, "rejected", c.what);
    else assertFalse(s.status === "rejected", `${c.what}: ${s.evidence}`);
    if (c.rules.some(([t]) => t === "geography")) assertEquals(s.status, "needs_verification", c.what);
  }
});

Deno.test("a stale verification proves no place: the stored one is a claim again", () => {
  const facts = { headquarters: { value: "Berlin, Germany", status: "verified" } };
  const d2 = { location: "Munich, Germany", verification_facts: facts };
  assertEquals(placeOf({ atlas: { verdict: "pending", stale: false }, d2 }), { location: "Berlin, Germany", location_verified: true });
  assertEquals(placeOf({ atlas: { verdict: "pending", stale: true }, d2 }), { location: "Munich, Germany", location_verified: false });
  assertEquals(placeOf({ atlas: null, d2: { ...d2, verification_facts: JSON.stringify(facts) } }).location_verified, false);
});

Deno.test("what to do about a possible match depends on who can settle it", async () => {
  const [name] = await orionRows(brainDb([["company", "Harbor Freight Tools"]]), [{ ...CASES[0].company, name: "Harbor Freight Tools Inc" }]);
  assertEquals(name.possible_exclusion, "company Harbor Freight Tools");
  const [place] = await orionRows(brainDb([["geography", "Germany"]]), [{ ...CASES[0].company, place: "Berlin, Germany" }]);
  assertEquals(place.possible_exclusion, "geography Germany");
  const { settleText } = await import("../../../supabase/functions/_shared/orionRankedList.ts");
  assertStringIncludes(settleText(name.possible_exclusion!), "website");
  assertStringIncludes(settleText(place.possible_exclusion!), "ATLAS");
});

const QUALIFIED = { verdict: "qualified" as const, checks: [], hq: "Austin, Texas, United States" };
Deno.test("people: the latest decision stands, and a Good fit never lifts a mandatory exclusion", async () => {
  const k = { ...CASES[0].company, atlas: QUALIFIED }, d = k.domain;
  const ask = async (rules: [string, string][], decisions: ReturnType<typeof decision>[]) => outcomeOf((await orionRows(brainDb(rules, { decisions }), [k]))[0]);
  assertEquals(await ask([], []), "allowed");
  assertEquals(await ask([], [decision(d, "accepted", 10), decision(d, "rejected", 11)]), "excluded");
  assertEquals(await ask([], [decision(d, "rejected", 11), decision(d, "accepted", 12)]), "allowed");
  assertEquals(await ask([["company", d]], [decision(d, "accepted", 12)]), "excluded");
});

Deno.test("a preferred industry moves no company past a mandatory exclusion", async () => {
  // Both are qualified; the excluded one is the only one in a target industry.
  const rows = await orionRows(brainDb([["company", "harborfreight.example"]]), [
    { ...CASES[0].company, atlas: QUALIFIED }, { name: "Plain Paper Co", domain: "plainpaper.example", label: "Paper", place: "Austin", atlas: QUALIFIED }]);
  assertEquals(rows.map((r) => [r.name, outcomeOf(r)]), [["Plain Paper Co", "allowed"], ["Harbor Freight Tools", "excluded"]]);
});

Deno.test("profile rules count like approved memory, and rules that cannot be read are not 'no rules'", async () => {
  const profile = { ...PROFILE, target_customer: { ...PROFILE.target_customer, disqualifiers: { ...PROFILE.target_customer.disqualifiers, domains: ["harborfreight.example"] } } };
  const x = await loadCompanyExclusions(brainDb([], { profile }), WS, NOW);
  assertEquals([x.readable, x.of({ name: "Any", domain: "harborfreight.example" })?.basis], [true, "stated"]);
  for (const failing of [["company_brain"], ["company_brain_memory"]]) {
    assertEquals((await loadCompanyExclusions(brainDb([["industry", "Crypto"]], { failing }), WS, NOW)).readable, false, failing[0]);
  }
  const y = await loadCompanyExclusions(brainDb([["geography", "Germany"]]), WS, NOW);
  assertEquals(y.places, ["Germany"]);
  // A place is matched as a place only, never as a word in the company's name.
  assertEquals(y.of({ name: "Germany Street Bakery", domain: null }), null);
});

Deno.test("an established match outranks a possible one", async () => {
  const brain = await orionBrain(brainDb([["company", "Harbor Freight Tools"], ["company", "harborfreight.example"]]));
  assert(brainExclusionFor(brain, { name: "Harbor Freight Tools Inc", domain: "harborfreight.example" })?.basis === "stated");
});
