// Priority 5 — OFFLINE ACCEPTANCE (2026-12-24). Synthetic, $0: no Apify, Firecrawl, LeadOcean or
// model call. Nothing here measures live intelligence accuracy.
//
// Two parts:
//  1. MULTIPLE INDUSTRIES WITHOUT CODE CHANGES (ATLAS company search). LISA's side is covered by the
//     five Brain profiles in _shared/lisa/adaptiveResearch.test.ts. Here: a required industry the
//     reviewed taxonomy does not know is refused by name, with the taxonomy's own labels suggested;
//     restating it as one of them plans a search narrowed to exactly that code. Nothing is ever
//     searched wider than the request, and no industry needs a code change to be searchable.
//  2. THE ACCEPTANCE MAP: every P5 requirement → the suite and test that proves it. Checked here, so
//     a renamed or deleted test fails this file instead of silently leaving a requirement unproven.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { contractFromProposal } from "../../../supabase/functions/_shared/missionContract/interpret.ts";
import { compileContract } from "../../../supabase/functions/_shared/missionContract/compile.ts";
import { companySearchInput, planStrategy, specFromMission, type StrategyContext } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { industryIdsForVertical, industrySuggestions } from "../../../supabase/functions/_shared/icpDiscoveryConstraints.ts";
import { LINKEDIN_INDUSTRY_BY_LABEL } from "../../../supabase/functions/_shared/linkedinIndustryTaxonomy.ts";

const US = { span: "US", place: "united states", other_place: null, scope: "headquarters", necessity: "required" };
const SIZE = { min: 10, max: 200, necessity: "required", span: "10–200 employees" };
async function spec(query: string, industry: string) {
  const { contract } = contractFromProposal(query, {
    understanding: { roles: [], role_match: "any", places: [US], industries: [{ span: industry, industry, necessity: "required" }], signals: [], signal_logic: "all", ambiguities: [], unsupported: [] },
    signal_windows: [], deliverable: { entity: "company", count: 25, count_span: "25", person_roles: [] }, company_size: SIZE, funding_stages: [], forbid_broadening: [],
  } as never);
  return specFromMission(await compileContract(contract) as never, { defaultCount: 25 });
}
const ctx: StrategyContext = {
  providers: { apify: { enabled: true, connected: true, authorized: true } },
  budget: { maxLeadoceanRecords: 0, maxApifyUsd: 0.25 }, user: { allowReviewOnly: true }, companySearch: true,
};
const searchStep = (p: ReturnType<typeof planStrategy>) => p.steps.find((s) => s.capability === "apify.linkedin_company_search");
const refusalsOf = (p: ReturnType<typeof planStrategy>) => p.candidates.flatMap((c) => c.refusals);

// Industries as a Company Brain or a person would word them, and the reviewed label each should lead to.
const INDUSTRIES = [
  { said: "dental practices", label: "Dentists" },
  { said: "credit unions", label: "Credit Intermediation" },
  { said: "logistics", label: "Transportation, Logistics, Supply Chain and Storage" },
  { said: "veterinary clinics", label: "Veterinary Services" },
  { said: "solar installers", label: "Solar Electric Power Generation" },
] as const;

for (const x of INDUSTRIES) {
  Deno.test(`P5 · industry "${x.said}": refused by name with the taxonomy's own label suggested; restated, it searches exactly that code`, async () => {
    // As worded: no reviewed code, so no search (never wider than the request) — and a way forward.
    const blocked = planStrategy(await spec(`Find 25 US ${x.said} with 10–200 employees.`, x.said), ctx);
    assertEquals(blocked.status, "blocked");
    assertFalse(searchStep(blocked), "no company search is planned for an unmapped industry");
    const refusal = refusalsOf(blocked).find((r) => r.includes(`cannot narrow by industry "${x.said}"`));
    assert(refusal, refusalsOf(blocked).join(" | "));
    assertStringIncludes(refusal!, `"${x.label}"`, "the reviewed label is suggested");
    assertStringIncludes(refusal!, "restate the industry");
    // Restated in the taxonomy's words (the person, or the Brain's target industries): same planner, same code.
    const p = planStrategy(await spec(`Find 25 US companies in ${x.label} with 10–200 employees.`, x.label), ctx);
    const step = searchStep(p);
    assert(step, `${x.label}: a company search is planned (${refusalsOf(p).join(" | ")})`);
    const input = step!.input as { industryIds?: string[]; locations?: string[]; companySize?: string[] };
    assertEquals(input.industryIds, [LINKEDIN_INDUSTRY_BY_LABEL.get(x.label.toLowerCase())!], "narrowed to exactly the restated code");
    assertEquals(input.locations?.map((l) => l.toLowerCase()), ["united states"]);
    assertEquals(input.companySize, ["1-10", "11-50", "51-200"], "the required size is carried unchanged");
  });
}

Deno.test("P5 · suggestions are never filters: an unmapped phrase still maps to nothing, and generic words suggest nothing", () => {
  for (const x of INDUSTRIES) {
    assertEquals(industryIdsForVertical(x.said), [], `${x.said} is not silently rounded to an industry`);
    assert(industrySuggestions(x.said).includes(x.label));
  }
  // Generic words never suggest: "practices" is not "Medical Practices", "services" is not every service industry.
  assertFalse(industrySuggestions("dental practices").includes("Medical Practices"));
  assertEquals(industrySuggestions("services"), []);
  assertEquals(industrySuggestions("B2B"), []);
  // A shared prefix that is not a shared stem is not a suggestion ("installers" ≠ "institutions").
  assertFalse(industrySuggestions("solar installers").some((l) => /institution/i.test(l)));
  assert(industrySuggestions("anything at all").length <= 5, "bounded");
});

Deno.test("P5 · industries the taxonomy already knows plan directly, each narrowed to its own codes only", async () => {
  for (const [said, codes] of [["manufacturing", ["25"]], ["restaurants", ["32"]], ["craft breweries", ["562"]]] as const) {
    const p = planStrategy(await spec(`Find 25 US ${said} with 10–200 employees.`, said), ctx);
    const step = searchStep(p);
    assert(step, `${said}: ${refusalsOf(p).join(" | ")}`);
    assertEquals((step!.input as { industryIds: string[] }).industryIds, [...codes]);
  }
  // The plan cost is bounded by the ceiling whatever the industry.
  const p = planStrategy(await spec("Find 25 US manufacturing with 10–200 employees.", "manufacturing"), ctx);
  assert(p.estimate.apifyUsd <= 0.25 + 1e-9);
  assertEquals(companySearchInput(await spec("Find 25 US dentists.", "Dentists"), 10).unmappedIndustries, []);
});

// ── 2. The acceptance map ───────────────────────────────────────────────────────────────────────
const ROOT = new URL("../../../", import.meta.url);
const MAP: { requirement: string; proofs: { file: string; tests: string[] }[] }[] = [
  { requirement: "Independent Apify discovery (simulated): planned, approved, ledgered, deduplicated, bounded", proofs: [
    { file: "tests/edge-functions/discovery/atlasBroadDiscovery.test.ts", tests: ["P2 · the company search is narrowed by REQUIRED filters only", "D1 · 100 rows → 90 distinct companies", "D6 · spend is the receipts", "D7 · replay", "Z · zero external provider requests"] },
    { file: "tests/edge-functions/discovery/scalableDiscovery.test.ts", tests: ["companies: the walk reaches every company once, in bounded approved pages", "cross-plan deduplication", "cancellation"] },
  ] },
  { requirement: "Independent Firecrawl signal discovery (simulated): the approved research plan is exactly what is searched; dates, sources and urgency are honest", proofs: [
    { file: "tests/edge-functions/_shared/lisa/adaptiveResearch.test.ts", tests: ["the run searches exactly the stored queries"] },
    { file: "tests/edge-functions/_shared/lisa/lisaPreBillingAcceptance.test.ts", tests: ["L2 · publication date is the ANNOUNCEMENT date", "L7 · provider rate limit / 5xx", "L8 · no unsupported urgency", "L9 · single source stays single_source"] },
    { file: "tests/edge-functions/_shared/lisa/lisaEngine.test.ts", tests: ["firecrawl adapter: reads data.web"] },
  ] },
  { requirement: "LISA → ATLAS: only a verified signal starts discovery; a confirmed mismatch or Brain exclusion refuses the hand-off", proofs: [
    { file: "tests/edge-functions/_shared/leadPipeline/lisaAtlasAcceptance.test.ts", tests: ["gate · an UNVERIFIED event cannot start discovery", "S2 · large enterprise: LISA's assessment of a confirmed mismatch", "S5 · excluded industry: a Company Brain exclusion refuses the handoff", "S8 · strong signal, poor fit"] },
    { file: "tests/edge-functions/discovery/workflowsPreBilling.test.ts", tests: ["A0 · a SYNTHETIC event LISA persisted can never start paid discovery", "A · signal-first"] },
  ] },
  { requirement: "ATLAS → LISA: research requested only for eligible, identified, real companies, priced and approval-gated", proofs: [
    { file: "tests/edge-functions/discovery/productHandoff.test.ts", tests: ["HC5 · ATLAS → LISA research requests", "HC2 · the same payload treated as real"] },
    { file: "tests/edge-functions/discovery/workflowsPreBilling.test.ts", tests: ["B · lead-first"] },
    { file: "tests/edge-functions/_shared/lisa/v22Intelligence.test.ts", tests: ["ATLAS reuses held facts and plans research only for what is missing"] },
  ] },
  { requirement: "Company Brain context and instruction precedence: the user's words win; the Brain fills only what was left open, and never widens a plan", proofs: [
    { file: "tests/edge-functions/_shared/leadPipeline/brainContext.test.ts", tests: ["brain: the user's words win", "brain: where the user left a field open, the Brain fills it", "brain: one workspace's Brain is read only for that workspace"] },
    { file: "tests/edge-functions/_shared/lisa/lisaPreBillingAcceptance.test.ts", tests: ["L6 · the plan's explicit search limit narrows the Brain-derived plan"] },
    { file: "tests/edge-functions/_shared/lisa/adaptiveResearch.test.ts", tests: ["drafted from the Company Brain, bounded and costed"] },
  ] },
  { requirement: "ORION recommendations and research planning: verified evidence only, the four questions kept apart, nothing contacts anyone", proofs: [
    { file: "tests/edge-functions/_shared/orionRecommendations.test.ts", tests: ["a rejected company is never recommendable", "next step: department, approval and spend follow the facts", "evidence integrity: synthetic and contradicted signals are never a trigger"] },
    { file: "tests/edge-functions/discovery/orionVerifiedAssessment.test.ts", tests: ["P3 · ATLAS and ORION agree", "P3 · the four questions stay apart"] },
    { file: "tests/edge-functions/discovery/workflowsPreBilling.test.ts", tests: ["C · executive"] },
  ] },
  { requirement: "Multiple industries without code changes", proofs: [
    { file: "tests/edge-functions/_shared/lisa/adaptiveResearch.test.ts", tests: ["adaptive research · ${s.key} · drafted from the Company Brain"] },
    { file: "tests/edge-functions/discovery/p5OfflineAcceptance.test.ts", tests: ["refused by name with the taxonomy's own label suggested"] },
  ] },
  { requirement: "Evidence: qualification from the company's own record and website, never a label; provenance cited; unknown stays unknown", proofs: [
    { file: "tests/edge-functions/discovery/broadQualification.test.ts", tests: ["P2 · evidence, not labels", "P2 · qualify: industry, exclusions and business model"] },
    { file: "tests/edge-functions/discovery/atlasBroadDiscovery.test.ts", tests: ["D5 · provenance and unknowns", "D4 · counts are honest"] },
  ] },
  { requirement: "Permissions: membership before any read; another workspace is never charged or read; admin-only actions", proofs: [
    { file: "tests/edge-functions/endpointSecuritySweep.test.ts", tests: ["firecrawl-scrape: another workspace cannot be charged", "firecrawl-scrape: anonymous and the anon key → 401"] },
    { file: "tests/edge-functions/discovery/atlasBroadDiscovery.test.ts", tests: ["W1 · workspace isolation"] },
    { file: "tests/edge-functions/dailyBriefOrion.test.ts", tests: ["membership is checked before any workspace data is read"] },
  ] },
  { requirement: "Budget: the $0.25 ceiling bounds every plan; spend is receipts; model calls are metered; nothing is bought twice", proofs: [
    { file: "tests/edge-functions/discovery/atlasBroadDiscovery.test.ts", tests: ["P5 · a $0.25 ceiling shrinks the plan to fit", "E6 · lost start response"] },
    { file: "tests/edge-functions/modelSpendIsWired.test.ts", tests: ["THE WIRING: every model factory in run-agent records its spend"] },
    { file: "tests/edge-functions/discovery/scalableDiscovery.test.ts", tests: ["continuation: an approval for page k is refused"] },
  ] },
];

Deno.test("P5 · acceptance map: every requirement names suites and tests that exist (renaming one fails here)", () => {
  const missing: string[] = [];
  for (const r of MAP) {
    assert(r.proofs.length > 0, r.requirement);
    for (const p of r.proofs) {
      const src = Deno.readTextFileSync(new URL(p.file, ROOT));
      for (const t of p.tests) if (!src.includes(t)) missing.push(`${p.file}: "${t}"`);
    }
  }
  assertEquals(missing, [], "every mapped proof is present");
});

Deno.test("P5 · nothing in this file reaches a provider: no fetch is made", async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls++; return Promise.reject(new Error("network refused in P5")); }) as typeof fetch;
  try {
    planStrategy(await spec("Find 25 US dental practices with 10–200 employees.", "dental practices"), ctx);
    planStrategy(await spec("Find 25 US companies in Dentists with 10–200 employees.", "Dentists"), ctx);
  } finally { globalThis.fetch = real; }
  assertEquals(calls, 0);
});
