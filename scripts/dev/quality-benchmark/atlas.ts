// ATLAS half of the benchmark. Routing is the real planner; totals are the recorded offline scenarios.
// SIMULATED provider answers: these numbers prove the rules, never a live provider's accuracy.
import { compileLeadMission } from "../../../supabase/functions/_shared/leadMissionCompiler.ts";
import { planStrategy, specFromMission, type StrategyContext } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";

export const BLANK = { requested_opportunity_count: null, requested_contact_ready_count: null, company_types: [], geographies: [], employee_range: { min: null, max: null }, decision_maker_roles: [], hard_constraints: [],
  soft_preferences: [], preferred_signals: [], adjacent_signals: [], excluded_signals: [], allowed_broadening: { role_families: [], company_types: [], geographies: [], employee_range: { min: null, max: null } },
  disallowed_broadening: [], required_evidence: [], required_capabilities: [], preferred_source_strategy: [], evaluation_instructions: "", founder_unlock_recommended: false, confidence: 0.85, unknowns: [],
  known_companies: [], signal_recency_days: null, required_signal_terms: [], no_broadening_requested: false, geography_is_hard: true, prohibitions: [], output_intent: null, strategies: [] };
const us = { field: "geography", operator: "in", value: ["United States"], reason: "US" }, size = { field: "employee_count", operator: "between", value: { min: 10, max: 200 }, reason: "size" };
const base = { company_types: ["Manufacturing"], geographies: ["United States"], employee_range: { min: 10, max: 200 }, hard_constraints: [us, size] };
const REQUESTS: Array<[string, string, Record<string, unknown>]> = [
  ["companies", "Find 10 US manufacturing companies with 10-200 employees", { ...base, output_intent: "companies" }],
  ["founders", "Find founders at US manufacturing companies with 10-200 employees", { ...base, output_intent: "contacts", decision_maker_roles: ["Founder"] }],
  ["hiring companies", "Find US manufacturers with 10-200 employees hiring Operations Managers", { ...base, output_intent: "companies", preferred_signals: ["hiring"], required_signal_terms: ["Operations Manager"],
    hard_constraints: [us, size, { field: "signal", operator: "in", value: ["hiring"], reason: "hiring" }] }],
  ["hiring + decision makers", "Find Operations Directors at US manufacturers hiring Operations Managers", { ...base, output_intent: "contacts", decision_maker_roles: ["Operations Director"], preferred_signals: ["hiring"],
    required_signal_terms: ["Operations Manager"], hard_constraints: [us] }],
];
export function routing() {
  const out = [];
  for (const companySearch of [false, true]) for (const allowReviewOnly of [false, true]) for (const [name, query, p] of REQUESTS) {
    const mission = compileLeadMission({ originalUserQuery: query, requestedCount: 10, proposal: { ...BLANK, ...p, requested_opportunity_count: 10 } as never }).final_mission;
    const ctx = { providers: { leadocean: { enabled: true, connected: true, authorized: true, remaining: 900 }, apify: { enabled: true, connected: true, authorized: true } },
      budget: { maxLeadoceanRecords: 50, maxApifyUsd: 0.25 }, companySearch, ...(allowReviewOnly ? { user: { allowReviewOnly } } : {}) } as StrategyContext;
    const plan = planStrategy(specFromMission(mission as never, { defaultCount: 10 }), ctx);
    const roles = plan.steps.map((s) => s.role), buys = roles.findIndex((r) => r === "discover_people" || r === "people_at_companies"), checks = roles.indexOf("verify_company");
    out.push({ request: name, companySearch, reviewOnly: allowReviewOnly, status: plan.status, strategy: plan.strategy, steps: plan.steps.map((s) => s.capability), usd: plan.estimate.apifyUsd,
      records: plan.estimate.leadoceanRecords, contactsBeforeCheck: buys >= 0 && (checks < 0 || buys < checks), question: plan.questions[0] ?? null });
  }
  return out;
}
/** The exact company search the planner would sign for one industry, with company search ON (it is off on TEST). */
export function companySearchPlan(industry: string, count = 10, maxApifyUsd = 0.25, min = 10) {
  const band = { ...size, value: { min, max: 200 } };
  const mission = compileLeadMission({ originalUserQuery: `Find ${count} US ${industry} companies with ${min}-200 employees`, requestedCount: count,
    proposal: { ...BLANK, ...base, company_types: [industry], employee_range: { min, max: 200 }, hard_constraints: [us, band], output_intent: "companies", requested_opportunity_count: count } as never }).final_mission;
  return planStrategy(specFromMission(mission as never, { defaultCount: count }), { providers: { leadocean: { enabled: true, connected: true, authorized: true, remaining: 900 }, apify: { enabled: true, connected: true, authorized: true } },
    budget: { maxLeadoceanRecords: 50, maxApifyUsd }, companySearch: true, user: { allowReviewOnly: true } } as unknown as StrategyContext);
}
export async function simulated() {
  const d = JSON.parse(await Deno.readTextFile(new URL("../../../docs/benchmarks/discovery-baseline/baseline.json", import.meta.url)));
  const rs = d.summary as Array<Record<string, number>>;
  const sum = (k: string) => rs.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const usd = sum("apifyUsdUpperBound"), qualified = sum("qualified"), candidates = sum("candidates");
  return { scenarios: rs.length, candidates, uniqueCompanies: sum("uniqueCompanies"), qualified, review: sum("review"), rejected: sum("rejected"), falseQualified: sum("falseQualified"),
    apifyUsd: Math.round(usd * 1e5) / 1e5, usdPerQualified: qualified ? Math.round(usd / qualified * 1e5) / 1e5 : null };
}
/** Brain TEST, read-only, 2026-12-26: leads and the provider ledger. */
export const HOSTED_ATLAS = { leads: 10, qualified: 0, pendingEligibility: 10, withContact: 10, withEmail: 0, withWebsite: 9, linkedToAccount: 10, duplicates: 0,
  leadoceanRecordsSettled: 12, apifyRefusedAttempts: 1, apifyUncertainUsd: 0.00805, liveQualifiedCompanies: 0 };
