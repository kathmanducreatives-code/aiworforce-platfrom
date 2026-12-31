// ONE VACANCY, HOWEVER MANY PLACES ADVERTISE IT. PURE.
//
// PredictLeads and Hirebase collect their openings FROM employers' own boards, under ids of their own. So the
// same vacancy comes back from two or three tools looking like several. It is one opening, and one source: the
// employer. verify() already gives no posting any independent weight; this makes sure it is not listed or
// counted twice either.
//
// In order of certainty: the same address, the same number on the employer's job system, the same requisition,
// and last, between two DIFFERENT tools only, the same company, title and place. Two adverts from one tool with
// the same title are two vacancies, because that tool gave them two ids.

import { normalizeCompany, normalizeUrl } from "./sourceQuality.ts";
import type { Observation } from "./types.ts";

export interface Posting {
  company: string | null; company_domain: string | null; title: string | null; url: string | null; location: string | null;
  /** The tool that reported it. */ source: string | null; provider_job_id: string | null; /** The employer's own number for a job advertised several times. */ requisition: string | null;
}
export type RepeatBy = "same_address" | "same_job_number" | "same_requisition" | "same_title_and_place" | "same_title_place_unknown";
/** `kept` and `repeated` are positions in the list that was given. */
export interface Repeat { kept: number; repeated: number; by: RepeatBy }

const EMPLOYER_BOARDS = new Set(["greenhouse", "ashby", "lever", "workable"]);
const rank = (p: Posting) => EMPLOYER_BOARDS.has(p.source ?? "") ? 0 : p.source === "predictleads" ? 1 : p.source === "hirebase" ? 2 : 3;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const address = (u: string | null) => normalizeUrl(u)?.replace(/\/(apply|application)(?=$|\?)/i, "").toLowerCase() ?? null;
/** The number the employer's job system gave the vacancy, read from the address or from that system's own answer. */
function jobNumber(p: Posting): string | null {
  let u: URL | null = null;
  try { u = p.url ? new URL(p.url) : null; } catch { /* not an address */ }
  const host = u?.hostname.toLowerCase() ?? "", path = u?.pathname ?? "", id = p.provider_job_id ?? "";
  const gh = u?.searchParams.get("gh_jid") ?? (/(^|\.)greenhouse\.io$/.test(host) ? path.match(/\/jobs\/(\d{4,})/)?.[1] : null) ?? (p.source === "greenhouse" && /^\d{4,}$/.test(id) ? id : null);
  if (gh && /^\d{4,}$/.test(gh)) return `greenhouse:${gh}`;
  if (/(^|\.)workable\.com$/.test(host)) { const w = path.match(/\/j\/([A-Z0-9]{6,})/i)?.[1]; if (w) return `workable:${w.toUpperCase()}`; }
  // Lever and Ashby put a unique id in the address, on their own host and on the employer's site alike.
  const x = path.match(UUID)?.[0] ?? u?.searchParams.get("ashby_jid")?.match(UUID)?.[0] ?? (p.source === "lever" || p.source === "ashby" ? id.match(UUID)?.[0] : null);
  return x ? `id:${x.toLowerCase()}` : null;
}
const words = (t: string | null) => (t ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const places = (l: string | null) => (l ?? "").split(/[,;/|()–—-]+/).map(words).filter((x) => x && !/^(remote|hybrid|on ?site|in office|anywhere)$/.test(x));
const has = (all: string | null, part: string) => ` ${words(all)} `.includes(` ${part} `);
/** True: the same place. Null: one of them does not say. */
function samePlace(a: string | null, b: string | null): boolean | null {
  const x = places(a), y = places(b);
  return !x.length || !y.length ? null : has(b, x[0]) || has(a, y[0]);
}
function sameCompany(a: Posting, b: Posting): boolean {
  if (a.company_domain && b.company_domain) return a.company_domain === b.company_domain;
  const n = a.company ? normalizeCompany(a.company) : "";
  return !!n && !!b.company && n === normalizeCompany(b.company);
}
function same(a: Posting, b: Posting): RepeatBy | null {
  const x = address(a.url), n = jobNumber(a), m = jobNumber(b);
  if (n && m) { if (n === m) return "same_job_number"; } // Two numbers on one system are two vacancies, whatever the titles say.
  else if (x && x === address(b.url)) return "same_address";
  if (a.requisition && a.requisition === b.requisition && a.source === b.source) return "same_requisition";
  if ((n && m && n.split(":")[0] === m.split(":")[0]) || a.source === b.source || !words(a.title) || words(a.title) !== words(b.title) || !sameCompany(a, b)) return null;
  const p = samePlace(a.location, b.location);
  return p === null ? "same_title_place_unknown" : p ? "same_title_and_place" : null;
}

/** Which postings repeat another. The employer's own board is always the one that is kept. */
export function repeatsAmong(all: readonly Posting[]): Repeat[] {
  const order = all.map((_, n) => n).sort((a, b) => rank(all[a]) - rank(all[b]) || a - b), first = new Map<number, number>(), out: Repeat[] = [];
  const CERTAIN: RepeatBy[] = ["same_job_number", "same_address", "same_requisition", "same_title_and_place", "same_title_place_unknown"];
  for (const n of order) {
    // A certain match wins over a likely one, wherever it stands in the list.
    // Compared with the repeats too: a copy of a copy is still the first one.
    const hits = [...first].map(([x, k]) => ({ k, by: same(all[x], all[n]) })).filter((h): h is { k: number; by: RepeatBy } => !!h.by).sort((a, b) => CERTAIN.indexOf(a.by) - CERTAIN.indexOf(b.by));
    if (hits.length) out.push({ kept: hits[0].k, repeated: n, by: hits[0].by });
    first.set(n, hits[0]?.k ?? n);
  }
  return out;
}

const text = (v: unknown) => (typeof v === "string" ? v : null);
const isPosting = (o: Observation) => o.category === "hiring" && o.attributes.source === "job_posting";
const posting = (o: Observation): Posting => ({ company: o.company_name, company_domain: o.company_domain, title: text(o.attributes.job_title), url: o.source_url, location: text(o.attributes.location),
  source: text(o.attributes.reported_by), provider_job_id: text(o.attributes.provider_job_id), requisition: text(o.attributes.requisition) });

/** Several answers, each vacancy once. What was folded is counted per answer, and the kept one says where else it was seen. */
export function foldRepeatedPostings(groups: readonly (readonly Observation[])[]): { groups: Observation[][]; repeated: number[] } {
  const flat = groups.flatMap((g, at) => g.map((o) => ({ o, at }))), posts = flat.filter((x) => isPosting(x.o)), repeats = repeatsAmong(posts.map((x) => posting(x.o)));
  const gone = new Set(repeats.map((r) => posts[r.repeated])), repeated = groups.map((_, at) => [...gone].filter((x) => x.at === at).length);
  const also = new Map(posts.map((x, n) => [x, repeats.filter((r) => r.kept === n).map((r) => posts[r.repeated].o)]));
  return { repeated, groups: groups.map((_, at) => flat.filter((x) => x.at === at && !gone.has(x)).map((x) => {
    const others = also.get(x) ?? [];
    return others.length ? { ...x.o, attributes: { ...x.o.attributes, repeat_postings: others.length, also_advertised_on: [...new Set(others.map((o) => o.source_domain))].join(", ") } } : x.o;
  })) };
}
