// LISA V2.2 · PROVIDER AND COST ACCEPTANCE (offline). The proposed hosted scan: 3 searches, ≤ 6 pages,
// ≤ $0.03 estimated model spend, ≤ $0.12 combined provider + model, the existing 12-request ceiling,
// no Apify / LeadOcean, no automatic retries. These tests prove the accounting and refusals hold it.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { RunCostMeter, estimateRun, type RunCaps } from "../../../../supabase/functions/_shared/lisa/costModel.ts";
import { firecrawlPageSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { runCaps, SEARCH_LIMIT, SOURCES_PER_QUERY } from "../../../../supabase/functions/lisa-monitor/handler.ts";

const NOW = new Date("2026-12-09T12:00:00Z");
const ENV: Record<string, string> = {
  LISA_SOURCE_READING_ENABLED: "true", LISA_RUN_MAX_REQUESTS: "12", LISA_RUN_MAX_USD: "1.00",
  LISA_RUN_MAX_PAGES: "6", LISA_RUN_MAX_MODEL_USD: "0.03", LISA_RUN_MAX_TOTAL_USD: "0.12",
};
const caps = (o: Record<string, string> = {}) => runCaps((k) => ({ ...ENV, ...o })[k]);

Deno.test("acceptance 1 · the settings parse to exactly the proposed caps; the combined cap is opt-in and fail-closed", () => {
  assertEquals(caps(), { max_requests: 12, max_usd: 1, max_pages: 6, max_model_usd: 0.03, max_total_usd: 0.12 });
  assertEquals(caps({ LISA_RUN_MAX_TOTAL_USD: "" }).max_total_usd, null, "unset → no combined cap (backward compatible)");
  assertEquals(caps({ LISA_RUN_MAX_TOTAL_USD: "abc" }).max_total_usd, 0, "malformed → 0: nothing paid runs");
  assertEquals(caps({ LISA_RUN_MAX_TOTAL_USD: "9" }).max_total_usd, 0, "above the $5 ceiling → 0");
  assertEquals(caps({ LISA_SOURCE_READING_ENABLED: "" }).max_pages, 0, "reading off → no pages, no model");
});

Deno.test("acceptance 2 · worst-case estimate for 3 searches + 6 pages: 9 requests, 18 credits, $0.09 provider + $0.03 model = $0.12 (fits)", () => {
  const e = estimateRun({ queries: 3, limit: SEARCH_LIMIT, sources: SOURCES_PER_QUERY, job_max_results: 0, now: NOW, caps: caps(), pages: 6 });
  assertEquals(e.provider_requests, 9);
  assertEquals(e.search_credits, 12, "2 credits per 10 results × 2 result lists (news + web) × 3 queries");
  assertEquals(e.scrape_credits, 6);
  assertEquals(e.provider_usd, 0.09, "18 credits at the worst documented rate $0.005");
  assertEquals(e.model_usd, 0.03);
  assertEquals(e.total_usd, 0.12);
  assert(e.within_caps, e.refusal ?? "");
  assertEquals(e.job_results, 0, "no Apify");
  const tight = estimateRun({ queries: 3, limit: SEARCH_LIMIT, sources: SOURCES_PER_QUERY, job_max_results: 0, now: NOW, caps: caps({ LISA_RUN_MAX_TOTAL_USD: "0.11" }), pages: 6 });
  assert(!tight.within_caps);
  assert(/combined per-run cap/.test(tight.refusal ?? ""), tight.refusal ?? "");
  const many = estimateRun({ queries: 7, limit: SEARCH_LIMIT, sources: SOURCES_PER_QUERY, job_max_results: 0, now: NOW, caps: caps(), pages: 6 });
  assert(/exceed the per-run cap 12/.test(many.refusal ?? ""), "13 requests never start");
});

Deno.test("acceptance 3 · the meter enforces every cap at reservation: requests 12, pages 6, model $0.03, combined $0.12", () => {
  const m = new RunCostMeter(caps() as RunCaps, NOW);
  // 3 searches at 4 credits worst case each.
  for (let i = 0; i < 3; i++) { const r = m.reserve("firecrawl_search", 4); assert(r.ok); m.settle(r.id, 4, true); }
  // 6 pages: each fits; a 7th is refused by the page cap.
  for (let i = 0; i < 6; i++) {
    const p = m.reserve("firecrawl_scrape", 1); assert(p.ok, `page ${i + 1}`);
    const mm = m.reserveModel(0.005); assert(mm.ok, `model ${i + 1}`);
    m.settle(p.id, 1, true); m.settleModel(mm.id, { sent: true, usd: 0.005 });
  }
  const p7 = m.reserve("firecrawl_scrape", 1);
  assert(!p7.ok && p7.reason === "run_page_cap");
  // Model: $0.03 spent; one more call is refused by the model cap.
  const m7 = m.reserveModel(0.001);
  assert(!m7.ok && m7.reason === "run_model_usd_cap");
  const s = m.summary();
  assertEquals([s.provider_requests, s.search_credits, s.scrape_credits, s.pages_read, s.model_calls], [9, 12, 6, 6, 6]);
  assertEquals([s.provider_usd, s.model_usd, s.total_usd], [0.09, 0.03, 0.12]);
});

Deno.test("acceptance 4 · the combined cap refuses a call that each separate cap would still allow", () => {
  const m = new RunCostMeter({ ...caps(), max_total_usd: 0.1 } as RunCaps, NOW);
  for (let i = 0; i < 3; i++) { const r = m.reserve("firecrawl_search", 4); m.settle((r as { id: string }).id, 4, true); }
  for (let i = 0; i < 6; i++) { const p = m.reserve("firecrawl_scrape", 1); m.settle((p as { id: string }).id, 1, true); }
  // $0.09 provider spent; a $0.02 model call fits the $0.03 model cap but not the $0.10 total.
  const x = m.reserveModel(0.02);
  assert(!x.ok && x.reason === "run_total_usd_cap", JSON.stringify(x));
  const y = m.reserveModel(0.009);
  assert(y.ok, "what still fits is allowed");
  // An unpriced model reply is charged at its reserved worst case, so the total still holds.
  m.settleModel((y as { id: string }).id, { sent: true, usd: null });
  assertEquals(m.summary().total_usd, 0.099);
  assert(m.summary().model_usd_worst_case);
});

Deno.test("acceptance 5 · requests: the 12-request ceiling counts open reservations too (no overshoot under concurrency)", () => {
  const m = new RunCostMeter({ max_requests: 12, max_usd: 1, max_pages: 20, max_model_usd: 0 }, NOW);
  const open = [];
  for (let i = 0; i < 12; i++) { const r = m.reserve("firecrawl_scrape", 1); assert(r.ok); open.push(r); }
  const r13 = m.reserve("firecrawl_search", 4);
  assert(!r13.ok && r13.reason === "run_request_cap");
});

Deno.test("acceptance 6 · Firecrawl contract (docs read 2026-12-09): one /v2/scrape call per page, never retried; PDFs never reach the model", async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const reply = (status: number, data: unknown) => Promise.resolve(new Response(JSON.stringify(data), { status }));
  let mode: "ok" | "pdf" | "500" | "408" = "ok";
  const fake = ((url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    if (mode === "500") return reply(500, {});
    if (mode === "408") return reply(408, {});
    if (mode === "pdf") return reply(200, { data: { markdown: "JVBERi0xLjcKJc...", metadata: { contentType: "application/pdf", statusCode: 200 } } });
    return reply(200, { data: { markdown: "# Plant\nText.", metadata: { statusCode: 200, sourceURL: "https://example.com/a" } } });
  }) as unknown as typeof fetch;
  const src = firecrawlPageSource("test-key", fake);
  const ok = await src.fetch("https://example.com/a", {});
  assertEquals([ok.status, ok.credits], ["ok", 1]);
  assertEquals(calls[0].url, "https://api.firecrawl.dev/v2/scrape");
  assertEquals(calls[0].body, { url: "https://example.com/a", formats: ["markdown"], onlyMainContent: true, parsers: [], blockAds: true, timeout: 20_000 });
  mode = "pdf";
  const pdf = await src.fetch("https://example.com/report", {});
  assertEquals([pdf.status, pdf.detail, pdf.markdown, pdf.credits], ["empty", "pdf_not_parsed", "", 1]);
  const before = calls.length;
  const pdfUrl = await src.fetch("https://example.com/annual-report.pdf", {});
  assertEquals([pdfUrl.status, pdfUrl.detail, pdfUrl.credits], ["refused", "pdf_not_read", 0]);
  assertEquals(calls.length, before, "a .pdf URL is never sent");
  mode = "500";
  const n = calls.length;
  const err = await src.fetch("https://example.com/b", {});
  assertEquals([err.status, calls.length - n], ["error", 1], "one attempt, no retry");
  mode = "408";
  const to = await src.fetch("https://example.com/c", {});
  assertEquals(to.status, "timeout");
});
