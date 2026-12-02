// V6 hosted acceptance (2026-12-02): the six minor issues the owner observed on Brain TEST.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { normalizeSignalEventRow } from "../../src/lib/signalEventProjection.ts";
import { signalCounters } from "../../src/lib/signalCardView.ts";
import { runOutcomeText } from "../../src/lib/lisaRealView.ts";
import { renderSignalBriefs, signalBrief, type CanonicalSignalRow } from "../../supabase/functions/_shared/signalHandoff.ts";
import { renderScans } from "../../supabase/functions/_shared/workforceIntelligence.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const KESTREL = {
  id: "e1", workspace_id: "ws", signal_type: "geographic_expansion", signal_category: "growth", origin: "lisa_monitor", subject_type: "company",
  subject_key: "kestrel-fixture-fabrication", occurred_at: "2026-11-27T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-11-28T09:00:00Z",
  verification_status: "provider_verified", confidence: "high", provider: "fixture", source_url: "https://kestrel-fixture.example.test/press/new-plant",
  legacy_signal_id: null, lifecycle_status: "active",
  normalized_value: { lisa: { company: { name: "Kestrel Fixture Fabrication" }, title: "opens new manufacturing plant", verification: { level: "corroborated", independent_sources: 2 },
    relevance: { band: "high", reasons: [] }, evidence: [
      { url: "https://kestrel-fixture.example.test/press/new-plant", source_type: "company_site" },
      { url: "https://business-journal.example.test/kestrel-fixture.example.test/plant", source_type: "news" },
      { url: "https://trade-news.example.test/kestrel-fixture.example.test/expansion", source_type: "news" }] } },
};

Deno.test("1 · Verified signals counter never counts a synthetic fixture", () => {
  const c = signalCounters([normalizeSignalEventRow(KESTREL as never)], () => null);
  assertEquals([c.verified, c.fixtures], [0, 1]);
});

Deno.test("2 · Today's brief excludes fixtures from priorities and says so", () => {
  const page = read("src/pages/Signals.tsx");
  assertStringIncludes(page, "signals.filter((s) => !isFixtureFeedSignal(s)).map((s) => ({");
  assertStringIncludes(page, "fixtureCount={signals.filter(isFixtureFeedSignal).length}");
  assertStringIncludes(read("src/components/signals/workspace/TodaysSignalBrief.tsx"), "not market evidence, so not part of this brief");
});

Deno.test("3 · plan exclusions shown once, case-insensitively (display only)", () => {
  assertStringIncludes(read("src/components/signals/workspace/MonitoringPlansPanel.tsx"), "const excluded = uniqueTerms(");
});

Deno.test("4 · run toast separates new events from merged duplicates", () => {
  assertEquals(runOutcomeText({ events: 1, new: 0, duplicate: 1, updated: 0 }), "No new signals · 1 already known (merged, no duplicate created)");
  assertEquals(runOutcomeText({ events: 2, new: 1, duplicate: 1, updated: 0 }), "1 new signal · 1 already known (merged, no duplicate created)");
  assertEquals(runOutcomeText({ events: 0, new: 0, duplicate: 0, updated: 0 }), "No signals found");
  assertEquals(runOutcomeText({ events: 1 }), "1 signal processed", "older responses without the split stay truthful");
});

Deno.test("5 · agents receive EVERY evidence URL with its source, not just the primary", () => {
  const text = renderSignalBriefs([signalBrief(KESTREL as unknown as CanonicalSignalRow)]);
  assertStringIncludes(text, "evidence (3): [1] https://kestrel-fixture.example.test/press/new-plant (synthetic fixture)");
  assertStringIncludes(text, "[2] https://business-journal.example.test/kestrel-fixture.example.test/plant");
  assertStringIncludes(text, "[3] https://trade-news.example.test/kestrel-fixture.example.test/expansion");
  assertStringIncludes(read("supabase/functions/_shared/lisaConverse.ts"), "List EVERY evidence URL");
});

Deno.test("6 · scan history reports new vs merged counts", () => {
  const line = renderScans([{ run_key: "plan:x", subject: "market:x", trigger: "on_demand", status: "ok", started_at: "2026-12-02T10:00:00Z",
    finished_at: "2026-12-02T10:00:02Z", stored: 1, credits: 0, provider_calls: 5, plan_id: null, fixture: true, new_events: 0, merged: 1 }], []);
  assertStringIncludes(line, "1 event(s) processed (0 new, 1 merged into existing events — no duplicate created)");
  assert(line.includes("FIXTURE MODE"));
});
