// The hosted Brain TEST fixture event (2026-11-30), as LISA's writer stores it (persistence.ts
// recordArgs → lisa_record_signal). SYNTHETIC TEST DATA: never market evidence.
import { WORKSPACE } from "./pilotTurn.ts";

export const KESTREL_ID = "4b9e2c71-5d0a-4e8f-9a61-0c3f7e2d8a15";
export const KESTREL_RUN_KEY = "plan:7d1f0b8e-2a4c-4b6d-9e3f-1a2b3c4d5e6f:ui_0001";

export const FIXTURE_BRAIN = {
  schema_version: 2,
  company: { name: "LISA Fixture Lab", description: "B2B SaaS revenue platform for sales teams" },
  target_customer: {
    industries: ["Manufacturing", "Distribution"], geography: ["United States"],
    company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] },
  },
  buyer_personas: ["VP Sales", "Head of Revenue"],
  triggers: ["Hiring Account Executives", "Market expansion"],
  qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: [], manual_review_if: [] },
  brand_voice: { tone: "plain, practical, no hype" },
};

export const KESTREL_REASONS = [
  "Company expansion (+25)",
  "Matches your target industry: Manufacturing (+20)",
  "In your target geography: United States (+15)",
  "Happened in the last two weeks (+10)",
  "Corroborated by independent sources (+10)",
];

export const KESTREL_ROW = {
  id: KESTREL_ID, workspace_id: WORKSPACE, signal_type: "market_expansion", signal_category: "growth",
  origin: "lisa_v2_on_demand", subject_type: "company", subject_key: "kestrel-fixture.example.test",
  lifecycle_status: "active", verification_status: "provider_verified", confidence: "high",
  occurred_at: "2026-11-26T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-11-30T10:12:00Z",
  provider: "fixture", source_url: "https://business-journal.example.test/kestrel-fixture.example.test/plant",
  dedupe_key: "company:kestrel-fixture.example.test:market_expansion:2026-11", legacy_signal_id: null,
  normalized_value: {
    title: "Kestrel Fixture Fabrication opens new manufacturing plant in United States",
    summary: "Kestrel Fixture Fabrication opens new manufacturing plant in United States, adding 120 jobs. [TEST FIXTURE]",
    company_name: "Kestrel Fixture Fabrication", company_domain: "kestrel-fixture.example.test",
    lisa: {
      schema: "lisa-signal-v2", category: "expansion",
      company: { name: "Kestrel Fixture Fabrication", domain: "kestrel-fixture.example.test" },
      title: "Kestrel Fixture Fabrication opens new manufacturing plant in United States",
      description: "Kestrel Fixture Fabrication opens new manufacturing plant in United States, adding 120 jobs. [TEST FIXTURE]",
      event_date: "2026-11-26", discovered_at: "2026-11-30T10:12:00Z", event_instance: "2026-11",
      source_url: "https://business-journal.example.test/kestrel-fixture.example.test/plant", source_type: "news",
      collection_method: "lisa_v2_on_demand", watch_origin: "icp",
      verification: { level: "corroborated", independent_sources: 3, confidence: "high" },
      relevance: { score: 80, band: "high", reasons: KESTREL_REASONS,
        why_now: "4 days ago: a new site means new suppliers, equipment and hiring decisions are being made now",
        why_it_matters: "it is in Manufacturing, an industry you sell to; it is in United States, where you sell",
        suggested_action: "Ask ATLAS to research Kestrel Fixture Fabrication and its new site.",
        excluded_by: null, brain_fingerprint: "fp-fixture", computed_at: "2026-11-30T10:12:00Z" },
      evidence: [
        { url: "https://business-journal.example.test/kestrel-fixture.example.test/plant", excerpt: "Kestrel Fixture Fabrication opens new manufacturing plant in United States, adding 120 jobs. [TEST FIXTURE]", source_type: "news" },
        { url: "https://trade-news.example.test/kestrel-fixture.example.test/expansion", excerpt: "Kestrel Fixture Fabrication opens a new manufacturing plant in United States. [TEST FIXTURE]", source_type: "news" },
        { url: "https://kestrel-fixture.example.test/press/new-plant", excerpt: "Kestrel Fixture Fabrication opens its new manufacturing plant in United States. [TEST FIXTURE]", source_type: "company_site" },
      ],
    },
  },
};

export const KESTREL_RUN = {
  id: "9a8b7c6d-1111-4222-8333-444455556666", workspace_id: WORKSPACE, run_key: KESTREL_RUN_KEY,
  subject_key: "market:icp-manufacturing-distribution", trigger: "on_demand", status: "ok", attempts: 1,
  counts: { queries_planned: 6, queries_sent: 6, hits: 4, events: 2, new: 2, stored: 2 }, provider_calls: 0, credits: 0,
  model_usd: 0, error: null, started_at: "2026-11-30T10:11:58Z", finished_at: "2026-11-30T10:12:03Z",
};
