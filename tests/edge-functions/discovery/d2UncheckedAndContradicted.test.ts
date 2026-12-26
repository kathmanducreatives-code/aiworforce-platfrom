// SHARED_CONTRACT.md section 4: a required rule nobody checked is PENDING, never "eligible"; a
// contradicted or retracted signal is never a buying trigger. Offline, through the real bridge.
import { assert, assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessmentInputFromDiscovery, type BridgeInput, type HandoffSignal, type SavedDiscoveryRow } from "../../../supabase/functions/_shared/commercial/discoveryBridge.ts";
import { assessCompany } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { resolveStrengths, type CriterionInput, uncheckedMandatory } from "../../../supabase/functions/_shared/commercial/criteriaStrength.ts";

import { handleVerifyRequest } from "../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { planReq, runReq, world } from "../../fixtures/verifyWorld.ts";

const WS = "aaaaaaaa-0000-4000-8000-00000000000a", NOW = new Date("2026-12-26T12:00:00Z");
const BRAIN = { target_customer: { strength: {
  geography: { level: "mandatory", basis: "user_declared", restriction_basis: "legal" },
  company_size: { level: "mandatory", basis: "user_declared" },
  industry: { level: "mandatory", basis: "ai_draft" }, // not a person's rule: never added
} } };
const GEO: CriterionInput = { id: "geo", kind: "hard", dimension: "geography", label: "United States", source: "company_brain_policy" };
const EXC: CriterionInput = { id: "exc", kind: "hard", dimension: "exclusion", label: "Staffing", source: "company_brain_policy" };
const check = (id: string, dimension: string, result: "pass" | "fail" | "unknown") => ({ criterion_id: id, dimension, result, reason: "r", actor: "apify_linkedin_company_details", evidence: [{ evidence_id: `e:${id}`, actor: "apify_linkedin_company_details", url: "https://acme.example", observed_at: "2026-12-20T00:00:00Z" }] });
const row = (checks: unknown[]): SavedDiscoveryRow => ({
  account: { workspace_id: WS, name: "Acme", domain: "acme.example" },
  lead_candidate: { workspace_id: WS, status: "new", raw: { agentory_pipeline: { qualification: { checks } } } },
});
const run = (checks: unknown[], criteria: CriterionInput[], over: Partial<BridgeInput> = {}) => {
  const out = assessmentInputFromDiscovery({ account_id: "acc", row: row(checks), criteria: resolveStrengths(criteria, BRAIN), signal: null, buyer_personas: [], now: NOW, ...over });
  return { ...out, a: assessCompany(out.input) };
};
const pending = (a: ReturnType<typeof assessCompany>) => a.eligibility.pending_on.map((p) => p.criterion_id);

Deno.test("a mandatory rule with no check is pending", () => {
  const { a } = run([], [GEO]);
  assertEquals([a.eligibility.status, pending(a)], ["pending", ["geo"]]);
  assertEquals(run([check("geo", "geography", "pass")], [GEO]).a.eligibility.status, "eligible");
});

Deno.test("nothing checked at all is pending, and says so", () => {
  const { a } = run([], []);
  assertEquals([a.eligibility.status, pending(a)], ["pending", ["eligibility:unchecked"]]);
  assertMatch(a.eligibility.pending_on[0].reason, /no required rule has been checked/);
});

Deno.test("with the Brain given, a person's mandatory rule missing from the criteria is added as pending; an AI draft is not", () => {
  const checks = [check("geo", "geography", "pass")];
  assertEquals(run(checks, [GEO]).a.eligibility.status, "eligible"); // callers that pass no Brain are unchanged
  const { a, notes } = run(checks, [GEO], { profile: BRAIN });
  assertEquals([a.eligibility.status, pending(a)], ["pending", ["brain:unchecked:company_size"]]);
  assert(notes.some((n) => n.includes("required but never checked: company size")), notes.join("; "));
  // A headquarters rule answers geography, so it is not asked for twice.
  assertEquals(uncheckedMandatory(resolveStrengths([{ ...GEO, dimension: "headquarters", source: "user_explicit" }], BRAIN), BRAIN).map((c) => c.dimension), ["company_size"]);
});

Deno.test("an exclusion nobody has ruled out keeps the company pending; ruled out does not", () => {
  const geo = check("geo", "geography", "pass");
  const unknown = run([geo, check("exc", "exclusion", "unknown")], [GEO, EXC]).a;
  assertEquals([unknown.eligibility.status, pending(unknown)], ["pending", ["exc"]]);
});

Deno.test("a contradicted or retracted signal is no trigger and no evidence; a confirmed one still is; an uncertain one stays unverified", () => {
  const trigger = (level: string, lifecycle_status: string | null = null) => {
    const signal: HandoffSignal = { id: "sig", workspace_id: WS, signal_type: "expansion", source_url: "https://news.example/a", occurred_at: "2026-12-20T00:00:00Z", occurred_at_basis: "source_metadata", lifecycle_status,
      normalized_value: { lisa: { verification: { level }, title: "Acme expands", category: "expansion", assessment: { prospect_status: "prospect" } } } };
    return run([check("geo", "geography", "pass")], [GEO], { signal });
  };
  assertEquals(trigger("single_source").a.buying_trigger.signals.length, 1);
  const unsure = trigger("unverified");
  assertEquals([unsure.a.buying_trigger.status, unsure.a.buying_trigger.signals.length], ["unverified", 1]);
  for (const t of [trigger("contradicted"), trigger("retracted"), trigger("single_source", "contradicted"), trigger("single_source", "retracted")]) {
    assertEquals([t.a.buying_trigger.status, t.a.buying_trigger.signals.length, t.input.signals.length], ["none", 0, 0]);
    assert(!JSON.stringify(t.input.evidence).includes("news.example"), "the disputed source is not kept as evidence");
    assert(t.notes.some((n) => n.includes("it is not a buying trigger")));
  }
  // assessCompany refuses them too, for callers that skip the bridge.
  const { input } = trigger("single_source");
  assertEquals(assessCompany({ ...input, signals: input.signals.map((x) => ({ ...x, verification: "contradicted" })) }).buying_trigger.status, "none");
});

Deno.test("the stored field contract is unchanged: a real verification writes the names and values ORION reads", async () => {
  const w = world();
  const plan = await handleVerifyRequest(planReq({ lead_ids: [w.rows[0].leadId] }), w.d);
  const run = await handleVerifyRequest(runReq(plan), w.d);
  assertEquals(run.status, 200);
  const p = (w.rows[0].leadRaw as { agentory_pipeline: { company_verification: { checks: { result: string }[] } } }).agentory_pipeline;
  const checks = p.company_verification.checks;
  assert(checks.length > 0);
  for (const c of checks) {
    for (const k of ["criterion_id", "dimension", "result", "evidence", "reason"]) assert(k in c, `${k} missing: ${JSON.stringify(c)}`);
    assert(["pass", "fail", "unknown"].includes(c.result));
  }
  const src = await Deno.readTextFile(new URL("../../../supabase/functions/_shared/leadPipeline/projection.ts", import.meta.url));
  assert(src.includes("fit_score: l.rank.score"), "the outreach order is still stored in fit_score");
});
