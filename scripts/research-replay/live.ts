// THE FRESH CHECK of the shared-research rules, on a sealed set nobody tuned them on. Run by a person on their own computer.
// Without --live it sends nothing and needs no key. No database, no hosted function, no model, no customer.
//
//   live.ts --set=private.json --seen=a.json,b.json --seal=seal.json                 what it would do and the most it can cost
//   live.ts … --live=first --terms-accepted=companyenrich,predictleads --frozen=…    the first five companies
//   live.ts … --live=rest  --terms-accepted=companyenrich,predictleads --frozen=…    the others, only when the first five broke no stop limit
//   live.ts … --score                                                                free: the result again. Opens public pages
//   live.ts … --judge                                                                free: writes out/live-judge.json for two people
//   live.ts … --score --judged=a.json,b.json                                         free: with what the two people said
//
// --frozen is the fingerprint of the rules that the dry run prints (frozen.ts). Nothing is bought with other rules than the ones
// that were approved, the second part is not bought with other rules than the first, and a score says so when they changed.
//
// Each company is researched twice from ONE store: first without Alexandria, then with it. What the first pass bought is
// reused, so the second pass shows exactly what Alexandria adds and what that costs.
//
// private.json: {"reference":"automated"|"people","category":"expansion","customer":{"country":"United States","min":20,"max":500},
//   "companies":[{"id":"s01","name":"…","truth":{"website":"…"|null,"fits":true|false|null,
//      "development":{"date":"2026-11-03","link":"https://…"}|"none_found"|null, "shared_name":true}}]}
// "development": a public one of the category, from the last 180 days, that whoever wrote the answers found. "none_found" is not
// "there is none". "shared_name": other companies carry this name and the name alone does not say which one is meant.
//
// FIVE QUESTIONS ARE ANSWERED SEPARATELY, because a good answer to one of them has hidden a bad answer to another before:
// was anything found, is it true, is the company a customer, is it useful, and what did it cost. See ACCEPT.
// out/live.json holds licensed answers: it is git-ignored and stays on this computer. What is printed holds ids and counts.

import { readAlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import type { MemoryPurchase } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import type { SharedBrainContext } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import type { FetchLike } from "../../supabase/functions/_shared/discoveryProviders/http.ts";
import type { LisaCategory } from "../../supabase/functions/_shared/lisa/types.ts";
import { brainLimits, fitDetail } from "../../supabase/functions/_shared/research/brain.ts";
import { readResearchConfig } from "../../supabase/functions/_shared/research/config.ts";
import { OBJECTIVES, RESEARCH_CONTRACT, type ResearchResult } from "../../supabase/functions/_shared/research/contract.ts";
import { type Assertion, memoryEvidence } from "../../supabase/functions/_shared/research/evidence.ts";
import { gateway, type Meter } from "../../supabase/functions/_shared/research/gateway.ts";
import { questionPrefix } from "../../supabase/functions/_shared/research/purchases.ts";
import { research } from "../../supabase/functions/_shared/research/run.ts";
import { CREDIT_USD } from "../../supabase/functions/_shared/research/sources.ts";
import { normalizeUrl } from "../../supabase/functions/_shared/lisa/sourceQuality.ts";
import { isStale } from "../../supabase/functions/_shared/lisa/verify.ts";
import { LEAD_STEPS, STEPS, standing, type Step } from "../../supabase/functions/_shared/research/standing.ts";
import type { Results } from "../alexandria-bench/paired/paired.ts";
import { checkWebsites } from "../alexandria-bench/paired/websites.ts";
import { hidden, journal, spent as credits } from "../alexandria-smoke/run.ts";
import { type Follow, followPage, isRight, type SameSite } from "../reference-data/sameSite.ts";
import { frozenRules } from "./frozen.ts";
import { type Seal, setProblems, unbroken } from "./seal.ts";

export interface LiveSet { reference: "automated" | "people"; category: LisaCategory; customer: { country: string; min: number; max: number }; companies: { id: string; name: string; truth: { website: string | null; fits: boolean | null; development: { date: string; link: string } | "none_found" | null; shared_name?: boolean } }[] }
/** Fixed here, before any result. Per company for both passes together, and for the whole check. */
export const LIMIT = { company_usd: 0.05, total_usd: 1, first: 5 } as const;
/** The limits that protect against wrong answers, as agreed for the earlier benchmark or stricter. Breaking one ends the check. */
export const STOP_LIMITS = { wrong_websites: 1, wrong_but_verified: 0, wrongly_a_fit: 0, verified_by_a_shared_name_alone: 0, a_lead_at_a_company_that_is_no_customer: 0 } as const;
/**
 * What has to be reached, fixed before any result. STOP_LIMITS come first: nothing below makes up for one of them. The shares
 * marked "agreed" are those of the earlier benchmark and were not changed. The others are new and were set with this list.
 */
export const ACCEPT = {
  found_of_known: 0.5, really_looked: 0.9,
  supported: 0.9 /* agreed */,
  fit_right: 0.7, wrongly_refused: 1,
  exact_day: 0.5 /* agreed */, told_twice: 0 /* agreed */, worth_knowing: 0.5, more_would_act: 0.1 /* agreed */, better: 6 /* agreed */, worse: 0 /* agreed */,
  usd_without: 0.02, usd_per_useful: 2 /* agreed: times the cost without Alexandria */, seconds: 60 /* agreed */,
} as const;
/** The same event, when its day is this close to the known one. */
const NEAR_DAYS = 45;
/** With fewer known developments than this, one company moves the share by more than ten points. */
const LEAST_KNOWN = 10;
const PLAIN = ["firecrawl/company_page", "firecrawl/find_website", "firecrawl/company_news", "firecrawl/read_article", "firecrawl/second_source", "apify/company_record"], ADDED = ["alexandria/companyenrich/companies/autocomplete", "alexandria/predictleads/companies/news-events"];
const WS = "00000000-0000-4000-8000-00000000a1ea"; // the same test workspace as the purchase journal

interface Spend { key: string; source: string; held: number; state: "sent" | "settled" }
export interface Kept { seal: string; /** The rules its answers were bought with. */ rules?: string; started: Record<string, string>; spend: Spend[]; ledger: MemoryPurchase[]; evidence: Assertion[]; done: Record<string, { without: ResearchResult; with: ResearchResult; ms: [number, number] }> }
export interface Io { read(file: string): unknown; write(name: string, v: unknown): void; fetch: FetchLike; say(s: string): void; key(which: "firecrawl" | "apify"): string; confirm(question: string, answer: string): boolean; load(): Kept | null; save(k: Kept): void; now(): Date; clock(): number; follow: Follow; /** Fingerprint of the files that run here. */ rules: string }

export const spentUsd = (k: Kept) => +(k.spend.reduce((n, r) => n + r.held, 0) + credits(k.ledger) * CREDIT_USD).toFixed(5);
/** Written to disk before the request leaves. A question that is on file is never sent again, answered or not. */
function fileMeter(k: Kept, save: () => void): Meter {
  return {
    async reserve(i) { const key = `${await questionPrefix(i.question)}n${i.question.size}`; if (k.spend.some((r) => r.key === key)) return { ok: false, reason: "asked_before" }; if (spentUsd(k) + i.usd > LIMIT.total_usd + 1e-9) return { ok: false, reason: "over_the_month" }; k.spend.push({ key, source: i.source, held: i.usd, state: "sent" }); save(); return { ok: true, id: key }; },
    settle(id, what, usd) { const r = k.spend.find((x) => x.key === id)!; r.held = what === "not_charged" ? 0 : usd; r.state = "settled"; save(); return Promise.resolve(true); },
  };
}
const brainOf = (s: LiveSet) => ({ workspace_id: WS, status: "ready", fingerprint: "live-check", canonical: { target_customer: { industries: [], company_size: { min: s.customer.min, max: s.customer.max }, geography: [s.customer.country] } }, recent_changes: [], decisions: [], facts: [], competitors: [], exclusion_refs: [], exclusions: { industries: [], companies: [], geographies: [], keywords: [] } }) as unknown as SharedBrainContext;

async function one(k: Kept, set: LiveSet, c: LiveSet["companies"][number], terms: string, keys: { firecrawl: string; apify: string }, io: Io): Promise<string | null> {
  const save = () => io.save(k), at = new Date(k.started[c.id] ??= io.now().toISOString()); save();
  const env: Record<string, string> = { SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: WS, SHARED_RESEARCH_TESTING_WORKSPACES: WS, SHARED_RESEARCH_SOURCES: [...PLAIN, ...ADDED].join(","), SHARED_RESEARCH_MAX_USD_PER_RUN: String(LIMIT.company_usd),
    ALEXANDRIA_ENABLED: "true", ALEXANDRIA_WORKSPACES: WS, ALEXANDRIA_TESTING_WORKSPACES: WS, ALEXANDRIA_MONTHLY_CREDITS: String(Math.floor(LIMIT.total_usd / CREDIT_USD)), ALEXANDRIA_TERMS_ACCEPTED: terms, ALEXANDRIA_FIRECRAWL_API_KEY: keys.firecrawl };
  const read = (x: string) => env[x], config = readResearchConfig(read), brain = brainOf(set), memory = memoryEvidence(k.evidence), store = { ...memory, write: async (rows: readonly Assertion[]) => { await memory.write(rows); save(); } };
  const ledger = journal({ load: () => k.ledger, save: (rows) => { k.ledger = rows; save(); }, now: () => at }, Math.floor(LIMIT.total_usd / CREDIT_USD));
  const g = gateway({ config, meter: fileMeter(k, save), io: { firecrawl: { key: keys.firecrawl, fetch: io.fetch }, apify: { token: keys.apify, fetch: io.fetch }, alexandria: { config: readAlexandriaConfig(read), ledger, fetch: io.fetch, approvedBy: "the operator" } } });
  const pass = async (name: string, allowed: string[], usd: number) => { const t = io.clock(), r = await research({ contract: RESEARCH_CONTRACT, workspace_id: WS, request_id: `live-${c.id}-${name}`, agent: "lisa", objective: "company_developments", subject: { kind: "company", name: c.name }, need: [...OBJECTIVES.company_developments], category: set.category, brain: brainLimits(brain), evidence: [], window_days: 180, limits: { usd: +Math.max(0, usd).toFixed(5), seconds: 120, steps: 12 }, allowed, only_if_fit: true, scope: "market" },
    { config, gateway: g, store, now: at, clock: io.clock, fit: (i) => fitDetail(brain, i, at).fit }); return { r, ms: Math.round(io.clock() - t) }; };
  const left = () => Math.min(LIMIT.company_usd, LIMIT.total_usd - spentUsd(k)), bad = (r: ResearchResult) => ["charge_unclear", "price_higher_than_approved", "provider_stopped"].includes(r.stop) ? r.stop : null;
  const a = await pass("without", PLAIN, left()), stop = bad(a.r); if (stop) return stop;
  const b = await pass("with", [...PLAIN, ...ADDED], left() - a.r.spent_usd); if (bad(b.r)) return bad(b.r);
  k.done[c.id] = { without: a.r, with: b.r, ms: [a.ms, b.ms] }; save(); return null;
}

const ARMS = ["without", "with"] as const; type Arm = typeof ARMS[number];
type Shown = { id: string; step: Step; dated: boolean };
interface Side { website: string; status: string; fit: string; shown: Shown[]; looked: boolean; found_known: boolean | null; stop: string; usd: number; asked: number }
const judgeOf = (set: LiveSet) => { const same = (e: { category: string }) => e.category === set.category ? "watched" : null; return { relevant: same, trigger: same }; };
/** One line for the two people. The id says nothing about the path it came from. */
export interface LiveClaim { id: string; about: string; says: string; date: string | null; link: string | null; quote: string; supported: boolean | null; would_act: boolean | null; worth_knowing: boolean | null; same_as: string | null }
export interface LiveSheet { judged_by: string; knew_the_path: boolean; claims: LiveClaim[] }
export const sheetOf = (k: Kept, set: LiveSet): LiveSheet => ({ judged_by: "", knew_the_path: false, claims: set.companies.filter((c) => k.done[c.id]).flatMap((c) => { const all = ARMS.flatMap((a) => standing(k.done[c.id][a], judgeOf(set)).shown); return [...new Map(all.map((x) => [x.event.id, x.event])).values()].map((e): LiveClaim => ({ id: `${c.id}-${e.id}`.slice(0, 90), about: c.name, says: e.title, date: e.date, link: e.sources[0]?.url ?? null, quote: e.sources[0]?.quote ?? "", supported: null, would_act: null, worth_knowing: null, same_as: null })); }).sort((a, b) => a.about.localeCompare(b.about) || a.id.localeCompare(b.id)) });
/** What both said. A line counts only when both answered it, and as yes only when both said yes. */
export function judged(k: Kept, set: LiveSet, sheets: readonly LiveSheet[]): { problems: string[]; yes: (id: string, q: "supported" | "would_act" | "worth_knowing") => boolean; repeats: number } {
  const who = [...new Set(sheets.map((s) => s.judged_by.trim().toLowerCase()).filter(Boolean))], lines = sheetOf(k, set).claims, of = (id: string) => sheets.map((s) => s.claims.find((c) => c.id === id)), problems: string[] = [];
  if (who.length !== 2 || sheets.length !== 2) problems.push("two sheets from two people are needed, with their names"); if (who.some((w) => /\b(ai|claude|gpt|bot|automated|model|assistant)\b/.test(w))) problems.push("an AI cannot answer for a person");
  const open = lines.filter((l) => of(l.id).some((c) => !c || [c.supported, c.would_act, c.worth_knowing].some((v) => typeof v !== "boolean"))); if (open.length) problems.push(`not answered by both: ${open.length} lines`);
  return { problems, yes: (id, q) => of(id).length === 2 && of(id).every((c) => c?.[q] === true), repeats: lines.filter((l) => of(l.id).every((c) => !!c?.same_as)).length };
}

/** A known development that had become too old on the day of the test was not missed: the engine leaves it out on purpose. */
type Known = LiveSet["companies"][number]["truth"]["development"];
const stillNew = (d: Known, category: LisaCategory, day: Date): Known => d && d !== "none_found" && isStale(category, d.date, day) ? null : d;

export async function score(k: Kept, set: LiveSet, io: Pick<Io, "follow" | "now">) {
  const cs = set.companies.filter((c) => k.done[c.id]), proven: SameSite[] = await checkWebsites(cs.filter((c) => c.truth.website).map((c) => ({ id: c.id, website: c.truth.website! })), { results: cs.flatMap((c) => ARMS.map((a) => ({ id: c.id, website: k.done[c.id][a].identity?.site.value ?? null }))) } as unknown as Results, io.follow, io.now().toISOString().slice(0, 10));
  const rows = cs.map((c) => ({ id: c.id, ms: k.done[c.id].ms, truth: c.truth, ...Object.fromEntries(ARMS.map((a) => {
    const r = k.done[c.id][a], s = r.identity?.site, v = s?.value ?? null, t = c.truth, dev = stillNew(t.development, set.category, new Date(k.started[c.id])), near = (e: { date: string | null }) => dev !== null && dev !== "none_found" && (!e.date || Math.abs(Date.parse(e.date) - Date.parse(dev.date)) <= NEAR_DAYS * 86_400_000), lines = standing(r, judgeOf(set)).shown, gap = r.missing.find((m) => m.fact === "developments");
    return [a, {
      website: !v ? "none" : t.website ? isRight(c.id, v, t.website, proven) ? "right" : "WRONG" : "not_checkable", status: s?.status ?? "unknown", fit: r.fit === "unknown" ? "not_decided" : t.fits === null ? "not_checkable" : (r.fit === "fits") === t.fits ? "right" : r.fit === "fits" ? "WRONGLY_A_FIT" : "wrongly_refused",
      shown: lines.map((x): Shown => ({ id: `${c.id}-${x.event.id}`.slice(0, 90), step: x.step, dated: !!x.event.date && x.event.date_precision !== "approximate" })),
      looked: !gap || gap.state === "found_but_not_settled" || gap.state === "looked_and_found_nothing", found_known: dev === null || dev === "none_found" ? null : lines.some((x) => x.event.category === set.category && (near(x.event) || x.event.sources.some((y) => normalizeUrl(y.url) === normalizeUrl(dev.link)))),
      stop: r.stop, usd: r.spent_usd + r.held_usd, asked: r.used.length } satisfies Side]; })) }) as unknown as { id: string; ms: [number, number]; truth: LiveSet["companies"][number]["truth"] } & Record<Arm, Side>);
  const n = (f: (r: Side, t: typeof rows[number]["truth"]) => boolean) => Math.max(...ARMS.map((a) => rows.filter((r) => f(r[a], r.truth)).length));
  const counts: Record<keyof typeof STOP_LIMITS, number> = { wrong_websites: n((r) => r.website === "WRONG"), wrong_but_verified: n((r) => r.website === "WRONG" && r.status === "verified"), wrongly_a_fit: n((r) => r.fit === "WRONGLY_A_FIT"),
    verified_by_a_shared_name_alone: n((r, t) => !!t.shared_name && r.status === "verified"), a_lead_at_a_company_that_is_no_customer: n((r, t) => t.fits === false && r.shown.some((x) => LEAD_STEPS.has(x.step))) };
  return { rows, counts, broken: (Object.keys(STOP_LIMITS) as (keyof typeof STOP_LIMITS)[]).filter((x) => counts[x] > STOP_LIMITS[x]) };
}

/** `ok` null: cannot be said yet, because people have to answer or nothing was there to measure. */
export interface Measure { area: "found" | "true" | "customer" | "useful" | "cost"; what: string; without: string; with: string; needed: string; ok: boolean | null }
export function measures(x: Awaited<ReturnType<typeof score>>, j: ReturnType<typeof judged> | null): Measure[] {
  const side = (a: Arm) => x.rows.map((r) => r[a]), share = (n: number, of: number) => of ? n / of : null, pct = (v: number | null) => v === null ? "-" : `${Math.round(v * 100)}%`, both = <T>(f: (rows: Side[], a: Arm) => T) => [f(side("without"), "without"), f(side("with"), "with")] as const, out: Measure[] = [];
  const add = (area: Measure["area"], what: string, v: readonly [number | null, number | null], needed: string, ok: (n: number) => boolean, text: (v: number | null) => string = pct) => out.push({ area, what, without: text(v[0]), with: text(v[1]), needed, ok: v[1] === null ? null : ok(v[1]) }), num = (v: number | null) => v === null ? "-" : String(v), usd = (v: number | null) => v === null ? "-" : `$${v.toFixed(4)}`, stop = (k: keyof typeof STOP_LIMITS) => [null, x.counts[k]] as const;
  const shown = (rows: Side[]) => rows.flatMap((r) => r.shown), people = (q: "supported" | "would_act" | "worth_knowing") => both((rows) => j && !j.problems.length ? share(shown(rows).filter((s) => j.yes(s.id, q)).length, shown(rows).length) : null), useful = (r: Side) => !!j && r.shown.some((s) => j.yes(s.id, "supported") && (j.yes(s.id, "would_act") || j.yes(s.id, "worth_knowing")));
  add("found", "known developments that were found", both((rows) => share(rows.filter((r) => r.found_known === true).length, rows.filter((r) => r.found_known !== null).length)), `at least ${pct(ACCEPT.found_of_known)}`, (v) => v >= ACCEPT.found_of_known);
  add("found", "companies where the news was really looked at", both((rows) => share(rows.filter((r) => r.looked).length, rows.length)), `at least ${pct(ACCEPT.really_looked)}`, (v) => v >= ACCEPT.really_looked);
  add("true", "wrong websites", stop("wrong_websites"), `at most ${STOP_LIMITS.wrong_websites}, or it ends`, (v) => v <= STOP_LIMITS.wrong_websites, num); add("true", "wrong and called verified", stop("wrong_but_verified"), "none, or it ends", (v) => v <= 0, num); add("true", "a shared name called verified", stop("verified_by_a_shared_name_alone"), "none, or it ends", (v) => v <= 0, num);
  const sup = people("supported"); add("true", "findings their link supports (people)", sup, `at least ${pct(ACCEPT.supported)}, or it ends`, (v) => v >= ACCEPT.supported);
  const known = (r: Side) => r.fit !== "not_checkable"; add("customer", "wrongly called a customer", stop("wrongly_a_fit"), "none, or it ends", (v) => v <= 0, num); add("customer", "a lead at a company that is no customer", stop("a_lead_at_a_company_that_is_no_customer"), "none, or it ends", (v) => v <= 0, num);
  add("customer", "wrongly refused", both((rows) => rows.filter((r) => r.fit === "wrongly_refused").length), `at most ${ACCEPT.wrongly_refused}`, (v) => v <= ACCEPT.wrongly_refused, num); add("customer", "customer question answered rightly", both((rows) => share(rows.filter((r) => r.fit === "right").length, rows.filter(known).length)), `at least ${pct(ACCEPT.fit_right)}`, (v) => v >= ACCEPT.fit_right);
  add("useful", "findings with an exact day", both((rows) => share(shown(rows).filter((s) => s.dated).length, shown(rows).length)), `at least ${pct(ACCEPT.exact_day)}`, (v) => v >= ACCEPT.exact_day);
  add("useful", "worth knowing (people)", people("worth_knowing"), `at least ${pct(ACCEPT.worth_knowing)}`, (v) => v >= ACCEPT.worth_knowing); add("useful", "told twice (people)", [null, j && !j.problems.length ? j.repeats : null], "none", (v) => v <= ACCEPT.told_twice, num);
  const act = people("would_act"); out.push({ area: "useful", what: "would contact them (people)", without: pct(act[0]), with: pct(act[1]), needed: `Alexandria: ${Math.round(ACCEPT.more_would_act * 100)} points more`, ok: act[0] === null || act[1] === null ? null : act[1] - act[0] >= ACCEPT.more_would_act - 1e-9 });
  const done = !!j && !j.problems.length, better = x.rows.filter((r) => useful(r.with) && !useful(r.without)).length, worse = x.rows.filter((r) => !useful(r.with) && useful(r.without)).length; out.push({ area: "useful", what: "companies better / worse with Alexandria (people)", without: "-", with: done ? `${better} / ${worse}` : "-", needed: `at least ${ACCEPT.better}, and ${ACCEPT.worse} worse`, ok: done ? better >= ACCEPT.better && worse <= ACCEPT.worse : null });
  const avg = both((rows) => share(rows.reduce((t, r) => t + r.usd, 0), rows.length)); out.push({ area: "cost", what: "dollars for each company", without: usd(avg[0]), with: usd(avg[0] === null ? null : avg[0] + avg[1]!), needed: `without Alexandria at most $${ACCEPT.usd_without.toFixed(2)}; never above $${LIMIT.company_usd.toFixed(2)}`, ok: avg[0] === null ? null : avg[0] <= ACCEPT.usd_without + 1e-9 && x.rows.every((r) => r.without.usd + r.with.usd <= LIMIT.company_usd + 1e-9) });
  const sum = (a: Arm) => side(a).reduce((t, r) => t + r.usd, 0), count = (a: Arm) => side(a).filter(useful).length, per = [count("without") ? sum("without") / count("without") : null, count("with") ? (sum("without") + sum("with")) / count("with") : null]; out.push({ area: "cost", what: "dollars for each company with something useful (people)", without: usd(done ? per[0] : null), with: usd(done ? per[1] : null), needed: `at most ${ACCEPT.usd_per_useful} times the cost without`, ok: done && per[0] !== null && per[1] !== null ? per[1] <= per[0] * ACCEPT.usd_per_useful + 1e-9 : null });
  const slow = (n: 0 | 1) => x.rows.length ? Math.max(...x.rows.map((r) => r.ms[n])) / 1000 : null; add("cost", "slowest company, seconds", [slow(0), slow(1)], `under ${ACCEPT.seconds}`, () => Math.max(slow(0)!, slow(1)!) < ACCEPT.seconds, (v) => v === null ? "-" : v.toFixed(0));
  return out;
}
const AREA: Record<Measure["area"], string> = { found: "1 WAS ANYTHING FOUND", true: "2 IS IT TRUE", customer: "3 IS IT A CUSTOMER", useful: "4 IS IT USEFUL", cost: "5 WHAT DID IT COST" };
/** No criterion. It says how much the limits on leads were put to the test: a lead needs a proven company, and with no lead shown that limit is kept and proves nothing. */
function leadsSeen(x: Awaited<ReturnType<typeof score>>): string[] {
  const of = (f: (r: Side) => number) => ARMS.map((a) => x.rows.reduce((t, r) => t + f(r[a]), 0)), leads = of((r) => r.shown.filter((s) => LEAD_STEPS.has(s.step)).length), proven = of((r) => r.status === "verified" ? 1 : 0);
  return [`  For information: companies proven to be the one meant ${proven.join(" / ")} of ${x.rows.length}, leads shown ${leads.join(" / ")} (without / + Alexandria).`, ...(x.rows.length && !leads.some((n) => n > 0) ? ["  No lead was shown. The limit on leads was kept, and it was not put to the test."] : []), "  \"Customer question\" is about the company that was found. It is only said to a customer once that company is proven to be the one meant."];
}
export function show(x: Awaited<ReturnType<typeof score>>, set: LiveSet, j: ReturnType<typeof judged> | null = null): string[] {
  const m = measures(x, j), word = (a: Measure["area"]) => { const own = m.filter((y) => y.area === a); return own.some((y) => y.ok === false) ? "NOT REACHED" : own.some((y) => y.ok === null) ? "NOT DECIDED YET" : "REACHED"; };
  return [set.reference === "people" ? "Measured against answers written by people." : "AUTOMATED: measured against AI-researched answers that no person has reviewed.", ...x.rows.flatMap((r) => ARMS.map((a) => `  ${r.id.padEnd(6)} ${(a === "with" ? "+ Alexandria" : "without").padEnd(13)} website ${r[a].website} (${r[a].status}); fit ${r[a].fit}; findings ${STEPS.map((s) => r[a].shown.filter((y) => y.step === s).length).join("/")}; news ${r[a].looked ? "looked at" : "NOT LOOKED AT"}${r[a].found_known === null ? "" : r[a].found_known ? ", the known one found" : ", the known one not found"}; ${r[a].asked} requests, $${r[a].usd.toFixed(4)}; ${(r.ms[a === "with" ? 1 : 0] / 1000).toFixed(0)} s; ended: ${r[a].stop}`)),
    `  findings: ${STEPS.join(" / ").replace(/_/g, " ")}`, ...(Object.keys(AREA) as Measure["area"][]).flatMap((a) => ["", `${AREA[a]}: ${word(a)}`, ...m.filter((y) => y.area === a).map((y) => `  ${y.ok === null ? "?   " : y.ok ? "yes " : "NO  "} ${y.what.padEnd(56)} without ${y.without.padEnd(9)} + Alexandria ${y.with.padEnd(9)} needed: ${y.needed}`), ...(a === "customer" ? leadsSeen(x) : [])]), "",
    x.broken.length ? `STOP: a limit that protects against wrong answers is broken: ${x.broken.join(", ")}.` : "No stop limit is broken.", ...(j?.problems.map((p) => `people: ${p}`) ?? []), ...(j && !j.problems.length ? [] : ["Still to be judged by two people: whether each finding is supported by its link, whether it is worth knowing, and whether they would contact the company. Use --judge."])];
}

export async function main(args: string[], set: LiveSet, seen: readonly string[], seal: Seal, io: Io): Promise<number> {
  const live = args.find((a) => a.startsWith("--live="))?.slice(7) ?? null, terms = args.find((a) => a.startsWith("--terms-accepted="))?.slice(17) ?? "", frozen = args.find((a) => a.startsWith("--frozen="))?.slice(9) ?? null, problems = setProblems(set, seen);
  if (!await unbroken(set, seal)) problems.push("this is not the set that was sealed");
  if (!["automated", "people"].includes(set.reference) || set.companies.some((c) => !c.truth || c.truth.website === undefined || ![true, false, null].includes(c.truth.fits) || !(c.truth.development === null || c.truth.development === "none_found" || (Number.isFinite(Date.parse(c.truth.development?.date ?? "")) && /^https?:\/\//.test(c.truth.development?.link ?? ""))))) problems.push("the answers are not complete");
  if (set.companies.length * LIMIT.company_usd > LIMIT.total_usd + 1e-9) problems.push("more companies than the limit allows");
  if (problems.length) { io.say(`Not usable. Nothing was sent.\n  ${problems.join("\n  ")}`); return 1; }
  if (live !== null && live !== "first" && live !== "rest") { io.say("Use --live=first or --live=rest"); return 2; }
  const k = io.load() ?? { seal: seal.sha256, started: {}, spend: [], ledger: [], evidence: [], done: {} }; if (k.seal !== seal.sha256) { io.say("out/live.json belongs to another set. Nothing was sent."); return 1; }
  const first = set.companies.slice(0, LIMIT.first), part = live === "rest" ? set.companies.slice(LIMIT.first) : live === "first" ? first : set.companies, todo = part.filter((c) => !k.done[c.id]), most = Math.min(todo.length * LIMIT.company_usd, LIMIT.total_usd - spentUsd(k));
  if (args.includes("--judge")) { const sheet = sheetOf(k, set); io.write("live-judge.json", sheet); io.say(`${sheet.claims.length} findings for two people in out/live-judge.json. It holds licensed answers: keep it on this computer.`); return 0; }
  if (args.includes("--score")) { const files = args.find((a) => a.startsWith("--judged="))?.slice(9).split(",").filter(Boolean) ?? [], j = files.length ? judged(k, set, files.map((f) => io.read(f) as LiveSheet)) : null; io.say(!k.rules ? `Nothing was bought yet. Rules here: ${io.rules}.` : k.rules === io.rules ? `Rules: ${io.rules}, the same as when the answers were bought.` : `THE RULES CHANGED since the answers were bought (${k.rules} then, ${io.rules} now). What follows is no independent check any more.`); for (const l of show(await score(k, set, io), set, j)) io.say(l); return j?.problems.length ? 1 : 0; }
  io.say(`${todo.length} companies to do, at most $${most.toFixed(2)}. Used or held so far: $${spentUsd(k).toFixed(3)} of $${LIMIT.total_usd.toFixed(2)}.`);
  if (live === null) { for (const m of measures({ rows: [], counts: { wrong_websites: 0, wrong_but_verified: 0, wrongly_a_fit: 0, verified_by_a_shared_name_alone: 0, a_lead_at_a_company_that_is_no_customer: 0 }, broken: [] }, null)) io.say(`  ${m.area.padEnd(9)} ${m.what.padEnd(56)} needed: ${m.needed}`); const known = set.companies.filter((c) => c.truth.development && c.truth.development !== "none_found"), fresh = known.filter((c) => stillNew(c.truth.development, set.category, io.now()));
    io.say(`${fresh.length} of ${known.length} known developments are new enough today to be counted.${fresh.length < LEAST_KNOWN ? ` Fewer than ${LEAST_KNOWN}: find newer ones before you spend anything.` : ""}`); io.say(`Fingerprint of the rules: ${io.rules}`); io.say("Dry run: nothing was sent and no key was asked for."); return 0; }
  if (frozen !== io.rules) { io.say(`${frozen ? "The rules on this computer are not the ones that were approved" : "Say which rules were approved with --frozen="} (here: ${io.rules}). Nothing was sent.`); return 1; }
  if (k.rules && k.rules !== io.rules) { io.say(`The first answers were bought with other rules (${k.rules}). One check has one set of rules. Nothing was sent.`); return 1; }
  const open = ["companyenrich", "predictleads"].filter((t) => !terms.split(",").includes(t)); if (open.length) { io.say(`Terms not marked as accepted: ${open.join(", ")}. Nothing was sent.`); return 1; }
  if (live === "rest") { if (first.some((c) => !k.done[c.id])) { io.say("The first five are not finished. Nothing was sent."); return 1; } const s = await score(k, set, io); if (s.broken.length) { io.say(`The first five already break: ${s.broken.join(", ")}. The check ends here. Nothing was sent.`); return 1; } }
  if (k.spend.some((r) => r.state === "sent") || k.ledger.some((r) => r.state === "uncertain" || r.state === "reserved")) { io.say("A charge is unclear. Look it up on the provider's usage page and send me this output first. Nothing was sent."); return 1; }
  if (!todo.length) { io.say("Nothing left to do."); return 0; }
  if (!io.confirm("This spends real money.", `SPEND UP TO $${most.toFixed(2)}`)) { io.say("Nothing was sent."); return 1; }
  const keys = { firecrawl: io.key("firecrawl"), apify: io.key("apify") }; let halt: string | null = null; k.rules = io.rules;
  for (const c of todo) { halt = await one(k, set, c, terms, keys, io); if (halt) break; io.say(`done  ${c.id}  $${(k.done[c.id].without.spent_usd + k.done[c.id].with.spent_usd).toFixed(4)}`); }
  io.say(`Used or held: $${spentUsd(k).toFixed(3)} of $${LIMIT.total_usd.toFixed(2)}. Compare it with the usage pages of Firecrawl and Apify.`);
  if (halt) { io.say(`STOPPED: ${halt}. Send me this output before running it again.`); return 1; }
  for (const l of show(await score(k, set, io), set)) io.say(l); return 0;
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, json = (f: string) => JSON.parse(Deno.readTextFileSync(f)), out = new URL("./out/", import.meta.url), file = new URL("live.json", out);
  if (!flag("set") || !flag("seen") || !flag("seal")) { console.error("Use --set=private.json --seen=a.json,b.json --seal=seal.json"); Deno.exit(2); }
  const seen = flag("seen")!.split(",").flatMap((f) => (json(f).companies as { name?: string }[]).map((c) => c.name ?? ""));
  Deno.exit(await main(Deno.args, json(flag("set")!), seen, json(flag("seal")!), {
    rules: (await frozenRules()).print,
    fetch: (u, i) => fetch(u, i), say: (s) => console.log(s), read: json, write: (name, v) => { Deno.mkdirSync(out, { recursive: true }); Deno.writeTextFileSync(new URL(name, out), JSON.stringify(v, null, 1) + "\n", { mode: 0o600 }); }, now: () => new Date(), clock: () => performance.now(), follow: followPage,
    key: (w) => w === "firecrawl" ? hidden("Firecrawl test key (hidden): ") : hidden("Apify token (hidden): ", /^apify_api_[A-Za-z0-9]{20,80}$/, "an Apify token (apify_api_…)"), confirm: (q, a) => prompt(`${q}\nType "${a}" to continue:`)?.trim() === a,
    load: () => { try { return json(file.pathname); } catch (e) { if (e instanceof Deno.errors.NotFound) return null; throw e; } },
    save: (k) => { Deno.mkdirSync(out, { recursive: true }); const t = new URL("live.json.new", out); Deno.writeTextFileSync(t, JSON.stringify(k), { mode: 0o600 }); Deno.renameSync(t, file); },
  }));
}
