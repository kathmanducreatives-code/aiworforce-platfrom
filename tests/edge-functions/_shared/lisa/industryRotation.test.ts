// LISA · every target industry gets its turn, at the same number of searches; and the words searches use.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { deterministicResearchPlan, refineResearchPlan, researchContextFromBrain, storedResearch, type ResearchContext } from "../../../../supabase/functions/_shared/lisa/researchPlan.ts";
import { industryRotationEnabled, planQueries, rotationTurn } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { watchFromPlan } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import type { LisaCategory, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";

const INDUSTRIES = ["Manufacturing", "Distribution", "Field Services", "Contracting"];
const CATS: LisaCategory[] = ["expansion", "hiring", "funding", "product_launch", "leadership_change", "technology"];
const ctx = (over: Partial<ResearchContext> = {}): ResearchContext => ({ ...researchContextFromBrain(null, { kind: "market", categories: CATS, industries: INDUSTRIES, geographies: ["Ohio"],
  company_size: { min: 10, max: 200 } }), ...over });
const watch = (research: WatchSubject["research"], extra: Partial<WatchSubject> = {}): WatchSubject => ({ kind: "market", domain: null, name: "ICP", origin: "icp", categories: CATS, cadence_minutes: 10080, research, ...extra });
const run = (w: WatchSubject, rotation: number) => planQueries(w, { industries: INDUSTRIES, geographies: ["Ohio"], year: 2026, rotation, company_size: { min: 10, max: 200 } });
const asWatch = (p: ReturnType<typeof deterministicResearchPlan>) => watch(p.queries.map((q) => ({ category: q.category, query: q.query, ...(q.variants ? { variants: q.variants.map((v) => v.query) } : {}) })));
const NOUN: Record<string, RegExp> = { Manufacturing: /manufacturer/, Distribution: /distributor/, "Field Services": /field service company/, Contracting: /contractor/ };
const covered = (qs: Array<{ query: string }>) => INDUSTRIES.filter((i) => qs.some((q) => NOUN[i].test(q.query)));

Deno.test("rotation off · the drafted plan has no variants and searches the first industry, as before", () => {
  const p = deterministicResearchPlan(ctx());
  assert(p.queries.every((q) => !q.variants && !q.industry) && !p.rotation);
  assertEquals(covered(p.queries), ["Manufacturing"]);
  assertEquals(run(asWatch(p), 0), run(asWatch(p), 7), "without variants every run is the approved plan exactly");
  assert(!industryRotationEnabled(() => undefined));
});
Deno.test("rotation on · every industry is covered at the same number of searches, every trigger by every industry over the turns", () => {
  const off = deterministicResearchPlan(ctx()), on = deterministicResearchPlan(ctx({ rotate_industries: true }));
  assertEquals(on.queries.length, off.queries.length, "the approved count, hence the cost, is unchanged");
  assertEquals(on.rotation, { industries: INDUSTRIES });
  const w = asWatch(on);
  assertEquals(covered(run(w, 0)).length, 4, "one run already spreads over all four");
  for (let t = 0; t < 8; t++) assertEquals(run(w, t).length, off.queries.length);
  for (const c of CATS) assertEquals(covered([0, 1, 2, 3].flatMap((t) => run(w, t).filter((q) => q.category === c))).length, 4, c);
  assertEquals(run(w, 5), run(w, 1), "a turn is deterministic: a retry in the same week asks the same");
});
Deno.test("rotation · only approved wordings are ever searched, and storage keeps them", () => {
  const on = deterministicResearchPlan(ctx({ rotate_industries: true }));
  const approved = new Set(on.queries.flatMap((q) => [q.query, ...(q.variants ?? []).map((v) => v.query)]));
  for (let t = 0; t < 6; t++) for (const q of run(asWatch(on), t)) assert(approved.has(q.query), q.query);
  const stored = storedResearch(JSON.parse(JSON.stringify(on)), CATS)!;
  assertEquals(stored.queries.map((q) => q.variants?.length), on.queries.map((q) => q.variants?.length));
  const w = watchFromPlan({ id: "p", kind: "icp", title: "t", status: "active", signal_categories: CATS, target: { industries: INDUSTRIES, locations: ["Ohio"], scope: { research: on } } } as never);
  assert(w.ok && w.watch.research!.every((r) => r.variants!.length === 3));
});
Deno.test("rotation · an excluded industry never gets a turn; a goal that chose an industry keeps it; a search cap still wins", () => {
  const ex = deterministicResearchPlan(ctx({ rotate_industries: true, excluded_terms: ["Contracting"] }));
  assert(!JSON.stringify(ex.queries).includes("contractor"));
  const goal = { goal_id: "g", text: "win distributors", source: "s", applied: true, segment: "Distribution", place: null, categories: ["hiring" as const], link: "goal_trigger" as const, left_out: [] };
  const g = deterministicResearchPlan(ctx({ rotate_industries: true, goal }));
  assert(g.queries.filter((q) => q.category === "hiring").every((q) => /distributor/.test(q.query) && !q.variants));
  assertEquals(run({ ...asWatch(deterministicResearchPlan(ctx({ rotate_industries: true }))), limits: { max_searches: 2 } }, 1).length, 2);
});
Deno.test("rotation · the model may not reword a rotating search (its other wordings would no longer match)", async () => {
  const base = deterministicResearchPlan(ctx({ rotate_industries: true }));
  const r = await refineResearchPlan(ctx({ rotate_industries: true }), base, () => Promise.resolve({ ok: true, model: "m", value: { queries: base.queries.map((q) => ({ objective_id: q.objective_id, query: `${q.query} news` })) } }));
  assertEquals(r.queries, base.queries);
});
Deno.test("rotation · template watches step through industries only when switched on; one turn per week", () => {
  const base = watch(undefined), n = run(base, 0).length;
  assertEquals(run(base, 3), run(base, 0));
  const on = { ...base, rotate_industries: true };
  assertEquals(run(on, 3).length, n);
  const seen = [0, 1, 2, 3].flatMap((t) => run(on, t)).map((q) => q.query).join(" ");
  for (const i of [/manufacturer/, /Distribution/, /Field Services/, /Contracting/]) assert(i.test(seen), String(i));
  assertEquals(rotationTurn(new Date("2026-12-28T00:00:00Z")) + 1, rotationTurn(new Date("2027-01-04T00:00:00Z")));
});
