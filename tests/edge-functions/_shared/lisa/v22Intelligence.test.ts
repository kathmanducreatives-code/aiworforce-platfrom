// LISA V2.2 · intelligence-quality regressions. One block per confirmed defect from the 2026-12-09 audit,
// plus the cost, sanitisation, window, prompt-injection and ATLAS-reuse contracts. All offline: fixture
// search hits, fixture pages, a fake fact model (v22Fixtures.ts — Bayer/Framery pages are RECONSTRUCTED).
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import * as F from "./v22Fixtures.ts";
import { brainFrom, memoryStore } from "./lisaFixtures.ts";
import { assessCandidateName } from "../../../../supabase/functions/_shared/lisa/identity.ts";
import { extract } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { runPass, type PassResult } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget, fixturePageSource, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { RunCostMeter, estimateRun } from "../../../../supabase/functions/_shared/lisa/costModel.ts";
import { parseEventFacts } from "../../../../supabase/functions/_shared/lisa/eventFacts.ts";
import { groupObservations, refineGroups } from "../../../../supabase/functions/_shared/lisa/eventRefinement.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { containsContactData, recordArgs, redactContactData, rpcSignalStore, safeUrl } from "../../../../supabase/functions/_shared/lisa/persistence.ts";
import { watchFromPlan } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { weeklyDigest, type StoredSignalRow } from "../../../../supabase/functions/_shared/lisa/weekly.ts";
import { worstCaseModelUsd } from "../../../../supabase/functions/_shared/lisa/factModel.ts";
import { buildSignalAtlasHandoff, heldFacts, researchNeeds, signalBrief, type CanonicalSignalRow } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import { atlasReusePlan, launchPacketFor } from "../../../../supabase/functions/_shared/collab/atlasMissionLink.ts";
import { signalToAtlasHandoff } from "../../../../supabase/functions/_shared/collab/signalToAtlas.ts";
import { renderSignalTable } from "../../../../supabase/functions/_shared/orionWorkspaceFacts.ts";
import { buildMonitoringPlan, facilityTypesFrom } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { runCaps } from "../../../../supabase/functions/lisa-monitor/handler.ts";
import { gptStructured } from "../../../../supabase/functions/_shared/gptProvider.ts";
import { priceFor as creditCostFor } from "../../../../supabase/functions/_shared/creditPricing.ts";
import type { LisaSignal, SearchHit } from "../../../../supabase/functions/_shared/lisa/types.ts";

const BRAIN = brainFrom({ industries: ["Manufacturing"], geography: ["United States"] });
const ALL_PAGES = { [F.BAYER_URL]: F.BAYER_PAGE, [F.FRAMERY_URL]: F.FRAMERY_PAGE, [F.GOV_URL]: F.GOV_PAGE };
const ALL_FACTS = { [F.BAYER_URL]: F.BAYER_FACTS, [F.FRAMERY_URL]: F.FRAMERY_FACTS, [F.GOV_URL]: F.GOV_FACTS };
const caps = (over: Partial<{ max_pages: number; max_model_usd: number; max_requests: number }> = {}) =>
  ({ max_requests: 15, max_usd: 1, max_pages: 6, max_model_usd: 0.03, ...over });

async function scan(hits: SearchHit[], o: {
  pages?: Record<string, string>; facts?: Record<string, unknown>; reading?: boolean; meterCaps?: ReturnType<typeof caps>;
  model?: ReturnType<typeof F.fakeModel>; ledger?: number; cached?: Map<string, never>; subject?: typeof F.MARKET;
} = {}) {
  let first = true;
  const pages = fixturePageSource(o.pages ?? ALL_PAGES);
  const model = o.model ?? F.fakeModel(o.facts ?? ALL_FACTS);
  const meter = new RunCostMeter(o.meterCaps ?? caps(), F.NOW);
  const store = memoryStore();
  const r: PassResult = await runPass({ workspace_id: "ws", subject: o.subject ?? F.MARKET, brain: BRAIN, store,
    source: fixtureSource(() => { const h = first ? hits : []; first = false; return { hits: h, error: null, credits: 2 }; }),
    budget: countingBudget(30), now: F.NOW, method: "lisa_v2_on_demand", meter,
    reader: o.reading === false ? null : { pages, model, budget: countingBudget(o.ledger ?? 30), cached: o.cached },
    max_pages: (o.meterCaps ?? caps()).max_pages });
  return { r, pages, model, meter, store };
}
const byCompany = (r: PassResult, name: string) => r.signals.filter((s) => s.company_name === name);

// ── 1. malformed identities (Group, Energy, Technology, Slated, Oobotic, Trump Administration) ──
Deno.test("V2.2 identity · headline fragments are never canonical companies", () => {
  for (const [name, hint] of [["Group", "generic"], ["Energy", "generic"], ["Technology", "generic"], ["Slated", "generic"],
    ["Trump Administration", "government"], ["The Governor", "government"], ["Business Journal", "publisher"]] as const) {
    const a = assessCandidateName(name, { text: `${name} to open new plant in Texas.`, sourceDomain: "news.example" });
    assertEquals(a.status, "unresolved", name); assertEquals(a.role_hint, hint, name);
  }
  // A single unknown word that appears once and matches no domain is not a company ("Oobotic").
  assertEquals(assessCandidateName("Oobotic", { text: "Oobotic to build new plant in Ohio.", sourceDomain: "news.example" }).status, "unresolved");
  // …but it is when its own site publishes it, or the hit names it again.
  assertEquals(assessCandidateName("Oobotic", { text: "Oobotic to build new plant.", sourceDomain: "www.oobotic.com" }).status, "candidate");
  assertEquals(assessCandidateName("Acme Foods", { text: "Acme Foods opens plant.", sourceDomain: "news.example" }).status, "candidate");
});

Deno.test("V2.2 identity · a government announcement is kept for reading and resolved from the page body", async () => {
  const ex = extract(F.GOV_HITS[0], F.MARKET, "expansion");
  assertEquals(ex.observations.length, 1, "not rejected for its generic headline name");
  assertEquals(ex.observations[0].identity?.status, "unresolved");
  const { r } = await scan(F.GOV_HITS);
  assertEquals(r.signals.length, 1);
  const s = r.signals[0];
  assertEquals(s.company_name, "Kestrel Fabrication", "the prospect named in the body, not the announcer");
  assert(!/administration|governor/i.test(s.company_name));
  assertEquals(s.facts?.facts.find((f) => f.field === "announcer")?.value, "The Governor", "the announcer is kept as such");
});

Deno.test("V2.2 identity · an unresolved name with no reading (or no company fact) is dropped, never stored", async () => {
  const { r, store } = await scan(F.GOV_HITS, { reading: false });
  assertEquals(r.signals.length, 0); assertEquals(store.events.size, 0);
  assertEquals(r.counts.dropped.identity_unresolved, 1);
  const noCompany = await scan(F.GOV_HITS, { facts: { [F.GOV_URL]: { facts: [], inferred_triggers: [], unknown: [] } } });
  assertEquals(noCompany.r.signals.length, 0); assertEquals(noCompany.r.counts.dropped.identity_unresolved, 1);
});

// ── 2/4. Bayer: dates, duplicate, headcount and fit ──
Deno.test("V2.2 Bayer · two headlines about one project are ONE event; the read source supplies date and facts", async () => {
  const { r } = await scan(F.BAYER_HITS);
  const bayer = byCompany(r, "Bayer");
  assertEquals(bayer.length, 1, "site-in-New-Albany and plant-in-Ohio are the same project");
  const s = bayer[0];
  assertEquals(s.evidence.length, 3, "evidence from every source is preserved");
  assertEquals(s.event_date, "2026-10-02");
  assertEquals(s.company_domain, "bayer.com");
  assert(s.supersedes_keys?.some((k) => k.endsWith("plant-ohio-2026")), "the V2.1-style Ohio key is recorded as covered");
  const f = (field: string) => s.facts!.facts.filter((x) => x.field === field);
  assertEquals(f("employee_count")[0].value, 88000); assertEquals(f("employee_count")[0].scope, "global"); assertEquals(f("employee_count")[0].qualifier, "approximate");
  assertEquals(f("investment")[0].value, 2_200_000_000); assertEquals(f("investment")[0].unit, "USD");
  assertEquals(f("planned_jobs")[0].value, 600);
  assertEquals(f("planned_milestone").map((m) => [m.value, m.qualifier]), [["2031-01-01", "planned"], ["2034-01-01", "planned"]]);
  const a = s.assessment!;
  assertEquals(a.timing.status, "in_window");
  assertEquals(a.event_confidence.level, "high");
  assertEquals(a.icp_fit.status, "mismatch");
  assertEquals(a.prospect_status, "not_a_prospect", "88,000 employees worldwide is outside a 50–1000 target");
  assertEquals(s.relevance!.band !== "excluded", true, "the event can stay relevant while the company is not a prospect");
});

Deno.test("V2.2 Bayer · snippet-only (no reading) still merges the duplicate and never claims a fit", async () => {
  const { r } = await scan(F.BAYER_HITS, { reading: false });
  const bayer = byCompany(r, "Bayer");
  assertEquals(bayer.length, 1);
  assertEquals(bayer[0].assessment!.icp_fit.status, "pending");
  assertEquals(bayer[0].assessment!.prospect_status, "unqualified");
  assertEquals(bayer[0].assessment!.timing.status, "date_unconfirmed", "a relative provider date cannot prove the window");
});

// ── Framery: scope, qualifiers, window, implementation timeline ──
Deno.test("V2.2 Framery · US-team headcount is not company size; old announcement is outside a strict window", async () => {
  const { r } = await scan(F.FRAMERY_HITS);
  const [s] = byCompany(r, "Framery");
  assert(s, "kept (shown separately), not dropped as stale");
  const emp = s.facts!.facts.find((x) => x.field === "employee_count")!;
  assertEquals(emp.value, 30);
  assert(emp.scope !== "global" && emp.scope !== "company", `a claimed global scope on a US-team passage is not kept (${emp.scope})`);
  assertEquals(s.facts!.facts.find((x) => x.field === "investment")!.qualifier, "less_than");
  assertEquals(s.facts!.facts.find((x) => x.field === "investment")!.unit, "EUR", "the stated currency is kept, never converted");
  assertEquals(s.facts!.rejected.excerpt_not_in_page, 1, "the hallucinated 120 jobs are rejected");
  assert(!s.facts!.inferred_triggers.some((t) => t.trigger === "Hiring wave"), "an inference on a rejected fact is dropped");
  assertEquals(s.assessment!.timing.status, "before_window");
  assertEquals(s.assessment!.icp_fit.status, "pending");
  assertEquals(s.assessment!.prospect_status, "unqualified");
  assertStringIncludes(s.relevance!.why_now, "not evidence that the work is underway now");
  assertEquals(r.counts.timing?.before_window, 1);
});

Deno.test("V2.2 window · in strict mode no older, undated or approximate event is reported in_window", async () => {
  const undated: SearchHit = { url: "https://n.example/acme", kind: "news", published_at: null, title: "Acme Foods Opens New Plant in Ohio", description: "Acme Foods opened a new plant in Ohio." };
  const old: SearchHit = { url: "https://n.example/old", kind: "news", published_at: "2026-06-01", title: "Kestrel Metals Opens New Plant in Texas", description: "Kestrel Metals opened a new plant in Texas." };
  const { r } = await scan([undated, old], { reading: false });
  for (const s of r.signals) assert(s.assessment!.timing.status !== "in_window", `${s.company_name}: ${s.assessment!.timing.status}`);
  assertEquals(r.signals.find((s) => s.company_name === "Acme Foods")!.assessment!.timing.status, "date_unknown");
  assertEquals(r.signals.find((s) => s.company_name === "Kestrel Metals")!.assessment!.timing.status, "before_window");
  assertEquals(r.signals[0].window?.days, 90, "the requested window is carried with every event");
});

// ── conservative merging ──
Deno.test("V2.2 dedup · same company, city and year but different stated projects are NOT merged", () => {
  const hit = (url: string, title: string): SearchHit => ({ url, kind: "news", published_at: "2026-11-01", title, description: title });
  const obs = [
    ...extract(hit("https://a.example/1", "Kestrel Fabrication opens new plant in Dayton, Ohio"), F.MARKET, "expansion").observations,
    ...extract(hit("https://b.example/2", "Kestrel Fabrication opens new office in Dayton, Ohio"), F.MARKET, "expansion").observations,
  ];
  const groups = groupObservations(F.MARKET, obs, F.NOW.toISOString());
  assertEquals(groups.length, 2, "snippet-only: a plant and an office are different events");
  const read = (url: string, amount: number) => {
    const text = `Kestrel Fabrication will invest $${amount} million in a new manufacturing plant in Dayton, Ohio.`;
    return parseEventFacts({ facts: [
      { field: "event_type", value: "new_manufacturing_facility", excerpt: text },
      { field: "investment", value: amount * 1e6, unit: "USD", excerpt: text },
      { field: "facility_city", value: "Dayton", excerpt: text } ] },
      { text, url, host: "h", truncated: false, source_class: "independent_reporting", read_at: F.NOW.toISOString(), model: "m" });
  };
  // Both sources, once read, describe a Dayton manufacturing plant, but with different investments: two projects.
  const conflicting = refineGroups(F.MARKET, groups, new Map([[groups[0].key, read("https://a.example/1", 40)], [groups[1].key, read("https://b.example/2", 95)]]), F.NOW.toISOString());
  assertEquals(conflicting.groups.length, 2);
  assertEquals(conflicting.refused_merges.length, 1);
  assertStringIncludes(conflicting.refused_merges[0], "different stated investments");
  // The same statement from both sources: one project, evidence from both kept.
  const fresh = groupObservations(F.MARKET, obs, F.NOW.toISOString());
  const agreeing = refineGroups(F.MARKET, fresh, new Map([[fresh[0].key, read("https://a.example/1", 40)], [fresh[1].key, read("https://b.example/2", 40)]]), F.NOW.toISOString());
  assertEquals(agreeing.groups.length, 1); assertEquals(agreeing.groups[0].obs.length, 2);
});

// ── manufacturing vs distribution ──
Deno.test("V2.2 scope · manufacturing plans never ask for warehouses; a warehouse is never a manufacturing fact", () => {
  const manu = planQueries(F.MARKET, collectContext(BRAIN, F.NOW, F.MARKET)).map((q) => q.query);
  assert(!manu.some((q) => /distribution|warehouse/i.test(q)), manu.join(" | "));
  assert(manu.every((q) => /manufacturer/.test(q)), "industry-specific phrasing");
  assertEquals(planQueries(F.MARKET, collectContext(BRAIN, F.NOW, F.MARKET))[0].window_days, 90, "the requested window, not the category default");
  const dist = { ...F.MARKET, scope: { industries: ["Distribution"], geographies: ["United States"] } };
  assert(planQueries(dist, collectContext(BRAIN, F.NOW, dist)).some((q) => /distribution center/i.test(q.query)));
  const r = parseEventFacts({ facts: [{ field: "event_type", value: "new_manufacturing_facility", excerpt: "The company will open a new 200,000-square-foot distribution center in Fort Wayne." }] },
    { text: "The company will open a new 200,000-square-foot distribution center in Fort Wayne.", url: "u", host: "h", truncated: false, source_class: "other", read_at: "", model: null });
  assertEquals(r.facts.length, 0, "no manufacturing vocabulary for a distribution-centre passage");
  const r2 = parseEventFacts({ facts: [{ field: "event_type", value: "manufacturing_capacity_expansion", excerpt: "The company will add a new warehouse to expand capacity in Fort Wayne." }] },
    { text: "The company will add a new warehouse to expand capacity in Fort Wayne.", url: "u", host: "h", truncated: false, source_class: "other", read_at: "", model: null });
  assertEquals(r2.facts.length, 0); assertEquals(r2.rejected.event_type_contradicted, 1, "a warehouse with 'capacity' is still not manufacturing");
});

Deno.test("V2.2 scope · a distribution site on a plants-only request is a confirmed mismatch, not a prospect", async () => {
  const url = "https://www.fastco.example/news/fort-wayne";
  const hit: SearchHit = { url, kind: "web", published_at: "2026-11-15", title: "Midwest Fasteners opens new distribution center in Fort Wayne, Indiana", description: "Midwest Fasteners opens a new distribution center in Fort Wayne, Indiana." };
  const page = "FORT WAYNE, Ind., November 15, 2026 – Midwest Fasteners today opened a new distribution center in Fort Wayne, Indiana. Midwest Fasteners employs 300 people company-wide.";
  const facts = { facts: [
    { field: "company_name", value: "Midwest Fasteners", excerpt: "Midwest Fasteners today opened a new distribution center in Fort Wayne, Indiana." },
    { field: "event_type", value: "distribution_or_warehouse", excerpt: "Midwest Fasteners today opened a new distribution center in Fort Wayne, Indiana." },
    { field: "facility_region", value: "Indiana", excerpt: "a new distribution center in Fort Wayne, Indiana." } ] };
  const { r } = await scan([hit], { pages: { [url]: page.padEnd(240, " ") }, facts: { [url]: facts } });
  const s = r.signals[0];
  assertEquals(s.assessment!.prospect_status, "not_a_prospect");
  assertStringIncludes(s.assessment!.icp_fit.mismatches.join(" "), "warehouse/distribution");
});

// ── 8. sanitisation false positives, field by field ──
Deno.test("V2.2 sanitisation · digit-heavy URLs and timelines are kept; contact data is redacted per field", async () => {
  assertEquals(redactContactData("Milestones in 2026, 2031 and 2034; also 2026 2031 2034."), "Milestones in 2026, 2031 and 2034; also 2026 2031 2034.");
  assertEquals(redactContactData("See https://news.example/2026-10-02-1234567 today"), "See https://news.example/2026-10-02-1234567 today");
  assertEquals(redactContactData("Call +1 (412) 555-0175 or write media.us@bayer.example"), "Call [redacted] or write [redacted]");
  assertEquals(safeUrl("https://x.example/a/2026-10-02-1234567?utm_source=n&email=a@b.example&token=zz&page=2"), "https://x.example/a/2026-10-02-1234567?utm_source=n&page=2");
  const { r } = await scan(F.FRAMERY_HITS);
  const s = r.signals[0] as LisaSignal;
  s.title = "Framery plans 2026 2031 2034 timeline — https://www.framery.com/en/news/2026-04-21-1234567";
  const args = await recordArgs(s);
  assert(!containsContactData(args.p_event.normalized_value), "nothing left to redact");
  assertStringIncludes(JSON.stringify(args), "2026-04-21-1234567");
  // No whole-event refusal: the RPC is called even when a page quoted a phone number.
  const bayer = (await scan(F.BAYER_HITS)).r.signals[0];
  let called = 0;
  const out = await rpcSignalStore({ rpc: (_fn, a) => { called++; assert(!JSON.stringify(a).includes("555-0175")); return Promise.resolve({ data: { status: "new", event_id: "e1" }, error: null }); } }).record(bayer);
  assertEquals(called, 1); assertEquals(out.status, "new");
});

// ── untrusted pages ──
Deno.test("V2.2 untrusted page · injected instructions never become facts", async () => {
  const { r } = await scan(F.GOV_HITS);
  const s = r.signals[0];
  assertEquals(s.facts!.rejected.instruction_text, 1);
  assertEquals(s.facts!.facts.filter((f) => f.field === "employee_count").map((f) => f.value), [420]);
  assertEquals(s.assessment!.icp_fit.confirmed.some((c) => c.includes("420")), true);
});

// ── cost controls: hard page cap, estimated model cap, no retries, ledger, cache, default off ──
Deno.test("V2.2 cost · the page cap is hard and reading stops when it is reached", async () => {
  const { r, pages, model } = await scan([...F.BAYER_HITS, ...F.FRAMERY_HITS, ...F.GOV_HITS], { meterCaps: caps({ max_pages: 1 }) });
  assertEquals(pages.fetched.length, 1); assertEquals(model.calls.length, 1);
  assertEquals(r.counts.cost!.pages_read, 1);
  assertEquals(r.counts.reading!.planned, 1);
  assertEquals(r.counts.reading!.deferred, 3, "the other three candidates are counted as deferred, not read");
  // The meter itself refuses a page past the cap (a second guard behind the shortlist).
  const m = new RunCostMeter(caps({ max_pages: 1 }), F.NOW);
  const a = m.reserve("firecrawl_scrape", 1); assert(a.ok); m.settle(a.id, 1, true);
  const b = m.reserve("firecrawl_scrape", 1); assert(!b.ok); assertEquals(b.reason, "run_page_cap");
});

Deno.test("V2.2 cost · the model budget is reserved at worst case BEFORE the call; over budget → no call", async () => {
  const model = F.fakeModel(ALL_FACTS, { worst: 0.02, usd: 0.02 });
  const { r, pages } = await scan([...F.BAYER_HITS, ...F.GOV_HITS], { model, meterCaps: caps({ max_model_usd: 0.03 }) });
  assertEquals(model.calls.length, 1, "the second $0.02 worst case does not fit in $0.03");
  // The check happens BEFORE the page is bought: no page is paid for that the model budget cannot read.
  assertEquals(r.counts.reading!.stopped, "model_budget_before_page");
  assertEquals(pages.fetched.length, 1, "the second page is never fetched");
  assert((r.counts.cost!.model_usd ?? 1) <= 0.03);
  const unpriced = F.fakeModel(ALL_FACTS, { worst: null });
  const u = await scan(F.GOV_HITS, { model: unpriced });
  assertEquals(unpriced.calls.length, 0, "an unpriced model is refused (fail-closed)");
  assertEquals(u.r.counts.reading!.stopped, "model_budget_before_page");
  assertEquals(u.pages.fetched.length, 0, "and no page is bought for it");
});

Deno.test("V2.2 cost · a failed model call is not retried; a ledger refusal stops all reading", async () => {
  const failing = F.fakeModel(ALL_FACTS, { fail: "provider_unavailable" });
  const { r } = await scan(F.GOV_HITS, { model: failing });
  assertEquals(failing.calls.length, 1); assertEquals(r.counts.reading!.model_failures.provider_unavailable, 1);
  assertEquals(r.counts.cost!.model_usd, 0.004, "an unpriced failed reply is counted at its reserved worst case");
  const refused = await scan([...F.BAYER_HITS, ...F.GOV_HITS], { ledger: 0 });
  assertEquals(refused.pages.fetched.length, 0); assert(refused.r.counts.reading!.stopped!.startsWith("platform:"));
});

Deno.test("V2.2 cost · held facts are reused: no page read and no model call for a cached URL", async () => {
  const first = await scan(F.GOV_HITS);
  const cached = new Map([[F.GOV_URL.replace("https://", "https://"), first.r.signals[0].facts!]]) as unknown as Map<string, never>;
  const { normalizeUrl } = await import("../../../../supabase/functions/_shared/lisa/sourceQuality.ts");
  const keyed = new Map([[normalizeUrl(F.GOV_URL)!, first.r.signals[0].facts!]]) as unknown as Map<string, never>;
  void cached;
  const again = await scan(F.GOV_HITS, { cached: keyed });
  assertEquals(again.pages.fetched.length, 0); assertEquals(again.model.calls.length, 0);
  assertEquals(again.r.counts.reading!.cache_hits, 1);
  assertEquals(again.r.signals[0].company_name, "Kestrel Fabrication");
});

Deno.test("V2.2 cost · source reading is OFF unless explicitly enabled; then 6 pages / $0.03", () => {
  assertEquals(runCaps(() => undefined).max_pages, 0);
  assertEquals(runCaps(() => undefined).max_model_usd, 0);
  const on = runCaps((k) => (k === "LISA_SOURCE_READING_ENABLED" ? "true" : undefined));
  assertEquals([on.max_pages, on.max_model_usd], [6, 0.03]);
  const bad = runCaps((k) => ({ LISA_SOURCE_READING_ENABLED: "true", LISA_RUN_MAX_PAGES: "500", LISA_RUN_MAX_MODEL_USD: "nope" } as Record<string, string>)[k]);
  assertEquals([bad.max_pages, bad.max_model_usd], [0, 0], "a malformed cap is the strictest value");
  const e = estimateRun({ queries: 2, limit: 5, sources: 2, job_max_results: 0, now: F.NOW, caps: on, pages: 6 });
  assertEquals([e.search_credits, e.scrape_credits, e.provider_requests, e.model_usd], [8, 6, 8, 0.03]);
  assertEquals(creditCostFor("signal_source_read"), 1, "its own platform capability");
});

Deno.test("V2.2 cost · the shared model client sends ONE request when asked not to retry", async () => {
  let n = 0;
  const r = await gptStructured({ purpose: "evidence_extraction", system: "s", user: "u", model: "gpt-5.6-luna", noTransientRetry: true }, {
    readEnv: (k) => (k === "OPENAI_API_KEY" ? "test" : undefined), sleep: () => Promise.resolve(),
    fetch: () => { n++; return Promise.resolve({ ok: false, status: 503, text: () => Promise.resolve("unavailable") }); } });
  assertEquals(r.ok, false); assertEquals(n, 1);
  assert(worstCaseModelUsd("gpt-5.6-luna", 30_000, 1800, F.NOW)! < 0.005, "a full 12k-char page fits the budget many times");
});

// ── plan: window, facility scope, four units ──
Deno.test("V2.2 plan · the requested window and facility scope are stored and reach the run", () => {
  const request = { parts: [{ objective: "monitor", subject: { filters: [], references: [] }, requirements: [{ event: "expansion", subject: "company", phrase: "manufacturing expansion", recency_days: 90 }] }] };
  const draft = buildMonitoringPlan({ request: request as never, message: "Find US manufacturing companies that announced manufacturing expansions within the last 90 days",
    targeting: { industries: ["Manufacturing"], locations: ["United States"], excluded_industries: [], company_size: { min: 50, max: 1000 } } as never,
    readiness: { lisa: true, jobs: false, fixture_mode: false, source_reading: true } });
  assert(draft.ok);
  // A plant-only scope admits a mixed-use site only when its source states production there.
  assertEquals(draft.plan.scope, { window_days: 90, facility_types: ["plant"], instructions_version: "lisa-instructions-2", category_basis: "asked",
    mixed_use_policy: "manufacturing_confirmed", mixed_use_requires_manufacturing: true });
  const u = draft.plan.estimated_usage;
  assertEquals([u.max_source_reads_per_scan, u.max_model_usd_per_scan], [6, 0.03]);
  assertEquals(u.max_credits_per_scan, u.max_searches_per_scan + 6, "platform credits: searches + reads");
  assert((u.max_firecrawl_credits_per_scan ?? 0) > u.max_searches_per_scan, "Firecrawl credits are shown apart");
  const off = buildMonitoringPlan({ request: request as never, message: "x", targeting: { industries: ["Manufacturing"], locations: [], excluded_industries: [] } as never,
    readiness: { lisa: true, jobs: false, fixture_mode: false } });
  assert(off.ok); assertEquals(off.plan.estimated_usage.max_source_reads_per_scan, 0);
  assertEquals(facilityTypesFrom("new warehouse and distribution centers"), ["distribution_center"]);
  const w = watchFromPlan({ id: "p", workspace_id: "ws", kind: "icp", status: "approved", title: "t", signal_categories: ["expansion"],
    target: { industries: ["Manufacturing"], locations: ["United States"], company_size: { min: 50, max: 1000 }, scope: { window_days: 90, facility_types: ["plant"] } } });
  assert(w.ok);
  assertEquals(w.watch.scope, { industries: ["Manufacturing"], geographies: ["United States"], window_days: 90, facility_types: ["plant"], company_size: { min: 50, max: 1000 } });
});

// ── shared evidence: ATLAS and ORION reuse LISA's facts (no paid call anywhere below) ──
async function storedRow(s: LisaSignal, id: string): Promise<CanonicalSignalRow & StoredSignalRow> {
  const a = await recordArgs(s);
  const ev = a.p_event as Record<string, unknown>;
  return { id, workspace_id: "ws", signal_type: String(ev.signal_type), lifecycle_status: "active", verification_status: "self_reported",
    confidence: "high", occurred_at: ev.occurred_at as string, occurred_at_basis: ev.occurred_at_basis as string, observed_at: F.NOW.toISOString(),
    source_url: ev.source_url as string, subject_type: "company", subject_key: String(ev.subject_key), provider: "fixture-real",
    dedupe_key: String(ev.dedupe_key), normalized_value: ev.normalized_value as Record<string, unknown>,
    evidence: a.p_evidence.map((e) => ({ url: e.source_url as string, excerpt: null, source_type: "company_site" })) };
}

Deno.test("V2.2 shared evidence · ATLAS reuses held facts and plans research only for what is missing", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("no network call is allowed in the reuse path"); };
  try {
    const kestrel = await storedRow((await scan([...F.GOV_HITS, F.KESTREL_NEWS_HIT])).r.signals[0], "k1");
    const held = heldFacts(kestrel)!;
    assertEquals(held.facts.employee_count.value, 420);
    assertEquals(held.facts.facility_city.value, "Dayton");
    assert(held.facts.employee_count.excerpt.length > 0 && held.facts.employee_count.source_url.startsWith("https://"));
    const needs = researchNeeds(kestrel, F.NOW).map((n) => `${n.field}:${n.reason}`);
    assertEquals(needs, ["company_domain:missing", "facility_country:missing", "industry:missing"], "never employee count, city, event type or date");
    const h = signalToAtlasHandoff(kestrel, "ws", null, "fp");
    assert(h.ok);
    const plan = atlasReusePlan(h.handoff.payload as unknown as Record<string, unknown>)!;
    assert(plan.reuse.some((x) => x.field === "employee_count" && x.value === 420));
    assert(!plan.research.some((n) => n.field === "employee_count"));
    assertEquals(plan.paid_research_needed, true);
    // The launch packet tells ATLAS what is known and what to research.
    const packet = launchPacketFor({ id: "h1", kind: "atlas_research", status: "approved", signal_ids: ["k1"], company: { name: "Kestrel Fabrication" },
      decided_at: null, payload: { ...(h.handoff.payload as unknown as Record<string, unknown>), prefilled_mission: { query: "Research Kestrel Fabrication" } } });
    assert(packet.ok);
    assertStringIncludes(packet.packet.message, "reuse, do not re-buy");
    assertStringIncludes(packet.packet.message, "Research only: company domain (missing); facility country (missing); industry (missing)");
    // A brief for ORION/ATLAS carries the same facts and a pending (never confirmed) prospect status.
    const brief = signalBrief(kestrel, { size: { min: 50, max: 1000 } });
    assertEquals(brief.prospect?.status, "unqualified");
    assertEquals(brief.held_facts?.facts.planned_jobs.value, 250);
    assert(!brief.qualification_gaps.some((g) => g.startsWith("employee count unknown")), "the held company headcount closes that gap");
  } finally { globalThis.fetch = realFetch; }
});

Deno.test("V2.2 shared evidence · a confirmed mismatch blocks the ATLAS handoff; partial scope is a research need", async () => {
  const bayer = await storedRow((await scan(F.BAYER_HITS)).r.signals[0], "b1");
  const refused = buildSignalAtlasHandoff(bayer, "ws", null);
  assert(!refused.ok); assertEquals(refused.reason, "icp_mismatch");
  const framery = await storedRow((await scan(F.FRAMERY_HITS)).r.signals[0], "f1");
  assertEquals(researchNeeds(framery, F.NOW).find((n) => n.field === "employee_count")?.reason, "partial_scope");
  assert(signalBrief(framery).qualification_gaps.some((g) => g.includes("company-wide employee count unknown")));
});

Deno.test("V2.2 backward compatibility · a V2.1 row (no facts) reads exactly as before, with every field a research need", () => {
  const v21: CanonicalSignalRow = { id: "old", workspace_id: "ws", signal_type: "geographic_expansion", lifecycle_status: "active",
    verification_status: "self_reported", source_url: "https://x.example/a", occurred_at: null, occurred_at_basis: "unknown",
    normalized_value: { lisa: { schema: "lisa-v2.1", company: { name: "Group", domain: null }, verification: { level: "self_reported" }, relevance: { band: "high", score: 70, reasons: [] } } } };
  assertEquals(heldFacts(v21), null);
  assert(researchNeeds(v21, F.NOW).every((n) => n.reason === "ungrounded"));
  assertEquals(signalBrief(v21).prospect, null);
});

Deno.test("V2.2 readers · ORION's table and the weekly digest separate prospect status and timing; superseded V2.1 rows are hidden", async () => {
  const signals = (await scan([...F.BAYER_HITS, ...F.FRAMERY_HITS, ...F.GOV_HITS])).r.signals;
  const rows = await Promise.all(signals.map((s, i) => storedRow(s, `r${i}`)));
  const table = renderSignalTable(rows as never, rows.length, F.NOW).fact.text;
  assertStringIncludes(table, "prospect: NOT a prospect (confirmed ICP mismatch)");
  assertStringIncludes(table, "prospect: unqualified (ICP fit pending — not a confirmed fit)");
  assertStringIncludes(table, "timing: before window");
  // A V2.1 duplicate stored under the covered key.
  const bayerRow = rows.find((r) => (r.normalized_value as { lisa: { company: { name: string } } }).lisa.company.name === "Bayer")!;
  const oldKey = ((bayerRow.normalized_value as { lisa: { supersedes_keys: string[] } }).lisa.supersedes_keys)[0];
  const v21 = { ...rows.find((r) => r.id !== bayerRow.id)!, id: "v21", dedupe_key: oldKey };
  const d = weeklyDigest("ws", [...rows, v21] as StoredSignalRow[], BRAIN, F.NOW);
  assertEquals(d.excluded.superseded, 1);
  assertEquals(d.excluded.not_a_prospect, 1, "Bayer");
  assert(!d.items.some((i) => i.company === "Framery"), "outside the requested window: not a weekly item");
});
