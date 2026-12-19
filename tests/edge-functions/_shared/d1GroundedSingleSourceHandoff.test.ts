// D1 stage 2 (2026-12-19): small manufacturers LISA found and READ (AmericanMaid Plastics, Brunk Industries)
// are single_source, and the hand-off accepted only corroborated / self-reported / provider-verified rows.
// A single ORIGINAL source LISA read and grounded may now start ONE-company qualification — still not
// "verified". Rows below are shaped like the hosted ones. Offline, $0.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildSignalAtlasHandoff, groundedSingleSource, handoffEligible, isVerifiedSignal, type CanonicalSignalRow }
  from "../../../supabase/functions/_shared/signalHandoff.ts";

const NOW = new Date("2026-12-19T08:00:00Z");
const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const URL_ = "https://plasticsnews.com/processors/injection-molding/pn-americanmaid-plastics-fort-scott-kansas-plant";
const fact = (field: string, value: string | number) => ({ field, value, excerpt: `…${value}…`, source_url: URL_ });

function row(over: { level?: string; source_url?: string; facts?: Record<string, unknown> | null; status?: string } = {}): CanonicalSignalRow {
  const facts = over.facts === null ? undefined : {
    read_at: "2026-12-19T07:33:05.754Z", source_url: URL_, source_class: "independent_reporting",
    facts: [fact("company_name", "AmericanMaid Plastics Inc."), fact("industry", "plastic housewares processing"),
      fact("event_type", "new_manufacturing_facility"), fact("facility_region", "Kansas")],
    ...(over.facts ?? {}),
  };
  return {
    id: "fbe1521b-0cad-496e-991d-b818f0a6b474", workspace_id: WS, signal_type: "geographic_expansion", signal_category: "expansion",
    origin: "lisa", subject_type: "company", subject_key: "americanmaid-plastics-inc", account_id: null,
    occurred_at: "2026-11-10T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-19T07:33:39Z",
    verification_status: "unverified", confidence: "medium", provider: "firecrawl", source_url: over.source_url ?? URL_,
    lifecycle_status: over.status ?? "active", dedupe_key: "k",
    normalized_value: { lisa: { company: { name: "AmericanMaid Plastics Inc.", domain: null }, category: "expansion",
      verification: { level: over.level ?? "single_source" }, assessment: { prospect_status: "unqualified",
        icp_fit: { status: "pending", mismatches: [], gaps: ["employee count unknown — cannot confirm the 10–200 employee target"] } },
      ...(facts ? { facts } : {}) } },
  } as unknown as CanonicalSignalRow;
}

Deno.test("D1 grounded single source · a read, grounded original article can start one-company qualification, labelled honestly", () => {
  const r = row();
  assert(!isVerifiedSignal(r), "still not 'verified' anywhere else");
  assertEquals(handoffEligible(r, NOW), "grounded_single_source");
  const b = buildSignalAtlasHandoff(r, WS, null, NOW);
  assert(b.ok, JSON.stringify(b));
  assertEquals(b.handoff.verification.verified, false);
  assertEquals(b.handoff.verification.basis, "grounded_single_source");
  assertEquals(b.handoff.verification.level, "single_source");
});

Deno.test("D1 grounded single source · refused unless every condition holds", () => {
  const refused = (r: CanonicalSignalRow, why: string) => {
    assert(!groundedSingleSource(r, NOW), why);
    const b = buildSignalAtlasHandoff(r, WS, null, NOW);
    assert(!b.ok && b.reason === "not_verified", why);
  };
  refused(row({ facts: null }), "never read (Gould Industries: a Facebook post LISA did not read)");
  refused(row({ facts: { source_class: "other" } }), "social / other source class");
  refused(row({ facts: { source_class: "syndicated_copy" } }), "syndicated copy");
  refused(row({ facts: { source_url: "https://other.example.com/story" } }), "read a different page than the signal's source");
  refused(row({ source_url: "https://www.google.com/goto?url=CAES0gEB" }), "redirect source");
  refused(row({ facts: { read_at: "2026-01-01T00:00:00Z" } }), "read more than 180 days ago");
  refused(row({ facts: { read_at: null } }), "no read time");
  refused(row({ facts: { facts: [fact("company_name", "AmericanMaid Plastics Inc."), fact("industry", "plastics")] } }), "no grounded event fact");
  refused(row({ facts: { facts: [fact("event_type", "new_manufacturing_facility")] } }), "no grounded company fact");
  refused(row({ facts: { facts: [{ field: "company_name", value: "AmericanMaid", source_url: URL_ }, fact("event_type", "x")] } }), "a fact without its verbatim excerpt is not grounded");
  refused(row({ level: "contradicted" }), "contradicted evidence");
  refused(row({ level: "unverified" }), "uncounted evidence");
  assertEquals(buildSignalAtlasHandoff(row({ status: "archived" }), WS, null, NOW).ok, false);
});

Deno.test("D1 grounded single source · verified signals are unchanged, and say so", () => {
  const r = row({ level: "self_reported" });
  assertEquals(handoffEligible(r, NOW), "verified");
  const b = buildSignalAtlasHandoff(r, WS, null, NOW);
  assert(b.ok);
  assertEquals([b.handoff.verification.verified, b.handoff.verification.basis], [true, "verified"]);
  assertEquals(buildSignalAtlasHandoff(row(), "00000000-0000-0000-0000-000000000000", null, NOW).ok, false, "workspace check still first");
});
