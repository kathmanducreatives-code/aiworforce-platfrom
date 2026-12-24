// Priority 4 acceptance — SCALABLE DISCOVERY: bounded paging, persistent continuation, cross-plan
// deduplication, cancellation, at 10 / 100 / 1,000 synthetic companies. Offline, $0.
//
// Real handler, planner, executor, ledger and HTTP transport (broadWorld); a fake Apify whose
// company search honours slice filters (scalableDiscoveryWorld.ts — an ASSUMPTION about the live
// actor, stated there). Nothing here shows how the live search slices or what it returns.
import { assert, assertEquals, assertNotEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { universe } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { scaleWorld, walkToEnd } from "./scalableDiscoveryWorld.ts";
import { broadPlan, broadWorld, RECORD_ACTOR, SEARCH_ACTOR } from "./broadWorld.ts";
import { advanceWalk, MAX_WALK_RULED_OUT, nextSlice, slicesFor, sliceInput, walkBase } from "../../../supabase/functions/_shared/leadPipeline/discoveryWalk.ts";

type Body = Record<string, unknown>;
// Response bodies are read loosely and asserted field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const distinct = (n: number) => new Set(universe(n).map((c) => c.slug)).size;

for (const n of [10, 100, 1000]) {
  Deno.test(`P4 · ${n} companies: the walk reaches every company once, in bounded approved pages, and never buys a record twice`, async () => {
    const s = scaleWorld({ universe: universe(n) });
    const { runs, complete } = await walkToEnd(s);
    // Bounded: one search per plan, each ≤ 100 companies; never more plans than slices.
    const slices = slicesFor({ scraperMode: "short", maxItems: 100, industryIds: s.cellsUsed()!.ids, companySize: s.cellsUsed()!.bands }).length;
    assert(runs.length <= slices, `${runs.length} plans ≤ ${slices} slices`);
    assertEquals(s.searches.length, runs.length, "one search per approved plan");
    assert(s.searches.every((x) => x.maxItems <= 100 && x.rows <= x.maxItems));
    // Coverage: every distinct company page in the universe was reached (and its record read once).
    assertEquals(s.recordBuys.size, distinct(n), "every company page reached");
    assertEquals([...s.recordBuys.values()].filter((v) => v > 1).length, 0, "no company record bought twice");
    // Each run stayed inside its own approval.
    for (const r of runs as Any[]) assert(r.spend.apifyUsd <= r.planned.plan.estimate.apifyUsd + 1e-9, `${r.spend.apifyUsd} ≤ ${r.planned.plan.estimate.apifyUsd}`);
    assert((runs as Any[]).every((r) => r.spend.leadoceanRecords === 0));
    // The saved leads are unique companies (no duplicates across plans).
    const pages = (s.w.written as Any[]).map((x) => String(x.account.linkedin_url).toLowerCase());
    assertEquals(pages.length, new Set(pages).size, "no company saved twice across plans");
    // The end is explicit, and planning after it buys nothing.
    const calls = s.searches.length;
    const again = await s.plan();
    assertEquals(again.body.status, "complete");
    assertEquals(again.body.code, "walk_complete");
    assertEquals(s.searches.length, calls, "a complete walk plans no search");
    assert(typeof complete.reason === "string");
    if (n === 10) assertStringIncludes(String(complete.reason), "exhausted", "a search below its maximum needs no second page");
    else assertStringIncludes(String(complete.reason), "every slice");
  });
}

Deno.test("P4 · pages are narrowings of the approved search: same locations, the request's own industries and sizes, one slice per plan hash", async () => {
  const s = scaleWorld({ universe: universe(1000) });
  const first = await s.plan();
  const all = first.body.plan!.steps[0].input as Any;
  await s.run(first);
  const second = await s.plan();
  const page = second.body.plan!.steps[0].input as Any;
  assertEquals(page.locations, all.locations);
  assert(page.industryIds.length === 1 && all.industryIds.includes(page.industryIds[0]));
  assert(page.companySize.length === 1 && all.companySize.includes(page.companySize[0]));
  assertNotEquals(second.body.plan!.planHash, first.body.plan!.planHash, "each page is its own approval");
  assertEquals((second.body as Any).walk.slice.position, 2);
  // The first page is the whole search, exactly as without a walk (same hash: nothing changes for a single page).
  const plain = broadWorld({ universe: universe(1000) });
  (plain.d as Any).recordRunPlan = () => Promise.resolve("p");
  const p0 = await broadPlan(plain, { walk_id: "atlas-scale", allow_review_only: true });
  assertEquals(p0.body.plan!.planHash, first.body.plan!.planHash);
  // A slice can never widen the search.
  let threw = false;
  try { sliceInput({ ...all, industryIds: ["25"] }, { key: "i:999|s:1-10", industryIds: ["999"], companySize: ["1-10"] }); } catch { threw = true; }
  assert(threw, "an industry outside the request is refused");
});

Deno.test("P4 · continuation: an approval for page k is refused once the walk has moved on (never bought twice)", async () => {
  const s = scaleWorld({ universe: universe(1000) });
  await s.run(await s.plan());
  const stale = await s.plan();             // page 2, approved but not yet run
  await s.run(await s.plan());              // page 2 runs from a second, identical approval
  const before = s.searches.length;
  const r = await s.run(stale);             // the first approval for page 2
  assertEquals(r.status, 409);
  assertEquals(r.body.code, "plan_changed");
  assertEquals(s.searches.length, before, "nothing was bought for the stale approval");
});

Deno.test("P4 · cross-plan deduplication: a second walk over the same search buys nothing for companies the workspace already holds", async () => {
  const a = scaleWorld({ universe: universe(100) });
  await a.run(await a.plan());
  const saved = a.w.written.length;
  assert(saved > 0);
  // Same workspace, NEW walk id, same search: the earlier plan's accounts are existing records.
  const b = scaleWorld({ universe: universe(100), walkId: "atlas-scale-2",
    existing: () => (a.w.written as Any[]).map((x, i) => ({ leadId: `a-${i}`, kind: "account", companyDomain: x.account.domain, companyLinkedinUrl: x.account.linkedin_url, providerCompanyIds: [] })) });
  const r = await b.run(await b.plan());
  assertEquals(r.status, 200);
  assertEquals((r.body.alreadyInWorkspace as Any[]).length, saved, "every saved company is recognised");
  assertEquals(b.w.written.length, 0, "nothing saved twice");
  const savedPages = new Set((a.w.written as Any[]).map((x) => String(x.account.linkedin_url).split("/").pop()!.toLowerCase()));
  for (const slug of savedPages) assertEquals(b.recordBuys.get(slug) ?? 0, 0, `${slug}: record not bought again`);
  assertStringIncludes(JSON.stringify(r.body.steps), "already in this workspace: not bought again");
});

Deno.test("P4 · cancellation: between pages nothing more is planned or run; during a run the next purchase is not made", async () => {
  const s = scaleWorld({ universe: universe(1000) });
  await s.run(await s.plan());
  const pending = await s.plan();
  const c = await s.cancel();
  assertEquals(c.status, 200);
  assertEquals(c.body.code, "walk_cancelled");
  const p = await s.plan();
  assertEquals(p.status, 409);
  assertEquals(p.body.code, "walk_cancelled");
  const before = s.searches.length;
  const r = await s.run(pending);
  assertEquals(r.status, 409, "an approval from before the cancel does not run");
  assertEquals(s.searches.length, before);
  // A cancel for a walk that never ran is refused (nothing to cancel), not invented.
  const fresh = scaleWorld({ universe: universe(10), walkId: "atlas-never-ran" });
  assertEquals((await fresh.cancel()).status, 404);

  // DURING a run: the cancel lands while the search is running → the records are not bought.
  const m = scaleWorld({ universe: universe(1000), walkId: "atlas-mid" });
  await m.run(await m.plan());
  const recordsBefore = [...m.recordBuys.values()].reduce((a, b) => a + b, 0);
  const page2 = await m.plan();
  m.armCancelDuringSearch();
  const mid = await m.run(page2);
  assertEquals(mid.status, 200);
  assert(mid.body.cancelledAt, "the run says it was cancelled");
  assertEquals([...m.recordBuys.values()].reduce((a, b) => a + b, 0), recordsBefore, "no record bought after the cancel");
  assertStringIncludes(JSON.stringify(mid.body.steps), "cancelled by the owner");
});

Deno.test("P4 · a different search under the same walk id is refused; the walk state stays bounded", () => {
  // (The handler fixture reads every query the same recorded way, so this is checked on the pure walk.)
  // A different base (locations, industries, sizes) is a different walk.
  const input = { scraperMode: "short" as const, maxItems: 100, locations: ["United States"], industryIds: ["25", "49"], companySize: ["11-50"] };
  const w = advanceWalk(null, { walkId: "w", input, slice: slicesFor(input)[0], rows: 100, max: 100, newCompanies: 80, planId: "p", now: new Date("2026-12-24T00:00:00Z") });
  assertEquals(nextSlice(w, { ...input, industryIds: ["4"] }).status, "different_search");
  assertEquals(nextSlice(w, input).status, "next");
  assertEquals(walkBase(input), walkBase({ ...input, maxItems: 5 }), "maxItems is not part of the search");
  // Ruled-out pages are capped.
  const big = advanceWalk(w, { walkId: "w", input, slice: slicesFor(input)[1], rows: 10, max: 100, newCompanies: 0, planId: "p2", now: new Date(), ruledOut: Array.from({ length: MAX_WALK_RULED_OUT + 50 }, (_, i) => `syn-${i}`) });
  assertEquals(big.ruled_out!.length, MAX_WALK_RULED_OUT);
  assert(JSON.stringify(big).length < 200_000, "the stored walk stays small");
});

Deno.test("P4 · without the walk store (the hosted default) every plan is the whole search, exactly as before", async () => {
  const w = broadWorld({ universe: universe(1000) });
  (w.d as Any).recordRunPlan = () => Promise.resolve("p");
  const p1 = await broadPlan(w, { allow_review_only: true });
  const p2 = await broadPlan(w, { allow_review_only: true });
  assertEquals(p1.body.plan!.planHash, p2.body.plan!.planHash);
  assertEquals((p1.body as Body).walk, undefined);
  assertEquals(w.requests.filter((q) => q.actor === SEARCH_ACTOR || q.actor === RECORD_ACTOR).length, 0, "planning calls no provider");
});
