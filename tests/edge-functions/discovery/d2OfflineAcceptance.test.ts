// D2 · OFFLINE ACCEPTANCE (2026-12-23): commercial qualification, ICP fit, buying signals and
// opportunity scoring, fed by REAL D1 runs (the lead-pipeline handler over the ledgered Apify path)
// on SYNTHETIC companies — then the hand-off back to ORION and the Company Brain.
//
// Nothing here is real-world evidence: every company is synthetic (tests/fixtures/discovery-synthetic),
// and the suite asserts that the synthetic flag survives into the score and ORION's text.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessCompany, type CompanyAssessmentD2, type PersonIn } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { resolveStrengths } from "../../../supabase/functions/_shared/commercial/criteriaStrength.ts";
import { orionCompanyBrief } from "../../../supabase/functions/_shared/commercial/orionCommercialBrief.ts";
import { assessmentInputFromDiscovery, criteriaFromContract, isSyntheticDiscovery, type ContractRequirementIn, type SavedDiscoveryRow } from "../../../supabase/functions/_shared/commercial/discoveryBridge.ts";
import { opportunityScore, PENDING_CAP, rankOpportunities, WEIGHTS } from "../../../supabase/functions/_shared/commercial/opportunityScore.ts";
import { handleStrategyRequest } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { loadWorkspaceFacts } from "../../../supabase/functions/_shared/orionWorkspaceFacts.ts";
import { AMERICANMAID } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import { americanMaidRow, AM_ID, approveAndRun, leads, NOW, plan, PROFILE, req, world, WS } from "./discoveryWorld.ts";
import type { CompanyRecord } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";

/** One real D1 run on synthetic data; returns the saved row and the contract requirements it used. */
async function discover(lookup: CompanyRecord[]) {
  const w = world({ lookup });
  const pr = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  const contract = ((pr.body as { interpretation: { missionContract: { contract: { requirements: ContractRequirementIn[] } } } })
    .interpretation.missionContract.contract);
  const p = await plan(w);
  const run = await approveAndRun(w, p);
  return { w, run, row: (w.written[0] ?? null) as unknown as SavedDiscoveryRow | null, requirements: contract.requirements };
}
function assess(row: SavedDiscoveryRow, requirements: ContractRequirementIn[], o: { signal?: boolean; people?: PersonIn[]; profile?: Record<string, unknown>; decision?: "rejected" } = {}) {
  const criteria = resolveStrengths(criteriaFromContract(requirements), o.profile ?? PROFILE);
  const b = assessmentInputFromDiscovery({ row, signal: o.signal === false ? null : americanMaidRow() as never, account_id: "acct-syn-1", criteria,
    buyer_personas: ["Head of Operations", "COO"], people: o.people ?? [], ...(o.decision ? { user_decision: { state: o.decision } } : {}) });
  const a = assessCompany(b.input);
  return { a, b, score: opportunityScore(a, { now: NOW(), synthetic: b.synthetic }), brief: orionCompanyBrief(a) };
}

// ── Q · commercial qualification and ICP fit ────────────────────────────────────────────────

Deno.test("Q1 · AmericanMaid (synthetic, 51–200, US HQ): eligible on PROVEN record evidence; identity and size are proven, industry only provider-reported", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  assert(row);
  const { a, b } = assess(row, requirements);
  assertEquals(a.eligibility.status, "eligible", JSON.stringify(a.eligibility));
  const basis = Object.fromEntries(b.input.checks.map((c) => [c.criterion_id, c.basis]));
  assertEquals(basis["known_companies"], "proven");
  assertEquals(basis["brain:company_size"], "proven");
  assertEquals(a.dropped_evidence_refs, 0, "every cited evidence id resolves");
  assertEquals(b.synthetic, true);
});

Deno.test("Q2 · ICP fit is separate from eligibility: preferred criteria align, deviate or stay unknown — never exclude", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  const { a } = assess(row!, requirements);
  assert(a.alignment.items.length > 0, "the Brain's preferences are assessed");
  assertEquals(a.actionable, true, "preferences never make a company non-actionable");
  for (const i of a.alignment.items) assert(["aligned", "deviation", "unknown"].includes(i.status));
});

Deno.test("Q3 · missing data: a record with no size band → eligibility PENDING (never eligible, never rejected); the score is capped below 'pursue'", async () => {
  const w = world({ lookup: [AMERICANMAID.noSize] });
  const pr = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  const reqs = (pr.body as { interpretation: { missionContract: { contract: { requirements: ContractRequirementIn[] } } } }).interpretation.missionContract.contract.requirements;
  const run = await approveAndRun(w, await plan(w));
  // D1 keeps an unproven company out of the saved queue; D2 assesses what D1 would have saved as review.
  const l = leads(run.body);
  assertEquals(l.filter((x) => x.statuses.qualification === "eligible").length, 0);
  const row = (w.written[0] ?? null) as unknown as SavedDiscoveryRow | null;
  assert(row, "D1 saves the unproven company for review (qualification pending)");
  assertEquals(l.map((x) => x.statuses.qualification), ["pending"]);
  const { a, score } = assess(row, reqs);
  assertEquals(a.eligibility.status, "pending");
  assert((score.score ?? 0) <= PENDING_CAP);
  assertEquals(score.tier, "needs_verification");
});

Deno.test("Q4 · proven outside the REQUIRED size rule → ineligible, not actionable, no score, never offered to ORION", () => {
  const row = syntheticRow({ sizeResult: "fail", sizeReason: "declared size band 1001-5000 is outside 10-200" });
  const { a, score, brief } = assess(row, REQS);
  assertEquals([a.eligibility.status, a.actionable], ["ineligible", false]);
  assertEquals([score.score, score.tier], [null, "not_an_opportunity"]);
  assertEquals(brief.recommendable, false);
  assertStringIncludes(brief.text, "Not offered as a recommendation.");
});

Deno.test("Q5 · a size FAIL that is only provider-reported never rejects: the company is pending", () => {
  const row = syntheticRow({ sizeResult: "fail", sizeActor: "apify_linkedin_company_search", sizeReason: "search row says 1001-5000" });
  const { a } = assess(row, REQS);
  assertEquals([a.eligibility.status, a.eligibility.basis], ["pending", "provider_reported"]);
});

// ── S · buying signals ──────────────────────────────────────────────────────────────────────

Deno.test("S1 · the LISA hand-off signal is the buying trigger, at LISA's level: a grounded single source is 'unverified', never upgraded", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  assertEquals(row!.lead_candidate.signal_id, AM_ID);
  const { a, b } = assess(row!, requirements);
  assertEquals(a.buying_trigger.status, "unverified");
  assertEquals(a.buying_trigger.signals.map((s) => [s.id, s.kind, s.event_date, s.date_basis, s.verification]), [[AM_ID, "expansion", "2026-11-10", "source_reported", "unverified"]]);
  const ev = b.input.evidence.find((e) => e.id === `lisa:${AM_ID}`)!;
  assertEquals([ev.kind, ev.url], ["lisa_source_read", americanMaidRow().source_url]);
});

Deno.test("S2 · a lead that names a signal which was not supplied gets NO trigger (never assumed), and says why", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  const { a, b } = assess(row!, requirements, { signal: false });
  assertEquals(a.buying_trigger.status, "none");
  assertStringIncludes(b.notes.join(" "), "no buying trigger is assumed");
});

Deno.test("S3 · a signal from another workspace, or not the one the lead names, is refused", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  const criteria = resolveStrengths(criteriaFromContract(requirements), PROFILE);
  const other = { ...americanMaidRow(), workspace_id: "33333333-3333-4333-8333-333333333333" };
  let threw = 0;
  try { assessmentInputFromDiscovery({ row: row!, signal: other as never, account_id: "a", criteria, buyer_personas: [] }); } catch { threw++; }
  try { assessmentInputFromDiscovery({ row: row!, signal: { ...americanMaidRow(), id: "another" } as never, account_id: "a", criteria, buyer_personas: [] }); } catch { threw++; }
  assertEquals(threw, 2);
});

// ── O · opportunity scoring ─────────────────────────────────────────────────────────────────

Deno.test("O1 · AmericanMaid's score is explained point by point; the unverified trigger earns half; synthetic is stamped on it", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  const { score } = assess(row!, requirements);
  const c = Object.fromEntries(score.components.map((x) => [x.component, x.points]));
  assertEquals(c.eligibility, WEIGHTS.eligibility);
  // 2026-11-10 → 2026-12-23 = 43 days: inside the full-credit window, half for an unverified source.
  assertEquals(c.trigger, WEIGHTS.trigger / 2);
  assertEquals([c.buyer, c.product], [0, 0], "no buyer found, product fit not assessed: nothing invented");
  assertEquals(score.score, score.components.reduce((s, x) => s + x.points, 0));
  assertEquals(score.synthetic, true);
  assert(score.explanation.startsWith("[SYNTHETIC TEST DATA]"));
  assertFalse(/qualified/i.test(score.explanation), "the score never says 'qualified'");
});

Deno.test("O2 · scores are monotonic and bounded: a verified buyer and an assessed product raise it; nothing exceeds 100; pending is capped", () => {
  const base = assess(syntheticRow({}), REQS).a;
  const plus: CompanyAssessmentD2 = { ...base,
    buyer_fit: { status: "verified", people: [{ name: "A. Person", title: "COO", persona: "COO", source: "syn", verified: true, evidence_ids: [] }] },
    product_fit: { status: "assessed", summary: "s", evidence_ids: [], reason: "r" } };
  const s0 = opportunityScore(base, { now: NOW() }).score!, s1 = opportunityScore(plus, { now: NOW() }).score!;
  assertEquals(s1, s0 + WEIGHTS.buyer + WEIGHTS.product);
  assert(s1 <= 100);
  const pending: CompanyAssessmentD2 = { ...plus, eligibility: { ...plus.eligibility, status: "pending", pending_on: [{ criterion_id: "x", label: "size", reason: "unknown" }] } };
  const sp = opportunityScore(pending, { now: NOW() });
  assertEquals([sp.score! <= PENDING_CAP, sp.tier], [true, "needs_verification"]);
});

Deno.test("O3 · an old trigger decays to nothing; an undated one earns the undated share only", () => {
  const a = assess(syntheticRow({}), REQS).a;
  const at = (date: string | null, basis: string) => opportunityScore({ ...a, buying_trigger: { status: "present",
    signals: [{ id: "s", kind: "expansion", event_date: date, date_basis: basis, verification: "verified", evidence_ids: ["e"] }] } }, { now: NOW() })
    .components.find((c) => c.component === "trigger")!.points;
  assertEquals(at("2026-12-01", "source_reported"), WEIGHTS.trigger);
  assertEquals(at("2025-06-01", "source_reported"), 0);
  assertEquals(at(null, "unknown"), WEIGHTS.trigger / 2);
  assertEquals(at("2026-12-01", "inferred"), WEIGHTS.trigger / 2, "a derived date is treated as undated");
});

Deno.test("O4 · ranking is deterministic: scored by score, ties by name, unscored last", () => {
  const a = assess(syntheticRow({}), REQS).a;
  const mk = (name: string, s: number | null) => ({ name, score: { ...opportunityScore(a, { now: NOW() }), score: s } });
  assertEquals(rankOpportunities([mk("B", 40), mk("Z", null), mk("A", 40), mk("C", 80)]).map((x) => x.name), ["C", "A", "B", "Z"]);
});

Deno.test("O5 · the user's rejection removes the company from scoring entirely", () => {
  const { score, brief } = assess(syntheticRow({}), REQS, { decision: "rejected" });
  assertEquals([score.score, score.tier, brief.recommendable], [null, "not_an_opportunity", false]);
});

// ── H · LISA → ATLAS hand-off and back to ORION / the Brain ─────────────────────────────────

Deno.test("H1 · ORION's commercial brief cites the stored sources by [E#], states each uncertainty, and never says 'qualified'", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  const { brief } = assess(row!, requirements);
  assertStringIncludes(brief.text, "Company eligibility: meets every mandatory rule on stored evidence");
  assertStringIncludes(brief.text, "Buying trigger (unverified): expansion on 2026-11-10 (date source_reported), unverified");
  assertStringIncludes(brief.text, "Buyer: no matching decision-maker found.");
  assertStringIncludes(brief.text, "Product fit: not assessed");
  assertStringIncludes(brief.text, americanMaidRow().source_url!);
  for (const r of brief.references) assert(brief.text.includes(`[${r.ref}]`));
  assertFalse(/\bqualified\b/i.test(brief.text));
  assertEquals(brief.recommendable, true);
});

Deno.test("H2 · ORION's workspace facts read the saved D1 rows: the account and lead are visible to ORION", async () => {
  const { row } = await discover([AMERICANMAID.exact]);
  const db = factsDb(row!);
  const f = await loadWorkspaceFacts(db as never, { workspaceId: WS, message: "What do we know about AmericanMaid Plastics?", now: NOW() });
  const n = f.named.find((x) => x.name === "AmericanMaid Plastics");
  assert(n, JSON.stringify(f.named));
  assertEquals([n.domain, n.is_lead, n.industry], ["americanmaid-plastics.example", true, "Plastics Manufacturing"]);
});

Deno.test("H3 · the four gaps pinned here before are FIXED in ORION's read model (Account 1, 2026-12-23): eligibility wording, discovery rank, signals by name, size from the stored check", async () => {
  const { row } = await discover([AMERICANMAID.exact]);
  const f = await loadWorkspaceFacts(factsDb(row!) as never, { workspaceId: WS, message: "What do we know about AmericanMaid Plastics?", now: NOW() });
  const n = f.named.find((x) => x.name === "AmericanMaid Plastics")!;
  const text = f.facts.map((x) => x.text).join("\n");
  // 1. The stored status is still "qualified" (lead-pipeline writes it), but ORION says what it means.
  assertEquals(n.lead_status, "qualified");
  assertStringIncludes(text, "NOT a sales qualification");
  // 2. fit_score 0 with no ranking factor is "not ranked", never a 0/100 fit.
  assertEquals(n.fit_score, 0);
  assertStringIncludes(n.fit_note ?? "", "no ranking factor fired");
  // 3. The LISA signal is found through the lead's own signal_id (its key is a name slug, so the domain never matched).
  assertEquals(n.signals, 1);
  assertEquals(n.signals_matched_by, ["the lead's signal_id"]);
  // 4. accounts.employee_count is still empty (the write side is lead-pipeline's), but the stored size check is shown.
  assert(n.employee_count, "size from the stored check");
  assertStringIncludes(n.employee_count_basis ?? "", "size check");
});

Deno.test("H4 · the Company Brain is the source of the rules (size, industries, US) and of the user's decisions — not a store of prospect facts", async () => {
  const { row, requirements } = await discover([AMERICANMAID.exact]);
  const ids = requirements.map((r) => r.id);
  assert(ids.includes("brain:company_size"), `Brain size rule applied: ${ids}`);
  assert(ids.some((i) => i.startsWith("brain:geography")), "Brain geography applied");
  // A person's rejection (a Brain decision → ATLAS's rejected refs) makes D2 drop the company.
  assertEquals(assess(row!, requirements, { decision: "rejected" }).a.actionable, false);
});

Deno.test("H5 · synthetic detection: reserved domains and fixture signals are always flagged; a real-looking row is not", () => {
  assertEquals(isSyntheticDiscovery(syntheticRow({}), null), true);
  const real = syntheticRow({}); real.account.domain = "acme-plastics.com"; real.account.linkedin_url = "https://www.linkedin.com/company/acme-plastics"; real.account.raw = {};
  assertEquals(isSyntheticDiscovery(real, null), false);
  assertEquals(isSyntheticDiscovery(real, { ...americanMaidRow(), is_fixture: true } as never), true);
});

// ── helpers ─────────────────────────────────────────────────────────────────────────────────

const REQS: ContractRequirementIn[] = [
  { id: "known_companies", dimension: "known_companies", necessity: "required", display: { label: "Company to qualify: AmericanMaid Plastics Inc." }, origin: { source: "user_explicit" } },
  { id: "brain:company_size", dimension: "company_size", necessity: "required", display: { label: "Company size: 10–200 employees (workspace rule)" }, origin: { source: "company_brain_policy" } },
  { id: "brain:geography:united_states", dimension: "geography", necessity: "preferred", display: { label: "Geography preference: United States" }, origin: { source: "company_brain_preference" } },
  { id: "brain:industry:manufacturing", dimension: "industry", necessity: "preferred", display: { label: "Industry preference: Manufacturing" }, origin: { source: "company_brain_preference" } },
];
/** A saved row in D1's shape, for the cases a live D1 run does not save (ineligible). */
function syntheticRow(o: { sizeResult?: "pass" | "fail" | "unknown"; sizeReason?: string; sizeActor?: string }): SavedDiscoveryRow {
  const ev = (id: string) => [{ evidence_id: id, actor: "apify_linkedin_company_details", url: "https://www.linkedin.com/company/synthetic-americanmaid-plastics", observed_at: "2026-12-23T12:00:00.000Z" }];
  return {
    account: { workspace_id: WS, name: "AmericanMaid Plastics", domain: "americanmaid-plastics.example", linkedin_url: "https://www.linkedin.com/company/synthetic-americanmaid-plastics", raw: {} },
    lead_candidate: { workspace_id: WS, signal_id: AM_ID, status: "qualified", raw: { agentory_pipeline: { qualification: { checks: [
      { criterion_id: "known_companies", dimension: "known_companies", result: "pass", reason: "supplied company", actor: "apify_linkedin_company_details", evidence: ev("ev-id") },
      { criterion_id: "brain:company_size", dimension: "company_size", result: o.sizeResult ?? "pass", reason: o.sizeReason ?? "51-200 within 10-200", actor: o.sizeActor ?? "apify_linkedin_company_details", evidence: ev("ev-size") },
    ] } } } },
  };
}
/** The tables ORION's workspace facts read, holding exactly the saved D1 row (and the LISA signal). */
function factsDb(row: SavedDiscoveryRow) {
  const t: Record<string, Record<string, unknown>[]> = {
    accounts: [{ id: "acct-syn-1", workspace_id: WS, name: row.account.name, domain: row.account.domain, stage: null,
      industry: (row.account as unknown as { industry?: string }).industry ?? null, location: null, employee_count: (row.account as unknown as { employee_count?: string | null }).employee_count ?? null, created_at: "2026-12-23T12:00:00Z" }],
    lead_candidates: [{ id: "lead-syn-1", workspace_id: WS, account_id: "acct-syn-1", contact_id: null, status: row.lead_candidate.status,
      fit_score: (row.lead_candidate as unknown as { fit_score?: number }).fit_score ?? null, next_action: null,
      // The named JSON paths ORION's select reads (orionWorkspaceFacts), from the saved row.
      signal_id: row.lead_candidate.signal_id ?? null,
      eligibility: ((row.lead_candidate.raw?.agentory_pipeline as Record<string, unknown> | undefined)?.statuses as Record<string, unknown> | undefined)?.qualification ?? null,
      rank_factors: ((row.lead_candidate.raw?.agentory_pipeline as Record<string, unknown> | undefined)?.rank as Record<string, unknown> | undefined)?.factors ?? null,
      qualification_checks: ((row.lead_candidate.raw?.agentory_pipeline as Record<string, unknown> | undefined)?.qualification as Record<string, unknown> | undefined)?.checks ?? null }],
    contacts: [], monitoring_subjects: [],
    signal_events: [{ ...americanMaidRow() }],
  };
  return { from(table: string) {
    let rows = [...(t[table] ?? [])];
    const q = {
      select: () => q, order: () => q, range: () => q,
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(res, rej),
    };
    return q;
  } };
}
