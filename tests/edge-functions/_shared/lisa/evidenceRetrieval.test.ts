// LISA EVIDENCE RETRIEVAL, end to end (hosted acceptance defect, 2026-12-02).
//
// Hosted: event 0a493acd-… had THREE rows in signal_event_evidence, yet LISA Analyze said "the signal records
// one evidence URL". Cause: LISA writes evidence ONLY as signal_event_evidence rows (normalized_value.lisa has
// no evidence array) and the intelligence loader never read those rows, so the brief fell back to the event's
// single source_url. These tests start from the REAL stored shape — the exact payload lisa_record_signal
// receives (recordArgs) — and follow it through the loader into the final Analyze system prompt.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { recordArgs } from "../../../../supabase/functions/_shared/lisa/persistence.ts";
import { runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { syntheticFixtureSource, watchFromPlan } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { loadWorkforceIntelligence, type IntelDb } from "../../../../supabase/functions/_shared/workforceIntelligence.ts";
import { lisaSystemPrompt } from "../../../../supabase/functions/_shared/lisaConverse.ts";
import { signalBrief, withEvidenceRows, type CanonicalSignalRow } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import type { LisaSignal } from "../../../../supabase/functions/_shared/lisa/types.ts";

const WS = "88def1a7-a9b8-4445-9ea1-f42aece359bb";
const OTHER_WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const EVENT_ID = "0a493acd-b728-49ec-9a81-b745f9c7cf10";
const NOW = new Date("2026-12-02T12:00:00Z");

/** The Kestrel event exactly as the hosted engine stores it: one event row + its evidence rows. */
async function storedKestrel() {
  const plan = { id: "p", workspace_id: WS, kind: "icp", status: "approved", title: "Monitor United States Manufacturing, Distribution",
    target: { industries: ["Manufacturing", "Distribution"], locations: ["United States"] }, signal_categories: ["expansion", "hiring"] };
  const w = watchFromPlan(plan as never);
  if (!w.ok) throw new Error("plan");
  const captured: LisaSignal[] = [];
  await runPass({ workspace_id: WS, subject: w.watch, brain: null, source: syntheticFixtureSource(w.watch, null, NOW),
    store: { record: (s) => { captured.push(s); return Promise.resolve({ status: "new", event_id: EVENT_ID }); } },
    budget: countingBudget(30), now: NOW, method: "lisa_v2_on_demand" });
  assertEquals(captured.length, 1);
  const args = await recordArgs(captured[0]);
  const event = { id: EVENT_ID, workspace_id: WS, lifecycle_status: "active", origin: args.p_event.origin, signal_type: args.p_event.signal_type,
    signal_category: args.p_event.signal_category, subject_type: args.p_event.subject_type, subject_key: args.p_event.subject_key,
    occurred_at: args.p_event.occurred_at, occurred_at_basis: args.p_event.occurred_at_basis, observed_at: args.p_event.observed_at,
    verification_status: "provider_verified", confidence: "high", provider: args.p_event.provider, source_url: args.p_event.source_url,
    dedupe_key: args.p_event.dedupe_key, normalized_value: args.p_event.normalized_value };
  const evidence = args.p_evidence.map((e, i) => ({ id: `ev${i}`, workspace_id: WS, signal_event_id: EVENT_ID, source_url: e.source_url, normalized_value: e.normalized_value }));
  return { event, evidence };
}

/** A query builder over in-memory tables that honours eq / in, like PostgREST. */
function fakeDb(tables: Record<string, Array<Record<string, unknown>>>, log: string[]): IntelDb {
  return {
    from(t: string) {
      let rows = [...(tables[t] ?? [])];
      log.push(t);
      const q: Record<string, unknown> = {
        select: () => q, order: () => q, limit: () => q,
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
        in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
      };
      return q;
    },
  };
}

Deno.test("the stored shape really has no inline evidence: the event row alone yields ONE URL (the hosted defect)", async () => {
  const { event, evidence } = await storedKestrel();
  assertEquals(evidence.length, 3, "three evidence rows are stored");
  const lisa = (event.normalized_value as { lisa: Record<string, unknown> }).lisa;
  assertFalse("evidence" in lisa, "lisa_record_signal's event payload carries no evidence array");
  assertEquals(signalBrief(event as unknown as CanonicalSignalRow).evidence_list.length, 1, "without the join, only the primary URL");
});

Deno.test("one event + three evidence rows: all three URLs, with source classification, reach the final Analyze context", async () => {
  const { event, evidence } = await storedKestrel();
  const log: string[] = [];
  const db = fakeDb({
    signal_events: [event],
    signal_event_evidence: [...evidence,
      // Another workspace's evidence pointing at the same id must never be attached.
      { id: "x", workspace_id: OTHER_WS, signal_event_id: EVENT_ID, source_url: "https://leak.example/other-workspace", normalized_value: {} }],
    lisa_scan_runs: [], monitoring_plans: [],
  }, log);
  const intel = await loadWorkforceIntelligence(db, WS);
  assert(log.includes("signal_event_evidence"), "the loader reads the evidence table");
  assertEquals(intel.signals[0].evidence_list.length, 3);
  const prompt = lisaSystemPrompt({ workspaceContext: null, signals: [], plans: [], intelligence: intel });
  assertStringIncludes(prompt, "evidence (3):");
  for (const url of [
    "https://business-journal.example.test/kestrel-fixture.example.test/plant",
    "https://kestrel-fixture.example.test/press/new-plant",
    "https://trade-news.example.test/kestrel-fixture.example.test/expansion",
  ]) assertStringIncludes(prompt, `${url} (synthetic fixture)`);
  assertFalse(prompt.includes("leak.example"), "workspace isolation");
});

Deno.test("real (non-fixture) evidence keeps each row's own source type in the context", () => {
  const row = { id: "e2", workspace_id: WS, provider: "firecrawl", source_url: "https://acme-mfg.example.com/news/plant", lifecycle_status: "active",
    signal_type: "geographic_expansion", normalized_value: { lisa: { title: "opens plant", verification: { level: "corroborated" } } } } as unknown as CanonicalSignalRow;
  const [joined] = withEvidenceRows([row], [
    { signal_event_id: "e2", source_url: "https://acme-mfg.example.com/news/plant", normalized_value: { domain: "acme-mfg.example.com", source_type: "company_site" } },
    { signal_event_id: "e2", source_url: "https://daily.example.com/acme", normalized_value: { domain: "daily.example.com", source_type: "news" } },
    { signal_event_id: "e2", source_url: "https://wire.example.com/acme", normalized_value: { domain: "wire.example.com", source_type: "press_release" } },
    { signal_event_id: "other", source_url: "https://unrelated.example.com", normalized_value: {} },
  ]);
  const b = signalBrief(joined);
  assertEquals(b.evidence_list.map((e) => e.source_type), ["company_site", "news", "press_release"]);
  assertEquals((joined.normalized_value as { lisa: { evidence: unknown[] } }).lisa.evidence.length, 3, "the Signals card reads the same rows");
});

Deno.test("an evidence read failure degrades to the primary source — never breaks the answer", async () => {
  const { event } = await storedKestrel();
  const db: IntelDb = {
    from(t: string) {
      const fail = t === "signal_event_evidence";
      const rows = t === "signal_events" ? [event] : [];
      const q: Record<string, unknown> = {
        select: () => q, order: () => q, limit: () => q, eq: () => q, in: () => q,
        then: (res: (v: unknown) => unknown) => Promise.resolve(fail ? { data: null, error: { message: "denied" } } : { data: rows, error: null }).then(res),
      };
      return q;
    },
  };
  const intel = await loadWorkforceIntelligence(db, WS);
  assertEquals(intel.signals.length, 1);
  assertEquals(intel.signals[0].evidence_list.length, 1);
});
