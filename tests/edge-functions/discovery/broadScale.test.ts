// ATLAS BROAD DISCOVERY · SCALE AND BUDGET (2026-12-23), synthetic universes of 10 / 100 / 1,000.
// MEASURED = what the real handler did against the fake Apify (requests, rows, writes, receipts at
// FIXTURE prices). PROJECTED = arithmetic for batches the engine cannot run today (no pagination).
// Set SCALE_REPORT=1 to print the table used in ATLAS_FULL_DISCOVERY_PRE_BILLING_ACCEPTANCE.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { abortRun } from "../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";
import { universe, truth } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { broadPlan, broadRun, broadWorld, SEARCH_ACTOR } from "./broadWorld.ts";

const realFetch = globalThis.fetch;
let external = 0;
globalThis.fetch = (() => { external++; return Promise.reject(new Error("offline")); }) as typeof fetch;

type B = { queue?: unknown[]; review?: unknown[]; rejected?: unknown[]; spend: { apifyUsd: number }; steps: { reason: string | null; spend?: { apifyUsd: number } }[]; outcome?: { qualified: number; needsVerification: number; rejected: number; shortfall: number } };
async function measure(n: number, maxUsd = 1.0) {
  const u = universe(n);
  const w = broadWorld({ universe: u });
  const p = await broadPlan(w, { allow_review_only: true, max_apify_usd: maxUsd });
  const r = await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true, max_apify_usd: maxUsd });
  const b = r.body as unknown as B;
  const rowsBack = w.api.starts.find((s) => s.actorId === SEARCH_ACTOR) ? Math.min(Number(p.body.plan!.steps[0].maxItems), n) : 0;
  const distinct = (b.review?.length ?? 0) + (b.queue?.length ?? 0) + (b.rejected?.length ?? 0);
  const dup = Number(/duplicate_row (\d+)/.exec(b.steps[0].reason ?? "")?.[1] ?? 0);
  const req = (k: string) => w.requests.filter((x) => x.kind === k).length;
  return {
    universe: n, truth: truth(u), plannedWorstUsd: p.body.plan!.estimate.apifyUsd,
    providerRequests: w.requests.length, starts: req("start"), statusReads: req("status"), datasetReads: req("dataset"),
    searchRows: rowsBack, duplicates: dup, distinctCompanies: distinct, dedupRate: rowsBack ? +(dup / rowsBack).toFixed(3) : 0,
    eligible: 0, qualified: b.outcome?.qualified ?? 0, pending: b.outcome?.needsVerification ?? 0, rejected: b.outcome?.rejected ?? 0,
    qualificationRate: distinct ? +((b.outcome?.qualified ?? 0) / distinct).toFixed(3) : 0,
    reviewRate: distinct ? +((b.outcome?.needsVerification ?? 0) / distinct).toFixed(3) : 0,
    dbWrites: w.written.length, actualFixtureUsd: b.spend.apifyUsd, shortfall: b.outcome?.shortfall ?? null,
    ledger: [...w.base.entries.values()].map((e) => (e as unknown as { state: string }).state),
  };
}

Deno.test("SC1 · 10 / 100 / 1,000: measured requests, rows, dedupe, statuses, writes and fixture spend", async () => {
  const rows = [await measure(10), await measure(100), await measure(1000)];
  if (Deno.env.get("SCALE_REPORT")) console.log("SCALE", JSON.stringify(rows, null, 1));
  const [s10, s100, s1000] = rows;
  // 10: everything the search returned is a company once; 1 search + 1 record run.
  assertEquals([s10.starts, s10.searchRows, s10.distinctCompanies], [2, 10, 10]);
  // 100 and 1,000 are IDENTICAL: one plan reads ≤100 rows whatever exists.
  assertEquals([s100.searchRows, s1000.searchRows, s100.distinctCompanies, s1000.distinctCompanies], [100, 100, 90, 90]);
  assertEquals(s100.actualFixtureUsd, s1000.actualFixtureUsd);
  for (const s of rows) {
    assertEquals(s.qualified, 0, "industry is never proven: nothing is qualified");
    assert(s.actualFixtureUsd <= s.plannedWorstUsd + 1e-9);
    assert(s.ledger.every((x) => x === "settled"));
    assertEquals(s.starts, 2);
  }
});

Deno.test("SC2 · projection for 1,000 (NOT executable today): 10 search batches + ~950 records at fixture prices", () => {
  const batches = 10, rows = 1000, distinct = truth(universe(1000)).distinctPages;
  const search = batches * 0.001 + rows * 0.002, records = batches * 0.00005 + distinct * 0.004;
  if (Deno.env.get("SCALE_REPORT")) console.log("PROJECTED", JSON.stringify({ batches, rows, distinct, search: +search.toFixed(5), records: +records.toFixed(5), total: +(search + records).toFixed(5) }));
  assertEquals(distinct, 950);
  assertEquals(+(search + records).toFixed(5), 5.8105);
});

Deno.test("SC3 · a $0.25 ceiling: fewer rows are searched and recorded, actual ≤ approved, the shortfall is reported", async () => {
  const s = await measure(1000, 0.25);
  assert(s.plannedWorstUsd <= 0.25 && s.actualFixtureUsd <= s.plannedWorstUsd + 1e-9);
  assert(s.searchRows < 100);
  assertEquals(s.shortfall, 100);
});

Deno.test("SC4 · cancellation: a search outliving the request (202) is aborted; the next request reads its receipt — never a second start", async () => {
  const w = broadWorld({ universe: universe(100), deadlineMs: 30_000, apify: { plan: (a) => a === SEARCH_ACTOR ? { durationS: 900, items: [] } : null as never } });
  const p = await broadPlan(w, { allow_review_only: true });
  const first = await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true });
  assertEquals(first.status, 202, JSON.stringify(first.body).slice(0, 300));
  const key = [...w.base.entries.values()].map((e) => (e as unknown as { key: string }).key).find((k) => k.includes("company_search"))!;
  const ab = await abortRun(w.transport, w.runLedger, key);
  assertEquals(ab.aborted, true);
  const second = await broadRun(w, { plan: p.body.plan!, token: p.body.approval_token }, { allow_review_only: true });
  assertEquals(w.api.starts.filter((s) => s.actorId === SEARCH_ACTOR).length, 1, "the aborted run is adopted, not restarted");
  assert([200, 409].includes(second.status), String(second.status));
});

Deno.test("SC5 · no external provider request in the scale suite", () => { assertEquals(external, 0); globalThis.fetch = realFetch; });
