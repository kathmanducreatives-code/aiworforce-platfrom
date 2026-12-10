// BOUNDED WEBSITE BATCHES (ATLAS provider readiness, 2026-12-10): companies are never assumed to
// fit in ONE website-reader run. Each run reads ≤100 pages (whole companies, ≤3 pages each); every
// batch is priced and counted against the same approval; a later batch's failure keeps what was read.
import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { apifyPageFetcher, checkBusinessModels } from "../../../../supabase/functions/_shared/leadPipeline/businessModelCheck.ts";
import { ledgeredInvoker, WEBSITE_COMPANIES_PER_RUN, WEBSITE_PAGES_WORST_USD, websiteRunsFor, websiteWorstUsd } from "../../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { estimate, type LeadPlan } from "../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { RunPending } from "../../../../supabase/functions/_shared/leadPipeline/runErrors.ts";
import { memoryLedger } from "../../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import type { ActorInvoker } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";

const NOW = () => new Date("2026-12-10T12:00:00Z");
const targets = (n: number) => Array.from({ length: n }, (_, i) => ({ companyKey: `c${i}`, domain: `co${i}.example` }));
type Call = { key: string; pages: number; maxItems: number };
/** Returns every page it is asked for, as the company's own words; can fail or stay pending on a batch. */
function crawler(o: { failOn?: string; pendingOn?: string } = {}) {
  const calls: Call[] = [];
  const invoke: ActorInvoker = (_actor, input, opts) => {
    const urls = (input.startUrls as { url: string }[]).map((u) => u.url);
    calls.push({ key: opts.idempotencyKey, pages: urls.length, maxItems: opts.maxItems });
    if (o.failOn && opts.idempotencyKey.endsWith(o.failOn)) return Promise.reject(new Error("apify 502"));
    if (o.pendingOn && opts.idempotencyKey.endsWith(o.pendingOn)) return Promise.reject(new RunPending("apify_website_content", "run-p", "RUNNING", WEBSITE_PAGES_WORST_USD));
    return Promise.resolve({ items: urls.map((url) => ({ url, text: `We build software for finance teams at ${new URL(url).host}.`, crawl: { loadedUrl: url, httpStatusCode: 200 } })), runId: `run-${calls.length}` });
  };
  return { invoke, calls };
}

Deno.test("website batches · 70 companies are read in 3 runs of ≤100 pages, whole companies per run, one key per batch", async () => {
  const c = crawler();
  const r = await apifyPageFetcher(c.invoke, NOW)(targets(70), { maxUsd: 1, idempotencyKey: "ms:w:apify_website_content:business_model" });
  assertEquals(c.calls.map((x) => x.pages), [99, 99, 12]);
  assert(c.calls.every((x) => x.maxItems <= 100 && x.pages <= 100));
  assertEquals(c.calls.map((x) => x.key), ["ms:w:apify_website_content:business_model", "ms:w:apify_website_content:business_model:b2", "ms:w:apify_website_content:business_model:b3"],
    "batch 1 keeps the step's key (a run in flight is adopted); later batches have their own");
  assertEquals(new Set(r.pages.map((p) => p.companyKey)).size, 70, "no company is silently dropped past page 100");
  assertEquals(r.spentUsd, websiteWorstUsd(70));
  assertEquals(r.runIds, ["run-1", "run-2", "run-3"]);
  assertEquals([r.stopped, r.unread], [null, undefined]);
});

Deno.test("website batches · a batch starts only if its worst case fits the remaining approval; the rest stay explicitly unread", async () => {
  const c = crawler();
  const maxUsd = 2 * WEBSITE_PAGES_WORST_USD;
  const r = await apifyPageFetcher(c.invoke, NOW)(targets(70), { maxUsd, idempotencyKey: "k" });
  assertEquals(c.calls.length, 2);
  assert(r.spentUsd <= maxUsd + 1e-9);
  assertEquals(r.unread!.length, 70 - 2 * WEBSITE_COMPANIES_PER_RUN);
  assert(/batch 3 of 3 not run/.test(r.stopped!), r.stopped!);
});

Deno.test("website batches · through the ledgered invoker, the batches together never exceed the ONE approved cap", async () => {
  const c = crawler();
  const ledger = memoryLedger();
  const maxUsd = 2 * WEBSITE_PAGES_WORST_USD;
  const inv = ledgeredInvoker(c.invoke, ledger, { workspaceId: "ws", missionId: "ms:apify", maxUsd });
  const r = await apifyPageFetcher(inv, NOW)(targets(70), { maxUsd, idempotencyKey: "k" });
  assertEquals(c.calls.length, 2);
  assert(r.spentUsd <= maxUsd + 1e-9);
});

Deno.test("website batches · a later batch failing keeps the pages already read, is never retried, and counts its worst case", async () => {
  const c = crawler({ failOn: ":b2" });
  const r = await apifyPageFetcher(c.invoke, NOW)(targets(70), { maxUsd: 1, idempotencyKey: "k" });
  assertEquals(c.calls.map((x) => x.key), ["k", "k:b2"], "batch 3 is not started after a failure; nothing is retried");
  assertEquals(new Set(r.pages.map((p) => p.companyKey)).size, WEBSITE_COMPANIES_PER_RUN);
  assertEquals(r.unread!.length, 70 - WEBSITE_COMPANIES_PER_RUN);
  assertEquals(r.spentUsd, Math.round(2 * WEBSITE_PAGES_WORST_USD * 1e6) / 1e6, "a failed run may have billed: its worst case, never $0");
  // The findings say why: unread companies stay pending with the reason, never "silent".
  const f = await checkBusinessModels(targets(70).map((t) => ({ ...t, name: t.companyKey, linkedinUrl: null, description: null })), "B2B",
    { fetchPages: apifyPageFetcher(crawler({ failOn: ":b2" }).invoke, NOW), ground: () => Promise.resolve(null) }, { maxUsd: 1, idempotencyKey: "k", missionId: null, now: NOW });
  const unread = f.findings.filter((x) => /batch 2 of 3 failed/.test(x.reason));
  assertEquals(unread.length, 70 - WEBSITE_COMPANIES_PER_RUN);
  assert(unread.every((x) => x.status === "unknown"));
});

Deno.test("website batches · a run still going in a later batch is adopted on the next request, never bought again", async () => {
  const c = crawler({ pendingOn: ":b2" });
  await assertRejects(() => apifyPageFetcher(c.invoke, NOW)(targets(40), { maxUsd: 1, idempotencyKey: "k" }), RunPending);
  assertEquals(c.calls.map((x) => x.key), ["k", "k:b2"]);
});

Deno.test("website batches · every batch is priced: verification and discovery estimates count runs, not one run", () => {
  assertEquals([websiteRunsFor(0), websiteRunsFor(1), websiteRunsFor(33), websiteRunsFor(34), websiteRunsFor(70)], [0, 1, 1, 2, 3]);
  const plan = (i: number): LeadPlan => ({ leadId: `l${i}`, accountId: null, name: `C${i}`, domain: `c${i}.example`, record: "skip", website: "buy", reused: [], blockers: [], gaps: [] } as never);
  // A verification is ≤25 companies: one run, the same price as before.
  const e25 = estimate(Array.from({ length: 25 }, (_, i) => plan(i)));
  assertEquals(e25.apifyUsd, WEBSITE_PAGES_WORST_USD);
  assert(e25.lines.some((l) => /1 run of ≤ 100 pages for 25 companies/.test(l)), e25.lines.join(" | "));
  // Larger selections are priced per batch (the estimate never assumes one run).
  assertEquals(estimate(Array.from({ length: 40 }, (_, i) => plan(i))).apifyUsd, websiteWorstUsd(40));
});

Deno.test("website batches · the discovery planner prices one run per ≤100 pages (25 requested → up to 38 companies → 2 runs)", async () => {
  const { contractFromProposal } = await import("../../../../supabase/functions/_shared/missionContract/interpret.ts");
  const { compileContract } = await import("../../../../supabase/functions/_shared/missionContract/compile.ts");
  const { planStrategy, specFromMission } = await import("../../../../supabase/functions/_shared/leadPipeline/strategy.ts");
  const { ANSWER, MISSION } = await import("./mrleFixtures.ts");
  // The MRLE pilot request (REQUIRED B2B, hiring Account Executives, US HQ), asked for `count` companies.
  const plan = async (count: number) => {
    const a = ANSWER as unknown as { deliverable: Record<string, unknown> };
    const { contract } = contractFromProposal(MISSION.replace(/\b5\b/, String(count)), { ...a, deliverable: { ...a.deliverable, count, count_span: String(count) } } as never);
    const spec = specFromMission(await compileContract(contract) as never, { defaultCount: count });
    return planStrategy(spec, { providers: { apify: { enabled: true, connected: true, authorized: true } }, budget: { maxLeadoceanRecords: 0, maxApifyUsd: 2 },
      user: { allowReviewOnly: true }, businessModelGrounding: true } as never);
  };
  const web = (p: Awaited<ReturnType<typeof plan>>) => p.steps.find((s) => s.capability === "apify.website_business_model");
  const p5 = await plan(5), p25 = await plan(25);
  assertEquals([p5.status, p25.status], ["ready", "ready"], `${p5.blockedReason} / ${p25.blockedReason}`);
  assertEquals(web(p5)!.estimate.apifyUsd, WEBSITE_PAGES_WORST_USD, "≤33 companies: one run, unchanged");
  const companies = web(p25)!.maxItems / 3;
  assert(companies > WEBSITE_COMPANIES_PER_RUN, String(companies));
  assertEquals(web(p25)!.estimate.apifyUsd, websiteWorstUsd(companies), "every batch is in the signed estimate");
  assert(/2 runs of ≤100 pages/.test(web(p25)!.why), web(p25)!.why);
});
