// ATLAS exclusion screening for recorded companies: five distinct outcomes, every canonical exclusion
// with its provenance, the shared whole-word matcher (2026-12-01).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { screenExclusions, type ExclusionRef } from "../../../supabase/functions/_shared/atlasExclusionScreen.ts";
import { atlasView } from "../../../supabase/functions/_shared/companyBrainAgentViews.ts";
import { assessQualification } from "../../../supabase/functions/_shared/specialistTurns.ts";
import { signalBrief, type CanonicalSignalRow } from "../../../supabase/functions/_shared/signalHandoff.ts";
import { KESTREL_ROW } from "../_helpers/kestrelFixture.ts";

const ind = (value: string, source: "profile" | "memory" = "profile", memory_id: string | null = null): ExclusionRef => ({ kind: "industry", value, source, memory_id });
const co = { name: "Acme Holdings", domain: "acme.com", account_id: null };
const screen = (exclusions: ExclusionRef[] | null, industryEvidence: string[], o: { company?: typeof co; rejected?: string[] } = {}) =>
  screenExclusions({ exclusions, rejectedAccountRefs: o.rejected ?? [], company: o.company ?? co, industryEvidence });

Deno.test("five outcomes: not configured / context unavailable / no evidence / passed / rejected", () => {
  assertEquals(screen([], ["Manufacturing"]).status, "not_applicable");
  assertEquals(screen(null, ["Manufacturing"]).status, "unknown", "missing Brain context is unknown, never passed");
  assertEquals(screen([ind("Crypto")], []).status, "needs_verification", "missing industry evidence is never passed");
  assertEquals(screen([ind("Crypto")], ["Manufacturing"]).status, "passed");
  // A provider's label is a reason to verify, never a rejection (owner rule, 2026-12-27).
  assertEquals(screen([ind("Crypto")], ["Crypto Exchange"]).status, "needs_verification");
  assertEquals(screen([{ ...ind("Acme"), kind: "keyword" }], []).status, "rejected");
});

Deno.test("matching: crypto = cryptocurrency (reviewed alias); AI ≠ retail; oil ≠ toilet", () => {
  assertEquals(screen([ind("Crypto")], ["Cryptocurrency"]).status, "needs_verification");
  assertEquals(screen([ind("Crypto")], ["Cryptography"]).status, "passed", "the alias is exact: cryptography is not crypto");
  assertEquals(screen([ind("AI")], ["Retail"]).status, "passed");
  assertEquals(screen([ind("Oil")], ["Toilet Manufacturing"]).status, "passed");
  assertEquals(screen([ind("Oil & Gas")], ["Oil and Gas Services"]).status, "needs_verification");
});

Deno.test("explicit company and domain exclusions, and rejected accounts, reject the company itself — with provenance", () => {
  const byDomain = screen([{ kind: "domain", value: "acme.com", source: "memory", memory_id: "m-7" }], []);
  assertEquals([byDomain.status, byDomain.matched?.memory_id], ["rejected", "m-7"]);
  assertEquals(screen([{ kind: "company", value: "ACME holdings", source: "profile", memory_id: null }], []).status, "rejected");
  assertEquals(screen([ind("Crypto")], ["Manufacturing"], { company: { ...co, account_id: "acc-1" }, rejected: ["acc-1"] }).status, "rejected");
});

Deno.test("multiple sources: the first matching exclusion is reported with its source", () => {
  const r = screen([ind("Consumer retail"), ind("Crypto", "memory", "m-1"), { kind: "keyword", value: "gambling", source: "memory", memory_id: "m-2" }], ["Cryptocurrency Exchange"]);
  assertEquals([r.status, r.matched?.value, r.matched?.source, r.matched?.memory_id], ["needs_verification", "Crypto", "memory", "m-1"]);
  assert(r.evidence.includes("approved memory m-1"));
});

const ctx = (disq: Record<string, string[]>, memory: { id: string; value: string }[] = []) => ({
  workspace_id: "w", status: "ready", fingerprint: "f", recent_changes: [], decisions: [],
  canonical: { target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200 }, disqualifiers: disq } },
  exclusions: { industries: memory.map((m) => m.value), companies: [], geographies: [], keywords: [],
    items: memory.map((m) => ({ id: m.id, value: { type: "industry", value: m.value } })) },
}) as never;

Deno.test("canonical ICP + approved memory exclusions reach the ATLAS contract, each with its provenance, de-duplicated", () => {
  const c = atlasView(ctx({ industries: ["Consumer retail", "Crypto"], domains: ["competitor.com"] }, [{ id: "mem-crypto", value: "crypto" }]));
  assertEquals(c.exclusion_refs.map((r) => [r.kind, r.value, r.source, r.memory_id]), [
    ["industry", "Consumer retail", "profile", null],
    ["industry", "Crypto", "memory", "mem-crypto"],
    ["domain", "competitor.com", "profile", null],
  ]);
});

Deno.test("Kestrel: exclusions screened against LISA's recorded industry (passed); 120 new jobs are not headcount; still not qualified", () => {
  const b = signalBrief(KESTREL_ROW as unknown as CanonicalSignalRow, { size: { min: 10, max: 200 } });
  assertEquals(b.industry_evidence, ["Manufacturing"]);
  const contract = atlasView(ctx({ industries: ["Consumer retail"] }, [{ id: "mem-crypto", value: "Crypto" }]));
  const a = assessQualification(b, contract);
  const byName = Object.fromEntries(a.checks.map((c) => [c.criterion, c.status]));
  assertEquals([byName["Exclusions"], byName["Company size (employees)"], a.verdict], ["met", "unknown", "insufficient_evidence"]);
  const noBrain = assessQualification(b, null);
  assertEquals(Object.fromEntries(noBrain.checks.map((c) => [c.criterion, c.status]))["Exclusions"], "unknown", "no Brain: exclusions unknown, never met");
  const noEvidence = assessQualification({ ...b, industry_evidence: [] }, contract);
  assertEquals(Object.fromEntries(noEvidence.checks.map((c) => [c.criterion, c.status]))["Exclusions"], "needs_verification");
});

// ── The REAL canonical shape (hosted Kestrel check, 2026-12-03) ──
// The test above hands atlasView a hand-built `canonical.target_customer.disqualifiers`. The loader
// never produces that: buildCanonicalCompanyBrain puts disqualifiers at the top level, so on hosted
// the check said "Exclusions (target: none)" for a Brain that excludes Consumer retail and Cryptocurrency.
import { buildCanonicalCompanyBrain } from "../../../supabase/functions/_shared/getCompiledCompanyBrainForWorkspace.ts";

const FIXTURE_LAB_PROFILE = {
  schema_version: 2,
  company: { name: "LISA Fixture Lab", industry: "Software" },
  target_customer: {
    industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200 }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail", "Cryptocurrency"], company_types: ["Consumer-only businesses", "Sole traders", "Recruitment agencies"], titles: [], domains: [], keywords: [] },
  },
  icp: { disqualifiers: ["Consumer retail", "Cryptocurrency", "Consumer-only businesses", "Sole traders", "Recruitment agencies"] },
};
const realCtx = (profile: Record<string, unknown>, memory: { id: string; value: string }[] = []) => ({
  workspace_id: "w", status: "ready", fingerprint: "f", recent_changes: [], decisions: [],
  canonical: buildCanonicalCompanyBrain("w", profile),
  exclusions: { industries: memory.map((m) => m.value), companies: [], geographies: [], keywords: [],
    items: memory.map((m) => ({ id: m.id, value: { type: "industry", value: m.value } })) },
}) as never;

Deno.test("real canonical Brain: profile disqualifiers (industries + company types) reach the ATLAS contract with provenance", () => {
  const refs = atlasView(realCtx(FIXTURE_LAB_PROFILE)).exclusion_refs.map((r) => `${r.kind}:${r.value}:${r.source}`);
  for (const want of ["industry:Consumer retail:profile", "industry:Cryptocurrency:profile", "company_type:Consumer-only businesses:profile", "company_type:Sole traders:profile", "company_type:Recruitment agencies:profile"]) {
    assert(refs.includes(want), `${want} in ${JSON.stringify(refs)}`);
  }
});

Deno.test("real canonical Brain + approved memory: Northwind's Consumer retail (profile) and Crypto (memory) both reach the check", () => {
  const nw = { ...FIXTURE_LAB_PROFILE, target_customer: { ...FIXTURE_LAB_PROFILE.target_customer, disqualifiers: { industries: ["Consumer retail"], company_types: [], titles: [], domains: [], keywords: [] } }, icp: { disqualifiers: ["Consumer retail"] } };
  const refs = atlasView(realCtx(nw, [{ id: "mem-crypto", value: "Crypto" }])).exclusion_refs.map((r) => `${r.value}:${r.source}:${r.memory_id}`);
  assert(refs.includes("Consumer retail:profile:null"), JSON.stringify(refs));
  assert(refs.includes("Crypto:memory:mem-crypto"), JSON.stringify(refs));
});

Deno.test("Kestrel with the real Fixture Lab Brain: the exclusion check lists the configured exclusions and is never 'not applicable'", () => {
  const a = assessQualification(signalBrief(KESTREL_ROW as CanonicalSignalRow), atlasView(realCtx(FIXTURE_LAB_PROFILE)));
  const ex = a.checks.find((c) => c.criterion === "Exclusions")!;
  assert(ex.target.includes("Consumer retail (profile)") && ex.target.includes("Cryptocurrency (profile)"), ex.target);
  assert(ex.status !== "not_applicable", `status ${ex.status}: ${ex.evidence}`);
  assert(a.verdict !== "ready_for_review", "a fixture is never qualified by this check");
});
