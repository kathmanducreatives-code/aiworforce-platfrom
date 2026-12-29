// ATLAS answers the table ORION answers (sharedExclusions.test.ts): the same companies, the same stored
// exclusions, the same outcome before and after its record is read. Then ATLAS's REAL result is given to
// ORION, and an established exclusion is shown to stop spending in discovery and verification.
// Offline: Apify and the model are fakes at their boundary.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { loadCompanyExclusions } from "../../../../supabase/functions/_shared/companyExclusions.ts";
import { loadBrainPlanningContext } from "../../../../supabase/functions/_shared/leadPipeline/brainContext.ts";
import { ExclusionIndex } from "../../../../supabase/functions/_shared/leadPipeline/exclusions.ts";
import { legacyWorkspaceExclusions } from "../../../../supabase/functions/_shared/leadPipeline/workspaceExclusions.ts";
import { handleVerifyRequest } from "../../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { runVerification, type VerifyLead } from "../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { workspaceRulesFingerprint } from "../../../../supabase/functions/_shared/missionContract/brain.ts";
import { loadTeamRejections } from "../../../../supabase/functions/_shared/teamRejections.ts";
import { brainDb, CASES, decision, type ExclusionCase, NOW, type Outcome, WS } from "../../../fixtures/exclusionCases.ts";
import { orionRows, outcomeOf } from "../../../fixtures/exclusionOrion.ts";
import { CRITERIA, PLAN, planReq, runReq, world, type Res } from "../../../fixtures/verifyWorld.ts";

const page = "https://www.linkedin.com/company/harbor-freight";
const SIZE = { id: "company_size", kind: "hard", dimension: "company_size", value: { min: 10, max: 500 }, label: "size", source: "user_explicit", user_phrase: "", rationale: "", status: "ok" };
const leadOf = (c: ExclusionCase): VerifyLead => ({
  leadId: "L0", accountId: "A0", contactId: null, status: "new", planId: "p", leadType: "lead_pipeline", name: c.company.name, domain: c.company.domain, linkedinUrl: page,
  providerIndustry: c.company.label, providerEmployees: 80, providerLocation: c.company.place, leadRaw: {}, accountRaw: {},
});
async function atlas(c: ExclusionCase) {
  const db = brainDb(c.rules), rules = await loadCompanyExclusions(db, WS, NOW);
  const brain = await loadBrainPlanningContext(db, WS);
  const w = legacyWorkspaceExclusions({ criteria: [SIZE] }, brain.contractInput ?? null, { workspaceId: WS, now: NOW });
  const index = new ExclusionIndex([], () => NOW, null, rules).company({ domains: [c.company.domain], linkedinUrls: [page], providerIds: [], names: [c.company.name], place: { text: c.company.place, verified: false } });
  let bought = 0;
  const run = (buy: boolean) => runVerification({
    workspaceId: WS, planHash: "h".repeat(40), criteriaHash: "c", criteria: (w.mission as { criteria: never[] }).criteria, leads: [leadOf(c)], exclusions: rules,
    approvedSteps: [{ leadId: "L0", record: buy ? "buy" : "not_needed", website: "not_needed" }], caps: { apifyUsd: 1, modelUsd: 0 }, cache: null, ground: null, now: () => NOW,
    apify: () => { bought++; return Promise.resolve({ runId: "r", items: [{ id: "li-1", name: c.company.name, linkedinUrl: page, website: `https://${c.company.domain}`, description: null, employeeCount: 80, employeeCountRange: { start: 51, end: 200 },
      industries: [{ name: c.record.industry }], companyType: "Privately Held", locations: [{ headquarter: true, parsed: { text: c.record.hq } }] }] }); },
  });
  return { index, run, bought: () => bought };
}
const verdictOutcome = (v: string): Outcome => v === "rejected" ? "excluded" : v === "qualified" ? "allowed" : "pending";

for (const c of CASES) {
  Deno.test(`ATLAS: ${c.what} → ${c.before}, then ${c.after}; ORION agrees on ATLAS's own result`, async () => {
    const a = await atlas(c);
    // Before anything is bought: the check every purchase passes, then the verdict on what is held.
    const unread = (await a.run(false)).outcomes[0].verification;
    assertEquals(a.index.excludedByBrain ? "excluded" : verdictOutcome(unread.verdict), c.before, JSON.stringify(unread.checks));
    assertEquals(a.bought(), 0);
    const read = (await a.run(true)).outcomes[0].verification;
    assertEquals(verdictOutcome(read.verdict), c.after, JSON.stringify(read.checks));
    // The same stored rows, given to ORION.
    for (const [v, want] of [[unread, c.before], [read, c.after]] as const) {
      const [row] = await orionRows(brainDb(c.rules), [{ ...c.company, atlas: { verdict: v.verdict, checks: v.checks, hq: v.facts.headquarters.status === "verified" ? v.facts.headquarters.value : null } }]);
      assertEquals(outcomeOf(row), want, `ORION: ${JSON.stringify(row)}`);
    }
  });
}

Deno.test("a Good fit lifts a rejection in ATLAS but not a mandatory exclusion", async () => {
  const d = "harborfreight.example", ask = async (rules: [string, string][], ds: ReturnType<typeof decision>[]) => {
    const db = brainDb(rules, { decisions: ds });
    const v = new ExclusionIndex([], () => NOW, await loadTeamRejections(db, WS), await loadCompanyExclusions(db, WS, NOW)).company({ domains: [d], linkedinUrls: [], providerIds: [], names: ["Harbor Freight Tools"] });
    return [!!v.rejectedByTeam, v.excludedByBrain];
  };
  assertEquals(await ask([], [decision(d, "accepted", 10), decision(d, "rejected", 11)]), [true, null]);
  assertEquals(await ask([], [decision(d, "rejected", 11), decision(d, "accepted", 12)]), [false, null]);
  assertEquals(await ask([["company", d]], [decision(d, "accepted", 12)]), [false, `company ${d}`]);
});

Deno.test("a request for an excluded place is a question; a wider one is searched without it; the approval notices a new rule", async () => {
  const ask = async (place: string, rules: [string, string][]) => {
    const input = (await loadBrainPlanningContext(brainDb(rules), WS)).contractInput ?? null;
    const geo = { id: "g", kind: "hard", dimension: "geography", value: place, source: "user_explicit" };
    return { ...legacyWorkspaceExclusions({ criteria: [geo] }, input, { workspaceId: WS, now: NOW }), print: await workspaceRulesFingerprint(input, { workspaceId: WS, now: NOW }) };
  };
  const asked = await ask("Germany", [["geography", "Germany"]]);
  assertStringIncludes(asked.resolution.conflicts[0].question, 'excludes companies in "Germany"');
  const wide = await ask("Europe", [["geography", "Germany"]]);
  assertEquals([wide.resolution.conflicts.length, wide.added], [0, ["memory:exclusion:geography:germany"]]);
  assertFalse(wide.print === (await ask("Europe", [])).print);
});

// ── Spending: the world of the verification tests, whose companies and record are fixed ──
const ruled = (w: ReturnType<typeof world>, rules: [string, string][], failing: string[] = []) => {
  w.d.companyExclusions = () => loadCompanyExclusions(brainDb(rules, { failing }), WS, NOW);
  return w;
};
type Out = { excluded_by_brain?: { lead_id: string; rule: string }[] };
const excludedIn = (r: Res) => ((r.body as unknown as Out).excluded_by_brain ?? (r.body.verification as unknown as Out | undefined)?.excluded_by_brain)?.map((x) => x.rule);

Deno.test("verification: an excluded company is left out of every plan, even one a person selected, and nothing is bought for it", async () => {
  const w = ruled(world(), [["company", "kettle.example"]]);
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals([p.status, p.body.verification.companies.length, excludedIn(p)], [200, 4, ["company kettle.example"]]);
  assertEquals((await handleVerifyRequest(runReq(p), w.d)).status, 200);
  assertFalse(JSON.stringify([w.ap.calls, w.modelCalls]).includes("kettle"));
  assertFalse(w.writes.some((x) => x.id === w.rows[0].leadId));
  for (const sel of [{ lead_ids: [w.rows[0].leadId] }, { account_ids: [w.rows[0].accountId] }]) {
    const one = await handleVerifyRequest(planReq(sel), w.d) as Res;
    assertEquals([one.status, one.body.code, excludedIn(one)], [409, "all_excluded_by_brain", ["company kettle.example"]]);
  }
});

Deno.test("verification: excluded after the plan, or rules that cannot be read, buys nothing for it on the same approval", async () => {
  for (const sel of [{ plan_id: PLAN }, { pending_batch: { limit: 5 } }]) {
    const w = ruled(world(), []);
    const p = await handleVerifyRequest(planReq(sel), w.d) as Res;
    ruled(w, [], ["company_brain_memory"]);
    const down = await handleVerifyRequest(runReq(p), w.d) as Res;
    assertEquals([down.status, down.body.code, w.ap.calls.length], [503, "exclusions_unavailable", 0]);
    ruled(w, [["company", "Kettle Valve Works"]]);
    const r = await handleVerifyRequest(runReq(p), w.d) as Res;
    assertEquals([r.status, excludedIn(r)], [200, ["company Kettle Valve Works"]]);
    assertFalse(JSON.stringify([w.ap.calls, w.modelCalls]).includes("kettle"));
  }
  const u = ruled(world(), [], ["company_brain"]);
  assertEquals((await handleVerifyRequest(planReq({ plan_id: PLAN }), u.d) as Res).body.code, "exclusions_unavailable");
});

Deno.test("verification: a record that proves the excluded place ends it there: no website, no model, rejected", async () => {
  const place = { id: "memory:exclusion:geography:germany", kind: "hard", dimension: "exclusion", value: { field: "excluded_geographies", value: ["Germany"] }, label: "x", source: "company_brain_policy", user_phrase: "", rationale: "", status: "ok" };
  const w = ruled(world({ criteria: [...CRITERIA.slice(1), place], recordOverrides: { kettle: { locations: [{ headquarter: true, parsed: { text: "Berlin, Germany", countryFull: "Germany" } }] } } }), [["geography", "Germany"]]);
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals([p.body.verification.companies.length, excludedIn(p)], [5, undefined], "a provider's place leaves nobody out");
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  const kettle = r.body.results.rejected.find((x) => x.name === "Kettle Valve Works");
  assert(kettle, JSON.stringify(r.body.counts));
  assertStringIncludes(kettle.checks.find((x) => x.criterion_id === place.id)!.reason, "verified headquarters Berlin, Germany is in Germany");
  const pages = w.ap.calls.filter((x) => x.actor === "apify_website_content");
  assertFalse(JSON.stringify([pages, w.modelCalls]).includes("kettle"));
  // Now proven, it is left out of the next plan without buying anything.
  assertEquals(excludedIn(await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res), ["geography Germany"]);
});

Deno.test("an excluded place alone needs the company record, never the website", async () => {
  const { criteriaNeeds } = await import("../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts");
  assertEquals(criteriaNeeds([{ kind: "hard", dimension: "exclusion", value: { field: "excluded_geographies", value: ["Germany"] } } as never]).website, false);
});
