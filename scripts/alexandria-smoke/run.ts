// THE FIRST REAL ALEXANDRIA CALLS, run by a person on their own computer. Uses the product's own
// plan, policy, client and reader. No database, no hosted function, no customer.
//
//   run.ts                     the plan and its cost. Sends nothing, needs no key
//   run.ts --contract          FREE. Do the 12 tools still exist at the reviewed price?
//   run.ts --live=first        at most 1 credit: one free lookup and one 1-credit job board
//   run.ts --live=unit         at most 8 credits: two Hirebase jobs, to see how it is billed
//   run.ts --live=all          all 12 tools. Kept answers are reused; at most 80 credits in total, earlier stages included
//   run.ts --reread            FREE and offline. Reads the stored answers again; no key, nothing sent or changed
//   run.ts --recover=<id>      repeat ONE unclear request under its own id (after a minute, within 24 hours)
//   --terms-accepted=a,b       providers whose terms YOU have read and accepted (needed for --live)
//
// The key is typed into a hidden prompt and kept in memory only. Every purchase is written to
// out/journal.json BEFORE it is sent, so stopping the script never loses track of a charge.
// out/ holds licensed answers: it is git-ignored, stays on this computer, and should be deleted
// after the test. out/report.json has no provider data in it and is the file to share.

import { byId, providerOf, REVIEWED_AT, USD_PER_CREDIT } from "../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { sendAlexandria } from "../../supabase/functions/_shared/discoveryProviders/alexandria/client.ts";
import type { AlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { acceptable, compareContract, contractRequest, type ContractRow, nextPage, pilots } from "../../supabase/functions/_shared/discoveryProviders/alexandria/contract.ts";
import { type AlexandriaRequest, type MemoryPurchase, memoryPurchases, type PurchaseLedger } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { type BoardSystem, type Need, type Plan, planLookups, type Step } from "../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import { canonical, foldedIn, type Outcome, readResponse, rowsOf } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { type Context, type Deps, type Evidence, type LookupResult, recoverPurchase, runLookups, translate } from "../../supabase/functions/_shared/discoveryProviders/alexandria/service.ts";
import { inWords, overlaps, quality } from "./quality.ts";
import { chooseWebsite } from "../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import type { FetchLike } from "../../supabase/functions/_shared/discoveryProviders/http.ts";

/** Not a parameter: raising it is a code change. */
export const CAP = 80;
export const WS = "00000000-0000-4000-8000-00000000a1ea";
const MISSION = "smoke-1";

export type Inputs = { watch_titles: string[]; boards: Record<BoardSystem, { slug: string; name: string; domain: string }> } & Record<"website_name" | "website_domain" | "events_domain" | "openings_domain" | "hiring_title" | "hiring_country" | "filing_name" | "filing_domain" | "filing_accession" | "filing_cik" | "trend_term" | "trend_country", string>;
export interface Io {
  fetch: FetchLike; say(s: string): void; key(): string; confirm(question: string, answer: string): boolean;
  load(): MemoryPurchase[]; save(rows: MemoryPurchase[]): void; report(r: unknown): void; now(): Date;
}

/** first: at most 1 credit. unit: Hirebase alone, two jobs, to see how it is billed. all: everything. */
export type Stage = "first" | "unit" | "all";
export async function plans(i: Inputs, stage: Stage): Promise<Plan[]> {
  const board = (system: BoardSystem): Need => ({ need: "company_openings", domain: i.boards[system].domain, board: { system, slug: i.boards[system].slug, confirmed: true } });
  const first: Need[] = [{ need: "company_website", name: i.website_name }, board("lever")];
  const hiring: Need = { need: "companies_hiring", titles: [i.hiring_title], country: i.hiring_country, limit: 2 };
  if (stage === "first") return [await planLookups("lisa", first)];
  if (stage === "unit") return [await planLookups("lisa", [hiring])];
  return [
    await planLookups("lisa", [...first, { need: "company_events", domain: i.events_domain }, { need: "company_openings", domain: i.openings_domain }, hiring,
      board("greenhouse"), board("ashby"), board("workable"), { need: "funding_filing", name: i.filing_name }, { need: "filing_detail", accession: i.filing_accession, cik: i.filing_cik }]),
    await planLookups("lyra", [{ need: "search_interest", terms: [i.trend_term], geo: i.trend_country }, { need: "related_searches", term: i.trend_term, geo: i.trend_country }]),
  ];
}

/** Each answer is read as being about the company its own question named, never one company for all. */
export function contextFor(step: Step, i: Inputs): Context {
  const n = step.need, known = [{ name: i.website_name, domain: i.website_domain }, ...Object.values(i.boards).map(({ name, domain }) => ({ name, domain }))];
  const about = n.need === "funding_filing" ? { name: i.filing_name, domain: i.filing_domain } : "domain" in n ? known.find((k) => k.domain === n.domain) : undefined;
  return { about, category: "expansion", watchTitles: i.watch_titles };
}

/** Why a website was or was not chosen, in counts only. `expected` is the address we know is right. */
export function websiteCheck(name: string, expected: string, data: unknown) {
  const rows = Array.isArray(data) ? data : [], exact = rows.map((r) => chooseWebsite(name, [r]).website), sites = [...new Set(exact.filter((d): d is string => !!d))], got = chooseWebsite(name, data);
  const others = sites.filter((d) => d !== expected), word = (d: string) => d.split(".")[0], at = exact.indexOf(expected);
  return { why: got.why, right: got.website === null ? null : got.website === expected, suggestions: rows.length, with_this_exact_name: exact.filter(Boolean).length, different_addresses: sites.length,
    expected_position: at < 0 ? null : at + 1, others_inside_expected: others.filter((d) => d.endsWith(`.${expected}`)).length, others_same_word_other_ending: others.filter((d) => word(d) === word(expected)).length };
}

/** Counts and field names of one answer. No provider data. */
function summary(step: Step, e: Evidence | null, data: unknown, i: Inputs) {
  const website = e?.website && step.need.need === "company_website" ? websiteCheck(step.need.name, i.website_domain, data) : null;
  return { records: e ? e.observations.length : null, companies: e?.companies.length ?? null, website, left_out: e?.left_out ?? null, billing: billing(step, data), company_fields: step.need.need === "companies_hiring" ? companyFields(data) : null, shape: data === undefined || data === null ? null : shape(data) };
}
/** Per-record prices only: do the records in the answer explain the charge? */
function billing(step: Step, data: unknown) {
  const k = byId(step.capability), listed = rowsOf(data)?.length;
  if (k?.unit !== "record" || listed === undefined) return null;
  const folded = foldedIn(data);
  return { listed, folded, price: k.credits, expected: (listed + folded) * k.credits, asked_for: Number(step.options.limit) };
}
/** Names of the filled-in fields that describe the company. Names only, never a value. */
export function companyFields(data: unknown): string[] {
  const names = new Set<string>(), full = (v: unknown) => v !== null && v !== undefined && v !== "" && !(typeof v === "object" && !Object.keys(v).length);
  for (const r of rowsOf(data) ?? []) for (const [k, v] of Object.entries((r ?? {}) as Record<string, unknown>)) {
    if (k === "company_data" && v && typeof v === "object") { for (const [n, x] of Object.entries(v)) if (full(x) && /^[a-z0-9_]{1,40}$/i.test(n)) names.add(`company_data.${n}`); }
    else if (/^(company_[a-z0-9_.]{1,40}|recruiter_agency)$/i.test(k) && full(v)) names.add(k);
  }
  return [...names].sort();
}
function explain(l: ReturnType<typeof summary>): string | null {
  const more = [l.billing ? `     billing: ${l.billing.listed} listed + ${l.billing.folded} folded duplicates, times ${l.billing.price} = ${l.billing.expected} credits; ${l.billing.asked_for} asked for` : "", l.company_fields?.length ? `     company fields: ${l.company_fields.join(", ")}` : ""].filter(Boolean);
  return [counts(l), ...more].filter(Boolean).join("\n") || null;
}
function counts(l: ReturnType<typeof summary>): string | null {
  if (l.website) return `     website: ${l.website.why}; ${l.website.suggestions} suggestions, ${l.website.with_this_exact_name} with this exact name on ${l.website.different_addresses} addresses; expected address ${l.website.expected_position ? `at position ${l.website.expected_position}` : "not among them"}`;
  if (l.records === null) return null;
  return `     kept ${l.records}, companies ${l.companies}${Object.keys(l.left_out ?? {}).length ? `; left out: ${Object.entries(l.left_out!).map(([k, n]) => `${n} ${k}`).join(", ")}` : ""}`;
}

/** Field names and types only: enough to correct the translation, with no provider data in it. */
export function shape(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return { rows: v.length, ...(v.length && depth < 6 ? { row: shape(v.find((x) => x && typeof x === "object") ?? v[0], depth + 1) } : {}) };
  if (v && typeof v === "object") return depth < 6 ? Object.fromEntries(Object.entries(v).slice(0, 60).map(([k, x]) => [/^[a-z_][a-z0-9_.]{0,40}$/i.test(k) ? k : "(key)", shape(x, depth + 1)])) : "object";
  return v === null ? "null" : typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? "date text" : typeof v;
}

/** The product's ledger, saved to disk before anything is sent and after every answer. */
export function journal(io: Pick<Io, "load" | "save" | "now">, cap = CAP): PurchaseLedger & { rows: MemoryPurchase[]; month(ws: string): number } {
  const l = memoryPurchases({ [WS]: cap }, io.now);
  l.rows.push(...io.load());
  const saved = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => { const r = await f(...a); io.save(l.rows); return r; };
  return { ...l, reserve: saved(l.reserve), finish: saved(l.finish), claimRecovery: saved(l.claimRecovery) };
}
export const spent = (rows: MemoryPurchase[]) => rows.reduce((n, r) => n + (r.state === "released" ? 0 : r.state === "settled" ? r.actual ?? r.credits : r.credits), 0);
const usd = (credits: number) => `$${(credits * USD_PER_CREDIT.free_topup).toFixed(3)}`;

export async function main(args: string[], inputs: Inputs, io: Io): Promise<number> {
  const flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null;
  const known = args.filter((a) => a === "--contract" || a === "--reread" || /^--(live|recover|terms-accepted)=/.test(a));
  if (known.length !== args.length) { io.say(`Unknown option: ${args.find((a) => !known.includes(a))}`); return 2; }
  const live = flag("live"), recover = flag("recover");
  if (live !== null && live !== "first" && live !== "unit" && live !== "all") { io.say("Use --live=first, --live=unit or --live=all"); return 2; }

  if (args.includes("--contract")) {
    io.say(`Free contract check against the list reviewed on ${REVIEWED_AT}. No tool is run.`);
    const key = io.key(), rows: ContractRow[] = [];
    for (const provider of [...new Set(pilots().map((c) => providerOf(c.id)))]) {
      const items: unknown[] = [];
      let ask: AlexandriaRequest | null = contractRequest(provider), o: Outcome = { kind: "nothing_found", credits: 0 };
      for (let page = 0; ask && page < 20; page++) {
        const a = await sendAlexandria({ apiKey: key, fetch: io.fetch }, `alx_${crypto.randomUUID()}`, ask);
        o = readResponse(a.status, a.body);
        if (o.kind !== "found" || o.credits > 0) break;
        const d = o.data as { items?: unknown };
        if (Array.isArray(d.items)) items.push(...d.items);
        ask = nextPage(o.data);
      }
      if (o.kind === "key_rejected") { io.say("The key was rejected. Nothing was charged."); return 1; }
      if ("credits" in o && o.credits > 0) { io.say(`STOP: a free lookup reported ${o.credits} credits.`); return 1; }
      if (o.kind !== "found") { io.say(`${provider}: no answer (${o.kind}${"detail" in o ? `, ${o.detail}` : ""})`); for (const c of pilots().filter((c) => providerOf(c.id) === provider)) rows.push({ id: c.id, findings: ["not_checked"], reviewed: c.credits, now: null, detail: o.kind }); continue; }
      for (const c of pilots().filter((c) => providerOf(c.id) === provider)) rows.push(compareContract(c, { items }));
    }
    for (const r of rows) io.say(`${r.findings.join("+").padEnd(18)} ${r.id.padEnd(46)} reviewed ${r.reviewed}, now ${r.now ?? "?"}${r.detail ? `  (${r.detail})` : ""}`);
    const bad = rows.filter((r) => !acceptable(r)), disputed = rows.filter((r) => r.findings[0] === "unit_disputed");
    io.report({ kind: "contract", at: io.now().toISOString(), rows });
    if (rows.some((r) => r.findings[0] === "not_checked")) { io.say("Some tools could not be checked: no answer. Try again before any --live run."); return 1; }
    io.say(bad.length ? `${bad.length} of ${rows.length} differ. Do not run --live until the list is corrected.` : disputed.length && !bad.length ? `All ${rows.length} are safe to use: ${rows.length - disputed.length} are the same, ${disputed.length} has a known contradiction and is counted at the higher price. Credits used: 0.` : `All ${rows.length} are the same. Credits used: 0.`);
    return bad.length ? 1 : 0;
  }

  if (args.includes("--reread")) {
    if (args.length > 1) { io.say("Use --reread alone."); return 2; }
    const steps = (await plans(inputs, "all")).flatMap((p) => p.steps), lines: unknown[] = [], read: { step: Step; data: unknown; about: Context["about"]; at: Date }[] = [];
    for (const row of io.load()) {
      const o = row.result as Outcome | null, step = steps.find((s) => s.capability === row.capability && canonical(s.options) === canonical(row.request.options));
      if (row.state !== "settled" || o?.kind !== "found") { io.say(`${row.state.padEnd(10)} ${row.capability}: no stored answer to read`); continue; }
      if (!step) { io.say(`skipped    ${row.capability}: asked with other questions than the present inputs`); continue; }
      // Read as on the day it was bought, so the same answer always gives the same counts.
      const l = { capability: row.capability, bought: new Date(row.createdAt).toISOString(), recorded_credits: row.actual, ...summary(step, translate(step, o.data, contextFor(step, inputs), new Date(row.createdAt)), o.data, inputs) };
      const about = contextFor(step, inputs).about, bought = new Date(row.createdAt), q = quality(step, o.data, about, inputs.watch_titles, bought);
      lines.push({ ...l, quality: q }); read.push({ step, data: o.data, about, at: bought });
      io.say(`read       ${row.capability}: ${row.actual} credits recorded`); const x = explain(l); if (x) io.say(x);
      if (q) io.say(`     quality: ${inWords(q)}`);
    }
    const same = overlaps(read, (n) => read[n].at);
    for (const s of same) io.say(`same company, two tools: ${s.tools}: ${inWords(s.counts)}`);
    io.report({ kind: "reread", at: io.now().toISOString(), lines, same_company_two_tools: same });
    io.say(`${lines.length} stored answers read. Nothing was sent, bought or changed.`);
    return lines.length ? 0 : 1;
  }

  const ledger = journal(io);
  const config: AlexandriaConfig = { enabled: true, workspaces: new Set([WS]), testingWorkspaces: new Set([WS]), monthlyCredits: CAP, termsAccepted: new Set((flag("terms-accepted") ?? "").split(",").map((s) => s.trim()).filter(Boolean)), customerUseConfirmed: new Set(), apiKey: null };

  if (recover) {
    const row = ledger.rows.find((r) => r.key === recover);
    if (!row) { io.say("That id is not in out/journal.json."); return 1; }
    if (!config.termsAccepted.has(providerOf(row.capability))) { io.say(`Add --terms-accepted=${providerOf(row.capability)}. Nothing was sent.`); return 1; }
    if (!io.confirm(`Repeat ${row.capability} under the same id. It costs nothing if Firecrawl finished it, and at most ${row.credits} credits if it never arrived.`, "RECOVER")) { io.say("Nothing sent."); return 1; }
    const r = await recoverPurchase(WS, recover, { config: { ...config, apiKey: io.key() }, ledger, fetch: io.fetch, now: io.now });
    io.say(JSON.stringify(r)); return r.status === "settled" || r.status === "released" ? 0 : 1;
  }

  const todo = await plans(inputs, live === "first" || live === "unit" ? live : "all"), used = spent(ledger.rows);
  // What this run can still spend: a kept answer is reused, and an unclear one is held, never bought again.
  const kept = (s: Step) => ledger.rows.some((r) => r.capability === s.capability && canonical(r.request.options) === canonical(s.options) && r.state !== "released" && (r.state !== "settled" || r.deleteBy > io.now().getTime()));
  const most = todo.flatMap((p) => p.steps).reduce((n, s) => n + (kept(s) ? 0 : s.maxCredits), 0);
  for (const p of todo) {
    for (const s of p.steps) io.say(`${(kept(s) ? "kept" : String(s.maxCredits)).padStart(4)}  ${p.agent.padEnd(5)} ${s.capability.padEnd(46)} ${JSON.stringify(s.options)}`);
    for (const s of p.skipped) io.say(`  -  ${p.agent.padEnd(5)} ${s.need}: ${s.reason}`);
  }
  io.say(`At most ${most} more credits (${usd(most)}). Already used or held: ${used}. Together at most ${used + most}. Hard limit: ${CAP} (${usd(CAP)}).`);
  if (todo.some((p) => p.skipped.length)) { io.say("A question is not valid. Correct inputs.json first."); return 1; }
  if (!live) { io.say("Dry run. Nothing was sent."); return 0; }

  const missing = [...new Set(todo.flatMap((p) => p.capabilities.map(providerOf)))].filter((p) => !config.termsAccepted.has(p));
  if (missing.length) { io.say(`Terms not marked as accepted: ${missing.join(", ")}. Nothing was sent.`); return 1; }
  if (used + most > CAP) { io.say(`That could pass the hard limit of ${CAP}. Nothing was sent.`); return 1; }
  if (!io.confirm(`This spends real credits: at most ${most} more.`, `SPEND ${most}`)) { io.say("Nothing sent."); return 1; }

  const deps: Deps = { config: { ...config, apiKey: io.key() }, ledger, fetch: io.fetch, now: io.now }, results: { r: LookupResult; step: Step }[] = [];
  for (const p of todo) {
    const got = await runLookups(p, { workspaceId: WS, missionId: MISSION, planHash: p.planHash, capabilities: p.capabilities, maxCredits: used + most, contactAuthorization: false, approvedBy: "operator", approvedAt: io.now().toISOString() }, { workspaceId: WS, missionId: MISSION }, {}, deps);
    results.push(...got.map((r, n) => ({ r, step: p.steps[n] })));
    // An unclear charge or a wrong price ends the whole test, not only this part.
    if (results.some(({ r, step }) => r.credits > step.maxCredits || r.status === "stopped" || r.status === "charge_unknown" || r.status === "not_recorded")) break;
  }
  const lines = results.map(({ r, step }) => {
    const row = ledger.rows.find((x) => x.key === r.provenance?.requestId), stored = row?.result as { data?: unknown; records?: number; duplicates?: number; statedCredits?: number } | null | undefined;
    return { capability: r.capability, status: r.status, credits: r.credits, returned: stored?.records ?? null, folded_duplicates: stored?.duplicates ?? null, stated_credits: stored?.statedCredits ?? null, reviewed_price: byId(r.capability)?.credits, error: r.detail ?? null, held: r.heldCredits, reused: r.reused, ...summary(step, r.status === "found" && stored?.data !== undefined ? translate(step, stored.data, contextFor(step, inputs), io.now()) : null, stored?.data, inputs) };
  });
  for (const l of lines) { io.say(`${l.status.padEnd(16)} ${String(l.credits).padStart(3)} credits  ${l.held ? `${l.held} held  ` : ""}${l.reused ? "reused  " : ""}${l.capability}${l.error ? ` (${l.error})` : ""}`); const x = explain(l); if (x) io.say(x); }
  for (const l of lines) if (l.stated_credits !== null) io.say(`CHECK: Firecrawl stated ${l.stated_credits} credits for ${l.returned} records of ${l.capability}. Counted at the higher price until the usage page shows which is right.`);
  const total = spent(ledger.rows), unclear = ledger.rows.filter((r) => r.state === "uncertain" || r.state === "reserved");
  io.report({ kind: "live", stage: live, at: io.now().toISOString(), used_or_held: total, cap: CAP, unclear: unclear.map((r) => ({ id: r.key, capability: r.capability, held: r.credits })), lines });
  io.say(`Used or held in total: ${total} of ${CAP} (${usd(total)}). Compare it with Firecrawl's own usage page.`);
  for (const r of unclear) io.say(`UNCLEAR: ${r.capability}. Within 24 hours: --recover=${r.key} --terms-accepted=${providerOf(r.capability)}`);
  return unclear.length || lines.some((l) => l.status === "stopped") || results.some(({ r, step }) => r.credits > step.maxCredits) ? 1 : 0;
}

/** Reads one line without showing it. */
export function hidden(question: string, looksRight = /^fc-[A-Za-z0-9_-]{8,200}$/, what = "a Firecrawl key (fc-…)"): string {
  if (!Deno.stdin.isTerminal()) throw new Error("Run this in a terminal: the key is typed, never piped or passed as an option.");
  Deno.stdin.setRaw(true); // First: nothing typed early is shown.
  Deno.stderr.writeSync(new TextEncoder().encode(question));
  const bytes: number[] = [], b = new Uint8Array(1);
  try {
    while (Deno.stdin.readSync(b)) {
      if (b[0] === 3) { Deno.stdin.setRaw(false); Deno.exit(130); }
      if (b[0] === 13 || b[0] === 10) break;
      if (b[0] === 127 || b[0] === 8) bytes.pop(); else if (b[0] > 32 && b[0] < 127) bytes.push(b[0]);
    }
  } finally { Deno.stdin.setRaw(false); Deno.stderr.writeSync(new TextEncoder().encode("\n")); }
  // Pasting in some terminals wraps the text in "ESC[200~ … ESC[201~"; ESC is dropped above.
  const key = String.fromCharCode(...bytes).replace(/^\[200~/, "").replace(/\[201~$/, "");
  if (!looksRight.test(key)) throw new Error(`That does not look like ${what}. Nothing was sent.`);
  return key;
}

if (import.meta.main) {
  const here = new URL("./", import.meta.url), out = new URL("out/", here), file = (n: string) => new URL(n, out);
  const read = (u: URL): string | null => { try { return Deno.readTextFileSync(u); } catch (e) { if (e instanceof Deno.errors.NotFound) return null; throw e; } };
  // Written beside the old file and then swapped, so an interruption cannot leave half a journal.
  const write = (n: string, v: unknown) => { Deno.mkdirSync(out, { recursive: true }); Deno.writeTextFileSync(file(`${n}.new`), JSON.stringify(v, null, 2), { mode: 0o600 }); Deno.renameSync(file(`${n}.new`), file(n)); };
  const inputs = JSON.parse(read(new URL("inputs.json", here)) ?? read(new URL("inputs.example.json", here))!) as Inputs;
  Deno.exit(await main(Deno.args, inputs, {
    fetch: (u, i) => fetch(u, i), say: (s) => console.log(s), now: () => new Date(), key: () => hidden("Firecrawl test key (hidden): "),
    confirm: (q, a) => prompt(`${q}\nType "${a}" to continue:`)?.trim() === a,
    load: () => JSON.parse(read(file("journal.json")) ?? "[]"), save: (r) => write("journal.json", r), report: (r) => write((r as { kind?: string }).kind === "reread" ? "reread.json" : "report.json", r),
  }));
}
