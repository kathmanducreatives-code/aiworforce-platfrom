// ATLAS → PRODUCT INTELLIGENCE HAND-OFF (atlas-product-handoff-v1) and ATLAS ⇄ LISA, offline, on
// payloads built from REAL handler runs over SYNTHETIC data (named-company and broad discovery).
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessCompany } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { resolveStrengths } from "../../../supabase/functions/_shared/commercial/criteriaStrength.ts";
import { assessmentInputFromDiscovery, criteriaFromContract, type ContractRequirementIn, type SavedDiscoveryRow } from "../../../supabase/functions/_shared/commercial/discoveryBridge.ts";
import { opportunityScore } from "../../../supabase/functions/_shared/commercial/opportunityScore.ts";
import { ATLAS_HANDOFF_VERSION, buildCompanyHandoff, lisaResearchRequest, nextResearch, ORION_VERDICT } from "../../../supabase/functions/_shared/commercial/atlasHandoff.ts";
import { handleStrategyRequest } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { AMERICANMAID } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import { universe } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { americanMaidRow, AM_ID, approveAndRun, NOW, plan, PROFILE, req, world } from "./discoveryWorld.ts";
import { broadPlan, broadRun, broadWorld } from "./broadWorld.ts";

async function amHandoff() {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const pr = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  const reqs = (pr.body as { interpretation: { missionContract: { contract: { requirements: ContractRequirementIn[] } } } }).interpretation.missionContract.contract.requirements;
  await approveAndRun(w, await plan(w));
  const row = w.written[0] as unknown as SavedDiscoveryRow;
  const criteria = resolveStrengths(criteriaFromContract(reqs), PROFILE);
  const b = assessmentInputFromDiscovery({ row, signal: americanMaidRow() as never, account_id: "acct-am", criteria, buyer_personas: ["COO"] });
  const a = assessCompany(b.input);
  return buildCompanyHandoff({ row: row as never, account_id: "acct-am", signal: americanMaidRow() as never, assessment: a, score: opportunityScore(a, { now: NOW(), synthetic: b.synthetic }), buyer_personas: ["COO"] });
}
async function broadHandoffs() {
  const u = universe(100);
  const w = broadWorld({ universe: u });
  const p = await broadPlan(w, { allow_review_only: true });
  const reqs = (p.body as unknown as { interpretation: { missionContract: { contract: { requirements: ContractRequirementIn[] } } } }).interpretation.missionContract.contract.requirements;
  await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true });
  const criteria = resolveStrengths(criteriaFromContract(reqs), PROFILE);
  return { u, hs: (w.written as unknown as SavedDiscoveryRow[]).map((row, i) => {
    const b = assessmentInputFromDiscovery({ row, signal: null, account_id: `acct-${i}`, criteria, buyer_personas: [] });
    const a = assessCompany(b.input);
    return buildCompanyHandoff({ row: row as never, account_id: `acct-${i}`, signal: null, assessment: a, score: opportunityScore(a, { now: NOW(), synthetic: b.synthetic }), buyer_personas: [] });
  }) };
}

Deno.test("HC1 · LISA → ATLAS → product: the AmericanMaid payload is versioned, synthetic, and says how each field is known", async () => {
  const h = await amHandoff();
  assertEquals([h.version, h.synthetic, h.confidence], [ATLAS_HANDOFF_VERSION, true, "low"]);
  assertEquals([h.identity.name.status, h.identity.linkedin_url.status, h.identity.domain.status], ["proven", "proven", "inferred"]);
  assertEquals([h.firmographics.size_band.value, h.firmographics.size_band.status], ["51-200", "proven"]);
  assertEquals(h.firmographics.headquarters.status, "proven");
  assertEquals(h.firmographics.industry.status, "provider_reported");
  assertEquals([h.eligibility.status, h.eligibility.orion_verdict], ["eligible", "qualified"]);
  assertEquals([h.signal?.id, h.signal?.verification, h.signal?.event_date.value, h.signal?.event_date.status], [AM_ID, "single_source", "2026-11-10", "source_stated"]);
  assertEquals(h.next.department, null, "synthetic data is never sent anywhere");
  assert(h.missing.includes("decision-maker") && h.missing.includes("product fit"));
});

Deno.test("HC2 · the same payload treated as real (synthetic off) asks LISA to corroborate the single-source trigger — matching ORION's next step", async () => {
  const h = await amHandoff();
  const n = nextResearch(h.identity.name.value!, h.identity.domain.value, h.eligibility.status, { buying_trigger: { status: "unverified" }, actionable: true, eligibility: { pending_on: [] } } as never, false);
  assertEquals([n.department, n.paid, n.requires_approval], ["LISA", false, true]);
  assertStringIncludes(n.action, "corroborate");
});

Deno.test("HC3 · broad discovery payloads: pending, ORION verdict 'pending', next step is an approved ATLAS verification of the open rules; nothing marked proven that is not", async () => {
  const { hs } = await broadHandoffs();
  assert(hs.length === 75);
  for (const h of hs) {
    assertEquals([h.eligibility.status, h.eligibility.orion_verdict], ["pending", "pending"]);
    assert(h.eligibility.open.some((o) => /industry|manufacturing/i.test(o)), h.eligibility.open.join(","));
    assertEquals(h.firmographics.industry.status === "proven", false, "an industry label is never proven");
    assertEquals(h.signal, null);
    assertEquals(h.synthetic, true);
    assert(h.missing.some((m) => m.startsWith("requirement not proven")));
  }
  const real = nextResearch("X", "x.com", "pending", { eligibility: { pending_on: [{ label: "Industry" }] }, actionable: true } as never, false);
  assertEquals([real.department, real.paid, real.requires_approval], ["ATLAS", true, true]);
});

Deno.test("HC4 · unresolved stays unresolved: a company with no website has domain 'unresolved' and its key falls back to the LinkedIn page", async () => {
  const { hs } = await broadHandoffs();
  const nd = hs.find((h) => h.identity.domain.value === null)!;
  assertEquals(nd.identity.domain, { value: null, status: "unresolved", source: null, evidence_ids: [] });
  assert(nd.identity.key.startsWith("li:"));
  assert(nd.missing.includes("company domain"));
});

Deno.test("HC5 · ATLAS → LISA research requests: never for synthetic, ineligible or unidentified companies; otherwise names the company and what to look for", async () => {
  const { hs } = await broadHandoffs();
  assertFalse(lisaResearchRequest(hs[0]).ok, "synthetic");
  const real = { ...hs[0], synthetic: false };
  const r = lisaResearchRequest(real);
  assert(r.ok);
  assertEquals([r.request.kind, r.request.company.linkedin_url !== null, r.request.look_for.includes("expansion")], ["atlas_company_for_signal_research", true, true]);
  assertFalse(lisaResearchRequest({ ...real, eligibility: { ...real.eligibility, status: "ineligible" } }).ok);
  assertFalse(lisaResearchRequest({ ...real, identity: { ...real.identity, linkedin_url: { value: null, status: "unresolved", source: null, evidence_ids: [] }, domain: { value: null, status: "unresolved", source: null, evidence_ids: [] } } }).ok);
});

Deno.test("HC6 · vocabulary map ATLAS eligibility → ORION verdict is total and fixed", () => {
  assertEquals(ORION_VERDICT, { eligible: "qualified", pending: "pending", ineligible: "rejected" });
});
