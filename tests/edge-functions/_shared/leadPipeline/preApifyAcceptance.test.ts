// PRE-APIFY HOSTED ACCEPTANCE (Brain TEST, 2026-12-25; offline, $0).
//
// The run these reproduce: ATLAS was handed ONE company by LISA (a proven website), and Auto chose a
// LeadOcean people search first. Two contacts were bought at unrelated employers that claimed the same
// website, then the Apify record read failed and was reported as `charge_uncertain` with no reason.
//   R  routing   a known company is found and proven before any contact is bought
//   C  charges   a refused start costs $0 and says why; an unknown outcome keeps its worst case
//   A  async     the LeadOcean-led path uses the asynchronous, ledgered Apify runs
import { assert, assertEquals, assertFalse, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { compileLeadMission } from "../../../../supabase/functions/_shared/leadMissionCompiler.ts";
import { memoryLedger } from "../../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { leadOceanAdapter } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import type { ActorInvoker } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import { ACTOR_BUILDS } from "../../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts";
import { ApifyRefusal, pipelineApifyInvoker, ledgeredInvoker } from "../../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { apifyHttpTransport, memoryRunLedger, RunPending } from "../../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";
import { missionOutcome } from "../../../../supabase/functions/_shared/leadPipeline/outcome.ts";
import { memoryCheckpointStore } from "../../../../supabase/functions/_shared/leadPipeline/checkpoint.ts";
import { ExclusionIndex } from "../../../../supabase/functions/_shared/leadPipeline/exclusions.ts";
import { runDiscoveryStrategy } from "../../../../supabase/functions/_shared/leadPipeline/multiProvider.ts";
import { type DiscoverySpec, planStrategy, specFromMission, type StrategyContext, type StrategyPlan } from "../../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import type { StructuredCompany } from "../../../../supabase/functions/_shared/missionContract/namedCompanies.ts";
import { fakeApify, type FakeApifyOptions } from "../../../../scripts/dev/atlas-sim/fakeApifyAsync.ts";
import { conn, loPage, loPerson, mockFetch, noSleep, type Synthetic } from "../discoveryProviders/fixtures.ts";

const NOW = new Date("2026-12-25T14:00:00Z");
const WS = "22222222-2222-4222-8222-222222222222";
const RECORD = "apify_linkedin_company_details";
const BUILDS = Object.fromEntries(Object.values(ACTOR_BUILDS).map((b) => [b.actorId, b.build]));
const CTX: StrategyContext = {
  providers: { leadocean: { enabled: true, connected: true, authorized: true, remaining: 900 }, apify: { enabled: true, connected: true, authorized: true } },
  budget: { maxLeadoceanRecords: 50, maxApifyUsd: 0.25 },
};
const BLANK = {
  requested_opportunity_count: null, requested_contact_ready_count: null, company_types: [], geographies: [], employee_range: { min: null, max: null },
  decision_maker_roles: [], hard_constraints: [], soft_preferences: [], preferred_signals: [], adjacent_signals: [], excluded_signals: [],
  allowed_broadening: { role_families: [], company_types: [], geographies: [], employee_range: { min: null, max: null } }, disallowed_broadening: [],
  required_evidence: [], required_capabilities: [], preferred_source_strategy: [], evaluation_instructions: "", founder_unlock_recommended: false,
  confidence: 0.85, unknowns: [], known_companies: [], signal_recency_days: null, required_signal_terms: [], no_broadening_requested: false,
  geography_is_hard: true, prohibitions: [], output_intent: null, strategies: [],
};
const HANDOFF: StructuredCompany = { name: "Larkspur & Larkspur", domain: "larkspur.example", linkedinUrl: null, source: "signal_handoff", ref: "s1" };

function spec(companies: StructuredCompany[] = [HANDOFF], known = ["larkspur.example"]): DiscoverySpec {
  const m = compileLeadMission({
    originalUserQuery: `Qualify ${known.join(", ")} as a customer, US-headquartered`, requestedCount: 1,
    proposal: { ...BLANK, known_companies: known, requested_opportunity_count: 1, output_intent: "companies",
      geographies: ["United States"], hard_constraints: [{ field: "geography", operator: "in", value: ["United States"], reason: "US" }] },
  }).final_mission;
  return specFromMission(m as never, { defaultCount: 1, companies });
}
const rec = (slug: string, name: string, site: string) => ({
  id: `li-${slug}`, name, linkedinUrl: `https://www.linkedin.com/company/${slug}`, website: `https://${site}`, employeeCount: 140, employeeCountRange: { start: 51, end: 200 },
  locations: [{ headquarter: true, city: "Austin", country: "US", parsed: { text: "Austin, United States", countryFull: "United States" } }], companyType: "Privately Held",
});
/** The J&J shape: two unrelated employers that both claim the known company's website. */
const WRONG: Synthetic[] = [
  { id: "1", name: "Pat One", title: "Director", company: "Gco", domain: "larkspur.example", employees: 134 },
  { id: "2", name: "Sam Two", title: "Manager", company: "Local Data Unit", domain: "larkspur.example", employees: 58 },
];
const leadocean = (people = WRONG) => {
  const f = mockFetch({ "POST /v1/search": [{ body: loPage(people.map(loPerson)) }] });
  return { adapter: leadOceanAdapter({ apiKey: "offline-test-key", fetch: f.fetch, sleep: noSleep, now: () => NOW }), calls: f.calls };
};
const base = (s: DiscoverySpec, plan: StrategyPlan) => ({
  workspaceId: WS, walkId: "w", spec: s, plan, connections: [conn("leadocean"), conn("apify")], checkpoints: memoryCheckpointStore(), existing: new ExclusionIndex([], () => NOW), now: () => NOW,
  approval: { planHash: plan.planHash, leadoceanRecords: plan.estimate.leadoceanRecords, apifyUsd: plan.estimate.apifyUsd, approvedBy: "o", approvedAt: NOW.toISOString() },
});
const lookupApify = (items: unknown[]) => {
  const inputs: Record<string, unknown>[] = [];
  const invoke: ActorInvoker = (_a, input) => {
    inputs.push(input);
    const out = Array.isArray(input.companies) ? items.filter((r) => (input.companies as string[]).includes((r as { linkedinUrl: string }).linkedinUrl)) : items;
    return Promise.resolve({ items: out, runId: `r${inputs.length}`, chargedUsd: 0.00005 + 0.004 * out.length });
  };
  return { invoke, inputs };
};

Deno.test("R1 · Auto verifies a handed-off company before any contact: lookup → record, no LeadOcean step, no LeadOcean call", async () => {
  const s = spec();
  assertEquals(s.identifiedCompanies, [{ value: "larkspur.example", name: "Larkspur & Larkspur", domain: "larkspur.example", linkedinUrl: null }]);
  const plan = planStrategy(s, CTX);
  assertEquals([plan.status, plan.strategy], ["ready", "apify_only"], plan.blockedReason ?? "");
  assertEquals(plan.steps.map((x) => x.capability), ["apify.company_lookup", "apify.linkedin_company_record"]);
  assertEquals(plan.steps[0].input, { searches: ["Larkspur & Larkspur"] });
  assertEquals(plan.estimate.leadoceanRecords, 0);
  const lo = leadocean(), ap = lookupApify([rec("larkspur", "Larkspur & Larkspur", "larkspur.example"), rec("gco", "Gco", "larkspur.example")]);
  const r = await runDiscoveryStrategy({ ...base(s, plan), leadocean: lo.adapter, apify: ap.invoke, ledger: memoryLedger() });
  assertEquals(lo.calls.length, 0, "no contact was bought");
  const all = [...r.queue, ...r.review, ...r.excluded];
  assertEquals(all.map((l) => l.company.name), ["Larkspur & Larkspur"], "an employer that only claims the website is not the company");
});

Deno.test("R1b · a record listing a page of the known website (jobs.…) is the company, kept under its known website; a lookalike is not", async () => {
  const s = spec(), plan = planStrategy(s, CTX);
  const run = (items: unknown[]) => runDiscoveryStrategy({ ...base(s, plan), leadocean: null, apify: lookupApify(items).invoke, ledger: memoryLedger() });
  const all = (r: Awaited<ReturnType<typeof run>>) => [...r.queue, ...r.review, ...r.excluded].map((l) => [l.company.linkedinUrl, l.company.domain]);
  const own = await run([rec("larkspur", "Larkspur & Larkspur", "jobs.larkspur.example")]);
  assertEquals(all(own), [["https://www.linkedin.com/company/larkspur", "larkspur.example"]]);
  assertEquals(own.queue.length + own.review.length, 1, "not excluded");
  const both = await run([rec("larkspur-jobs", "Larkspur & Larkspur", "jobs.larkspur.example"), rec("larkspur", "Larkspur & Larkspur", "larkspur.example")]);
  assertEquals(all(both).map((x) => x[0]), ["https://www.linkedin.com/company/larkspur"], "the exact website wins");
  assertEquals(all(await run([rec("fake", "Larkspur & Larkspur", "notlarkspur.example")])), []);
});

Deno.test("R2 · a record with the right name and another website is not the company: nothing admitted, and the run says why", async () => {
  const s = spec(), plan = planStrategy(s, CTX);
  const ap = lookupApify([rec("larkspur-uk", "Larkspur & Larkspur", "larkspur-uk.example")]);
  const r = await runDiscoveryStrategy({ ...base(s, plan), leadocean: null, apify: ap.invoke, ledger: memoryLedger() });
  assertEquals([...r.queue, ...r.review].length, 0);
  assertStringIncludes(JSON.stringify(r.steps), "not larkspur.example");
});

Deno.test("R3 · LeadOcean-first stays possible only as the user's explicit choice, and the plan states the risk", () => {
  const s = spec();
  const auto = planStrategy(s, CTX).candidates.find((c) => c.strategy === "leadocean_plus_apify")!;
  assertFalse(auto.feasible);
  assertStringIncludes(auto.refusals.join(" "), "must be verified before its people are bought");
  const chosen = planStrategy(s, { ...CTX, user: { strategy: "leadocean_plus_apify" } });
  assertEquals([chosen.status, chosen.strategy], ["ready", "leadocean_plus_apify"], chosen.blockedReason ?? "");
  assert(chosen.limitations.some((l) => l.detail.includes("bought before the company is verified")), JSON.stringify(chosen.limitations));
});

Deno.test("R4 · a website with no name cannot be looked up: Auto blocks and says what to add; it never searches for other companies", () => {
  const plan = planStrategy(spec([]), CTX);
  assertEquals(plan.status, "blocked");
  assertStringIncludes(JSON.stringify(plan.candidates.map((c) => c.refusals)), "add the company's name or LinkedIn page");
});

Deno.test("C1 · run-sync: a definite refusal is $0, released, and keeps Apify's reason; anything else stays uncertain", async () => {
  const call = async (status: number) => {
    const ledger = memoryLedger();
    const http = pipelineApifyInvoker({ token: "t", fetch: (() => Promise.resolve(new Response(JSON.stringify({ error: { type: "record-not-found", message: "Actor build was not found" } }), { status }))) as never });
    const inv = ledgeredInvoker(http, ledger, { workspaceId: WS, missionId: "m", maxUsd: 0.25 });
    const e = await assertRejects(() => inv(RECORD, { companies: ["https://www.linkedin.com/company/x"] }, { maxItems: 1, idempotencyKey: "k" })) as Error;
    return { e, state: [...ledger.entries.values()][0].state };
  };
  for (const st of [401, 402, 403, 404]) {
    const { e, state } = await call(st);
    assert(e instanceof ApifyRefusal, `${st}: ${e.name}`);
    assertEquals(state, "released", String(st));
    assertStringIncludes(e.message, "Actor build was not found");
  }
  for (const st of [400, 408, 429, 500, 502]) {
    const { e, state } = await call(st);
    assertFalse(e instanceof ApifyRefusal, String(st));
    assertEquals(state, "uncertain", String(st));
  }
});

/** The live run's path: the user's LeadOcean-first strategy, with asynchronous Apify runs. */
function asyncRig(o: FakeApifyOptions) {
  const s = spec(), plan = planStrategy(s, { ...CTX, user: { strategy: "leadocean_plus_apify" } });
  const api = fakeApify({ builds: BUILDS, ...o });
  const ledger = memoryLedger(), runs = memoryRunLedger(ledger), lo = leadocean();
  const go = () => runDiscoveryStrategy({ ...base(s, plan), leadocean: lo.adapter, apify: () => { throw new Error("the sync invoker must not be used"); }, ledger,
    apifyRuns: { transport: apifyHttpTransport({ token: "t", fetch: api.fetch as never }), ledger: runs, deadlineMs: 60_000, now: api.now, sleep: api.sleep } });
  return { go, api, lo, ledger };
}
const apifyEntries = (l: ReturnType<typeof memoryLedger>) => [...l.entries.entries()].filter(([k]) => !/leadocean/i.test(k)).map(([, e]) => e.state);

Deno.test("A1 · a refused start in the LeadOcean-led run: Apify $0, released, the reason on the step, one LeadOcean purchase", async () => {
  const { go, lo, ledger } = asyncRig({ startStatus: () => 404 });
  const r = await go();
  assertEquals(r.spend.apifyUsd, 0);
  assert(apifyEntries(ledger).includes("released"), JSON.stringify(apifyEntries(ledger)));
  const text = JSON.stringify([r.reason, r.steps]);
  assertStringIncludes(text, "refused the start (404)");
  assertFalse(text.includes("charge_uncertain"), text);
  assertEquals(lo.calls.length, 1);
});

Deno.test("A2 · an unknown start keeps its worst case and says so; nothing is retried", async () => {
  const { go, api, ledger } = asyncRig({ startStatus: () => 502 });
  const r = await go();
  assert(r.spend.apifyUsd > 0, "worst case counted");
  assert(apifyEntries(ledger).includes("uncertain"));
  assertStringIncludes(JSON.stringify(r.steps), "not retried");
  assertEquals(api.starts.length, 1);
});

Deno.test("A3 · an Apify run that outlives the request is pending, and the resumed run buys neither provider twice", async () => {
  const { go, api, lo } = asyncRig({ plan: () => ({ durationS: 100, items: [rec("gco", "Gco", "larkspur.example")] }) });
  await assertRejects(go, RunPending);
  const r = await go();
  assertEquals([api.purchases(), lo.calls.length], [1, 1]);
  assert(r.spend.apifyUsd > 0);
});

Deno.test("O1 · the outcome says why the company was not found, and a refused run points at its reason, not at questions nobody asked", () => {
  const base = { requested: 1, qualified: 0, pending: 0, rejected: 0 };
  const note = '"Borealis" not proven: its page has the website borealis.co.uk, not borealis.com; none was chosen';
  const none = missionOutcome({ ...base, runStatus: "completed", lookupNote: note });
  assertEquals([none.status, none.summary], ["no_results", `The company could not be confirmed: ${note}.`]);
  assertEquals(missionOutcome({ ...base, runStatus: "completed" }).summary, "No company matched the search.", "a search by criteria reads as before");
  assertStringIncludes(missionOutcome({ ...base, rejected: 1, runStatus: "completed", lookupNote: note }).summary, "ruled out by your requirements");
  assertEquals(missionOutcome({ ...base, runStatus: "blocked", reason: "refused" }).nextStep, "Resolve the reason above, then plan again.");
});
