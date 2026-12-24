// The Recommendations panel's parser (src/lib/chat/orionRecommendations.ts): defensive, display-only,
// and a ROUND TRIP from the server's view of a real D1 card (orionRecommendations.recommendationView).
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { costText, freshness, readOrionRecommendations } from "../../src/lib/chat/orionRecommendations.ts";
import { recommendationView, buildRecommendations, ORION_CARD_VIEW_VERSION } from "../../supabase/functions/_shared/orionRecommendations.ts";
import { buildLeadTable } from "../../supabase/functions/_shared/orionRankedList.ts";
import { orionAssessmentFor } from "../../supabase/functions/_shared/orionAssessmentReadModel.ts";
import { retrieveEvidence } from "../../supabase/functions/_shared/evidence/retrieve.ts";
import { handleStrategyRequest } from "../../supabase/functions/_shared/leadPipeline/service.ts";
import { AMERICANMAID } from "../fixtures/discovery-synthetic/apifyCompanies.ts";
import { americanMaidRow, approveAndRun, NOW, plan, PROFILE, req, world, WS } from "../edge-functions/discovery/discoveryWorld.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown) => (v && typeof v === "object" ? v as Row : {});

async function serverView() {
  const w = world({ lookup: [AMERICANMAID.exact] });
  await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  await approveAndRun(w, await plan(w));
  const saved = w.written[0] as unknown as { account: Row; lead_candidate: Row };
  const ap = obj(obj(saved.lead_candidate.raw).agentory_pipeline);
  const lead = { id: "L1", workspace_id: WS, account_id: "A1", status: saved.lead_candidate.status, fit_score: saved.lead_candidate.fit_score, created_at: "2026-12-23T12:00:00Z",
    signal_id: saved.lead_candidate.signal_id, d2_eligibility: obj(ap.statuses).qualification, d2_qualification_checks: obj(ap.qualification).checks,
    accounts: { name: obj(saved.account).name, domain: obj(saved.account).domain, linkedin_url: obj(saved.account).linkedin_url, industry: obj(saved.account).industry, employee_count: null } };
  // A chainable fake PostgREST builder; retrieveEvidence receives it `as never`.
  const q = (rows: unknown[]): Record<string, unknown> => { const b: Record<string, unknown> = { select: () => b, eq: () => b, order: () => b, limit: () => b, in: () => b, gte: () => b, maybeSingle: async () => ({ data: null, error: null }), then: (r: (x: unknown) => unknown) => r({ data: rows, error: null }) }; return b; };
  const got = await retrieveEvidence({ from: (t: string) => q(t === "lead_candidates" ? [lead] : t === "signal_events" ? [americanMaidRow()] : []) } as never,
    { workspaceId: WS, skipMembershipCheck: true, limit: 50, perSourceLimit: 50, now: NOW() });
  assert(got.ok);
  const item = got.items.find((e) => e.source_type === "lead")!;
  const sig = got.items.find((e) => e.source_type === "lisa_signal") ?? null;
  const a = orionAssessmentFor({ lead: item, d2: item.d2!, signal: sig, profile: { ...PROFILE, buyer_personas: ["COO"] }, buyerPersonas: ["COO"], now: NOW() });
  const cards = buildRecommendations({ table: buildLeadTable(got.items, got.items), sample: got.items, all: got.items, goals: [], now: NOW(), assessments: new Map([["L1", a]]) });
  // Through JSON, as message metadata travels.
  return JSON.parse(JSON.stringify({ orion_recommendations: { version: ORION_CARD_VIEW_VERSION, cards: recommendationView(cards) } }));
}

Deno.test("round trip: a real D1 card reaches the panel with eligibility, product fit, opportunity, why-now and cost apart", async () => {
  const [c] = readOrionRecommendations(await serverView());
  assert(c, "the card parsed");
  assertEquals(c.name, "AmericanMaid Plastics");
  assert(c.synthetic, "the fake record's .example domain marks it synthetic");
  assertEquals(c.eligibility.status, "eligible");
  assertEquals(c.productFit?.status, "not_assessed");
  assert(c.opportunity && c.opportunity.score > 0 && c.opportunity.text.startsWith("[SYNTHETIC TEST DATA]"));
  assertEquals([c.whyNow.date, c.whyNow.dateBasis], ["2026-11-10", "event"]);
  assertEquals(freshness(c.whyNow).label, "this quarter", "43 days old on 2026-12-23: past 'recent', inside the quarter");
  assert(c.next.requiresApproval);
  assertEquals(c.identity?.status, "record_verified");
});

Deno.test("parser: malformed cards are dropped, synthetic defaults to TRUE, approval defaults to required, unsafe numbers ignored", () => {
  const good = { name: "Kestrel", why_it_matters: "x", eligibility: { status: "pending", text: "pending" }, why_now: { status: "none", text: "no trigger" }, next_step: { action: "verify", paid: true, estimated_usd: 0.00405 } };
  const rows = readOrionRecommendations({ orion_recommendations: { cards: [good, { ...good, name: "" }, null, "x", { ...good, next_step: {} }, { ...good, opportunity: { score: "90", tier: "pursue", text: "t" }, refs: [1, -2, 2.5, "3"] }] } });
  assertEquals(rows.length, 2);
  assert(rows.every((r) => r.synthetic), "no explicit synthetic:false → shown as synthetic");
  assert(rows.every((r) => r.next.requiresApproval), "no explicit requires_approval:false → approval required");
  assertEquals(rows[1].opportunity, null, "a string score is never shown");
  assertEquals(rows[1].refs, [1]);
  assertEquals(costText(rows[0].next), "up to $0.00405");
  assertEquals(costText({ ...rows[0].next, estimatedUsd: null }), "priced before approval");
  assertEquals(readOrionRecommendations(null), []);
  assertEquals(readOrionRecommendations({ orion_recommendations: { cards: "nope" } }), []);
});

Deno.test("freshness: an observation date is never shown as a fresh event", () => {
  const w = { status: "recent", date: "2026-12-20", dateBasis: "observed", ageDays: 3, verification: null, text: "t" };
  assertEquals(freshness(w).tone, "old");
  assertEquals(freshness({ ...w, dateBasis: "event" }).label, "fresh");
  assertFalse(freshness({ ...w, status: "undated", dateBasis: "event" }).tone === "fresh");
});
