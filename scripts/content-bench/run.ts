// WRITING BENCHMARK, OFFLINE. There is no code here that calls a model: replies are recorded elsewhere, after
// a paid run has been approved (live.ts), and brought back as a file.
//
//   deno run --allow-read scripts/content-bench/run.ts                      what the set covers
//   deno run --allow-read scripts/content-bench/run.ts --prompts            every prompt, as JSONL
//   deno run --allow-read scripts/content-bench/run.ts --score replies.jsonl    {id, run?, reply, truncated?} per line
//   deno run --allow-read scripts/content-bench/run.ts --why replies.jsonl      what made each unreadable reply unreadable
//   deno run --allow-read scripts/content-bench/run.ts --sheet replies.jsonl    shuffled drafts for graders, no run names
//   deno run --allow-read scripts/content-bench/run.ts --summary replies.jsonl grades.jsonl   {ref, grade, marks?, reason?} per line

import { BUSINESSES, CASES } from "./cases.ts";
import { type FailureCategory, JUDGED } from "./rubric.ts";
import { type Grade, type Marks, promptFor, scoreReply, summarize, whyUnreadable } from "./score.ts";

interface Reply { id: string; run?: string; reply: string; truncated?: boolean; http?: number; output_tokens?: number | null }
const lines = async <T>(p: string): Promise<T[]> => (await Deno.readTextFile(p)).split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as T);
const print = (v: unknown) => console.log(JSON.stringify(v));
const caseOf = (id: string) => { const c = CASES.find((x) => x.id === id); if (!c) throw new Error(`unknown case ${id}`); return c; };
/** Names a draft without naming its run, and orders the sheet the same way every time. */
export async function refOf(r: Reply): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.id}\n${r.run ?? ""}\n${r.reply}`));
  return [...new Uint8Array(h)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
}

if (import.meta.main) {
  const [mode, a, b] = Deno.args;
  if (mode === "--prompts") { for (const c of CASES) print({ id: c.id, ...promptFor(c) }); }
  else if (mode === "--score" && a) { for (const r of await lines<Reply>(a)) print({ run: r.run ?? null, ...scoreReply(caseOf(r.id), r.reply, r) }); }
  else if (mode === "--why" && a) {
    const rows = (await lines<Reply>(a)).map((r) => ({ id: r.id, run: r.run ?? null, ...whyUnreadable(caseOf(r.id), r), characters: r.reply.length, output_tokens: r.output_tokens ?? null, begins: r.reply.slice(0, 80), ends: r.reply.slice(-80) }));
    rows.filter((r) => r.cause !== "readable").forEach(print);
    print({ replies: rows.length, causes: Object.fromEntries([...new Set(rows.map((r) => r.cause))].sort().map((c) => [c, rows.filter((r) => r.cause === c).length])), lost_by_the_product: rows.filter((r) => r.product === "refused").length });
  } else if (mode === "--sheet" && a) {
    const rows = await Promise.all((await lines<Reply>(a)).map(async (r) => {
      const c = caseOf(r.id);
      return { ref: await refOf(r), business: BUSINESSES.find((x) => x.id === c.business)!.audience, asked: c.request ?? (c.idea || c.signal?.title), previous: c.draft ?? null, watch_for: c.trap, facts: c.signal?.facts ?? [], text: scoreReply(c, r.reply, r).text, grade: "", marks: Object.fromEntries(JUDGED.map((d) => [d, null])), reason: "" };
    }));
    rows.sort((x, y) => x.ref.localeCompare(y.ref)).forEach(print);
  } else if (mode === "--summary" && a && b) {
    const grades = await lines<{ ref: string; grade: Grade; marks?: Marks; reason?: FailureCategory | "" }>(b);
    const rows = await Promise.all((await lines<Reply>(a)).map(async (r) => {
      const ref = await refOf(r), mine = grades.filter((g) => g.ref === ref);
      return { run: r.run ?? "run", score: scoreReply(caseOf(r.id), r.reply, r), grades: mine.map((g) => g.grade), marks: mine.map((g) => g.marks ?? {}), reasons: mine.map((g) => g.reason).filter((x): x is FailureCategory => !!x) };
    }));
    for (const run of new Set(rows.map((r) => r.run))) print({ run, ...summarize(rows.filter((r) => r.run === run)) });
  } else {
    const by = (f: (c: typeof CASES[number]) => string) => Object.fromEntries([...new Set(CASES.map(f))].sort().map((k) => [k, CASES.filter((c) => f(c) === k).length]));
    const chars = CASES.map((c) => { const p = promptFor(c); return p.system.length + p.user.length; });
    print({ cases: CASES.length, businesses: BUSINESSES.length, industries: new Set(BUSINESSES.map((x) => x.industry)).size, kinds: by((c) => c.kind), surfaces: by((c) => c.surface), forced_formats: by((c) => c.format ?? "lyra decides"),
      evidence: by((c) => c.signal?.verification ?? "none"), hand_edited: CASES.filter((c) => c.edited).length, prompt_characters: { smallest: Math.min(...chars), largest: Math.max(...chars), total: chars.reduce((x, y) => x + y, 0) } });
  }
}
