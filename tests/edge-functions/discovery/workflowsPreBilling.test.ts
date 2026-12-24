// PRE-BILLING WORKFLOWS (2026-12-23, offline, $0). Three end-to-end chains through the REAL
// components — LISA's pass, the record RPC's arguments, lead-pipeline's handler on the ledgered
// Apify path, ORION's membership-checked retrieval + D2 read model + cards — with every network
// edge replaced: recorded search responses, a fake Apify API, a recorded model reading, an in-memory
// database. Each test COUNTS provider and model calls, and fails if anything reaches the network.
//
//   A · signal-first   LISA → persist → ATLAS resolve (D1) → D2 → ORION
//   B · lead-first     ATLAS (D1) → canonical identity → LISA research (approved) → ORION
//   C · executive      ORION request → Brain → stored leads + signals → assessment → cards
//
// All companies are synthetic (.example); nothing here is market intelligence.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { runPass, collectContext } from "../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget, fixturePageSource, fixtureSource } from "../../../supabase/functions/_shared/lisa/providers.ts";
import { RunCostMeter } from "../../../supabase/functions/_shared/lisa/costModel.ts";
import { fakeModel } from "../_shared/lisa/v22Fixtures.ts";
import { planQueries } from "../../../supabase/functions/_shared/lisa/collectors.ts";
import { recordArgs } from "../../../supabase/functions/_shared/lisa/persistence.ts";
import type { LisaSignal, SearchHit, WatchSubject } from "../../../supabase/functions/_shared/lisa/types.ts";
import type { CanonicalSignalRow } from "../../../supabase/functions/_shared/canonicalSignals.ts";
import { loadOrionEvidenceDigest } from "../../../supabase/functions/_shared/orionEvidenceContext.ts";
import { loadWorkspaceFacts } from "../../../supabase/functions/_shared/orionWorkspaceFacts.ts";
import { renderRecommendations, checkRecommendationAnswer, whyNowText } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { handleStrategyRequest } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { AMERICANMAID } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import { brainFrom, memoryStore } from "../_shared/lisa/lisaFixtures.ts";
import { AM_ID, americanMaidRow, approveAndRun, ledgerRows, NOW, plan, PROFILE, req, world, WS, type W } from "./discoveryWorld.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown) => (v && typeof v === "object" ? v as Row : {});
const USER = "11111111-0000-4000-8000-0000000000d1";
const OTHER_WS = "bbbbbbbb-0000-4000-8000-0000000000b2";
const BRAIN = { ...PROFILE, buyer_personas: ["Head of Operations"], goals: { q1: "Win Midwest plastics processors" } };

// ── the network guard: nothing in these chains may reach a real host ──────────────────────────────
async function offline<T>(fn: () => Promise<T>): Promise<{ value: T; network: string[] }> {
  const real = globalThis.fetch;
  const network: string[] = [];
  globalThis.fetch = ((u: unknown) => { network.push(String(u)); return Promise.reject(new Error(`offline: ${String(u)}`)); }) as typeof fetch;
  try { return { value: await fn(), network }; } finally { globalThis.fetch = real; }
}

// ── an in-memory database that filters by column (workspace isolation is real) ────────────────────
function memoryDb(tables: Record<string, Row[]>) {
  const reads: string[] = [];
  return { reads, from(t: string) {
    reads.push(t);
    let rows = [...(tables[t] ?? [])];
    // A chainable fake PostgREST builder; the caller hands it over `as never`.
    const q: Record<string, unknown> = { select() { return q; }, order() { return q; }, gte() { return q; }, not() { return q; },
      in(c: string, v: unknown[]) { rows = rows.filter((r) => v.includes(r[c])); return q; },
      eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
      limit(n: number) { rows = rows.slice(0, n); return q; }, range() { return q; },
      maybeSingle() { return Promise.resolve({ data: rows[0] ?? null, error: null }); },
      then(res: (v: unknown) => unknown) { return Promise.resolve({ data: rows, error: null }).then(res); } };
    return q;
  } };
}

// ── LISA, recorded: one pass, the stored events and the search calls it made ──────────────────────
// The original page LISA reads for the event (recorded), and the extraction a model returns for it
// (recorded; every fact is validated against the page text by LISA's own grounding check).
const AM_URL = "https://plastics-weekly.example/americanmaid-fort-scott";
const AM_PAGE = `# AmericanMaid Plastics Inc. opens new manufacturing plant in Fort Scott, Kansas

FORT SCOTT, Kan., November 10, 2026 – AmericanMaid Plastics Inc. today opened a new injection molding manufacturing plant in Fort Scott, Kansas.
AmericanMaid Plastics Inc. is a plastic housewares processing company.`;
const fact = (field: string, value: unknown, excerpt: string, precision: string | null = null) => ({ field, value, unit: null, scope: null, precision, what: null, entity: null, excerpt });
const AM_FACTS = { facts: [
  fact("company_name", "AmericanMaid Plastics Inc.", "AmericanMaid Plastics Inc. today opened a new injection molding manufacturing plant in Fort Scott, Kansas."),
  fact("industry", "plastic housewares processing", "AmericanMaid Plastics Inc. is a plastic housewares processing company."),
  fact("event_type", "new_manufacturing_facility", "AmericanMaid Plastics Inc. today opened a new injection molding manufacturing plant in Fort Scott, Kansas."),
  fact("announcement_date", "2026-11-10", "FORT SCOTT, Kan., November 10, 2026 – AmericanMaid Plastics Inc. today opened a new injection molding manufacturing plant in Fort Scott, Kansas.", "day"),
  fact("facility_city", "Fort Scott", "a new injection molding manufacturing plant in Fort Scott, Kansas."),
  fact("facility_region", "Kansas", "a new injection molding manufacturing plant in Fort Scott, Kansas."),
], inferred_triggers: [], unknown: [] };

async function lisaPass(subject: WatchSubject, hits: SearchHit[], ws = WS, pages: Record<string, string> = { [AM_URL]: AM_PAGE }, facts: Record<string, unknown> = { [AM_URL]: AM_FACTS }) {
  const brain = { ...brainFrom({ industries: ["Manufacturing"], geography: ["United States"] }), workspace_id: ws };
  const first = new Map<string, string>();
  for (const p of planQueries(subject, collectContext(brain, NOW(), subject))) if (!first.has(p.category)) first.set(p.category, p.query);
  const searches: string[] = [];
  const store = memoryStore();
  const model = fakeModel(facts);
  const r = await runPass({ workspace_id: ws, subject, brain, store, budget: countingBudget(100), now: NOW(), method: "lisa_v2_on_demand", timeout_ms: 50,
    meter: new RunCostMeter({ max_requests: 12, max_usd: 1, max_pages: 3, max_model_usd: 0.03 }, NOW()),
    reader: { pages: fixturePageSource(pages), model, budget: countingBudget(30) }, max_pages: 3,
    source: fixtureSource((q) => { searches.push(q); return first.get("expansion") === q ? { hits, error: null, credits: 1 } : { hits: [], error: null, credits: 1 }; }) });
  return { r, events: [...store.events.values()], searches, modelReads: model.calls };
}
/** The canonical row the record RPC writes from LISA's arguments (the DB contract test pins the real SQL). */
async function persisted(e: LisaSignal, id: string): Promise<CanonicalSignalRow> {
  const a = await recordArgs(e);
  const level = obj(obj(a.p_event.normalized_value).lisa).verification as Row | undefined;
  return { id, workspace_id: a.p_workspace_id, ...a.p_event, account_id: null, lifecycle_status: "active", confidence: "low",
    verification_status: level?.level === "corroborated" ? "provider_verified" : "unverified" } as unknown as CanonicalSignalRow;
}
const AM_HIT: SearchHit = { url: AM_URL, kind: "news", published_at: "2026-11-10",
  title: "AmericanMaid Plastics Inc. opens new manufacturing plant in Fort Scott, Kansas",
  description: "AmericanMaid Plastics Inc. opens a new injection molding manufacturing plant in Fort Scott, Kansas." };
const MARKET: WatchSubject = { kind: "market", domain: null, name: "ICP: Manufacturing", origin: "icp", categories: ["expansion"], cadence_minutes: 10080 };

/** A D1 world whose hand-off signal is the row LISA just persisted (not a canned one). */
function d1With(row: CanonicalSignalRow | null): W {
  const w = world({ lookup: [AMERICANMAID.exact] });
  (w.d as unknown as { loadSignal: unknown }).loadSignal = (ws: string, id: string) => Promise.resolve(row && ws === row.workspace_id && id === row.id ? row : null);
  return w;
}
/** The saved D1 row as ORION's selects return it (retrieve.ts and orionWorkspaceFacts.ts aliases). */
function leadRow(saved: { account: Row; lead_candidate: Row }, ws = WS): Row {
  const ap = obj(obj(saved.lead_candidate.raw).agentory_pipeline);
  const acct = saved.account;
  return {
    id: "lead-wf-1", workspace_id: ws, account_id: "acct-wf-1", contact_id: null, status: saved.lead_candidate.status, fit_score: saved.lead_candidate.fit_score ?? null,
    reason: saved.lead_candidate.reason ?? null, next_action: null, created_at: "2026-12-23T12:00:00Z", signal_id: saved.lead_candidate.signal_id ?? null, plan_id: null,
    atlas_verdict: null, atlas_verified_at: null, atlas_verification_stale: null,
    d2_eligibility: obj(ap.statuses).qualification ?? null, d2_qualification_checks: obj(ap.qualification).checks ?? null, d2_verification_checks: null, d2_verification_facts: null,
    eligibility: obj(ap.statuses).qualification ?? null, rank_factors: obj(ap.rank).factors ?? null, qualification_checks: obj(ap.qualification).checks ?? null, verified_size: null,
    accounts: { name: acct.name, domain: acct.domain, linkedin_url: acct.linkedin_url ?? null, industry: acct.industry ?? null, employee_count: acct.employee_count ?? null },
  };
}
function workspaceTables(ws: string, leads: Row[], signals: CanonicalSignalRow[]): Record<string, Row[]> {
  return {
    workspace_members: [{ workspace_id: ws, user_id: USER, role: "owner" }],
    company_brain: [{ workspace_id: ws, profile: BRAIN, onboarding_completed: true, updated_at: "2026-12-01T00:00:00Z" }],
    lead_candidates: leads, signal_events: signals as unknown as Row[],
    accounts: leads.map((l) => ({ id: l.account_id, workspace_id: ws, ...obj(l.accounts), stage: null, location: null, created_at: "2026-12-23T12:00:00Z" })),
  };
}
const apifyStarts = (w: W) => (w.api as unknown as { starts: { created: boolean }[] }).starts.filter((s) => s.created).length;

Deno.test("A0 · a SYNTHETIC event LISA persisted can never start paid discovery: D1 answers a dry run, $0, no Apify start, no model call", async () => {
  const { value, network } = await offline(async () => {
    const l = await lisaPass(MARKET, [AM_HIT]);
    assertEquals(l.events.length, 1);
    assertEquals(l.modelReads, [AM_URL], "LISA read the one original page (recorded) and grounded its facts");
    const row = await persisted(l.events[0], AM_ID);
    assertEquals(row.occurred_at, "2026-11-10T00:00:00Z", "the source's date, not the observation date");
    const w = d1With(row);
    const r = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
    let run = null;
    if (r.status === 200) { const b = r.body as { plan: never; approval_token: unknown }; run = await approveAndRun(w, { plan: b.plan, token: b.approval_token }); }
    return { w, r, run };
  });
  assertEquals(network, []);
  const { w, r, run } = value;
  const text = JSON.stringify(run?.body ?? r.body);
  assertStringIncludes(text, "synthetic test fixture");
  assertStringIncludes(text, "nothing was bought");
  assertEquals(apifyStarts(w), 0, "no Apify start for synthetic evidence");
  assertEquals(w.written.length, 0, "nothing written as if it were real");
  assertEquals(w.modelCalls.length, 0);
});

Deno.test("A · signal-first: the stored event (approved replay row) starts D1, D1's record proves eligibility, ORION shows it with D2 apart — approved purchases only, zero network, zero model calls", async () => {
  const { value, network } = await offline(async () => {
    // 1. LISA's stored event: the approved replay of the TEST row (same record-RPC shape as A0's).
    const row = americanMaidRow();
    // 2. ATLAS: the hand-off is rebuilt from that stored row; the owner approves the priced plan.
    const w = d1With(row);
    const p = await plan(w);
    const run = await approveAndRun(w, p);
    assertEquals(run.status, 200, JSON.stringify(run.body).slice(0, 400));
    const saved = w.written[0] as unknown as { account: Row; lead_candidate: Row };
    assert(saved, "D1 saved the company");
    assertEquals(saved.lead_candidate.signal_id, AM_ID, "the lead names the event that started it");
    // 3. ORION reads both from the same workspace.
    const db = memoryDb(workspaceTables(WS, [leadRow(saved)], [row]));
    const d = await loadOrionEvidenceDigest(db as never, { workspaceId: WS, userId: USER, message: "Which companies should we approach from the plastics expansion?", now: NOW() });
    return { w, d, run, estimate: p.plan.estimate.apifyUsd };
  });
  assertEquals(network, [], "nothing reached the network");
  const { w, d, run, estimate } = value;
  assertEquals(w.modelCalls.length, 0, "the hand-off never asks the model");
  assert(run.body.spend.apifyUsd <= estimate, `spend ${run.body.spend.apifyUsd} within the approved ${estimate}`);
  assertEquals(apifyStarts(w), 2, "exactly the two approved steps: lookup + record");
  assert(ledgerRows(w).every((x) => x.workspaceId === WS && x.state === "settled"), JSON.stringify(ledgerRows(w)));
  const card = d!.recommendations![0];
  assert(card.assessment, "the D2 view reached the card");
  assertEquals(card.assessment!.eligibility.status, "eligible");
  assertEquals(card.assessment!.product_fit.status, "not_assessed");
  assert(card.synthetic, "the fake company record (.example domain) keeps the card marked synthetic");
  assertEquals([card.why_now.date, card.why_now.date_basis], ["2026-11-10", "event"]);
  assertStringIncludes(whyNowText(card.why_now), "2026-11-10");
  assertFalse(/\bqualified lead\b|\bstrong fit\b/i.test(renderRecommendations(d!.recommendations!)));
  assertEquals(checkRecommendationAnswer(renderRecommendations(d!.recommendations!), d!.recommendations!).violations, []);
});

Deno.test("A · reuse: asking ORION again, or re-approving the same run, buys nothing new; LISA's re-run of the same pass is all duplicates", async () => {
  const { value, network } = await offline(async () => {
    const store = memoryStore();
    const brain = { ...brainFrom(), workspace_id: WS };
    const src = fixtureSource(() => ({ hits: [AM_HIT], error: null, credits: 1 }));
    const args = { workspace_id: WS, subject: MARKET, brain, store, budget: countingBudget(100), now: NOW(), method: "lisa_v2_scheduled" as const, timeout_ms: 50, source: src };
    const first = await runPass(args), again = await runPass(args);
    const row = americanMaidRow();
    const w = d1With(row);
    const p = await plan(w);
    await approveAndRun(w, p);
    const startsAfterFirst = apifyStarts(w);
    await approveAndRun(w, p); // the same approval again
    const db = memoryDb(workspaceTables(WS, [leadRow(w.written[0] as never)], [row]));
    const a1 = await loadOrionEvidenceDigest(db as never, { workspaceId: WS, userId: USER, message: "Who should we approach?", now: NOW() });
    const a2 = await loadOrionEvidenceDigest(db as never, { workspaceId: WS, userId: USER, message: "Who should we approach?", now: NOW() });
    return { first, again, w, startsAfterFirst, a1, a2 };
  });
  assertEquals(network, []);
  const { first, again, w, startsAfterFirst, a1, a2 } = value;
  assertEquals([first.counts.new, again.counts.new, again.counts.duplicate], [1, 0, 1], "LISA stores the event once");
  assertEquals(apifyStarts(w), startsAfterFirst, "the repeat approval replays the ledger: no second Apify start");
  assertEquals(w.written.length >= 1, true);
  assertEquals(JSON.stringify(a1!.recommendations), JSON.stringify(a2!.recommendations), "ORION reads stored evidence: same answer, no new work");
});

Deno.test("B · lead-first: a company ATLAS already holds gets a LISA research step that is priced and approval-gated; the approved scan reuses its canonical identity and ORION links the event", async () => {
  const { value, network } = await offline(async () => {
    // 1. ATLAS already resolved the company (a D1 run).
    const w = d1With(americanMaidRow());
    await approveAndRun(w, await plan(w));
    const saved = w.written[0] as unknown as { account: Row; lead_candidate: Row };
    // The lead as a lead-first record: no event attached yet.
    const lead = { ...leadRow(saved), signal_id: null };
    const before = await loadOrionEvidenceDigest(memoryDb(workspaceTables(WS, [lead], [])) as never, { workspaceId: WS, userId: USER, message: "What should we do next with AmericanMaid?", now: NOW() });
    // 2. The owner approves LISA research ON THE CANONICAL IDENTITY ATLAS stored (domain + name).
    const domain = String(obj(saved.account).domain);
    const tracked: WatchSubject = { kind: "tracked_company", domain, name: String(obj(saved.account).name), origin: "watchlist", categories: ["expansion"], cadence_minutes: 10080 };
    const scan = await lisaPass(tracked, [{ ...AM_HIT, url: `https://${domain}/news/fort-scott`, title: "AmericanMaid Plastics opens new manufacturing plant in Fort Scott, Kansas", description: "AmericanMaid Plastics opens a new manufacturing plant in Fort Scott, Kansas." }]);
    const row = scan.events.length ? await persisted(scan.events[0], "sig-lead-first") : null;
    const after = row ? await loadOrionEvidenceDigest(memoryDb(workspaceTables(WS, [lead], [row])) as never, { workspaceId: WS, userId: USER, message: "What should we do next with AmericanMaid?", now: NOW() }) : null;
    const facts = row ? await loadWorkspaceFacts(memoryDb(workspaceTables(WS, [lead], [row])) as never, { workspaceId: WS, message: "What do we know about AmericanMaid Plastics?", now: NOW() }) : null;
    return { w, before, scan, row, after, facts, domain, starts: apifyStarts(w) };
  });
  assertEquals(network, []);
  const { w, before, scan, row, after, facts, domain, starts } = value;
  // Before: ORION proposes research, never runs it.
  const step = before!.recommendations![0].next_action;
  assertEquals(before!.recommendations![0].why_now.date, null, "no event yet: no why-now date");
  assertEquals(step.department, "LISA", JSON.stringify(step));
  assert(step.requires_approval, "every next step waits for approval");
  assert(step.paid); assertStringIncludes(step.cost_note ?? "", "Firecrawl");
  // The approved scan searched for the canonical identity, not a new guess.
  assert(scan.searches.some((q) => q.toLowerCase().includes(domain) || q.toLowerCase().includes("americanmaid")), JSON.stringify(scan.searches));
  assert(row, "the scan stored the event");
  assertEquals(String(row!.subject_key), domain.replace(/[^a-z0-9]+/g, "-"), "the subject key is the canonical domain (slugged)");
  // After: the event is linked to the held company — by domain — without another ATLAS purchase.
  const n = facts!.named.find((x) => x.name.startsWith("AmericanMaid"))!;
  assertEquals(n.signals, 1);
  assertEquals(n.signals_matched_by, ["domain"]);
  assertEquals(apifyStarts(w), starts, "LISA research bought nothing from Apify");
  // The scanned source is synthetic (.example): it is linked as a stored fact, but NEVER becomes a
  // why-now (orionRecommendations.triggerFor drops synthetic signals) — no synthetic urgency.
  assertEquals(after!.recommendations![0].why_now.status, "none", "synthetic evidence never becomes a why-now");
  assert(scan.events[0].evidence.every((x) => new URL(x.url).hostname.endsWith(".example")));
});

Deno.test("C · executive: ORION's answer is built from this workspace's stored Brain, leads and signals only — another workspace's rows never appear, a non-member reads nothing, nothing is bought", async () => {
  const { value, network } = await offline(async () => {
    const row = americanMaidRow();
    const w = d1With(row);
    await approveAndRun(w, await plan(w));
    const mine = workspaceTables(WS, [leadRow(w.written[0] as never)], [row]);
    // Another workspace holds a company of the same name and its own event.
    const theirsRow = { ...row, id: "sig-other", workspace_id: OTHER_WS, source_url: "https://other.example/x" } as CanonicalSignalRow;
    const theirs = workspaceTables(OTHER_WS, [{ ...leadRow(w.written[0] as never, OTHER_WS), id: "lead-other", accounts: { name: "AmericanMaid Plastics", domain: "other-tenant.example" } }], [theirsRow]);
    const merged: Record<string, Row[]> = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) merged[k] = [...(mine[k] ?? []), ...(theirs[k] ?? [])];
    const db = memoryDb(merged);
    const exec = await loadOrionEvidenceDigest(db as never, { workspaceId: WS, userId: USER, message: "Give me the top opportunities this week and why.", now: NOW(), executive: true });
    const stranger = await loadOrionEvidenceDigest(db as never, { workspaceId: WS, userId: "99999999-0000-4000-8000-000000000099", message: "Give me the top opportunities.", now: NOW() });
    return { exec, stranger, w };
  });
  assertEquals(network, []);
  const { exec, stranger, w } = value;
  assertEquals(stranger, null, "a non-member reads nothing");
  const text = JSON.stringify(exec);
  assertFalse(text.includes("other-tenant.example") || text.includes("lead-other") || text.includes("sig-other"), "no cross-workspace leakage");
  const cards = exec!.recommendations!;
  assertEquals(cards.length, 1);
  assert(cards[0].why_it_matters.refs.length > 0, "every card cites stored evidence");
  assert(cards.every((c) => c.next_action.requires_approval), "nothing runs without approval");
  assertFalse(/\b(email|call|message|reach out)\b.*\b(sent|now)\b/i.test(renderRecommendations(cards)), "no contact is made or claimed");
  assertEquals(w.modelCalls.length, 0);
});
