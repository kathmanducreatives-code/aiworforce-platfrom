// TARGETED RECOVERY: the questions replay 2 left open, asked once, for real. Nothing else.
//
//   recover.ts --reference=reference/reference.json                          free: works out the list, writes out/recovery-plan.json
//   recover.ts --reference=… --live --plan=<12 characters>                    PAID: sends exactly that list, each request once
//              [--charge-checked]                                             only after an unclear charge, see below
//              [--terms-accepted=companyenrich,predictleads]                  only if the list holds an Alexandria request
//   recover.ts --reference=… --result                                         free: what the answers changed, by today's rules
//   reconcile.ts                                                              free: where the money went
//
// WHAT THIS IS. The DEVELOPMENT set: ten companies the rules were written for. It is not the benchmark of 2026-12-31, whose
// files are only read, and not the sealed evaluation of twenty fresh companies, which this script never opens.
//
// WHAT KEEPS IT SMALL
//   · only questions that replay 2 (out/replay-2.json) printed as open. Anything else the rules think of is listed, never sent
//   · a question that was answered then is read from the file. One that was sent then without a clear answer is not sent again
//   · the list is fixed first and has a fingerprint. --live sends that list or nothing, and compares every request with it
//   · HARD_CAP_USD cannot be raised by an option. A request is written down at its highest price before it leaves
//   · one attempt each. An unclear charge, a higher price or a refusal by the provider ends the run
//   · after an unclear charge the rest goes on only with --charge-checked, which a person types after a look at the usage page.
//     The unclear one counts at its highest price and is never sent again. After a higher price nothing goes on
//   · a request the provider refused unpaid (a mistyped key) may be sent at the next start, after a new typed yes
//   · the product's own gateway checks switches, licences and prices. The workspace is our own test workspace
//
// The result under the second version of the rules is in out/recovery-result.json and is not written again. --result now uses
// the third version and writes out/recovery-result-3.json. The answers are the same ones; nothing is bought for it.
//
// The files in out/ hold licensed answers and stay on this computer. What is printed holds ids, counts and fixed words only.

import { canonical, sha256 } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { readAlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { type MemoryPurchase, memoryPurchases } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import type { FetchLike } from "../../supabase/functions/_shared/discoveryProviders/http.ts";
import { articleKey } from "../../supabase/functions/_shared/research/articles.ts";
import { readResearchConfig } from "../../supabase/functions/_shared/research/config.ts";
import { gateway } from "../../supabase/functions/_shared/research/gateway.ts";
import { type Ask, CREDIT_USD, type Source, sourceById, type State } from "../../supabase/functions/_shared/research/sources.ts";
import { LEAD_STEPS, STEPS } from "../../supabase/functions/_shared/research/standing.ts";
import type { Kept } from "../alexandria-bench/paired/run.ts";
import { hidden, journal } from "../alexandria-smoke/run.ts";
import { type Follow, followPage } from "../reference-data/sameSite.ts";
import { couldTell, folder, isKept, type Later, leadWithoutProof, type Replay, replay, type Row, type Saved, savedFiles } from "./replay.ts";

/** Fixed here. The sum of what replay 2 left open, at the dearest published rate. */
export const HARD_CAP_USD = 0.032, MOST_REQUESTS = 10;
export const KIND = "development set, targeted recovery 1" as const;
const WS = "00000000-0000-4000-8000-00000000a1ea"; // our own test workspace, the same as in the purchase journal

export interface Item { n: number; id: string; source: string; most_usd: number; question: string; options: Record<string, unknown>; /** What was known when the question came up. */ state: Omit<State, "now"> & { now: string }; /** Fingerprint of the one request it makes. */ http: string }
export interface Plan { kind: typeof KIND; not_the_benchmark: true; not_the_sealed_evaluation: true; made_on: string; cap_usd: number; open_then: number; items: Item[]; left_out: { id: string; source: string; why: string }[] }
interface Sent { question: string; id: string; source: string; state: "sent" | "settled" | "refused_unpaid"; most_usd: number; held_usd: number; outcome: string | null; detail: string | null; http: number | null; body: string; sent_at: string }
export interface Journal { kind: typeof KIND; plan: string; rows: Sent[]; ledger: MemoryPurchase[]; /** Why it must not go on. Only a person removes it. */ halt: string | null }
/** Only what is compared with the earlier run. */
export interface Before { method: string; rows: { id: string; lacking: { source: string; usd: number }[] }[] }
export interface Io { read<T>(name: string): T | null; write(name: string, v: unknown): void; fetch: FetchLike; follow: Follow; say(s: string): void; key(which: "firecrawl" | "apify"): string; confirm(question: string, answer: string): boolean; now(): Date }

export const questionOf = async (source: string, options: unknown): Promise<string> => (await sha256(`${source}|${canonical(options)}`)).slice(0, 16);
export const planHash = async (p: Plan): Promise<string> => (await sha256(canonical(JSON.parse(JSON.stringify({ cap: p.cap_usd, items: p.items }))))).slice(0, 12);
export const spentUsd = (j: Journal): number => +j.rows.reduce((n, r) => n + r.held_usd, 0).toFixed(5);
const print = (url: string, body: unknown) => sha256(`${url}\n${body ?? ""}`), plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** Left, and not refused unpaid: never again. */
const gone = (j: Journal | null, i: Item) => !!j?.rows.some((r) => r.question === i.question && r.state !== "refused_unpaid");
const stateOf = (i: Item): State => ({ ...plain(i.state), now: new Date(i.state.now) }) as State;

/** The switches of this one run: our test workspace, the sources on the list, and the cap. */
function switches(sources: readonly string[], terms: string, key: string) {
  const env: Record<string, string> = { SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: WS, SHARED_RESEARCH_TESTING_WORKSPACES: WS, SHARED_RESEARCH_SOURCES: [...new Set(sources)].join(","), SHARED_RESEARCH_MAX_USD_PER_RUN: String(HARD_CAP_USD),
    ALEXANDRIA_ENABLED: "true", ALEXANDRIA_WORKSPACES: WS, ALEXANDRIA_TESTING_WORKSPACES: WS, ALEXANDRIA_MONTHLY_CREDITS: String(Math.floor(HARD_CAP_USD / CREDIT_USD)), ALEXANDRIA_TERMS_ACCEPTED: terms, ALEXANDRIA_FIRECRAWL_API_KEY: key };
  const read = (x: string) => env[x]; return { config: readResearchConfig(read), alexandria: readAlexandriaConfig(read) };
}
/** Every request the source would send for this question, without sending one. */
async function rehearse(x: Source, a: Ask, s: State): Promise<{ url: string; body: string }[]> {
  const seen: { url: string; body: string }[] = [], fetch: FetchLike = (url, init) => { seen.push({ url, body: String(init.body ?? "") }); return Promise.reject(new Error("rehearsal")); };
  await x.send(a, s, { firecrawl: { key: "none", fetch }, apify: { token: "none", fetch }, alexandria: { config: switches([x.id], x.owner, "none").alexandria, ledger: memoryPurchases({ [WS]: 1000 }, () => s.now), fetch, approvedBy: "rehearsal" } }, AbortSignal.timeout(5_000)).catch(() => null);
  return seen;
}
/** Was this asked then, with or without an answer? The same page, the same search or the same lookup, however it was worded. */
export function askedThen(k: Kept, id: string, x: Source, h: { url: string; body: string }): "answered_then" | "sent_then_without_a_clear_answer" | null {
  const parts = (key: string) => { const n = key.indexOf("\n"); let b: Record<string, unknown> = {}; try { b = JSON.parse(key.slice(n + 1) || "{}"); } catch { /* not JSON */ } return { at: key.slice(0, n).split("?")[0], b }; }, mine = parts(`${h.url}\n${h.body}`);
  if (x.provider === "alexandria") return k.ledger.some((r) => r.missionId === `paired-${id}` && `alexandria/${r.capability}` === x.id && (r.state === "uncertain" || r.state === "reserved")) ? "sent_then_without_a_clear_answer" : null;
  const same = k.plain.filter((r) => r.state !== "released").filter((r) => { if (r.key === `${h.url}\n${h.body}`) return true; const o = parts(r.key); return o.at === mine.at && (typeof mine.b.url === "string" ? typeof o.b.url === "string" && articleKey(o.b.url) === articleKey(mine.b.url) : typeof mine.b.query === "string" ? o.b.query === mine.b.query : r.about === id && canonical(o.b) === canonical(mine.b)); });
  return same.some((r) => r.state === "answered") ? "answered_then" : same.length ? "sent_then_without_a_clear_answer" : null;
}

/** Work the ten companies out again and write down which of the open questions can be asked, each with its exact request. */
export async function makePlan(f: Saved, before: Before, o: { today: string; follow: Follow }): Promise<{ plan: Plan; replay: Replay }> {
  const open: { id: string; x: Source; a: Ask; s: State }[] = [], later: Later = { open: (id, x, a, s) => { open.push({ id, x, a: plain(a), s: structuredClone(s) }); } };
  const now = await replay(f.kept, f.companies, f.reference, f.profile, { today: o.today, proven: f.proven, follow: o.follow, later }), then = before.rows.flatMap((r) => r.lacking.map((l) => ({ id: r.id, ...l }))), free = [...then], items: Item[] = [], left_out: Plan["left_out"] = [];
  for (const { id, x, a, s } of open.sort((p, q) => p.id.localeCompare(q.id))) {
    const no = (why: string) => { left_out.push({ id, source: x.id, why }); }, at = free.findIndex((l) => l.id === id && l.source === x.id && a.usd <= l.usd + 1e-9);
    if (at < 0) { no("not_one_of_the_open_questions_of_replay_2"); continue; } free.splice(at, 1);
    const state = { ...s, request: { ...s.request, workspace_id: WS, limits: { ...s.request.limits, usd: HARD_CAP_USD } } }, question = await questionOf(x.id, a.options), sent = await rehearse(x, a, state);
    if (items.some((i) => i.question === question)) { no("the_same_question_is_on_the_list_already"); continue; }
    if (sent.length !== 1) { no("it_cannot_be_asked_with_one_request"); continue; }
    const was = askedThen(f.kept, id, x, sent[0]); if (was) { no(was); continue; }
    items.push({ n: items.length + 1, id, source: x.id, most_usd: a.usd, question, options: a.options, state: plain({ ...state, now: s.now.toISOString() }), http: await print(sent[0].url, sent[0].body) });
  }
  for (const l of free) left_out.push({ id: l.id, source: l.source, why: "no_longer_open" });
  return { plan: { kind: KIND, not_the_benchmark: true, not_the_sealed_evaluation: true, made_on: o.today, cap_usd: HARD_CAP_USD, open_then: then.length, items, left_out }, replay: now };
}
export const planProblem = (p: Plan): string | null => {
  const sum = p.items.reduce((n, i) => n + i.most_usd, 0);
  return p.kind !== KIND || p.cap_usd !== HARD_CAP_USD ? "this is not a plan of this script" : p.items.length > MOST_REQUESTS ? `more than ${MOST_REQUESTS} requests` : sum > HARD_CAP_USD + 1e-9 ? `the list could cost $${sum.toFixed(4)}, more than the cap` : p.items.some((i) => !sourceById(i.source) || !(i.most_usd >= 0)) ? "an unknown source" : null;
};

/** Send the list. Every row is on disk before its request leaves. */
export async function send(p: Plan, j: Journal, terms: string, keys: { firecrawl: string; apify: string }, io: Io): Promise<void> {
  const save = () => io.write("recovery", j), sw = switches(p.items.map((i) => i.source), terms, keys.firecrawl);
  for (const i of p.items) {
    if (j.halt) return; if (gone(j, i)) continue;
    const before = spentUsd(j); if (before + i.most_usd > HARD_CAP_USD + 1e-9) { j.halt = "the_cap_would_be_passed"; save(); return; }
    const x = sourceById(i.source)!, s = stateOf(i), row: Sent = { question: i.question, id: i.id, source: i.source, state: "sent", most_usd: i.most_usd, held_usd: i.most_usd, outcome: null, detail: null, http: null, body: "", sent_at: io.now().toISOString() }; let calls = 0;
    const exact: FetchLike = async (url, init) => {
      // A second one, such as the same address with "www.": nobody approved it here. It does not leave, and is free.
      if (calls > 0) return new Response('{"success":false,"error":"not approved"}', { status: 500 });
      // Not the approved request: it does not leave.
      if (await print(url, init.body) !== i.http) throw new Error("not the approved request"); calls++;
      const a = await io.fetch(url, init); row.body = await a.text(); row.http = a.status; save(); return new Response(row.body, { status: a.status });
    };
    const g = gateway({ config: sw.config, meter: { reserve: () => Promise.resolve({ ok: true, id: i.question }), settle: () => Promise.resolve(true) }, io: { firecrawl: { key: keys.firecrawl, fetch: exact }, apify: { token: keys.apify, fetch: exact }, alexandria: { config: sw.alexandria, ledger: journal({ load: () => j.ledger, save: (rows) => { j.ledger = rows; save(); }, now: io.now }, Math.floor(HARD_CAP_USD / CREDIT_USD)), fetch: exact, approvedBy: "the operator" } } });
    const ask = { options: i.options, usd: i.most_usd }, no = g.refuses(x, ask, s, HARD_CAP_USD - before); if (no) { j.halt = `refused_before_sending: ${no}`; save(); return; }
    j.rows.push(row); save();
    const a = await g.call(x, ask, s, HARD_CAP_USD - before, 120_000);
    row.outcome = a.outcome; row.detail = a.detail ?? null;
    if (a.outcome === "charge_unclear") { row.held_usd = Math.max(a.usd, i.most_usd); j.halt = `charge_unclear at number ${i.n}`; }
    else { row.state = "settled"; row.held_usd = a.usd; if (a.usd > i.most_usd + 1e-9) j.halt = `a_price_was_higher_than_approved at number ${i.n}`; else if (a.stop) { if (a.usd === 0) row.state = "refused_unpaid"; j.halt = `the_provider_refused at number ${i.n}: ${a.detail ?? ""}`; } }
    save(); io.say(`  ${String(i.n).padStart(2)}  ${i.id}  ${i.source.padEnd(34)} ${a.outcome.padEnd(10)} $${row.held_usd.toFixed(4)}`);
  }
}
/** One search per company: when other answers changed its wording, it is still the answer to that question. */
const ONE_SEARCH = new Set(["firecrawl/second_source", "firecrawl/find_website", "firecrawl/company_news"]);
/** The answers for a replay. A question that is not on file stays open. `used`: which answers the rules asked for. */
export async function answers(j: Journal, p: Plan, used: Set<string>): Promise<NonNullable<Later["answer"]>> {
  const rows = j.rows.filter((r) => r.state === "settled" && r.http !== null), asked = new Map(await Promise.all(p.items.map(async (i) => [canonical(i.options) + i.source, await questionOf(i.source, i.options)] as const)));
  return (id, x, a) => {
    const q = asked.get(canonical(plain(a.options)) + x.id), own = rows.filter((r) => r.id === id && r.source === x.id), r = rows.find((y) => y.question === q) ?? (ONE_SEARCH.has(x.id) && own.length === 1 ? own[0] : undefined);
    if (!r) return null; used.add(r.question); return { response: () => new Response(r.body, { status: r.http! }), row: `recovery ${r.question}\n` };
  };
}

// ── what it changed ──

const show1 = (r: Row) => [`website ${r.website.now}, ${r.website.status}`, `fit ${r.fit.now}`, `findings ${r.findings.map((f) => `${f.step}${f.dated ? "" : " without an exact day"}${f.lacks.length ? ` (${f.lacks.join(", ")})` : ""}`).sort().join("; ") || "none"}`];
export function reassess(before: Replay, after: Replay, j: Journal, p: Plan, used: ReadonlySet<string>): string[] {
  const n = (x: Replay, f: (r: Row) => boolean) => x.rows.filter(f).length, all = (x: Replay) => x.rows.flatMap((r) => r.findings), old = (x: Replay) => x.rows.flatMap((r) => r.old_claims), line = (what: string, ...v: (string | number)[]) => `  ${what.padEnd(52)}${v.map((y) => String(y).padEnd(15)).join("")}`.trimEnd(), two = (what: string, f: (x: Replay) => string | number) => line(what, f(before), f(after)), count = (what: string, f: (r: Row) => boolean) => two(what, (x) => n(x, f)), found = (what: string, f: (y: Row["findings"][number], r: Row) => boolean) => two(what, (x) => x.rows.reduce((t, r) => t + r.findings.filter((y) => f(y, r)).length, 0));
  const cost = (x: Replay) => x.rows.reduce((t, r) => t + r.asked.reduce((a, b) => a + b.usd, 0), 0), left = (x: Replay) => x.rows.flatMap((r) => r.lacking.map((l) => ({ id: r.id, ...l }))), changed = after.rows.filter((r) => show1(r).join() !== show1(before.rows.find((y) => y.id === r.id)!).join()), spent = spentUsd(j), head = line("", "before", "after");
  const unused = j.rows.filter((r) => r.state === "settled" && r.http !== null && !used.has(r.question));
  return [`RESULT: ${KIND}.`, "Not the benchmark of 2026-12-31: that result stays as it was. Not the sealed evaluation: it was not opened.", "The rules were written for these ten companies. A good result here says nothing about others.", "The reference was made by software and was not reviewed by people.", "before = saved answers only. after = with the new answers. The rules are the same in both.", "",
    "THE REQUESTS", ...p.items.map((i) => { const r = j.rows.findLast((y) => y.question === i.question); return `  ${String(i.n).padStart(2)}  ${i.id}  ${i.source.padEnd(34)} ${r ? `${r.state === "sent" ? "NO CLEAR ANSWER" : r.outcome}${r.detail ? ` (${r.detail})` : ""}, $${r.held_usd.toFixed(4)}${r.state === "settled" && !used.has(i.question) ? ", not needed by the rules any more" : ""}` : "not sent"}`; }), "",
    `1 WHICH COMPANY IS IT${head.slice(21)}`, count("websites right", (r) => r.website.now === "right"), count("websites wrong", (r) => r.website.now === "WRONG"), count("  and called verified", (r) => r.website.now === "WRONG" && r.website.status === "verified"), count("no website named", (r) => r.website.now === "none"), count("websites not checked", (r) => r.website.now === "not_checked"), count("verified", (r) => r.website.status === "verified"), count("supported", (r) => r.website.status === "supported"), count("unclear which company", (r) => r.website.status === "ambiguous"), "",
    "2 DID IT HAPPEN", found("findings", () => true), found("with an exact day", (y) => y.dated), found("with a second independent source", (y) => y.sources >= 2), found("told by the company itself", (y) => y.support === "self_reported"), found("only reported, something basic is open", (y) => y.step === "reported"), "",
    "3 IS IT A CUSTOMER", count("answered rightly, for the company found", (r) => r.fit.now === "right"), count("  and proven to be the company meant", (r) => r.fit.now === "right" && r.website.status === "verified"), count("wrongly called a customer", (r) => r.fit.now === "WRONGLY_A_FIT"), count("wrongly refused", (r) => r.fit.now === "wrongly_refused"), count("not decided", (r) => r.fit.now === "not_decided"), two("a lead without a proven company (must be 0)", (x) => x.rows.reduce((t, r) => t + leadWithoutProof(r), 0)), found("a lead at a company that is no customer", (y, r) => LEAD_STEPS.has(y.step) && r.fit.truth === "does_not_fit"), "",
    "4 WHAT IS THE EVIDENCE WORTH", ...STEPS.map((s) => found(s.replace(/_/g, " "), (y) => y.step === s)), two("old findings still shown, same article", (x) => `${old(x).filter(isKept).length} of ${old(x).length}`), "  Whether a finding is useful or true is not measured here. Two people decide that.", "",
    "5 WHAT DID IT COST", two("as the product would count it, all ten", (x) => `$${cost(x).toFixed(4)}`), line("really spent or held for these requests", "", `$${spent.toFixed(4)}`), line("the cap", "", `$${HARD_CAP_USD.toFixed(4)}`), line("companies where something changed", "", changed.length), line("for each of them", "", changed.length ? `$${(spent / changed.length).toFixed(4)}` : "-"), line("answers paid for and not used", "", unused.length), "",
    "WHAT CHANGED, company by company", ...(changed.length ? changed.flatMap((r) => { const was = show1(before.rows.find((y) => y.id === r.id)!), is = show1(r); return was.flatMap((w, i) => w === is[i] ? [] : [`  ${r.id}  ${w}  ->  ${is[i]}`]); }) : ["  nothing"]), "",
    "STILL OPEN. None of this was sent, and none of it is approved.", ...(left(after).map((l) => `  ${l.id}  ${l.source.padEnd(50)} at most $${l.usd.toFixed(4)}   could tell: ${couldTell(l.source)}`)), ...(left(after).length ? [] : ["  nothing"])];
}

export async function main(args: string[], f: Saved, io: Io): Promise<number> {
  const flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, live = args.includes("--live"), result = args.includes("--result"), today = io.now().toISOString().slice(0, 10), odd = args.find((a) => !/^--(live|result|charge-checked)$|^--(reference|dir|plan|terms-accepted)=/.test(a));
  if (odd || (live && result)) { io.say(odd ? `Unknown option: ${odd}. Nothing was sent.` : "Use --live or --result, not both."); return 2; }
  const pages = io.read<Record<string, Awaited<ReturnType<Follow>> | null>>("recovery-pages") ?? {}, follow: Follow = async (u) => { if (!(u in pages)) pages[u] = await io.follow(u).catch(() => null); const p = pages[u]; if (!p) throw new Error("not opened"); return p; };
  const saved = io.read<Plan>("recovery-plan"), j = io.read<Journal>("recovery");

  if (!live && !result) {
    const before = io.read<Before>("replay-2"); if (!before?.rows || !String(before.method).startsWith("shared-research-2,")) { io.say("out/replay-2.json is missing. It names the open questions, so nothing can be planned without it."); return 1; }
    if (j?.rows.length) { io.say("Requests were sent already, so the list stays as it is. Use --result."); return 1; }
    const { plan } = await makePlan(f, before, { today, follow }), bad = planProblem(plan); io.write("recovery-pages", pages); if (bad) { io.say(`Not usable: ${bad}. Nothing was sent.`); return 1; }
    io.write("recovery-plan", plan); const needs = [...new Set(plan.items.map((i) => sourceById(i.source)!).filter((x) => x.provider === "alexandria").map((x) => x.owner))];
    for (const l of [`PLAN: ${KIND}. Nothing was sent.`, `Replay 2 left ${plan.open_then} questions open. ${plan.items.length} are on this list.`, "", ...plan.items.map((i) => `  ${String(i.n).padStart(2)}  ${i.id}  ${i.source.padEnd(34)} at most $${i.most_usd.toFixed(4)}   could tell: ${couldTell(i.source)}`), ...(plan.left_out.length ? ["", "NOT ON THE LIST", ...plan.left_out.map((l) => `      ${l.id}  ${l.source.padEnd(34)} ${l.why}`)] : []), "",
      `At most $${plan.items.reduce((n, i) => n + i.most_usd, 0).toFixed(4)}. The cap is $${HARD_CAP_USD.toFixed(4)} and cannot be raised by an option.`, `Keys needed: ${[...new Set(plan.items.map((i) => sourceById(i.source)!.provider === "apify" ? "Apify" : "Firecrawl"))].join(", ") || "none"}. Terms needed: ${needs.join(", ") || "none"}.`, `Fingerprint of this list: ${await planHash(plan)}`]) io.say(l);
    return 0;
  }
  if (!saved || planProblem(saved)) { io.say(`There is no usable plan${saved ? `: ${planProblem(saved)}` : ""}. Nothing was sent.`); return 1; }
  const hash = await planHash(saved); if (j && j.plan !== hash) { io.say("out/recovery.json belongs to another list. Nothing was sent."); return 1; }
  if (result) {
    if (!j?.rows.length) { io.say("Nothing was sent yet, so there is no result."); return 1; }
    const used = new Set<string>(), o = { today, proven: f.proven, follow }, before = await replay(f.kept, f.companies, f.reference, f.profile, o), after = await replay(f.kept, f.companies, f.reference, f.profile, { ...o, later: { answer: await answers(j, saved, used) } }); io.write("recovery-pages", pages);
    io.write("recovery-result-3", { kind: KIND, not_the_benchmark: true, not_the_sealed_evaluation: true, human_reviewed: false, plan: hash, spent_usd: spentUsd(j), halt: j.halt, before, after }); for (const l of reassess(before, after, j, saved, used)) io.say(l); if (j.halt) io.say(`\nIT STOPPED EARLY: ${j.halt}.`); return 0;
  }
  // ── paid ──
  if (flag("plan") !== hash) { io.say(`The fingerprint does not match the list on this computer (${hash}). Nothing was sent.`); return 1; }
  const unclear = !!j?.rows.some((r) => r.state === "sent"), known = !j?.halt || /^(charge_unclear|the_provider_refused) /.test(j.halt);
  if (!known || (unclear && !args.includes("--charge-checked"))) { io.say(`The last run ended with: ${j!.halt ?? "a charge that is unclear"}. ${known ? "Look at the provider's usage page first. Then add --charge-checked to go on with the others." : "This list does not go on."} Nothing was sent.`); return 1; }
  const todo = saved.items.filter((i) => !gone(j, i)), need = new Set(todo.map((i) => sourceById(i.source)!.provider)), terms = flag("terms-accepted") ?? "", lacking = [...new Set(todo.map((i) => sourceById(i.source)!).filter((x) => x.provider === "alexandria" && !terms.split(",").includes(x.owner)).map((x) => x.owner))];
  if (lacking.length) { io.say(`Terms not marked as accepted: ${lacking.join(", ")}. Nothing was sent.`); return 1; } if (!todo.length) { io.say("Nothing left to send. Use --result."); return 0; }
  const most = todo.reduce((n, i) => n + i.most_usd, 0), book: Journal = j ?? { kind: KIND, plan: hash, rows: [], ledger: [], halt: null };
  io.say(`${todo.length} requests, at most $${most.toFixed(3)}. Development set, not the benchmark and not the sealed evaluation.`);
  if (!io.confirm("This spends real money.", `SPEND UP TO $${most.toFixed(3)}`)) { io.say("Nothing was sent."); return 1; }
  book.halt = null; await send(saved, book, terms, { firecrawl: need.has("firecrawl") || need.has("alexandria") ? io.key("firecrawl") : "", apify: need.has("apify") ? io.key("apify") : "" }, io);
  io.say(`Spent or held: $${spentUsd(book).toFixed(4)} of $${HARD_CAP_USD.toFixed(4)}. Compare it with the provider's usage page.`);
  if (book.halt) { io.say(`STOPPED: ${book.halt}. Nothing more was sent.`); return 1; } io.say("Done. Now run it with --result, which is free."); return 0;
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, dir = folder(flag("dir")), out = new URL("out/", dir); if (!flag("reference")) { console.error("Use --reference=reference/reference.json"); Deno.exit(2); }
  Deno.exit(await main(Deno.args, savedFiles(dir, flag("reference")!), {
    read: (name) => { try { return JSON.parse(Deno.readTextFileSync(new URL(`${name}.json`, out))); } catch (e) { if (e instanceof Deno.errors.NotFound) return null; throw e; } },
    write: (name, v) => { const t = new URL(`${name}.json.new`, out); Deno.writeTextFileSync(t, JSON.stringify(v, null, 1) + "\n", { mode: 0o600 }); Deno.renameSync(t, new URL(`${name}.json`, out)); },
    fetch: (u, i) => fetch(u, i), follow: followPage, say: (s) => console.log(s), now: () => new Date(), confirm: (q, a) => prompt(`${q}\nType "${a}" to continue:`)?.trim() === a,
    key: (w) => w === "firecrawl" ? hidden("Firecrawl test key (hidden): ") : hidden("Apify token (hidden): ", /^apify_api_[A-Za-z0-9]{20,80}$/, "an Apify token (apify_api_…)"),
  }));
}
