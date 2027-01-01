// THE FRESH CHECK of the shared-research rules, on a sealed set nobody tuned them on. Run by a person on their own computer.
// Without --live it sends nothing and needs no key. No database, no hosted function, no model, no customer.
//
//   live.ts --set=private.json --seen=a.json,b.json --seal=seal.json                 what it would do and the most it can cost
//   live.ts … --live=first --terms-accepted=companyenrich,predictleads               the first five companies
//   live.ts … --live=rest  --terms-accepted=companyenrich,predictleads               the others, only when the first five broke no stop limit
//   live.ts … --score                                                                free: the result again. Opens public pages
//
// Each company is researched twice from ONE store: first without Alexandria, then with it. What the first pass bought is
// reused, so the second pass shows exactly what Alexandria adds and what that costs.
//
// private.json: {"reference":"automated"|"people","category":"expansion","customer":{"country":"United States","min":20,"max":500},
//   "companies":[{"id":"s01","name":"…","truth":{"website":"…"|null,"fits":true|false|null}}]}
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
import { research } from "../../supabase/functions/_shared/research/run.ts";
import { CREDIT_USD } from "../../supabase/functions/_shared/research/sources.ts";
import { STEPS, standing } from "../../supabase/functions/_shared/research/standing.ts";
import type { Results } from "../alexandria-bench/paired/paired.ts";
import { checkWebsites } from "../alexandria-bench/paired/websites.ts";
import { hidden, journal, spent as credits } from "../alexandria-smoke/run.ts";
import { type Follow, followPage, isRight, type SameSite } from "../reference-data/sameSite.ts";
import { type Seal, setProblems, unbroken } from "./seal.ts";

export interface LiveSet { reference: "automated" | "people"; category: LisaCategory; customer: { country: string; min: number; max: number }; companies: { id: string; name: string; truth: { website: string | null; fits: boolean | null } }[] }
/** Fixed here, before any result. Per company for both passes together, and for the whole check. */
export const LIMIT = { company_usd: 0.05, total_usd: 1, first: 5 } as const;
/** The limits that protect against wrong answers, as agreed for the earlier benchmark or stricter. Breaking one ends the check. */
export const STOP_LIMITS = { wrong_websites: 1, wrong_but_verified: 0, wrongly_a_fit: 0 } as const;
const PLAIN = ["firecrawl/company_page", "firecrawl/find_website", "firecrawl/company_news", "firecrawl/second_source", "apify/company_record"], ADDED = ["alexandria/companyenrich/companies/autocomplete", "alexandria/predictleads/companies/news-events"];
const WS = "00000000-0000-4000-8000-00000000a1ea"; // the same test workspace as the purchase journal

interface Spend { key: string; source: string; held: number; state: "sent" | "settled" }
export interface Kept { seal: string; started: Record<string, string>; spend: Spend[]; ledger: MemoryPurchase[]; evidence: Assertion[]; done: Record<string, { without: ResearchResult; with: ResearchResult; ms: [number, number] }> }
export interface Io { fetch: FetchLike; say(s: string): void; key(which: "firecrawl" | "apify"): string; confirm(question: string, answer: string): boolean; load(): Kept | null; save(k: Kept): void; now(): Date; clock(): number; follow: Follow }

export const spentUsd = (k: Kept) => +(k.spend.reduce((n, r) => n + r.held, 0) + credits(k.ledger) * CREDIT_USD).toFixed(5);
/** Written to disk before the request leaves. A question that is on file is never sent again, answered or not. */
function fileMeter(k: Kept, save: () => void): Meter {
  return {
    reserve(i) { if (k.spend.some((r) => r.key === i.key)) return Promise.resolve({ ok: false, reason: "asked_before" }); if (spentUsd(k) + i.usd > LIMIT.total_usd + 1e-9) return Promise.resolve({ ok: false, reason: "no_credit" }); k.spend.push({ key: i.key, source: i.source, held: i.usd, state: "sent" }); save(); return Promise.resolve({ ok: true, id: i.key }); },
    settle(id, charged, usd) { const r = k.spend.find((x) => x.key === id)!; r.held = charged ? usd : 0; r.state = "settled"; save(); return Promise.resolve(true); },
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
  const pass = async (name: string, allowed: string[], usd: number) => { const t = io.clock(), r = await research({ contract: RESEARCH_CONTRACT, workspace_id: WS, request_id: `live-${c.id}-${name}`, agent: "lisa", objective: "company_developments", subject: { kind: "company", name: c.name }, need: [...OBJECTIVES.company_developments], category: set.category, brain: brainLimits(brain), evidence: [], window_days: 180, limits: { usd: +Math.max(0, usd).toFixed(5), seconds: 120, steps: 8 }, allowed, only_if_fit: true },
    { config, gateway: g, store, now: at, clock: io.clock, fit: (i) => fitDetail(brain, i, at).fit }); return { r, ms: Math.round(io.clock() - t) }; };
  const left = () => Math.min(LIMIT.company_usd, LIMIT.total_usd - spentUsd(k)), bad = (r: ResearchResult) => ["charge_unclear", "price_higher_than_approved", "provider_stopped"].includes(r.stop) ? r.stop : null;
  const a = await pass("without", PLAIN, left()), stop = bad(a.r); if (stop) return stop;
  const b = await pass("with", [...PLAIN, ...ADDED], left() - a.r.spent_usd); if (bad(b.r)) return bad(b.r);
  k.done[c.id] = { without: a.r, with: b.r, ms: [a.ms, b.ms] }; save(); return null;
}

const ARMS = ["without", "with"] as const;
export async function score(k: Kept, set: LiveSet, io: Pick<Io, "follow" | "now">) {
  const cs = set.companies.filter((c) => k.done[c.id]), proven: SameSite[] = await checkWebsites(cs.filter((c) => c.truth.website).map((c) => ({ id: c.id, website: c.truth.website! })), { results: cs.flatMap((c) => ARMS.map((a) => ({ id: c.id, website: k.done[c.id][a].identity?.site.value ?? null }))) } as unknown as Results, io.follow, io.now().toISOString().slice(0, 10));
  const judge = { relevant: (e: { category: string }) => e.category === set.category ? "watched" : null, trigger: (e: { category: string }) => e.category === set.category ? "watched" : null };
  const rows = cs.map((c) => ({ id: c.id, ms: k.done[c.id].ms, ...Object.fromEntries(ARMS.map((a) => { const r = k.done[c.id][a], s = r.identity?.site, v = s?.value ?? null, t = c.truth; return [a, {
    website: !v ? "none" : t.website ? isRight(c.id, v, t.website, proven) ? "right" : "WRONG" : "not_checkable", status: s?.status ?? "unknown", fit: r.fit === "unknown" ? "not_decided" : t.fits === null ? "not_checkable" : (r.fit === "fits") === t.fits ? "right" : r.fit === "fits" ? "WRONGLY_A_FIT" : "wrongly_refused",
    steps: STEPS.map((x) => standing(r, judge).shown.filter((y) => y.step === x).length), stop: r.stop, usd: r.spent_usd + r.held_usd, asked: r.used.length }]; })) }) as unknown as { id: string; ms: [number, number] } & Record<typeof ARMS[number], { website: string; status: string; fit: string; steps: number[]; stop: string; usd: number; asked: number }>);
  const n = (f: (r: typeof rows[number]["with"]) => boolean) => Math.max(...ARMS.map((a) => rows.filter((r) => f(r[a])).length)), broken = [...(n((r) => r.website === "WRONG") > STOP_LIMITS.wrong_websites ? ["wrong_websites"] : []), ...(n((r) => r.website === "WRONG" && r.status === "verified") > STOP_LIMITS.wrong_but_verified ? ["wrong_but_verified"] : []), ...(n((r) => r.fit === "WRONGLY_A_FIT") > STOP_LIMITS.wrongly_a_fit ? ["wrongly_a_fit"] : [])];
  return { rows, broken };
}
export function show(x: Awaited<ReturnType<typeof score>>, set: LiveSet): string[] {
  const count = (a: typeof ARMS[number], f: (r: typeof x.rows[number]["with"]) => boolean) => x.rows.filter((r) => f(r[a])).length, usd = (a: typeof ARMS[number]) => x.rows.reduce((n, r) => n + r[a].usd, 0).toFixed(4);
  return [set.reference === "people" ? "Measured against answers written by people." : "AUTOMATED: measured against AI-researched answers that no person has reviewed.", ...x.rows.flatMap((r) => ARMS.map((a) => `  ${r.id.padEnd(6)} ${(a === "with" ? "+ Alexandria" : "without").padEnd(13)} website ${r[a].website} (${r[a].status}); fit ${r[a].fit}; findings ${r[a].steps.join("/")}; ${r[a].asked} requests, $${r[a].usd.toFixed(4)}; ${(r.ms[a === "with" ? 1 : 0] / 1000).toFixed(0)} s; ended: ${r[a].stop}`)),
    ...ARMS.map((a) => `${(a === "with" ? "+ Alexandria" : "without").padEnd(13)} websites ${count(a, (r) => r.website === "right")} right, ${count(a, (r) => r.website === "WRONG")} wrong, ${count(a, (r) => r.website === "none")} none; fit ${count(a, (r) => r.fit === "right")} right, ${count(a, (r) => r.fit === "WRONGLY_A_FIT")} wrongly a fit, ${count(a, (r) => r.fit === "wrongly_refused")} wrongly refused, ${count(a, (r) => r.fit === "not_decided")} not decided; $${usd(a)}`),
    x.broken.length ? `STOP: a limit that protects against wrong answers is broken: ${x.broken.join(", ")}.` : "No stop limit is broken.", "Still to be judged by two people: whether each finding is supported by its link, and whether they would act on it."];
}

export async function main(args: string[], set: LiveSet, seen: readonly string[], seal: Seal, io: Io): Promise<number> {
  const live = args.find((a) => a.startsWith("--live="))?.slice(7) ?? null, terms = args.find((a) => a.startsWith("--terms-accepted="))?.slice(17) ?? "", problems = setProblems(set, seen);
  if (!await unbroken(set, seal)) problems.push("this is not the set that was sealed");
  if (!["automated", "people"].includes(set.reference) || set.companies.some((c) => !c.truth || c.truth.website === undefined || ![true, false, null].includes(c.truth.fits))) problems.push("the answers are not complete");
  if (set.companies.length * LIMIT.company_usd > LIMIT.total_usd + 1e-9) problems.push("more companies than the limit allows");
  if (problems.length) { io.say(`Not usable. Nothing was sent.\n  ${problems.join("\n  ")}`); return 1; }
  if (live !== null && live !== "first" && live !== "rest") { io.say("Use --live=first or --live=rest"); return 2; }
  const k = io.load() ?? { seal: seal.sha256, started: {}, spend: [], ledger: [], evidence: [], done: {} }; if (k.seal !== seal.sha256) { io.say("out/live.json belongs to another set. Nothing was sent."); return 1; }
  const first = set.companies.slice(0, LIMIT.first), part = live === "rest" ? set.companies.slice(LIMIT.first) : live === "first" ? first : set.companies, todo = part.filter((c) => !k.done[c.id]), most = Math.min(todo.length * LIMIT.company_usd, LIMIT.total_usd - spentUsd(k));
  if (args.includes("--score")) { for (const l of show(await score(k, set, io), set)) io.say(l); return 0; }
  io.say(`${todo.length} companies to do, at most $${most.toFixed(2)}. Used or held so far: $${spentUsd(k).toFixed(3)} of $${LIMIT.total_usd.toFixed(2)}.`);
  if (live === null) { io.say("Dry run: nothing was sent and no key was asked for."); return 0; }
  const open = ["companyenrich", "predictleads"].filter((t) => !terms.split(",").includes(t)); if (open.length) { io.say(`Terms not marked as accepted: ${open.join(", ")}. Nothing was sent.`); return 1; }
  if (live === "rest") { if (first.some((c) => !k.done[c.id])) { io.say("The first five are not finished. Nothing was sent."); return 1; } const s = await score(k, set, io); if (s.broken.length) { io.say(`The first five already break: ${s.broken.join(", ")}. The check ends here. Nothing was sent.`); return 1; } }
  if (k.spend.some((r) => r.state === "sent") || k.ledger.some((r) => r.state === "uncertain" || r.state === "reserved")) { io.say("A charge is unclear. Look it up on the provider's usage page and send me this output first. Nothing was sent."); return 1; }
  if (!todo.length) { io.say("Nothing left to do."); return 0; }
  if (!io.confirm("This spends real money.", `SPEND UP TO $${most.toFixed(2)}`)) { io.say("Nothing was sent."); return 1; }
  const keys = { firecrawl: io.key("firecrawl"), apify: io.key("apify") }; let halt: string | null = null;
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
    fetch: (u, i) => fetch(u, i), say: (s) => console.log(s), now: () => new Date(), clock: () => performance.now(), follow: followPage,
    key: (w) => w === "firecrawl" ? hidden("Firecrawl test key (hidden): ") : hidden("Apify token (hidden): ", /^apify_api_[A-Za-z0-9]{20,80}$/, "an Apify token (apify_api_…)"), confirm: (q, a) => prompt(`${q}\nType "${a}" to continue:`)?.trim() === a,
    load: () => { try { return json(file.pathname); } catch (e) { if (e instanceof Deno.errors.NotFound) return null; throw e; } },
    save: (k) => { Deno.mkdirSync(out, { recursive: true }); const t = new URL("live.json.new", out); Deno.writeTextFileSync(t, JSON.stringify(k), { mode: 0o600 }); Deno.renameSync(t, file); },
  }));
}
