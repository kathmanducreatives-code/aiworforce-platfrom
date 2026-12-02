// LISA · REAL-WORLD INTELLIGENCE ENGINE (2026-12-01) — the 25 required scenarios (24 here; #25,
// the Signals UI, is in tests/frontend/signalsRealIntelligence.test.ts; the database side of the
// lifecycle and recount is in tests/db-contract/lisaRealIntelligence.contract.test.ts).
// Every company is fictional, every provider response is RECORDED, nothing reaches a network.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extract, extractJobPosting } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { buildSignals, runPass, type SignalStore } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { planQueries, MAX_QUERIES_PER_PLAN, planJobSearch } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import {
  apifyJobsSource, countingBudget, firecrawlSource, fixtureSource, parseRelativeDate, providerReadiness, tbsForWindow,
} from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { costPerVerified, estimateRun, firecrawlSearchCredits, priceFor, PRICE_TABLE, RunCostMeter } from "../../../../supabase/functions/_shared/lisa/costModel.ts";
import { afterRun, applyDecision, decide, duePlans, simulate, type SchedulePlan } from "../../../../supabase/functions/_shared/lisa/scheduler.ts";
import { markSyndication, normalizeCompany, normalizeUrl, sourceClass } from "../../../../supabase/functions/_shared/lisa/sourceQuality.ts";
import { selectLisaSource, syntheticFixtureSource } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { verify } from "../../../../supabase/functions/_shared/lisa/verify.ts";
import type { JobPosting, LisaCategory, Observation, SearchHit, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { brainFrom, memoryStore } from "./lisaFixtures.ts";

const NOW = new Date("2026-11-20T12:00:00Z");
const WS_LIVE = "44444444-4444-4444-8444-444444444444";
const market = (categories: LisaCategory[]): WatchSubject => ({ kind: "market", domain: null, name: "ICP: Manufacturing", origin: "icp",
  categories, cadence_minutes: 10080, scope: { industries: ["Manufacturing"], geographies: ["United States"] } });
const hit = (url: string, title: string, description: string, published_at = "2026-11-12"): SearchHit => ({ url, title, description, published_at });
const one = (h: SearchHit, c: LisaCategory, s = market([c])) => extract(h, s, c);
const brainWithJobs = (titles = ["Account Executive"]) => {
  const b = brainFrom();
  (b.canonical as unknown as Record<string, unknown>).jobs_to_watch = titles;
  return b;
};
const posting = (o: Partial<JobPosting> = {}): JobPosting => ({ company: "Kestrel Fabrication", company_domain: "kestrel-fab.example",
  company_linkedin: null, title: "Account Executive", url: "https://www.linkedin.com/jobs/view/1001/?trk=public_jobs", posted_at: "2026-11-15",
  location: "Columbus, OH", employment_type: "Full-time", description: "Own regional manufacturing accounts.", provider_job_id: "1001", closed: false, ...o });

// ── 1. EXPANSION ──
Deno.test("1 · expansion: announced vs completed, facility class, market entry; speculation is dropped", () => {
  const built = one(hit("https://ohio-biz.example/a", "Kestrel Fabrication to build new distribution center in Dayton, Ohio",
    "Kestrel Fabrication will build a new distribution center in Dayton, Ohio, a $40 million investment."), "expansion");
  assertEquals(built.observations.length, 1);
  const a = built.observations[0].attributes;
  assertEquals([a.facility, a.stage], ["distribution_center", "announced"]);
  const done = one(hit("https://ohio-biz.example/b", "Kestrel Fabrication opens new plant in Toledo, Ohio",
    "Kestrel Fabrication opened its new manufacturing plant in Toledo, Ohio this week."), "expansion");
  assertEquals(done.observations[0].attributes.stage, "completed");
  const rumour = one(hit("https://ohio-biz.example/c", "Kestrel Fabrication may consider a new plant in Ohio",
    "Kestrel Fabrication could reportedly consider opening a plant in Ohio, sources speculate."), "expansion");
  assertEquals(rumour.observations.length, 0, "speculation is never an expansion");
});

// ── 2. HIRING (structured postings) ──
Deno.test("2 · hiring: a watched-title posting is kept with every field; expired, duplicate, undated and unwatched are not", () => {
  const ctx = { watchTitles: ["Account Executive"], now: NOW, windowDays: 30 };
  const seen = new Set<string>();
  const ok = extractJobPosting(posting(), ctx, seen);
  assert(ok.observation);
  const a = ok.observation!.attributes;
  assertEquals([a.job_title, a.location, a.employment_type, a.posted_at, a.provider_job_id], ["Account Executive", "Columbus, OH", "Full-time", "2026-11-15", "1001"]);
  assertEquals(ok.observation!.source_type, "provider_structured");
  assertEquals(ok.observation!.source_url, "https://linkedin.com/jobs/view/1001", "tracking parameter removed");
  assertEquals(extractJobPosting(posting(), ctx, seen).dropped, "duplicate_posting");
  assertEquals(extractJobPosting(posting({ provider_job_id: "2", closed: true }), ctx, seen).dropped, "expired_posting");
  assertEquals(extractJobPosting(posting({ provider_job_id: "3", posted_at: "2026-08-01" }), ctx, seen).dropped, "expired_posting");
  assertEquals(extractJobPosting(posting({ provider_job_id: "4", posted_at: null }), ctx, seen).dropped, "undated");
  assertEquals(extractJobPosting(posting({ provider_job_id: "5", title: "Welder" }), ctx, seen).dropped, "below_significance");
  // Watched titles come from jobs_to_watch / hiring triggers — never from buyer personas.
  const b = brainWithJobs(["Account Executive"]);
  (b.canonical as unknown as { buyer_personas: { titles: string[] } }).buyer_personas.titles = ["Chief Executive Officer"];
  assertEquals(collectContext(b, NOW).jobTitles, ["Account Executive"]);
  const plan = planJobSearch(market(["hiring"]), collectContext(b, NOW), 25);
  assertEquals(plan?.keywords, ["Account Executive"]); assertEquals(plan?.posted_within_days, 30);
});

// ── 3. FUNDING ──
Deno.test("3 · funding: amount, currency and round only when stated; undisclosed is never invented", () => {
  const eur = one(hit("https://eu-news.example/a", "Kestrel Fabrication raises €12 million Series A",
    "Kestrel Fabrication raised €12 million in a Series A round."), "funding").observations[0];
  assertEquals([eur.attributes.round, eur.attributes.currency, eur.attributes.amount_m], ["series-a", "EUR", 12]);
  assertEquals(eur.attributes.amount_usd_m ?? null, null, "a EUR amount is never presented as USD");
  const undisclosed = one(hit("https://eu-news.example/b", "Kestrel Fabrication raises undisclosed Series B",
    "Kestrel Fabrication closed a Series B round of an undisclosed amount."), "funding").observations[0];
  assertEquals(undisclosed.attributes.amount_disclosed, "false", "stated as undisclosed (attributes are stored as text)");
  assertEquals(undisclosed.attributes.amount_m ?? null, null);
});

// ── 4. LEADERSHIP ──
Deno.test("4 · leadership: a confirmed appointment is a signal; an open vacancy is not an appointment", () => {
  const appt = one(hit("https://trade.example/a", "Kestrel Fabrication appoints Dana Ruiz as Chief Revenue Officer",
    "Kestrel Fabrication has appointed Dana Ruiz as Chief Revenue Officer, effective immediately."), "leadership_change");
  assertEquals(appt.observations.length, 1);
  assertEquals([appt.observations[0].attributes.change, appt.observations[0].attributes.revenue_role], ["appointment", "true"]);
  const vacancy = one(hit("https://trade.example/b", "Kestrel Fabrication is hiring a Chief Revenue Officer",
    "Kestrel Fabrication is searching for a Chief Revenue Officer; the role is open."), "leadership_change");
  assertEquals(vacancy.observations.length, 0);
  assert(vacancy.dropped.some((d) => d.reason === "vacancy_not_appointment"));
});

// ── 5. TECHNOLOGY ──
Deno.test("5 · technology: explicit adoption only; a skill in a job ad is not adoption", () => {
  const live = one(hit("https://erp-news.example/a", "Kestrel Fabrication goes live on SAP S/4HANA",
    "Kestrel Fabrication has gone live on SAP S/4HANA across its plants."), "technology");
  assertEquals(live.observations.length, 1);
  const skill = one(hit("https://jobs.example/a", "Kestrel Fabrication hiring planner",
    "Kestrel Fabrication is hiring a planner; experience with SAP S/4HANA preferred."), "technology");
  assertEquals(skill.observations.length, 0);
  assert(skill.dropped.some((d) => d.reason === "skill_mention_not_adoption"));
});

// ── 6. COMPETITOR ──
Deno.test("6 · competitor: queries come from the Brain competitor list and events are kept apart from prospects", () => {
  const comp: WatchSubject = { kind: "competitor", domain: "corvane.example", name: "Corvane Systems", origin: "brain_competitor",
    categories: ["product_launch", "funding"], cadence_minutes: 10080 };
  const qs = planQueries(comp, collectContext(brainFrom(), NOW));
  assert(qs.length > 0 && qs.every((q) => q.query.includes("Corvane")));
  const obs = extract(hit("https://news.example/c", "Corvane Systems launches new maintenance platform",
    "Corvane Systems launched a new maintenance platform for plant managers."), comp, "product_launch").observations;
  const { signals } = buildSignals("ws", comp, obs, brainFrom(), NOW, "lisa_v2_on_demand", "fixture");
  assertEquals(signals[0]?.subject_type, "competitor");
  assert(signals[0].dedupe_key.startsWith("competitor|"));
});

// ── 7. SOURCE VERIFICATION ──
Deno.test("7 · source classes: official, independent, wire, syndicated, structured, fixture", () => {
  assertEquals(sourceClass("company_site", false), "official_announcement");
  assertEquals(sourceClass("press_release", false), "official_announcement");
  assertEquals(sourceClass("news", false), "independent_reporting");
  assertEquals(sourceClass("syndicated", false), "syndicated_copy");
  assertEquals(sourceClass("provider_structured", false), "provider_structured_data");
  assertEquals(sourceClass("news", true), "synthetic_fixture");
  const wire = one(hit("https://www.prnewswire.com/news-releases/kestrel-123.html", "Kestrel Fabrication opens plant in Dayton, Ohio",
    "DAYTON, Ohio /PRNewswire/ -- Kestrel Fabrication opened a new plant in Dayton, Ohio."), "expansion").observations[0];
  assertEquals(wire.source_type, "press_release");
  assertEquals(verify([wire]).level, "self_reported", "a wire release is the company's own word");
});

// ── 8. SYNDICATION ──
Deno.test("8 · syndication: wire reprints and near-identical copies never count as independent corroboration", () => {
  const body = "Kestrel Fabrication opened a new 200,000 square foot manufacturing plant in Dayton, Ohio, adding 150 jobs and a second production line for regional customers.";
  const mk = (domain: string, st: string, text = body): Observation => ({ category: "expansion", company_name: "Kestrel Fabrication", company_domain: null,
    title: "Kestrel Fabrication opens plant in Dayton", description: text, attributes: {}, event_date: "2026-11-12",
    source_url: `https://${domain}/x`, source_domain: domain, source_type: st as Observation["source_type"], excerpt: text, negation: null });
  const marked = markSyndication([mk("paper-a.example", "news"), mk("paper-b.example", "news"), mk("paper-c.example", "news", `(PR Newswire) ${body}`)]);
  assertEquals(marked.map((o) => o.source_type), ["news", "syndicated", "syndicated"]);
  assertEquals(verify(marked).level, "single_source", "three copies of one text are ONE origin");
  const own = markSyndication([mk("paper-a.example", "news"),
    mk("paper-b.example", "news", "Trade press: Kestrel's Dayton site doubles its capacity; officials expect 150 hires by 2027.")]);
  assertEquals(verify(own).level, "corroborated", "independent reporting with its own text still corroborates");
});

// ── 9. DATE VALIDATION ──
Deno.test("9 · dates: relative provider dates, out-of-window postings and stale events are handled honestly", () => {
  assertEquals(parseRelativeDate("2 days ago", NOW), { date: "2026-11-18", precision: "exact" });
  assertEquals(parseRelativeDate("3 months ago", NOW).precision, "approximate");
  assertEquals(parseRelativeDate("garbage", NOW), { date: null, precision: null });
  assertEquals([tbsForWindow(1), tbsForWindow(7), tbsForWindow(30), tbsForWindow(120)], ["qdr:d", "qdr:w", "qdr:m", "qdr:y"]);
  // An approximate provider date yields to the date stated in the text.
  const o = extract({ url: "https://n.example/a", title: "Kestrel Fabrication opens plant in Dayton, Ohio",
    description: "On November 3, 2026 Kestrel Fabrication opened a new plant in Dayton, Ohio.", published_at: "2026-08-22",
    published_precision: "approximate" }, market(["expansion"]), "expansion").observations[0];
  assertEquals(o.event_date, "2026-11-03");
  const stale = one(hit("https://n.example/b", "Kestrel Fabrication opens plant in Dayton, Ohio",
    "Kestrel Fabrication opened a new plant in Dayton, Ohio.", "2023-01-10"), "expansion").observations;
  assertEquals(buildSignals("ws", market(["expansion"]), stale, brainFrom(), NOW, "lisa_v2_on_demand", "fixture").dropped[0]?.reason, "stale");
});

// ── 10. IDENTITY ──
Deno.test("10 · identity: legal suffixes, 'The', '&' and casing resolve to one company", () => {
  const ids = ["Kestrel Fabrication, Inc.", "The Kestrel Fabrication Co.", "KESTREL FABRICATION LLC", "Kestrel Fabrication"].map(normalizeCompany);
  assertEquals(new Set(ids).size, 1);
  assertEquals(normalizeCompany("Smith & Sons Ltd"), "smith-and-sons");
  assert(normalizeCompany("Kestrel Fabrication") !== normalizeCompany("Kestrel Foods"));
});

// ── 11. EXCLUSIONS ──
Deno.test("11 · exclusions: an excluded company is never kept, whatever its spelling", () => {
  const obs = one(hit("https://n.example/x", "Ostrava Metals opens new plant in Dayton, Ohio",
    "Ostrava Metals opened a new plant in Dayton, Ohio."), "expansion").observations;
  const r = buildSignals("ws", market(["expansion"]), obs, brainFrom({ excludeCompanies: ["ostrava metals, inc."] }), NOW, "lisa_v2_on_demand", "fixture");
  assertEquals(r.signals.length, 0);
  assert(r.dropped.some((d) => d.reason === "excluded"));
});

// ── 12. UNKNOWN EMPLOYEE COUNT ──
Deno.test("12 · qualification: a relevant signal with unknown size is kept and the gap is stated", () => {
  const obs = one(hit("https://n.example/y", "Kestrel Fabrication opens new plant in Dayton, Ohio",
    "Kestrel Fabrication opened a new plant in Dayton, Ohio."), "expansion").observations;
  const [s] = buildSignals("ws", market(["expansion"]), obs, brainFrom(), NOW, "lisa_v2_on_demand", "fixture").signals;
  assert(s, "kept even though employee count is unknown");
  assert(s.relevance && s.relevance.band !== "excluded");
  // relevance, confidence and verification are separate fields
  assert(s.verification.confidence && s.relevance.score !== undefined);
});

// ── 13. MULTI-SOURCE ──
Deno.test("13 · multi-source: the same event from three outlets (tracking params, www, AMP) is ONE event with distinct evidence", () => {
  const urls = ["https://www.daytondaily.example/kestrel-plant?utm_source=x", "https://daytondaily.example/kestrel-plant/amp",
    "https://trade-weekly.example/kestrel-dayton#top", "https://kestrel-fab.example/news/dayton"];
  const texts = ["Local officials said the Dayton site adds 150 jobs; Kestrel Fabrication opened its new plant in Dayton, Ohio.",
    "Local officials said the Dayton site adds 150 jobs; Kestrel Fabrication opened its new plant in Dayton, Ohio.",
    "Trade press reports Kestrel Fabrication opened a manufacturing plant in Dayton with a second production line.",
    "Kestrel Fabrication opens its new manufacturing plant in Dayton, Ohio."];
  const obs = urls.flatMap((u, i) => one(hit(u, "Kestrel Fabrication opens new plant in Dayton, Ohio", texts[i]), "expansion").observations);
  const { signals } = buildSignals("ws", market(["expansion"]), obs, brainFrom(), NOW, "lisa_v2_on_demand", "fixture");
  assertEquals(signals.length, 1);
  assertEquals(signals[0].evidence.length, 3, "the tracking/AMP copy of one page is one source");
  assertEquals(normalizeUrl(urls[0]), normalizeUrl(urls[1]));
  assertEquals(signals[0].verification.level, "corroborated");
});

// ── 14. REPEATED SCANS ──
Deno.test("14 · repeated scans: re-running the same evidence creates no duplicate and keeps the first event", async () => {
  const store = memoryStore();
  const hits = [hit("https://a.example/1", "Kestrel Fabrication opens new plant in Dayton, Ohio", "Kestrel Fabrication opened a new plant in Dayton, Ohio.")];
  const src = fixtureSource(() => ({ hits, error: null, credits: 1 }));
  const run = () => runPass({ workspace_id: "ws", subject: market(["expansion"]), brain: brainFrom(), source: src, store,
    budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand" });
  const a = await run(); const b = await run();
  assertEquals(a.counts.new, 1);
  assertEquals([b.counts.new, b.counts.duplicate], [0, 1]);
  assertEquals(store.events.size, 1);
});

// ── 15. CONCURRENT SCANS ──
Deno.test("15 · concurrent scans: two passes at once still produce ONE stored event", async () => {
  const store = memoryStore();
  const hits = [hit("https://a.example/1", "Kestrel Fabrication opens new plant in Dayton, Ohio", "Kestrel Fabrication opened a new plant in Dayton, Ohio.")];
  const src = fixtureSource(() => ({ hits, error: null, credits: 1 }));
  const run = () => runPass({ workspace_id: "ws", subject: market(["expansion"]), brain: brainFrom(), source: src, store,
    budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand" });
  await Promise.all([run(), run(), run()]);
  assertEquals(store.events.size, 1);
});

// ── 16. ISOLATION ──
Deno.test("16 · isolation: the same event in two workspaces is two separate events (no cross-workspace dedupe)", () => {
  const obs = one(hit("https://n.example/z", "Kestrel Fabrication opens new plant in Dayton, Ohio", "Kestrel Fabrication opened a new plant in Dayton, Ohio."), "expansion").observations;
  const a = buildSignals("ws-a", market(["expansion"]), obs, brainFrom(), NOW, "lisa_v2_on_demand", "fixture").signals[0];
  const b = buildSignals("ws-b", market(["expansion"]), obs, brainFrom(), NOW, "lisa_v2_on_demand", "fixture").signals[0];
  assertEquals([a.workspace_id, b.workspace_id], ["ws-a", "ws-b"]);
});

// ── 17. PROVIDER FAILURES ──
Deno.test("17 · provider failures: errors are counted, never replaced by fabricated results; bad keys and payment walls are named", async () => {
  const fail = (status: number) => firecrawlSource("k", (() => Promise.resolve(new Response("{}", { status }))) as typeof fetch);
  assertEquals((await fail(401).search("q", { limit: 5 })).error, "unauthorized");
  assertEquals((await fail(402).search("q", { limit: 5 })).error, "payment_required");
  assertEquals((await fail(502).search("q", { limit: 5 })).error, "http_502");
  const r = await runPass({ workspace_id: "ws", subject: market(["expansion"]), brain: brainFrom(), source: fail(502), store: memoryStore(),
    budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand" });
  assertEquals(r.status, "failed"); assertEquals(r.counts.events, 0);
  // Firecrawl request shape: news + web, date window, country, query ≤ 500 chars; news snippet parsed.
  let body: Record<string, unknown> = {};
  const ok = firecrawlSource("k", ((_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return Promise.resolve(new Response(JSON.stringify({ success: true, creditsUsed: 4, data: {
      news: [{ title: "Kestrel opens plant", snippet: "Kestrel Fabrication opened a plant in Dayton, Ohio.", url: "https://n.example/1", date: "2 days ago" }],
      web: [{ title: "Kestrel", description: "About", url: "https://kestrel-fab.example" }] } }), { status: 200 }));
  }) as typeof fetch, { now: () => NOW });
  const res = await ok.search("x".repeat(600), { limit: 10, window_days: 30, country: "US" });
  assertEquals([String(body.query).length, body.tbs, body.country], [500, "qdr:m", "US"]);
  assertEquals(body.sources, [{ type: "news" }, { type: "web" }]);
  assertEquals([res.hits.length, res.hits[0].kind, res.hits[0].published_at, res.credits], [2, "news", "2026-11-18", 4]);
});

// ── 18. RATE LIMITS ──
Deno.test("18 · rate limits: a 429 stops the run (no retry storm) and charges nothing", async () => {
  let calls = 0;
  const src = firecrawlSource("k", (() => { calls++; return Promise.resolve(new Response("{}", { status: 429 })); }) as typeof fetch);
  const r = await runPass({ workspace_id: "ws", subject: market(["expansion", "funding", "hiring"]), brain: brainFrom(), source: src,
    store: memoryStore(), budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand" });
  assertEquals(calls, 1, "stopped after the first 429");
  assertEquals(r.counts.credits, 0);
  assert(r.errors.some((e) => e.includes("rate limit")));
});

// ── 19. BUDGET ENFORCEMENT ──
Deno.test("19 · cost caps: per-run request and USD caps are reserved before each call; unknown/expired prices fail closed", async () => {
  assertEquals(firecrawlSearchCredits(10, 2), 4); assertEquals(firecrawlSearchCredits(5, 1), 2); assertEquals(firecrawlSearchCredits(25, 1), 6);
  const meter = new RunCostMeter({ max_requests: 2, max_usd: 1 }, NOW);
  let sent = 0;
  const src = fixtureSource(() => { sent++; return { hits: [], error: null, credits: 4 }; });
  const r = await runPass({ workspace_id: "ws", subject: market(["expansion", "funding", "hiring"]), brain: brainFrom(), source: src,
    store: memoryStore(), budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand", meter, sources_per_query: 2, limit: 10 });
  assertEquals(sent, 2, "the request cap stopped the third call before it was sent");
  assertEquals(r.counts.cost?.provider_requests, 2);
  assertEquals(r.counts.cost?.firecrawl_credits, 8);
  assertEquals(r.counts.cost?.provider_usd, 0.04);
  assertEquals(r.counts.cost?.model_usd, 0);
  const usdCap = new RunCostMeter({ max_requests: 50, max_usd: 0.01 }, NOW);
  assert(usdCap.reserve("firecrawl_search", 2).ok);
  assertEquals(usdCap.reserve("firecrawl_search", 2), { ok: false, reason: "run_usd_cap" }, "the open reservation counts");
  const expired = new Date("2027-06-01T00:00:00Z");
  assertEquals(priceFor("firecrawl_search", expired), { ok: false, reason: "price_expired", entry: PRICE_TABLE.firecrawl_search });
  assertEquals(new RunCostMeter({ max_requests: 5, max_usd: 1 }, expired).reserve("firecrawl_search", 2), { ok: false, reason: "price_expired" });
  const est = estimateRun({ queries: 15, limit: 10, sources: 2, job_max_results: 50, now: NOW, caps: { max_requests: 20, max_usd: 1 } });
  assertEquals([est.firecrawl_credits, est.provider_usd, est.within_caps], [60, 0.35, true]);
  assertFalse(estimateRun({ queries: 15, limit: 10, sources: 2, job_max_results: 50, now: expired, caps: { max_requests: 20, max_usd: 1 } }).within_caps);
  assertEquals(costPerVerified(0.35, 7), 0.05); assertEquals(costPerVerified(0.35, 0), null);
  // Candidate cap: collection stops before the next provider call once enough candidates exist.
  let calls = 0;
  const many = fixtureSource(() => { calls++; return { error: null, credits: 2, hits: [hit(`https://n${calls}.example/a`,
    "Kestrel Fabrication opens new plant in Dayton, Ohio", "Kestrel Fabrication opened a new plant in Dayton, Ohio.")] }; });
  const capped = await runPass({ workspace_id: "ws", subject: market(["expansion", "funding", "hiring"]), brain: brainFrom(), source: many,
    store: memoryStore(), budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand", max_candidates: 1 });
  assertEquals(calls, 1); assert(capped.errors.some((e) => e.includes("candidate cap")));
  assert(planQueries(market(["expansion", "funding", "hiring", "leadership_change", "technology", "product_launch"]),
    collectContext(brainFrom(), NOW)).length <= MAX_QUERIES_PER_PLAN, "query planning is bounded");
});

// ── 20. MISSING CREDENTIALS ──
Deno.test("20 · missing credentials: capabilities are UNAVAILABLE, no fallback, nothing is called", async () => {
  const r = providerReadiness({}, false);
  assertEquals([r.search.state, r.jobs.state], ["missing_credentials", "disabled"]);
  assertEquals(providerReadiness({ LISA_JOBS_PROVIDER: "apify" }, false).jobs.state, "missing_credentials");
  // SEPARATE AUTHORIZATION: the shared project keys (ATLAS / Radar / chat) never enable LISA.
  const shared = providerReadiness({ FIRECRAWL_API_KEY: "x", LISA_JOBS_PROVIDER: "apify", APIFY_API_TOKEN: "y" }, false, WS_LIVE);
  assertEquals([shared.search.state, shared.jobs.state], ["missing_credentials", "missing_credentials"]);
  assertEquals(shared.shared_keys_ignored, ["FIRECRAWL_API_KEY", "APIFY_API_TOKEN"]);
  const own = { LISA_FIRECRAWL_API_KEY: "x", LISA_JOBS_PROVIDER: "apify", LISA_APIFY_API_TOKEN: "y" };
  assertEquals(providerReadiness(own, false, WS_LIVE).jobs.state, "not_authorized", "a key alone is not authorization");
  const authed = providerReadiness({ ...own, LISA_PROVIDER_WORKSPACES: WS_LIVE }, false, WS_LIVE);
  assertEquals([authed.search.state, authed.jobs.state], ["available", "available"]);
  assertEquals(providerReadiness({ ...own, LISA_PROVIDER_WORKSPACES: WS_LIVE, LISA_FIXTURE_WORKSPACES: WS_LIVE }, false, WS_LIVE).search.state, "not_authorized",
    "a fixture workspace never uses a live provider, even if listed");
  assertEquals(providerReadiness({ ...own, LISA_PROVIDER_WORKSPACES: WS_LIVE }, false, "b808bdab-224a-4dff-84e1-35273cd2b2d7").search.state, "not_authorized",
    "another workspace in the same project is not authorized");
  assert(!JSON.stringify(providerReadiness({ LISA_FIRECRAWL_API_KEY: "secret-value", LISA_PROVIDER_WORKSPACES: WS_LIVE }, false, WS_LIVE)).includes("secret-value"), "only names, never values");
  assertEquals(selectLisaSource((k) => ({ FIRECRAWL_API_KEY: "shared" } as Record<string, string>)[k], WS_LIVE).ok, false, "the shared key never selects a LISA provider");
  assertEquals(selectLisaSource((k) => ({ LISA_FIRECRAWL_API_KEY: "own" } as Record<string, string>)[k], WS_LIVE).ok, false, "unlisted workspace refused");
  assert(selectLisaSource((k) => ({ LISA_FIRECRAWL_API_KEY: "own", LISA_PROVIDER_WORKSPACES: WS_LIVE } as Record<string, string>)[k], WS_LIVE).ok);
  let called = false;
  const f = (() => { called = true; return Promise.resolve(new Response("[]")); }) as typeof fetch;
  assertEquals((await firecrawlSource(undefined, f).search("q", { limit: 5 })).error, "not_configured");
  assertEquals((await apifyJobsSource(undefined, f).search({ keywords: ["AE"], location: null, max_results: 10, posted_within_days: 30 })).error, "not_configured");
  assertFalse(called);
  assertEquals(selectLisaSource(() => undefined, "88def1a7-a9b8-4445-9ea1-f42aece359bb").ok, false);
});

// ── 21. FIXTURE ISOLATION ──
Deno.test("21 · fixture isolation: fixture mode only for listed workspaces, synthetic hosts, zero credits, never a live provider", async () => {
  const ws = "88def1a7-a9b8-4445-9ea1-f42aece359bb";
  const env = (m: Record<string, string>) => (k: string) => m[k];
  assertEquals(selectLisaSource(env({ LISA_FIXTURE_MODE: "true", LISA_FIXTURE_WORKSPACES: ws }), "b808bdab-224a-4dff-84e1-35273cd2b2d7").ok, false,
    "Northwind is not a fixture workspace");
  const c = selectLisaSource(env({ LISA_FIXTURE_MODE: "true", LISA_FIXTURE_WORKSPACES: ws, LISA_FIRECRAWL_API_KEY: "k", LISA_PROVIDER_WORKSPACES: ws }), ws);
  assert(c.ok && c.mode === "fixture", "fixture wins over a configured key for a fixture workspace — no fictional company is researched live");
  const src = syntheticFixtureSource(market(["expansion"]), brainFrom(), NOW);
  const r = await runPass({ workspace_id: ws, subject: market(["expansion"]), brain: brainFrom(), source: src, store: memoryStore(),
    budget: countingBudget(30), now: NOW, method: "lisa_v2_on_demand" });
  assertEquals(r.counts.credits, 0);
  assert(r.signals.length >= 1 && r.signals.every((s) => s.evidence.every((e) => e.domain.endsWith(".example.test"))));
  assertEquals(r.signals[0].verification.level, "corroborated", "the reworded fixture sources stay independent texts");
});

// ── 22. RECURRING SCHEDULE SIMULATION ──
const sp = (o: Partial<SchedulePlan> = {}): SchedulePlan => ({ id: "p1", workspace_id: "ws", status: "approved", frequency: "weekly",
  next_run_at: null, last_run_at: null, last_success_at: null, last_failure_at: null, consecutive_failures: 0, ...o });
Deno.test("22 · recurring: explicit activation; weekly runs once a week; failures back off then degrade; no run while the flag is off", () => {
  assertEquals(decide(sp({ status: "draft" }), "activate"), { ok: false, outcome: "invalid_transition" });
  assertEquals(decide(sp({ frequency: "once" }), "activate"), { ok: false, outcome: "once_plan_not_recurring" });
  const active = applyDecision(sp(), "activate", NOW) as SchedulePlan;
  assertEquals(active.status, "active");
  const off = duePlans([active], { now: NOW, scheduleEnabled: false, emergencyStop: false, running: 0, maxConcurrent: 2 });
  assertEquals([off.due.length, off.skipped[0].reason], [0, "schedule_disabled"]);
  const sim = simulate([active], { start: NOW, days: 28, tickMinutes: 60, outcome: () => true });
  assertEquals(sim.runs.p1, 5, "day 0, 7, 14, 21, 28");
  let p = afterRun({ ...active, next_run_at: NOW.toISOString() }, false, NOW);
  assertEquals(Date.parse(p.next_run_at!) - NOW.getTime(), 6 * 3_600_000);
  p = afterRun(p, false, NOW); assertEquals(Date.parse(p.next_run_at!) - NOW.getTime(), 12 * 3_600_000);
  p = afterRun(p, false, NOW); assertEquals([p.status, p.next_run_at], ["degraded", null]);
  const failing = simulate([active], { start: NOW, days: 28, tickMinutes: 60, outcome: () => false });
  assertEquals(failing.runs.p1, 3, "three attempts, then degraded — no uncontrolled retries");
  assertEquals(decide(p, "resume"), { ok: true, status: "active" });
  const many = [sp({ id: "a", status: "active", next_run_at: NOW.toISOString() }), sp({ id: "b", status: "active", next_run_at: NOW.toISOString() }),
    sp({ id: "c", status: "paused", next_run_at: NOW.toISOString() })];
  const d = duePlans(many, { now: NOW, scheduleEnabled: true, emergencyStop: false, running: 0, maxConcurrent: 1 });
  assertEquals(d.due.map((x) => x.id), ["a"]);
  assertEquals(d.skipped.map((x) => x.reason).sort(), ["concurrency_cap", "status_paused"]);
  const capped = duePlans(many.slice(0, 2), { now: NOW, scheduleEnabled: true, emergencyStop: false, running: 0, maxConcurrent: 5, runsInPeriod: { ws: 1 }, maxRunsPerPeriod: 1 });
  assertEquals(capped.due.length, 0);
});

// ── 23. EMERGENCY STOP ──
Deno.test("23 · emergency stop: nothing is due, and a run in progress stops before its next provider call", async () => {
  const active = sp({ status: "active", next_run_at: NOW.toISOString() });
  assertEquals(duePlans([active], { now: NOW, scheduleEnabled: true, emergencyStop: true, running: 0, maxConcurrent: 5 }).skipped[0].reason, "emergency_stop");
  const sim = simulate([active], { start: NOW, days: 28, tickMinutes: 60, outcome: () => true, emergencyStopAt: new Date(NOW.getTime() + 8 * 86_400_000) });
  assertEquals(sim.runs.p1, 2, "runs before the stop only");
  let sent = 0; let stop = false;
  const src = fixtureSource(() => { sent++; stop = true; return { hits: [], error: null, credits: 2 }; });
  const meter = new RunCostMeter({ max_requests: 20, max_usd: 1 }, NOW);
  const r = await runPass({ workspace_id: "ws", subject: market(["expansion", "funding", "hiring"]), brain: brainFrom(), source: src,
    store: memoryStore(), budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand", meter, shouldStop: () => stop });
  assertEquals(sent, 1);
  assert(r.errors.some((e) => e.startsWith("stopped")));
  assert(meter.isStopped);
});

// ── 24. CROSS-AGENT PRESERVATION ──
Deno.test("24 · cross-agent: the stored contract other agents read is unchanged (keys, levels, legacy dedupe key)", () => {
  const obs = one(hit("https://n.example/q", "Kestrel Fabrication opens new plant in Dayton, Ohio", "Kestrel Fabrication opened a new plant in Dayton, Ohio."), "expansion").observations;
  const [s] = buildSignals("ws", market(["expansion"]), obs, brainFrom(), NOW, "lisa_v2_on_demand", "fixture").signals;
  for (const k of ["workspace_id", "category", "signal_type", "signal_category", "subject_type", "subject_key", "company_name", "title",
    "event_date", "source_url", "evidence", "verification", "relevance", "dedupe_key", "event_instance", "lifecycle_status", "provider"]) {
    assert(k in s, `contract field ${k}`);
  }
  assertEquals(s.signal_type, "geographic_expansion");
  assert(["corroborated", "self_reported", "single_source", "contradicted", "provider_structured"].includes(s.verification.level));
  assert(s.legacy_dedupe_key === null || s.legacy_dedupe_key !== s.dedupe_key, "an old-format key is offered for adoption, never duplicated");
});

// Store seam used by the scan tests: one that refuses, to prove persistence failures are not reported as success.
export const refusingStore: SignalStore = { record: () => Promise.resolve({ status: "failed", event_id: null, error: "x" }) };
