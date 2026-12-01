// The Brain's size is the Brain's, never "inferred": a range the model filled (often copied from the
// Brain it was shown) does not outrank the Brain (Brain TEST, 2026-12-01).
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mergeCompanyBrainIntoMission } from "../../../supabase/functions/_shared/leadMission.ts";
const m = (q: string, range: unknown, prov: Record<string, string> = {}) => ({ version: 1, original_user_query: q, requested_count: 5, target_entity: "company",
  company_profile: { business_models: [], verticals: [], stages: [], locations: [], known_companies: [], ...(range ? { employee_range: range } : {}) },
  decision_makers: { roles: [] }, required_signals: [], hard_constraints: [], soft_preferences: [], field_provenance: prov } as never);
const brain = { employee_min: 10, employee_max: 200, employee_policy: true };
Deno.test("model-copied Brain range → attributed to the Brain policy", () => {
  const r = mergeCompanyBrainIntoMission(m("Find 5 companies we should sell to.", { min: 10, max: 200 }), brain);
  assertEquals([r.mission.company_profile.employee_range, r.mission.field_provenance["company_profile.employee_range"]], [{ min: 10, max: 200 }, "company_brain_policy"]);
});
Deno.test("user's own numbers missed by the deterministic pass stay the user's", () => {
  const r = mergeCompanyBrainIntoMission(m("Find 5 firms with under 50 people.", { max: 50 }), brain);
  assertEquals(r.mission.company_profile.employee_range, { min: 10, max: 50 });
});
Deno.test("explicit user range is kept and only tightened", () => {
  const r = mergeCompanyBrainIntoMission(m("Find 5 companies with 20-500 employees.", { min: 20, max: 500 }, { "company_profile.employee_range": "explicit_user_request" }), brain);
  assertEquals([r.mission.company_profile.employee_range, r.mission.field_provenance["company_profile.employee_range"]], [{ min: 20, max: 200 }, "explicit_user_request"]);
});
