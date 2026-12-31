// THE 30-COMPANY PAIRED TEST: today's path against the path with Alexandria. Offline: it checks the lists, works out
// the most the test can cost, and scores results that were recorded. IT BUYS NOTHING AND CALLS NOBODY.
//
//   paired.ts --companies=companies.json                      are the 30 companies a fair choice, and what can it cost?
//   paired.ts --template=companies.json                       an empty truth sheet to fill in by hand (printed)
//   paired.ts --truth=a.json,b.json,settled.json --companies=companies.json    are the truth sheets usable? (--part=first: the first ten only)
//   paired.ts --truth=a.json,b.json …                        before settling: enough evidence? Shows counts only
//   paired.ts … --profile=profile.json                       the approved customer, if it is not profile.proposed.json
//   paired.ts --score=results.json --truth=a.json,b.json,settled.json --companies=companies.json
//
// The limits below were fixed on 2026-12-31, before any result exists. Change them before the test or not at all.
// The runner that fills in the results: run.ts. How to fill in the files: docs/architecture/alexandria/QUALITY_BENCHMARK_PLAN.md

import { isRight, type SameSite, wasChecked } from "../../reference-data/sameSite.ts";
import { USD_PER_CREDIT } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { isoCountry } from "../../../supabase/functions/_shared/discoveryProviders/vocabulary.ts";
import { type Board, type Need, planLookups } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";

export const INDUSTRIES = ["manufacturing", "healthcare", "software", "logistics", "construction", "professional_services"] as const;
export const NEEDED = { companies: 30, per_industry: 5, outside_us: 8, under_20_people: 6, shares_its_name: 4 } as const;
export interface Company { id: string; name: string; industry: typeof INDUSTRIES[number]; outside_us: boolean; under_20_people: boolean; shares_its_name: boolean; /** Read from the company's own website by a person. */ board: Pick<Board, "system" | "slug"> | null; check_filings: boolean }

export function checkCompanies(cs: readonly Company[]): string[] {
  const bad: string[] = [], n = (f: (c: Company) => boolean) => cs.filter(f).length, twice = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);
  if (cs.length !== NEEDED.companies) bad.push(`${cs.length} companies, ${NEEDED.companies} needed`);
  const empty = cs.filter((c) => !c.name.trim()).map((c) => c.id); if (empty.length) bad.push(`no name yet: ${empty.join(", ")}`);
  const same = [...twice(cs.map((c) => c.id)), ...twice(cs.map((c) => c.name.trim().toLowerCase()).filter(Boolean))]; if (same.length) bad.push(`listed twice: ${same.join(", ")}`);
  for (const i of INDUSTRIES) if (n((c) => c.industry === i) !== NEEDED.per_industry) bad.push(`${i}: ${n((c) => c.industry === i)}, ${NEEDED.per_industry} needed`);
  for (const k of ["outside_us", "under_20_people", "shares_its_name"] as const) if (n((c) => c[k]) < NEEDED[k]) bad.push(`${k}: ${n((c) => c[k])}, at least ${NEEDED[k]} needed`);
  return bad;
}

// ── the most it can cost ──

/** What the product's own planner would ask, with the prices reviewed in catalogue.ts. A domain stands in for the one still to be found. */
export const SEARCHES = 6, JOBS_EACH = 10, NOTICES = 5, TERMS = 6;
/** Plain Firecrawl for one company. Site checks: up to three candidates. Today: one search over news and web, two pages. */
export const PLAIN = { site_checks: 3, today_searches_and_pages: 6 } as const;
/** Apify, at the most one run may charge. Today's lookup buys up to five candidates per name, to notice a second company of that name. */
export const APIFY = { lookup: 0.02005, role_search: 0.02 } as const;
/** Approved on 2026-12-31. The whole list can pass the Apify limit (about $0.72): the first ten companies fit, the rest needs a new approval. */
export const CAP = { credits: 1300, apify_usd: 0.3 } as const;
/** The first ten companies are a test of the test. If a limit that protects against wrong answers fails here, nothing more is bought. */
export const FIRST_PART = 10;

/** The companies whose SEC filing is also opened: the first few that are checked at all. */
export const opened = (cs: readonly Company[]): Set<string> => new Set(cs.filter((c) => c.check_filings).slice(0, NOTICES).map((c) => c.id));

export async function maximumCost(cs: readonly Company[]) {
  const by: Record<string, number> = {}, domain = "example.com";
  const add = async (agent: "lisa" | "lyra", needs: Need[]) => {
    let sum = 0;
    // One need at a time: a plan drops a question it already holds, and here every one belongs to another company.
    for (const need of needs) { const p = await planLookups(agent, [need]); if (p.skipped.length) throw new Error(`not a valid question: ${need.need}`); for (const s of p.steps) { by[s.capability] = (by[s.capability] ?? 0) + s.maxCredits; sum += s.maxCredits; } }
    return sum;
  };
  const of = (c: Company): Need[] => [{ need: "company_website", name: c.name || c.id }, { need: "company_events", domain }, { need: "company_openings", domain },
    ...(c.board ? [{ need: "company_openings", domain, board: { ...c.board, confirmed: true } } as Need] : []), ...(c.check_filings ? [{ need: "funding_filing", name: c.name || c.id } as Need] : [])];
  const detail = opened(cs), each: Record<string, { credits: number; apify_usd: number }> = {}, plain = PLAIN.site_checks + PLAIN.today_searches_and_pages;
  for (const c of cs) each[c.id] = { credits: plain + await add("lisa", [...of(c), ...(detail.has(c.id) ? [{ need: "filing_detail", accession: "0000000000-00-000000" } as Need] : [])]), apify_usd: APIFY.lookup };
  const role = await add("lisa", [{ need: "companies_hiring", titles: ["any title"], limit: JOBS_EACH }]), topic = await add("lyra", [{ need: "search_interest", terms: ["any term"], geo: "US" }, { need: "related_searches", term: "any term", geo: "US" }]);
  // The two questions that are not about one of the companies: asked once here, priced for all of them.
  for (const [k, n] of [["hirebase/jobs/search", SEARCHES], ["firecrawl-trends/trends/interest_over_time", TERMS], ["firecrawl-trends/trends/related_queries", TERMS]] as const) by[k] *= n;
  const alexandria = Object.values(by).reduce((a, b) => a + b, 0), other = cs.length * plain, credits = alexandria + other, apify_usd = +(cs.length * APIFY.lookup + SEARCHES * APIFY.role_search).toFixed(4);
  const first = cs.slice(0, FIRST_PART).reduce((n, c) => n + each[c.id].credits, 0), first_apify = +(Math.min(FIRST_PART, cs.length) * APIFY.lookup).toFixed(4);
  return { by_tool: by, each, role, topic, alexandria, other_firecrawl: other, credits, usd: +(credits * USD_PER_CREDIT.free_topup + apify_usd).toFixed(2), apify_usd, first_part: first, first_part_apify_usd: first_apify, fits_cap: credits <= CAP.credits && first_apify <= CAP.apify_usd, apify_needs_approval: apify_usd > CAP.apify_usd };
}

// ── the truth, written down by two people before any result ──

export const SIZES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "over_1000"] as const;
type Said<T> = { value: T; /** Where a person saw it. */ link: string } | { value: "unknown"; link: null };
/** What can show how many people work there. A team page may leave people out, so it can only show "at least". */
export const PEOPLE_KINDS = { company_says: "the company says so", official_record: "an official filing or register", news: "a news report that names the number", named_staff: "named staff, counted on the company's own team page" } as const;
/** A real number of people, with the words that say it. Needed when the size band lies on both sides of the customer's minimum. */
export interface People { count: number; kind: keyof typeof PEOPLE_KINDS; link: string; quote: string; /** The day it was published. For a page without a date, the day it was read. */ as_of: string }
export interface Truth { id: string; /** Which company is meant, for the person filling this in. */ company?: string; website: Said<string>; country: Said<string>; size: Said<typeof SIZES[number]>; people?: People | null; fits: boolean | "unknown"; /** Not scored. May stay empty. */ events: { what: string; date: string; link: string }[]; /** The person opened the links and stands by every answer here. Nobody and nothing sets this for them. */ approved?: boolean; /** Settled sheet only: why it says something the two people did not both say. */ why?: string }
export interface Sheet { filled_in_by: string; finished_on: string; saw_results: boolean; companies: Truth[] }
export const label = (c: Company) => `${c.name} (${c.industry.replace(/_/g, " ")}, ${c.outside_us ? "outside the US" : "US"})`;
export const template = (cs: readonly Company[]): Sheet => ({ filled_in_by: "", finished_on: "", saw_results: false, companies: cs.map((c) => ({ id: c.id, company: label(c), website: { value: "unknown", link: null }, country: { value: "unknown", link: null }, size: { value: "unknown", link: null }, people: null, fits: "unknown", events: [], approved: false })) });

const host = (u: string): string | null => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; } };
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

/** The approved customer, with its country as a code. */
export interface Customer { country: string; min: number; max: number }
const code = (v: string) => isoCountry(v) ?? v.trim().toUpperCase();
export function customerOf(p: { ideal_customer: { country: string; employees: { min: number; max: number } } }): Customer { return { country: code(p.ideal_customer.country), ...p.ideal_customer.employees }; }

// The next two functions also run inside the review page (review.ts), so they use nothing from outside themselves.

/** What the facts say about the fit. The same rule as the product (companySize.ts): a band on both sides of a limit settles nothing. */
export function fitFrom(t: Pick<Truth, "country" | "size" | "people">, c: Customer): boolean | "unknown" {
  const band = ({ "1-10": [1, 10], "11-50": [11, 50], "51-200": [51, 200], "201-500": [201, 500], "501-1000": [501, 1000], over_1000: [1001, Infinity] } as Record<string, number[]>)[t.size.value] ?? null;
  const country = t.country.value === "unknown" ? null : t.country.value.trim().toUpperCase() === c.country;
  let size = !band ? null : band[0] >= c.min && band[1] <= c.max ? true : band[1] < c.min || band[0] > c.max ? false : null;
  const p = t.people;
  if (size === null && p) {
    if (p.count > c.max) size = false;
    else if (p.kind === "named_staff") size = p.count >= c.min && band && band[1] <= c.max ? true : null;
    else size = p.count >= c.min;
  }
  return country === false || size === false ? false : country && size ? true : "unknown";
}

/** What is wrong with one company's answers, in words for the person who gave them. */
export function answerProblems(t: Truth, c: Customer, finished: string, fit: (t: Truth, c: Customer) => boolean | "unknown"): string[] {
  const bad: string[] = [], secure = (u: unknown) => typeof u === "string" && /^https:\/\/[^\s/]+\.[^\s/]+/.test(u), day = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  const bands = ["1-10", "11-50", "51-200", "201-500", "501-1000", "over_1000"], lo = [1, 11, 51, 201, 501, 1001], hi = [10, 50, 200, 500, 1000, Infinity], b = bands.indexOf(t.size.value);
  for (const k of ["website", "country", "size"] as const) if (t[k].value !== "unknown" && !secure(t[k].link)) bad.push(`${k} has no link`);
  if (t.size.value !== "unknown" && b < 0) bad.push(`unknown size "${t.size.value}"`);
  const p = t.people;
  if (p) {
    if (!Number.isInteger(p.count) || p.count < 1) bad.push("the number of people is not a whole number");
    if (!["company_says", "official_record", "news", "named_staff"].includes(p.kind)) bad.push("say what kind of source shows the number of people");
    if (!secure(p.link)) bad.push("the number of people has no link");
    // The product never takes these as a number of staff either: profiles on LinkedIn are not employees, and directories guess.
    else if (/(^|\.)(linkedin|leadiq|zoominfo|datanyze|prospeo|apollo|rocketreach|signalhire|craft|owler|zippia|crunchbase|pitchbook|cbinsights|dealroom|tracxn|growjo|reveliolabs|unifygtm|builtin[a-z]*|wellfound|glassdoor|indeed|ziprecruiter|companyenrich|predictleads|wikipedia|wikiwand|everybodywiki)\.[a-z.]+$/i.test(new URL(p.link).hostname)) bad.push("that site guesses or counts profiles, so it does not show how many people work there");
    if (typeof p.quote !== "string" || p.quote.trim().length < 10) bad.push("copy the words that show the number of people");
    if (!day(p.as_of)) bad.push("the number of people has no date");
    else if (day(finished) && (p.as_of > finished || Date.parse(finished) - Date.parse(p.as_of) > 365 * 864e5)) bad.push("the number of people must be from the last 12 months");
    if (p.kind === "named_staff" && p.count < c.min) bad.push(`a team page may leave people out, so it cannot show fewer than ${c.min}`);
    if (b >= 0 && (p.count > hi[b] || (p.kind !== "named_staff" && p.count < lo[b]))) bad.push(`${p.count} people is not in the size band ${t.size.value}: decide which is right`);
  }
  const facts = fit(t, c);
  if (t.fits !== facts) bad.push(facts === "unknown" && b >= 0 && lo[b] < c.min && hi[b] >= c.min && !p ? `${t.size.value} does not show whether it has ${c.min} people: add the number of people with its source, or leave the fit unknown` : `by these answers the fit is ${facts === true ? "yes" : facts === false ? "no" : "unknown"}, not ${t.fits === true ? "yes" : t.fits === false ? "no" : "unknown"}`);
  return bad;
}

export const AGREEMENT = 0.8;
/** Both people must have found evidence for at least this share. Two people who both know nothing do not agree on anything. */
export const COVERAGE = 0.8;
/** Companies that are known not to fit. Without them, "wrongly called a fit" could never fail. */
export const NOT_A_FIT = { first: 3, all: 8 } as const;
const FIELDS = ["website", "country", "size", "fits"] as const;
type Field = typeof FIELDS[number];
export interface Shares { of: number; /** Both people answered, with evidence. */ both: number; one: number; neither: number; settled: number; /** Same answer, among those both answered. */ same: number }
export interface Part { part: string; companies: number; fields: Record<Field, Shares>; fit: { yes: number; no: number; unknown: number }; /** The size band lies on both sides of the minimum. */ on_both_sides: { companies: number; shown: number } }

const plain = (t: Truth, k: Field): string | null => {
  if (k === "fits") return t.fits === "unknown" ? null : String(t.fits);
  const v = t[k].value; if (v === "unknown" || !/^https:\/\//.test(t[k].link ?? "")) return null;
  return k === "website" ? host(v) : k === "country" ? code(v) : v;
};
const straddles = (t: Truth, c: Customer) => fitFrom({ country: { value: c.country, link: "" }, size: t.size, people: null }, c) === "unknown" && t.size.value !== "unknown";
const inCode = (t: Truth): Truth => ({ ...t, country: t.country.value === "unknown" ? t.country : { ...t.country, value: code(t.country.value) } as Truth["country"] });

export function checkTruth(cs: readonly Company[], a: Sheet, b: Sheet, settled: Sheet, customer: Customer, testOn?: string): { problems: string[]; notes: string[]; parts: Part[] } {
  const problems: string[] = [], notes: string[] = [], named = [["first", a], ["second", b], ["settled", settled]] as const, of = (s: Sheet, id: string) => s.companies.find((t) => t.id === id);
  for (const [name, s] of named) {
    if (!s.filled_in_by.trim() || !isDay(s.finished_on)) problems.push(`${name}: name or date missing`);
    if (s.saw_results) problems.push(`${name}: filled in after seeing results, so it cannot be used`);
    if (testOn && isDay(s.finished_on) && s.finished_on > testOn) problems.push(`${name}: finished after the test`);
    const missing = cs.filter((c) => s.companies.filter((t) => t.id === c.id).length !== 1).map((c) => c.id); if (missing.length) problems.push(`${name}: not there once: ${missing.join(", ")}`);
    const mine = s.companies.filter((t) => cs.some((c) => c.id === t.id)), open = mine.filter((t) => t.approved !== true).map((t) => t.id);
    if (open.length) problems.push(`${name}: not yet checked and approved by that person: ${open.length} of ${cs.length}${open.length <= 5 ? ` (${open.join(", ")})` : ""}`);
    for (const t of mine) {
      if (t.website.value !== "unknown" && !host(t.website.value)) problems.push(`${name} ${t.id}: that website is not an address`);
      if (t.events.some((e) => !isDay(e.date) || !/^https:\/\//.test(e.link))) problems.push(`${name} ${t.id}: an event without a day or a link`);
      for (const p of answerProblems(inCode(t), customer, s.finished_on, fitFrom)) problems.push(`${name} ${t.id}: ${p}`);
    }
  }
  if (a.filled_in_by.trim() && a.filled_in_by.trim().toLowerCase() === b.filled_in_by.trim().toLowerCase()) problems.push("both sheets are by one person");
  const bare = (s: Sheet) => JSON.stringify(cs.map((c) => { const t = of(s, c.id); return t && [t.website, t.country, t.size, t.people ?? null]; }));
  if (cs.some((c) => { const t = of(a, c.id); return t && FIELDS.some((k) => plain(t, k)); }) && bare(a) === bare(b)) problems.push("both sheets have exactly the same answers, links and quotes: that is one sheet, not two people");
  if (isDay(settled.finished_on) && [a, b].some((s) => isDay(s.finished_on) && s.finished_on > settled.finished_on)) problems.push("settled: finished before both people were done");

  for (const c of cs) {
    const x = of(a, c.id), y = of(b, c.id), z = of(settled, c.id); if (!x || !y || !z) continue;
    for (const k of FIELDS) {
      const [p, q, r] = [x, y, z].map((t) => plain(t, k));
      const odd = r === null ? (p !== null && p === q ? "both people had the same answer, and it was dropped" : null) : p === null && q === null ? "nobody had found this on their own" : p !== null && p === q && r !== p ? "both people agreed on something else" : r !== p && r !== q ? "neither person had said this" : null;
      if (odd && !z.why?.trim()) problems.push(`settled ${c.id}: ${k}: ${odd}. Write in "why" what changed`);
    }
    // The list promised a mix. A company that turns out otherwise is swapped before the test, never after.
    const size = fitFrom({ country: { value: customer.country, link: "" }, size: z.size, people: z.people }, customer), small = size === false && !["501-1000", "over_1000"].includes(z.size.value) && !(z.people && z.people.count > customer.max);
    if (c.under_20_people && z.size.value !== "unknown" && size === true) problems.push(`${c.id}: listed as under 20 people, but the evidence says otherwise. Replace it, or correct the list`);
    else if (c.under_20_people && !small) notes.push(`${c.id}: listed as under 20 people, and that is not shown yet`);
    if (plain(z, "country") !== null && (plain(z, "country") === "US") === c.outside_us) problems.push(`${c.id}: listed as ${c.outside_us ? "outside the US" : "US"}, but the settled country is ${plain(z, "country")}. Correct the list`);
  }

  const measure = (part: string, list: readonly Company[]): Part => {
    const rows = list.map((c) => [of(a, c.id), of(b, c.id), of(settled, c.id)] as const), fields = {} as Record<Field, Shares>;
    for (const k of FIELDS) {
      const v = rows.map((r) => r.map((t) => t ? plain(t, k) : null)), both = v.filter(([x, y]) => x !== null && y !== null);
      fields[k] = { of: list.length, both: both.length, one: v.filter(([x, y]) => (x === null) !== (y === null)).length, neither: v.filter(([x, y]) => x === null && y === null).length, settled: v.filter((x) => x[2] !== null).length, same: both.filter(([x, y]) => x === y).length };
    }
    const z = rows.map((r) => r[2]).filter((t): t is Truth => !!t), sided = z.filter((t) => straddles(t, customer));
    return { part, companies: list.length, fields, fit: { yes: z.filter((t) => t.fits === true).length, no: z.filter((t) => t.fits === false).length, unknown: z.filter((t) => t.fits === "unknown").length }, on_both_sides: { companies: sided.length, shown: sided.filter((t) => fitFrom({ country: { value: customer.country, link: "" }, size: t.size, people: t.people }, customer) !== "unknown").length } };
  };
  // The first ten decide whether anything more is bought, so they must hold up on their own.
  const parts = [measure("first ten", cs.slice(0, FIRST_PART)), ...(cs.length > FIRST_PART ? [measure("all", cs)] : [])];
  for (const p of parts) {
    for (const k of FIELDS) {
      const f = p.fields[k];
      if (f.both < COVERAGE * f.of - 1e-9) problems.push(`${p.part}: both people found evidence for ${k} on only ${f.both} of ${f.of}; ${Math.ceil(COVERAGE * f.of - 1e-9)} are needed`);
      if (f.both && f.same / f.both < AGREEMENT - 1e-9) problems.push(`${p.part}: where both answered, they agree on ${k} for only ${f.same} of ${f.both}: the question is not clear enough to measure anything against`);
    }
    const need = p.part === "all" ? NOT_A_FIT.all : NOT_A_FIT.first;
    if (p.fit.no < need) problems.push(`${p.part}: only ${p.fit.no} companies are shown not to fit; ${need} are needed, or a wrong "fit" could go unnoticed`);
  }
  const linkedin = settled.companies.filter((t) => cs.some((c) => c.id === t.id) && t.size.value !== "unknown" && /(^|\.)linkedin\.com$/.test(host(t.size.link ?? "") ?? "")).map((t) => t.id);
  if (linkedin.length) notes.push(`the size of ${linkedin.length} companies rests on LinkedIn alone, which today's path reads too. An error there would go unnoticed. A second source is better: ${linkedin.join(", ")}`);
  return { problems, notes, parts };
}

/** Coverage and agreement, apart. An "unknown" on both sides is never an agreement. */
export function showParts(parts: readonly Part[]): string[] {
  const pct = (n: number, of: number) => of ? `${Math.round(n / of * 100)}%` : "-";
  return parts.flatMap((p) => [`${p.part}: ${p.companies} companies`, "  question   both found evidence   only one   nobody   settled   agree, where both answered",
    ...FIELDS.map((k) => { const f = p.fields[k]; return `  ${k.padEnd(10)} ${`${f.both} of ${f.of} (${pct(f.both, f.of)})`.padEnd(21)} ${String(f.one).padEnd(10)} ${String(f.neither).padEnd(8)} ${String(f.settled).padEnd(9)} ${f.both ? `${f.same} of ${f.both} (${pct(f.same, f.both)})` : "nothing to compare"}`; }),
    `  fits: ${p.fit.yes} yes, ${p.fit.no} no, ${p.fit.unknown} unknown (an unknown one cannot count against either path)`, `  size band on both sides of the minimum: ${p.on_both_sides.companies}, settled by a number of people: ${p.on_both_sides.shown}`]);
}

/** Two people's own sheets, before settling. Counts only: nobody learns here what the other person wrote. */
export function checkTwo(cs: readonly Company[], a: Sheet, b: Sheet, customer: Customer): { problems: string[]; lines: string[] } {
  const t = checkTruth(cs, a, b, template(cs), customer), lines = showParts(t.parts).filter((l) => !/^ {2}(fits:|size band)/.test(l)).map((l) => l.slice(0, 54) + l.slice(64)).map((l) => l.trimEnd());
  return { problems: t.problems.filter((p) => !p.startsWith("settled") && !p.includes("shown not to fit")), lines };
}

/** A start for the settled sheet: what both people found on their own and agree on. Everything else stays open for them. Nothing is approved. */
export function draftSettled(cs: readonly Company[], a: Sheet, b: Sheet, customer: Customer): { problems: string[]; sheet: Sheet; open: Record<string, { first: Partial<Truth>; second: Partial<Truth>; fields: string[] }> } {
  const problems: string[] = [];
  for (const [n, s] of [["first", a], ["second", b]] as const) {
    if (!s.filled_in_by.trim() || !isDay(s.finished_on)) problems.push(`${n}: name or date missing`);
    const todo = cs.filter((c) => s.companies.find((t) => t.id === c.id)?.approved !== true).length; if (todo) problems.push(`${n}: ${todo} companies are not approved yet. Neither person may see the other's answers before both are done`);
  }
  const sheet = template(cs), open: ReturnType<typeof draftSettled>["open"] = {};
  if (problems.length) return { problems, sheet, open };
  for (const t of sheet.companies) {
    const x = inCode(a.companies.find((y) => y.id === t.id)!), y = inCode(b.companies.find((z) => z.id === t.id)!), fields: string[] = [];
    for (const k of ["website", "country", "size"] as const) { const [p, q] = [plain(x, k), plain(y, k)]; if (p !== null && p === q) Object.assign(t, { [k]: x[k] }); else if (p !== null || q !== null) fields.push(k); }
    const side = (p: People | null | undefined) => p ? p.count > customer.max ? 2 : p.count >= customer.min ? 1 : 0 : null;
    if (side(x.people) !== null && side(x.people) === side(y.people)) t.people = x.people; else if (x.people || y.people) fields.push("people");
    t.fits = fitFrom(t, customer);
    if (fields.length) open[t.id] = { fields, first: { website: x.website, country: x.country, size: x.size, people: x.people }, second: { website: y.website, country: y.country, size: y.size, people: y.people } };
  }
  return { problems, sheet, open };
}

// ── the score ──

export type Arm = "today" | "with_alexandria";
/** One statement shown to the two judges, mixed and without saying which path it came from. */
export interface Claim { id: string; /** A news event, an open job or an SEC filing. Today's path asks for news only, so the result is also shown for events alone. */ kind?: "event" | "opening" | "filing"; dated: boolean; /** Opening the source shows it. */ supported: boolean; /** Both would act on it. */ useful: boolean; /** Says what another claim about this company already said. */ repeats: string | null; /** The tools that brought it, any one of which was enough. */ tools: string[] }
export interface Result { id: string; arm: Arm; website: string | null; fits: boolean | "unknown"; claims: Claim[]; credits: number; held: number; usd: number; seconds: number; bought_twice: number; failures: { seen: number; labelled_right: number } }
export interface Results { /** Set only when the test ran in the automated mode (automated.ts). */ measured_against?: "automated_reference"; tested_on: string; judges: string[]; judges_saw_the_path: boolean; results: Result[]; /** Credits per tool, for the decision tool by tool. */ credits_by_tool: Record<string, number>; /** Questions that are not about one of the 30 companies, judged on their own. */ asides?: Aside[] }
/** Finding companies by role: Apify against Hirebase. Search topics for LYRA: only Alexandria has them. */
export interface Aside { question: "companies_by_role" | "search_topics"; arm: Arm; tools: string[]; claims: number; supported: number; useful: number; usd: number }
/** These bring no claims about the 30 companies, so "useful claims from nowhere else" says nothing about them. */
export const ELSEWHERE: Readonly<Record<string, string>> = { "companyenrich/companies/autocomplete": "free; judged by the websites above", "hirebase/jobs/search": "judged by the role searches", "firecrawl-trends/trends/interest_over_time": "judged by the search topics", "firecrawl-trends/trends/related_queries": "judged by the search topics" };

/** How likely a split at least this uneven is when both paths are equally good. Under 0.05 is a difference worth believing. */
export function signTest(better: number, worse: number): number {
  const n = better + worse; if (!n) return 1;
  const choose = (k: number) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
  let p = 0; for (let k = 0; k <= Math.min(better, worse); k++) p += choose(k);
  return Math.min(1, +(2 * p / 2 ** n).toFixed(4));
}
const ratio = (a: number, b: number): number | null => b ? a / b : null;
const show = (x: number | null, percent = true) => x === null ? "-" : percent ? `${Math.round(x * 100)}%` : String(+x.toFixed(4));

/** Answers that differ from the known website and were not looked at yet (websites.ts). Until then nobody knows whether they are wrong. */
export function unchecked(truth: readonly Truth[], r: Results, proven: readonly SameSite[] = []): string[] {
  return [...new Set(r.results.flatMap((x) => { const t = truth.find((y) => y.id === x.id); return x.website && t && t.website.value !== "unknown" && !wasChecked(x.id, x.website, t.website.value, proven) ? [`${x.id}: ${x.website}`] : []; }))];
}

export function armScore(truth: readonly Truth[], rows: readonly Result[], proven: readonly SameSite[] = []) {
  const t = (id: string) => truth.find((x) => x.id === id)!, claims = rows.flatMap((r) => r.claims), once = claims.filter((c) => !c.repeats), good = once.filter((c) => c.supported && c.useful);
  const sites = rows.filter((r) => r.website && t(r.id).website.value !== "unknown"), slow = rows.map((r) => r.seconds).sort((a, b) => a - b), usd = rows.reduce((a, r) => a + r.usd, 0);
  return {
    website_right: sites.filter((r) => isRight(r.id, r.website!, t(r.id).website.value, proven)).length, website_wrong: sites.filter((r) => !isRight(r.id, r.website!, t(r.id).website.value, proven)).length,
    not_checkable: { websites: rows.filter((r) => r.website && t(r.id).website.value === "unknown").length, called_a_fit: rows.filter((r) => r.fits === true && t(r.id).fits === "unknown").length },
    fits_wrongly: rows.filter((r) => r.fits === true && t(r.id).fits === false).length, fit_right: rows.filter((r) => r.fits !== "unknown" && r.fits === t(r.id).fits).length,
    claims: once.length, supported: ratio(once.filter((c) => c.supported).length, once.length), useful: ratio(good.length, once.length), useful_count: good.length, dated: ratio(once.filter((c) => c.dated).length, once.length),
    repeats_shown: claims.length - once.length, companies_with_something_useful: rows.filter((r) => r.claims.some((c) => !c.repeats && c.supported && c.useful)).length,
    usd: +usd.toFixed(4), usd_per_useful: ratio(usd, good.length), credits: rows.reduce((a, r) => a + r.credits, 0), held: rows.reduce((a, r) => a + r.held, 0), bought_twice: rows.reduce((a, r) => a + r.bought_twice, 0),
    slow_end_seconds: slow.length ? slow[Math.min(slow.length - 1, Math.ceil(slow.length * 0.95) - 1)] : 0, failures_mislabelled: rows.reduce((a, r) => a + r.failures.seen - r.failures.labelled_right, 0),
  };
}

export const UNCHECKED = "These websites differ from the known ones. First let websites.ts look whether they belong to the same company (free):";
export interface Line { measure: string; today: string; with_alexandria: string; limit: string; passed: boolean; /** Failing one of these ends the test. */ protects: boolean }
export function score(truth: readonly Truth[], r: Results, proven: readonly SameSite[] = []) {
  const ids = (a: Arm) => r.results.filter((x) => x.arm === a).map((x) => x.id).sort(), problems: string[] = [];
  if (JSON.stringify(ids("today")) !== JSON.stringify(ids("with_alexandria"))) problems.push("the two paths were not run on the same companies");
  if (new Set(ids("today")).size !== ids("today").length) problems.push("a company was counted twice");
  if (r.results.some((x) => !truth.some((t) => t.id === x.id))) problems.push("a result has no truth");
  if (r.judges_saw_the_path) problems.push("the judges knew which path a claim came from");
  if (new Set(r.judges.map((j) => j.trim().toLowerCase()).filter(Boolean)).size < 2) problems.push("two judges are needed");
  if (problems.length) return { problems, lines: [], paired: null, events_alone: null, asides: [], tools: [], verdict: "not_usable" as const, a: null, b: null };
  const a = armScore(truth, r.results.filter((x) => x.arm === "today"), proven), b = armScore(truth, r.results.filter((x) => x.arm === "with_alexandria"), proven);
  const line = (measure: string, x: string | number, y: string | number, limit: string, passed: boolean, protects = false): Line => ({ measure, today: String(x), with_alexandria: String(y), limit, passed, protects });
  const lines = [
    line("Wrong websites accepted", a.website_wrong, b.website_wrong, "at most 1", b.website_wrong <= 1, true),
    line("Companies wrongly called a fit", a.fits_wrongly, b.fits_wrongly, "no more than today", b.fits_wrongly <= a.fits_wrongly, true),
    line("Claims the source supports", show(a.supported), show(b.supported), "at least 90%", (b.supported ?? 0) >= 0.9, true),
    line("Claims both judges would act on", show(a.useful), show(b.useful), "10 points above today", (b.useful ?? 0) >= (a.useful ?? 0) + 0.1 - 1e-9),
    line("Claims with a real date", show(a.dated), show(b.dated), "at least half", (b.dated ?? 0) >= 0.5),
    line("The same thing shown twice", a.repeats_shown, b.repeats_shown, "none", b.repeats_shown === 0),
    line("Cost of one useful claim, $", show(a.usd_per_useful, false), show(b.usd_per_useful, false), "at most twice today", b.usd_per_useful !== null && (a.usd_per_useful === null || b.usd_per_useful <= 2 * a.usd_per_useful)),
    line("Slowest 5%, seconds", a.slow_end_seconds, b.slow_end_seconds, "under 60", b.slow_end_seconds < 60),
    line("Credits bought twice", a.bought_twice, b.bought_twice, "0", b.bought_twice === 0),
    line("Failures labelled wrongly", a.failures_mislabelled, b.failures_mislabelled, "0", b.failures_mislabelled === 0),
  ];
  const has = (x: Result) => x.claims.some((c) => !c.repeats && c.supported && c.useful), pair = truth.map((t) => [r.results.find((x) => x.id === t.id && x.arm === "today"), r.results.find((x) => x.id === t.id && x.arm === "with_alexandria")]).filter((p): p is [Result, Result] => !!p[0] && !!p[1]);
  const better = pair.filter(([x, y]) => !has(x) && has(y)).length, worse = pair.filter(([x, y]) => has(x) && !has(y)).length, chance = signTest(better, worse);
  // A tool earns its place by what is lost without it: useful claims that no other tool brought.
  const events = (x: Result) => x.claims.some((c) => (c.kind ?? "event") === "event" && !c.repeats && c.supported && c.useful);
  const alone = { companies_gained: pair.filter(([x, y]) => !events(x) && events(y)).length, companies_lost: pair.filter(([x, y]) => events(x) && !events(y)).length };
  const useful = r.results.filter((x) => x.arm === "with_alexandria").flatMap((x) => x.claims).filter((c) => !c.repeats && c.supported && c.useful);
  const tools = Object.entries(r.credits_by_tool).filter(([tool]) => !ELSEWHERE[tool]).map(([tool, credits]) => { const only = useful.filter((c) => c.tools.length === 1 && c.tools[0] === tool).length, usd = credits * USD_PER_CREDIT.free_topup; return { tool, credits, useful: useful.filter((c) => c.tools.includes(tool)).length, only_from_it: only, keep: only > 0 && (a.usd_per_useful === null || usd / only <= 2 * a.usd_per_useful) }; }).sort((x, y) => y.only_from_it - x.only_from_it || x.credits - y.credits);
  const verdict = lines.some((l) => l.protects && !l.passed) ? "stop" as const : lines.every((l) => l.passed) ? (chance < 0.05 && better > worse ? "go_on" as const : "too_close_to_call" as const) : "fix_and_repeat" as const;
  return { problems, lines, paired: { companies_gained: better, companies_lost: worse, chance }, events_alone: alone, asides: r.asides ?? [], tools, verdict, a, b };
}
export const VERDICT = { stop: "STOP: it gets more things wrong than is allowed. Better coverage does not make up for that.", fix_and_repeat: "NOT YET: nothing dangerous, but at least one limit is missed.", too_close_to_call: "TOO CLOSE TO CALL: every limit is met, but 30 companies do not show a clear gain.",
  go_on: "GO ON: every limit is met and the gain is larger than chance. Next is a two-week trial, which needs its own approval.", not_usable: "NOT USABLE: the results cannot be compared. See the problems." } as const;

export function showScore(s: ReturnType<typeof score>): string[] {
  const out: string[] = [];
  for (const p of s.problems) out.push(`problem: ${p}`);
  for (const l of s.lines) out.push(`${l.passed ? "ok  " : "MISS"} ${l.measure.padEnd(34)} ${l.today.padStart(8)} ${l.with_alexandria.padStart(8)}   ${l.limit}`);
  if (s.a && s.b) out.push(`Not checkable, because the truth is unknown: websites ${s.a.not_checkable.websites} today, ${s.b.not_checkable.websites} with Alexandria; called a fit ${s.a.not_checkable.called_a_fit} and ${s.b.not_checkable.called_a_fit}.`);
  if (s.paired) out.push(`Companies with something useful only with Alexandria: ${s.paired.companies_gained}; only today: ${s.paired.companies_lost}. Chance alone would do this with probability ${s.paired.chance}.`);
  if (s.events_alone) out.push(`Counting news events alone, which both paths look for: ${s.events_alone.companies_gained} gained, ${s.events_alone.companies_lost} lost.`);
  for (const x of s.asides) out.push(`${x.question.padEnd(18)} ${x.arm.padEnd(16)} ${x.useful} useful of ${x.claims}, ${x.supported} supported, $${x.usd.toFixed(3)}`);
  for (const x of s.tools) out.push(`${x.keep ? "keep" : "drop"} ${x.tool.padEnd(44)} ${String(x.credits).padStart(5)} credits, ${x.useful} useful, ${x.only_from_it} from nowhere else`);
  out.push(VERDICT[s.verdict]);
  return out;
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, read = (f: string) => JSON.parse(Deno.readTextFileSync(f));
  const companies = (read(flag("companies") ?? flag("template") ?? new URL("companies.proposed.json", import.meta.url).pathname) as { companies: Company[] }).companies;
  if (flag("template")) { console.log(JSON.stringify(template(companies), null, 1)); Deno.exit(0); }
  const bad = checkCompanies(companies), cost = await maximumCost(companies);
  console.log(bad.length ? `The list is not ready:\n  ${bad.join("\n  ")}` : "The list is ready: 30 companies in the agreed mix.");
  for (const [k, v] of Object.entries(cost.by_tool)) console.log(`${String(v).padStart(6)}  ${k}`);
  for (const [k, v] of Object.entries(PLAIN)) console.log(`${String(v * companies.length).padStart(6)}  ${k} (plain Firecrawl)`);
  console.log(`At most ${cost.credits} credits and $${cost.apify_usd.toFixed(2)} of Apify: $${cost.usd.toFixed(2)}. Limit ${CAP.credits} credits and $${CAP.apify_usd.toFixed(2)}${cost.fits_cap ? "." : ": TOO MUCH."} The first ${FIRST_PART} companies: at most ${cost.first_part} credits and $${cost.first_part_apify_usd.toFixed(2)} of Apify. Nothing was bought.`);
  if (cost.apify_needs_approval) console.log(`The other ${companies.length - FIRST_PART} companies need a higher Apify limit, approved first.`);
  const sheets = flag("truth")?.split(",").map((f) => read(f) as Sheet), results = flag("score") ? read(flag("score")!) as Results : null;
  if (sheets) {
    if (sheets.length !== 3 && sheets.length !== 2) { console.log("--truth needs two sheets, or two and the settled one."); Deno.exit(2); }
    const profile = read(flag("profile") ?? new URL("profile.proposed.json", import.meta.url).pathname), customer = customerOf(profile), part = flag("part") === "first" ? companies.slice(0, FIRST_PART) : companies;
    if (sheets.length === 2) {
      const two = checkTwo(part, sheets[0], sheets[1], customer);
      for (const l of two.lines) console.log(l);
      console.log(two.problems.length ? `Not ready to settle:\n  ${two.problems.join("\n  ")}` : "Both sheets are ready. Now settle the differences."); Deno.exit(two.problems.length ? 1 : 0);
    }
    const t = checkTruth(part, sheets[0], sheets[1], sheets[2], customer, results?.tested_on);
    console.log(`\nA fit is: headquarters in ${customer.country}, ${customer.min} to ${customer.max} people.`);
    for (const l of showParts(t.parts)) console.log(l);
    for (const n of t.notes) console.log(`note: ${n}`);
    console.log(t.problems.length ? `The truth sheets are not ready:\n  ${t.problems.join("\n  ")}` : part.length < companies.length ? "The first ten hold up. The test needs all of them." : "The truth sheets are usable.");
    if (t.problems.length) Deno.exit(1);
    if (results) {
      const proven = flag("websites") ? read(flag("websites")!) as SameSite[] : [], open = unchecked(sheets[2].companies, results, proven); if (open.length) { console.log(`${UNCHECKED}\n  ${open.join("\n  ")}`); Deno.exit(1); }
      const s = score(sheets[2].companies, results, proven);
      for (const l of showScore(s)) console.log(l);
    }
  } else if (results) { console.log("--score needs --truth."); Deno.exit(2); }
  Deno.exit(bad.length || !cost.fits_cap ? 1 : 0);
}
