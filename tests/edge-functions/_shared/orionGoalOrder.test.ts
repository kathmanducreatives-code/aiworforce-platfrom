// W6 (2026-12-25): goal-aware ORION order — a tie-break inside equal verification tier and stored fit,
// behind AGENTORY_ORION_GOAL_ORDER (off by default: shadow record only). Concept goal text on the card.
// Eligibility, exclusions, tiers, stored fits and D2 never change. Offline; no model.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import type { MemoryItem } from "../../../supabase/functions/_shared/brainMemoryModel.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { buildLeadTable, checkRankedList, recommendable, renderLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import {
  applyGoalOrder, buildRecommendations, rankTable, goalOrderEnabled, ORION_GOAL_ORDER_FLAG, orionGoalOrderMeta, recommendationFact, recommendationView,
  renderRecommendations, whyItMattersText, type RecommendationCard, type RecommendationInput,
} from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { strategyOf } from "../../../supabase/functions/_shared/companyBrainAgentViews.ts";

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
let seq = 0;
const learned = (key: string, direction: "prefer" | "deprioritize", basis: "stated" | "inferred"): MemoryItem => ({
  id: `m-${++seq}`, workspace_id: A, kind: "preference", category: "learned_ranking", fact_key: `learned.place.${key}`, scope: "workspace", scope_ref: null,
  value_type: "object", value: { feature: "place", key, direction, label: key, basis }, version: 1, source_type: "user_provided", source_ref: null, source_url: null,
  verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active", persistence: "persistent", approval_status: "not_required",
  created_by_kind: "user", created_by_agent: null, approved_by: null, proposal_id: null, observed_at: "2026-12-01T00:00:00.000Z", review_at: null,
  expires_at: null, updated_at: "2026-12-01T00:00:00.000Z", redacted_at: null,
});
async function brain(memory: MemoryItem[] = [], profile: Row = PROFILE): Promise<SharedBrainContext> {
  const r = await loadCompanyBrainContext(fakeDb({
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: [{ workspace_id: A, profile, updated_at: "2026-11-20T00:00:00.000Z", onboarding_completed: true }],
    company_brain_memory: memory, company_brain_revisions: [], company_brain_memory_proposals: [],
  }), A, { userId: USER, now: NOW });
  assert(r.ok);
  return r.context;
}
const base = (id: string, type: EvidenceItem["source_type"], name: string, domain: string | null, content: string): EvidenceItem => ({
  id: `${type}:${id}`, workspace_id: A, source_type: type, source_url: null, published_at: null, retrieved_at: "2026-12-20T00:00:00Z",
  subject: { name, domain }, content, verification: "single_source", confidence: "medium",
  permissions: { scope: "workspace", workspace_id: A }, provenance: { table: type === "lead" ? "lead_candidates" : "signal_events", record_id: id },
});
const lead = (id: string, name: string, content: string, verdict: "qualified" | "pending" = "qualified"): EvidenceItem => ({
  ...base(id, "lead", name, `${id.toLowerCase()}.example`, content), verification: "inference",
  atlas: { verdict, verified_at: "2026-12-20T10:00:00Z", stale: false, signal_id: id === "L1" ? "S1" : null },
});
// Delta has a current event and is alone at the top. Nothing separates Alamo (Texas), Buckeye (Ohio) and
// Cedar (no place): a tie, alphabetical without the switch. Midway (Ohio) is not verified: a lower tier.
const ALL = [
  lead("L1", "Delta Freight", "Lead qualified logistics company in Dallas, Texas"),
  lead("L2", "Alamo Logistics", "Lead qualified logistics company in Austin, Texas"),
  lead("L3", "Buckeye Logistics", "Lead qualified logistics company in Columbus, Ohio"),
  lead("L4", "Cedar Logistics", "Lead qualified logistics company"),
  lead("L5", "Midway Logistics", "Lead logistics company in Toledo, Ohio", "pending"),
  { ...base("S1", "lisa_signal", "Delta Freight", null, "Delta Freight opens a depot"), published_at: "2026-12-15T00:00:00Z" },
];
function input(b: SharedBrainContext | null, all = ALL, strategy = true): RecommendationInput {
  const i = { table: buildLeadTable(all, all), sample: all, all, goals: b?.goals ?? [], now: NOW, ...(b && strategy ? { strategy: strategyOf(b) } : {}) };
  return { ...i, table: rankTable(i) };
}
const names = (cs: readonly { name: string }[]) => cs.map((c) => c.name);
const stripFit = (c: RecommendationCard) => { const { strategic_fit: _f, ...rest } = c; return rest; };

Deno.test("W6 switch: off unless AGENTORY_ORION_GOAL_ORDER is explicitly on", () => {
  assertEquals(ORION_GOAL_ORDER_FLAG, "AGENTORY_ORION_GOAL_ORDER");
  assertEquals(goalOrderEnabled(() => undefined), false);
  assertEquals(goalOrderEnabled(() => "no"), false);
  for (const v of ["true", "1", "on", "ON"]) assertEquals(goalOrderEnabled(() => v), true);
});

Deno.test("W6 off: the order, tiers and offers are today's; the goal text follows the shared contract; only a record says what would move", async () => {
  const b = await brain();
  const i = input(b);
  const cards = buildRecommendations(i);
  const plain = buildRecommendations(input(b, ALL, false)); // same Brain goals, no strategy: today's cards
  const r = applyGoalOrder(i.table, cards, { enabled: false });
  assert(r.table === i.table && r.cards === cards, "nothing is rebuilt when off");
  assertEquals(names(r.cards), names(plain));
  const noGoal = (cs: readonly RecommendationCard[]) => recommendationView(cs).map(({ why_it_matters: _w, ...v }) => v);
  assertEquals(noGoal(r.cards), noGoal(plain), "only the goal text differs from a card without a strategy");
  assert(!recommendationFact(r.cards).text.includes("are ordered by your Company Brain goals"), "no claim of an order that was not used");
  assert(!renderRecommendations(r.cards).includes("approved preference"));
  assertEquals(r.cards.map((c) => stripFit({ ...c, goal_shadow: undefined } as RecommendationCard)), plain.map((c) => stripFit({ ...c, goal_shadow: undefined } as RecommendationCard)));
  assertEquals(r.record!.applied, false);
  assertEquals(r.record!.moved, 3, "Buckeye and Cedar would move up past Alamo");
  assertEquals(r.record!.rows.map((x) => [x.from, x.to]), [[3, 2], [4, 3], [2, 4]]);
});

Deno.test("W6 on: the Midwest company comes first INSIDE the tie; nothing crosses a tier or a better decision; the contract still holds", async () => {
  const b = await brain();
  const i = input(b);
  const r = applyGoalOrder(i.table, buildRecommendations(i), { enabled: true });
  // Buckeye matches the goal's segment AND place; Cedar matches the segment, place not known; Alamo's
  // Texas rules the Midwest goal out. Delta (a current event) and Midway (lower tier) do not move.
  assertEquals(names(r.table.rows), ["Delta Freight", "Buckeye Logistics", "Cedar Logistics", "Alamo Logistics", "Midway Logistics"]);
  assertEquals(names(r.cards), names(r.table.rows));
  assertEquals(r.table.rows.map((x) => x.position), [1, 2, 3, 4, 5]);
  assertEquals(r.cards.map((x) => x.position), [1, 2, 3, 4, 5]);
  assertEquals(r.table.rows.map((x) => [x.tier, x.dimensions!.decision.action]), [[0, "prioritize_for_review"], [0, "research"], [0, "research"], [0, "research"], [1, "qualify_further"]], "tiers and decisions in the same places");
  assertEquals(new Set(recommendable(r.table).map((x) => x.name)), new Set(recommendable(i.table).map((x) => x.name)), "same companies offered");
  assertEquals(r.cards.map((c) => [c.name, c.recommendable]).sort(), buildRecommendations(i).map((c) => [c.name, c.recommendable]).sort());
  const reply = renderLeadTable(r.table, { all: true });
  assertEquals(checkRankedList(reply, r.table, { all: true, sampleSize: ALL.length }).violations, []);
  // And the checker still refuses a swap across decisions.
  const wrong = { ...r.table, rows: [r.table.rows[1], r.table.rows[0], ...r.table.rows.slice(2)].map((x, k) => ({ ...x, position: k + 1 })) };
  assert(checkRankedList(renderLeadTable(wrong, { all: true }), r.table, { all: true, sampleSize: ALL.length }).violations.length > 0);
  assertEquals(r.record!.applied, true);
});

Deno.test("W6 on: the card names the goal served by concept, with the deadline; never a shared word as a goal", async () => {
  const b = await brain();
  const i = input(b);
  const r = applyGoalOrder(i.table, buildRecommendations(i), { enabled: true });
  const card = (n: string) => r.cards.find((c) => c.name === n)!;
  const buck = whyItMattersText(card("Buckeye Logistics"));
  assertStringIncludes(buck, 'is in the market of your goal "Win logistics customers in the Midwest by March"');
  assertStringIncludes(buck, "place (midwest)");
  assertStringIncludes(buck, "no current buying trigger for it is stored");
  assertStringIncludes(buck, "due 2027-03-31, 97 days left");
  assertStringIncludes(whyItMattersText(card("Alamo Logistics")), "serves no stated Company Brain goal");
  for (const c of r.cards) assert(!whyItMattersText(c).includes("shares:"), c.name);
  const fact = recommendationFact(r.cards).text;
  assertStringIncludes(fact, "ranking only, never eligibility");
  assert(!fact.includes("A goal link is a shared word"), "the word-link rule is replaced while concept text is shown");
});

Deno.test("W6: unknown is never a penalty — an unknown place ranks above a refuted one, below a proven match", async () => {
  const b = await brain();
  const three = [
    lead("L2", "Alamo Logistics", "Lead qualified logistics company in Austin, Texas"),
    lead("L4", "Cedar Logistics", "Lead qualified logistics company"),
    lead("L3", "Buckeye Logistics", "Lead qualified logistics company in Columbus, Ohio"),
  ];
  const i = input(b, three);
  const r = applyGoalOrder(i.table, buildRecommendations(i), { enabled: true });
  assertEquals(names(r.table.rows), ["Buckeye Logistics", "Cedar Logistics", "Alamo Logistics"]);
  const cedar = whyItMattersText(r.cards[1]);
  assertStringIncludes(cedar, "not known: place (midwest)");
  // Equal relevance keeps today's order.
  const same = [lead("L6", "Elm Logistics", "Lead qualified logistics company"), lead("L4", "Cedar Logistics", "Lead qualified logistics company")];
  const si = input(b, same);
  const sr = applyGoalOrder(si.table, buildRecommendations(si), { enabled: true });
  assertEquals(names(sr.table.rows), names(si.table.rows));
  assertEquals(sr.record!.moved, 0);
});

Deno.test("W6: approved learned preferences break ties too, and say who said so", async () => {
  const b = await brain([learned("texas", "prefer", "stated")], { ...PROFILE, goals: {} });
  const i = input(b);
  const r = applyGoalOrder(i.table, buildRecommendations(i), { enabled: true });
  assertEquals(names(r.table.rows).slice(1, 4), ["Alamo Logistics", "Buckeye Logistics", "Cedar Logistics"]);
  assertStringIncludes(whyItMattersText(r.cards[1]), 'ranked higher by your approved preference "texas" (the team told us)');
  const d = await brain([learned("texas", "deprioritize", "inferred")], { ...PROFILE, goals: {} });
  const di = input(d, ALL.slice(1, 4));
  const dr = applyGoalOrder(di.table, buildRecommendations(di), { enabled: true });
  assertEquals(names(dr.table.rows).at(-1), "Alamo Logistics");
  assertStringIncludes(whyItMattersText(dr.cards.at(-1)!), "(Agentory noticed)");
});

Deno.test("W6: an excluded or blocked company stays not recommendable wherever the tie puts it", async () => {
  const b = await brain();
  const i: RecommendationInput = { ...input(b), excluded: (c) => (c.name === "Buckeye Logistics" ? { label: "no Ohio accounts" } : null) };
  const r = applyGoalOrder(i.table, buildRecommendations(i), { enabled: true });
  const buck = r.cards.find((c) => c.name === "Buckeye Logistics")!;
  assertEquals(buck.recommendable, false);
  assertStringIncludes(buck.not_recommended_because!, "no Ohio accounts");
  assert(!recommendationFact(r.cards).text.includes("2. Buckeye"), "never offered");
});

Deno.test("W6 record: positions and scores only, bounded; none without a strategy or a Brain with nothing strategic", async () => {
  const b = await brain();
  const i = input(b);
  const meta = orionGoalOrderMeta(applyGoalOrder(i.table, buildRecommendations(i), { enabled: false }).record)!;
  const json = JSON.stringify(meta);
  for (const n of ALL.map((e) => e.subject.name)) assert(!json.includes(n!), "no company names in the record");
  assert(meta.orion_goal_order.rows.length <= 50);
  const none = input(null);
  assertEquals(applyGoalOrder(none.table, buildRecommendations(none), { enabled: true }).record, null);
  const bare = await brain([], { schema_version: 2, company: { name: "Acme" } });
  const bi = input(bare);
  const br = applyGoalOrder(bi.table, buildRecommendations(bi), { enabled: true });
  assertEquals(br.record, null);
  assertEquals(names(br.table.rows), names(bi.table.rows));
});

Deno.test("W6 wiring: the evidence context applies it after the table and the cards; pilot-chat records it; D2 untouched", () => {
  const read = (p: string) => Deno.readTextFileSync(new URL(`../../../supabase/functions/${p}`, import.meta.url));
  const ec = read("_shared/orionEvidenceContext.ts");
  assert(/applyGoalOrder\(ruled, built, \{ enabled: orderOn \}\)/.test(ec));
  assert(ec.includes("lead_table: ordered.table, recommendations: ordered.cards"), "the ranked-list contract and the cards use the same order");
  assert(read("pilot-chat/index.ts").includes("...(orionGoalOrderMeta(evidenceDigest?.goal_order) ?? {})"));
  for (const f of ["_shared/commercial/opportunityScore.ts", "_shared/commercial/companyAssessment.ts", "_shared/orionAssessmentReadModel.ts", "_shared/orionRankedList.ts"]) {
    let t = ""; try { t = read(f); } catch { continue; }
    assert(!/strategic_fit|applyGoalOrder|goal_order/.test(t), f);
  }
});
