// D1 · the structured LISA → ATLAS qualification target (docs/integration/D1_STRUCTURED_HANDOFF_INTERFACE.md).
// Hosted stage 2b (2026-12-19): the live interpreter could not read a name-only company out of the
// hand-off query, so no plan was approvable. The hand-off now carries the company authoritatively,
// server-built from the canonical row. Rows are shaped like the hosted ones. Offline, $0.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildQualificationTarget, buildSignalAtlasHandoff, QUALIFICATION_FIELDS, SIGNAL_QUALIFICATION_TARGET_VERSION,
  type CanonicalSignalRow } from "../../../supabase/functions/_shared/signalHandoff.ts";

const NOW = new Date("2026-12-19T13:30:00Z");
const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const AM_URL = "https://plasticsnews.com/processors/injection-molding/pn-americanmaid-plastics-fort-scott-kansas-plant";
const fact = (field: string, value: string | number, url = AM_URL) => ({ field, value, excerpt: `…${value}…`, source_url: url });

function americanMaid(over: Partial<CanonicalSignalRow> & { lisa?: Record<string, unknown>; facts?: unknown[] } = {}): CanonicalSignalRow {
  return {
    id: "fbe1521b-0cad-496e-991d-b818f0a6b474", workspace_id: WS, signal_type: "geographic_expansion", signal_category: "expansion",
    origin: "lisa", subject_type: "company", subject_key: "americanmaid-plastics-inc", account_id: null,
    occurred_at: "2026-11-10T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-19T07:33:39Z",
    verification_status: "unverified", confidence: "low", provider: "firecrawl", source_url: AM_URL, lifecycle_status: "active", dedupe_key: "k",
    normalized_value: { lisa: {
      company: { name: "AmericanMaid Plastics Inc.", domain: null }, category: "expansion",
      title: "AmericanMaid housewares expands production to the Midwest",
      description: "AmericanMaid Plastics is adding a Fort Scott, Kan., injection and blow molding plant expected to open in April 2027.",
      event_date: "2026-11-10", date_basis: "source_reported", verification: { level: "single_source" },
      assessment: { prospect_status: "unqualified", icp_fit: { status: "pending", mismatches: [], gaps: ["employee count unknown — cannot confirm the 10–200 employee target"] } },
      facts: { read_at: "2026-12-19T07:33:05.754Z", source_url: AM_URL, source_class: "independent_reporting",
        facts: over.facts ?? [fact("company_name", "AmericanMaid Plastics Inc."), fact("industry", "plastic housewares processing"),
          fact("event_type", "new_manufacturing_facility"), fact("facility_region", "Kansas"), fact("publication_date", "2026-11-10")] },
      ...(over.lisa ?? {}),
    } },
    ...over,
  } as unknown as CanonicalSignalRow;
}

Deno.test("D1 structured target · AmericanMaid: every authoritative field, a name-only identity that must be researched", () => {
  const b = buildSignalAtlasHandoff(americanMaid(), WS, null, NOW);
  assert(b.ok, JSON.stringify(b));
  const t = b.handoff.qualification_target!;
  assertEquals(t.version, SIGNAL_QUALIFICATION_TARGET_VERSION);
  assertEquals([t.source_signal_id, t.company_name, t.company_domain, t.company_domain_basis, t.account_id],
    ["fbe1521b-0cad-496e-991d-b818f0a6b474", "AmericanMaid Plastics Inc.", null, null, null]);
  assertEquals([t.source_url, t.signal_type, t.signal_kind], [AM_URL, "geographic_expansion", "expansion"]);
  assertEquals(t.signal_summary, "AmericanMaid housewares expands production to the Midwest");
  assertEquals([t.published_at, t.published_at_basis], ["2026-11-10", "source_reported"]);
  // Unresolved identity: researched through approved providers, never called verified.
  assertEquals(t.identity, { status: "name_only", verified: false, research_required: [...QUALIFICATION_FIELDS] });
  assertEquals(b.handoff.verification.verified, false);
  assertEquals(t.evidence_basis, "grounded_single_source");
  // What the article states is held as source_stated — reused, never upgraded.
  assertEquals(t.known.industry, { value: "plastic housewares processing", basis: "source_stated", source_url: AM_URL });
  assertEquals(t.known.facility_region?.basis, "source_stated");
  assertEquals(t.known.headquarters_country, undefined);
  assertEquals(t.qualification_objective, {
    kind: "qualify_company", requested_count: 1, criteria: "company_brain", establish: [...QUALIFICATION_FIELDS],
    identity_research: "approved_providers_only", if_identity_unresolved: "review_not_qualified",
    contact_enrichment: false, outreach: false, additional_company_search: false,
  });
  assertEquals(t.provenance, { built_by: "server", from: "signal_events", row_id: "fbe1521b-0cad-496e-991d-b818f0a6b474" });
});

Deno.test("D1 structured target · identity is 'verified' only by a linked account or the company's own site", () => {
  const jnjUrl = "https://jnj.com/media-center/press-releases/new-manufacturing";
  const site = buildQualificationTarget(americanMaid({ source_url: jnjUrl,
    lisa: { company: { name: "Johnson & Johnson", domain: "jnj.com" }, verification: { level: "self_reported" } } }), WS, "verified")!;
  assertEquals([site.identity.status, site.identity.verified, site.company_domain, site.company_domain_basis], ["company_site", true, "jnj.com", "company_site"]);
  assertEquals(site.identity.research_required, ["industry", "headquarters_country", "size_band"], "identity and domain are held; size and the rest still researched");
  const linked = buildQualificationTarget(americanMaid({ account_id: "acct-1" } as never), WS, "grounded_single_source")!;
  assertEquals([linked.identity.status, linked.identity.verified, linked.account_id], ["linked_account", true, "acct-1"]);
  // A domain a third-party article mentions is a lead, not proof.
  const stated = buildQualificationTarget(americanMaid({ lisa: { company: { name: "AmericanMaid Plastics Inc.", domain: "americanmaid.example" } } }), WS, "grounded_single_source")!;
  assertEquals([stated.identity.status, stated.identity.verified, stated.company_domain_basis], ["domain_unverified", false, "unverified"]);
  assert(stated.identity.research_required.includes("identity") && stated.identity.research_required.includes("domain"));
});

Deno.test("D1 structured target · dates only when the source stated them; summaries are the source's words, bounded", () => {
  const noDate = buildQualificationTarget(americanMaid({ occurred_at_basis: "unknown", occurred_at: null,
    facts: [fact("company_name", "AmericanMaid Plastics Inc."), fact("event_type", "new_manufacturing_facility")] } as never), WS, "grounded_single_source")!;
  assertEquals([noDate.published_at, noDate.published_at_basis], [null, "unknown"]);
  const long = buildQualificationTarget(americanMaid({ lisa: { title: "x".repeat(900) } }), WS, "grounded_single_source")!;
  assertEquals(long.signal_summary!.length, 300);
  const noTitle = buildQualificationTarget(americanMaid({ lisa: { title: null } }), WS, "grounded_single_source")!;
  assert(noTitle.signal_summary!.startsWith("AmericanMaid Plastics is adding a Fort Scott"));
});

Deno.test("D1 structured target · server-built from the row only: no row company or source → no target; refused rows carry none", () => {
  assertEquals(buildQualificationTarget(americanMaid({ source_url: null } as never), WS, "verified"), null);
  assertEquals(buildQualificationTarget(americanMaid({ subject_key: "", lisa: { company: { name: null, domain: null } } } as never), WS, "verified"), null);
  const refused = buildSignalAtlasHandoff(americanMaid({ lisa: { verification: { level: "contradicted" } } }), WS, null, NOW);
  assertEquals(refused.ok, false);
  // The target never depends on the request text: same row → same target.
  const a = buildSignalAtlasHandoff(americanMaid(), WS, null, NOW), b = buildSignalAtlasHandoff(americanMaid(), WS, null, NOW);
  assert(a.ok && b.ok);
  assertEquals(a.handoff.qualification_target, b.handoff.qualification_target);
});
