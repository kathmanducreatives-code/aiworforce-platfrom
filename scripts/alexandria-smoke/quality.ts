// HOW GOOD ARE THE STORED ANSWERS? Counts only, read offline by --reread. Nothing here is a provider's value: no
// name, address, title, search term or date leaves this file, so the report can be shared.

import type { Step } from "../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import { rowsOf } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { PEOPLE, SOURCE } from "../../supabase/functions/_shared/discoveryProviders/alexandria/service.ts";
import { mapRelatedSearches, mapSearchInterest } from "../../supabase/functions/_shared/contentIntel/searchInterest.ts";
import { type About, mapFormD, mapNewsEvents, mapOpenings, type Opening } from "../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import { domainOf, POSTING_WINDOW_DAYS, titleMatches } from "../../supabase/functions/_shared/lisa/extract.ts";
import { type Posting, repeatsAmong } from "../../supabase/functions/_shared/lisa/samePosting.ts";
import { isWireService, normalizeCompany, normalizeUrl } from "../../supabase/functions/_shared/lisa/sourceQuality.ts";
import { LISA_CATEGORIES } from "../../supabase/functions/_shared/lisa/types.ts";

type Row = Record<string, unknown>;
export type Counts = { [k: string]: number | boolean | Counts };
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj) : []);
const tally = (xs: readonly string[]): Counts => xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
const age = (d: unknown, at: Date): string => {
  const t = typeof d === "string" ? Date.parse(d) : NaN, n = (at.getTime() - t) / 864e5;
  return !Number.isFinite(n) ? "undated" : n < -1 ? "in_the_future" : n <= 30 ? "to_30_days" : n <= 90 ? "to_90_days" : n <= 180 ? "to_180_days" : "older";
};

/** Filled-in fields about named people. Answers kept before this field was on the list can still hold some. */
export function peopleFields(v: unknown): number {
  if (Array.isArray(v)) return v.reduce<number>((n, x) => n + peopleFields(x), 0);
  if (!v || typeof v !== "object") return 0;
  const full = (x: unknown): boolean => Array.isArray(x) ? x.some(full) : x && typeof x === "object" ? Object.values(x).some(full) : x !== null && x !== undefined && x !== "";
  return Object.entries(v).reduce((n, [k, x]) => n + (PEOPLE.has(k) ? Number(full(x)) : peopleFields(x)), 0);
}

const JOB_SYSTEMS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|myworkdayjobs\.com|smartrecruiters\.com|icims\.com|bamboohr\.com|recruitee\.com|personio\.(com|de)|jobvite\.com|breezy\.hr|rippling\.com|paylocity\.com|ultipro\.com|ukg\.net|oraclecloud\.com|teamtailor\.com)$/i;
function openings(step: Step, data: unknown, about: About | undefined): Opening[] {
  const source = SOURCE[step.capability as keyof typeof SOURCE];
  return source ? mapOpenings(source, data, step.need.need === "companies_hiring" ? null : about ? { ...about, board_confirmed: true } : null, step.need.need === "companies_hiring" ? step.need.country : undefined).rows : [];
}
const posting = (o: Opening): Posting => o;

function openingQuality(step: Step, data: unknown, about: About | undefined, watch: readonly string[], at: Date): Counts {
  const all = openings(step, data, about), titles = step.need.need === "companies_hiring" ? step.need.titles : watch;
  const where = (o: Opening) => { const d = domainOf(o.url) ?? "", own = o.company_domain ?? about?.domain; return !d ? "no_address" : own && (d === own || d.endsWith(`.${own}`)) ? "employers_site" : JOB_SYSTEMS.test(d) ? "employers_job_system" : "somewhere_else"; };
  return {
    readable: all.length, vacancies: all.length - repeatsAmong(all.map(posting)).length, repeated_inside: tally(repeatsAmong(all.map(posting)).map((r) => r.by)),
    age: tally(all.map((o) => age(o.posted_at, at))), date_is: tally(all.map((o) => o.date_basis ?? "missing")), closed: all.filter((o) => o.closed).length,
    not_seen_for_30_days: all.filter((o) => o.last_seen_at && (at.getTime() - Date.parse(o.last_seen_at)) / 864e5 > POSTING_WINDOW_DAYS).length,
    address: tally(all.map(where)), no_place: all.filter((o) => !o.location).length, watched_title: all.filter((o) => titles.some((t) => titleMatches(o.title ?? "", t))).length,
    company: { named: all.filter((o) => o.company).length, website: all.filter((o) => o.company_domain).length, linkedin: all.filter((o) => o.company_linkedin).length, different: new Set(all.map((o) => o.company_domain ?? o.company)).size },
  };
}
function eventQuality(data: unknown, about: About, at: Date): Counts {
  const all = rows(obj(data).data), included = new Map(rows(obj(data).included).map((x) => [`${x.type}:${x.id}`, obj(x.attributes)]));
  const to = (e: Row, k: string) => { const d = obj(obj(obj(e.relationships)[k]).data); return included.get(`${d.type}:${d.id}`); };
  const articles = all.map((e) => to(e, "most_relevant_source")).filter((a): a is Row => !!a), urls = articles.map((a) => normalizeUrl(String(a.url ?? ""))).filter((u): u is string => !!u), hosts = urls.map((u) => domainOf(u)!);
  const own = (h: string) => h === about.domain || h.endsWith(`.${about.domain}`), owner = all.map((e) => domainOf(`https://${to(e, "company1")?.domain ?? ""}`));
  return {
    events: all.length, articles: new Set(urls).size, websites: new Set(hosts).size, from: tally(hosts.map((h) => own(h) ? "own_site" : isWireService(h) ? "press_wire" : "other_site")),
    age: tally(articles.map((a) => age(a.published_at, at))), events_without_article: all.length - articles.length,
    company: { ours: owner.filter((d) => d === about.domain).length, another: owner.filter((d) => d && d !== about.domain).length, not_said: owner.filter((d) => !d).length },
    names_company_in_sentence: all.filter((e) => String(obj(e.attributes).article_sentence ?? "").toLowerCase().includes(about.name.toLowerCase())).length,
    // Which of LISA's own categories the answer has anything for. The lookup itself asks for one.
    usable_as: Object.fromEntries(LISA_CATEGORIES.filter((c) => c !== "hiring").map((c) => [c, mapNewsEvents(data, about, c).rows.length])),
  };
}
function filingQuality(data: unknown, about: About, at: Date): Counts {
  const all = rows(obj(data).results), n = (x: unknown) => normalizeCompany(String(x ?? "")), us = n(about.name);
  return { notices: all.length, amendments: all.filter((r) => r.is_amendment === true).length, different_issuers: new Set(all.map((r) => String(r.cik ?? n(r.issuer_name)))).size,
    exactly_this_name: all.filter((r) => n(r.issuer_name) === us).length, joint_issuer: all.filter((r) => n(r.issuer_name) !== us && rows(r.issuers).some((x) => n(x.name) === us)).length, age: tally(all.map((r) => age(r.filing_date, at))), left_out: mapFormD(data, about).left_out };
}

/** Null: nothing to say about this kind of answer. */
export function quality(step: Step, data: unknown, about: About | undefined, watch: readonly string[], at: Date): Counts | null {
  const n = step.need, more = { people_fields_kept: peopleFields(data) };
  if (n.need === "company_events" && about) return { ...eventQuality(data, about, at), ...more };
  if (n.need === "company_openings" || n.need === "companies_hiring") return { ...openingQuality(step, data, about, watch, at), ...more };
  if (n.need === "funding_filing" && about) return { ...filingQuality(data, about, at), ...more };
  if (n.need === "search_interest") { const m = mapSearchInterest(data, n), t = m.terms[0]; return { points: (rowsOf(obj(data).points) ?? []).length, ...(t ? { weeks: { ...t.weeks }, direction_can_be_given: !!t.direction, ...(t.no_direction ? { [t.no_direction]: true } : {}) } : {}), left_out: m.left_out as Counts }; }
  if (n.need === "related_searches") { const m = mapRelatedSearches(data, n), q = m.related?.queries ?? []; return { queries: q.length, rising: q.filter((x) => x.rising).length, breakouts: q.filter((x) => x.rising?.breakout).length, top: q.filter((x) => x.top !== null).length, in_both_lists: q.filter((x) => x.rising && x.top !== null).length, unreadable: m.related?.unreadable ?? 0, left_out: m.left_out as Counts }; }
  return null;
}

/** For each two tools asked about one company: how many of their vacancies are the same ones. */
export function overlaps(answers: readonly { step: Step; data: unknown; about: About | undefined }[], at: (n: number) => Date): { tools: string; counts: Counts }[] {
  const lists = answers.map((a, n) => ({ name: a.step.capability.split("/")[0], domain: "domain" in a.step.need ? a.step.need.domain : null, all: openings(a.step, a.data, a.about), further: Number(mapOpenings(SOURCE[a.step.capability as keyof typeof SOURCE] ?? "lever", a.data, a.about ? { ...a.about, board_confirmed: true } : null).left_out.on_further_pages ?? 0), at: at(n) })).filter((l) => l.domain && l.all.length), out: { tools: string; counts: Counts }[] = [];
  for (let i = 0; i < lists.length; i++) for (let j = i + 1; j < lists.length; j++) {
    const a = lists[i], b = lists[j];
    if (a.domain !== b.domain) continue;
    const both = repeatsAmong([...a.all, ...b.all].map(posting)).filter((r) => (r.kept < a.all.length) !== (r.repeated < a.all.length));
    const fresh = (l: typeof a, o: Opening) => !!o.posted_at && (l.at.getTime() - Date.parse(o.posted_at)) / 864e5 <= POSTING_WINDOW_DAYS;
    out.push({ tools: `${a.name} + ${b.name}`, counts: { first: a.all.length, second: b.all.length, first_unread_on_further_pages: a.further, second_unread_on_further_pages: b.further, same_vacancy: both.length, how_we_know: tally(both.map((r) => r.by)), first_from_last_30_days: a.all.filter((o) => fresh(a, o)).length, second_from_last_30_days: b.all.filter((o) => fresh(b, o)).length } });
  }
  return out;
}
/** `a 1, b.c 2` for the screen. Zeros and empty groups are left out. */
export const inWords = (c: Counts, at = ""): string => Object.entries(c).flatMap(([k, v]) => typeof v === "object" ? inWords(v, `${at}${k}.`) : v ? [`${at}${k}${v === true ? "" : ` ${v}`}`] : []).filter(Boolean).join(", ");
