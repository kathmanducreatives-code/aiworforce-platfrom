// WHERE DID THE MONEY GO? Free: reads four files of out/, sends nothing, asks for no key.
//
//   reconcile.ts [--dir=…]
//
// Three different amounts are easily mixed up:
//   · what was really paid or held for the recovery requests (out/recovery.json)
//   · what the replay counts, as if the product asked everything itself (out/recovery-result*.json). An estimate
//   · what the benchmark cost when it was run (out/test.json)
// This goes from the first to the second, line by line. What it cannot explain it prints as not explained.
//
// What is printed holds ids, amounts and fixed words only. No name, address, link or text of a provider.

import { CREDIT_USD } from "../../supabase/functions/_shared/research/sources.ts";
import { type Kept, plainSpent } from "../alexandria-bench/paired/run.ts";
import { spent as creditsOf } from "../alexandria-smoke/run.ts";
import { type Journal, KIND, type Plan, spentUsd } from "./recover.ts";
import { folder, type Replay } from "./replay.ts";

export interface Result { kind: string; spent_usd: number; before: Replay; after: Replay }
export interface Files { journal: Journal; plan: Plan; kept: Kept; /** By file name. */ results: [string, Result][] }
type Row = Journal["rows"][number]; type Asked = Replay["rows"][number]["asked"][number] & { id: string };

const num = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null, same = (a: number, b: number) => Math.abs(a - b) < 1e-9;
/** What the answer itself says it cost, in dollars. Null: it says nothing, and the published price was used. */
export function statedUsd(r: Pick<Row, "body" | "source">): number | null {
  let o: { creditsUsed?: unknown; data?: { creditsCost?: unknown; metadata?: { creditsUsed?: unknown } } } | null = null; try { o = JSON.parse(r.body); } catch { return null; }
  const c = num(o?.creditsUsed) ?? num(o?.data?.creditsCost) ?? num(o?.data?.metadata?.creditsUsed); return c === null ? null : +(c * CREDIT_USD).toFixed(5);
}
const asked = (x: Replay): Asked[] => x.rows.flatMap((r) => r.asked.map((a) => ({ ...a, id: r.id }))), sum = (xs: readonly { usd: number }[]) => +xs.reduce((n, x) => n + x.usd, 0).toFixed(5);
/** What is in `a` and not in `b`. Two equal questions count twice. */
function minus(a: readonly Asked[], b: readonly Asked[]): Asked[] { const left = [...b]; return a.filter((x) => { const at = left.findIndex((y) => y.id === x.id && y.source === x.source && y.outcome === x.outcome && same(y.usd, x.usd)); if (at < 0) return true; left.splice(at, 1); return false; }); }

/** Is there an answer to such a question of this company in the benchmark's own file? Nothing is assumed to come from there. */
function onFile(k: Kept, a: Asked): boolean {
  if (a.source.startsWith("alexandria/")) return k.ledger.some((r) => r.missionId === `paired-${a.id}` && `alexandria/${r.capability}` === a.source && r.state === "settled");
  const at: Record<string, string> = { "firecrawl/company_page": "https://api.firecrawl.dev/v2/scrape", "firecrawl/read_article": "https://api.firecrawl.dev/v2/scrape", "firecrawl/company_news": "https://api.firecrawl.dev/v2/search", "apify/company_record": "https://api.apify.com/" }, from = at[a.source];
  return !!from && k.plain.some((r) => r.about === a.id && r.state === "answered" && r.key.startsWith(from));
}

export interface Bridge { before: number; bought: number; read_free: number; on_file: number; not_asked_any_more: number; after: number; /** In the estimate, and no answer was found that it could stand for. */ not_explained: number; unknown: Asked[]; /** Paid, and nothing in the estimate stands for it. */ outside: Row[]; free: Asked[] }
export function bridge(j: Journal, r: Result, k: Kept): Bridge {
  const was = asked(r.before), is = asked(r.after), added = minus(is, was), rows = j.rows.filter((x) => x.state === "settled" && x.http !== null), taken = new Set<Row>(), bought: Asked[] = [], rest: Asked[] = [];
  for (const a of added) { const hit = rows.find((x) => !taken.has(x) && x.id === a.id && x.source === a.source && same(x.held_usd, a.usd)); if (hit) { taken.add(hit); bought.push(a); } else rest.push(a); }
  // How many more front pages were read free on this computer. Each counts as one credit, because the product would pay for it.
  const more = new Map(r.after.rows.map((x) => [x.id, x.pages_read_free - (r.before.rows.find((y) => y.id === x.id)?.pages_read_free ?? 0)])), free = rest.filter((a) => { const n = more.get(a.id) ?? 0; if (a.source !== "firecrawl/company_page" || n <= 0) return false; more.set(a.id, n - 1); return true; });
  const others = rest.filter((a) => !free.includes(a)), file = others.filter((a) => onFile(k, a)), unknown = others.filter((a) => !file.includes(a));
  return { before: sum(was), bought: sum(bought), read_free: sum(free), on_file: sum(file), not_asked_any_more: sum(minus(was, is)), after: sum(is), not_explained: sum(unknown), unknown, outside: j.rows.filter((x) => !taken.has(x) && x.held_usd > 0), free };
}

export function reconcile(f: Files): string[] {
  const usd = (n: number) => `$${n.toFixed(4)}`, line = (what: string, n: number | string) => `  ${`${what} `.padEnd(72)}${typeof n === "number" ? usd(n) : n}`, held = spentUsd(f.journal), rows = f.journal.rows, apify = (r: Row) => r.source.startsWith("apify/"), credits = rows.filter((r) => !apify(r)).reduce((n, r) => n + r.held_usd, 0) / CREDIT_USD;
  const differs = rows.filter((r) => { const s = statedUsd(r); return s !== null && !same(s, r.held_usd); }), p = plainSpent(f.kept.plain), bench = +(p.credits * CREDIT_USD + p.usd + creditsOf(f.kept.ledger) * CREDIT_USD).toFixed(5), unclear = rows.filter((r) => r.state === "sent");
  return [`RECONCILIATION: ${KIND}. Free: nothing was sent.`, "",
    "A  EVERY REQUEST THAT LEFT               at most    counted    the answer itself says", ...f.plan.items.map((i) => { const r = rows.findLast((x) => x.question === i.question); if (!r) return `  ${String(i.n).padStart(2)}  ${i.id}  ${i.source.padEnd(30)} not sent`; const s = statedUsd(r); return `  ${String(i.n).padStart(2)}  ${i.id}  ${i.source.padEnd(30)} ${usd(r.most_usd).padEnd(11)}${usd(r.held_usd).padEnd(11)}${s === null ? r.held_usd === 0 ? `nothing (${r.detail ?? r.outcome})` : "nothing, so the published price" : usd(s)}${s !== null && !same(s, r.held_usd) ? "   DIFFERENT" : ""}${r.state === "sent" ? "   charge unclear, held in full" : ""}`; }),
    line("together, really paid or held", held), line("of it unclear and held at the highest price", +unclear.reduce((n, r) => n + r.held_usd, 0).toFixed(5)), `  ${differs.length ? `${differs.length} amounts differ from what the answer says. Look at the usage page before anything else is bought.` : "Nowhere does an answer state another amount."}`, "",
    ...f.results.flatMap(([name, r]) => { const b = bridge(f.journal, r, f.kept); return [`B  FROM "BEFORE" TO "AFTER" in out/${name}.json (${r.after.method.split(",")[0]})`, line("before, as the product would count all ten", b.before), line("+ answers bought in this recovery", b.bought), line(`+ front pages read free on this computer, counted at one credit (${b.free.length})`, b.read_free), line("+ answers of the benchmark that are asked for now as well", b.on_file), line("- questions that are not asked any more", b.not_asked_any_more), line(`+ NOT EXPLAINED${b.unknown.length ? `: ${b.unknown.map((a) => `${a.id} ${a.source}`).join(", ")}` : ""}`, b.not_explained), line("= after", b.after),
      `  Paid and not in the estimate: ${b.outside.length ? b.outside.map((x) => `${x.id} ${x.source} ${usd(x.held_usd)}`).join(", ") : "nothing"}. ${same(r.spent_usd, held) ? "The file states the same amount as the journal." : `PROBLEM: the file states ${usd(r.spent_usd)}.`}`, ""]; }),
    ...(f.results.length ? [] : ["B  There is no result file yet. Run recover.ts with --result, which is free.", ""]),
    "C  REALLY PAID FOR THESE TEN COMPANIES", line("the benchmark of 2026-12-31, both ways together", bench), line("this recovery", held), line("together", +(bench + held).toFixed(5)), "  Earlier small tests are not in these files. The estimate under B is not money that was spent.", "",
    "D  COMPARE BY HAND with the providers' usage pages", line(`Firecrawl, ${[...new Set(rows.filter((r) => !apify(r)).map((r) => r.sent_at.slice(0, 10)))].sort().join(", ") || "no day"}, this recovery`, `${+credits.toFixed(3)} credits`), line("Apify, this recovery", +rows.filter(apify).reduce((n, r) => n + r.held_usd, 0).toFixed(5))];
}

if (import.meta.main) {
  const dir = folder(Deno.args.find((a) => a.startsWith("--dir="))?.slice(6) ?? null), read = <T>(name: string): T | null => { try { return JSON.parse(Deno.readTextFileSync(new URL(`out/${name}.json`, dir))); } catch (e) { if (e instanceof Deno.errors.NotFound) return null; throw e; } };
  const journal = read<Journal>("recovery"), plan = read<Plan>("recovery-plan"), kept = read<Kept>("test"); if (!journal || !plan || !kept) { console.error("out/recovery.json, out/recovery-plan.json or out/test.json is missing."); Deno.exit(1); }
  for (const l of reconcile({ journal, plan, kept, results: ["recovery-result", "recovery-result-3"].flatMap((n) => { const r = read<Result>(n); return r ? [[n, r] as [string, Result]] : []; }) })) console.log(l);
}
