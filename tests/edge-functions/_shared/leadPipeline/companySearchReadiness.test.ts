// COMPANY-FIRST SEARCH, READY BUT OFF (readiness assessment, 2026-12-26). The real planner, no provider.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { companySearchPlan } from "../../../../scripts/dev/quality-benchmark/atlas.ts";
import { scoreVolume, share } from "../../../../scripts/dev/quality-benchmark/volume.ts";
import { matchBusinessModel } from "../../../../supabase/functions/_shared/businessModelMatch.ts";
import { industryIdsForVertical } from "../../../../supabase/functions/_shared/icpDiscoveryConstraints.ts";
import { linkedinIndustryLabel } from "../../../../supabase/functions/_shared/linkedinIndustryTaxonomy.ts";
import { readPipelineFlags } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";

const step = (p: ReturnType<typeof companySearchPlan>, id: string) => p.steps.find((s) => s.capability === id);

Deno.test("company search · off unless the owner's switch is on", () => {
  assertEquals(readPipelineFlags(() => undefined).companySearch, false);
});

Deno.test("company search · the exact input for ten US manufacturers of 11-200 people", () => {
  const p = companySearchPlan("Manufacturing", 10, 0.25, 11);
  assertEquals(p.status, "ready");
  assertEquals(step(p, "apify.linkedin_company_search")!.input as unknown, { scraperMode: "short", maxItems: 20, locations: ["United States"], industryIds: ["25"], companySize: ["11-50", "51-200"] });
  assertEquals(p.steps.map((s) => s.capability), ["apify.linkedin_company_search", "apify.linkedin_company_record"], "no contact is bought");
});

Deno.test("company search · asking from 10 also buys the 1-10 band; from 11 does not", () => {
  const bands = (min: number) => (step(companySearchPlan("Manufacturing", 10, 0.25, min), "apify.linkedin_company_search")!.input as { companySize: string[] }).companySize;
  assertEquals(bands(10), ["1-10", "11-50", "51-200"]);
  assertEquals(bands(11), ["11-50", "51-200"]);
});

Deno.test("company search · the priced worst case never exceeds the approved cap, whatever is asked", () => {
  for (const n of [3, 5, 10, 20, 40, 100]) for (const cap of [0.05, 0.15, 0.25]) {
    const p = companySearchPlan("Manufacturing", n, cap);
    assert(p.estimate.apifyUsd <= cap + 1e-9, `${n} at $${cap}: $${p.estimate.apifyUsd}`);
  }
  assertEquals(companySearchPlan("Manufacturing", 10).estimate.apifyUsd, 0.12105);
});

Deno.test("company search · all four Brain sectors have reviewed codes; anything else is refused, never searched wider", () => {
  const ids = (v: string) => (step(companySearchPlan(v), "apify.linkedin_company_search")?.input as { industryIds?: string[] } | undefined)?.industryIds;
  assertEquals(ids("Manufacturing"), ["25"]);
  assertEquals(ids("Distribution"), ["133", "1187", "49", "1178"]);
  assertEquals(ids("Field Services"), ["122", "2247", "453"]);
  assertEquals(ids("Contracting"), ["48", "413", "435", "453"]);
  for (const v of ["Film distribution", "Government contractors", "Craft brewing"]) {
    const p = companySearchPlan(v);
    assertEquals([v, p.status, p.estimate.apifyUsd], [v, "blocked", 0]);
  }
});

Deno.test("industry codes · a phrase that sells TO a sector never searches the sector", () => {
  const labels = (v: string) => industryIdsForVertical(v).map(linkedinIndustryLabel);
  for (const v of ["software for manufacturers", "manufacturing software", "field service software"]) assertEquals([v, labels(v)], [v, ["Software Development", "Technology, Information and Internet"]]);
  for (const v of ["manufacturing consultants", "oil field services", "contract lawyers", "IT contractors"]) assertEquals([v, labels(v)], [v, []]);
  assertEquals(labels("contract manufacturing"), ["Manufacturing"]);
});

Deno.test("industry label · LinkedIn files car dealers under manufacturing, so the label alone is not proof", () => {
  // Recorded: several dealerships declare "Motor Vehicle Manufacturing", which passes today's word match.
  assertEquals(matchBusinessModel("Manufacturing", "Motor Vehicle Manufacturing"), "pass");
});

Deno.test("volume benchmark · duplicates and wrong companies never count; uncertain money does", () => {
  const r = scoreVolume({
    signals: [
      { id: "a", trigger: "expansion", useful: true, right_company: true, duplicate_of: null, website: "a.example" }, { id: "b", trigger: "expansion", useful: true, right_company: true, duplicate_of: "a", website: null },
      { id: "c", trigger: "hiring", useful: true, right_company: false, duplicate_of: null, website: null }, { id: "d", trigger: "hiring", useful: null, right_company: null, duplicate_of: null, website: null }],
    leads: [{ id: "1", verdict: "qualified", fits: true, duplicate_of: null }, { id: "2", verdict: "qualified", fits: false, duplicate_of: null }, { id: "3", verdict: "rejected", fits: true, duplicate_of: null }, { id: "4", verdict: "unfinished", fits: null, duplicate_of: null }],
    runs: [{ id: "r1", kind: "signals", status: "completed", settled_usd: 0.04, uncertain_usd: 0.01, repeat_purchases: 0 }, { id: "r2", kind: "leads", status: "failed", settled_usd: 0.1, uncertain_usd: 0, repeat_purchases: 1 }],
  });
  assertEquals([r.signals.useful.k, r.signals.useful.n, r.signals.usd_per_useful, r.signals.unlabelled], [1, 3, 0.05, 1]);
  assertEquals([r.leads.qualified_correct.pct, r.leads.fitting_companies_qualified.pct, r.leads.fitting_companies_rejected, r.leads.finished.k], [50, 50, 1, 3]);
  assertEquals([r.leads.usd_per_correctly_qualified, r.leads.runs_completed.k, r.repeat_purchases], [0.1, 0, 1]);
  assertEquals(share(0, 0).pct, null);
});
