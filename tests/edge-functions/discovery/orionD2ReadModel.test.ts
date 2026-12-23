// D2 → ORION (2026-12-23, offline, $0). A REAL D1 run (the lead-pipeline handler over the ledgered
// Apify path, synthetic companies) saves its row; ORION's retrieval reads that row's stored fields;
// the read model runs Account 2's own bridge → assessment → opportunity score on them; the cards
// show eligibility, product fit, opportunity and buyer readiness APART. No second scoring.
//
// Every company here is synthetic, and the suite asserts the synthetic flag reaches ORION's text.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { retrieveEvidence } from "../../../supabase/functions/_shared/evidence/retrieve.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { buildLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { industryRelation, orionAssessmentFor } from "../../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { assessmentText, buildRecommendations, checkRecommendationAnswer, recommendationFact, renderRecommendations } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { handleStrategyRequest } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { AMERICANMAID } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import type { CompanyRecord } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import { americanMaidRow, AM_ID, approveAndRun, NOW, plan, PROFILE, req, world, WS } from "./discoveryWorld.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown) => (v && typeof v === "object" ? v as Row : {});

/** One real D1 run on synthetic data; the saved account + lead rows and the provider calls it made. */
async function d1Run(lookup: CompanyRecord[] = [AMERICANMAID.exact]) {
  const w = world({ lookup });
  await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  const p = await plan(w);
  await approveAndRun(w, p);
  const row = w.written[0] as unknown as { account: Row; lead_candidate: Row } | undefined;
  assert(row, "the D1 run saved a row");
  return { w, row };
}

/** The saved row as PostgREST returns ORION's lead select (evidence/retrieve.ts aliases). */
function selectShape(row: { account: Row; lead_candidate: Row }, over: Row = {}): Row {
  const ap = obj(obj(row.lead_candidate.raw).agentory_pipeline);
  const acct = row.account;
  return {
    id: "lead-syn-1", account_id: "acct-syn-1", workspace_id: WS, status: row.lead_candidate.status, fit_score: row.lead_candidate.fit_score ?? null,
    reason: row.lead_candidate.reason ?? null, created_at: "2026-12-23T12:00:00Z", signal_id: row.lead_candidate.signal_id ?? null, plan_id: null,
    atlas_verdict: null, atlas_verified_at: null, atlas_verification_stale: null,
    d2_eligibility: obj(ap.statuses).qualification ?? null, d2_qualification_checks: obj(ap.qualification).checks ?? null,
    d2_verification_checks: null, d2_verification_facts: null,
    accounts: { name: acct.name, domain: acct.domain, linkedin_url: acct.linkedin_url ?? null, industry: acct.industry ?? null, employee_count: acct.employee_count ?? null },
    ...over,
  };
}
type Query = { [k: string]: unknown; then: (r: (x: unknown) => unknown) => unknown };
function fakeDb(tables: Record<string, unknown[]>) {
  const q = (rows: unknown[]): Query => {
    const b: Query = { select: () => b, eq: () => b, order: () => b, limit: () => b, in: () => b, gte: () => b,
      maybeSingle: async () => ({ data: null, error: null }), then: (r: (x: unknown) => unknown) => r({ data: rows, error: null }) };
    return b;
  };
  return { from: (t: string) => q(tables[t] ?? []) };
}
async function retrieved(leadRows: Row[], signals: Row[] = [americanMaidRow() as unknown as Row]): Promise<EvidenceItem[]> {
  const got = await retrieveEvidence(fakeDb({ lead_candidates: leadRows, signal_events: signals }), { workspaceId: WS, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW() });
  assert(got.ok);
  return got.items;
}
const PERSONAS = ["Head of Operations", "COO"];
const BRAIN = { ...PROFILE, buyer_personas: PERSONAS };

Deno.test("R1 · a real D1 hand-off row: D2 eligibility from proven record checks, opportunity scored (synthetic), product fit not assessed with its reason", async () => {
  const { row } = await d1Run();
  const items = await retrieved([selectShape(row)]);
  const lead = items.find((e) => e.source_type === "lead")!;
  assert(lead.d2, "retrieval carries the stored D2 fields");
  const sig = items.find((e) => e.source_type === "lisa_signal" && e.provenance.record_id === AM_ID) ?? null;
  assert(sig, "the hand-off signal was retrieved");
  const a = orionAssessmentFor({ lead, d2: lead.d2!, signal: sig, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() });
  assertEquals(a.eligibility.checks_from, "discovery_run");
  assertEquals(a.eligibility.status, "eligible", a.eligibility.text);
  assertStringIncludes(a.eligibility.text, "not a sales qualification");
  assert(a.opportunity.valid && a.opportunity.score != null && a.opportunity.score > 0, a.opportunity.explanation);
  assert(a.synthetic, "reserved .example domain → synthetic");
  assertStringIncludes(a.opportunity.explanation, "[SYNTHETIC TEST DATA]");
  assertEquals(a.product_fit, { status: "not_assessed", text: "not assessed — no commercial assessment has been made" });
  assertEquals(a.buyer_fit.status, "none_found");
  assertStringIncludes(a.buyer_fit.text, "Head of Operations");
  assertEquals(a.identity.status, "record_verified");
  assertFalse(/\bqualified\b/i.test(assessmentText(a).replace(/sales qualification/g, "")), assessmentText(a));
});

Deno.test("R2 · industry taxonomy: a subtype is aligned, another family deviates, an unknown label is unknown (never a rejection)", () => {
  assertEquals(industryRelation("Plastics Manufacturing", "Manufacturing").result, "pass");
  assertEquals(industryRelation("Machinery Manufacturing", "Manufacturing").result, "pass");
  assertEquals(industryRelation("Industrial Automation", "Manufacturing").result, "pass"); // same family (industrial)
  assertEquals(industryRelation("Restaurants", "Manufacturing").result, "fail");
  assertEquals(industryRelation("Widgets and Things", "Manufacturing").result, "unknown");
  assertEquals(industryRelation(null, "Manufacturing").result, "unknown");
});

Deno.test("R3 · preferred industry alignment reaches D2 as provider-reported alignment: it moves the score, never eligibility", async () => {
  const { row } = await d1Run();
  const base = selectShape(row);
  const mk = async (industry: string | null, profile: Record<string, unknown> = BRAIN) => {
    const items = await retrieved([{ ...base, accounts: { ...obj(base.accounts), industry } }]);
    const lead = items.find((e) => e.source_type === "lead")!;
    return orionAssessmentFor({ lead, d2: lead.d2!, signal: null, profile, buyerPersonas: PERSONAS, now: NOW() });
  };
  const aligned = await mk("Plastics Manufacturing"), off = await mk("Restaurants"), none = await mk(null);
  assertEquals([aligned.eligibility.status, off.eligibility.status, none.eligibility.status], ["eligible", "eligible", "eligible"]);
  // The Brain's four industries are ONE any-of preference.
  assertEquals(aligned.alignment, { aligned: 1, deviation: 0, unknown: 0 });
  // Outside Manufacturing, but the taxonomy cannot place "Field Services" / "Contracting": unknown, not a deviation.
  assertEquals(off.alignment, { aligned: 0, deviation: 0, unknown: 1 });
  const offOnly = await mk("Restaurants", { ...BRAIN, target_customer: { ...obj(BRAIN.target_customer), industries: ["Manufacturing"] } });
  assertEquals(offOnly.alignment, { aligned: 0, deviation: 1, unknown: 0 });
  assertEquals(offOnly.eligibility.status, "eligible", "a preference never rejects");
  assert((aligned.opportunity.score ?? 0) > (off.opportunity.score ?? 0), `${aligned.opportunity.score} vs ${off.opportunity.score}`);
});

Deno.test("R4 · a proven failed mandatory check makes the company not actionable: no score, never recommendable", async () => {
  const { row } = await d1Run();
  const base = selectShape(row);
  const checks = (base.d2_qualification_checks as Row[]).map((c) => c.dimension === "company_size"
    ? { ...c, result: "fail", reason: "1001-5000 outside 10-200", actor: "apify_linkedin_company_details" } : c);
  const items = await retrieved([{ ...base, d2_qualification_checks: checks }]);
  const lead = items.find((e) => e.source_type === "lead")!;
  const a = orionAssessmentFor({ lead, d2: lead.d2!, signal: null, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() });
  assertEquals([a.eligibility.status, a.actionable, a.opportunity.score, a.opportunity.tier], ["ineligible", false, null, "not_an_opportunity"]);
  const table = buildLeadTable(items, items);
  const cards = buildRecommendations({ table, sample: items, all: items, goals: [], now: NOW(), assessments: new Map([[lead.provenance.record_id, a]]) });
  assertFalse(cards[0].recommendable);
  assertStringIncludes(cards[0].not_recommended_because!, "not actionable");
  assertEquals(cards[0].next_action.department, null);
});

Deno.test("R5 · ATLAS's current verification record outranks the discovery run's checks; a stale one does not", async () => {
  const { row } = await d1Run();
  const base = selectShape(row);
  const vChecks = (base.d2_qualification_checks as Row[]).map((c) => c.dimension === "company_size" ? { ...c, result: "unknown", reason: "record had no size" } : c);
  const facts = { company_size: { value: "51-200", status: "verified", source: "apify_linkedin_company_details", observed_at: "2026-12-22T00:00:00Z" } };
  const mk = async (stale: string | null) => {
    const items = await retrieved([{ ...base, atlas_verdict: "pending", atlas_verified_at: "2026-12-22T00:00:00Z", atlas_verification_stale: stale, d2_verification_checks: vChecks, d2_verification_facts: facts }]);
    const lead = items.find((e) => e.source_type === "lead")!;
    return orionAssessmentFor({ lead, d2: lead.d2!, signal: null, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() });
  };
  const current = await mk(null), stale = await mk("true");
  assertEquals([current.eligibility.checks_from, current.eligibility.status], ["atlas_verification", "pending"]);
  assertEquals([current.size.value, current.size.status], ["51-200", "verified"]);
  assertEquals([stale.eligibility.checks_from, stale.eligibility.status], ["discovery_run", "eligible"]);
});

Deno.test("R6 · cards carry the D2 lines apart from eligibility, the synthetic tag, and a checker that refuses 'qualified' / 'strong fit'", async () => {
  const { row } = await d1Run();
  const items = await retrieved([selectShape(row)]);
  const lead = items.find((e) => e.source_type === "lead")!;
  const sig = items.find((e) => e.source_type === "lisa_signal") ?? null;
  const a = orionAssessmentFor({ lead, d2: lead.d2!, signal: sig, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() });
  const table = buildLeadTable(items, items);
  const cards = buildRecommendations({ table, sample: items, all: items, goals: [], now: NOW(), assessments: new Map([[lead.provenance.record_id, a]]) });
  assert(cards[0].synthetic);
  const fact = recommendationFact(cards).text;
  for (const s of ["Eligibility (D2): eligible", "Opportunity: ", "Product fit: not assessed", "Buyer: no decision-maker on file", "Identity: identity verified", "[SYNTHETIC TEST DATA]"]) assertStringIncludes(fact, s);
  const good = renderRecommendations(cards);
  assertEquals(checkRecommendationAnswer(good, cards).violations, []);
  const bad = `${good}\nAmericanMaid Plastics is a qualified lead and a strong fit.`;
  assert(checkRecommendationAnswer(bad, cards).violations.some((v) => v.includes("qualified or a strong fit")));
  assertEquals(checkRecommendationAnswer(`${good}\nIt is not a qualified lead yet.`, cards).violations, []);
});

Deno.test("R7 · reading D2 for ORION spends nothing: the read model and cards make no provider or model call", async () => {
  const { w, row } = await d1Run();
  const before = JSON.stringify(w.base ? [...w.base.entries.values()] : []);
  const items = await retrieved([selectShape(row)]);
  const lead = items.find((e) => e.source_type === "lead")!;
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls++; return Promise.reject(new Error("no network in ORION's read model")); }) as typeof fetch;
  try {
    const a = orionAssessmentFor({ lead, d2: lead.d2!, signal: null, profile: BRAIN, buyerPersonas: PERSONAS, now: NOW() });
    buildRecommendations({ table: buildLeadTable(items, items), sample: items, all: items, goals: [], now: NOW(), assessments: new Map([[lead.provenance.record_id, a]]) });
  } finally { globalThis.fetch = real; }
  assertEquals(calls, 0);
  assertEquals(JSON.stringify(w.base ? [...w.base.entries.values()] : []), before, "the spend ledger is untouched");
});
