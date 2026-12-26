// ORION QUALITY, DETERMINISTIC PART: what the cards and the reply checks guarantee on realistic
// scenarios, whatever the model writes. This is NOT a measure of the model's writing: that is the live
// plan (docs/benchmarks/orion-quality/LIVE_ACCEPTANCE_PLAN.md). Offline; no model, no provider.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { buildLeadTable, checkRankedList, renderLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { applyGoalOrder, buildRecommendations, checkRecommendationAnswer, renderRecommendations, whyItMattersText, withExclusions, type RecommendationInput } from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { buildBrainStrategy } from "../../../supabase/functions/_shared/brainStrategy/strategy.ts";
import { parseGoals } from "../../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { businessUnderstanding } from "../../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import { GOALS } from "../../../scripts/dev/goal-matching/devSet.ts";
import { SCENARIOS, type Scenario } from "../../../scripts/dev/orion-quality/scenarios.ts";

const NOW = new Date("2026-12-26T12:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001";
const ago = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const dom = (n: string) => `${n.toLowerCase().replace(/[^a-z]/g, "")}.example`;
function build(s: Scenario) {
  const base = (type: "lead" | "lisa_signal", id: string, name: string, content: string): EvidenceItem => ({ id: `${type}:${id}`, workspace_id: WS, source_type: type, source_url: null, published_at: null, retrieved_at: ago(1),
    subject: { name, domain: dom(name) }, content, verification: "inference", confidence: "medium", permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: type, record_id: id } });
  const all: EvidenceItem[] = [
    ...s.leads.map((l, k): EvidenceItem => ({ ...base("lead", `L${k}`, l.name, `Lead ${l.verdict ?? "new"} (fit ${l.fit})`), score: l.fit, atlas: { verdict: l.verdict, verified_at: ago(2), stale: !!l.stale, signal_id: null } })),
    ...s.signals.map((x, k): EvidenceItem => ({ ...base("lisa_signal", `S${k}`, x.company, x.title), event_type: x.type, published_at: x.days_ago == null ? null : ago(x.days_ago), verification: x.level === "contradicted" ? "contradicted" : x.level === "corroborated" ? "verified" : "single_source" })),
  ];
  const strategy = { ...buildBrainStrategy({ context_id: "bctx", canonical: GOALS.northwind.brain, goals: [], facts: [], preferences: [], now: NOW }),
    goals: parseGoals([{ text: s.goal, source: "profile goals.gtm" }], NOW), understanding: businessUnderstanding(GOALS.northwind.brain),
    learned: (s.learned ?? []).map((l, k) => ({ memory_id: `m${k}`, label: l.key, ...l })) };
  const input: RecommendationInput = { table: buildLeadTable(all, all), sample: all, all, goals: [{ text: s.goal, source: "profile goals.gtm" }], strategy, now: NOW,
    leadFacts: new Map(s.leads.map((l, k) => [`L${k}`, { industry: l.industry, location: l.location, employee_count: null }])),
    excluded: (c) => s.exclude?.includes(c.name) ? { label: `company ${c.name}` } : null };
  const table = withExclusions(input), built = buildRecommendations({ ...input, table });
  return { all, off: applyGoalOrder(table, built, { enabled: false }), on: applyGoalOrder(table, built, { enabled: true }) };
}

for (const s of SCENARIOS) {
  Deno.test(`ORION quality · ${s.sector} · ${s.id}: ${s.tests}`, () => {
    const { all, on, off } = build(s);
    const offered = on.cards.filter((c) => c.recommendable).map((c) => c.name);
    assertEquals(offered, s.offered);
    assertEquals(off.cards.filter((c) => c.recommendable).map((c) => c.name).sort(), [...offered].sort(), "the switch orders; it never adds or removes");
    for (const [name, x] of Object.entries(s.cards)) {
      const c = on.cards.find((y) => y.name === name)!;
      if (x.goal !== undefined) assertEquals(c.strategic_fit!.goals[0]?.level ?? null, x.goal, `${name}: ${whyItMattersText(c)}`);
      if (x.now) assertEquals(c.why_now.status, x.now, name);
      if (x.next) assertEquals(c.next_action.department, x.next, name);
      for (const n of [...c.why_it_matters.refs, ...c.why_now.refs]) assertEquals(all[n - 1].subject.name, name, "a citation is about its own company");
      assert(c.next_action.department === null || c.next_action.requires_approval, "every step waits for a person");
    }
    if (!offered.length) return;
    // What ORION shows when the model's reply fails its checks passes the same checks.
    const text = renderRecommendations(on.cards);
    assertEquals(checkRecommendationAnswer(text, on.cards).violations, []);
    for (const l of s.leads) if (!offered.includes(l.name)) assert(!new RegExp(`^\\d+\\. \\**${l.name}`, "m").test(text), `${l.name} is not offered in the fallback`);
    const rules = { all: false, count: offered.length, sampleSize: all.length };
    assertEquals(checkRankedList(renderLeadTable(on.table, rules), on.table, rules).violations, []);
  });
}

Deno.test("ORION quality · learning: an approved preference reorders a tie, only with the switch on, and never outweighs the goal or the stored fit", () => {
  const base = SCENARIOS.find((s) => s.id === "mfg-priority")!;
  const order = (leads: Scenario["leads"], signals: Scenario["signals"], learned: Scenario["learned"]) => {
    const { on, off } = build({ ...base, leads, signals, learned });
    return [on, off].map((x) => x.cards.filter((c) => c.recommendable).map((c) => c.name).join(" > "));
  };
  const L = (name: string, industry: string, fit = 60) => ({ name, industry, location: "Dayton, Ohio", fit, verdict: "qualified" as const });
  const casting = L("Aldine Castings", "Machinery Manufacturing"), hvac = L("Birch HVAC", "HVAC services");
  const lessMfg = [{ feature: "industry_family", key: "manufacturing", direction: "deprioritize" as const }];
  const AB = "Aldine Castings > Birch HVAC", BA = "Birch HVAC > Aldine Castings";
  assertEquals(order([casting, hvac], [], []), [AB, AB], "nothing approved, nothing moves");
  assertEquals(order([casting, hvac], [], lessMfg), [BA, AB], "approved: moves with the switch on, stays with it off");
  assertEquals(order([{ ...casting, fit: 61 }, hvac], [], lessMfg), [AB, AB], "a higher stored fit is never overridden");
  assertEquals(order([casting, hvac], [{ company: "Aldine Castings", type: "expansion", title: "Aldine Castings opens a new plant", days_ago: 5 }], lessMfg), [AB, AB], "a served goal outweighs a learned preference");
});

Deno.test("ORION quality · simulated bad replies: what the code catches, and what only the live evaluation can", () => {
  const by = (id: string) => build(SCENARIOS.find((s) => s.id === id)!).on;
  const reply = (name: string, now: string, next = "ATLAS finds the decision-maker, after your approval.") => `1. ${name}\nWhy it matters: verified by ATLAS.\nWhy now: ${now}\nNext step: ${next}`;
  const v = (id: string, text: string) => checkRecommendationAnswer(text, by(id).cards).violations.length;
  assertEquals(v("dist-freshness", reply("Harbor Fasteners", "new chief executive, 55 days ago.")), 0);
  assert(v("dist-freshness", reply("Bayline Supply", "act now, they just opened a branch.")) > 0, "urgency without a recent trigger");
  assert(v("mfg-priority", reply("Tallgrass Metalworks", "plant opening.", "Email the CEO and send them our offer.")) > 0, "contacting someone");
  assert(v("mfg-priority", reply("Tallgrass Metalworks is a qualified lead", "plant opening.")) > 0, "calling it qualified");
  assert(checkRankedList("1. Quarry Wholesale\n2. Dover Industrial", by("dist-gates").table, { all: false, count: 2, sampleSize: 7 }).violations.length > 0, "an excluded company");
  // KNOWN GAP: an invented fact beside true ones passes. The live plan scores it by hand.
  assertEquals(v("mfg-priority", reply("Tallgrass Metalworks", "plant opening, and it raised $40M from a venture fund.")), 0);
});
