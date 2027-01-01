// WHAT THE SAVED ANSWERS SHOW BEFORE ANYBODY JUDGES THEM. Free: it reads out/test.json on this computer and opens public
// pages. No key, no paid request, no AI. Nothing here is a judge's answer, and nothing here is saved as one.
//
//   evaluate.ts --reference=reference/reference.json [--before=8053 --after=…] [--apify-used=…]
//
// The printed report and out/evaluation.json hold counts, our own ids and our own words, so they can be shared. What a
// provider said (claims, links, addresses) goes only into out/evaluation-private.json, which stays on this computer.
//
// It answers what a script can answer: right website, right fit, is the quote on the page, does it look like a repeat,
// which tool brought it, what was paid. Whether somebody would ACT on a claim is left to two people (judge.ts).

import { chooseWebsite, settleWebsite, type SiteCheck } from "../../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import { normalizeCompany, normalizeUrl } from "../../../supabase/functions/_shared/lisa/sourceQuality.ts";
import { registrableDomain } from "../../../supabase/functions/_shared/pageIntentResolver.ts";
import { pageText, type Reference, words } from "../../reference-data/reference.ts";
import { type Follow, followPage, isRight, type Landing, plainlySame, proveSame, type SameSite } from "../../reference-data/sameSite.ts";
import { checkAutomated, MODE } from "./automated.ts";
import { type Arm, type Company, customerOf, type Results, score, type Truth } from "./paired.ts";
import { collect, type Done, type JudgeSheet, type Kept, type PlainRow, type Profile, siteCheck, type Statement } from "./run.ts";
import { checkWebsites } from "./websites.ts";

const ARMS: Arm[] = ["today", "with_alexandria"], ours = (k: Kept) => Object.values(k.done).filter((d) => /^c\d+$/.test(d.id)).sort((a, b) => a.id.localeCompare(b.id));
const site = (u: string) => registrableDomain(/^https?:/i.test(u) ? u : `https://${u}`);
const count = <T>(xs: readonly T[], f: (x: T) => boolean) => xs.filter(f).length;

// ── is it on the page? ──

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** The ways a page writes one day. */
export function dayOnPage(iso: string, raw: string): boolean {
  const [y, m, d] = iso.slice(0, 10).split("-"), long = MONTHS[Number(m) - 1], n = String(Number(d)), text = pageText(raw); if (!long) return false;
  if (raw.includes(`${y}-${m}-${d}`) || raw.includes(`${y}/${m}/${d}`)) return true;
  return [long, long.slice(0, 3), ...(m === "09" ? ["sept"] : [])].flatMap((w) => [`${w} ${n} ${y}`, `${w} ${d} ${y}`, `${n} ${w} ${y}`, `${d} ${w} ${y}`, `${w} ${n}th ${y}`]).concat([`${m} ${d} ${y}`, `${d} ${m} ${y}`, `${Number(m)} ${n} ${y}`]).some((w) => text.includes(` ${w} `));
}
const telling = (s: string, company: string) => { const name = new Set(words(company).trim().split(" ")); return [...new Set(words(s).trim().split(" "))].filter((w) => w.length > 3 && !name.has(w)); };
export type Shown = "shown" | "partly" | "not_shown" | "not_readable";
/** shown: the quote or the headline stands there word for word, or a job page names the company and nearly every word of the job. Never a judgement of meaning. */
export function onPage(s: Pick<Statement, "kind" | "says" | "quote">, company: string, page: Landing): { shown: Shown; names_company: boolean } {
  if (page.status !== 200 || words(page.text).length < 40) return { shown: "not_readable", names_company: false };
  const text = pageText(page.text), core = words(normalizeCompany(company)).trim(), named = !!core && text.includes(` ${core} `), has = (x: string) => { const w = words(x).trim(); return w.split(" ").length >= 5 && text.includes(` ${w} `); };
  // A quote of several sentences is found piece by piece: the page may put a picture between them.
  const parts = s.quote.split(/(?<=[.!?])\s+/).filter((x) => words(x).trim().split(" ").length >= 5), found = parts.filter(has).length, tell = telling(s.says, company), share = tell.length ? count(tell, (w) => text.includes(` ${w} `)) / tell.length : 0;
  const whole = (parts.length > 0 && found === parts.length) || has(s.says) || (s.kind === "opening" && named && share >= 0.8);
  return { shown: whole ? "shown" : found > 0 || (named && share >= 0.6) ? "partly" : "not_shown", names_company: named };
}

export interface Checked { id: string; about: string; kind: Statement["kind"]; paths: "both" | "only_today" | "only_alexandria"; tools: string[]; shown: Shown; names_company: boolean; read_from: "the page" | "the copy today's path paid for" | "nowhere"; day: "on_page" | "not_on_page" | "none_given" | "not_readable"; dated: boolean; age_days: number | null; company_fits: boolean | "unknown"; looks_like: string | null }
async function checkClaims(k: Kept, companies: readonly Company[], truth: readonly Truth[], follow: Follow): Promise<Checked[]> {
  return (await Promise.all(ours(k).map(async (d) => {
    const c = companies.find((x) => x.id === d.id)!, at = Date.parse(k.started[d.id] ?? ""), fits = truth.find((t) => t.id === d.id)?.fits ?? "unknown";
    const rows = await Promise.all(d.statements.map(async (s): Promise<Checked> => {
      let page: Landing = s.link ? await follow(s.link).catch((): Landing => ({ status: 0, hosts: [], text: "" })) : { status: 0, hosts: [], text: "" }, from: Checked["read_from"] = "the page", seen = onPage(s, c.name, page);
      if (seen.shown === "not_readable" || seen.shown === "not_shown") {
        // Many news sites refuse scripts. Today's path may have paid to read this very page. A provider's own copy is not asked: it would only repeat itself.
        const row = s.link ? k.plain.find((x) => x.about === d.id && x.state === "answered" && x.key.includes("/v2/scrape") && normalizeUrl(String(JSON.parse(x.key.split("\n")[1] || "{}").url ?? "")) === normalizeUrl(s.link!)) : undefined, copy = row ? markdown(row) : null;
        if (copy) { const p = { status: 200, hosts: [], text: copy }, again = onPage(s, c.name, p); if (again.shown === "shown" || again.shown === "partly" || seen.shown === "not_readable") { page = p; seen = again; from = "the copy today's path paid for"; } }
      }
      const a = d.today.claims.includes(s.id), b = d.with_alexandria.claims.includes(s.id), age = s.date && Number.isFinite(at) ? Math.floor((at - Date.parse(s.date)) / 864e5) : null;
      return { id: s.id, about: d.id, kind: s.kind, paths: a && b ? "both" : a ? "only_today" : "only_alexandria", tools: s.tools, ...seen, read_from: seen.shown === "not_readable" ? "nowhere" : from, day: !s.date ? "none_given" : seen.shown === "not_readable" ? "not_readable" : dayOnPage(s.date, page.text) ? "on_page" : "not_on_page", dated: s.dated, age_days: age, company_fits: fits, looks_like: null };
    }));
    // Only a hint for the judges' own question. Two reports of one event often share most of their words, or their link.
    for (const [n, s] of d.statements.entries()) for (const [m, o] of d.statements.slice(0, n).entries()) {
      const a = telling(s.says, c.name), b = telling(o.says, c.name), both = count(a, (w) => b.includes(w)), union = new Set([...a, ...b]).size;
      if (!rows[n].looks_like && s.kind === o.kind && ((s.link && o.link && normalizeUrl(s.link) === normalizeUrl(o.link)) || (union > 2 && both / union >= 0.6))) rows[n].looks_like = rows[m].looks_like ?? o.id;
    }
    return rows;
  }))).flat();
}
const markdown = (r: PlainRow): string | null => { try { const m = JSON.parse(r.body)?.data?.markdown; return typeof m === "string" && m ? m : null; } catch { return null; } };

// ── a website that only today's path has ──

export const CAUSE = {
  one_company_two_addresses: "both addresses lead to the company's known site. Nothing was mixed up: our comparison treats two addresses of one company as a conflict. A DEFECT in our comparison",
  other_address_not_proven: "today's address is the known one, and nothing shows that the other belongs to this company. Refusing it was RIGHT",
  todays_address_not_proven: "the other address is the known one, and nothing shows that today's belongs to this company. TODAY'S PATH is in doubt",
  neither_proven: "neither address could be connected to the known site. A person must look",
  no_other_address: "no second address was offered, so this has another cause. Send me this line",
} as const;
export interface Lost { id: string; we_said: string; cause: keyof typeof CAUSE; todays: string; other: string; offered: number; other_named_the_company: boolean | null; redirect_was_recorded: boolean }
async function lost(d: Done, c: Company, known: { website: string; pages: string[] }, k: Kept, follow: Follow, today: string): Promise<Lost> {
  const row = k.ledger.find((x) => x.missionId === `paired-${d.id}` && x.capability === "companyenrich/companies/autocomplete"), choice = chooseWebsite(c.name, (row?.result as { data?: unknown } | undefined)?.data), offered = choice.website ? [choice.website] : choice.why === "several_companies" ? choice.candidates.map((x) => x.website) : [];
  const looked = offered.map((w): SiteCheck => siteCheck(c.name, w, k.plain.find((x) => x.about === d.id && x.path === "site_check" && site(String(JSON.parse(x.key.split("\n")[1] || "{}").url ?? "")) === site(w)) ?? null));
  const other = choice.website ?? settleWebsite(choice, looked).website ?? offered.find((w) => site(w) !== site(d.today.website!)) ?? null, seen = looked.find((x) => x.website === other);
  const belongs = async (a: string) => { const p = await proveSame(d.id, a, known.website, follow, today, known.pages); return { yes: p.same, how: p.proof === "same_host" || p.proof === "subdomain" ? "the known address" : p.same ? `another address of the company (${p.proof})` : "not shown to be the company's" }; };
  const mine = await belongs(d.today.website!), theirs = other ? await belongs(other) : null;
  return { id: d.id, we_said: d.with_alexandria.why, cause: !theirs ? "no_other_address" : mine.yes && theirs.yes ? "one_company_two_addresses" : mine.yes ? "other_address_not_proven" : theirs.yes ? "todays_address_not_proven" : "neither_proven", todays: mine.how, other: theirs?.how ?? "none", offered: offered.length, other_named_the_company: seen?.names_company ?? null, redirect_was_recorded: !!seen?.redirects_to };
}

// ── what the judges can still change ──

/** Every way two judges could answer, put through the real score. Shows which outcomes are out of reach already. Nobody's answer is invented: none is kept. */
export function reach(k: Kept, truth: readonly Truth[], proven: readonly SameSite[]): { combinations: number; possible: string[]; always_missed: string[]; always_met: string[]; most_companies_gained: number; most_companies_lost: number } | null {
  const done = ours(k), blank = (judged_by: string): JudgeSheet => ({ judged_by, knew_the_path: false, how: "", claims: done.flatMap((d) => d.statements).map((s) => ({ id: s.id, about: "", says: "", date: null, link: null, quote: "", supported: true, would_act: true, same_as: null })) });
  const x = collect({ ...k, done: Object.fromEntries(done.map((d) => [d.id, d])) }, k.ledger, [blank("one"), blank("two")], { how: "", failures: done.flatMap((d) => d.failures).map((f) => ({ ...f, right: true })) }).results; if (!x) return null;
  const ids = [...new Set(x.results.flatMap((r) => r.claims.map((c) => c.id)))], states = [[true, true], [true, false], [false, false]]; if (ids.length > 10) return null; // Too many to try them all, and trying some proves nothing.
  const all = states.length ** ids.length, lines = new Map<string, number>(), verdicts = new Set<string>(); let gained = 0, lostMost = 0;
  for (let n = 0; n < all; n++) {
    const said = new Map(ids.map((id, i) => [id, states[Math.floor(n / states.length ** i) % states.length]])), r: Results = { ...x, results: x.results.map((y) => ({ ...y, claims: y.claims.map((c) => ({ ...c, supported: said.get(c.id)![0], useful: said.get(c.id)![1] })) })) }, s = score(truth, r, proven);
    if (s.problems.length) return null;
    verdicts.add(s.verdict); gained = Math.max(gained, s.paired!.companies_gained); lostMost = Math.max(lostMost, s.paired!.companies_lost); for (const l of s.lines) lines.set(l.measure, (lines.get(l.measure) ?? 0) + Number(l.passed));
  }
  return { combinations: all, possible: [...verdicts].sort(), always_missed: [...lines].filter(([, n]) => !n).map(([m]) => m), always_met: [...lines].filter(([, n]) => n === all).map(([m]) => m), most_companies_gained: gained, most_companies_lost: lostMost };
}

// ── what was paid ──

const KIND = (r: PlainRow) => r.key.startsWith("https://api.apify.com") ? "apify company lookup" : r.key.includes("/v2/search") ? "firecrawl search" : r.path === "site_check" ? "firecrawl website check" : "firecrawl page";
export interface Paid { what: string; path: "today" | "with_alexandria"; answered: number; empty: number; not_charged: number; unclear: number; credits: number; held: number; usd: number }
export function paid(k: Kept): Paid[] {
  const out = new Map<string, Paid>(), at = (what: string, path: Paid["path"]) => { const o = out.get(what) ?? { what, path, answered: 0, empty: 0, not_charged: 0, unclear: 0, credits: 0, held: 0, usd: 0 }; out.set(what, o); return o; };
  for (const r of k.plain) { const o = at(KIND(r), r.path === "today" ? "today" : "with_alexandria"); if (r.state === "answered") { o.answered++; o.credits += r.credits; o.usd = +(o.usd + r.usd).toFixed(5); } else if (r.state === "released") o.not_charged++; else { o.unclear++; o.held += r.max.credits; o.usd = +(o.usd + r.max.usd).toFixed(5); } }
  for (const r of k.ledger) { const o = at(r.capability, "with_alexandria"); if (r.state === "settled") { o.answered++; o.credits += r.actual ?? r.credits; if ((r.result as { kind?: string } | null)?.kind === "nothing_found") o.empty++; } else if (r.state === "released") o.not_charged++; else { o.unclear++; o.held += r.credits; } }
  return [...out.values()].map((o) => ({ ...o, credits: +o.credits.toFixed(3) })).sort((a, b) => a.path.localeCompare(b.path) * -1 || a.what.localeCompare(b.what));
}

// ── everything together ──

export interface Options { before?: number | null; after?: number | null; apify_used?: number | null }
export async function evaluate(k: Kept, companies: readonly Company[], ref: Reference, profile: Profile, follow: Follow, today: string, before: readonly SameSite[] = [], o: Options = {}) {
  const done = ours(k), cs = companies.filter((c) => done.some((d) => d.id === c.id)), x = checkAutomated(cs.length === companies.length ? companies : companies.slice(0, cs.length), ref, customerOf(profile), today), truth = x.truth;
  // One page is opened once, whatever it is needed for.
  const opened = new Map<string, Promise<Landing>>(), once: Follow = (u) => { if (!opened.has(u)) opened.set(u, follow(u)); return opened.get(u)!; };
  const known = cs.flatMap((c) => { const i = ref.items.find((y) => y.id === c.id); return i?.website.value ? [{ id: c.id, website: i.website.value, pages: i.evidence.filter((e) => e.check.result === "confirmed").map((e) => e.url) }] : []; });
  const websites = await checkWebsites(known, { results: done.flatMap((d) => ARMS.map((a) => ({ id: d.id, website: d[a].website }))) } as unknown as Results, once, today, before);
  const sites = done.map((d) => { const r = known.find((y) => y.id === d.id)?.website ?? null, one = (a: Arm) => !d[a].website ? "none" : !r ? "not_checkable" : isRight(d.id, d[a].website!, r, websites) ? (plainlySame(d[a].website!, r) ? "right" : "right_other_address") : "wrong"; return { id: d.id, today: one("today"), with_alexandria: one("with_alexandria"), we_said: d.with_alexandria.why }; });
  const fits = done.map((d) => { const t = truth.find((y) => y.id === d.id)?.fits ?? "unknown", one = (a: Arm) => d[a].fits === "unknown" ? "not_decided" : t === "unknown" ? "not_checkable" : d[a].fits === t ? "right" : d[a].fits ? "WRONGLY_A_FIT" : "wrongly_refused"; return { id: d.id, truth: t, today: one("today"), with_alexandria: one("with_alexandria") }; });
  const gone = await Promise.all(done.filter((d) => d.today.website && !d.with_alexandria.website).map((d) => lost(d, companies.find((c) => c.id === d.id)!, known.find((y) => y.id === d.id) ?? { website: "", pages: [] }, k, once, today)));
  const claims = await checkClaims(k, companies, truth, once), extra = claims.filter((c) => c.paths === "only_alexandria"), bill = paid(k), sum = (f: (p: Paid) => number, path?: Paid["path"]) => +bill.filter((p) => !path || p.path === path).reduce((n, p) => n + f(p), 0).toFixed(5);
  const tools = [...new Set([...bill.filter((p) => p.what.includes("/")).map((p) => p.what), ...extra.flatMap((c) => c.tools)])].map((t) => { const mine = extra.filter((c) => c.tools.includes(t)); return { tool: t, credits: bill.find((p) => p.what === t)?.credits ?? 0, asked: bill.find((p) => p.what === t)?.answered ?? 0, empty: bill.find((p) => p.what === t)?.empty ?? 0, extra_claims: mine.length, only_from_it: count(mine, (c) => c.tools.length === 1), shown_on_page: count(mine, (c) => c.shown === "shown"), about_a_fitting_company: count(mine, (c) => c.company_fits === true), companies: [...new Set(mine.map((c) => c.about))].sort() }; });
  const ms = (id: string, a: Arm) => (k.plain.filter((r) => r.about === id && (a === "with_alexandria" || r.path === "today")).reduce((n, r) => n + r.ms, 0) + (a === "today" ? 0 : k.ledger.filter((r) => r.missionId === `paired-${id}`).reduce((n, r) => n + (k.calls[r.key]?.ms ?? 0), 0))) / 1000;
  const settled = sum((p) => p.credits), held = sum((p) => p.held), moved = typeof o.before === "number" && typeof o.after === "number" ? o.before - o.after : null, usd = sum((p) => p.usd);
  return { mode: MODE, tested_on: Object.values(k.started).sort()[0]?.slice(0, 10) ?? null, evaluated_on: today, problems: [...x.problems, ...done.filter((d) => d.missing).map((d) => `${d.id}: an answer is missing`)], websites: sites, lost: gone, fits, claims, tools,
    failures: done.flatMap((d) => d.failures).map((f) => ({ id: f.id, asked: f.asked.replace(/^https:\/\/[^/]+/, ""), http: f.http, /* A provider may put anything into its message. Only a plain code is repeated. */ code: f.code === null || /^[a-z0-9_]{1,40}$/i.test(f.code) ? f.code : "other_text", we_called_it: f.we_called_it })), left_out: done.reduce<Record<string, number>>((m, d) => { for (const [w, n] of Object.entries(d.notes)) m[w] = (m[w] ?? 0) + n; return m; }, {}),
    seconds: { today: Math.max(0, ...done.map((d) => ms(d.id, "today"))), with_alexandria: Math.max(0, ...done.map((d) => ms(d.id, "with_alexandria"))) },
    spending: { bill, credits: settled, held, apify_usd: usd, total_usd: +((settled + held) * 0.002 + usd).toFixed(4), todays_share: { credits: sum((p) => p.credits + p.held, "today"), apify_usd: sum((p) => p.usd, "today") }, firecrawl_account_moved: moved, firecrawl_agrees: moved === null ? null : moved >= settled && moved <= settled + held, apify_account_says: o.apify_used ?? null, apify_agrees: typeof o.apify_used === "number" ? Math.abs(o.apify_used - usd) <= 0.006 : null },
    reach: reach(k, truth, websites), proven: websites };
}
export type Evaluation = Awaited<ReturnType<typeof evaluate>>;

/** Everything printed here is ours: ids, counts and fixed words. */
export function showEvaluation(e: Evaluation): string[] {
  const out = [e.mode, "Checked by a script, not by a judge. Safe to share: no claim, link or address from a provider is below.", ""], add = (...l: string[]) => void out.push(...l), list = (xs: readonly string[]) => xs.join(", ") || "none";
  for (const p of e.problems) add(`PROBLEM: ${p}`);
  add("WEBSITES        today                  with Alexandria        we said"); for (const s of e.websites) add(`  ${s.id.padEnd(13)} ${s.today.padEnd(22)} ${s.with_alexandria.padEnd(22)} ${s.we_said}`);
  for (const l of e.lost) add(`  LOST ${l.id}: ${CAUSE[l.cause]}.`, `       today: ${l.todays}; other: ${l.other}; offered ${l.offered}; its site names the company: ${l.other_named_the_company ?? "not read"}; redirect recorded: ${l.redirect_was_recorded ? "yes" : "no"}`);
  add("", "QUALIFICATION   known      today                  with Alexandria"); for (const f of e.fits) add(`  ${f.id.padEnd(13)} ${(f.truth === true ? "fits" : f.truth === false ? "no fit" : "unknown").padEnd(10)} ${f.today.padEnd(22)} ${f.with_alexandria}`);
  for (const a of ARMS) add(`  ${a}: ${count(e.fits, (f) => f[a] === "right")} right, ${count(e.fits, (f) => f[a] === "WRONGLY_A_FIT")} wrongly a fit, ${count(e.fits, (f) => f[a] === "wrongly_refused")} wrongly refused, ${count(e.fits, (f) => f[a] === "not_decided")} not decided`);
  add("", "CLAIMS          kind     found by         on the page    day            age   company   looks like a repeat"); for (const c of e.claims) add(`  ${c.id.padEnd(13)} ${c.kind.padEnd(8)} ${c.paths.padEnd(16)} ${(c.shown + (c.read_from.startsWith("the copy") ? "*" : "")).padEnd(14)} ${(c.day + (c.dated ? "" : " ~")).padEnd(14)} ${String(c.age_days ?? "-").padStart(4)}  ${(c.company_fits === true ? "fits" : c.company_fits === false ? "no fit" : "unknown").padEnd(9)} ${c.looks_like ?? "-"}`);
  if (e.claims.some((c) => c.read_from.startsWith("the copy"))) add("  * read from the page copy today's path had paid for, because the site refused the script"); if (e.claims.some((c) => !c.dated)) add("  ~ our own rules do not treat this as a real date");
  const side = (f: (c: Checked) => boolean, name: string) => { const xs = e.claims.filter(f); add(`  ${name}: ${xs.length} claims; ${count(xs, (c) => c.shown === "shown")} on the page, ${count(xs, (c) => c.shown === "partly")} partly, ${count(xs, (c) => c.shown === "not_shown")} not, ${count(xs, (c) => c.shown === "not_readable")} not readable; ${count(xs, (c) => c.company_fits === true)} about a fitting company; ${count(xs, (c) => !!c.looks_like)} possible repeats`); };
  side((c) => c.paths !== "only_alexandria", "today"); side((c) => c.paths !== "only_today", "with Alexandria"); side((c) => c.paths === "only_alexandria", "only with Alexandria");
  add("", "TOOLS (Alexandria only)"); for (const t of e.tools) add(`  ${t.tool.padEnd(42)} ${String(t.credits).padStart(4)} credits, ${t.asked} answers (${t.empty} empty); extra claims ${t.extra_claims}, from it alone ${t.only_from_it}, on the page ${t.shown_on_page}, about a fitting company ${t.about_a_fitting_company}; companies: ${list(t.companies)}`);
  if (Object.keys(e.left_out).length) add(`  left out by our rules: ${Object.entries(e.left_out).sort().map(([w, n]) => `${w} ${n}`).join(", ")}`);
  add("", "SPENDING                                     answers  empty  free  unclear  credits  held  Apify $"); for (const p of e.spending.bill) add(`  ${p.what.padEnd(42)} ${String(p.answered).padStart(6)} ${String(p.empty).padStart(6)} ${String(p.not_charged).padStart(5)} ${String(p.unclear).padStart(8)} ${String(p.credits).padStart(8)} ${String(p.held).padStart(5)}  ${p.usd ? p.usd.toFixed(5) : "-"}`);
  const s = e.spending; add(`  total: ${s.credits} credits charged, ${s.held} held, $${s.apify_usd.toFixed(4)} Apify by its published prices: $${s.total_usd.toFixed(3)}. Today's path alone: ${s.todays_share.credits} credits and $${s.todays_share.apify_usd.toFixed(4)}.`);
  add(s.firecrawl_account_moved === null ? "  Firecrawl account: not compared. Add --before=8053 --after=YOUR_BALANCE" : `  Firecrawl account moved by ${s.firecrawl_account_moved}: ${s.firecrawl_agrees ? "AGREES" : "DOES NOT AGREE"}`, s.apify_agrees === null ? "  Apify account: not compared. Add --apify-used=AMOUNT" : `  Apify account says $${s.apify_account_says}: ${s.apify_agrees ? "AGREES" : "DOES NOT AGREE"}`, `  slowest company: ${e.seconds.today.toFixed(1)} s today, ${e.seconds.with_alexandria.toFixed(1)} s with Alexandria`);
  add("", `FAILED REQUESTS: ${e.failures.length || "none"}`); for (const f of e.failures) add(`  ${f.id}: ${f.asked}, http ${f.http}, ${f.code ?? "no code"}. We called it: ${f.we_called_it}`);
  const r = e.reach; add("", r ? `WHAT THE JUDGES CAN STILL CHANGE: all ${r.combinations} ways to answer were put through the real score.` : "WHAT THE JUDGES CAN STILL CHANGE: not worked out.");
  if (r) add(`  possible results: ${list(r.possible)}${r.possible.includes("go_on") ? "" : ". \"go_on\" is out of reach, whatever they say"}`, `  limits missed in every case: ${list(r.always_missed)}`, `  limits met in every case: ${list(r.always_met)}`, `  companies with something useful only with Alexandria: at most ${r.most_companies_gained}; only today: at most ${r.most_companies_lost}`);
  return out;
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, num = (n: string) => { const v = flag(n); return v === null ? null : Number(v.replace(/[,$]/g, "")); }, here = new URL("./", import.meta.url), read = (f: string) => JSON.parse(Deno.readTextFileSync(new URL(f, here)));
  const own = (name: string) => { try { return read(`out/${name}.json`); } catch (e) { if (e instanceof Deno.errors.NotFound) return read(`${name}.proposed.json`); throw e; } }, write = (f: string, v: unknown) => Deno.writeTextFileSync(new URL(f, here), JSON.stringify(v, null, 1) + "\n", { mode: 0o600 });
  if (!flag("reference") || ["before", "after", "apify-used"].some((n) => Number.isNaN(num(n)))) { console.error("Use --reference=reference/reference.json, and if you have them --before=8053 --after=NUMBER --apify-used=NUMBER"); Deno.exit(2); }
  let before: SameSite[] = []; try { before = read("out/websites.json"); } catch { /* first time */ }
  const k = read("out/test.json") as Kept; if (k.measured_against !== "automated_reference") { console.error("This test was not run in the automated mode."); Deno.exit(1); }
  const e = await evaluate(k, own("companies").companies, read(flag("reference")!), own("profile"), followPage, new Date().toISOString().slice(0, 10), before, { before: num("before"), after: num("after"), apify_used: num("apify-used") });
  const { proven, ...safe } = e; write("out/websites.json", proven); write("out/evaluation.json", safe);
  write("out/evaluation-private.json", { note: "Licensed provider answers. Do not share or upload.", addresses: ours(k).map((d) => ({ id: d.id, today: d.today.website, with_alexandria: d.with_alexandria.website })), claims: ours(k).flatMap((d) => d.statements).map((s) => ({ ...s, check: e.claims.find((c) => c.id === s.id) })) });
  for (const l of showEvaluation(e)) console.log(l);
}
