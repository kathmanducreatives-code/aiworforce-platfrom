// W5 (2026-12-25): goal-driven LISA research, behind AGENTORY_LISA_GOAL_RESEARCH (off by default).
// Goals choose the WORDS of the existing templates (place, industry order); never the number of
// queries, the categories, the judging target or the scope. Offline: no Firecrawl call, $0.
import { assert, assertEquals, assertNotEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { MemoryItem } from "../../../../supabase/functions/_shared/brainMemoryModel.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { collectContext, runPass, targetFor } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { planJobSearch, planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { goalResearchEnabled, goalSearchFocus, LISA_GOAL_RESEARCH_FLAG } from "../../../../supabase/functions/_shared/lisa/goalResearch.ts";
import { placePhrase, rotationOf, searchPlace } from "../../../../supabase/functions/_shared/brainStrategy/placePhrases.ts";
import { regionStates } from "../../../../supabase/functions/_shared/brainStrategy/concepts.ts";
import { countingBudget, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import type { WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { memoryStore } from "./lisaFixtures.ts";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const USER = "11111111-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-24T12:00:00.000Z");

type Row = Record<string, unknown>;
function fakeDb(tables: Record<string, Array<Row | MemoryItem>>): LoaderDb {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])] as Row[];
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select() { return q; },
        eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
        in(c: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        order(c: string, o: { ascending: boolean }) { rows.sort((x, y) => (String(x[c]) < String(y[c]) ? -1 : 1) * (o.ascending ? 1 : -1)); return q; },
        limit(n: number) { rows = rows.slice(0, n); return q; },
        then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
      };
      return q;
    },
  };
}
const PROFILE = {
  schema_version: 2,
  company: { name: "DockFlow", description: "Dock scheduling software for warehouses" },
  target_customer: { industries: ["Manufacturing", "Logistics"], geography: ["United States"] },
  triggers: ["opening a new warehouse"],
  goals: { gtm: "Win logistics customers in the Midwest by March" },
};
async function brain(profile: Row = PROFILE): Promise<SharedBrainContext> {
  const r = await loadCompanyBrainContext(fakeDb({
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: [{ workspace_id: A, profile, updated_at: "2026-11-20T00:00:00.000Z", onboarding_completed: true }],
    company_brain_memory: [] as MemoryItem[], company_brain_revisions: [], company_brain_memory_proposals: [],
  }), A, { userId: USER, now: NOW });
  assert(r.ok);
  return r.context;
}
const market = (over: Partial<WatchSubject> = {}): WatchSubject =>
  ({ kind: "market", domain: null, name: "ICP", origin: "icp", categories: ["expansion", "funding", "hiring", "product_launch", "leadership_change", "technology"], cadence_minutes: 10080, ...over });
const plan = (b: SharedBrainContext | null, s: WatchSubject, on: boolean, now = NOW) => planQueries(s, collectContext(b, now, s, { goalResearch: on }));
const todays = searchPlace("midwest", rotationOf(NOW)).phrase;

Deno.test("W5 switch: off unless AGENTORY_LISA_GOAL_RESEARCH is explicitly on; off = today's plan exactly", async () => {
  assertEquals(LISA_GOAL_RESEARCH_FLAG, "AGENTORY_LISA_GOAL_RESEARCH");
  assertEquals(goalResearchEnabled(() => undefined), false);
  assertEquals(goalResearchEnabled(() => "maybe"), false);
  for (const v of ["true", "1", "on"]) assertEquals(goalResearchEnabled(() => v), true);
  const b = await brain();
  const s = market();
  const ctx = collectContext(b, NOW, s, { goalResearch: false });
  assertEquals("focus" in ctx, false);
  assertEquals(collectContext(b, NOW, s), ctx, "the default reads the switch, which is off");
  assert(plan(b, s, false).every((p) => !("focus" in p)));
});

Deno.test("W5 on: the goal's place and segment fill the same templates; the count is identical", async () => {
  const b = await brain();
  const s = market();
  const off = plan(b, s, false), on = plan(b, s, true);
  assertEquals(on.length, off.length, "replace, never add: the approved price was counted from these templates");
  assertEquals(on.map((p) => p.category), off.map((p) => p.category));
  assert(regionStates("midwest").map(placePhrase).includes(todays));
  const exp = on.filter((p) => p.category === "expansion").map((p) => p.query);
  assertStringIncludes(exp[0], "Logistics company announces new manufacturing plant " + todays, "the goal's segment first");
  assert(exp.every((q) => q.endsWith(todays) && !q.includes("United States")));
  assert(off.some((p) => p.query.includes("United States")), "today: national");
  for (const p of on) assertEquals(p.focus, { goal_id: p.focus!.goal_id, why: 'goal "Win logistics customers in the Midwest by March"' });
  assert(on[0].focus!.goal_id);
});

Deno.test("W5: a region is searched one state per day, rotated; the same day is stable", async () => {
  const b = await brain();
  const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000);
  const placeOn = (d: Date) => goalSearchFocus(b, market(), { industries: ["Manufacturing", "Logistics"], geographies: ["United States"] }, d)!.place;
  assertEquals(placeOn(NOW), placeOn(new Date(NOW.getTime() + 3_600_000)));
  const seen = new Set(Array.from({ length: 12 }, (_, i) => placeOn(day(i))));
  assertEquals(seen.size, 12, "every Midwest state within twelve days");
  for (const p of seen) assert(regionStates("midwest").map(placePhrase).includes(p!));
  assertNotEquals(placeOn(NOW), placeOn(day(1)));
  assertEquals(searchPlace("ohio", 5), { phrase: "Ohio", of_region: null });
  assertEquals(placePhrase("north dakota"), "North Dakota");
});

Deno.test("W5 never widens: a goal place outside the Brain's geography, or a goal segment it does not search, changes nothing", async () => {
  const tx = await brain({ ...PROFILE, target_customer: { industries: ["Manufacturing", "Logistics"], geography: ["Texas"] } });
  const s = market();
  const f = goalSearchFocus(tx, s, { industries: ["Manufacturing", "Logistics"], geographies: ["Texas"] }, NOW);
  assertEquals(f?.place ?? null, null, "Midwest is outside Texas: a scope question, never a search");
  assert(plan(tx, s, true).every((p) => !/Ohio|Indiana|Iowa|Kansas|Michigan|Minnesota|Missouri|Nebraska|Dakota|Wisconsin|Illinois|Midwest/.test(p.query)));
  const mfg = await brain({ ...PROFILE, target_customer: { industries: ["Manufacturing"], geography: ["Texas"] } });
  assertEquals(goalSearchFocus(mfg, s, { industries: ["Manufacturing"], geographies: ["Texas"] }, NOW), null, "logistics is not searched today: never added");
  assertEquals(plan(mfg, s, true), plan(mfg, s, false));
});

Deno.test("W5: the user's plan wins — named geographies or industries are never replaced", async () => {
  const b = await brain();
  const scoped = market({ scope: { industries: ["Manufacturing"], geographies: ["Georgia"] } });
  assertEquals(plan(b, scoped, true), plan(b, scoped, false));
  const geoOnly = market({ scope: { industries: [], geographies: ["Georgia"] } });
  assert(plan(b, geoOnly, true).every((p) => p.query.includes("Georgia")));
});

Deno.test("W5: only categories the watch already runs; company watches and missing Brains are untouched", async () => {
  const b = await brain();
  // The goal's trigger (expansion, from the declared "opening a new warehouse") is not watched here.
  const fundingOnly = market({ categories: ["funding"] });
  assertEquals(collectContext(b, NOW, fundingOnly, { goalResearch: true }).focus, undefined);
  assertEquals(plan(b, fundingOnly, true), plan(b, fundingOnly, false));
  const company: WatchSubject = { kind: "company", domain: "acme.example", name: "Acme", origin: "user", categories: ["expansion"], cadence_minutes: 10080 };
  assertEquals(plan(b, company, true), plan(b, company, false));
  assertEquals(plan(null, market(), true), plan(null, market(), false));
  const noGoals = await brain({ ...PROFILE, goals: {}, triggers: [] });
  assertEquals(plan(noGoals, market(), true), plan(noGoals, market(), false));
});

Deno.test("W5 parity: counts equal across category sets, small targets, roles and the user's search cap", async () => {
  const b = await brain();
  const variants: WatchSubject[] = [
    market(), market({ categories: ["expansion"] }), market({ categories: ["expansion", "hiring"], roles: ["dock supervisor", "warehouse manager"] }),
    market({ limits: { max_searches: 3 } }), market({ scope: { industries: [], geographies: [], company_size: { min: 10, max: 200 } } }),
    market({ scope: { industries: [], geographies: [], facility_types: ["distribution_center"] } }),
  ];
  for (const s of variants) {
    for (let d = 0; d < 12; d++) {
      const now = new Date(NOW.getTime() + d * 86_400_000);
      assertEquals(plan(b, s, true, now).length, plan(b, s, false, now).length, JSON.stringify(s.categories));
    }
    const jOn = planJobSearch(s, collectContext(b, NOW, s, { goalResearch: true })), jOff = planJobSearch(s, collectContext(b, NOW, s, { goalResearch: false }));
    assertEquals(jOn?.keywords ?? null, jOff?.keywords ?? null);
    assertEquals(jOn?.max_results ?? null, jOff?.max_results ?? null, "job results bounded the same");
  }
});

Deno.test("W5: judging is unchanged — the target a signal is checked against keeps the Brain's geography", async () => {
  const b = await brain();
  const s = market();
  const before = targetFor(s, b, NOW);
  Deno.env.set(LISA_GOAL_RESEARCH_FLAG, "true");
  try {
    assertEquals(targetFor(s, b, NOW), before);
    assertEquals(before.geographies, ["United States"]);
    // A real pass over recorded empty responses: same number of planned and sent queries, $0.
    const sent: string[] = [];
    const r = await runPass({ workspace_id: "ws-fixture", subject: s, brain: b, store: memoryStore(), budget: countingBudget(100), now: NOW, method: "lisa_v2_scheduled", timeout_ms: 50,
      source: fixtureSource((q) => { sent.push(q); return { hits: [], error: null, credits: 1 }; }) });
    assertEquals(r.counts.queries_planned, plan(b, s, false).length);
    assert(sent.some((q) => q.includes(todays)));
  } finally { Deno.env.delete(LISA_GOAL_RESEARCH_FLAG); }
});

Deno.test("W5 wiring: one composition point; the pre-approval estimate and the plan text are not touched", () => {
  const read = (p: string) => Deno.readTextFileSync(new URL(`../../../../supabase/functions/${p}`, import.meta.url));
  const pl = read("_shared/lisa/pipeline.ts");
  assertEquals((pl.match(/goalSearchFocus\(/g) ?? []).length, 1);
  for (const f of ["_shared/monitoringPlan.ts", "lisa-monitor/handler.ts", "_shared/lisa/relevance.ts", "_shared/lisa/fixtureMode.ts"]) assert(!read(f).includes("goalResearch"), f);
  try { assert(!Deno.readTextFileSync(new URL("../../../../src/lib/monitoringPlanView.ts", import.meta.url)).includes("goal")); } catch { /* absent */ }
});
