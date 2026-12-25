// LISA real-world engine · #25 SIGNALS UI REGRESSIONS (2026-12-01). The presenter (lib/lisaRealView.ts)
// and the components that render it: source classes on cards, the fixture-only banner, confidence vs
// relevance vs qualification, plan schedule / cancel / resume, scan cost, provider availability.
// [TEST FIXTURE] data only; nothing reaches a network.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { normalizeSignalEventRow } from "../../src/lib/signalEventProjection.ts";
import {
  evidenceSources, feedSummary, planScheduleLine, providerLine, qualificationGaps, scanCostLine, verificationExplanation,
} from "../../src/lib/lisaRealView.ts";
import { uniqueTerms } from "../../supabase/functions/_shared/monitorTargetGuard.ts";

const row = (id: string, over: { provider?: string; url?: string; evidence?: unknown[]; verification?: Record<string, unknown> } = {}) =>
  normalizeSignalEventRow({
    id, workspace_id: "ws", signal_type: "geographic_expansion", signal_category: "growth", origin: "lisa_monitor", subject_type: "company",
    subject_key: `${id}`, occurred_at: "2026-11-25T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-11-27T09:00:00Z",
    verification_status: "provider_verified", confidence: "high", provider: over.provider ?? "firecrawl",
    source_url: over.url ?? `https://kestrel-fab.example/news/${id}`, legacy_signal_id: null, lifecycle_status: "active",
    normalized_value: { lisa: { company: { name: "[TEST FIXTURE] Kestrel Fabrication" }, title: "opens plant", event_date: "2026-11-25",
      verification: over.verification ?? { level: "corroborated", independent_sources: 2 },
      relevance: { band: "high", reasons: ["Matches your target industry: Manufacturing"] },
      evidence: over.evidence ?? [
        { url: "https://wire-copy.example/x", domain: "wire-copy.example", source_type: "syndicated", excerpt: "copy" },
        { url: "https://daytondaily.example/x", domain: "daytondaily.example", source_type: "news", excerpt: "local" },
        { url: "https://kestrel-fab.example/news/x", domain: "kestrel-fab.example", source_type: "company_site", excerpt: "own" },
        { url: "https://trade.example/x", domain: "trade.example", source_type: "news", excerpt: "trade" },
      ] } },
  } as never);

Deno.test("UI · every source is listed with its class; official first; a syndicated copy is never 'independent'", () => {
  const src = evidenceSources(row("a"));
  assertEquals(src.map((s) => s.cls), ["official_announcement", "independent_reporting", "independent_reporting", "syndicated_copy"]);
  assertFalse(src.find((s) => s.cls === "syndicated_copy")!.independent);
  assertStringIncludes(src.find((s) => s.cls === "syndicated_copy")!.label, "not counted as independent");
  assertEquals(verificationExplanation(row("a")), "Confirmed by 2 independent publishers. 1 syndicated copy was not counted.");
});

Deno.test("UI · verification explanations for self-reported, structured postings and contradictions", () => {
  assertStringIncludes(verificationExplanation(row("b", { verification: { level: "self_reported", independent_sources: 0 } }))!, "Stated by the company itself");
  assertStringIncludes(verificationExplanation(row("c", { verification: { level: "provider_structured" } }))!, "live job posting");
  assertStringIncludes(verificationExplanation(row("d", { verification: { level: "contradicted", contradictions: ["x.example says \"denies\""] } }))!, "Sources disagree");
});

Deno.test("UI · a feed of fixtures only says 'Test fixture — no verified real market events'; a mixed feed counts them", () => {
  const fx = (id: string) => row(id, { provider: "fixture", url: `https://business-journal.example.test/${id}`,
    evidence: [{ url: `https://business-journal.example.test/${id}`, domain: "business-journal.example.test", source_type: "news" }] });
  const only = feedSummary([fx("1"), fx("2")]);
  assert(only.fixtureOnly);
  assertStringIncludes(only.text!, "Test fixture — no verified real market events");
  assertEquals(evidenceSources(fx("1"))[0].cls, "synthetic_fixture");
  assertEquals(verificationExplanation(fx("1")), "Synthetic test fixture: no real source was checked.");
  const mixed = feedSummary([fx("1"), row("real")]);
  assertFalse(mixed.fixtureOnly);
  assertEquals(mixed.text, "1 of 2 signals are test fixtures (marked), not market evidence.");
  assertEquals(feedSummary([row("real")]).text, null);
  assertEquals(feedSummary([]).fixtureOnly, false);
});

Deno.test("UI · qualification gaps are stated (size unknown) and kept separate from relevance and confidence", () => {
  assertEquals(qualificationGaps(row("q")), ["employee count unknown", "industry not confirmed", "company website not confirmed"]);
  // The signal dossier (2026-12-25) is composed from these files; the page mounts SignalIntelPanel.
  const card = ["radar/SignalIntelPanel", "dossier/IntelligenceMetricStrip", "dossier/IntelligenceBrief", "dossier/CompanyFitChecklist"]
    .map((f) => Deno.readTextFileSync(new URL(`../../src/components/signals/${f}.tsx`, import.meta.url))).join("\n");
  assertStringIncludes(card, "Confidence the event is real");
  // V2.2: the event's relevance is labelled MARKET relevance; prospect fit is a separate chip.
  assertStringIncludes(card, "Market relevance");
  assertStringIncludes(card, "Market relevance is not the same as a qualified account");
  const feedRow = Deno.readTextFileSync(new URL("../../src/components/signals/radar/SignalRow.tsx", import.meta.url));
  assertStringIncludes(feedRow, "market relevance");
  assertStringIncludes(card, "prospect-chip");
  assertStringIncludes(card, 'data-testid="signal-sources"');
  assertStringIncludes(card, 'data-testid="verification-why"');
});

Deno.test("UI · plan schedule: off-flag truth, next run, failures, degraded, cancelled; once plans show nothing", () => {
  const base = { status: "active", frequency: "weekly", next_run_at: "2026-12-08T09:00:00Z", consecutive_failures: 0 };
  assertStringIncludes(planScheduleLine(base, false)!, "Scheduled runs are switched off");
  assertStringIncludes(planScheduleLine(base, true)!, "Next run:");
  assertStringIncludes(planScheduleLine({ ...base, consecutive_failures: 2 }, true)!, "2 failed runs in a row (stops after 3)");
  assertStringIncludes(planScheduleLine({ ...base, status: "degraded", consecutive_failures: 3, last_error: "http_502" }, true)!, "Stopped after 3 failed runs");
  assertEquals(planScheduleLine({ ...base, status: "cancelled" }, true), "Cancelled — this plan will not run again.");
  assertEquals(planScheduleLine({ ...base, frequency: "once", status: "approved" }, true), null);
  const read = (f: string) => Deno.readTextFileSync(new URL(`../../src/components/signals/radar/${f}`, import.meta.url));
  const panel = read("PlanDetailPanel.tsx");
  assertStringIncludes(panel, "onDecide(p, 'resume')");
  assertStringIncludes(panel, "onDecide(p, 'cancel')");
  assertStringIncludes(panel, "Cancel plan");
  assertStringIncludes(read("MonitoringView.tsx"), 'data-testid="provider-status"');
  assertStringIncludes(read("ScanHistoryView.tsx"), 'data-testid="scan-cost"');
  // The plan list must keep working on a project WITHOUT the lifecycle migration.
  const hook = Deno.readTextFileSync(new URL("../../src/hooks/useMonitoringPlans.ts", import.meta.url));
  assertStringIncludes(hook, ".select('*')");
});

Deno.test("UI · scan cost: requests, credits, provider USD, model USD and cost per verified signal; unknown is never $0", () => {
  const counts = { verified: 4, cost: { provider_requests: 12, firecrawl_credits: 48, job_results: 25, provider_usd: 0.265, model_usd: 0 } };
  assertEquals(scanCostLine(counts, 48, false), "12 provider requests · 48 search credits · 25 job results · $0.27 provider · $0.00 model · $0.07 per verified signal");
  assertStringIncludes(scanCostLine({ cost: { provider_requests: 2, firecrawl_credits: 8, provider_usd: null } }, 8, false), "provider cost unknown");
  assertEquals(scanCostLine({}, 0, true), "0 credits · synthetic fixture (no provider called)");
  assertEquals(scanCostLine({}, 6, false), "6 credits");
});

Deno.test("UI · provider availability is truthful: fixture, emergency stop, not configured, caps; no secret values", () => {
  assertStringIncludes(providerLine(null), "unavailable");
  assertStringIncludes(providerLine({ mode: "fixture" }), "Fixture mode");
  assertStringIncludes(providerLine({ emergency_stop: true, mode: "provider" }), "Emergency stop is on");
  assertEquals(providerLine({ mode: "provider", schedule_enabled: false, caps: { max_requests: 15, max_usd: 1 },
    providers: { search: { state: "available" }, jobs: { state: "missing_credentials" } } }),
    "News & web search: available · Job postings: not configured · per-run cap: 15 requests, $1.00 · scheduled runs off");
});

Deno.test("UI · new plans de-duplicate exclusions case-insensitively (also pinned end-to-end in monitorTargetExtraction.test.ts)", () => {
  assertEquals(uniqueTerms(["Consumer retail", "consumer Retail", "CONSUMER RETAIL", "Cryptocurrency"]), ["Consumer retail", "Cryptocurrency"]);
});
