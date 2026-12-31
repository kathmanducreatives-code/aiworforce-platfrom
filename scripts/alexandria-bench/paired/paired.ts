// THE 30-COMPANY PAIRED TEST: today's path against the path with Alexandria. Offline: it checks the lists, works out
// the most the test can cost, and scores results that were recorded. IT BUYS NOTHING AND CALLS NOBODY.
//
//   paired.ts --companies=companies.json                      are the 30 companies a fair choice, and what can it cost?
//   paired.ts --template=companies.json                       an empty truth sheet to fill in by hand (printed)
//   paired.ts --truth=a.json,b.json,settled.json --companies=companies.json    are the truth sheets usable?
//   paired.ts --score=results.json --truth=a.json,b.json,settled.json --companies=companies.json
//
// The limits below were fixed on 2026-12-31, before any result exists. Change them before the test or not at all.
// The runner that fills in the results: run.ts. How to fill in the files: docs/architecture/alexandria/QUALITY_BENCHMARK_PLAN.md

import { USD_PER_CREDIT } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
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
export interface Truth { id: string; /** Which company is meant, for the person filling this in. */ company?: string; website: Said<string>; country: Said<string>; size: Said<typeof SIZES[number]>; fits: boolean | "unknown"; /** Real events of the last 180 days. */ events: { what: string; date: string; link: string }[] }
export interface Sheet { filled_in_by: string; finished_on: string; saw_results: boolean; companies: Truth[] }
export const template = (cs: readonly Company[]): Sheet => ({ filled_in_by: "", finished_on: "", saw_results: false, companies: cs.map((c) => ({ id: c.id, company: `${c.name} (${c.industry.replace(/_/g, " ")}, ${c.outside_us ? "outside the US" : "US"})`, website: { value: "unknown", link: null }, country: { value: "unknown", link: null }, size: { value: "unknown", link: null }, fits: "unknown", events: [] })) });

const host = (u: string): string | null => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; } };
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
export const AGREEMENT = 0.8;

export function checkTruth(cs: readonly Company[], a: Sheet, b: Sheet, settled: Sheet, testOn?: string): { problems: string[]; agreement: Record<"website" | "country" | "size" | "fits", number> } {
  const problems: string[] = [];
  for (const [name, s] of [["first", a], ["second", b], ["settled", settled]] as const) {
    if (!s.filled_in_by.trim() || !isDay(s.finished_on)) problems.push(`${name}: name or date missing`);
    if (s.saw_results) problems.push(`${name}: filled in after seeing results, so it cannot be used`);
    if (testOn && isDay(s.finished_on) && s.finished_on > testOn) problems.push(`${name}: finished after the test`);
    const missing = cs.filter((c) => s.companies.filter((t) => t.id === c.id).length !== 1).map((c) => c.id); if (missing.length) problems.push(`${name}: not there once: ${missing.join(", ")}`);
    for (const t of s.companies) {
      for (const k of ["website", "country", "size"] as const) if (t[k].value !== "unknown" && !/^https:\/\//.test(t[k].link ?? "")) problems.push(`${name} ${t.id}: ${k} has no link`);
      if (t.website.value !== "unknown" && !host(t.website.value)) problems.push(`${name} ${t.id}: that website is not an address`);
      if (t.size.value !== "unknown" && !(SIZES as readonly string[]).includes(t.size.value)) problems.push(`${name} ${t.id}: unknown size "${t.size.value}"`);
      if (t.events.some((e) => !isDay(e.date) || !/^https:\/\//.test(e.link))) problems.push(`${name} ${t.id}: an event without a day or a link`);
    }
  }
  if (a.filled_in_by.trim().toLowerCase() === b.filled_in_by.trim().toLowerCase()) problems.push("both sheets are by one person");
  const share = (f: (t: Truth) => unknown) => { const pairs = cs.map((c) => [a, b].map((s) => s.companies.find((t) => t.id === c.id))).filter((p) => p[0] && p[1]); return pairs.length ? +(pairs.filter(([x, y]) => f(x!) === f(y!)).length / pairs.length).toFixed(2) : 0; };
  const agreement = { website: share((t) => t.website.value === "unknown" ? "unknown" : host(t.website.value)), country: share((t) => t.country.value.trim().toLowerCase()), size: share((t) => t.size.value), fits: share((t) => t.fits) };
  for (const [k, v] of Object.entries(agreement)) if (v < AGREEMENT) problems.push(`the two people agree on ${k} for only ${Math.round(v * 100)}%: the question is not clear enough to measure anything against`);
  return { problems, agreement };
}

// ── the score ──

export type Arm = "today" | "with_alexandria";
/** One statement shown to the two judges, mixed and without saying which path it came from. */
export interface Claim { id: string; /** A news event, an open job or an SEC filing. Today's path asks for news only, so the result is also shown for events alone. */ kind?: "event" | "opening" | "filing"; dated: boolean; /** Opening the source shows it. */ supported: boolean; /** Both would act on it. */ useful: boolean; /** Says what another claim about this company already said. */ repeats: string | null; /** The tools that brought it, any one of which was enough. */ tools: string[] }
export interface Result { id: string; arm: Arm; website: string | null; fits: boolean | "unknown"; claims: Claim[]; credits: number; held: number; usd: number; seconds: number; bought_twice: number; failures: { seen: number; labelled_right: number } }
export interface Results { tested_on: string; judges: string[]; judges_saw_the_path: boolean; results: Result[]; /** Credits per tool, for the decision tool by tool. */ credits_by_tool: Record<string, number>; /** Questions that are not about one of the 30 companies, judged on their own. */ asides?: Aside[] }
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

export function armScore(truth: readonly Truth[], rows: readonly Result[]) {
  const t = (id: string) => truth.find((x) => x.id === id)!, claims = rows.flatMap((r) => r.claims), once = claims.filter((c) => !c.repeats), good = once.filter((c) => c.supported && c.useful);
  const sites = rows.filter((r) => r.website && t(r.id).website.value !== "unknown"), slow = rows.map((r) => r.seconds).sort((a, b) => a - b), usd = rows.reduce((a, r) => a + r.usd, 0);
  return {
    website_right: sites.filter((r) => host(r.website!) === host(t(r.id).website.value)).length, website_wrong: sites.filter((r) => host(r.website!) !== host(t(r.id).website.value)).length,
    fits_wrongly: rows.filter((r) => r.fits === true && t(r.id).fits === false).length, fit_right: rows.filter((r) => r.fits !== "unknown" && r.fits === t(r.id).fits).length,
    claims: once.length, supported: ratio(once.filter((c) => c.supported).length, once.length), useful: ratio(good.length, once.length), useful_count: good.length, dated: ratio(once.filter((c) => c.dated).length, once.length),
    repeats_shown: claims.length - once.length, companies_with_something_useful: rows.filter((r) => r.claims.some((c) => !c.repeats && c.supported && c.useful)).length,
    usd: +usd.toFixed(4), usd_per_useful: ratio(usd, good.length), credits: rows.reduce((a, r) => a + r.credits, 0), held: rows.reduce((a, r) => a + r.held, 0), bought_twice: rows.reduce((a, r) => a + r.bought_twice, 0),
    slow_end_seconds: slow.length ? slow[Math.min(slow.length - 1, Math.ceil(slow.length * 0.95) - 1)] : 0, failures_mislabelled: rows.reduce((a, r) => a + r.failures.seen - r.failures.labelled_right, 0),
  };
}

export interface Line { measure: string; today: string; with_alexandria: string; limit: string; passed: boolean; /** Failing one of these ends the test. */ protects: boolean }
export function score(truth: readonly Truth[], r: Results) {
  const ids = (a: Arm) => r.results.filter((x) => x.arm === a).map((x) => x.id).sort(), problems: string[] = [];
  if (JSON.stringify(ids("today")) !== JSON.stringify(ids("with_alexandria"))) problems.push("the two paths were not run on the same companies");
  if (new Set(ids("today")).size !== ids("today").length) problems.push("a company was counted twice");
  if (r.results.some((x) => !truth.some((t) => t.id === x.id))) problems.push("a result has no truth");
  if (r.judges_saw_the_path) problems.push("the judges knew which path a claim came from");
  if (new Set(r.judges.map((j) => j.trim().toLowerCase()).filter(Boolean)).size < 2) problems.push("two judges are needed");
  if (problems.length) return { problems, lines: [], paired: null, events_alone: null, asides: [], tools: [], verdict: "not_usable" as const, a: null, b: null };
  const a = armScore(truth, r.results.filter((x) => x.arm === "today")), b = armScore(truth, r.results.filter((x) => x.arm === "with_alexandria"));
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
    const t = checkTruth(companies, sheets[0], sheets[1], sheets[2], results?.tested_on);
    console.log(t.problems.length ? `Truth sheets, problems:\n  ${t.problems.join("\n  ")}` : `The truth sheets are usable. Agreement: ${Object.entries(t.agreement).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(", ")}.`);
    if (t.problems.length) Deno.exit(1);
    if (results) {
      const s = score(sheets[2].companies, results);
      for (const p of s.problems) console.log(`problem: ${p}`);
      for (const l of s.lines) console.log(`${l.passed ? "ok  " : "MISS"} ${l.measure.padEnd(34)} ${l.today.padStart(8)} ${l.with_alexandria.padStart(8)}   ${l.limit}`);
      if (s.paired) console.log(`Companies with something useful only with Alexandria: ${s.paired.companies_gained}; only today: ${s.paired.companies_lost}. Chance alone would do this with probability ${s.paired.chance}.`);
      if (s.events_alone) console.log(`Counting news events alone, which both paths look for: ${s.events_alone.companies_gained} gained, ${s.events_alone.companies_lost} lost.`);
      for (const x of s.asides) console.log(`${x.question.padEnd(18)} ${x.arm.padEnd(16)} ${x.useful} useful of ${x.claims}, ${x.supported} supported, $${x.usd.toFixed(3)}`);
      for (const x of s.tools) console.log(`${x.keep ? "keep" : "drop"} ${x.tool.padEnd(44)} ${String(x.credits).padStart(5)} credits, ${x.useful} useful, ${x.only_from_it} from nowhere else`);
      console.log(VERDICT[s.verdict]);
    }
  } else if (results) { console.log("--score needs --truth."); Deno.exit(2); }
  Deno.exit(bad.length || !cost.fits_cap ? 1 : 0);
}
