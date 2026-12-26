// W3 + W4 (2026-12-24, shadow mode): ORION cards and LISA relevance RECORD word-vs-concept goal
// matching beside their output — and everything they already produce is unchanged.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import type { MemoryItem } from "../../../supabase/functions/_shared/brainMemoryModel.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { buildLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import {
  buildRecommendations, orionGoalShadowMeta, recommendationFact, recommendationView, renderRecommendations, type RecommendationInput,
} from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { evaluateRelevance } from "../../../supabase/functions/_shared/lisa/relevance.ts";
import type { LisaSignal, Relevance } from "../../../supabase/functions/_shared/lisa/types.ts";
import { BRAIN_SHADOW_FLAG, goalRef, lisaLexicalGoalWords } from "../../../supabase/functions/_shared/brainStrategy/shadow.ts";
import { strategyOf } from "../../../supabase/functions/_shared/companyBrainAgentViews.ts";
import { containsContactData } from "../../../supabase/functions/_shared/lisa/persistence.ts";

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
  target_customer: { industries: ["Logistics"], geography: ["United States"] },
  triggers: ["opening a new warehouse"],
  goals: { gtm: "Win logistics customers in the Midwest by March" },
};
async function brain(): Promise<SharedBrainContext> {
  const r = await loadCompanyBrainContext(fakeDb({
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: [{ workspace_id: A, profile: PROFILE, updated_at: "2026-11-20T00:00:00.000Z", onboarding_completed: true }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
  }), A, { userId: USER, now: NOW });
  assert(r.ok);
  return r.context;
}
async function withFlag<T>(value: string | null, f: () => Promise<T> | T): Promise<T> {
  const before = Deno.env.get(BRAIN_SHADOW_FLAG);
  if (value === null) Deno.env.delete(BRAIN_SHADOW_FLAG); else Deno.env.set(BRAIN_SHADOW_FLAG, value);
  try { return await f(); } finally { if (before === undefined) Deno.env.delete(BRAIN_SHADOW_FLAG); else Deno.env.set(BRAIN_SHADOW_FLAG, before); }
}

// ─────────────────────────────────────────────────────────────── ORION (W3) ──

const base = (id: string, type: EvidenceItem["source_type"], name: string, domain: string | null, content: string): EvidenceItem => ({
  id: `${type}:${id}`, workspace_id: A, source_type: type, source_url: null, published_at: null, retrieved_at: "2026-12-20T00:00:00Z",
  subject: { name, domain }, content, verification: "single_source", confidence: "medium",
  permissions: { scope: "workspace", workspace_id: A }, provenance: { table: type === "lead" ? "lead_candidates" : "signal_events", record_id: id },
});
const lead = (id: string, name: string, domain: string, content: string, signalId: string | null): EvidenceItem => ({
  ...base(id, "lead", name, domain, content), verification: "inference",
  atlas: { verdict: "qualified", verified_at: "2026-12-20T10:00:00Z", stale: false, signal_id: signalId },
});
const sig = (id: string, name: string, content: string): EvidenceItem => ({ ...base(id, "lisa_signal", name, null, content), published_at: "2026-12-10T00:00:00Z" });

function orionInput(b: SharedBrainContext, strategy: boolean): RecommendationInput {
  const all = [
    lead("L1", "Prairie Freight", "prairiefreight.example", "Lead qualified truck transportation, Fort Scott, Kan.", "S1"),
    lead("L2", "Lone Star Logistics", "lonestar.example", "Lead qualified logistics company in Austin, Texas", null),
    lead("L3", "Buckeye Logistics", "buckeye.example", "Lead qualified logistics, Columbus, OH", null),
    sig("S1", "Prairie Freight", "Prairie Freight opens a new warehouse in Fort Scott, Kan."),
  ];
  const sample = all.slice();
  return {
    table: buildLeadTable(all, sample), sample, all, goals: b.goals, now: NOW,
    ...(strategy ? { strategy: strategyOf(b), leadFacts: new Map([["L1", { industry: "Truck Transportation", employee_count: "120" }]]) } : {}),
  };
}
// `strategic_fit` is the card's goal text; with the W6 switch off it orders nothing.
const strip = <T extends { goal_shadow?: unknown; strategic_fit?: { shown: boolean } }>(c: T) => {
  assert(!c.strategic_fit?.shown);
  const { goal_shadow: _g, strategic_fit: _f, ...rest } = c; return rest;
};

Deno.test("W3 ORION: the shadow record never reaches a rendered, prompted or stored view; the goal text is the shared contract's", async () => {
  const b = await brain();
  const off = buildRecommendations({ ...orionInput(b, true), shadow: false });
  const on = buildRecommendations(orionInput(b, true));
  const why = recommendationView(on).map((c) => c.why_it_matters);
  assert(why[0].includes('serves your goal "Win logistics customers in the Midwest by March"'), why[0]);
  const of = (n: string) => why[on.findIndex((c) => c.name === n)];
  assert(of("Lone Star Logistics").includes("serves no stated Company Brain goal") && !of("Lone Star Logistics").includes("shares"), of("Lone Star Logistics"));
  assert(of("Buckeye Logistics").includes("is in the market of your goal") && of("Buckeye Logistics").includes("no current buying trigger"), of("Buckeye Logistics"));
  assert(off.every((c) => c.goal_shadow === undefined));
  assert(on.every((c) => c.goal_shadow !== undefined));
  assertEquals(on.map(strip), off.map(strip));
  assertEquals(recommendationFact(on).text, recommendationFact(off).text, "the prompt fact does not change");
  assertEquals(renderRecommendations(on), renderRecommendations(off));
  assertEquals(JSON.stringify(recommendationView(on)), JSON.stringify(recommendationView(off)), "the panel's stored view does not change");
  assert(!JSON.stringify(recommendationView(on)).includes("goal_shadow"));
});

Deno.test("W3 ORION: verdicts per company — concept-only, word-only and both", async () => {
  const b = await brain();
  const cards = buildRecommendations(orionInput(b, true));
  const v = (name: string) => cards.find((c) => c.name === name)!.goal_shadow!.rows[0].verdict;
  assertEquals(v("Prairie Freight"), "concept_only", "freight is logistics, Fort Scott, Kan. is Midwest — no shared word");
  assertEquals(v("Lone Star Logistics"), "lexical_only", "shares 'logistics', but Texas is not the Midwest");
  assertEquals(v("Buckeye Logistics"), "both");
  const g = strategyOf(b).goals[0];
  assertEquals(cards[0].goal_shadow!.rows[0].goal_ref, goalRef(g.id));
  assert(/^gref-[a-p]{8}$/.test(goalRef(g.id)));
});

Deno.test("W3 ORION: the message-metadata record is bounded, summarised, text-free and contact-safe", async () => {
  const b = await brain();
  const cards = buildRecommendations(orionInput(b, true));
  const meta = orionGoalShadowMeta(cards)!.orion_goal_shadow;
  assertEquals(meta.strategy_id, b.strategy!.strategy_id);
  assertEquals(meta.summary, { subjects: 3, both: 1, lexical_only: 1, concept_only: 1, neither: 0, agreement: 0.333 });
  assertEquals(meta.cards.length, 3);
  const dump = JSON.stringify(meta);
  assert(!dump.includes("Win logistics customers"), "goal text is not copied into the record");
  assertEquals(containsContactData(meta), false);
  assertEquals(orionGoalShadowMeta(buildRecommendations(orionInput(b, false))), null);
  assertEquals(orionGoalShadowMeta(null), null);
});

// ─────────────────────────────────────────────────────────────── LISA (W4) ──

const lisaSignal = (title: string, over: Partial<LisaSignal> = {}): LisaSignal => ({
  company_name: title.split(" ").slice(0, 2).join(" "), company_domain: null, subject_type: "company", category: "expansion",
  title, description: "", evidence: [], event_date: "2026-12-15T00:00:00Z", dedupe_key: `k-${title.length}`,
  verification: { level: "corroborated" }, ...over,
} as unknown as LisaSignal);
const W = { kind: "market" as const, origin: "icp" as const };
const stripRel = (r: Relevance) => { const { goal_shadow: _g, ...rest } = r; return rest; };

Deno.test("W4 LISA: relevance records the goal shadow; score, band, reasons and why_it_matters are unchanged", async () => {
  const b = await brain();
  const s = lisaSignal("Buckeye Logistics opens a new warehouse in Columbus, Ohio");
  const on = evaluateRelevance(s, b, W, NOW);
  const off = await withFlag("false", () => evaluateRelevance(s, b, W, NOW));
  assertEquals(off.goal_shadow, undefined);
  assert(on.goal_shadow);
  assertEquals(stripRel(on), off);
  assertEquals(on.goal_shadow!.rows[0].verdict, "both");
  assertEquals(on.goal_shadow!.rows[0].shared_words, ["logistics"]);
  assertEquals(containsContactData(on), false);
});

Deno.test("W4 LISA: the word rule is LISA's own; concept matching finds what words miss and refutes what they over-claim", async () => {
  const b = await brain();
  assertEquals(lisaLexicalGoalWords("Win logistics customers in the Midwest by March", "logistics firm expands"), ["logistics"]);
  const fort = evaluateRelevance(lisaSignal("Prairie Freight opens a new warehouse in Fort Scott, Kan."), b, W, NOW);
  assertEquals(fort.goal_shadow!.rows[0].verdict, "concept_only");
  const tex = evaluateRelevance(lisaSignal("Lone Star Logistics opens a new warehouse in Austin, Texas"), b, W, NOW);
  assertEquals(tex.goal_shadow!.rows[0].verdict, "lexical_only");
  assertEquals(tex.goal_shadow!.rows[0].concept_matched, []);
});

Deno.test("W4 LISA: no shadow for excluded events, a missing Brain, a Brain without goals, or with the flag off", async () => {
  const b = await brain();
  const excluded = evaluateRelevance(lisaSignal("Buckeye Logistics opens a warehouse in Columbus, Ohio"),
    { ...b, exclusions: { ...b.exclusions, companies: ["Buckeye Logistics"] } }, W, NOW);
  assertEquals(excluded.band, "excluded");
  assertEquals(excluded.goal_shadow, undefined);
  assertEquals(evaluateRelevance(lisaSignal("Buckeye Logistics opens a warehouse"), null, W, NOW).goal_shadow, undefined);
  const noStrategy = { ...b } as Partial<SharedBrainContext>; delete noStrategy.strategy;
  assertEquals(evaluateRelevance(lisaSignal("Buckeye Logistics opens a warehouse"), noStrategy as SharedBrainContext, W, NOW).goal_shadow, undefined);
  const r = await withFlag("FALSE", () => evaluateRelevance(lisaSignal("Buckeye Logistics opens a warehouse in Ohio"), b, W, NOW));
  assertEquals(r.goal_shadow, undefined);
  const unset = await withFlag(null, () => evaluateRelevance(lisaSignal("Buckeye Logistics opens a warehouse in Ohio"), b, W, NOW));
  assert(unset.goal_shadow, "on by default");
});
