// CLAIM-SPECIFIC EVIDENCE AUTHORITY — how strong a normalized fact is FOR A CLAIM.
//
// The rows are real harvestapi company records (fixture run-1e52d43c): Tara AI
// (declared band 11-50, 27 LinkedIn associated members, single US
// headquarters) and Uplane (a Berlin office, a US headquarters). The same
// LinkedIn record proves the declared size BAND and presence, and proves no
// staff count, no industry, no business model, no funding and no open role.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  authorityForEvidence, AUTHORITY_RULES,
} from "../../../supabase/functions/_shared/evidenceAuthority.ts";
import {
  observationFromCompany, type EvidenceItem, type ObservationContext,
} from "../../../supabase/functions/_shared/candidateObservation.ts";
import { normalizeLinkedInCompanyEnriched } from "../../../supabase/functions/_shared/hiringActorNormalizers.ts";
import { buildCompanyEvidenceGraph } from "../../../supabase/functions/_shared/evidenceGraph.ts";
import { checkCriterion, evaluateEligibility } from "../../../supabase/functions/_shared/candidateEligibility.ts";
import type { MissionCriterion } from "../../../supabase/functions/_shared/missionCriteria.ts";
import { verifyRecordEvidence } from "../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";

const RUNS = JSON.parse(Deno.readTextFileSync(new URL("../../fixtures/lead-v2/run-1e52d43c/apify_runs.json", import.meta.url)));
const rowNamed = (name: string, count?: number): Record<string, unknown> => {
  for (const run of Object.values(RUNS) as Array<{ dataset_items?: Record<string, unknown>[] }>) {
    // The LinkedIn COMPANY record (exact count + structured locations), not the
    // YC directory row of the same name.
    const hit = (run.dataset_items ?? []).find((r) => r.name === name && typeof r.employeeCount === "number" &&
      Array.isArray(r.locations) && typeof r.linkedinUrl === "string" && (count === undefined || r.employeeCount === count));
    if (hit) return structuredClone(hit);
  }
  throw new Error(`fixture row ${name} not found`);
};
const TARA = rowNamed("Tara AI");          // 27 employees, HQ San Jose (US), Software Development
const UPLANE = rowNamed("Uplane", 19);     // Berlin office (not HQ) + San Francisco HQ

const NOW = new Date("2026-09-24T12:00:00.000Z");
const ctx = (actor: string, observed_at = NOW.toISOString()): ObservationContext => ({
  capability: actor === "apify_linkedin_company_details" ? "company_enrichment" : "general_company_discovery",
  actor_key: actor, provider: "apify", route_id: null, plan_version: null,
  provider_call_id: "pc_test", mission_id: "t", observed_at, now: NOW,
});
const DETAILS = "apify_linkedin_company_details";
const SEARCH = "apify_linkedin_company_search";
const itemsFor = (row: Record<string, unknown>, actor = DETAILS, observed?: string) =>
  observationFromCompany(normalizeLinkedInCompanyEnriched(row), ctx(actor, observed)).evidence;
const dim = (items: EvidenceItem[], d: string) => items.find((i) => i.dimension === d)!;
const graphOf = (key: string, items: EvidenceItem[]) => buildCompanyEvidenceGraph(key, items, { now: NOW });
const criterion = (dimension: string, value: unknown, kind: "hard" | "target" = "hard"): MissionCriterion => ({
  id: `${dimension}:x`, kind, dimension, value, label: dimension, source: "user_explicit",
  user_phrase: "", rationale: "", status: "ok",
}) as unknown as MissionCriterion;

// ═══════════════════════════════════════════════════════════ company size ══

Deno.test("1. the company record's DECLARED band proves the band claim; the member count proves no size", () => {
  const a = authorityForEvidence({ claim: "company_size", source: DETAILS, field: "declared_size_band",
    observed_at: NOW.toISOString(), now: NOW });
  assertEquals([a.authority, a.rule], ["proven", "li_record_declared_size_band"]);
  const b = dim(itemsFor(TARA), "company_size_band");
  assertEquals([b.value, b.status, b.authority?.rule],
    [{ min: 11, max: 50, source: "linkedin_declared" }, "proven", "li_record_declared_size_band"]);
  // `employeeCount` is LinkedIn associated members: its own dimension, and it
  // speaks to no size claim in any form.
  const m = dim(itemsFor(TARA), "linkedin_member_count");
  assertEquals(m.value, 27);
  for (const claim of ["company_size", "headcount"] as const) {
    assertEquals(authorityForEvidence({ claim, source: DETAILS, field: "associated_member_count",
      observed_at: NOW.toISOString(), now: NOW }).authority, "insufficient", claim);
  }
  assert(!itemsFor(TARA).some((i) => i.dimension === "headcount"), "no item claims to be a staff count");
});

Deno.test("2. an EXACT staff count is proven by nothing the catalogue has", () => {
  // A band answers a band claim, never an exact number.
  assertEquals(authorityForEvidence({ claim: "headcount", source: DETAILS, field: "declared_size_band",
    observed_at: NOW.toISOString(), now: NOW }).authority, "insufficient");
  assert(!AUTHORITY_RULES.some((r) => r.claims.includes("headcount")), "no rule proves an exact staff count");
  const exact = checkCriterion(criterion("company_size", { min: 27, max: 27 }), graphOf("tara", itemsFor(TARA)));
  assertEquals(exact.result, "unknown");
  assert(exact.reason.includes("exact staff count"), exact.reason);
});

Deno.test("3. the proven band grounds the size claim (11-50 → 11–50 PASS, 51–200 FAIL, 20–80 unknown)", () => {
  const g = graphOf("tara", itemsFor(TARA));
  const inBand = checkCriterion(criterion("company_size", { min: 11, max: 50 }), g);
  assertEquals([inBand.result, inBand.reason], ["pass", "declared size band 11-50 is within 11-50"]);
  assertEquals(checkCriterion(criterion("company_size", { min: 51, max: 200 }), g).result, "fail");
  assertEquals(checkCriterion(criterion("company_size", { min: 20, max: 80 }), g).result, "unknown",
    "a partial overlap cannot be settled by a band");
  // …and the member count (27) played no part: a record whose members sit far
  // outside the band still passes on the band.
  const crowded = graphOf("tara", itemsFor({ ...TARA, employeeCount: 490 }));
  assertEquals(checkCriterion(criterion("company_size", { min: 11, max: 50 }), crowded).result, "pass");
});

// ══════════════════════════════════════════════════════ country vs HQ ══

// A HARD LOCATION MEANS HEADQUARTERS (quality run T07, 2026-10-06 — product
// decision). When the record flags exactly one HQ, the geography item IS that
// HQ; an office elsewhere ranks but never satisfies the requirement. A record
// with no single HQ flag keeps the presence reading below.

Deno.test("4. a single HQ flag PROVES the geography — the HQ, not every office", () => {
  const geo = dim(itemsFor(TARA), "geography");
  assertEquals([geo.value, geo.status, geo.authority?.rule],
    ["San Jose, CA, United States", "proven", "li_record_flagged_headquarters"]);
  const g = graphOf("tara", itemsFor(TARA));
  assertEquals(checkCriterion(criterion("geography", "United States"), g).result, "pass");
  assertEquals(checkCriterion(criterion("geography", "Germany"), g).result, "fail", "headquartered elsewhere, stated structurally");
  // Uplane's Berlin office is real presence in Germany, but its HQ is San Francisco:
  // a hard "Germany" requirement FAILS, and "United States" passes.
  const uplane = graphOf("uplane", itemsFor(UPLANE));
  assertEquals(checkCriterion(criterion("geography", "Germany"), uplane).result, "fail");
  assertEquals(checkCriterion(criterion("geography", "United States"), uplane).result, "pass");
});

Deno.test("4b. with no single HQ flag, structured locations still PROVE country — as presence", () => {
  const offices = { ...UPLANE, locations: (UPLANE.locations as Record<string, unknown>[]).map((l) => ({ ...l, headquarter: false })) };
  const geo = dim(itemsFor(offices), "geography");
  assertEquals([geo.status, geo.authority?.rule], ["proven", "li_record_structured_country"]);
  assert(geo.authority?.reason.includes("not headquarters"), "the presence item says it is not an HQ");
  assertEquals(checkCriterion(criterion("geography", "Germany"), graphOf("uplane", itemsFor(offices))).result, "pass");
  // Free-text locations with no structured country do not prove.
  const loose = { ...TARA, locations: [{ parsed: { text: "Somewhere, Planet" } }] };
  assertEquals(dim(itemsFor(loose), "geography").status, "plausible");
});

Deno.test("5. multiple company locations do NOT prove headquarters", () => {
  const offices = authorityForEvidence({ claim: "headquarters", source: DETAILS, field: "location_entries",
    observed_at: NOW.toISOString(), quality: { structured_country: true }, now: NOW });
  assertEquals(offices.authority, "insufficient", "an office list says where a company is, not where it is headquartered");
  const noFlag = authorityForEvidence({ claim: "headquarters", source: DETAILS, field: "headquarters_flag",
    observed_at: NOW.toISOString(), quality: { single_headquarters_flag: false }, now: NOW });
  assertEquals(noFlag.authority, "plausible");
  const flagged = authorityForEvidence({ claim: "headquarters", source: DETAILS, field: "headquarters_flag",
    observed_at: NOW.toISOString(), quality: { single_headquarters_flag: true }, now: NOW });
  assertEquals(flagged.authority, "proven", "only the provider's own single HQ flag");
  // The office list is never read as an HQ: Uplane's geography item is the single
  // flagged HQ, proven by the flag rule — not its Berlin office.
  const geo = dim(itemsFor(UPLANE), "geography");
  assertEquals([geo.value, geo.authority?.rule], ["San Francisco, CA, United States", "li_record_flagged_headquarters"]);
});

// ═══════════════════════════════════════════════ industry, business model ══

Deno.test("6. the declared LinkedIn industry is SOURCE-BACKED only when VERIFYING an identity-matched lead; discovery keeps it plausible", () => {
  // Owner decisions 2026-12-05 (the record's declared industry is source-backed, one source) and
  // 2026-12-08 (verify flow only): discovery reads the same record, and there the label stays plausible.
  const ind = dim(itemsFor(TARA), "industry");
  assertEquals([ind.value, ind.status, ind.authority?.rule], ["Software Development", "plausible", "li_record_declared_industry:quality_not_met"]);
  assertEquals(checkCriterion(criterion("industry", "software development"), graphOf("tara", itemsFor(TARA))).result, "unknown");
  const row = dim(itemsFor(TARA, SEARCH), "industry");
  assertEquals([row.status, row.authority?.rule], ["plausible", "no_proving_rule"]);
  assertEquals(checkCriterion(criterion("industry", "software development"), graphOf("tara", itemsFor(TARA, SEARCH))).result, "unknown");

  // Verifying: the same record, identity-matched to the lead, proves the industry.
  const record = { evidence: itemsFor(TARA), facts: null, observed_at: NOW.toISOString() };
  const verified = verifyRecordEvidence({ ...record, identity: "match" }, NOW);
  const v = dim(verified, "industry");
  assertEquals([v.status, v.authority?.rule], ["proven", "li_record_declared_industry"]);
  assert(String(v.authority?.reason).includes("not independently corroborated"));
  assertEquals(checkCriterion(criterion("industry", "software development"), graphOf("tara", verified)).result, "pass");
  // …but never for a record that does not name the lead, and never the search row's label.
  for (const identity of ["conflict", "none"] as const) {
    assertEquals(dim(verifyRecordEvidence({ ...record, identity }, NOW), "industry").status, "plausible", identity);
  }
  assertEquals(dim(verifyRecordEvidence({ ...record, evidence: itemsFor(TARA, SEARCH), identity: "match" }, NOW), "industry").status, "plausible");
});

Deno.test("7. a LinkedIn description / tagline / specialties cannot prove business_model", () => {
  const a = authorityForEvidence({ claim: "business_model", source: DETAILS, field: "profile_text",
    observed_at: NOW.toISOString(), now: NOW });
  assertEquals(a.authority, "plausible");
  assertEquals(authorityForEvidence({ claim: "business_model", source: SEARCH, field: "profile_text",
    observed_at: NOW.toISOString(), now: NOW }).authority, "plausible");
});

Deno.test("8. a grounded website statement can PROVE or DISPROVE business_model; a review cannot", () => {
  const accepted = authorityForEvidence({ claim: "business_model", source: "grounded_evidence_evaluation",
    field: "grounded_statement", observed_at: NOW.toISOString(), quality: { grounding: "accepted" }, now: NOW });
  assertEquals(accepted.authority, "proven");
  assertEquals(authorityForEvidence({ claim: "business_model", source: "grounded_evidence_evaluation",
    field: "grounded_statement", observed_at: NOW.toISOString(), quality: { grounding: "review" }, now: NOW }).authority,
    "plausible");
  const grounded = (value: string): EvidenceItem => ({
    evidence_id: `grd_${value}`, company_key: "c", dimension: "business_model", value, status: "proven",
    source: { provider: "engine", actor: "grounded_evidence_evaluation", provider_call_id: null, url: "https://c.test", excerpt: null },
    method: "model_extraction", observed_at: NOW.toISOString(), valid_until: null, confidence: "medium",
    derived_from: [], mission_id: "t", origin: "web",
  });
  assertEquals(checkCriterion(criterion("business_model", "b2b saas"), graphOf("c", [grounded("b2b saas")])).result, "pass");
  assertEquals(checkCriterion(criterion("business_model", "b2b saas"), graphOf("c", [grounded("consumer")])).result, "fail");
});

// ═════════════════════════════════════════════════ funding, open role ══

Deno.test("9. company enrichment cannot prove funding_stage; the canonical pair can", () => {
  for (const field of ["funding_record", "profile_text", "employee_count"] as const) {
    assertEquals(authorityForEvidence({ claim: "funding_stage", source: DETAILS, field,
      observed_at: NOW.toISOString(), now: NOW }).authority, "insufficient", field);
  }
  assertEquals(authorityForEvidence({ claim: "funding_stage", source: "funding_corroboration", field: "funding_record",
    observed_at: NOW.toISOString(), now: NOW }).authority, "proven");
});

Deno.test("10. company enrichment cannot prove open_role; job evidence can", () => {
  assertEquals(authorityForEvidence({ claim: "open_role", source: DETAILS, field: "job_posting",
    observed_at: NOW.toISOString(), now: NOW }).authority, "insufficient");
  assertEquals(authorityForEvidence({ claim: "open_role", source: "apify_linkedin_job_search", field: "job_posting",
    observed_at: NOW.toISOString(), now: NOW }).authority, "proven");
});

// ═══════════════════════════════════════════════════ freshness, pending ══

Deno.test("11. stale evidence loses proving authority — by the canonical validity table", () => {
  const old = new Date(NOW.getTime() - 120 * 86_400_000).toISOString(); // size-band validity is 90 days
  const a = authorityForEvidence({ claim: "company_size", source: DETAILS, field: "declared_size_band",
    observed_at: old, now: NOW });
  assertEquals([a.authority, a.rule], ["plausible", "li_record_declared_size_band:stale"]);
  // Job evidence (30 days) and funding (365) expire on the same table.
  const jobOld = new Date(NOW.getTime() - 45 * 86_400_000).toISOString();
  assertEquals(authorityForEvidence({ claim: "open_role", source: "apify_linkedin_job_search", field: "job_posting",
    observed_at: jobOld, now: NOW }).authority, "plausible");
  // And a proven item past its valid_until no longer speaks in the graph.
  const b = dim(itemsFor(TARA, DETAILS, old), "company_size_band");
  const g = buildCompanyEvidenceGraph("tara", [{ ...b, status: "proven" }], { now: NOW });
  const check = checkCriterion(criterion("company_size", { min: 11, max: 50 }), g);
  assertEquals(check.result, "unknown");
  assert(check.reason.includes("expired"), check.reason);
});

Deno.test("12. a hard claim resting only on plausible evidence stays PENDING", () => {
  // Industry from a discovery row only (plausible); HQ and size from the record (proven).
  const items = [...itemsFor(TARA).filter((x) => x.dimension !== "industry"), dim(itemsFor(TARA, SEARCH), "industry")];
  const g = graphOf("tara", items);
  const e = evaluateEligibility([
    criterion("geography", "United States"), criterion("company_size", { min: 11, max: 50 }),
    criterion("industry", "software development"),
  ], g);
  assertEquals(e.eligibility, "pending", "industry is only a discovery row's label");
});

Deno.test("13. a discovery search row alone cannot make a company eligible", () => {
  const items = itemsFor(TARA, SEARCH);
  for (const d of ["geography", "company_size_band", "industry"]) {
    assertEquals(dim(items, d).status, "plausible", `${d} from a search row`);
  }
  const e = evaluateEligibility([
    criterion("geography", "United States"), criterion("company_size", { min: 11, max: 50 }),
  ], graphOf("tara", items));
  assertEquals(e.eligibility, "pending");
  // No proving rule names a discovery source.
  const discovery = [SEARCH, "apify_linkedin_job_search_discovery", "apify_yc_companies_memo23"];
  assert(!AUTHORITY_RULES.some((r) => r.field !== "job_posting" && r.sources.some((s) => discovery.includes(s))));
});
