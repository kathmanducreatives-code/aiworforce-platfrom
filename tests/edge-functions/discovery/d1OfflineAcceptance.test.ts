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
import { handleStrategyRequest, type StrategyDeps } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { buildSignalAtlasHandoff } from "../../../supabase/functions/_shared/signalHandoff.ts";
import type { StrategyPlan } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { ACTOR_BUILDS } from "../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts";
import { usdToUnits } from "../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { AMERICANMAID, APIFY_REFUSALS, SECRET_MARKERS } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import { americanMaidRow, AM_ID, approveAndRun, leads, ledgerRows, NOW, plan, req, world, WS } from "./discoveryWorld.ts";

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

// ── H · LISA → ATLAS structured hand-off through the handler ───────────────────────────────

Deno.test("H1 · the hand-off is rebuilt server-side from the stored row: an unknown or other-workspace signal plans nothing", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const missing = await handleStrategyRequest(req({ action: "strategy_plan", signal_id: "00000000-0000-4000-8000-000000000000" }), w.d);
  assertEquals([missing.status, (missing.body as { code: string }).code], [404, "signal_not_found"]);
  assertEquals(w.api.starts.length, 0);
});

Deno.test("H2 · a signal that may not start discovery (contradicted, inactive, unread) is refused before planning, and buys nothing", async () => {
  for (const [label, mutate, code] of [
    ["contradicted", (r: Record<string, unknown>) => { (((r.normalized_value as Record<string, unknown>).lisa as Record<string, unknown>).verification as Record<string, unknown>).level = "contradicted"; }, "handoff_not_verified"],
    ["dismissed", (r: Record<string, unknown>) => { r.lifecycle_status = "dismissed"; }, "handoff_not_active"],
    ["never read", (r: Record<string, unknown>) => { delete ((r.normalized_value as Record<string, unknown>).lisa as Record<string, unknown>).facts; }, "handoff_not_verified"],
  ] as const) {
    const w = world({ lookup: [AMERICANMAID.exact] });
    const row = americanMaidRow() as unknown as Record<string, unknown>;
    mutate(row);
    const d = { ...w.d, loadSignal: () => Promise.resolve(row) } as unknown as StrategyDeps;
    const r = await handleStrategyRequest(req({ action: "strategy_plan" }), d);
    assertEquals([r.status, (r.body as { code: string }).code], [409, code], label);
    assertEquals(w.api.starts.length, 0, label);
  }
});

Deno.test("H3 · the plan carries the hand-off's identity honestly: grounded single source, not verified, the signal id bound", async () => {
  const w = world({ lookup: [AMERICANMAID.exact] });
  const r = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  const h = (r.body as { handoff: { signal_id: string; verification: { verified: boolean; basis: string } } }).handoff;
  assertEquals([h.signal_id, h.verification.verified, h.verification.basis], [AM_ID, false, "grounded_single_source"]);
});
