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
  "sec-gov/filings/form_d": ["accession_number", "cik"],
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

/**
 * Reviewed cases where Firecrawl contradicts itself about the unit. We keep the reading that can cost
 * MORE, so the reservation covers both. Any other difference still blocks.
 */
export const DISPUTED_UNIT: Readonly<Record<string, { livePerRecord: boolean; why: string }>> = {
  // Read 2026-12-30: the tool's own page says "4 Firecrawl credits per job returned, at most 100 per
  // call; a posting folded into another as a duplicate counts. An empty page costs nothing."
  // C2, 2026-12-31: one job with one folded duplicate, limit 2, cost 8 credits. So the flag is wrong: it
  // is not 4 per call. One purchase cannot tell "per posting" from "per posting ASKED FOR"; the
  // reservation (price times limit) covers both.
  "hirebase/jobs/search": { livePerRecord: false, why: "the live flag says per call, the published price says per job returned; counted per job, folded duplicates included" },
};

/** `not_checked`: the lookup gave no answer, which says nothing about the tool. */
export type Finding = "same" | "not_checked" | "missing" | "price_changed" | "unit_changed" | "unit_disputed" | "price_not_stated" | "option_unknown";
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
  const disputed = DISPUTED_UNIT[k.id];
  let note = "";
  if (typeof t.perRecord === "boolean" && t.perRecord !== (k.unit === "record")) {
    const known = k.unit === "record" && disputed?.livePerRecord === t.perRecord;
    findings.push(known ? "unit_disputed" : "unit_changed");
    // What the live entry itself says about credits, so the contradiction can be read, not guessed.
    const said = [...new Set(JSON.stringify(t).match(/[^".\\]*\bcredits? (?:per|each)\b[^".\\]*|[^".\\]*\bcosts? \d+ credits?\b[^".\\]*/gi) ?? [])].slice(0, 2).map((s) => s.trim().slice(0, 160));
    note = `perRecord: ${t.perRecord}; ${known ? disputed.why : "not reviewed"}; live text: ${said.length ? said.map((s) => `"${s}"`).join(", ") : "says nothing about it"}`;
  }
  // The shape of `options` is not documented, so names are looked for as quoted keys or names.
  const text = JSON.stringify(t.options ?? null), unknown = (SENT[k.id] ?? []).filter((o) => !text.includes(`"${o}"`));
  if (unknown.length) findings.push("option_unknown");
  return { id: k.id, findings: findings.length ? findings : ["same"], reviewed: k.credits, now, detail: [unknown.join(", "), note].filter(Boolean).join("; ") };
}

/** Safe to go on: identical, or the reviewed contradiction alone. */
export const acceptable = (r: ContractRow): boolean => r.findings.length === 1 && (r.findings[0] === "same" || r.findings[0] === "unit_disputed");
