// Signals card evidence (hosted acceptance defect, 2026-12-02): the feed joins signal_event_evidence rows,
// so the card's Sources list shows every stored source; a fixture's confidence is labelled as fixture-only.
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { normalizeSignalEventRow } from "../../src/lib/signalEventProjection.ts";
import { evidenceSources } from "../../src/lib/lisaRealView.ts";
import { withEvidenceRows } from "../../supabase/functions/_shared/signalHandoff.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
// The stored shape: lisa block WITHOUT an evidence array (as lisa_record_signal writes it).
const row = { id: "0a493acd-b728-49ec-9a81-b745f9c7cf10", workspace_id: "ws", signal_type: "geographic_expansion", signal_category: "growth",
  origin: "manual_scan", subject_type: "company", subject_key: "kestrel-fixture-fabrication", occurred_at: "2026-11-27T00:00:00Z",
  occurred_at_basis: "source_reported", observed_at: "2026-11-30T09:00:00Z", verification_status: "provider_verified", confidence: "high",
  provider: "fixture", source_url: "https://kestrel-fixture.example.test/press/new-plant", legacy_signal_id: null, lifecycle_status: "active",
  normalized_value: { lisa: { title: "opens new manufacturing plant", verification: { level: "corroborated", independent_sources: 2 } } } };
const ev = [
  { signal_event_id: row.id, source_url: "https://business-journal.example.test/kestrel-fixture.example.test/plant", normalized_value: { domain: "business-journal.example.test", source_type: "news" } },
  { signal_event_id: row.id, source_url: "https://kestrel-fixture.example.test/press/new-plant", normalized_value: { domain: "kestrel-fixture.example.test", source_type: "company_site" } },
  { signal_event_id: row.id, source_url: "https://trade-news.example.test/kestrel-fixture.example.test/expansion", normalized_value: { domain: "trade-news.example.test", source_type: "news" } },
];

Deno.test("card Sources: without the join only nothing is listed; with the stored rows all three appear", () => {
  assertEquals(evidenceSources(normalizeSignalEventRow(row as never)).length, 0, "the stored event row alone has no evidence array");
  const [joined] = withEvidenceRows([row as never], ev);
  const src = evidenceSources(normalizeSignalEventRow(joined as never));
  assertEquals(src.length, 3);
  assertEquals(new Set(src.map((s) => s.cls)), new Set(["synthetic_fixture"]));
  assertStringIncludes(read("src/lib/signalEventsFeed.ts"), '.from("signal_event_evidence" as never)');
});

Deno.test("fixture confidence is never worded as real-world confidence", () => {
  const card = read("src/components/signals/dossier/IntelligenceMetricStrip.tsx");
  assertStringIncludes(card, "{fixture ? 'Fixture confidence (synthetic, not real-world)' : 'Confidence the event is real'}");
  // The feed row never shows a fixture's confidence at all.
  assertStringIncludes(read("src/components/signals/radar/SignalRow.tsx"), "{v.confidence && !v.isFixture &&");
});
