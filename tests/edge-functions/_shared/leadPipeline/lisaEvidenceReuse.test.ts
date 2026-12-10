// LISA V2.2 → ATLAS's REAL verification planner (verify_plan / verify_run, verifyWorld.ts: the real
// service, record normaliser, identity gate, shared engine, signer and ledger; only Apify and the model
// are fakes). LISA's grounded facts must SUPPRESS paid research they already answer, and everything they
// do not establish must stay an explicit research gap.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleVerifyRequest } from "../../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { lisaEvidence, sizeBand, type LisaHeldForLead } from "../../../../supabase/functions/_shared/leadPipeline/lisaHeldEvidence.ts";
import { factsView, qualifyWith, verdictOf, type VerifyLead } from "../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { authorityForEvidence } from "../../../../supabase/functions/_shared/evidenceAuthority.ts";
import { HELD_FACTS_VERSION, type HeldFact } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import { CRITERIA, PLAN, planReq, runReq, world, type PlanCompany, type Res, type RunCompany } from "../../../fixtures/verifyWorld.ts";

const URL = "https://kettle.example/news/new-plant";
const fact = (value: string | number, o: Partial<HeldFact> = {}): HeldFact => ({
  value, unit: null, scope: "company", qualifier: "exact", precision: null, excerpt: `Kettle Valve Works … ${value} …`, source_url: URL, ...o,
});
function held(facts: Record<string, HeldFact>, o: { read_at?: string; contradicted?: boolean } = {}): LisaHeldForLead {
  return { signal_id: "sig-kettle", contradicted: o.contradicted ?? false,
    held: { version: HELD_FACTS_VERSION, read_at: o.read_at ?? "2026-12-01T09:00:00Z", source_url: URL, source_class: "company_own",
      facts: { company_name: fact("Kettle Valve Works"), company_domain: fact("kettle.example"), ...facts }, assessment: null } };
}
const KETTLE = "Kettle Valve Works";
function withLisa(lisa: LisaHeldForLead, opts: { criteria?: unknown[] } = {}) {
  const w = world(opts);
  for (const r of w.rows) if (r.name === KETTLE) (r as { lisa?: LisaHeldForLead }).lisa = lisa;
  return w;
}
const plan = async (w: ReturnType<typeof world>) => {
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals(p.status, 200, JSON.stringify(p.body));
  const by = Object.fromEntries(p.body.verification.companies.map((c: PlanCompany) => [String(c.name), c])) as Record<string, PlanCompany>;
  return { p, by };
};
const boughtRecordFor = (w: ReturnType<typeof world>, slug: string) =>
  w.ap.calls.some((c) => c.actor === "apify_linkedin_company_details" && c.urls.some((u) => u.endsWith(`/${slug}`)));

Deno.test("reuse 1 · a hard mismatch LISA already proves (≈88,000 employees worldwide vs 10–200): NOTHING is bought for that company", async () => {
  const w = withLisa(held({ employee_count: fact(88_000, { scope: "global", qualifier: "approximate" }) }));
  const { p, by } = await plan(w);
  assertEquals(by[KETTLE].record, "not_needed");
  assertEquals(by[KETTLE].website, "not_needed");
  assertStringIncludes(by[KETTLE].reused.join(" "), "hard mismatch");
  assertEquals(p.body.verification.estimate.records, 3, "baseline buys 4 records; Kettle's is suppressed");
  assertEquals(p.body.verification.estimate.websites, 3);
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals(r.status, 200, JSON.stringify(r.body));
  const k = (r.body.results.rejected as RunCompany[]).find((x) => x.name === KETTLE)!;
  assertEquals(k.verdict, "rejected");
  assertFalse(boughtRecordFor(w, "kettle"), "no paid record for Kettle");
  assertFalse(w.modelCalls.includes("kettle.example"), "no paid website reading for Kettle");
  assertStringIncludes(JSON.stringify(k.steps), "answered by LISA grounded facts");
});

Deno.test("reuse 2 · LISA settles every record dimension (size criterion): the company record is NOT bought, the verdict rests on the quoted fact", async () => {
  const criteria = CRITERIA.filter((c) => c.dimension === "company_size");
  const w = withLisa(held({ employee_count: fact(85), industry: fact("Industrial Machinery Manufacturing") }), { criteria });
  const { p, by } = await plan(w);
  assertEquals(by[KETTLE].record, "not_needed");
  assertStringIncludes(by[KETTLE].reused.join(" "), "covers every record dimension");
  assertEquals(by["Harbor Kids"].record, "buy", "companies LISA did not read are researched as before");
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  const all = [...r.body.results.qualified, ...r.body.results.pending, ...r.body.results.rejected] as RunCompany[];
  const k = all.find((x) => x.name === KETTLE)!;
  assertEquals(k.verdict, "qualified", JSON.stringify(k.checks));
  assertStringIncludes(JSON.stringify(k.checks), "85-85 is within 10-200");
  assertEquals(k.facts.company_size.status, "verified");
  assertStringIncludes(String(k.facts.company_size.source), "lisa_source_read");
  assertFalse(boughtRecordFor(w, "kettle"));
  assert(boughtRecordFor(w, "harbor"));
});

Deno.test("reuse 3 · what LISA does NOT establish stays an explicit research gap and is bought as before", async (t) => {
  const cases: Array<[string, LisaHeldForLead, string]> = [
    ["stale (read > 180 days ago)", held({ employee_count: fact(85) }, { read_at: "2026-03-01T00:00:00Z" }), "more than 180 days ago"],
    ["contradictory sources", held({ employee_count: fact(85) }, { contradicted: true }), "contradict"],
    ["partial scope (a site's headcount)", held({ employee_count: fact(30, { scope: "site" }) }), "not the whole company"],
    ["planned / forecast number", held({ employee_count: fact(120, { qualifier: "planned" }) }), "not a current company size"],
  ];
  for (const [name, lisa, reason] of cases) {
    await t.step(name, async () => {
      const w = withLisa(lisa);
      const { by } = await plan(w);
      assertEquals(by[KETTLE].record, "buy", "not answered by LISA → researched");
      assertStringIncludes(JSON.stringify(by[KETTLE].gaps), reason);
    });
  }
  await t.step("unresolved / other company's identity: facts not reused", async () => {
    const other = held({ employee_count: fact(88_000, { scope: "global" }) });
    other.held.facts.company_domain = fact("bayer.com");
    const w = withLisa(other);
    const { by } = await plan(w);
    assertEquals(by[KETTLE].record, "buy");
    assertStringIncludes(JSON.stringify(by[KETTLE].gaps), "not kettle.example");
  });
  await t.step("headquarters is never taken from LISA (a facility's location is not the HQ)", async () => {
    const w = withLisa(held({ employee_count: fact(85), industry: fact("Industrial Machinery Manufacturing"), facility_country: fact("United States") }));
    const { by } = await plan(w);
    assertEquals(by[KETTLE].record, "buy", "the geography criterion still needs the company record");
    assertStringIncludes(by[KETTLE].reused.join(" "), "LISA grounded facts");
  });
});

Deno.test("reuse 2b · a fact LISA states but the engine cannot decide on is NOT treated as covered: the record is still bought", async () => {
  // The shared engine ranks a provider field above a model extraction for a single-valued dimension, so
  // the lead's provider label "Manufacturing" (plausible) stays current and the industry check stays unknown.
  const criteria = CRITERIA.filter((c) => c.dimension === "company_size" || c.dimension === "industry");
  const w = withLisa(held({ employee_count: fact(85), industry: fact("Industrial Machinery Manufacturing") }), { criteria });
  const { by } = await plan(w);
  assertEquals(by[KETTLE].record, "buy");
  assertStringIncludes(by[KETTLE].reused.join(" "), "LISA grounded facts", "the size fact is still reused as evidence");
  assert(by[KETTLE].gaps.some((g) => g.dimension === "industry"));
  assertFalse(by[KETTLE].gaps.some((g) => g.dimension === "company_size"), "size is no longer a gap");
});

Deno.test("reuse 4 · the authority rule admits ONLY grounded, company-scope, identity-matched LISA facts", () => {
  const base = { claim: "company_size" as const, source: "lisa_source_read", field: "grounded_company_statement" as const, observed_at: "2026-12-01T00:00:00Z", now: new Date("2026-12-05T00:00:00Z") };
  assertEquals(authorityForEvidence({ ...base, quality: { lisa_company_grounded: true, verify_identity_matched: true } }).authority, "proven");
  assertEquals(authorityForEvidence({ ...base, quality: { lisa_company_grounded: true } }).authority, "plausible");
  assertEquals(authorityForEvidence({ ...base, quality: {} }).authority, "plausible");
  assertEquals(authorityForEvidence({ ...base, claim: "business_model", quality: { lisa_company_grounded: true, verify_identity_matched: true } }).authority, "insufficient");
  assertEquals(authorityForEvidence({ ...base, source: "firecrawl", quality: { lisa_company_grounded: true, verify_identity_matched: true } }).authority, "plausible");
  assertEquals(sizeBand(fact(88_000, { qualifier: "approximate" })), { min: 79_200, max: 96_800 });
  assertEquals(sizeBand(fact(1_000_000, { qualifier: "less_than" })), { min: 1, max: 999_999 });
  assertEquals(sizeBand(fact(500, { qualifier: "at_least" })), { min: 500, max: null });
  assertEquals(sizeBand(fact(120, { qualifier: "planned" })), null);
  const e = lisaEvidence({ leadId: "l", name: KETTLE, domain: "kettle.example" }, held({ employee_count: fact(85) }), new Date("2026-12-05T00:00:00Z"));
  const size = e.items.find((i) => i.dimension === "company_size_band")!;
  assertEquals(size.source.excerpt, "Kettle Valve Works … 85 …", "the verbatim passage travels with the evidence");
  assertEquals(size.source.url, URL);
  assertEquals(size.status, "proven");
});

Deno.test("reuse 5 · one criterion LISA satisfies never verifies the whole ICP: LISA evidence alone leaves the company PENDING", async () => {
  // Full ICP (geography + industry + size + exclusions). LISA proves the size (85, company-wide) and
  // states an industry. The planner still buys the record (geography stays a gap)…
  const lisa = held({ employee_count: fact(85), industry: fact("Industrial Machinery Manufacturing") });
  const w = withLisa(lisa);
  const { by } = await plan(w);
  assertEquals(by[KETTLE].record, "buy", "LISA covers only part of the record dimensions");
  assert(by[KETTLE].gaps.some((g) => g.dimension === "geography"), "geography stays an explicit gap");
  assertFalse(by[KETTLE].gaps.some((g) => g.dimension === "company_size"), "the size LISA proved is not a gap");
  // …and the verdict on LISA's evidence ALONE (no record, no website) is pending, never qualified.
  const now = new Date("2026-12-05T00:00:00Z");
  const lead = { ...(w.rows.find((r) => r.name === KETTLE)! as unknown as VerifyLead), lisa };
  const items = lisaEvidence({ leadId: lead.leadId, name: KETTLE, domain: lead.domain }, lisa, now).items;
  const q = qualifyWith(lead, CRITERIA as never, null, null, now, items);
  assertEquals(verdictOf(q.eligibility), "pending", JSON.stringify(q.checks.map((c) => [c.dimension, c.result])));
  assertEquals(q.checks.find((c) => c.dimension === "company_size")?.result, "pass", "the satisfied criterion is decided");
  assertEquals(q.checks.find((c) => c.dimension === "geography")?.result, "unknown", "geography is not decided by LISA");
  const facts = factsView(lead, CRITERIA as never, null, null, now, items);
  assertEquals(facts.company_size.status, "verified");
  assert(facts.headquarters.status !== "verified", "a facility location is never the verified headquarters");
});
