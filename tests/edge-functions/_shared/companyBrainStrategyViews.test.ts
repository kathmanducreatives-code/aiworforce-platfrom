// W2 (2026-12-24): agent views carry the strategic layer; strategic blocks, stamps, the inspector
// payload and the shadow comparison exist — and nothing an agent already receives changes.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { MemoryItem } from "../../../supabase/functions/_shared/brainMemoryModel.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import {
  agentBrainStamp, agentStrategyStamp, lisaView, orionView, renderBrainMemoryBlock, strategicContextBlock, strategicInspection, strategyOf,
} from "../../../supabase/functions/_shared/companyBrainAgentViews.ts";
import { summarizeShadow } from "../../../supabase/functions/_shared/brainStrategy/shadow.ts";
import { goalLinks, orionGoalShadow } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import type { BrainStrategy } from "../../../supabase/functions/_shared/brainStrategy/strategy.ts";
import type { BrainGoal } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import type { RelevanceSubject } from "../../../supabase/functions/_shared/brainStrategy/commercialRelevance.ts";

// The ORION comparison (moved into orionRecommendations.ts in W3, to avoid an import cycle).
const shadowGoalMatch = (goals: readonly BrainGoal[], s: BrainStrategy, subj: RelevanceSubject, text: string) =>
  orionGoalShadow(s, goalLinks(goals, text), { ref: subj.ref, text: `${text} ${subj.location ?? ""}`, why: { status: "none", date: null, date_basis: null, at_least: false, age_days: null, verification: null, summary: null, refs: [], link: null }, facts: subj.industry ? { industry: subj.industry, employee_count: null } : null })!;

const A = "aaaaaaaa-0000-4000-8000-000000000001";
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
  triggers: ["opening a new warehouse", "hiring a dock supervisor"],
  goals: { gtm: "Win logistics customers in the Midwest by March" },
};
async function load(profile: Row | null = PROFILE, memory: MemoryItem[] = []): Promise<SharedBrainContext> {
  const r = await loadCompanyBrainContext(fakeDb({
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: profile ? [{ workspace_id: A, profile, updated_at: at("2026-11-20T00:00:00Z"), onboarding_completed: true }] : [],
    company_brain_memory: memory,
    company_brain_revisions: [{ workspace_id: A, revision: 2, changed_sections: ["goals"], written_at: at("2026-11-01T00:00:00Z"), actor_kind: "user" }],
    company_brain_memory_proposals: [],
  }), A, { userId: USER, now: NOW });
  assert(r.ok);
  return r.context;
}

Deno.test("W2 views: ORION and LISA views gain parsed goals; every existing field is unchanged", async () => {
  const c = await load();
  const o = orionView(c, NOW);
  assertEquals(o.goals, c.goals, "raw goals untouched");
  assertEquals(o.strategic_goals.length, 1);
  assertEquals(o.strategic_goals[0].targets.places, ["midwest"]);
  assertEquals(o.strategy_id, c.strategy!.strategy_id);
  const l = lisaView(c, ["acme.example"], NOW);
  assertEquals(l.priorities, c.goals.map((g) => g.text), "raw priorities untouched");
  assertEquals(l.monitored_accounts, ["acme.example"]);
  assertEquals(l.watch_triggers.map((t) => t.type).sort(), ["expansion", "hiring"]);
  assert(l.research_intents.length > 0);
  assertEquals(l.research_intents[0].place, "midwest");
  assert(l.research_intents.every((i) => i.industry === null || /logistics/i.test(i.industry)), "never wider than the Brain");
});

Deno.test("W2 views: the memory block and the B2.4 stamp agents already receive are byte-for-byte unchanged", async () => {
  const c = await load();
  const without = { ...c } as Partial<SharedBrainContext>;
  delete without.strategy;
  for (const agent of ["orion", "atlas", "lyra", "lisa"] as const) {
    assertEquals(renderBrainMemoryBlock(c, agent), renderBrainMemoryBlock(without as SharedBrainContext, agent));
  }
  assertEquals(Object.keys(agentBrainStamp(c, "orion")).sort(), ["agent", "brain_context_id", "brain_fingerprint", "brain_status"]);
});

Deno.test("W2 strategic blocks: task-specific, provenance-tagged, honest when there is no Brain", async () => {
  const c = await load();
  const lisa = strategicContextBlock(c, "lisa.monitoring", NOW);
  const orion = strategicContextBlock(c, "orion.brief", NOW);
  assertStringIncludes(lisa.split("\n")[1], "Watch for");
  assertStringIncludes(orion.split("\n")[1], "Goal:");
  assertStringIncludes(orion, "[profile goals.gtm]");
  assertStringIncludes(orion, "due 2027-03-31");
  assert(strategicContextBlock(c, "atlas.sourcing", NOW, 200).length <= 200);
  const none = await load(null);
  assertEquals(strategicContextBlock(none, "orion.brief", NOW), "STRATEGIC CONTEXT (orion.brief): none — this workspace has no Company Brain yet.");
});

Deno.test("W2 stamps: a separate strategy stamp; null context and contexts without a strategy never throw", async () => {
  const c = await load();
  const s = agentStrategyStamp(c, "orion.brief", NOW);
  assertEquals(s.strategy_id, c.strategy!.strategy_id);
  assertEquals(s.strategy_version, "bstrat3");
  assert(s.strategic_context_id?.startsWith("sctx1:"));
  assertEquals(s.goals_parsed, 1);
  assertEquals(agentStrategyStamp(null, "lisa.monitoring").understanding_level, "unavailable");
  const legacy = { ...c } as Partial<SharedBrainContext>;
  delete legacy.strategy;
  const ctx = legacy as SharedBrainContext;
  assertEquals(strategyOf(ctx).goals, []);
  assertEquals(orionView(ctx, NOW).strategic_goals, []);
  assertEquals(lisaView(ctx, [], NOW).research_intents, []);
});

Deno.test("W2 inspector: what each agent WOULD receive, with goals, deadlines and gaps", async () => {
  const c = await load();
  const i = strategicInspection(c, NOW);
  assertEquals(i.strategy_id, c.strategy!.strategy_id);
  assertEquals(Object.keys(i.blocks).sort(), ["atlas", "lisa", "lyra", "orion"]);
  assertEquals(i.goals, [{ text: "Win logistics customers in the Midwest by March", source: "profile goals.gtm", objective: "acquire_customers", confidence: "high", deadline: "2027-03-31", deadline_anchor: "written" }]);
  assert(i.gaps.some((g) => g.section === "problems you solve"));
  assertEquals(i.learned, 0);
  assert(JSON.stringify(i).length < 12_000, "bounded payload");
});

Deno.test("W2 shadow: word matching vs concept matching, per goal, recorded without deciding anything", async () => {
  const c = await load();
  const s = strategyOf(c);
  const fortScott = shadowGoalMatch(c.goals, s, { ref: "fs", industry: "Truck transportation", location: "Fort Scott, Kan." }, "Prairie Freight, truck transportation, Fort Scott, Kan.");
  const austin = shadowGoalMatch(c.goals, s, { ref: "au", industry: "Logistics", location: "Austin, Texas" }, "Lone Star Logistics, logistics company in Austin, Texas");
  const columbus = shadowGoalMatch(c.goals, s, { ref: "co", industry: "Logistics", location: "Columbus, OH" }, "Buckeye Logistics, logistics, Columbus, OH");
  assertEquals(fortScott.rows[0].verdict, "concept_only", JSON.stringify(fortScott));
  assertEquals(austin.rows[0].verdict, "lexical_only", "shares 'logistics' but Texas refutes the Midwest goal");
  assertEquals(columbus.rows[0].verdict, "both");
  assertEquals(summarizeShadow([fortScott, austin, columbus]), { subjects: 3, both: 1, lexical_only: 1, concept_only: 1, neither: 0, agreement: 0.333 });
  assertEquals(summarizeShadow([]).agreement, null);
});
