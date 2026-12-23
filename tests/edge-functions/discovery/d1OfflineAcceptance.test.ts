// D1 · OFFLINE END-TO-END ACCEPTANCE (2026-12-23) — the AmericanMaid hand-off, all the way down.
//
// What is real here: the lead-pipeline handler (handleStrategyRequest), plan signing and approval,
// the mission contract built from the structured hand-off, the Company Brain merge, the planner,
// the executor, the ASYNC LEDGERED Apify path production uses (asyncLedgeredInvoker + the usage
// ledger + apifyHttpTransport) and the HTTP shapes. What is fake: Apify itself
// (scripts/dev/atlas-sim/fakeApifyAsync.ts, on a virtual clock) and the company data
// (tests/fixtures/discovery-synthetic — SYNTHETIC, never evidence). Zero network, zero spend.
//
// Live, the first approved AmericanMaid run (Brain TEST, 2026-12-23 12:41 UTC) stopped with
// "company lookup failed (ApifyRefusal)": the reason Apify gave was discarded and the run card said
// $0.02005 "counted at its worst case" although the ledger released it. R1–R3 pin the fix.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleStrategyRequest, parseStrategyRequest, type StrategyDeps } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { contractModeDeps } from "../../../supabase/functions/_shared/leadPipeline/contractModeDeps.ts";
import type { ContractGenerate } from "../../../supabase/functions/_shared/missionContract/gptInterpreter.ts";
import { buildSignalAtlasHandoff, type CanonicalSignalRow } from "../../../supabase/functions/_shared/signalHandoff.ts";
import type { StrategyPlan } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { apifyHttpTransport, memoryRunLedger } from "../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";
import { ACTOR_BUILDS } from "../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts";
import { usdToUnits } from "../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { fakeApify, type FakeApifyOptions } from "../../../scripts/dev/atlas-sim/fakeApifyAsync.ts";
import { deps as baseDeps, WS } from "../_shared/leadPipeline/mrleFixtures.ts";
import { AMERICANMAID, APIFY_REFUSALS, RECORD_PRICING, SECRET_MARKERS, type CompanyRecord } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";

type Row = Record<string, unknown>;
const NOW = () => new Date("2026-12-23T12:00:00Z");
const BUILDS = Object.fromEntries(Object.values(ACTOR_BUILDS).map((b) => [b.actorId, b.build]));
const RECORD_ACTOR = "harvestapi/linkedin-company";

/** A synthetic Brain with Northwind's TEST rules: REQUIRED 10–200 employees; industries and US rank. */
const PROFILE = {
  schema_version: 2,
  company: { name: "Synthetic Northwind", description: "Scheduling software for field-service teams" },
  target_customer: { industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10–200" } },
  buyer_personas: [], qualification_rules: { required_evidence: [], reject_if: [], manual_review_if: [] },
};
function brainDb(profile: unknown) {
  const t: Record<string, Row[]> = {
    company_brain: [{ workspace_id: WS, profile, updated_at: "2026-12-01T00:00:00Z", onboarding_completed: true }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
  };
  return { from(table: string) {
    let rows = [...(t[table] ?? [])];
    const q = {
      select: () => q, order: () => q,
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res, rej),
    };
    return q;
  } };
}

// The hosted AmericanMaid signal row shape (fbe1521b, plasticsnews.com, read and grounded by LISA).
const AM_ID = "fbe1521b-0cad-496e-991d-b818f0a6b474";
const AM_URL = "https://plasticsnews.com/processors/injection-molding/pn-americanmaid-plastics-fort-scott-kansas-plant";
const fact = (field: string, value: string | number) => ({ field, value, excerpt: `…${value}…`, source_url: AM_URL });
function americanMaidRow(): CanonicalSignalRow {
  return {
    id: AM_ID, workspace_id: WS, signal_type: "geographic_expansion", signal_category: "expansion",
    origin: "lisa", subject_type: "company", subject_key: "americanmaid-plastics-inc", account_id: null,
    occurred_at: "2026-11-10T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-19T07:33:39Z",
    verification_status: "unverified", confidence: "low", provider: "firecrawl", source_url: AM_URL, lifecycle_status: "active", dedupe_key: "k",
    normalized_value: { lisa: {
      company: { name: "AmericanMaid Plastics Inc.", domain: null }, category: "expansion",
      title: "AmericanMaid housewares expands production to the Midwest",
      description: "AmericanMaid Plastics is adding a Fort Scott, Kan., injection and blow molding plant.",
      event_date: "2026-11-10", date_basis: "source_reported", verification: { level: "single_source" },
      assessment: { prospect_status: "unqualified", icp_fit: { status: "pending", mismatches: [], gaps: ["employee count unknown"] } },
      facts: { read_at: "2026-12-19T07:33:05.754Z", source_url: AM_URL, source_class: "independent_reporting",
        facts: [fact("company_name", "AmericanMaid Plastics Inc."), fact("industry", "plastic housewares processing"),
          fact("event_type", "new_manufacturing_facility"), fact("facility_region", "Kansas"), fact("publication_date", "2026-11-10")] },
    } },
  } as unknown as CanonicalSignalRow;
}
// The live 2b reading; the hand-off path must never ask the model.
const BAD_READING = {
  understanding: { roles: [], role_match: "any", places: [], industries: [], signals: [], signal_logic: "all", ambiguities: [],
    unsupported: [{ span: "AmericanMaid Plastics Inc.", why: "x" }, { span: "as a customer", why: "x" }] },
  signal_windows: [], deliverable: { entity: "company", count: null, count_span: null, person_roles: [] },
  company_size: null, funding_stages: [], forbid_broadening: [],
};

/**
 * The world: the lookup (`searches`) returns `lookup` records; a record read (`companies`) returns
 * the records whose page matches. Apify behaviour (refusals, drops, 5xx) comes from `apify`.
 */
function world(o: { lookup?: CompanyRecord[]; records?: CompanyRecord[]; apify?: FakeApifyOptions } = {}) {
  const api = fakeApify({ builds: BUILDS, ...o.apify, plan: (actorId, input) => {
    if (actorId !== RECORD_ACTOR) return { durationS: 5, items: [] };
    if (Array.isArray(input.searches)) return { durationS: 12, items: o.lookup ?? [], pricing: { ...RECORD_PRICING } };
    const want = new Set((input.companies as string[]).map((u) => u.replace(/\/+$/, "").toLowerCase()));
    const pool = o.records ?? o.lookup ?? [];
    const seen = new Set<string>();
    const items = pool.filter((r) => { const k = r.linkedinUrl.toLowerCase(); if (!want.has(k) || seen.has(k)) return false; seen.add(k); return true; });
    return { durationS: 10, items, pricing: { ...RECORD_PRICING } };
  } });
  const base = memoryLedger();
  const runLedger = memoryRunLedger(base);
  const x = baseDeps({ ground: false });
  const modelCalls: string[] = [];
  const generate: ContractGenerate = (q) => { modelCalls.push(q); return Promise.resolve({ ok: true as const, value: BAD_READING, model: "recorded" }); };
  const syncCalls: string[] = [];
  const d: StrategyDeps = {
    ...x.d, now: NOW,
    ...contractModeDeps(brainDb(PROFILE), generate, { now: NOW }),
    loadSignal: (ws: string, id: string) => Promise.resolve(ws === WS && id === AM_ID ? americanMaidRow() : null) as never,
    // Production's shape (lead-pipeline/index.ts): the async ledgered path is used; the sync
    // invoker must never be reached.
    apifyFor: (key: string, ws: string) => {
      if (key !== "ws-apify-key" || ws !== WS) throw new Error("another workspace's key");
      return { apify: (a: string) => { syncCalls.push(a); return Promise.reject(new Error("sync invoker must not be used")); },
        apifyRuns: { transport: apifyHttpTransport({ token: key, fetch: api.fetch as never }), ledger: runLedger, deadlineMs: 120_000, now: api.now, sleep: api.sleep } } as never;
    },
  } as StrategyDeps;
  return { d, api, base, written: x.written, modelCalls, syncCalls };
}
type W = ReturnType<typeof world>;

const QUERY = "Qualify AmericanMaid Plastics Inc. as a customer";
const req = (b: Record<string, unknown>) => parseStrategyRequest({ workspace_id: WS, walk_id: "d1-offline", query: QUERY, requested_count: 1,
  signal_id: AM_ID, max_apify_usd: 0.25, max_leadocean_records: 5, ...b })!;
async function plan(w: W) {
  const r = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 500));
  const b = r.body as { plan: StrategyPlan; approval_token: unknown };
  return { plan: b.plan, token: b.approval_token };
}
type RunBody = {
  status?: string; code?: string; error?: string;
  spend: { apifyUsd: number; leadoceanRecords: number };
  steps: { capability: string; status: string; reason: string | null; spend?: { apifyUsd: number } }[];
  queue?: { company: { name: string; domain: string | null; linkedinUrl: string | null }; statuses: { qualification: string } }[];
  review?: { company: { name: string }; statuses: { qualification: string } }[];
  outcome?: { status: string; summary: string; spend: { apifyUsd: number; basis: string } };
};
async function approveAndRun(w: W, p: { plan: StrategyPlan; token: unknown }) {
  const r = await handleStrategyRequest(req({ action: "strategy_run", approval: { plan_hash: p.plan.planHash, apify_usd: p.plan.estimate.apifyUsd, leadocean_records: 0, token: p.token } }), w.d);
  return { status: r.status, body: r.body as RunBody };
}
const ledgerRows = (w: W) => [...w.base.entries.values()] as unknown as { key: string; state: string; reserved: number; actual: number | null; workspaceId: string }[];
const leads = (b: RunBody) => [...(b.queue ?? []), ...(b.review ?? [])];

// ── E · the plan and the happy path ─────────────────────────────────────────────────────────

Deno.test("E1 · AmericanMaid end to end: hand-off → deterministic contract → signed plan → lookup → record → eligible; one company, settled receipts, lead tied to the signal", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const p = await plan(w);
  assertEquals(w.modelCalls, [], "the hand-off's own task is never re-read by a model");
  assertEquals(p.plan.steps.map((s) => s.capability), ["apify.company_lookup", "apify.linkedin_company_record"]);
  assertEquals([p.plan.estimate.apifyUsd, p.plan.estimate.leadoceanRecords], [0.0241, 0], "the hosted plan's worst case, LeadOcean unused");
  assertEquals(w.api.starts.length, 0, "planning buys nothing");

  const { status, body } = await approveAndRun(w, p);
  assertEquals(status, 200, JSON.stringify(body).slice(0, 600));
  // Two Apify starts, exactly: the lookup by name, then the record by page.
  assertEquals(w.api.starts.map((s) => Array.isArray(s.input.searches) ? `lookup:${(s.input.searches as string[]).join("|")}` : `record:${(s.input.companies as string[]).join("|")}`),
    ["lookup:AmericanMaid Plastics Inc.", "record:https://www.linkedin.com/company/synthetic-americanmaid-plastics"]);
  assertEquals(w.syncCalls, [], "production's async ledgered path only");
  // Each start carries the reviewed build and a charge cap no larger than the plan priced.
  for (const s of w.api.starts) {
    assertEquals(s.query.build, ACTOR_BUILDS.apify_linkedin_company_details.build);
    assert(Number(s.query.maxTotalChargeUsd) <= p.plan.estimate.apifyUsd + 1e-9, `per-run cap ${s.query.maxTotalChargeUsd}`);
  }
  // Spend: Apify's own receipts (1 lookup row + 1 record row at the recorded prices), inside the approval.
  assertEquals(body.spend.leadoceanRecords, 0);
  assertEquals(body.spend.apifyUsd, 0.0081, "2 × ($0.00005 start + $0.004 × 1 row)");
  assert(body.spend.apifyUsd <= p.plan.estimate.apifyUsd);
  assertEquals(ledgerRows(w).map((e) => e.state).sort(), ["settled", "settled"]);
  // The company: identified by its page, eligible on the REQUIRED 10–200 rule.
  assertEquals(leads(body).map((l) => [l.company.name, l.statuses.qualification]), [["AmericanMaid Plastics", "eligible"]]);
  assertEquals(w.written.length, 1);
  const row = w.written[0];
  assertEquals(row.lead_candidate.signal_id, AM_ID, "the saved lead is tied to the LISA signal");
  assertEquals([row.account.workspace_id, row.lead_candidate.workspace_id], [WS, WS]);
  assertEquals(row.account.domain, "americanmaid-plastics.example");
  assertFalse(JSON.stringify(row).match(/"(email|phone|mobile)"\s*:\s*"[^"]+"/) !== null, "no contact data is written");
});

Deno.test("E2 · a repeat of the approved run buys nothing: the ledger replays both steps", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const p = await plan(w);
  await approveAndRun(w, p);
  const starts = w.api.starts.length;
  const again = await approveAndRun(w, p);
  assertEquals(w.api.starts.length, starts, "no new Apify start");
  assertEquals(again.body.spend.apifyUsd, 0, "a replay costs $0");
  assertEquals(ledgerRows(w).length, 2, "one ledger row per step, ever");
});

// ── R · provider refusals: the exact safe reason is visible, $0 is reported, nothing retried ───

for (const c of APIFY_REFUSALS) {
  Deno.test(`R1 · refusal '${c.id}' (${c.status} ${c.type}): the reason is shown, credentials and emails are not, $0 is charged and reported, nothing retried`, async () => {
    const w = world({ lookup: [AMERICANMAID.exact], apify: { startError: () => ({ status: c.status, type: c.type, message: c.message }) } });
    const p = await plan(w);
    const { body } = await approveAndRun(w, p);
    const step = body.steps.find((s) => s.capability === "apify.company_lookup")!;
    const reason = step.reason ?? "";
    // The exact provider type and HTTP status reach the user…
    assertStringIncludes(reason, `apify refused the start (${c.status})`);
    assertStringIncludes(reason, c.type);
    assertStringIncludes(reason, "nothing was charged");
    // …and nothing that could be a secret or personal data does, anywhere in the response.
    const all = JSON.stringify(body);
    for (const m of SECRET_MARKERS) assertFalse(all.includes(m), `${m} leaked: ${reason}`);
    // $0, everywhere: the step, the run total, the outcome, and the ledger (released, never settled).
    assertEquals([step.spend?.apifyUsd ?? 0, body.spend.apifyUsd, body.outcome?.spend.apifyUsd ?? 0], [0, 0, 0]);
    assertEquals(ledgerRows(w).map((e) => [e.state, e.actual]), [["released", null]]);
    // One refused start, no record step, no retry, nothing written.
    assertEquals(w.api.starts.length, 1);
    assertEquals(w.api.starts[0].created, false);
    assertEquals([w.written.length, leads(body).length], [0, 0]);
  });
}

Deno.test("R2 · the refused run's summary names the cause, so the owner can act without reading logs", async () => {
  const c = APIFY_REFUSALS.find((x) => x.id === "not_rented")!;
  const w = world({ lookup: [AMERICANMAID.exact], apify: { startError: () => ({ status: c.status, type: c.type, message: c.message }) } });
  const { body } = await approveAndRun(w, await plan(w));
  assertStringIncludes(body.outcome?.summary ?? body.error ?? "", "actor-is-not-rented");
  assertStringIncludes(body.outcome?.summary ?? body.error ?? "", "You must rent this Actor");
  assertFalse((body.outcome?.summary ?? "").includes("counted at its worst case"), "a refusal is never described as a worst-case charge");
});

Deno.test("R3 · after a refusal, approving the SAME plan again is a fresh start, still capped; a fixed account then succeeds once", async () => {
  let refuse = true;
  const w = world({ lookup: [AMERICANMAID.exact], apify: { startError: () => refuse ? { status: 402, type: "not-enough-usage-to-run-paid-actor", message: "limit" } : null } });
  const p = await plan(w);
  const first = await approveAndRun(w, p);
  assertEquals(first.body.spend.apifyUsd, 0);
  refuse = false; // the owner raised the limit
  const second = await approveAndRun(w, p);
  assertEquals(leads(second.body).map((l) => l.statuses.qualification), ["eligible"]);
  assertEquals(w.api.starts.filter((s) => s.created).length, 2, "one lookup and one record — the refused start bought nothing");
  assert(second.body.spend.apifyUsd <= p.plan.estimate.apifyUsd);
});

// ── F · failures that MAY have bought: counted at their worst case, never re-bought ──────────

Deno.test("F1 · a 5xx on start (a run may exist): worst case counted, never restarted by a repeat", async () => {
  const w = world({ lookup: [AMERICANMAID.exact], apify: { startStatus: () => 503 } });
  const p = await plan(w);
  const { body } = await approveAndRun(w, p);
  const step = body.steps.find((s) => s.capability === "apify.company_lookup")!;
  assertStringIncludes(step.reason ?? "", "counted at its worst case");
  assert(body.spend.apifyUsd > 0, "an unanswered start is counted, never assumed free");
  assertEquals(ledgerRows(w)[0].state, "uncertain");
  const n = w.api.starts.length;
  await approveAndRun(w, p);
  assertEquals(w.api.starts.length, n, "an uncertain charge is never bought again");
  assertEquals(w.written.length, 0);
});

Deno.test("F2 · the connection drops after Apify created the run: unknown charge, worst case kept, one purchase at most", async () => {
  const w = world({ lookup: [AMERICANMAID.exact], apify: { dropStartResponse: (_a, n) => n === 1 } });
  const p = await plan(w);
  const { body } = await approveAndRun(w, p);
  assert(body.spend.apifyUsd > 0);
  await approveAndRun(w, p);
  assertEquals(w.api.purchases(), 1, "never two purchases for one step");
});

Deno.test("F3 · the approved cap is the provider's cap: every start's maxTotalChargeUsd ≤ the plan's worst case, and the record step is not bought when the lookup finds nothing", async () => {
  const w = world({ lookup: [] });
  const p = await plan(w);
  const { body } = await approveAndRun(w, p);
  assertEquals(w.api.starts.length, 1, "no record is bought for a company that was not identified");
  assert(Number(w.api.starts[0].query.maxTotalChargeUsd) <= p.plan.estimate.apifyUsd);
  assertStringIncludes(body.steps[0].reason ?? "", "not found");
  assertEquals(body.spend.apifyUsd, 0.00005, "an empty lookup still bills its start, and that is what is reported");
  assertEquals(w.written.length, 0);
});

// ── I · identity resolution ─────────────────────────────────────────────────────────────────

Deno.test("I1 · ambiguous: two different companies share the name → neither is chosen, no record bought, nothing written", async () => {
  const w = world({ lookup: [AMERICANMAID.exact, AMERICANMAID.twin] });
  const { body } = await approveAndRun(w, await plan(w));
  assertStringIncludes(body.steps[0].reason ?? "", "ambiguous");
  assertEquals([w.api.starts.length, w.written.length, leads(body).length], [1, 0, 0]);
});

Deno.test("I2 · the same company in another legal form ('AmericanMaid Plastics, Inc.') is the company; a similar name ('… Group') is not", async () => {
  const same = world({ lookup: [AMERICANMAID.legalForm] });
  const a = await approveAndRun(same, await plan(same));
  assertEquals(leads(a.body).length, 1, JSON.stringify(a.body.steps));
  const other = world({ lookup: [AMERICANMAID.similar] });
  const b = await approveAndRun(other, await plan(other));
  assertStringIncludes(b.body.steps[0].reason ?? "", "not found");
  assertEquals([leads(b.body).length, other.written.length], [0, 0]);
});

Deno.test("I3 · duplicate rows for one page are one company (not an ambiguity), and are not bought twice", async () => {
  const w = world({ lookup: [AMERICANMAID.exact, AMERICANMAID.exact, AMERICANMAID.exact] });
  const { body } = await approveAndRun(w, await plan(w));
  assertEquals(leads(body).map((l) => l.statuses.qualification), ["eligible"]);
  assertEquals(w.api.starts.length, 2);
  assertEquals((w.api.starts[1].input.companies as string[]).length, 1, "one record read for one page");
});

Deno.test("I4 · missing data: the record declares no size band → identity proven, size unknown, never 'eligible' on a REQUIRED rule it cannot check", async () => {
  const w = world({ lookup: [AMERICANMAID.noSize] });
  const { body } = await approveAndRun(w, await plan(w));
  const l = leads(body);
  assertEquals(l.filter((x) => x.statuses.qualification === "eligible").length, 0, JSON.stringify(l.map((x) => x.statuses)));
  assertEquals(w.api.starts.length, 2, "identity was resolved, so the record was read");
});

Deno.test("I5 · outside the REQUIRED size rule (1001–5000): identified, never eligible", async () => {
  const w = world({ lookup: [AMERICANMAID.large] });
  const { body } = await approveAndRun(w, await plan(w));
  assertEquals(leads(body).filter((x) => x.statuses.qualification === "eligible").length, 0);
});

Deno.test("I6 · synthetic data is never presented as verified: the hand-off stays grounded_single_source and nothing is labelled verified", async () => {
  const built = buildSignalAtlasHandoff(americanMaidRow(), WS, null, NOW());
  assert(built.ok);
  assertEquals([built.handoff.verification.verified, built.handoff.qualification_target?.identity.verified], [false, false]);
  for (const r of Object.values(AMERICANMAID)) assertEquals(r._synthetic, true);
  for (const r of Object.values(AMERICANMAID)) assert(String(r.website ?? "x.example").endsWith(".example"), "reserved test domains only");
});

// ── L · the ledger itself ───────────────────────────────────────────────────────────────────

Deno.test("L1 · reservations: every paid start reserves its worst case first, at the exact unit price the plan used", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const p = await plan(w);
  await approveAndRun(w, p);
  const rows = ledgerRows(w);
  assertEquals(rows.length, 2);
  const lookupWorst = p.plan.steps[0].estimate.apifyUsd, recordWorst = p.plan.steps[1].estimate.apifyUsd;
  assertEquals(rows.map((r) => r.reserved).sort((a, b) => a - b), [usdToUnits(recordWorst), usdToUnits(lookupWorst)].sort((a, b) => a - b));
  for (const r of rows) assert((r.actual ?? 0) <= r.reserved, "the settled figure never exceeds the reservation");
});

Deno.test("L2 · the ledger is scoped: every reservation is this workspace's, under the run's own mission key", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  await approveAndRun(w, await plan(w));
  for (const r of ledgerRows(w)) { assertEquals(r.workspaceId, WS); assertStringIncludes(r.key, "ms:d1-offline:"); }
});

Deno.test("L3 · a cap below the plan's worst case never yields a runnable plan, so nothing can be reserved", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const r = await handleStrategyRequest(req({ action: "strategy_plan", max_apify_usd: 0.01 }), w.d);
  const b = r.body as { plan?: StrategyPlan; approval_token?: unknown };
  assert(b.plan?.status !== "ready", JSON.stringify(b).slice(0, 300));
  assertEquals([w.api.starts.length, ledgerRows(w).length], [0, 0]);
});
