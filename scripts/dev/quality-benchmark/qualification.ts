// COMPANY QUALIFICATION, ONE RULE AT A TIME, OFFLINE. The real planner, run, evidence and eligibility
// engine decide each case; every provider answer is SYNTHETIC. It proves the rules and the order of
// purchases, never live accuracy.
//   deno run --node-modules-dir=none --no-lock --allow-env --allow-read --no-check scripts/dev/quality-benchmark/qualification.ts
import { compileLeadMission } from "../../../supabase/functions/_shared/leadMissionCompiler.ts";
import { planStrategy, specFromMission } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { runDiscoveryStrategy } from "../../../supabase/functions/_shared/leadPipeline/multiProvider.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { memoryCheckpointStore } from "../../../supabase/functions/_shared/leadPipeline/checkpoint.ts";
import { ExclusionIndex } from "../../../supabase/functions/_shared/leadPipeline/exclusions.ts";
import type { ActorInvoker } from "../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import { legacyWorkspaceExclusions } from "../../../supabase/functions/_shared/leadPipeline/workspaceExclusions.ts";
import { modelGrounder } from "../../../supabase/functions/_shared/leadPipeline/businessModelCheck.ts";
import { BLANK } from "./atlas.ts";
import { context } from "./industry.ts";

type Obj = Record<string, unknown>;
/** What the policy says, written before the engine was run. */
export type Expected = "eligible" | "pending" | "ineligible";
export interface Scenario {
  id: string; rule: "all" | "identity" | "industry" | "size" | "geography" | "exclusion" | "missing"; why: string; expect: Expected;
  /** Changes to a company that otherwise fits every rule. `null` = the provider returned no record / no page. */
  search?: Obj; record?: Obj | null; page?: string | null; servedFrom?: string;
}
const hq = (country: string, city: string, full: string) => ({ headquarter: true, city, country, parsed: { text: `${city}, ${full}`, countryFull: full } });
const branch = (country: string, city: string, full: string) => ({ ...hq(country, city, full), headquarter: false });
export const SCENARIOS: readonly Scenario[] = [
  { id: "fits", rule: "all", why: "US, 60 people, a maker by its record and its own website", expect: "eligible" },
  // identity
  { id: "other-company", rule: "identity", why: "the record that came back is for another company", expect: "pending", record: { id: "li-zzz", name: "Unrelated Holdings", universalName: "unrelated-holdings", linkedinUrl: "https://www.linkedin.com/company/unrelated-holdings", website: "https://unrelated.example" } },
  { id: "moved-site", rule: "identity", why: "its address now opens another company's site", expect: "pending", servedFrom: "https://elsewhere.example/" },
  // industry
  { id: "dealer", rule: "industry", why: "labelled a maker, but says it is a dealer", expect: "pending", page: "Case Dealer is an authorized dealer for leading manufacturers." },
  { id: "silent-site", rule: "industry", why: "its website does not say what it does", expect: "pending", page: "Quality. Service. Integrity. Contact us today." },
  { id: "software", rule: "industry", why: "a software record cannot support manufacturing", expect: "pending", search: { industries: [{ name: "Software Development" }] }, record: { industries: [{ name: "Software Development" }] } },
  // size
  { id: "too-big", rule: "size", why: "5,000 people", expect: "ineligible", search: { employeeCount: 5000, employeeCountRange: { start: 1001, end: 5000 } }, record: { employeeCount: 5000, employeeCountRange: { start: 1001, end: 5000 } } },
  { id: "too-small", rule: "size", why: "4 people", expect: "ineligible", search: { employeeCount: 4, employeeCountRange: { start: 1, end: 10 } }, record: { employeeCount: 4, employeeCountRange: { start: 1, end: 10 } } },
  { id: "no-size", rule: "missing", why: "no headcount anywhere", expect: "pending", search: { employeeCount: null, employeeCountRange: null }, record: { employeeCount: null, employeeCountRange: null } },
  // geography
  { id: "canada", rule: "geography", why: "headquartered in Canada", expect: "ineligible", search: { locations: [hq("CA", "Toronto", "Canada")] }, record: { locations: [hq("CA", "Toronto", "Canada")] } },
  { id: "us-branch", rule: "geography", why: "a US branch of a German company", expect: "ineligible", search: { locations: [hq("DE", "Munich", "Germany"), branch("US", "Austin", "United States")] }, record: { locations: [hq("DE", "Munich", "Germany"), branch("US", "Austin", "United States")] } },
  { id: "no-hq", rule: "missing", why: "no headquarters stated", expect: "pending", search: { locations: [] }, record: { locations: [] } },
  // exclusions
  { id: "staffing", rule: "exclusion", why: "its label names an excluded industry; a label holds a company for review and never rejects it (owner rule, 2026-12-24)", expect: "pending", search: { industries: [{ name: "Staffing and Recruiting" }] }, record: { industries: [{ name: "Staffing and Recruiting" }] }, page: "Case Staffing places machinists in factories." },
  // missing evidence
  { id: "no-record", rule: "missing", why: "the company record never came back", expect: "pending", record: null },
  { id: "no-page", rule: "missing", why: "the website could not be read", expect: "pending", page: null },
];

const us = { field: "geography", operator: "in", value: ["United States"], reason: "US" }, size = { field: "employee_count", operator: "between", value: { min: 11, max: 200 }, reason: "size" };
const industry = { field: "company_type", operator: "in", value: ["Manufacturing"], reason: "industry" };

/** `exclusions` are the Company Brain's own, merged exactly as lead-pipeline merges them. */
export function spec(count: number, roles: string[] = [], exclusions: string[] = ["Staffing"]) {
  const asked = compileLeadMission({ originalUserQuery: `Find ${count} ${roles.length ? `${roles.join(" and ")} contacts at ` : ""}US manufacturing companies with 11-200 employees`, requestedCount: count,
    proposal: { ...BLANK, company_types: ["Manufacturing"], geographies: ["United States"], employee_range: { min: 11, max: 200 }, hard_constraints: [us, size, industry], output_intent: roles.length ? "contacts" : "companies",
      decision_maker_roles: roles, requested_opportunity_count: count } as never }).final_mission;
  const { mission } = legacyWorkspaceExclusions(asked, { excluded_industries_explicit: exclusions } as never);
  return specFromMission(mission as never, { defaultCount: count });
}

/** A stand-in for the website model: it quotes only text on the page; the real validation re-checks every quote. */
export const reader = (seen: string[] = []) => modelGrounder(((req: { messages: { content: string }[] }) => {
  const page = (JSON.parse(req.messages[0].content).evidence as { evidence_id: string; evidence_type: string; source_text: string | null }[]).find((x) => x.evidence_type === "web_page" && x.source_text);
  const text = page?.source_text ?? "", value = /consumers|families/i.test(text) ? "consumer" : /finance teams|businesses/i.test(text) ? "b2b_software" : "unknown";
  seen.push(value);
  const excerpt = text.split(". ")[0], claims = value === "unknown" || !page ? [] : [{ claim: "business model", claim_type: "business_model", evidence_ids: [page.evidence_id], evidence_excerpts: [{ evidence_id: page.evidence_id, excerpt }] }];
  return Promise.resolve({ ok: true, json: { business_model: { value, confidence: 0.9, claims }, company_fit: "pass", agentory_use_case: "plausible", mission_signal_assessment: { strongest_signal: null, signal_strength: "none", evidence_ids: [], reason: "" },
    supporting_claims: [], conflicting_evidence_ids: [], missing_evidence: [], unknown_fields: [], confidence: 0.9, reason: "test" } });
}) as never, "offline");

const li = (s: string) => `https://www.linkedin.com/company/${s}`;
const title = (id: string) => `Case ${id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")}`;
export async function qualify(cases: readonly Scenario[], o: { count?: number; roles?: string[]; exclusions?: string[]; ground?: ReturnType<typeof reader>; leadocean?: unknown; twoSource?: boolean; reviewOnly?: boolean; maxApifyUsd?: number } = {}) {
  const calls: { actor: string; items: number }[] = [];
  const row = (s: Scenario) => ({ id: `li-${s.id}`, name: title(s.id), universalName: s.id, linkedinUrl: li(s.id), website: `https://${s.id}.example`, description: null, industries: [{ name: "Machinery Manufacturing" }],
    employeeCount: 60, employeeCountRange: { start: 51, end: 200 }, companyType: "Privately Held", locations: [hq("US", "Austin", "United States")] });
  const invoke: ActorInvoker = (actor, input) => {
    if (actor === "apify_linkedin_company_search") {
      const items = cases.slice(0, Number(input.maxItems)).map((s) => ({ ...row(s), ...s.search }));
      calls.push({ actor, items: items.length });
      return Promise.resolve({ items, runId: "search", chargedUsd: 0.001 + 0.002 * items.length });
    }
    if (actor === "apify_linkedin_company_details") {
      const items = (input.companies as string[]).map((u) => cases.find((s) => u.endsWith(`/${s.id}`))!).filter((s) => s && s.record !== null).map((s) => ({ ...row(s), ...s.record }));
      calls.push({ actor, items: items.length });
      return Promise.resolve({ items, runId: "record", chargedUsd: 0.00005 + 0.004 * items.length });
    }
    if (actor === "apify_website_content") {
      const items = (input.startUrls as { url: string }[]).map(({ url }) => {
        const u = new URL(url), s = cases.find((x) => u.host === `${x.id}.example`), text = s?.page === undefined && s ? `${title(s.id)} is a manufacturer of machine parts in Texas.` : s?.page ?? "";
        const ok = u.pathname === "/" && !!text;
        return { url, text: ok ? text : "", crawl: { loadedUrl: ok && s?.servedFrom ? s.servedFrom : url, httpStatusCode: ok ? 200 : 404 } };
      });
      calls.push({ actor, items: items.length });
      return Promise.resolve({ items, runId: "pages", chargedUsd: 0.005 });
    }
    return Promise.reject(new Error(`unexpected purchase: ${actor}`));
  };
  const s = spec(o.count ?? cases.length, o.roles, o.exclusions), plan = planStrategy(s, { ...context({ twoSource: o.twoSource ?? true, reviewOnly: o.reviewOnly, leadocean: !!o.leadocean, maxApifyUsd: o.maxApifyUsd }), businessModelGrounding: !!o.ground });
  if (plan.status !== "ready") return { plan, run: null, calls, verdicts: {} as Record<string, Expected>, gaps: {} as Record<string, string[]> };
  const now = () => new Date("2026-12-26T12:00:00Z");
  const run = await runDiscoveryStrategy({ workspaceId: "22222222-2222-4222-8222-222222222222", walkId: "qualification", spec: s, plan,
    approval: { planHash: plan.planHash, leadoceanRecords: plan.estimate.leadoceanRecords, apifyUsd: plan.estimate.apifyUsd, approvedBy: "offline", approvedAt: now().toISOString() },
    leadocean: (o.leadocean ?? null) as never, apify: invoke, groundBusinessModel: o.ground ?? null, connections: o.leadocean ? [{ provider: "leadocean", connected: true, enabled: true, commercialTermsConfirmed: true, remainingCredits: 1000, recentFailures: 0 }] : [],
    ledger: memoryLedger(), checkpoints: memoryCheckpointStore(), existing: new ExclusionIndex([], now), now } as never);
  const verdicts: Record<string, Expected> = {}, gaps: Record<string, string[]> = {};
  for (const l of [...run.queue, ...run.review, ...run.excluded]) {
    const id = cases.find((x) => l.company.linkedinUrl?.endsWith(`/${x.id}`))?.id ?? String(l.company.name);
    verdicts[id] = l.statuses.qualification as Expected; gaps[id] = (l.qualification?.checks ?? []).filter((c) => c.result !== "pass").map((c) => `${c.dimension}: ${c.reason}`);
  }
  return { plan, run, calls, verdicts, gaps };
}
if (import.meta.main) {
  const r = await qualify(SCENARIOS);
  console.log(r.plan.status, r.plan.blockedReason ?? "", r.plan.estimate, r.calls);
  console.table(SCENARIOS.map((s) => ({ id: s.id, rule: s.rule, expected: s.expect, got: r.verdicts[s.id] ?? "not saved", ok: r.verdicts[s.id] === s.expect, gaps: (r.gaps[s.id] ?? []).join(" | ").slice(0, 150) })));
}
