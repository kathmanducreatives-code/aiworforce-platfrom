// ATLAS FIRST REAL DISCOVERY BATCH (Northwind, LeadOcean, 2026-12-04): the defects the real
// review found, pinned. Owner policy: a primarily consumer-focused brand is excluded even when it
// manufactures its own products; a mixed business model needs evidence and review.

import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { evaluateEligibility } from "../../../../supabase/functions/_shared/candidateEligibility.ts";
import { buildCompanyEvidenceGraph } from "../../../../supabase/functions/_shared/evidenceGraph.ts";
import type { EvidenceDimension, EvidenceItem } from "../../../../supabase/functions/_shared/candidateObservation.ts";
import type { MissionCriterion } from "../../../../supabase/functions/_shared/missionCriteria.ts";
import { classifyDecisionMakerRole, isTargetRoleFamily } from "../../../../supabase/functions/_shared/decisionMaker/roleFamily.ts";
import { projectPipelineLead } from "../../../../supabase/functions/_shared/leadPipeline/projection.ts";

const NOW = new Date("2026-12-04T12:00:00Z");
/** Northwind's Company Brain rule, exactly as the contract emits it. */
const CONSUMER_RETAIL = {
  id: "brain:exclusion:industry:consumer_retail", dimension: "exclusion", kind: "hard", status: "ok",
  source: "company_brain_policy", value: { field: "excluded_company_types", value: ["Consumer Retail"] },
  label: "Excluding: Consumer Retail (workspace rule)",
} as unknown as MissionCriterion;

let seq = 0;
const ev = (dimension: EvidenceDimension, value: unknown, over: Partial<EvidenceItem> = {}): EvidenceItem => ({
  evidence_id: `ev_${dimension}_${++seq}`, company_key: "c1", dimension, value, status: "plausible",
  source: { provider: "leadocean", actor: "leadocean_discovery", provider_call_id: null, url: null, excerpt: null },
  method: "provider_field", observed_at: "2026-12-04T00:00:00.000Z", valid_until: null,
  confidence: "medium", derived_from: [], mission_id: "m", origin: "lead_mission", ...over,
} as EvidenceItem);
const site = (value: string, facets: string[]) => ev("business_model", value, {
  evidence_id: `grd_c1_business_model_${++seq}`, status: "proven", method: "model_extraction", origin: "web",
  source: { provider: "engine", actor: "grounded_evidence_evaluation", provider_call_id: null, url: "https://acme.example/about", excerpt: "We supply…" },
  assessment: { decision: "pass", grounding_score: 1, validated_claims: 1, business_model_decision: "accepted", business_model_reasons: [], business_model_facets: facets },
} as Partial<EvidenceItem>);
const screen = (items: EvidenceItem[]) =>
  evaluateEligibility([CONSUMER_RETAIL], buildCompanyEvidenceGraph("c1", items, { now: NOW })).checks.find((c) => c.criterion_id === CONSUMER_RETAIL.id)!;

Deno.test("1 · a generic 'Manufacturing' label does NOT pass a Consumer Retail exclusion", () => {
  const r = screen([ev("industry", "Manufacturing")]);
  assertEquals(r.result, "unknown");
  assertStringIncludes(r.reason, "who the company sells to");
});

Deno.test("1 · the company's own pages decide it: consumer → excluded (even a manufacturer), mixed → review, business customers → pass", () => {
  const consumer = screen([ev("industry", "Manufacturing"), site("consumer", ["consumer_customer"])]);
  assertEquals(consumer.result, "fail");
  assertStringIncludes(consumer.reason, "even when the company makes its own products");
  const mixed = screen([ev("industry", "Manufacturing"), site("physical products", ["business_customer", "consumer_customer"])]);
  assertEquals(mixed.result, "unknown");
  assertStringIncludes(mixed.reason, "review");
  const b2b = screen([ev("industry", "Manufacturing"), site("b2b physical products", ["business_customer"])]);
  assertEquals(b2b.result, "pass");
  assertEquals(b2b.evidence_ids[0].startsWith("grd_c1_business_model"), true, "the pass rests on the company's own words, not the label");
});

Deno.test("1 · a provider label that NAMES the exclusion holds the company for review (evidence, not labels); a generic label never passes a non-consumer screen either", () => {
  // 2026-12-24 (Adaptive Intelligence P2): a provider's label (plausible) is a reason to verify, not
  // a rejection. The company's OWN declared industry (proven) naming it still rejects.
  const label = screen([ev("industry", "Consumer Retail")]);
  assertEquals(label.result, "unknown");
  assertStringIncludes(label.reason, "not proven");
  assertEquals(screen([ev("industry", "Consumer Retail", { status: "proven" })]).result, "fail");
  const crypto = { ...CONSUMER_RETAIL, id: "brain:exclusion:industry:crypto", value: { field: "excluded_company_types", value: ["Crypto"] } } as unknown as MissionCriterion;
  const check = (items: EvidenceItem[]) => evaluateEligibility([crypto], buildCompanyEvidenceGraph("c1", items, { now: NOW })).checks[0];
  assertEquals(check([ev("industry", "Distribution")]).result, "unknown");
  // A PROVIDER's specific label (plausible) is someone else's tag: it never passes a screen
  // (crypto review, 2026-12-05). The company's OWN declared industry (proven, source-backed) does,
  // and the pass says what was screened — not an exhaustive check.
  assertEquals(check([ev("industry", "Industrial Machinery Manufacturing")]).result, "unknown", "a provider label never screens");
  const own = check([ev("industry", "Industrial Machinery Manufacturing", { status: "proven" })]);
  assertEquals(own.result, "pass", "the company's own declared industry screens");
  assert(own.reason.includes("not an exhaustive check"), own.reason);
  assertEquals(check([ev("industry", "Manufacturing", { status: "proven" })]).result, "unknown", "a generic label never screens, even the company's own");
});

Deno.test("3 · Managing Director / CEO is the top executive, not a founder; real founder titles still are", () => {
  for (const t of ["Managing Director", "CEO", "Chief Executive Officer", "Managing Partner"]) {
    const r = classifyDecisionMakerRole(t);
    assertEquals(r.role_family, "chief_executive", t);
    assert(isTargetRoleFamily(r.role_family), `${t} stays a target`);
  }
  for (const t of ["Founder", "Co-Founder & CEO", "Founder and Managing Director"]) assertEquals(classifyDecisionMakerRole(t).role_family, "founder", t);
});

Deno.test("2 + 5 · person location stays on the contact (provider-reported); company facts carry their own status", () => {
  const lead = {
    leadKey: "c1", existingLeadIds: [], icpId: "icp", statuses: { discovery: "new", screening: "passed", qualification: "pending", enrichment: "not_requested", outreachReadiness: "not_ready" },
    screeningReasons: [], qualification: null, canonicalRecord: "not_requested", signals: [], rank: { score: 50, lane: "review", explanation: "x", factors: [] }, phone: null, outreachBlockers: [],
    provenance: { walkId: "w", planHash: "h", runAt: "2026-12-04T00:00:00Z", providers: ["leadocean"] },
    company: { key: "c1", name: "Acme Fasteners", domain: "acme.example", linkedinUrl: null, providerCompanyIds: [], employeeCount: 80, industry: ["Manufacturing"],
      hq: { country: null, region: null, city: null, source: null }, description: null },
    person: { key: "p1", name: "Pat Lee", title: "Managing Director", linkedinUrl: null, providerPersonId: "lo1", roleFamily: "chief_executive", hasPhoneFlag: null,
      location: "Toronto, Canada", verification: { status: "requires_role_verification", role: "provider_title" } },
  };
  const row = projectPipelineLead(lead as never, { workspaceId: "ws", values: [] })!;
  assertEquals(row.contact!.location, "Toronto, Canada");
  assertEquals((row.contact!.raw.agentory_pipeline as Record<string, unknown>).person_location, { value: "Toronto, Canada", status: "provider_reported", source: "leadocean" });
  assertEquals(row.account.location, null, "the person's location is never the company's headquarters");
  const facts = (row.account.raw.agentory_pipeline as { company_facts: Record<string, { status: string }> }).company_facts;
  assertEquals([facts.headquarters.status, facts.industry.status, facts.employee_count.status], ["unknown", "provider_reported", "provider_reported"]);
});
