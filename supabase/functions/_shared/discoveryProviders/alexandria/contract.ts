// THE FREE CONTRACT CHECK. Firecrawl's catalogue lookup costs nothing and runs no tool. It answers:
// does each reviewed tool still exist, at the reviewed price, with the options we send? Pure.

import { CATALOGUE, type Capability, providerOf } from "./catalogue.ts";
import type { AlexandriaRequest } from "./ledger.ts";

/** The options plan.ts sends to each pilot tool. */
export const SENT: Readonly<Record<string, readonly string[]>> = {
  "companyenrich/companies/autocomplete": ["query"],
  "predictleads/companies/news-events": ["company_id_or_domain", "limit", "found_at_from"],
  "predictleads/companies/job-openings": ["company_id_or_domain", "not_closed", "limit"],
  "hirebase/jobs/search": ["job_titles", "hide_recruiting_agencies", "limit", "geo_locations", "days_ago"],
  "greenhouse-io/jobs/jobs": ["board_token", "per_page"],
  "ashbyhq-com/jobs/jobs": ["board", "per_page"],
  "lever-co/jobs/postings": ["company", "limit"],
  "workable/jobs/employer_jobs": ["account"],
  "sec-gov/filings/form_d_search": ["query", "include_amendments"],
  "sec-gov/filings/form_d": ["accession_number"],
  "firecrawl-trends/trends/interest_over_time": ["keywords", "time", "geo"],
  "firecrawl-trends/trends/related_queries": ["keyword", "time", "geo"],
};

export const pilots = (): Capability[] => CATALOGUE.filter((c) => c.decision === "pilot");
export const contractRequest = (provider: string): AlexandriaRequest => ({
  provider: "firecrawl", capability: "find-tools",
  options: { providers: [provider], level: "tools", expand: ["options"], limit: 100 },
});

/** The next page, only when it is again the free lookup: a page can never lead to a paid tool. */
export function nextPage(data: unknown): AlexandriaRequest | null {
  const n = (data as { next?: Partial<AlexandriaRequest> } | null)?.next;
  return n && n.provider === "firecrawl" && n.capability === "find-tools" && n.options && typeof n.options === "object" ? { provider: n.provider, capability: n.capability, options: n.options } : null;
}

/** `not_checked`: the lookup gave no answer, which says nothing about the tool. */
export type Finding = "same" | "not_checked" | "missing" | "price_changed" | "unit_changed" | "price_not_stated" | "option_unknown";
export interface ContractRow { id: string; findings: Finding[]; reviewed: number; now: number | null; detail: string }

/** `data` is `data.alexandria[0].data` of the lookup for this tool's provider. */
export function compareContract(k: Capability, data: unknown): ContractRow {
  const provider = providerOf(k.id), capability = k.id.slice(provider.length + 1);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted provider JSON
  const items: any[] = Array.isArray((data as any)?.items) ? (data as any).items : [];
  const t = items.find((x) => (x?.execute?.provider ?? x?.provider) === provider && (x?.execute?.capability ?? x?.capability) === capability);
  if (!t) return { id: k.id, findings: ["missing"], reviewed: k.credits, now: null, detail: "" };
  const now = typeof t.creditsCost === "number" ? t.creditsCost : null, findings: Finding[] = [];
  if (now === null) findings.push("price_not_stated"); else if (now !== k.credits) findings.push("price_changed");
  if (typeof t.perRecord === "boolean" && t.perRecord !== (k.unit === "record")) findings.push("unit_changed");
  // The shape of `options` is not documented, so names are looked for as quoted keys or names.
  const text = JSON.stringify(t.options ?? null), unknown = (SENT[k.id] ?? []).filter((o) => !text.includes(`"${o}"`));
  if (unknown.length) findings.push("option_unknown");
  return { id: k.id, findings: findings.length ? findings : ["same"], reviewed: k.credits, now, detail: unknown.join(", ") };
}
