/* eslint-disable */
import { foldMemoryIntoProfile } from "../../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { contentBrainFrom, renderContentBrain } from "../../../../supabase/functions/_shared/contentBrainContext.ts";
import { mirrorLegacyIcp } from "../../../../supabase/functions/_shared/companyBrainMirror.ts";
import { normalizeCompanyBrain } from "../../../../supabase/functions/_shared/normalizeCompanyBrain.ts";
// deno-lint-ignore-file no-explicit-any
const v2: any = { schema_version: 2, company: { name: "Northgate Synthetic", description: "Shift handover software" },
  target_customer: { industries: ["Manufacturing"], geography: ["Ohio", "Indiana"], company_size: { min: 50, max: 500, label: "50-500" }, disqualifiers: { industries: ["Staffing"], company_types: ["Sole traders"], domains: [], keywords: [], titles: [] } },
  buyer_personas: ["Plant Manager"], pain_points: ["Missed handovers"], competitors: ["ShiftCo"], content_angles: ["Handover is safety"], positioning: { promise: "No lost shifts" }, brand_voice: { tone: "plain" } };
v2.icp = mirrorLegacyIcp({}, normalizeCompanyBrain(v2), v2.target_customer);
const mem = (fact_key: string, value: unknown) => ({ id: fact_key, kind: "preference", category: "icp", lifecycle_status: "active", persistence: "persistent", approval_status: "approved", verification_status: "user_confirmed", observed_at: new Date(Date.now()-1000).toISOString(), review_at: null, redacted_at: null, scope_ref: null, fact_key, value_type: "text_list", value, scope: "workspace", status: "active", state: "active", version: 1, source_type: "user_stated", confidence: "high", updated_at: new Date(Date.now() - 1000).toISOString(), created_at: new Date(Date.now() - 1000).toISOString(), effective_at: null, expires_at: null, stale_at: null, disputed_at: null });
Deno.test("saved profile", () => {
  const f = foldMemoryIntoProfile(v2, [], () => 0, new Date()); const b = contentBrainFrom(f.effective);
  console.log("SAVED who:", b.who_we_sell_to, "| pains:", b.customer_pains, "| topics:", b.topics);
  const t = renderContentBrain(f.effective, { onboardingCompleted: true });
  console.log("SAVED angle rendered:", t.includes("Handover is safety"), "| Indiana:", t.includes("Indiana"), "| Staffing excl:", t.includes("Staffing"), "| Sole traders:", t.includes("Sole traders"));
});
Deno.test("approved ICP memory", () => {
  const f = foldMemoryIntoProfile(v2, [mem("icp.industries", ["Logistics"]), mem("icp.geography", ["Texas"])] as any, () => 0, new Date());
  console.log("MEM applied:", f.applied.length, "target_customer:", JSON.stringify((f.effective as any).target_customer.industries), "LYRA who:", contentBrainFrom(f.effective).who_we_sell_to);
});
