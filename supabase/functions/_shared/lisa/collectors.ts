// LISA V2 — COLLECTORS: what to ask a search provider, per category.
//
// A collector turns one watched subject into a small, bounded set of search
// queries. It never parses results (extract.ts does) and never calls a
// provider (the orchestrator does, through an injected SearchSource), so the
// whole collection plan is a pure function that can be inspected and costed
// before a single credit is spent.
//
// IMPLEMENTED (real-world engine, 2026-12-01): expansion, funding, hiring (news) + job postings
// (jobs.ts plan, a separate structured provider), leadership changes, technology adoption, product
// launches. Each category has a DATE WINDOW the provider applies (Firecrawl `tbs`), and the whole
// plan is BOUNDED (MAX_QUERIES_PER_PLAN) before a credit is spent — no model writes a query.
//
// EXTENSION POINTS — declared, NOT implemented: pricing and website changes need a page-snapshot
// diff source; partnerships need a partner extractor. `collectorFor()` returns null for them, the
// orchestrator counts them as unsupported, and no query is ever sent. Nothing claims they work.
//
// PURE.

import { POSTING_WINDOW_DAYS } from "./extract.ts";
import type { LisaCategory, WatchSubject } from "./types.ts";

export const EXTENSION_CATEGORIES = ["pricing", "website_change", "acquisition", "partnership"] as const;
export type ExtensionCategory = typeof EXTENSION_CATEGORIES[number];

export interface Collector {
  category: LisaCategory;
  status: "implemented";
  /** Days of recency the provider is asked for. */
  window_days: number;
  /** Queries for one subject. Bounded: at most `maxFor(category)`. */
  queries(subject: WatchSubject, ctx: CollectContext): string[];
}

export interface ExtensionPoint {
  category: ExtensionCategory;
  status: "not_implemented";
  /** What a real collector would need before it could be enabled. */
  requires: string;
}

export interface CollectContext {
  /** ICP industries from the Company Brain (market watches only). */
  industries: string[];
  /** ICP geographies from the Company Brain. */
  geographies: string[];
  /** Calendar year (kept for fixtures and logs; recency comes from the window). */
  year: number;
  /** Titles whose HIRING is a buying signal: the roles the user asked for, else jobs_to_watch ∪ hiring triggers. Never buyer personas. */
  jobTitles?: string[];
  /** Roles the user asked LISA to watch hiring for (the plan's scope.roles). */
  roles?: string[];
  /** V2.2: the requested discovery window (days). Overrides each category's default recency. */
  window_days?: number | null;
  /** V2.2: facility classes the request is about (["plant"]). Absent = the industry decides. */
  facility_types?: string[] | null;
  /** D1: the requested company size (employees). A small target changes how expansion is searched. */
  company_size?: { min: number | null; max: number | null } | null;
  /** Which turn of the industry rotation this run is (the weekly slot). Absent = 0, the drafted order. */
  rotation?: number;
}

export const INDUSTRY_ROTATION_FLAG = "AGENTORY_LISA_INDUSTRY_ROTATION";
/** Off unless explicitly on: plans are drafted, and searches run, on the first target industry as before. */
export const industryRotationEnabled = (read: (k: string) => string | undefined) => /^(true|1|on)$/i.test(String(read(INDUSTRY_ROTATION_FLAG) ?? "").trim());
/** The rotation turn of a moment: one per week, the shortest cadence a plan runs at by default. */
export const rotationTurn = (now: Date) => Math.floor(now.getTime() / (7 * 86_400_000));

/**
 * D1 · A SMALL TARGET IS SEARCHED DIFFERENTLY. The generic expansion queries ("manufacturer announces
 * new manufacturing plant") rank national press releases first, so a 10–200-employee request got
 * Lockheed, J&J and Eaton (D1 stage 1, 2026-12-19). Small and mid-sized manufacturers' expansions are
 * reported as economic-development announcements ("to invest $4 million, create 35 jobs") and as
 * family-owned / privately held company news. At or below this many employees, those lead the plan.
 */
export const SMALL_COMPANY_MAX_EMPLOYEES = 500;
const q = (s: string) => s.replace(/\s+/g, " ").trim();
export function smallTarget(c: Pick<CollectContext, "company_size">): boolean {
  const max = c.company_size?.max;
  return typeof max === "number" && max > 0 && max <= SMALL_COMPANY_MAX_EMPLOYEES;
}

/** The two small-company expansion searches (the one place their wording lives; researchPlan.ts uses it too). */
export const smallExpansionQueries = (noun: string, geo: string): string[] => [
  q(`${noun} to invest million create jobs new facility economic development ${geo}`),
  q(`family-owned OR privately held ${noun} expands plant adds jobs ${geo}`),
];

/**
 * V2.2 · INDUSTRY-SPECIFIC EXPANSION THEMES. The V2.1 plan asked every industry for a "new
 * distribution center warehouse" — a manufacturing request then surfaced warehouses. Distribution
 * themes are planned only for logistics-type industries or when the request names that facility.
 * The industry phrase is the noun a headline uses for its companies ("Manufacturing" → "manufacturer").
 */
const LOGISTICS_INDUSTRY = /\b(distribut\w*|logistic\w*|warehous\w*|wholesal\w*|3pl|fulfil\w*|supply chain|freight|e-?commerce)\b/i;
export function wantsDistribution(industry: string, facilityTypes: string[] | null | undefined): boolean {
  if (facilityTypes?.length) return facilityTypes.includes("distribution_center");
  return LOGISTICS_INDUSTRY.test(industry);
}
export function industryNoun(industry: string): string {
  const i = industry.trim();
  if (/^manufacturing$/i.test(i)) return "manufacturer";
  if (/ manufacturing$/i.test(i)) return `${i.replace(/ manufacturing$/i, "")} manufacturer`;
  return `${i} company`;
}

export const MAX_QUERIES_PER_CATEGORY = 2;
/** Expansion is priority A and has the most distinct facility themes. */
const MAX_FOR: Partial<Record<LisaCategory, number>> = { expansion: 3 };
export const maxFor = (c: LisaCategory) => MAX_FOR[c] ?? MAX_QUERIES_PER_CATEGORY;
/** Hard ceiling on one subject's plan, whatever the categories. */
export const MAX_QUERIES_PER_PLAN = 12;

const named = (s: WatchSubject) => (s.domain ? `"${s.name}" OR ${s.domain}` : `"${s.name}"`);
const firstGeo = (c: CollectContext) => c.geographies.find((g) => g.trim()) ?? "";
const industries = (c: CollectContext) => c.industries.filter((i) => i.trim()).slice(0, 2);
const firstIndustry = (c: CollectContext) => industries(c)[0] ?? "";

const COLLECTORS: Record<LisaCategory, Collector> = {
  expansion: {
    category: "expansion", status: "implemented", window_days: 90,
    // Themes, not companies: a new plant, a capacity expansion, and (logistics only) a distribution centre.
    queries: (s, c) => s.kind === "market"
      ? (industries(c).length ? [
        // D1: a small target REPLACES the two generic themes, never adds to them: a drafted plan's
        // approved bound ("2 searches") was counted from this list, so the count must not change.
        ...(smallTarget(c) ? smallExpansionQueries(industryNoun(firstIndustry(c)), firstGeo(c)) : [
          ...industries(c).map((i) => q(`${industryNoun(i)} announces new manufacturing plant ${firstGeo(c)}`)),
          q(`${industryNoun(firstIndustry(c))} expands production capacity new facility jobs ${firstGeo(c)}`),
        ]),
        ...(industries(c).some((i) => wantsDistribution(i, c.facility_types)) && !(c.facility_types?.length && !c.facility_types.includes("distribution_center"))
          ? [q(`${industryNoun(industries(c).find((i) => wantsDistribution(i, c.facility_types)) ?? firstIndustry(c))} new distribution center warehouse opening ${firstGeo(c)}`)]
          : []),
      ] : [])
      : [q(`${named(s)} opens new facility plant office`), q(`${named(s)} expansion new location`)],
  },
  funding: {
    category: "funding", status: "implemented", window_days: 90,
    queries: (s, c) => s.kind === "market"
      ? industries(c).map((i) => q(`${i} company raises funding growth capital ${firstGeo(c)}`))
      : [q(`${named(s)} raises funding round`), q(`${named(s)} investment announcement`)],
  },
  hiring: {
    category: "hiring", status: "implemented", window_days: 60,
    // The roles the user asked for are the query (one search per role, within the category cap);
    // without them, the industry's general hiring announcements.
    queries: (s, c) => {
      const roles = (c.roles ?? []).map((r) => r.trim()).filter(Boolean);
      if (s.kind === "market") {
        return roles.length && industries(c).length
          ? roles.map((r) => q(`${industryNoun(firstIndustry(c))} hiring ${r} ${firstGeo(c)}`))
          : industries(c).map((i) => q(`${i} company to hire new jobs expansion ${firstGeo(c)}`));
      }
      return roles.length ? roles.map((r) => q(`${named(s)} hiring ${r}`)) : [q(`${named(s)} hiring new jobs expansion`)];
    },
  },
  product_launch: {
    category: "product_launch", status: "implemented", window_days: 60,
    queries: (s, c) => s.kind === "market"
      ? industries(c).map((i) => q(`${i} company launches new product ${firstGeo(c)}`))
      : [q(`${named(s)} launches new product announcement`)],
  },
  leadership_change: {
    category: "leadership_change", status: "implemented", window_days: 90,
    queries: (s, c) => s.kind === "market"
      ? (!industries(c).length ? [] : [q(`${firstIndustry(c)} company appoints new chief operating officer OR CEO ${firstGeo(c)}`),
        q(`${firstIndustry(c)} company names new vice president of sales ${firstGeo(c)}`)])
      : [q(`${named(s)} appoints names new chief OR president OR vice president`)],
  },
  technology: {
    category: "technology", status: "implemented", window_days: 180,
    queries: (s, c) => s.kind === "market"
      ? (!industries(c).length ? [] : [q(`${firstIndustry(c)} company selects ERP OR WMS system ${firstGeo(c)}`),
        q(`${firstIndustry(c)} company deploys warehouse automation OR digital transformation ${firstGeo(c)}`)])
      : [q(`${named(s)} selects OR deploys OR implements platform system`)],
  },
};

export const EXTENSION_POINTS: Record<ExtensionCategory, ExtensionPoint> = {
  pricing: { category: "pricing", status: "not_implemented", requires: "a page-diff source of competitor pricing pages and a price-change extractor" },
  website_change: { category: "website_change", status: "not_implemented", requires: "a scheduled page snapshot store and a material-change classifier" },
  acquisition: { category: "acquisition", status: "not_implemented", requires: "an acquirer/target extractor (acquisitions that add a FACILITY are collected as expansion)" },
  partnership: { category: "partnership", status: "not_implemented", requires: "a partner extractor and an event key (subject · partner)" },
};

/** The collector for a category, or null for an extension point / unknown category. */
export function collectorFor(category: string): Collector | null {
  return (COLLECTORS as Record<string, Collector>)[category] ?? null;
}

/** The full, bounded query plan for one subject. Deterministic; de-duplicated; capped. */
export function planQueries(subject: WatchSubject, ctx: CollectContext): Array<{ category: LisaCategory; query: string; window_days: number }> {
  const out: Array<{ category: LisaCategory; query: string; window_days: number }> = [];
  const seen = new Set<string>();
  // The user's own search cap ("maximum 3 searches") narrows the plan; it never widens it.
  const cap = Math.min(MAX_QUERIES_PER_PLAN, subject.limits?.max_searches ?? Infinity);
  const windowFor = (c: Collector) => ctx.window_days && ctx.window_days > 0 ? ctx.window_days : c.window_days;
  const turn = Math.max(0, Math.trunc(ctx.rotation ?? 0));
  // lisa-research-1: an approved research plan IS the search plan (drafted from the Company Brain and
  // stored with the plan). Same bounds: watched categories only, per-category cap, plan cap, de-duplicated.
  if (subject.research?.length) {
    const perCat = new Map<LisaCategory, number>();
    for (const r of subject.research) {
      const c = collectorFor(r.category);
      // INDUSTRY ROTATION: the plan was approved with one wording per target industry; this run uses its turn's.
      // Always ONE search per entry, so the approved count and the estimate never change.
      const turns = [r.query, ...(r.variants ?? [])];
      const query = q(String(turns[turn % turns.length] ?? ""));
      if (!c || !subject.categories.includes(c.category) || !query || seen.has(query) || out.length >= cap) continue;
      if ((perCat.get(c.category) ?? 0) >= maxFor(c.category)) continue;
      perCat.set(c.category, (perCat.get(c.category) ?? 0) + 1);
      seen.add(query);
      out.push({ category: c.category, query, window_days: windowFor(c) });
    }
    return out;
  }
  for (const [k, cat] of subject.categories.entries()) {
    const c = collectorFor(cat);
    if (!c) continue;
    // Template searches (no stored plan): each trigger starts at a different industry, one step on per turn.
    const n = ctx.industries.length, at = subject.rotate_industries && n > 1 ? (turn + k) % n : 0;
    const view = at ? { ...ctx, industries: [...ctx.industries.slice(at), ...ctx.industries.slice(0, at)] } : ctx;
    for (const query of c.queries(subject, view).slice(0, maxFor(c.category))) {
      if (!query || seen.has(query) || out.length >= cap) continue;
      seen.add(query);
      // A requested window replaces the category default (the provider applies its nearest covering
      // preset; the exact window is enforced after extraction — window.ts).
      out.push({ category: c.category, query, window_days: windowFor(c) });
    }
  }
  return out;
}

/** The job-postings plan: watched TITLES (never buyer personas), one location, a posting window. */
export interface JobPlan { keywords: string[]; location: string | null; max_results: number; posted_within_days: number }
export const MAX_JOB_KEYWORDS = 3;
export const MAX_JOB_RESULTS = 50;
export function planJobSearch(subject: WatchSubject, ctx: CollectContext, maxResults = 25): JobPlan | null {
  if (!subject.categories.includes("hiring")) return null;
  const titles = [...new Set((ctx.jobTitles ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, MAX_JOB_KEYWORDS);
  if (!titles.length) return null;
  const keywords = subject.kind === "market" ? titles : titles.map((t) => `${t} ${subject.name}`);
  return { keywords, location: firstGeo(ctx) || null, max_results: Math.min(Math.max(10, maxResults), MAX_JOB_RESULTS), posted_within_days: POSTING_WINDOW_DAYS };
}
