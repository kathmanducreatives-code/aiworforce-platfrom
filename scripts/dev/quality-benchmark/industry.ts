// TWO-SOURCE INDUSTRY, END TO END, OFFLINE. The real planner, run, evidence and eligibility engine; every
// provider answer is SYNTHETIC. It proves the rule and the order of purchases, never live accuracy.
//   deno run --node-modules-dir=none --no-lock --allow-env --allow-read --no-check scripts/dev/quality-benchmark/industry.ts
import { compileLeadMission } from "../../../supabase/functions/_shared/leadMissionCompiler.ts";
import { type DiscoverySpec, planStrategy, specFromMission, type StrategyContext } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { runDiscoveryStrategy } from "../../../supabase/functions/_shared/leadPipeline/multiProvider.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { memoryCheckpointStore } from "../../../supabase/functions/_shared/leadPipeline/checkpoint.ts";
import { ExclusionIndex } from "../../../supabase/functions/_shared/leadPipeline/exclusions.ts";
import type { ActorInvoker } from "../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import { BLANK } from "./atlas.ts";

export const SECTORS = ["Manufacturing", "Distribution", "Field Services", "Contracting"] as const;
export type SectorName = typeof SECTORS[number];
/** `fits`: does the company truly do this work, in the US, with 11–200 people? Written with the scenario. */
export interface Case { slug: string; name: string; label: string; page: string | null; fits: boolean; note: string; hq?: "US" | "CA"; servedFrom?: string }
const c = (slug: string, name: string, label: string, fits: boolean, note: string, page: string | null, x: Partial<Case> = {}): Case => ({ slug, name, label, page, fits, note, ...x });
export const CASES: Readonly<Record<SectorName, Case[]>> = {
  "Manufacturing": [
    c("oakridge", "Oakridge Fasteners", "Machinery Manufacturing", true, "says it itself", "Oakridge Fasteners\nOakridge Fasteners is a family-owned manufacturer of cold-formed fasteners in Ohio.\nRequest a quote"),
    c("harlan", "Harlan Plastics Inc.", "Plastics Manufacturing", true, "'we manufacture'", "Welcome to Harlan Plastics.\nWe design and manufacture injection-molded parts for medical and industrial customers."),
    c("vesta", "Vesta Sheet Metal", "Fabricated Metal Products", true, "own plant", "Vesta Sheet Metal\nAll work is done in our 60,000 square foot fabrication facility in Tulsa.\nOur fabrication facility runs two shifts."),
    c("brightmoss", "Brightmoss Chevrolet", "Motor Vehicle Manufacturing", false, "a car dealer labelled as a maker", "Brightmoss Chevrolet is proud to offer new and pre-owned Chevrolet vehicles for sale or lease."),
    c("dunmore", "Dunmore Equipment", "Machinery Manufacturing", false, "an authorised dealer", "Dunmore Equipment is an authorized dealer for leading manufacturers of excavators.\nWe serve manufacturers across Texas."),
    c("replink", "Replink Sales", "Industrial Machinery Manufacturing", false, "a manufacturers' representative", "Replink Sales is a manufacturers' representative covering the Midwest."),
    c("quietco", "Quietco Industries", "Machinery Manufacturing", true, "a true maker whose site does not say so", "Quietco Industries\nQuality. Service. Integrity.\nContact us today."),
    c("nosite", "Pinecrest Castings", "Primary Metal Manufacturing", true, "its site cannot be read", null),
    c("mapleform", "Mapleform Tooling", "Machinery Manufacturing", false, "a maker outside the US", "Mapleform Tooling is a manufacturer of dies and moulds.", { hq: "CA" }),
    c("moved", "Stonegate Valves", "Machinery Manufacturing", false, "the address now shows another company", "Bluewater Hosting is a manufacturer of nothing. We manufacture websites for everyone."),
  ],
  "Distribution": [
    c("tristate", "Tristate Bearings", "Wholesale Machinery", true, "says it itself", "Tristate Bearings is a leading distributor of bearings and power transmission products."),
    c("summitpipe", "Summit Pipe Supply", "Wholesale Building Materials", true, "'we distribute'", "At Summit Pipe Supply we distribute pipe, valves and fittings from six branches."),
    c("roofcouncil", "Cool Tile Council", "Wholesale Building Materials", false, "a non-profit council", "The Cool Tile Council is a nonprofit organization that develops rating methods."),
    c("foodlink", "Foodlink Exchange", "Wholesale", false, "an online marketplace", "Foodlink Exchange is a B2B marketplace for wholesale food buyers."),
    c("claybrick", "Clayton Brick", "Glass, Ceramics and Concrete Manufacturing", false, "a maker, not a distributor", "Clayton Brick is a manufacturer of brick. Our products are sold through distributors."),
  ],
  "Field Services": [
    c("northair", "Northair Mechanical", "Building Equipment Contractors", true, "installs and services", "Northair Mechanical\nWe install, service and repair commercial HVAC equipment across Michigan."),
    c("liftcare", "Liftcare Services", "Commercial and Industrial Machinery Maintenance", true, "on-site service", "Liftcare Services provides on-site preventive maintenance services for forklifts and docks."),
    c("fieldly", "Fieldly Software", "Facilities Services", false, "software for field teams", "Fieldly is field service management software. We help technicians."),
    c("cleanco", "Sparkle Offices", "Facilities Services", false, "office cleaning", "Sparkle Offices is a leading provider of commercial cleaning for offices."),
  ],
  "Contracting": [
    c("ironpeak", "Ironpeak Builders", "Construction", true, "a general contractor", "Ironpeak Builders is a commercial general contractor serving Colorado."),
    c("deltasite", "Delta Sitework LLC", "Specialty Trade Contractors", true, "provides the work", "Delta Sitework provides excavation and concrete construction services for commercial projects."),
    c("masonassoc", "Mason Builders Association", "Construction", false, "a trade association", "The Mason Builders Association is the national trade association representing mason contractors."),
    c("rentall", "Rentall Equipment", "Construction", false, "equipment rental", "Rentall Equipment provides equipment and tool rentals for contractors."),
    c("bidapp", "Bidwell App", "Construction", false, "software for contractors", "Bidwell is software for commercial contractors."),
  ],
};

const NOW = () => new Date("2026-12-26T12:00:00Z");
const WS = "22222222-2222-4222-8222-222222222222";
const us = { field: "geography", operator: "in", value: ["United States"], reason: "US" }, size = { field: "employee_count", operator: "between", value: { min: 11, max: 200 }, reason: "size" };

export function sectorSpec(sector: string, o: { count?: number; roles?: string[] } = {}): DiscoverySpec {
  const people = !!o.roles?.length;
  const industry = { field: "company_type", operator: "in", value: [sector], reason: "industry" };
  const mission = compileLeadMission({ originalUserQuery: `Find ${o.count ?? 5} ${people ? `${o.roles!.join(" and ")} contacts at ` : ""}US ${sector} companies with 11-200 employees`, requestedCount: o.count ?? 5,
    proposal: { ...BLANK, company_types: [sector], geographies: ["United States"], employee_range: { min: 11, max: 200 }, hard_constraints: [us, size, industry], output_intent: people ? "contacts" : "companies",
      decision_maker_roles: o.roles ?? [], requested_opportunity_count: o.count ?? 5 } as never }).final_mission;
  return specFromMission(mission as never, { defaultCount: o.count ?? 5 });
}
export const context = (o: { twoSource: boolean; companySearch?: boolean; reviewOnly?: boolean; maxApifyUsd?: number; leadocean?: boolean }): StrategyContext => ({
  providers: { leadocean: { enabled: !!o.leadocean, connected: !!o.leadocean, authorized: true, remaining: 900 }, apify: { enabled: true, connected: true, authorized: true } },
  budget: { maxLeadoceanRecords: 50, maxApifyUsd: o.maxApifyUsd ?? 0.25 }, companySearch: o.companySearch ?? true, twoSourceIndustry: o.twoSource, ...(o.reviewOnly ? { user: { allowReviewOnly: true } } : {}) } as unknown as StrategyContext);

const li = (s: string) => `https://www.linkedin.com/company/${s}`;
export function provider(cases: readonly Case[], opts: { searchHasWebsite?: boolean } = {}) {
  const calls: { actor: string; input: Record<string, unknown> }[] = [];
  const by = new Map(cases.map((x) => [x.slug, x]));
  const row = (x: Case, full: boolean) => ({ id: `li-${x.slug}`, name: x.name, universalName: x.slug, linkedinUrl: li(x.slug), ...(full || opts.searchHasWebsite !== false ? { website: `https://${x.slug}.example` } : {}), description: null,
    industries: [{ name: x.label }], employeeCount: 60, employeeCountRange: { start: 51, end: 200 }, companyType: "Privately Held",
    locations: [{ headquarter: true, city: x.hq === "CA" ? "Toronto" : "Austin", country: x.hq ?? "US", parsed: { text: x.hq === "CA" ? "Toronto, Canada" : "Austin, United States", countryFull: x.hq === "CA" ? "Canada" : "United States" } }] });
  const invoke: ActorInvoker = (actor, input) => {
    calls.push({ actor, input });
    if (actor === "apify_linkedin_company_search") { const xs = cases.slice(0, Number(input.maxItems)); return Promise.resolve({ items: xs.map((x) => row(x, false)), runId: "run-search", chargedUsd: 0.001 + 0.002 * xs.length }); }
    if (actor === "apify_linkedin_company_details") { const xs = (input.companies as string[]).map((u) => by.get(/company\/([^/]+)/.exec(u)![1])!).filter(Boolean); return Promise.resolve({ items: xs.map((x) => row(x, true)), runId: "run-record", chargedUsd: 0.00005 + 0.004 * xs.length }); }
    if (actor === "apify_website_content") {
      const items = (input.startUrls as { url: string }[]).map(({ url }) => { const u = new URL(url), x = by.get(u.host.split(".")[0]); const ok = u.pathname === "/" && !!x?.page;
        return { url, text: ok ? x!.page! : "", crawl: { loadedUrl: ok && x!.servedFrom ? x!.servedFrom : url, httpStatusCode: ok ? 200 : 404 } }; });
      return Promise.resolve({ items, runId: "run-pages", chargedUsd: 0.005 });
    }
    return Promise.reject(new Error(`unexpected purchase: ${actor}`));
  };
  return { invoke, calls };
}

export async function runSector(sector: SectorName, o: { twoSource: boolean; reviewOnly?: boolean; roles?: string[]; searchHasWebsite?: boolean; leadocean?: unknown; cases?: Case[] }) {
  const cases = o.cases ?? CASES[sector];
  const spec = sectorSpec(sector, { count: 5, roles: o.roles });
  const plan = planStrategy(spec, context({ twoSource: o.twoSource, reviewOnly: o.reviewOnly, leadocean: !!o.leadocean }));
  const p = provider(cases, { searchHasWebsite: o.searchHasWebsite });
  if (plan.status !== "ready") return { plan, run: null, calls: p.calls, leads: [] };
  const run = await runDiscoveryStrategy({ workspaceId: WS, walkId: `ind-${sector.replace(/\W/g, "")}`, spec, plan, approval: { planHash: plan.planHash, leadoceanRecords: plan.estimate.leadoceanRecords, apifyUsd: plan.estimate.apifyUsd, approvedBy: "offline", approvedAt: NOW().toISOString() },
    leadocean: (o.leadocean ?? null) as never, apify: p.invoke, connections: o.leadocean ? [{ provider: "leadocean", connected: true, enabled: true, commercialTermsConfirmed: true, remainingCredits: 1000, recentFailures: 0 }] : [], ledger: memoryLedger(), checkpoints: memoryCheckpointStore(), existing: new ExclusionIndex([], NOW), now: NOW });
  const leads = [...run.queue, ...run.review, ...run.excluded].map((l) => ({ name: l.company.name, verdict: l.statuses.qualification, industry: l.industryCheck ?? null, person: l.person, case: cases.find((x) => l.company.linkedinUrl?.endsWith(`/${x.slug}`))! }));
  return { plan, run, calls: p.calls, leads };
}

/** Totals over every sector: how many fitting companies qualified, and whether any unfitting one did. */
export async function evaluate(twoSource: boolean) {
  const out = [];
  for (const s of SECTORS) {
    // Without the rule a strict request is blocked, so its best case is the review-only run the user must accept.
    const r = await runSector(s, { twoSource, reviewOnly: !twoSource });
    const v = (f: (x: typeof r.leads[number]) => boolean) => r.leads.filter(f).length;
    out.push({ sector: s, companies: r.leads.length, fitting: v((x) => x.case.fits), qualified: v((x) => x.verdict === "eligible"), wronglyQualified: v((x) => x.verdict === "eligible" && !x.case.fits),
      pending: v((x) => x.verdict === "pending"), rejected: v((x) => x.verdict === "ineligible"), fittingRejected: v((x) => x.verdict === "ineligible" && x.case.fits),
      worstUsd: r.plan.estimate.apifyUsd, spentUsd: r.run?.spend.apifyUsd ?? 0 });
  }
  return out;
}
if (import.meta.main) for (const on of [false, true]) { console.log(on ? "two-source rule ON" : "today (rule off, review-only)"); console.table(await evaluate(on)); }
