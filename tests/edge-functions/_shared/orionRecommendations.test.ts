// ORION RECOMMENDATION CARDS (offline, synthetic, $0): why a company matters, why now, and the next
// step, built from stored records and the Company Brain, checked against ORION's reply.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { EvidenceItem } from "../../../supabase/functions/_shared/evidence/model.ts";
import { buildLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import {
  buildRecommendations, checkRecommendationAnswer, goalLinks, recommendationCardsEnabled, recommendationFact, renderRecommendations,
  type BrainGoal, type RecommendationInput,
} from "../../../supabase/functions/_shared/orionRecommendations.ts";
import { matchExclusion } from "../../../supabase/functions/_shared/brainMemoryModel.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-23T12:00:00Z");
const base = (id: string, type: EvidenceItem["source_type"], name: string, domain: string | null, content: string): EvidenceItem => ({
  id: `${type}:${id}`, workspace_id: WS, source_type: type, source_url: null, published_at: null, retrieved_at: "2026-12-20T00:00:00Z",
  subject: { name, domain }, content, verification: "single_source", confidence: "medium",
  permissions: { scope: "workspace", workspace_id: WS }, provenance: { table: type === "lead" ? "lead_candidates" : "signal_events", record_id: id },
});
const lead = (id: string, name: string, domain: string, fit: number, verdict: "qualified" | "pending" | "rejected" | null, signal: string | null, content = "Lead new"): EvidenceItem => ({
  ...base(id, "lead", name, domain, `${content} (fit ${fit})`), score: fit, verification: "inference",
  atlas: { verdict, verified_at: verdict ? "2026-12-20T10:00:00Z" : null, stale: false, signal_id: signal },
});
const signal = (id: string, name: string, published: string | null, content: string, extra: Partial<EvidenceItem> = {}): EvidenceItem => ({
  ...base(id, "lisa_signal", name, null, content), published_at: published, retrieved_at: "2026-12-20T08:00:00Z", ...extra,
});

const GOALS: BrainGoal[] = [
  { text: "Win three manufacturing plants in Ohio this quarter", source: "profile goals.quarter" },
  { text: "Grow revenue", source: "profile goals.year" }, // generic: never links
  { text: "Prioritise food packaging lines", source: "approved sales_priority sp1 (approved)" },
];

function input(over: Partial<RecommendationInput> = {}): RecommendationInput {
  const all = [
    lead("L1", "Prairie Metalworks", "prairiemetal.com", 22, "qualified", "S1", "Lead qualified manufacturing Ohio"),
    lead("L2", "Megacorp Industries", "megacorp.com", 40, "rejected", "S2"),
    lead("L3", "Riverbend Plastics", "riverbend.com", 30, "qualified", "S3", "Lead qualified food packaging"),
    lead("L4", "Cobalt Machining", "cobalt.com", 28, "qualified", null),
    lead("L5", "Old Fab Co", "oldfab.com", 34, null, null),
    signal("S1", "Prairie Metalworks Inc.", "2026-12-10T00:00:00Z", "Prairie Metalworks opens a new plant in Ohio"),
    signal("S2", "Megacorp Industries", null, "Megacorp expands"),
    signal("S3", "Riverbend Plastics", null, "Riverbend adds a packaging line"), // undated
    signal("S4", "Cobalt Machining", "2026-06-01T00:00:00Z", "Cobalt Machining wins a contract"), // old, same company
  ];
  const sample = all.slice(0, 7);
  return { table: buildLeadTable(all, sample), sample, all, goals: GOALS, now: NOW, ...over };
}

Deno.test("cards: ranked-list order, a rejected company is never recommendable, verified-only when any is verified", () => {
  const cards = buildRecommendations(input());
  assertEquals(cards.map((c) => [c.name, c.recommendable]), [
    ["Riverbend Plastics", true], ["Cobalt Machining", true], ["Prairie Metalworks", true], ["Old Fab Co", false], ["Megacorp Industries", false]]);
  assertEquals(cards.find((c) => c.name === "Megacorp Industries")!.not_recommended_because, "rejected by ATLAS verification");
  assertEquals(cards.find((c) => c.name === "Megacorp Industries")!.next_action, { department: null, action: "none: not a recommendation", requires_approval: false, paid: false, estimated_usd: null, cost_note: null });
  assertStringIncludes(cards.find((c) => c.name === "Old Fab Co")!.not_recommended_because!, "not (yet)");
});

Deno.test("why it matters: Brain goals linked by a shared content word only; generic goals never link", () => {
  const cards = buildRecommendations(input());
  const prairie = cards.find((c) => c.name === "Prairie Metalworks")!;
  assertEquals(prairie.why_it_matters.goals.map((g) => g.source), ["profile goals.quarter"]);
  assert(prairie.why_it_matters.goals[0].shared.includes("ohio"), JSON.stringify(prairie.why_it_matters.goals));
  const river = cards.find((c) => c.name === "Riverbend Plastics")!;
  assertEquals(river.why_it_matters.goals.map((g) => g.source), ["approved sales_priority sp1 (approved)"]);
  assertEquals(cards.find((c) => c.name === "Cobalt Machining")!.why_it_matters.goals, []);
  assertEquals(goalLinks([{ text: "Grow revenue and close more deals", source: "x" }], "revenue deals growth company"), []);
  assertStringIncludes(recommendationFact(cards).text, "no stored Company Brain goal mentions what is stored about it");
});

Deno.test("why now: hand-off trigger with its event date; undated is never current; old is not current; none is none", () => {
  const cards = buildRecommendations(input());
  const by = (n: string) => cards.find((c) => c.name === n)!.why_now;
  assertEquals([by("Prairie Metalworks").status, by("Prairie Metalworks").date, by("Prairie Metalworks").age_days, by("Prairie Metalworks").link, by("Prairie Metalworks").date_basis],
    ["recent", "2026-12-10", 13, "handoff", "event"]);
  assertEquals([by("Riverbend Plastics").status, by("Riverbend Plastics").at_least, by("Riverbend Plastics").date_basis], ["undated", true, "observed"]);
  assertEquals([by("Cobalt Machining").status, by("Cobalt Machining").link], ["old", "same_company"]);
  assertEquals(by("Old Fab Co").status, "none");
  const text = renderRecommendations(cards);
  assertStringIncludes(text, "recent trigger: Prairie Metalworks opens a new plant in Ohio — 2026-12-10 (13 days ago)");
  assertStringIncludes(text, "undated trigger, not proof of a current one");
  assertStringIncludes(text, "older trigger, not current");
});

Deno.test("next step: department, approval and spend follow the facts; nothing contacts anyone", () => {
  const cards = buildRecommendations(input());
  const by = (n: string) => cards.find((c) => c.name === n)!.next_action;
  assertEquals([by("Prairie Metalworks").department, by("Prairie Metalworks").requires_approval, by("Prairie Metalworks").paid], ["ATLAS", true, true]);
  assertStringIncludes(by("Prairie Metalworks").action, "LYRA drafts an approach for your review; nothing is sent");
  // A LISA scan spends Firecrawl credit and model budget: paid, approval-gated, priced at approval.
  assertEquals([by("Riverbend Plastics").department, by("Riverbend Plastics").paid, by("Riverbend Plastics").estimated_usd], ["LISA", true, null]);
  assertEquals([by("Cobalt Machining").department, by("Cobalt Machining").paid], ["LISA", true]);
  assertStringIncludes(by("Cobalt Machining").cost_note!, "Firecrawl");
  assertEquals(by("Prairie Metalworks").estimated_usd, 0.1);
  assertStringIncludes(by("Prairie Metalworks").cost_note!, "hard cap");
  for (const c of cards) assertFalse(/\b(send|email|call)\b/i.test(c.next_action.action.replace("nothing is sent", "")), c.next_action.action);
});

Deno.test("a not-yet-verified workspace: every unrejected company may be offered, each with a verify-first step", () => {
  const all = [lead("A", "Alpha Tools", "alpha.com", 30, null, null), lead("B", "Beta Forge", "beta.com", 20, "pending", null)];
  const cards = buildRecommendations({ table: buildLeadTable(all, all), sample: all, all, goals: [], now: NOW });
  assertEquals(cards.map((c) => [c.name, c.recommendable, c.next_action.department]), [["Alpha Tools", true, "ATLAS"], ["Beta Forge", true, "ATLAS"]]);
  assertStringIncludes(cards[0].next_action.action, "verify Alpha Tools against your Company Brain's required rules");
  assertStringIncludes(cards[0].why_it_matters.eligibility, "not verified by ATLAS yet");
});

Deno.test("a Company Brain exclusion makes a verified company not recommendable, and says which rule", () => {
  const ex: Parameters<typeof matchExclusion>[0] = { companies: [], industries: ["food packaging"], geographies: [], keywords: [], items: [] };
  const cards = buildRecommendations(input({ excluded: (c) => { const h = matchExclusion(ex, { ...c, industry: c.text }); return h ? { label: h } : null; } }));
  const river = cards.find((c) => c.name === "Riverbend Plastics")!;
  assertFalse(river.recommendable);
  assertStringIncludes(river.not_recommended_because!, "excluded by your Company Brain rule");
  assertStringIncludes(recommendationFact(cards).text, "NOT RECOMMENDABLE: Riverbend Plastics");
  assertFalse(renderRecommendations(cards).includes("Riverbend"));
});

Deno.test("evidence integrity: synthetic and contradicted signals are never a trigger; refs point at the signal's own [E#]", () => {
  const i = input();
  const synthetic = { ...i.all[5], synthetic: true };
  const contradicted = { ...i.all[5], verification: "contradicted" as const };
  for (const s of [synthetic, contradicted]) {
    const all = i.all.map((e) => (e.id === s.id ? s : e));
    const cards = buildRecommendations({ ...i, all, sample: all.slice(0, 7) });
    assertEquals(cards.find((c) => c.name === "Prairie Metalworks")!.why_now.status, "none");
  }
  const cards = buildRecommendations(i);
  const prairie = cards.find((c) => c.name === "Prairie Metalworks")!;
  assertEquals(prairie.why_now.refs, [6]); // S1 is the 6th sample item
  for (const c of cards) for (const n of [...c.why_it_matters.refs, ...c.why_now.refs]) assert(n >= 1 && n <= i.sample.length);
  // A trigger retrieved but not sampled is named without a [E#].
  assertEquals(cards.find((c) => c.name === "Cobalt Machining")!.why_now.refs, []);
});

Deno.test("checker: an answer with all three parts passes; missing parts, false urgency and contacting someone are caught", () => {
  const cards = buildRecommendations(input());
  const good = renderRecommendations(cards, { count: 1 });
  assertEquals(checkRecommendationAnswer(good, cards), { checked: true, violations: [] });
  const bare = "1. Riverbend Plastics — strong fit.\n2. Prairie Metalworks — verified.";
  const v = checkRecommendationAnswer(bare, cards).violations;
  assert(v.some((x) => x.includes("Why it matters")) && v.some((x) => x.includes("Why now")) && v.some((x) => x.includes("Next step")), v.join(" | "));
  const urgent = "1. Riverbend Plastics\nWhy it matters: x\nWhy now: act now, urgent\nNext step: LISA watches it — needs your approval";
  assert(checkRecommendationAnswer(urgent, cards).violations.some((x) => x.includes("urgency")));
  const sends = "1. Prairie Metalworks\nWhy it matters: x\nWhy now: plant 2026-12-10\nNext step: email the CEO and reach out to them today";
  assert(checkRecommendationAnswer(sends, cards).violations.some((x) => x.includes("contacts someone")));
  assertEquals(checkRecommendationAnswer("Nothing to recommend yet.", cards), { checked: false, violations: [] });
  assertEquals(checkRecommendationAnswer(renderRecommendations(cards), cards).violations, [], "the fallback satisfies its own check");
});

Deno.test("flag: on by default; 'off' is the kill switch", () => {
  assert(recommendationCardsEnabled(() => undefined));
  assert(recommendationCardsEnabled(() => "true"));
  assertFalse(recommendationCardsEnabled(() => "off"));
  assertFalse(recommendationCardsEnabled(() => " OFF "));
});
