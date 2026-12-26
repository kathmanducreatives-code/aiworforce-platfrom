// CROSS-AGENT CONTRACT: what LISA stores (lisa/persistence.ts recordArgs) is what ORION reads
// (evidence/retrieve.ts) and reasons from (orionRecommendations.ts). Real writer, real reader; no
// hand-written row shape in between. Offline.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { recordArgs } from "../../../supabase/functions/_shared/lisa/persistence.ts";
import { LISA_CATEGORIES, type LisaSignal } from "../../../supabase/functions/_shared/lisa/types.ts";
import { retrieveEvidence } from "../../../supabase/functions/_shared/evidence/retrieve.ts";
import { COLLECTED_TRIGGERS } from "../../../supabase/functions/_shared/brainStrategy/concepts.ts";
import { buildLeadTable } from "../../../supabase/functions/_shared/orionRankedList.ts";
import { buildRecommendations } from "../../../supabase/functions/_shared/orionRecommendations.ts";

const NOW = new Date("2026-12-26T12:00:00Z"), WS = "aaaaaaaa-0000-4000-8000-000000000001";
const signal = (over: Partial<LisaSignal> = {}): LisaSignal => ({
  workspace_id: WS, category: "expansion", signal_type: "expansion", signal_category: "company_growth", subject_type: "company", subject_key: "tallgrass", company_name: "Tallgrass Metalworks", company_domain: "tallgrass.test",
  title: "Tallgrass Metalworks opens a second plant in Dayton, Ohio", description: "A second plant.", event_date: "2026-12-10", date_precision: "day", discovered_at: "2026-12-20T00:00:00Z", source_url: "https://news.test/a", source_type: "news",
  evidence: [], verification: { level: "corroborated", confidence: "high" }, relevance: null, dedupe_key: "k", event_instance: "2026-12", lifecycle_status: "active", collection_method: "lisa_v2_on_demand", provider: "firecrawl", processing_status: "new", watch_origin: "icp", ...over,
} as unknown as LisaSignal);

async function read(s: LisaSignal, lead: Record<string, unknown> = {}) {
  const { p_event } = await recordArgs(s);
  const T: Record<string, unknown[]> = {
    signal_events: [{ id: "S1", workspace_id: WS, lifecycle_status: s.lifecycle_status, verification_status: null, confidence: null, ...p_event }],
    lead_candidates: [{ id: "L1", workspace_id: WS, account_id: "A1", status: "new", fit_score: 60, created_at: "2026-12-20T00:00:00Z", atlas_verdict: "qualified", atlas_verified_at: "2026-12-24T00:00:00Z",
      accounts: { name: "Tallgrass Metalworks", domain: "tallgrass.test", industry: "Machinery Manufacturing", location: "Dayton, Ohio" }, ...lead }],
  };
  const db = { from: (t: string) => {
    const rows = T[t] ?? [];
    const q: unknown = new Proxy({}, { get: (_x, k) => k === "then" ? (r: (v: unknown) => void) => r({ data: rows, error: null }) : k === "maybeSingle" || k === "single" ? () => Promise.resolve({ data: rows[0] ?? null, error: null }) : () => q });
    return q;
  } } as never;
  const r = await retrieveEvidence(db, { workspaceId: WS, skipMembershipCheck: true, now: NOW });
  const sig = r.items.find((x) => x.source_type === "lisa_signal")!;
  const built = buildRecommendations({ table: buildLeadTable(r.items, r.items), sample: r.items, all: r.items, goals: [], now: NOW });
  return { sig, card: built.find((c) => c.name === "Tallgrass Metalworks")! };
}

Deno.test("LISA's categories are exactly the triggers the strategy can match", () => {
  assertEquals([...LISA_CATEGORIES].sort(), [...COLLECTED_TRIGGERS].sort());
});

Deno.test("the stored event type, company, date and source reach the card unchanged", async () => {
  for (const category of LISA_CATEGORIES) {
    const { sig, card } = await read(signal({ category }));
    assertEquals([sig.event_type, sig.published_at, sig.source_url, sig.subject.domain], [category, "2026-12-10", "https://news.test/a", "tallgrass.test"]);
    assertEquals([card.why_now.event_type, card.why_now.status], [category, "recent"], "the type is stored, not guessed from the headline");
  }
});

Deno.test("a computed date never becomes an event date; a contradicted event is never a reason to act", async () => {
  const approx = await read(signal({ date_precision: "approximate" }));
  assertEquals([approx.sig.published_at, approx.card.why_now.status], [null, "undated"]);
  const bad = await read(signal({ verification: { level: "contradicted", confidence: "low" } as never, lifecycle_status: "contradicted" }));
  assertEquals([bad.sig.verification, bad.card.why_now.status], ["contradicted", "none"]);
  const old = await read(signal({ event_date: "2025-09-01" }));
  assertEquals(old.card.why_now.status, "old");
});

Deno.test("ATLAS's verdict decides who is offered, whatever LISA found", async () => {
  assert((await read(signal())).card.recommendable);
  assert(!(await read(signal(), { atlas_verdict: "rejected" })).card?.recommendable, "a rejected company is never offered");
  // With NO verified company held, an unverified one may be listed, but only under its real status.
  const pending = (await read(signal(), { atlas_verdict: "pending" })).card, stale = (await read(signal(), { atlas_verified_at: "2026-01-01T00:00:00Z" })).card;
  assert(/pending/i.test(pending.why_it_matters.eligibility) && !/ATLAS verified/.test(pending.why_it_matters.eligibility), pending.why_it_matters.eligibility);
  assert(/stale|out of date|older|re-?verif/i.test(stale.why_it_matters.eligibility), stale.why_it_matters.eligibility);
});
