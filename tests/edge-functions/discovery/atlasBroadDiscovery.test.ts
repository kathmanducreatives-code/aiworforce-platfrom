// ATLAS BROAD DISCOVERY · PRE-BILLING ACCEPTANCE (2026-12-23)
//
// "Find 100 US-based B2B manufacturing and distribution companies with 10–200 employees. Exclude
// consumer retail, recruitment agencies and cryptocurrency businesses." — through the REAL handler
// (contract mode, signed plan, approval), the async ledgered Apify path and the real HTTP transport,
// against a fake Apify serving SYNTHETIC universes of 10 / 100 / 1,000 companies.
//
// Every company is synthetic (broadDiscovery.ts). The suite checks the engine against the universe's
// ground truth and pins what it can and cannot establish today — never a live result.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessCompany } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { resolveStrengths } from "../../../supabase/functions/_shared/commercial/criteriaStrength.ts";
import { assessmentInputFromDiscovery, criteriaFromContract, type ContractRequirementIn, type SavedDiscoveryRow } from "../../../supabase/functions/_shared/commercial/discoveryBridge.ts";
import { opportunityScore, PENDING_CAP } from "../../../supabase/functions/_shared/commercial/opportunityScore.ts";
import { handleStrategyRequest } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { universe, truth, type Kind, type SyntheticCompany } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { broadPlan, broadReq, broadRun, broadWorld, SEARCH_ACTOR, RECORD_ACTOR, type BW, type BroadOptions } from "./broadWorld.ts";
import { NOW, PROFILE } from "./discoveryWorld.ts";

type Lead = { company: { name: string; domain: string | null; linkedinUrl: string | null; employeeCount: number | null; industry: string[] | null };
  statuses: { qualification: string }; qualification: { checks: { criterion_id: string; result: string; evidence: { evidence_id: string }[] }[] }; rank?: { lane: string; score: number } };
type Rejected = { linkedinUrl: string | null; reasons: string[] };
type Body = Record<string, unknown> & { queue?: Lead[]; review?: Lead[]; rejected?: Rejected[]; steps: { capability: string; status: string; reason: string | null; spend?: { apifyUsd: number } }[];
  spend: { apifyUsd: number; leadoceanRecords: number }; outcome?: { requested: number; qualified: number; needsVerification: number; rejected: number; shortfall: number; status: string; summary: string; spend: { apifyUsd: number; basis: string } } };

// NO EXTERNAL PROVIDER REQUEST, EVER: the real fetch is replaced for the whole suite.
const realFetch = globalThis.fetch;
let externalCalls = 0;
globalThis.fetch = ((..._a: unknown[]) => { externalCalls++; return Promise.reject(new Error("offline acceptance: no external request")); }) as typeof fetch;

const slug = (u: string | null | undefined) => (u ?? "").replace(/\/+$/, "").split("/").pop() ?? "";
async function runBroad(o: Partial<BroadOptions> & { n?: number } = {}, extra: Record<string, unknown> = {}) {
  const u = o.universe ?? universe(o.n ?? 100);
  const w = broadWorld({ ...o, universe: u });
  const p = await broadPlan(w, { allow_review_only: true, ...extra });
  assertEquals(p.status, 200, JSON.stringify(p.body).slice(0, 600));
  const r = await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true, ...extra });
  return { u, w, plan: p.body.plan!, token: p.body.approval_token, reqs: requirementsOf(p.body), status: r.status, body: r.body as unknown as Body };
}
const requirementsOf = (b: unknown) => ((b as { interpretation: { missionContract: { contract: { requirements: ContractRequirementIn[] } } } }).interpretation.missionContract.contract.requirements);
const leadsOf = (b: Body) => [...(b.queue ?? []), ...(b.review ?? [])];
/** Engine outcome per ground-truth kind: "pending" / "rejected" / "absent" (+ open checks). */
function byKind(u: readonly SyntheticCompany[], b: Body) {
  const kindOf = new Map(u.map((c) => [c.slug, c.kind]));
  const out: Partial<Record<Kind, Record<string, number>>> = {};
  const add = (k: Kind | undefined, s: string) => { if (!k) return; (out[k] ??= {})[s] = ((out[k]![s]) ?? 0) + 1; };
  for (const l of leadsOf(b)) add(kindOf.get(slug(l.company.linkedinUrl)), l.statuses.qualification);
  for (const r of b.rejected ?? []) add(kindOf.get(slug(r.linkedinUrl)), "rejected");
  return out;
}
const open = (l: Lead) => l.qualification.checks.filter((c) => c.result !== "pass").map((c) => c.criterion_id).sort();

// ── P · the plan ───────────────────────────────────────────────────────────────────────────

Deno.test("P1 · the ICP and every exclusion survive into the contract: US HQ, manufacturing-or-distribution, 10–200 REQUIRED; three exclusions; B2B preferred", async () => {
  const w = broadWorld({ universe: universe(10) });
  const p = await broadPlan(w, { allow_review_only: true });
  const r = requirementsOf(p.body).map((x) => [x.id, x.dimension, x.necessity]);
  assertEquals(r, [
    ["geography:united_states", "geography", "required"],
    ["industry:manufacturing", "industry", "required"],
    ["industry:industrial_distribution", "industry", "required"],
    ["business_model:b2b", "industry", "preferred"],
    ["exclusion:industry:consumer_retail", "exclusion", "required"],
    ["exclusion:industry:staffing_and_recruiting", "exclusion", "required"],
    ["exclusion:industry:cryptocurrency", "exclusion", "required"],
    ["company_size:10_200", "company_size", "required"],
  ]);
  assertEquals(w.modelCalls.length, 1, "one interpretation from the recorded reading (no paid model call)");
});

Deno.test("P2 · the company search is narrowed by REQUIRED filters only, short mode, never a name query; ≤100 rows; priced at the recorded card", async () => {
  const w = broadWorld({ universe: universe(10) });
  const plan = (await broadPlan(w, { allow_review_only: true })).body.plan!;
  assertEquals([plan.status, plan.strategy], ["ready", "apify_only"]);
  assertEquals(plan.steps.map((s) => s.capability), ["apify.linkedin_company_search", "apify.linkedin_company_record"]);
  const input = plan.steps[0].input as Record<string, unknown>;
  assertEquals(input, { scraperMode: "short", maxItems: 100, locations: ["United States"], industryIds: ["25", "1187", "49", "1178"], companySize: ["1-10", "11-50", "51-200"] });
  assertFalse("searchQuery" in input, "never a concept in the company-name index");
  // 100 × $0.002 + $0.001; records 100 × $0.004 + $0.00005 (fixture prices = recorded receipts).
  assertEquals([plan.steps[0].estimate.apifyUsd, plan.steps[1].estimate.apifyUsd, plan.estimate.apifyUsd], [0.201, 0.40005, 0.60105]);
  const lim = plan.limitations.map((l) => l.code);
  assert(lim.includes("fuzzy_source") && lim.includes("unverifiable_requirement"), lim.join(","));
});

Deno.test("P3 · without review-only the request is REFUSED: no approved tool can prove an industry or an industry exclusion", async () => {
  const w = broadWorld({ universe: universe(10) });
  const p = await broadPlan(w);
  assertEquals([p.status, p.body.code], [409, "plan_blocked"]);
  const why = JSON.stringify(p.body);
  assertStringIncludes(why, "no approved tool in this plan can establish industry");
  assertEquals(w.api.starts.length, 0);
});

Deno.test("P4 · company-first discovery OFF (the hosted default, and Brain TEST today): the ICP request is refused, nothing is bought", async () => {
  const w = broadWorld({ universe: universe(10), companySearch: false });
  const p = await broadPlan(w, { allow_review_only: true });
  assertEquals(p.status, 409);
  assertEquals(w.api.starts.length, 0);
});

Deno.test("P5 · a $0.25 ceiling shrinks the plan to fit — its worst case never exceeds the ceiling", async () => {
  const w = broadWorld({ universe: universe(100) });
  const plan = (await broadPlan(w, { allow_review_only: true, max_apify_usd: 0.25 })).body.plan!;
  assert(plan.estimate.apifyUsd <= 0.25 + 1e-9, String(plan.estimate.apifyUsd));
  assert(plan.steps[0].maxItems < 100);
  assert(plan.limitations.some((l) => l.code === "budget_limited"));
});

// ── D · the run (100 synthetic companies) ──────────────────────────────────────────────────

Deno.test("D1 · 100 rows → 90 distinct companies; overlapping pages and legal-name variants collapse; same-name companies stay separate", async () => {
  const { u, w, body } = await runBroad();
  assertEquals(body.steps[0].reason, "dropped postings: duplicate_row 10");
  const k = byKind(u, body);
  // legal_variant rows are the SAME page as a valid company: counted once (under the variant's kind here).
  const valid = (k.valid?.pending ?? 0) + (k.legal_variant?.pending ?? 0);
  assertEquals(valid, new Set(u.slice(0, 94).filter((c) => c.kind === "valid" || c.kind === "legal_variant").map((c) => c.slug)).size);
  assertEquals(k.same_name?.pending, 4, "a different company with the same name is its own lead");
  const keys = leadsOf(body).map((l) => slug(l.company.linkedinUrl));
  assertEquals(keys.length, new Set(keys).size, "no company appears twice");
  assertEquals((w.api.starts.filter((s) => s.actorId === RECORD_ACTOR)[0].input.companies as unknown[]).length, 90, "one record bought per distinct page");
});

Deno.test("D2 · mixed eligibility, against ground truth: wrong country, too large and conflicting evidence are REJECTED on the record; nothing off-ICP is ever eligible", async () => {
  const { u, body } = await runBroad();
  const k = byKind(u, body);
  assertEquals([k.wrong_country, k.too_large, k.conflict], [{ rejected: 5 }, { rejected: 5 }, { rejected: 5 }]);
  for (const kind of Object.keys(k) as Kind[]) assertFalse("eligible" in (k[kind] ?? {}), `${kind} never eligible`);
  const reasons = (body.rejected ?? []).flatMap((r) => r.reasons).join(" | ");
  assertStringIncludes(reasons, "is outside United States");
  assertStringIncludes(reasons, "declared size band 1001-5000 is outside 10-200");
});

Deno.test("D3 · the industry gap, pinned: valid, wrong-industry and EXCLUDED (retail, staffing, crypto) companies all end 'pending' on the same open industry checks", async () => {
  const { u, body } = await runBroad();
  const k = byKind(u, body);
  for (const kind of ["valid", "wrong_industry", "excluded_retail", "excluded_staffing", "excluded_crypto", "no_domain", "same_name"] as Kind[]) {
    assertEquals(Object.keys(k[kind] ?? {}), ["pending"], kind);
  }
  const kindOf = new Map(u.map((c) => [c.slug, c.kind]));
  const at = (kind: Kind) => leadsOf(body).find((l) => kindOf.get(slug(l.company.linkedinUrl)) === kind)!;
  const industryOpen = ["exclusion:industry:consumer_retail", "exclusion:industry:cryptocurrency", "exclusion:industry:staffing_and_recruiting", "industry:industrial_distribution", "industry:manufacturing"];
  assertEquals(open(at("valid")), industryOpen);
  assertEquals(open(at("excluded_retail")), industryOpen, "a 'Retail' label does not reject: exclusions are not enforced from labels");
  assertEquals(open(at("no_size")), [...industryOpen, "company_size:10_200"].sort());
  assertEquals(open(at("too_small")), [...industryOpen, "company_size:10_200"].sort(), "a 2–10 band straddles the 10 floor: unknown, never rejected");
  assert(open(at("incomplete")).includes("geography:united_states"), "no HQ on the record: geography stays unknown");
});

Deno.test("D4 · counts are honest: 0 qualified, the shortfall is the full 100, nothing is fabricated; pending leads are saved for review, rejected ones are not", async () => {
  const { body, w } = await runBroad();
  const o = body.outcome!;
  assertEquals([o.requested, o.qualified, o.needsVerification, o.rejected, o.shortfall, o.status], [100, 0, 75, 15, 100, "needs_verification"]);
  assertEquals(leadsOf(body).length + (body.rejected ?? []).length, 90, "every distinct company is accounted for once");
  assertEquals(w.written.length, 75);
  assertStringIncludes(o.summary, "No company is qualified yet");
  assertEquals((body.queue ?? []).length, 0, "nothing reaches the outreach queue");
});

Deno.test("D5 · provenance and unknowns: every check cites evidence from the record actor; unknown fields stay null; no contact data", async () => {
  const { body, w } = await runBroad();
  for (const l of leadsOf(body)) {
    for (const c of l.qualification.checks.filter((x) => x.result === "pass")) assert(c.evidence.length > 0, `${c.criterion_id} passes without evidence`);
    assertEquals(l.company.employeeCount, null, "the band is evidence, never turned into a count");
  }
  const noDomain = leadsOf(body).find((l) => l.company.domain === null);
  assert(noDomain, "a company with no website is kept, with domain unknown");
  for (const row of w.written as unknown as { contact: unknown; account: { domain: string | null } }[]) {
    assertEquals(row.contact, null);
    assert(row.account.domain === null || row.account.domain.endsWith(".example"));
  }
});

Deno.test("D6 · spend is the receipts: search 100 × $0.002 + start; 90 records × $0.004 + start; ledger rows settled ≤ reserved; no LeadOcean", async () => {
  const { body, w } = await runBroad();
  assertEquals([body.steps[0].spend?.apifyUsd, body.steps[1].spend?.apifyUsd], [0.201, 0.36005]);
  assertEquals([body.spend.apifyUsd, body.spend.leadoceanRecords, body.outcome!.spend.basis], [0.56105, 0, "provider_reported"]);
  const rows = [...w.base.entries.values()] as unknown as { state: string; reserved: number; actual: number }[];
  assertEquals(rows.map((r) => r.state), ["settled", "settled"]);
  for (const r of rows) assert(r.actual <= r.reserved + 1e-9);
});

Deno.test("D7 · replay: running the same approved plan again buys nothing and returns the same companies", async () => {
  const { w, plan, token, body } = await runBroad();
  const before = w.api.starts.length;
  const again = await broadRun(w, { plan, token }, { allow_review_only: true });
  assertEquals(w.api.starts.length, before, "no new Apify start");
  const b2 = again.body as unknown as Body;
  assertEquals(leadsOf(b2).map((l) => l.company.linkedinUrl).sort(), leadsOf(body).map((l) => l.company.linkedinUrl).sort());
});

// ── S · scale: 10 / 100 / 1,000 ────────────────────────────────────────────────────────────

Deno.test("S1 · 10 companies: the search still runs once and records only what came back", async () => {
  const { u, body, w } = await runBroad({ n: 10 });
  assertEquals(truth(u).rows, 10);
  assertEquals(w.api.starts.map((s) => s.actorId), [SEARCH_ACTOR, RECORD_ACTOR]);
  assertEquals(leadsOf(body).length + (body.rejected ?? []).length, 10);
  assertEquals(body.outcome!.shortfall, 100);
});

Deno.test("S2 · 1,000 companies available: ONE plan reads at most 100 (no pagination: startPage/takePages are never sent); the rest are never seen", async () => {
  const { body, w } = await runBroad({ n: 1000 });
  const search = w.api.starts.find((s) => s.actorId === SEARCH_ACTOR)!;
  assertEquals(search.input.maxItems, 100);
  assertFalse("startPage" in search.input || "takePages" in search.input);
  assertEquals(leadsOf(body).length + (body.rejected ?? []).length, 90);
});

Deno.test("S3 · a second plan for the same ICP (new walk) searches the SAME first page again: 100 rows re-bought, no new companies (pinned gap)", async () => {
  const { w, body } = await runBroad({ n: 1000 });
  const p2 = await handleStrategyRequest(broadReq({ action: "strategy_plan", walk_id: "atlas-broad-offline-2", allow_review_only: true }), w.d);
  const b = p2.body as { plan: { planHash: string; estimate: { apifyUsd: number } }; approval_token: unknown };
  await handleStrategyRequest(broadReq({ action: "strategy_run", walk_id: "atlas-broad-offline-2", allow_review_only: true,
    approval: { plan_hash: b.plan.planHash, apify_usd: b.plan.estimate.apifyUsd, leadocean_records: 0, token: b.approval_token } }), w.d);
  const searches = w.api.starts.filter((s) => s.actorId === SEARCH_ACTOR);
  assertEquals(searches.length, 2, "a new walk is a new purchase");
  assertEquals(JSON.stringify(searches[0].input), JSON.stringify(searches[1].input), "same input: the same first 100 rows");
  void body;
});

// ── E · empty, partial and failing providers ───────────────────────────────────────────────

Deno.test("E1 · zero results: the search bills its start only; no record is bought; the outcome says nothing was found", async () => {
  const { body, w } = await runBroad({ universe: [] });
  assertEquals(w.api.starts.map((s) => s.actorId), [SEARCH_ACTOR]);
  assertEquals(body.steps[1].status, "not_run");
  assertEquals(body.spend.apifyUsd, 0.001);
  assertEquals(leadsOf(body).length, 0);
});

Deno.test("E2 · an empty page in the middle of the dataset and wider overlaps: still no duplicate company", async () => {
  const { body } = await runBroad({ paging: { pageSize: 10, overlap: 4, emptyPageAt: 2 } });
  const keys = [...leadsOf(body).map((l) => slug(l.company.linkedinUrl)), ...(body.rejected ?? []).map((r) => slug(r.linkedinUrl))];
  assertEquals(keys.length, new Set(keys).size);
});

Deno.test("E3 · partial record response: pages the record actor omits stay unverified (pending), never passed", async () => {
  const missing = (s: string) => /0(00[0-9]|01[0-9])$/.test(s);
  const { body } = await runBroad({ recordMissing: missing });
  const omitted = leadsOf(body).filter((l) => missing(slug(l.company.linkedinUrl)));
  assert(omitted.length > 0);
  for (const l of omitted) {
    assertEquals(l.statuses.qualification, "pending");
    assert(open(l).includes("company_size:10_200") && open(l).includes("geography:united_states"), open(l).join(","));
  }
});

Deno.test("E4 · provider refusal of the search (402 usage limit): $0, reason shown with Apify's type, nothing written, no retry", async () => {
  const { w, body } = await runBroadFail({ startError: (a) => a === SEARCH_ACTOR ? { status: 402, type: "not-enough-usage-to-run-paid-actor", message: "Monthly usage limit reached." } : null });
  assertEquals(w.api.starts.filter((s) => s.actorId === SEARCH_ACTOR).length, 1);
  assertEquals(body.spend.apifyUsd, 0);
  assertStringIncludes(JSON.stringify(body.steps), "not-enough-usage-to-run-paid-actor");
  assertEquals(w.written.length, 0);
});

Deno.test("E5 · rate limited (429) and server error (503) at start: charge unknown → counted at worst case, never re-started", async () => {
  for (const code of [429, 503]) {
    const { w, body, again } = await runBroadFail({ startStatus: (a) => a === SEARCH_ACTOR ? code : null }, true);
    assertEquals(body.spend.apifyUsd, 0.201, `${code}: worst case counted`);
    assertEquals(w.api.starts.filter((s) => s.actorId === SEARCH_ACTOR).length, 1, `${code}: one start, even after a second approval`);
    assert(again);
  }
});

Deno.test("E6 · lost start response: the run Apify created is never bought twice", async () => {
  const { w } = await runBroadFail({ dropStartResponse: (a, n) => a === SEARCH_ACTOR && n === 1 }, true);
  assertEquals(w.api.starts.filter((s) => s.actorId === SEARCH_ACTOR && s.created).length, 1);
});

Deno.test("E7 · the search TIMES OUT at Apify: counted at its receipt, not retried; nothing qualified from a failed run", async () => {
  const w = broadWorld({ universe: universe(100), apify: { plan: (a) => a === SEARCH_ACTOR ? { durationS: 30, terminal: "TIMED-OUT", items: [], counts: { "apify-actor-start": 1 }, pricing: { "apify-actor-start": 0.001 } } : null as never } });
  const p = await broadPlan(w, { allow_review_only: true });
  const r = await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true });
  const b = r.body as unknown as Body;
  assertEquals(b.steps[0].status, "failed");
  assertEquals(b.spend.apifyUsd, 0.001);
  assertEquals(w.api.starts.length, 1);
});

Deno.test("E8 · search succeeds, record reads fail (5xx): the search spend stands, records are counted at worst case, companies stay unverified", async () => {
  const { body, w } = await runBroadFail({ startStatus: (a) => a === RECORD_ACTOR ? 500 : null });
  assertEquals(body.steps[0].status, "completed");
  assertEquals(body.steps[1].status, "failed");
  assert(body.spend.apifyUsd > 0.201);
  assertEquals(w.api.starts.filter((s) => s.actorId === RECORD_ACTOR).length, 1);
  for (const l of leadsOf(body)) assertFalse(l.statuses.qualification === "eligible");
});

// ── W · isolation and the D1 → D2 transition ───────────────────────────────────────────────

Deno.test("W1 · workspace isolation: ledger rows carry this workspace; another workspace's run cannot use this key", async () => {
  const { w } = await runBroad({ n: 10 });
  const rows = [...w.base.entries.values()] as unknown as { workspaceId: string }[];
  assert(rows.every((r) => r.workspaceId === "22222222-2222-4222-8222-222222222222"));
  let threw = false;
  try { (w.d as unknown as { apifyFor: (k: string, ws: string) => unknown }).apifyFor("ws-apify-key", "33333333-3333-4333-8333-333333333333"); } catch { threw = true; }
  assert(threw);
});

Deno.test("W2 · D1 → D2: broad leads assess as PENDING (industry unproven), scores capped below 'pursue'; provider labels that match an exclusion are flagged, never rejected", async () => {
  const { u, body, reqs, w } = await runBroad();
  const criteria = resolveStrengths(criteriaFromContract(reqs), PROFILE);
  const kindOf = new Map(u.map((c) => [c.slug, c.kind]));
  const rows = w.written as unknown as SavedDiscoveryRow[];
  const scored = rows.map((row, i) => {
    const b = assessmentInputFromDiscovery({ row, signal: null, account_id: `acct-${i}`, criteria, buyer_personas: ["Operations Manager"] });
    const a = assessCompany(b.input);
    return { kind: kindOf.get(slug(row.account.linkedin_url)), a, s: opportunityScore(a, { now: NOW(), synthetic: b.synthetic }), synthetic: b.synthetic };
  });
  assert(scored.every((x) => x.synthetic));
  assert(scored.every((x) => x.a.eligibility.status === "pending"));
  assert(scored.every((x) => (x.s.score ?? 0) <= PENDING_CAP && x.s.tier === "needs_verification"));
  const retail = scored.find((x) => x.kind === "excluded_retail")!;
  assertEquals(retail.a.eligibility.basis, "provider_reported");
  assertStringIncludes(JSON.stringify(retail.a.eligibility.pending_on), "possible exclusion reported by a provider");
  const valid = scored.find((x) => x.kind === "valid")!;
  assertEquals(valid.a.eligibility.basis, "proven");
  assert((retail.s.score ?? 0) < (valid.s.score ?? 0), "a provider-flagged exclusion ranks below a clean candidate");
  void body;
});

Deno.test("Z · zero external provider requests across the suite", () => {
  assertEquals(externalCalls, 0);
  globalThis.fetch = realFetch;
});

async function runBroadFail(apify: BroadOptions["apify"], reapprove = false) {
  const w = broadWorld({ universe: universe(100), apify });
  const p = await broadPlan(w, { allow_review_only: true });
  const r = await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true });
  let again: unknown = null;
  if (reapprove) {
    const p2 = await broadPlan(w, { allow_review_only: true });
    again = await broadRun(w, { plan: p2.body.plan!, token: p2.body.approval_token }, { allow_review_only: true });
  }
  return { w, body: r.body as unknown as Body, again };
}
export type { BW };
