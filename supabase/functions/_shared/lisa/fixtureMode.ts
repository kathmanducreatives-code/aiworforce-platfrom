// LISA · FIXTURE MODE and PLAN EXECUTION (Signals recovery).
//
// FIXTURE MODE exists so a test project (Brain TEST) can exercise the WHOLE pipeline — plan →
// collect → extract → verify → qualify → store → page / ORION / ATLAS handoff — with NO paid
// provider. It is allowed only when BOTH LISA_FIXTURE_MODE=true AND the workspace is listed in
// LISA_FIXTURE_WORKSPACES, so it can never be pointed at a workspace by accident. Its sources are
// synthetic: company names say "Fixture", every host is under `.example.test`, and the stored
// provider is "fixture". The UI labels such rows "Test fixture — not market evidence".
//
// selectLisaSource decides, before anything runs, which source a request may use — and refuses
// (provider_not_configured) instead of running a scan that cannot collect anything and would
// otherwise read as an empty success.
import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { firecrawlSource, LISA_SEARCH_KEY, lisaProviderAuthorized } from "./providers.ts";
import { fixtureSource } from "./providers.ts";
import { planQueries } from "./collectors.ts";
import { storedResearch } from "./researchPlan.ts";
import { collectContext } from "./pipeline.ts";
import { canonicalDomain } from "../brainMemoryModel.ts";
import { LISA_CATEGORIES, type LisaCategory, type SearchResult, type SearchSource, type WatchSubject } from "./types.ts";

export const FIXTURE_PROVIDER = "fixture";

export type SourceChoice =
  | { ok: true; mode: "provider" | "fixture"; source: (watch: WatchSubject, brain: SharedBrainContext | null, now: Date) => SearchSource }
  | { ok: false; reason: "provider_not_configured"; detail: string };

export function fixtureModeAllowed(env: (k: string) => string | undefined, workspaceId: string): boolean {
  if (env("LISA_FIXTURE_MODE") !== "true") return false;
  const list = String(env("LISA_FIXTURE_WORKSPACES") ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return list.includes(workspaceId.toLowerCase());
}

/**
 * What a monitoring PLAN may say about LISA for THIS workspace, using the same rules lisa-monitor applies at
 * run time: fixture mode only for a listed fixture workspace; a live provider only with LISA's own key AND
 * this workspace in LISA_PROVIDER_WORKSPACES. (The project-wide LISA_FIXTURE_MODE flag and the shared
 * FIRECRAWL_API_KEY used to decide this, so a real workspace's plan was labelled "fixture mode, 0 credits".)
 */
export function lisaPlanReadiness(env: (k: string) => string | undefined, workspaceId: string): { lisa: boolean; fixture_mode: boolean; source_reading: boolean } {
  if (env("LISA_V2_ENABLED") !== "true") return { lisa: false, fixture_mode: false, source_reading: false };
  if (fixtureModeAllowed(env, workspaceId)) return { lisa: true, fixture_mode: true, source_reading: false };
  const key = env(LISA_SEARCH_KEY);
  const authorized = lisaProviderAuthorized({ LISA_PROVIDER_WORKSPACES: env("LISA_PROVIDER_WORKSPACES"), LISA_FIXTURE_WORKSPACES: env("LISA_FIXTURE_WORKSPACES") }, workspaceId).ok;
  const lisa = !!(key && key.trim()) && authorized;
  // V2.2: original-source reading is a separate switch (off unless explicitly enabled).
  return { lisa, fixture_mode: false, source_reading: lisa && sourceReadingEnabled(env) };
}

/**
 * How pages are read once reading is ON (2026-12-26). `LISA_SOURCE_READING_MODE`:
 *   unset / "model"  every page goes to the fact model (V2.2 behaviour)
 *   "rules"          the company and its website by rules; no model is ever called
 *   "rules_first"    rules, then the model only for a page whose company the rules could not name
 * An unknown value is the cheapest: "rules". It never switches reading on by itself.
 */
export function sourceReadingMode(env: (k: string) => string | undefined): "model" | "rules" | "rules_first" {
  const v = (env("LISA_SOURCE_READING_MODE") ?? "").trim();
  return v === "" || v === "model" ? "model" : v === "rules_first" ? "rules_first" : "rules";
}
/** V2.2: bounded original-source reading (paid page reads + grounded model extraction). Default OFF. */
export function sourceReadingEnabled(env: (k: string) => string | undefined): boolean {
  return env("LISA_SOURCE_READING_ENABLED") === "true";
}

export function selectLisaSource(env: (k: string) => string | undefined, workspaceId: string, injected?: SearchSource): SourceChoice {
  // An injected source is a test seam standing in for a real provider: it takes the provider path (credits included).
  if (injected) return { ok: true, mode: "provider", source: () => injected };
  if (fixtureModeAllowed(env, workspaceId)) {
    return { ok: true, mode: "fixture", source: (w, b, now) => syntheticFixtureSource(w, b, now) };
  }
  // LISA's OWN key (never the shared FIRECRAWL_API_KEY), and only for an authorized workspace.
  const key = env(LISA_SEARCH_KEY);
  if (key && key.trim()) {
    const auth = lisaProviderAuthorized({ LISA_PROVIDER_WORKSPACES: env("LISA_PROVIDER_WORKSPACES"), LISA_FIXTURE_WORKSPACES: env("LISA_FIXTURE_WORKSPACES") }, workspaceId);
    if (auth.ok) return { ok: true, mode: "provider", source: () => firecrawlSource(key) };
    return { ok: false, reason: "provider_not_configured",
      detail: `A LISA search provider is configured, but ${auth.reason}. Nothing was run and nothing was charged.` };
  }
  return { ok: false, reason: "provider_not_configured",
    detail: "No LISA signal provider is configured on this project (and fixture mode is not enabled for this workspace). Nothing was run and nothing was charged." };
}

const day = (now: Date, minus: number) => new Date(now.getTime() - minus * 86_400_000).toISOString().slice(0, 10);

/** Synthetic, clearly-marked responses for the FIRST planned query of each category. */
export function syntheticFixtureSource(watch: WatchSubject, brain: SharedBrainContext | null, now: Date): SearchSource {
  const ctx = collectContext(brain, now, watch);
  const geo = ctx.geographies[0] ?? "Ohio";
  const industry = (ctx.industries[0] ?? "Manufacturing").toLowerCase();
  const who = watch.kind === "market" ? "Kestrel Fixture Fabrication" : `${watch.name} Fixture`;
  const host = watch.kind === "market" ? "kestrel-fixture.example.test" : `${(watch.domain ?? "company").replace(/\.[a-z]+$/, "")}.example.test`;
  const responses: Partial<Record<LisaCategory, SearchResult>> = {
    expansion: { error: null, credits: 0, hits: [
      // Three DIFFERENT texts (independent reporting + the company's own release), so the
      // syndication check does not fold them into one origin.
      { url: `https://business-journal.example.test/${host}/plant`, title: `${who} opens new ${industry} plant in ${geo}`,
        description: `Local officials said the ${industry} site will add 120 jobs over two years; ${who} confirmed the opening this week. [TEST FIXTURE]`, published_at: day(now, 3) },
      { url: `https://trade-news.example.test/${host}/expansion`, title: `${who} opens ${industry} plant in ${geo}`,
        description: `Trade press: the facility gives ${who} a second production line and shorter lead times for regional customers. [TEST FIXTURE]`, published_at: day(now, 3) },
      { url: `https://${host}/press/new-plant`, title: `${who} opens new ${industry} plant in ${geo}`,
        description: `${who} opens its new ${industry} plant in ${geo}. [TEST FIXTURE]`, published_at: day(now, 4) },
    ] },
    hiring: { error: null, credits: 0, hits: [
      { url: `https://jobs.example.test/${host}/account-executive`, title: `${who} is hiring an Account Executive in ${geo}`,
        description: `${who} is hiring an Account Executive to grow regional sales in ${geo}. [TEST FIXTURE]`, published_at: day(now, 2) },
    ] },
  };
  const first = new Map<string, LisaCategory>();
  for (const p of planQueries(watch, ctx)) if (![...first.values()].includes(p.category)) first.set(p.query, p.category);
  return fixtureSource((query) => {
    const cat = first.get(query);
    return (cat && responses[cat]) ? responses[cat]! : { hits: [], error: null, credits: 0 };
  }, FIXTURE_PROVIDER);
}

/** A monitoring plan row as LISA executes it. */
export interface PlanRow {
  id: string; workspace_id: string; kind: "company" | "icp"; status: string; title: string;
  target: Record<string, unknown>; signal_categories: string[];
}
/** The plan as a LISA watch; categories LISA does not collect yet are returned, never dropped silently. */
export function watchFromPlan(plan: PlanRow): { ok: true; watch: WatchSubject; not_collected: string[] } | { ok: false; reason: string } {
  const list = (v: unknown) => Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  const sc = ((plan.target ?? {}) as Record<string, unknown>).scope as Record<string, unknown> | undefined ?? {};
  // The user's explicit exclusions win at run time too (defence in depth for a plan edited after drafting).
  const excludedCats = list(sc.excluded_categories);
  const categories = LISA_CATEGORIES.filter((c) => plan.signal_categories.includes(c) && !excludedCats.includes(c));
  const lim = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
  const limits = lim(sc.max_searches) != null || lim(sc.max_source_reads) != null
    ? { limits: { max_searches: lim(sc.max_searches), max_source_reads: lim(sc.max_source_reads) } } : {};
  const roles = list(sc.roles);
  const rolesPart = roles.length ? { roles } : {};
  // lisa-research-1: the research plan drafted with this plan (absent on legacy plans → templates).
  const research = storedResearch(sc.research, categories);
  const researchPart = research ? { research: research.queries.map((r) => ({ category: r.category, query: r.query, ...(r.variants?.length ? { variants: r.variants.map((v) => v.query) } : {}) })), ...(research.site_terms.length ? { site_terms: research.site_terms } : {}) } : {};
  const not_collected = plan.signal_categories.filter((c) => !(LISA_CATEGORIES as readonly string[]).includes(c));
  if (!categories.length) return { ok: false, reason: `LISA does not collect ${plan.signal_categories.join(", ")} yet` };
  if (plan.kind === "company") {
    const identifier = String(plan.target.identifier ?? "");
    const domain = canonicalDomain(identifier) ?? canonicalDomain(identifier.replace(/^.*linkedin\.com\/company\//i, ""));
    if (!domain) return { ok: false, reason: "the plan's company has no usable domain" };
    return { ok: true, not_collected, watch: { kind: "tracked_company", domain, name: String(plan.target.label ?? domain), origin: "watchlist",
      categories, cadence_minutes: 7 * 24 * 60, ...limits, ...rolesPart, ...researchPart } };
  }
  const industries = list(plan.target.industries);
  const geographies = list(plan.target.locations ?? plan.target.geographies);
  // V2.2: the plan's requested window, facility scope and size (absent on older plans → V2.1 behaviour).
  const days = Number(sc.window_days);
  const facility_types = list(sc.facility_types);
  const excluded_facility_types = list(sc.excluded_facility_types);
  const sz = (plan.target.company_size ?? null) as Record<string, unknown> | null;
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
  const company_size = sz && (num(sz.min) != null || num(sz.max) != null) ? { min: num(sz.min), max: num(sz.max) } : null;
  return { ok: true, not_collected, watch: { kind: "market", domain: null, name: `ICP: ${industries.slice(0, 2).join(", ") || plan.title}`,
    origin: "icp", categories, cadence_minutes: 7 * 24 * 60, ...limits, ...rolesPart, ...researchPart, scope: { industries, geographies,
      ...(excluded_facility_types.length ? { excluded_facility_types } : {}),
      ...(Number.isFinite(days) && days > 0 ? { window_days: days } : {}),
      ...(facility_types.length ? { facility_types } : {}),
      ...(company_size ? { company_size } : {}) } } };
}
