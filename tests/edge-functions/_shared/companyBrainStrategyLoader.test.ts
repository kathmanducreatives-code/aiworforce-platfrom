// W1 (2026-12-24): the shared loader attaches `strategy` — parsed goals, business understanding and
// approved learned-ranking preferences — derived from exactly what the context serves.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { MemoryItem } from "../../../supabase/functions/_shared/brainMemoryModel.ts";
import { brainContextId, loadCompanyBrainContext, type LoaderDb } from "../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { emptyStrategy, learnedRankingsOf, STRATEGY_VERSION } from "../../../supabase/functions/_shared/brainStrategy/strategy.ts";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const USER = "11111111-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-24T12:00:00.000Z");
const at = (iso: string) => new Date(iso).toISOString();

let seq = 0;
function item(over: Partial<MemoryItem> = {}): MemoryItem {
  seq++;
  return {
    id: `m-${seq}`, workspace_id: A, kind: "preference", category: "icp", fact_key: `k.${seq}`, scope: "workspace", scope_ref: null,
    value_type: "text", value: "x", version: 1, source_type: "user_provided", source_ref: null, source_url: null,
    verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active", persistence: "persistent",
    approval_status: "not_required", created_by_kind: "user", created_by_agent: null, approved_by: null, proposal_id: null,
    observed_at: at("2026-12-01T00:00:00Z"), review_at: null, expires_at: null, updated_at: at("2026-12-01T00:00:00Z"), redacted_at: null, ...over,
  };
}
const learned = (over: Partial<MemoryItem>) => item({
  category: "learned_ranking", value_type: "object", source_type: "agent_suggestion", created_by_kind: "agent", created_by_agent: "orion",
  approval_status: "approved", approved_by: USER, proposal_id: `prop-${seq + 1}`, verification_status: "user_confirmed", ...over,
});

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
  target_customer: { industries: ["Logistics"], geography: ["Midwest"], company_size: { min: 50, max: 1000 } },
  buyer_personas: { titles: ["VP Operations"] },
  // Stored shape: a flat list; the canonical compiler files it under triggers.declared.
  triggers: ["opening a new warehouse"],
  goals: { gtm: "Win 10 new logistics customers in Ohio by March" },
};
function world(extraMemory: MemoryItem[] = []): Record<string, Array<Row | MemoryItem>> {
  return {
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: [
      { workspace_id: A, profile: PROFILE, updated_at: at("2026-11-20T00:00:00Z"), onboarding_completed: true },
      { workspace_id: B, profile: { schema_version: 2, company: { name: "Tenant B" }, goals: { gtm: "Win Gambling clients in Nevada" } }, updated_at: at("2026-11-20T00:00:00Z"), onboarding_completed: true },
    ],
    company_brain_memory: [
      item({ kind: "fact", category: "goals", fact_key: "goal.demos", value: "Book 20 demos in 90 days", updated_at: at("2026-12-10T00:00:00Z") }),
      item({ kind: "fact", category: "products", fact_key: "product.dockflow", value: "DockFlow appointment scheduler" }),
      item({ workspace_id: B, kind: "fact", category: "goals", fact_key: "goal.b", value: "Win casino customers in Nevada" }),
      ...extraMemory,
    ],
    // The goals section was last written on 1 Nov 2026 — that, not the load date, anchors "by March".
    company_brain_revisions: [{ workspace_id: A, revision: 2, changed_sections: ["goals"], written_at: at("2026-11-01T00:00:00Z"), actor_kind: "user" }],
    company_brain_memory_proposals: [],
  };
}

Deno.test("W1 loader: every context carries a strategy built from what it serves", async () => {
  const r = await loadCompanyBrainContext(fakeDb(world()), A, { userId: USER, now: NOW });
  assert(r.ok);
  const s = r.context.strategy!;
  assertEquals(s.version, STRATEGY_VERSION);
  assert(/^bstrat1-[a-p]{8}$/.test(s.strategy_id), s.strategy_id);
  assertEquals(s.goals.map((g) => g.source), ["profile goals.gtm", r.context.goals[1].source]);
  assertEquals(s.goals[0].objective, "acquire_customers");
  assertEquals(s.goals[0].targets.places, ["ohio"]);
  assert(s.understanding.offer.products.includes("DockFlow appointment scheduler"), "approved product fact reaches the understanding");
  assert(s.understanding.buying_triggers.some((t) => t.type === "expansion"));
  assertEquals(s.learned, []);
  assertFalse(r.context.warnings.includes("strategy_unavailable"));
});

Deno.test("W1 loader: goal deadlines are anchored to when the goal was written, not the load time", async () => {
  const early = await loadCompanyBrainContext(fakeDb(world()), A, { userId: USER, now: NOW });
  const later = await loadCompanyBrainContext(fakeDb(world()), A, { userId: USER, now: new Date("2027-01-20T12:00:00Z") });
  assert(early.ok && later.ok);
  // Profile goal "by March", written 1 Nov 2026 → March 2027, stable across loads.
  assertEquals(early.context.strategy!.goals[0].horizon, { deadline: "2027-03-31", basis: "explicit_date", anchor: "written" });
  assertEquals(later.context.strategy!!.goals[0].horizon, early.context.strategy!.goals[0].horizon);
  // Memory goal "in 90 days", updated 10 Dec 2026 → 10 Mar 2027, not 90 days after each load.
  assertEquals(early.context.strategy!.goals[1].horizon, { deadline: "2027-03-10", basis: "relative", anchor: "written" });
  assertEquals(later.context.strategy!!.goals[1].horizon, early.context.strategy!.goals[1].horizon);
});

Deno.test("W1 loader: context_id is unchanged by the strategy (stored ids stay comparable)", async () => {
  const w = world();
  const r = await loadCompanyBrainContext(fakeDb(w), A, { userId: USER, now: NOW });
  assert(r.ok);
  const servable = (w.company_brain_memory as MemoryItem[]).filter((m) => m.workspace_id === A);
  const expected = brainContextId({
    workspace_id: A, brain_updated_at: at("2026-11-20T00:00:00Z"), onboarding_completed: true,
    served: servable.map((m) => `${m.id}@${m.version}`), excluded: [],
  });
  assertEquals(r.context.context_id, expected);
  // Same inputs → same strategy id; a served change → a new one.
  const again = await loadCompanyBrainContext(fakeDb(w), A, { userId: USER, now: NOW });
  assert(again.ok);
  assertEquals(again.context.strategy!.strategy_id, r.context.strategy!.strategy_id);
  const changed = await loadCompanyBrainContext(fakeDb(world([item({ kind: "fact", category: "goals", fact_key: "goal.new", value: "Enter the Nordic market" })])), A, { userId: USER, now: NOW });
  assert(changed.ok);
  assert(changed.context.strategy!.strategy_id !== r.context.strategy!.strategy_id);
  assertEquals(changed.context.strategy!.goals.at(-1)!.targets.places, ["nordics"]);
});

Deno.test("W1 loader: only APPROVED, well-formed learned-ranking preferences reach the strategy", async () => {
  const ok = learned({ fact_key: "learned.place.ohio", value: { feature: "place", key: "ohio", direction: "prefer", label: "Ohio" } });
  const pending = learned({ fact_key: "learned.place.texas", approval_status: "not_required", approved_by: null, proposal_id: null, value: { feature: "place", key: "texas", direction: "prefer", label: "Texas" } });
  const junk = learned({ fact_key: "learned.bad", value: { feature: "zodiac", key: "leo", direction: "prefer" } });
  const sideways = learned({ fact_key: "learned.dir", value: { feature: "place", key: "iowa", direction: "exclude" } });
  const r = await loadCompanyBrainContext(fakeDb(world([ok, pending, junk, sideways])), A, { userId: USER, now: NOW });
  assert(r.ok);
  assertEquals(r.context.strategy!.learned, [{ memory_id: ok.id, feature: "place", key: "ohio", direction: "prefer", label: "Ohio" }]);
});

Deno.test("W1 loader: no Brain → an honest empty strategy; tenant B never leaks into A's strategy", async () => {
  const none = await loadCompanyBrainContext(fakeDb({ workspace_members: [{ workspace_id: A, user_id: USER }] }), A, { userId: USER, now: NOW });
  assert(none.ok);
  assertEquals(none.context.strategy!.goals, []);
  assertEquals(none.context.strategy!.understanding.level, "none");
  assertEquals(none.context.strategy!.understanding.buying_triggers, []);
  const r = await loadCompanyBrainContext(fakeDb(world()), A, { userId: USER, now: NOW });
  assert(r.ok);
  const dump = JSON.stringify(r.context.strategy!);
  assertFalse(/Tenant B|Gambling|casino|nevada/i.test(dump));
});

Deno.test("W1 strategy helpers: emptyStrategy is valid and learnedRankingsOf ignores non-workspace or non-learned items", () => {
  const e = emptyStrategy("bctx1-abc");
  assertEquals(e.goals, []); assertEquals(e.learned, []); assertEquals(e.understanding.level, "none");
  assertEquals(learnedRankingsOf([
    item({ category: "learned_ranking", scope: "lead", scope_ref: "l1", value_type: "object", value: { feature: "place", key: "ohio", direction: "prefer" } }),
    item({ category: "icp", value_type: "object", value: { feature: "place", key: "ohio", direction: "prefer" } }),
  ]), []);
});
