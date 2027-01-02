// THE PAID PART OF THE WRITING BENCHMARK. It does nothing unless a person has approved this stage and this amount.
//
//   deno run --allow-read scripts/content-bench/live.ts                     plan and prices, no network
//   ... live.ts --live --stage smoke --budget-usd 0.30                      paid; needs LYRA_BENCH_APPROVED
//
// Run by hand with the vendor keys in the environment. It never touches Agentory's database or a workspace.
//   * One request per draft. No retries. A failed request is recorded, not repeated.
//   * Before each request: spent so far + the most this one could cost must fit the budget, or the run stops.
//     The most it could cost: one token per character in, the full output limit out.
//   * A reply without a usage count, or no reply at all, is charged at that maximum.
// Replies go to stdout as {id, run, reply, truncated, ...}, ready for run.ts --score, --sheet and --summary.

import { openAIChatBody } from "../../supabase/functions/_shared/aiProvider.ts";
import { priceModelCall, readModelUsage } from "../../supabase/functions/_shared/modelCostModel.ts";
import { type BenchCase, BUSINESSES, CASES } from "./cases.ts";
import { type RoleName, ROLES } from "./roles.ts";
import { promptFor } from "./score.ts";
import { contentPlanSchema } from "../../supabase/functions/_shared/contentWriting.ts";

export interface Writer { id: string; model: string; vendor: "anthropic" | "openai"; effort: "low" | null; role: RoleName; max_output: number; /** The vendor holds the reply to our shape (LYRA_STRUCTURED_OUTPUT). */ schema?: true; why: string }
const PRODUCT_LIMIT = 2048;
/** The model run-agent uses for LYRA (aiProvider ANTHROPIC_MODEL; a test compares them). */
export const TODAY = "claude-haiku-4-5-20251001";
export const WRITERS: readonly Writer[] = [
  { id: "today", model: TODAY, vendor: "anthropic", effort: null, role: "shipped", max_output: PRODUCT_LIMIT, why: "what customers get now" },
  { id: "today-fixed-role", model: TODAY, vendor: "anthropic", effort: null, role: "proposed", max_output: PRODUCT_LIMIT, why: "the same model without the contradicting role text" },
  { id: "haiku-5.5", model: "claude-haiku-5-5", vendor: "anthropic", effort: null, role: "proposed", max_output: PRODUCT_LIMIT * 2, why: "a tenth of the price, and a successor if today's model retires; it may think first, so more room" },
  { id: "terra-6.1", model: "gpt-6.1-terra", vendor: "openai", effort: "low", role: "proposed", max_output: PRODUCT_LIMIT * 2, why: "already supported by LYRA's routing setting" },
  { id: "today-exact-shape", model: TODAY, vendor: "anthropic", effort: null, role: "proposed", max_output: PRODUCT_LIMIT, schema: true, why: "does an enforced reply shape end the unreadable replies, and does the writing suffer?" },
];
const pick = (kinds: Record<string, string>) => CASES.filter((c) => kinds[c.business] === c.kind);
export interface Stage { cases: readonly BenchCase[]; writers: readonly string[]; repeats: number; cap_usd: number; goal: string }
export const STAGES: Readonly<Record<string, Stage>> = {
  smoke: { cases: pick(Object.fromEntries(BUSINESSES.map((b, i) => [b.id, (["idea", "signal", "revision", "limits", "audience", "platform"])[i % 6]]))), writers: ["today", "today-fixed-role"], repeats: 1, cap_usd: 0.3,
    goal: "Do replies parse, and do the real token counts match the estimate?" },
  // The smoke cases again, twice each, with and without the enforced shape.
  shape: { cases: pick(Object.fromEntries(BUSINESSES.map((b, i) => [b.id, (["idea", "signal", "revision", "limits", "audience", "platform"])[i % 6]]))), writers: ["today-fixed-role", "today-exact-shape"], repeats: 2, cap_usd: 0.5,
    goal: "Does an enforced shape make every reply readable, with the facts as good as before?" },
  compare: { cases: CASES, writers: WRITERS.filter((w) => !w.schema).map((w) => w.id), repeats: 1, cap_usd: 2, goal: "Which writer, and does the role text matter?" },
  // The chosen writer only: name it with --writer.
  confirm: { cases: CASES, writers: [], repeats: 3, cap_usd: 1.5, goal: "Is it 85%? 180 drafts, two graders." },
};

export const promptOf = (w: Writer, c: BenchCase) => promptFor(c, ROLES[w.role]);
const price = (w: Writer, input: number, output: number) => priceModelCall({ model: w.model, usage: { input_tokens: input, cached_input_tokens: 0, output_tokens: output } }).estimated_usd ?? Infinity;
export function mostItCanCost(w: Writer, c: BenchCase): number { const p = promptOf(w, c); return price(w, p.system.length + p.user.length + 100, w.max_output); }
/** Four and a half characters a token and 450 tokens out (1,300 when the model thinks first): the first live Scribe run used 3,153 in, 308 out. */
export function likelyCost(w: Writer, c: BenchCase): number { const p = promptOf(w, c); return price(w, Math.ceil((p.system.length + p.user.length) / 4.5), w.max_output > PRODUCT_LIMIT ? 1300 : 450); }

export function planFor(name: string, writer?: string) {
  const s = STAGES[name];
  if (!s) throw new Error(`unknown stage ${name}`);
  const ids = s.writers.length ? s.writers : writer ? [writer] : [];
  const writers = ids.map((id) => { const w = WRITERS.find((x) => x.id === id); if (!w) throw new Error(`unknown writer ${id}`); return w; });
  const sum = (f: (w: Writer, c: BenchCase) => number) => writers.reduce((a, w) => a + s.cases.reduce((b, c) => b + f(w, c), 0), 0) * s.repeats;
  return { stage: name, goal: s.goal, writers, cases: s.cases, repeats: s.repeats, drafts: writers.length * s.cases.length * s.repeats, cap_usd: s.cap_usd, likely_usd: sum(likelyCost), theoretical_max_usd: sum(mostItCanCost) };
}
export const approvalText = (stage: string, budget: number) => `I approve up to $${budget.toFixed(2)} for the LYRA writing benchmark, stage ${stage}`;
export function mayRun(stage: string, budget: number, approved: string | undefined): string | null {
  if (!STAGES[stage]) return "unknown stage";
  if (!Number.isFinite(budget) || budget <= 0) return "--budget-usd must be a positive amount";
  if (budget > STAGES[stage].cap_usd) return `stage ${stage} is capped at $${STAGES[stage].cap_usd.toFixed(2)}`;
  if (approved !== approvalText(stage, budget)) return `not approved: LYRA_BENCH_APPROVED must be exactly "${approvalText(stage, budget)}"`;
  return null;
}

export interface Row { id: string; run: string; writer: string; reply: string; truncated: boolean; http: number; ms: number; input_tokens: number | null; output_tokens: number | null; cost_usd: number; charged: "metered" | "assumed_maximum"; spent_usd: number }
interface Deps { fetch: typeof fetch; keys: Record<Writer["vendor"], string | undefined>; emit: (r: Row) => void; timeoutMs?: number }

export async function runPlan(plan: ReturnType<typeof planFor>, budget: number, d: Deps): Promise<{ sent: number; spent_usd: number; stopped: string | null }> {
  let spent = 0, sent = 0;
  for (const w of plan.writers) if (!d.keys[w.vendor]) return { sent, spent_usd: 0, stopped: `no ${w.vendor} key` };
  for (let rep = 1; rep <= plan.repeats; rep++) for (const c of plan.cases) for (const w of plan.writers) {
    const most = mostItCanCost(w, c), key = d.keys[w.vendor]!, p = promptOf(w, c), t0 = Date.now();
    if (spent + most > budget) return { sent, spent_usd: spent, stopped: `the next draft could pass $${budget.toFixed(2)}` };
    let http = 0, data: { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; content?: unknown; stop_reason?: string } | null = null;
    sent++;
    try {
      const msgs = [{ role: "user" as const, content: p.user }];
      const res = await d.fetch(w.vendor === "openai" ? "https://api.openai.com/v1/chat/completions" : "https://api.anthropic.com/v1/messages", {
        method: "POST", signal: AbortSignal.timeout(d.timeoutMs ?? 60_000),
        headers: { "Content-Type": "application/json", ...(w.vendor === "openai" ? { Authorization: `Bearer ${key}` } : { "x-api-key": key, "anthropic-version": "2023-06-01" }) },
        body: JSON.stringify(w.vendor === "openai" ? { ...openAIChatBody(w.model, [{ role: "system", content: p.system }, ...msgs], {}, w.effort ?? undefined), max_completion_tokens: w.max_output } : { model: w.model, max_tokens: w.max_output, system: p.system, messages: msgs, ...(w.schema ? { output_config: { format: { type: "json_schema", schema: contentPlanSchema(c.surface, c.format ?? null) } } } : {}) }),
      });
      http = res.status;
      data = await res.json().catch(() => null);
    } catch { http = 0; }
    const usage = readModelUsage(data), metered = http === 200 && usage.input_tokens != null && usage.output_tokens != null;
    const cost = metered ? priceModelCall({ model: w.model, usage }).estimated_usd ?? most : most;
    spent += cost;
    const reply = w.vendor === "openai" ? String(data?.choices?.[0]?.message?.content ?? "") : ((data?.content ?? []) as { text?: string }[]).map((x) => x?.text ?? "").join("\n").trim();
    d.emit({ id: c.id, run: `${w.id}#${rep}`, writer: w.id, reply, truncated: data?.stop_reason === "max_tokens" || data?.choices?.[0]?.finish_reason === "length", http, ms: Date.now() - t0,
      input_tokens: usage.input_tokens ?? null, output_tokens: usage.output_tokens ?? null, cost_usd: cost, charged: metered ? "metered" : "assumed_maximum", spent_usd: Math.round(spent * 1e6) / 1e6 });
  }
  return { sent, spent_usd: spent, stopped: null };
}

if (import.meta.main) {
  const at = (f: string) => { const i = Deno.args.indexOf(f); return i >= 0 ? Deno.args[i + 1] : undefined; };
  if (!Deno.args.includes("--live")) {
    for (const s of Object.keys(STAGES)) {
      const p = planFor(s, at("--writer") ?? "today-fixed-role");
      console.log(JSON.stringify({ stage: s, goal: p.goal, writers: p.writers.map((w) => w.id), drafts: p.drafts, likely_usd: +p.likely_usd.toFixed(3), cap_usd: p.cap_usd, most_without_the_cap_usd: +p.theoretical_max_usd.toFixed(2) }));
    }
    console.log(JSON.stringify({ per_draft_usd: Object.fromEntries(WRITERS.map((w) => [w.id, +(CASES.reduce((a, c) => a + likelyCost(w, c), 0) / CASES.length).toFixed(5)])) }));
  } else {
    const stage = at("--stage") ?? "", budget = Number(at("--budget-usd")), no = mayRun(stage, budget, Deno.env.get("LYRA_BENCH_APPROVED"));
    if (no) { console.error(no); Deno.exit(3); }
    const end = await runPlan(planFor(stage, at("--writer")), budget, { fetch, keys: { anthropic: Deno.env.get("ANTHROPIC_API_KEY"), openai: Deno.env.get("OPENAI_API_KEY") }, emit: (r) => console.log(JSON.stringify(r)) });
    console.error(JSON.stringify(end));
  }
}
