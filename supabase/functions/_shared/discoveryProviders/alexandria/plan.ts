// NEED → TOOL, decided by code. A caller (or a model) names what it needs to know; it never names a
// tool or passes raw options. The same needs always give the same plan, and a person approves that
// exact plan: the hash covers the agent, every request and every price.

import { POSTING_WINDOW_DAYS } from "../../lisa/extract.ts";
import { type Agent, byId } from "./catalogue.ts";
import { canonical, maximumCredits, sha256 } from "./policy.ts";

export type BoardSystem = "greenhouse" | "ashby" | "lever" | "workable";
/** `confirmed`: the board's address was read from the company's own website. */
export interface Board { system: BoardSystem; slug: string; confirmed: boolean }

export type Need =
  | { need: "company_website"; name: string }
  | { need: "company_events"; domain: string; since?: string }
  | { need: "company_openings"; domain: string; board?: Board }
  | { need: "companies_hiring"; titles: string[]; country?: string; days?: number; limit: number }
  | { need: "funding_filing"; name: string }
  /** `cik`: the issuer's SEC number, from the search result. Needed when an agent filed the notice: its number then starts the accession. */
  | { need: "filing_detail"; accession: string; cik?: string }
  | { need: "search_interest"; terms: string[]; geo?: string }
  | { need: "related_searches"; term: string; geo?: string };

export interface Step { need: Need; capability: string; options: Record<string, unknown>; maxCredits: number }
export interface Plan { agent: Agent; steps: Step[]; skipped: { need: Need["need"]; reason: "invalid_input" | "agent_not_allowed" | "too_many" }[]; maxCredits: number; capabilities: string[]; planHash: string }

/** One plan, one approval: small enough for a person to read. */
export const MAX_STEPS = 12;

const DOMAIN = /^(?=.{4,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/, DATE = /^\d{4}-\d{2}-\d{2}$/, GEO = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;
const SLUG: Record<BoardSystem, RegExp> = {
  greenhouse: /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/, ashby: /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,99}$/, lever: /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, workable: /^[a-z0-9][a-z0-9-]{0,63}$/,
};
const text = (v: unknown, max = 120): string | null => typeof v === "string" && v.trim().length >= 2 && v.trim().length <= max ? v.trim() : null;
const texts = (v: unknown, most: number): string[] | null => { const l = Array.isArray(v) ? v.map((x) => text(x, 80)) : []; return l.length >= 1 && l.length <= most && l.every((x) => x) ? l as string[] : null; };

/** The one tool for a need, with its exact options. Null: the input cannot make a valid request. */
export function choose(n: Need): { capability: string; options: Record<string, unknown> } | null {
  switch (n.need) {
    case "company_website": { const query = text(n.name); return query ? { capability: "companyenrich/companies/autocomplete", options: { query } } : null; }
    case "company_events":
      return DOMAIN.test(n.domain) && (!n.since || DATE.test(n.since)) ? { capability: "predictleads/companies/news-events", options: { company_id_or_domain: n.domain, limit: 100, ...(n.since ? { found_at_from: n.since } : {}) } } : null;
    case "company_openings": {
      if (!DOMAIN.test(n.domain)) return null;
      // The employer's own board comes first. Without a confirmed address, the aggregator that reads careers sites.
      const b = n.board;
      if (b?.confirmed && SLUG[b.system]?.test(b.slug)) {
        if (b.system === "greenhouse") return { capability: "greenhouse-io/jobs/jobs", options: { board_token: b.slug, per_page: 100 } };
        if (b.system === "ashby") return { capability: "ashbyhq-com/jobs/jobs", options: { board: b.slug, per_page: 100 } };
        if (b.system === "lever") return { capability: "lever-co/jobs/postings", options: { company: b.slug, limit: 100 } };
        return { capability: "workable/jobs/employer_jobs", options: { account: b.slug } };
      }
      return { capability: "predictleads/companies/job-openings", options: { company_id_or_domain: n.domain, not_closed: true, limit: 100 } };
    }
    case "companies_hiring": {
      const job_titles = texts(n.titles, 5), country = n.country === undefined ? undefined : text(n.country, 60), days = n.days ?? POSTING_WINDOW_DAYS;
      if (!job_titles || country === null || !(Number.isInteger(days) && days >= 1 && days <= 365)) return null;
      // Every job costs money, so older ones, which LISA would refuse, are not asked for.
      return { capability: "hirebase/jobs/search", options: { job_titles, hide_recruiting_agencies: true, limit: n.limit, ...(country ? { geo_locations: [{ country }] } : {}), days_ago: days } };
    }
    case "funding_filing": { const name = text(n.name)?.replace(/"/g, ""); return name ? { capability: "sec-gov/filings/form_d_search", options: { query: `"${name}"`, include_amendments: true } } : null; }
    case "filing_detail": return /^\d{10}-\d{2}-\d{6}$/.test(n.accession) && (n.cik === undefined || /^\d{1,10}$/.test(n.cik)) ? { capability: "sec-gov/filings/form_d", options: { accession_number: n.accession, ...(n.cik ? { cik: n.cik.padStart(10, "0") } : {}) } } : null;
    case "search_interest": { const keywords = texts(n.terms, 5); return keywords && (!n.geo || GEO.test(n.geo)) ? { capability: "firecrawl-trends/trends/interest_over_time", options: { keywords, time: "today 12-m", ...(n.geo ? { geo: n.geo } : {}) } } : null; }
    case "related_searches": { const keyword = text(n.term, 80); return keyword && !keyword.includes(",") && (!n.geo || GEO.test(n.geo)) ? { capability: "firecrawl-trends/trends/related_queries", options: { keyword, time: "today 12-m", ...(n.geo ? { geo: n.geo } : {}) } } : null; }
    default: return null;
  }
}

/** Recomputed before every run, so an edited plan or a changed price never runs on an old approval. */
export const hashPlan = (agent: Agent, steps: readonly Step[]): Promise<string> =>
  sha256(canonical({ agent, steps: steps.map((s) => ({ need: s.need, capability: s.capability, options: s.options, price: byId(s.capability)?.credits ?? null, max: s.maxCredits })) }));

export async function planLookups(agent: Agent, needs: readonly Need[]): Promise<Plan> {
  const steps: Step[] = [], skipped: Plan["skipped"] = [], seen = new Set<string>();
  for (const need of needs) {
    const c = choose(need), k = c ? byId(c.capability) : null, max = c && k ? maximumCredits(k, c.options) : null;
    if (!c || !k || max === null) { skipped.push({ need: need.need, reason: "invalid_input" }); continue; }
    if (!k.agents.includes(agent)) { skipped.push({ need: need.need, reason: "agent_not_allowed" }); continue; }
    const id = `${c.capability}|${canonical(c.options)}`;
    if (seen.has(id)) continue;
    if (steps.length >= MAX_STEPS) { skipped.push({ need: need.need, reason: "too_many" }); continue; }
    seen.add(id);
    steps.push({ need, ...c, maxCredits: max });
  }
  return { agent, steps, skipped, maxCredits: steps.reduce((n, s) => n + s.maxCredits, 0), capabilities: [...new Set(steps.map((s) => s.capability))].sort(), planHash: await hashPlan(agent, steps) };
}
