// A MADE-UP INTERNET for the shared research tests. Every company, site and article here is invented. Nothing is sent.

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { memoryPurchases } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { readAlexandriaConfig } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { readResearchConfig } from "../../../../supabase/functions/_shared/research/config.ts";
import { type Objective, OBJECTIVES, RESEARCH_CONTRACT, type ResearchRequest } from "../../../../supabase/functions/_shared/research/contract.ts";
import { memoryEvidence } from "../../../../supabase/functions/_shared/research/evidence.ts";
import { gateway, memoryMeter } from "../../../../supabase/functions/_shared/research/gateway.ts";
import { research, type ResearchDeps } from "../../../../supabase/functions/_shared/research/run.ts";
import { SOURCES } from "../../../../supabase/functions/_shared/research/sources.ts";

export const WS = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222", NOW = new Date("2027-01-10T12:00:00.000Z");
export const ALL_SOURCES = SOURCES.map((s) => s.id);
export interface Page { title?: string; site?: string; text?: string; links?: string[]; status?: number; lands?: string }
export interface Record_ { name: string; slug: string; site?: string | null; hq?: [string, string]; people?: [number, number | null]; industry?: string }
export interface Hit { url: string; title: string; text: string; date?: string }
export interface World {
  pages?: Record<string, Page>; records?: Record_[]; news?: (query: string) => Hit[]; web?: (query: string) => Hit[];
  /** Answers by tool, and what each costs. */ tools?: Record<string, { credits: number; data: unknown } | { http: number; body?: unknown }>;
  /** Called first. Anything returned (or thrown) replaces the answer. */ instead?: (what: string, body: Record<string, unknown>) => Response | null;
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

export function setup(w: World, o: { sources?: string[]; env?: Record<string, string>; limit?: number; month?: number } = {}) {
  const sent: { what: string; body: Record<string, unknown> }[] = [], log: Record<string, string | number | boolean>[] = [];
  const fetch = async (url: string, init: { body?: string }) => {
    await Promise.resolve();
    const body = JSON.parse(init.body ?? "{}"), a = body.alexandria, what = url.includes("apify.com") ? "apify/company_record" : a ? `alexandria/${a.provider}/${a.capability}` : url.endsWith("/search") ? "firecrawl/search" : "firecrawl/page";
    sent.push({ what, body });
    const other = w.instead?.(what, body); if (other) return other;
    if (what === "apify/company_record") {
      const want: string[] = body.searches ?? [], pages: string[] = body.companies ?? [];
      return json((w.records ?? []).filter((r) => want.some((n) => r.name.toLowerCase().includes(n.toLowerCase().split(" ")[0])) || pages.some((p) => p.endsWith(`/${r.slug}`))).slice(0, 5).map((r) => ({ id: r.slug, name: r.name, linkedinUrl: `https://www.linkedin.com/company/${r.slug}/`, website: r.site ? `https://www.${r.site}` : null,
        ...(r.people ? { employeeCountRange: { start: r.people[0], end: r.people[1] } } : {}), ...(r.industry ? { industries: [{ name: r.industry }] } : {}), locations: r.hq ? [{ headquarter: true, city: r.hq[0], country: r.hq[1], parsed: { text: `${r.hq[0]}, ${r.hq[1]}`, countryFull: r.hq[1] } }] : [] })));
    }
    if (a) { const t = w.tools?.[`${a.provider}/${a.capability}`]; if (!t) return json({ success: true, data: { creditsCost: 0, alexandria: [{ creditsCost: 0, data: [] }] } }); return "http" in t ? json(t.body ?? {}, t.http) : json({ success: true, data: { creditsCost: t.credits, alexandria: [{ creditsCost: t.credits, data: t.data }] } }); }
    if (what === "firecrawl/search") {
      const both = (body.sources as { type: string }[]).map((s) => s.type), row = (h: Hit) => ({ url: h.url, title: h.title, description: h.text, snippet: h.text, ...(h.date ? { date: h.date } : {}) });
      return json({ success: true, creditsUsed: both.length * 2 * Math.ceil(body.limit / 10), data: { ...(both.includes("news") ? { news: (w.news?.(body.query) ?? []).map(row) } : {}), ...(both.includes("web") ? { web: (w.web?.(body.query) ?? []).map(row) } : {}) } });
    }
    // An article by its whole address, a company's front page by its host.
    const host = new URL(body.url).hostname.replace(/^www\./, ""), p = w.pages?.[body.url] ?? w.pages?.[host]; if (!p) return json({ success: false, error: "could not be opened" }, 500);
    return json({ success: true, data: { markdown: p.text ?? "", links: p.links ?? [], metadata: { title: p.title ?? "", statusCode: p.status ?? 200, url: `https://${p.lands ?? host}/`, sourceURL: body.url, ...(p.site ? { ogSiteName: p.site } : {}) } } });
  };
  const sources = o.sources ?? ALL_SOURCES, env: Record<string, string> = { SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: `${WS},${OTHER}`, SHARED_RESEARCH_TESTING_WORKSPACES: `${WS},${OTHER}`, SHARED_RESEARCH_SOURCES: sources.join(","), SHARED_RESEARCH_MAX_USD_PER_RUN: String(o.limit ?? 1), SHARED_RESEARCH_MAX_USD_PER_MONTH: String(o.month ?? 5),
    ALEXANDRIA_ENABLED: "true", ALEXANDRIA_WORKSPACES: `${WS},${OTHER}`, ALEXANDRIA_TESTING_WORKSPACES: `${WS},${OTHER}`, ALEXANDRIA_MONTHLY_CREDITS: "500", ALEXANDRIA_TERMS_ACCEPTED: "companyenrich,predictleads,sec-gov,firecrawl-trends", ALEXANDRIA_FIRECRAWL_API_KEY: "test", ...o.env };
  const read = (k: string) => env[k], config = readResearchConfig(read), store = memoryEvidence(), meter = memoryMeter(o.month ?? 5), ledger = memoryPurchases({ [WS]: 500, [OTHER]: 500 }, () => NOW);
  const g = gateway({ config, meter, log: (l) => log.push(l), io: { firecrawl: { key: "test", fetch }, apify: { token: "test", fetch }, alexandria: { config: readAlexandriaConfig(read), ledger, fetch, approvedBy: "a person" } } });
  const deps: ResearchDeps = { config, gateway: g, store, now: NOW, clock: () => 0 };
  return { fetch: fetch as unknown as (url: string, init: RequestInit) => Promise<Response>, sent, log, store, meter, ledger, gateway: g, deps, run: (r: ResearchRequest, more: Partial<ResearchDeps> = {}) => research(r, { ...deps, ...more }) };
}
let n = 0;
export const request = (objective: Objective, subject: ResearchRequest["subject"], o: Partial<ResearchRequest> = {}): ResearchRequest => ({
  contract: RESEARCH_CONTRACT, workspace_id: WS, request_id: `test-${++n}`, agent: "lisa", objective, subject, need: [...OBJECTIVES[objective]], category: "expansion", brain: { fingerprint: "b1", excluded_companies: [], excluded_sites: [] }, evidence: [],
  window_days: 180, limits: { usd: 1, seconds: 120, steps: 12 }, allowed: ALL_SOURCES, only_if_fit: true, scope: "customers", ...o,
});
/** People between 10 and 500, in the US. Anything not known is "unknown". */
export const fitRule: NonNullable<ResearchDeps["fit"]> = ({ record: r }) => !r || !r.size || !r.country ? (r?.country && r.country !== "US") || (r?.size && r.size.min > 500) ? "does_not_fit" : "unknown" : r.country === "US" && r.size.min >= 10 && (r.size.max ?? Infinity) <= 500 ? "fits" : "does_not_fit";
export const names = (sent: { what: string }[]) => sent.map((s) => s.what);
export const same = assertEquals;
