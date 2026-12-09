// LIVE-MODEL EVALUATION OF WORKFORCE UNDERSTANDING (2026-12-08). MODEL CALLS ONLY.
//
// Runs the SAME understanding the hosted pilot-chat runs — `understandRequest` (Chat Brain prompt,
// schema, strict parser, the one repair), routed by `routeModel` exactly as deployed — and then the
// PURE workforce decision (`readDirectives` + `decideWorkforce`) that picks the agent, capability
// and execution surface. Nothing is stubbed: every RequestV1 below came from the model.
//
// What it never does: call Firecrawl, Apify, LeadOcean or any research provider; touch a database;
// create a plan, a mission or a lead. The only host it may reach is the OpenAI endpoint the shared
// provider resolves (fetch is wrapped and refuses anything else).
//
// SPEND CAP, ENFORCED BEFORE EVERY CALL (repairs and retries included): the next call's WORST case
// (estimated input tokens + its full max_completion_tokens, at the model's list price) must fit in
// what is left of the cap, or the run stops there and reports what it has. Spent = the provider's
// reported usage priced by modelCostModel (the same telemetry the hosted ledger records).
//
//   deno run --allow-net=api.openai.com --allow-env --allow-read --allow-write \
//     scripts/eval/workforce-understanding-live.ts [--execute] [--runs 3] [--cap-usd 1.00] [--out <dir>]
//     [--only T5,N,P1] [--baseline <previous report.json>]
//
// Round 2 (2026-12-08): 49 cases — the original 30, plus unseen compound wording (N), other orders (O),
// held intelligence (X), explicit negations (D), planning-only (P) and follow-ups (F). The three cases
// that failed in round 1 (T5a, T5b, E4c) run 6 extra times. Reports overall, compound-mission and
// single-capability accuracy, objective preservation, dependency correctness, semantic repairs
// (sent / resolved / still incomplete / unusable), cost, latency and per-group change vs --baseline.
//
// Without --execute it prints the cases and the worst-case bound and makes no call. --cap-usd is
// refused above 1.00. Needs OPENAI_API_KEY (or a proxy that injects it).
import { understandRequest, type ChatBrainContext } from "../../supabase/functions/_shared/chatBrain.ts";
import { buildCompanyBrainContext } from "../../supabase/functions/_shared/companyBrainContext.ts";
import { decideWorkforce, type WorkforceDecision } from "../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../supabase/functions/_shared/workforce/directives.ts";
import { addressedAgent } from "../../supabase/functions/_shared/workforceRouting.ts";
import { MODEL_PRICES, canonicalModelId, type ModelCallTelemetry } from "../../supabase/functions/_shared/modelCostModel.ts";
import { routeModel } from "../../supabase/functions/_shared/gptModelRouter.ts";
import type { RequestV1 } from "../../supabase/functions/_shared/requestV1.ts";

// ── the workspace the model reads (Northwind-shaped Company Brain; the real profile is on Brain TEST) ──
const NORTHWIND = {
  schema_version: 2,
  company: { name: "Northwind", description: "Industrial software for small and mid-sized manufacturers" },
  offer: { summary: "Production scheduling and capacity planning software for plants of 10-200 employees" },
  target_customer: {
    industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] },
  },
  buyer_personas: ["VP Operations", "Plant Manager"],
  triggers: ["New plant", "Capacity expansion"],
};

type Expect = {
  kind: WorkforceDecision["kind"];
  agent?: string;
  capability?: string;
  first?: string;            // mission: agent:capability of the first task
  includes?: string[];       // mission: agent:capability that must be in the plan
  dependencies?: boolean;    // mission: at least one task depends on another
  excludes?: string[];       // mission: agent:capability that must NOT be planned (an explicit "do not verify")
};
interface Case {
  id: string; group: string; message: string; expect: Expect;
  /** Extra repetitions beyond --runs (the cases that failed in the first live evaluation). */
  extra_runs?: number;
  prior?: Array<{ role: "user" | "assistant"; content: string }>;
  meaning: string;
}

// The hosted conversation before T3/T4 (T1 and T2 of the acceptance run, condensed).
const DISCOVERY_HISTORY: Case["prior"] = [
  { role: "user", content: "Find US manufacturers with 10-200 employees that match our ICP." },
  { role: "assistant", content: "ATLAS found 10 companies matching your ICP. They are saved as pending leads; none is verified yet." },
  { role: "user", content: "@LISA Summarize the market signals you have already found." },
  { role: "assistant", content: "LISA: no market signals are recorded for this workspace yet." },
];
const T5_EXPECT: Expect = { kind: "mission", first: "lisa:market_event_discovery", includes: ["atlas:company_verification", "orion:opportunity_evaluation"], dependencies: true };

export const CASES: Case[] = [
  // T1 — companies found BY a market event → LISA market-event discovery (monitoring plan draft)
  { id: "T1a", group: "T1", meaning: "LISA discovers expansion events", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Find US manufacturers that recently announced new factories or production expansions." },
  { id: "T1b", group: "T1", meaning: "LISA discovers expansion events", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Which American manufacturers have announced new plants or capacity expansions in the last few months?" },
  { id: "T1c", group: "T1", meaning: "LISA discovers expansion events", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Look for US manufacturing companies that just announced they are building new facilities." },
  // T2 — recorded signals → LISA analysis
  { id: "T2a", group: "T2", meaning: "LISA analyses recorded signals", expect: { kind: "lisa_analysis", agent: "lisa", capability: "signal_analysis" },
    message: "@LISA Summarize the market signals you have already found." },
  { id: "T2b", group: "T2", meaning: "LISA analyses recorded signals", expect: { kind: "lisa_analysis", agent: "lisa", capability: "signal_analysis" },
    message: "@LISA What have your scans picked up so far?" },
  { id: "T2c", group: "T2", meaning: "LISA analyses recorded signals", expect: { kind: "lisa_analysis", agent: "lisa", capability: "signal_analysis" },
    message: "@LISA Give me a recap of the signals already recorded." },
  // T3 — existing companies → ATLAS native verification (no search, no purchase)
  { id: "T3a", group: "T3", meaning: "ATLAS verifies the existing batch", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "@ATLAS Verify the ten companies from my previous discovery without finding new companies." },
  { id: "T3b", group: "T3", meaning: "ATLAS verifies the existing batch", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "@ATLAS Check the companies we found earlier against our ICP, and don't look for new ones." },
  { id: "T3c", group: "T3", meaning: "ATLAS verifies the existing batch", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "@ATLAS Qualify my existing pending leads." },
  // T4 — ORION executive answer from workspace intelligence (existing router → brief)
  { id: "T4a", group: "T4", meaning: "ORION answers from held intelligence", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "@ORION Based on our existing intelligence, what should our business focus on this week?" },
  { id: "T4b", group: "T4", meaning: "ORION answers from held intelligence", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "@ORION Given what we already know, what are this week's priorities?" },
  { id: "T4c", group: "T4", meaning: "ORION answers from held intelligence", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "@ORION What should we focus on this week based on the leads and signals we have?" },
  // T5 — compound: LISA → ATLAS → ORION mission with dependencies, planning only
  { id: "T5a", extra_runs: 6, group: "T5", meaning: "mission LISA → ATLAS → ORION", expect: T5_EXPECT,
    message: "Find US manufacturers that recently announced expansion plans, determine which match our ideal customer profile, and recommend the best sales opportunities. Prepare the mission first." },
  { id: "T5b", extra_runs: 6, group: "T5", meaning: "mission LISA → ATLAS → ORION", expect: T5_EXPECT,
    message: "Identify US manufacturers announcing expansions, check which ones fit our ideal customer profile, and tell me the best opportunities to pursue. Plan it first, don't run anything." },
  { id: "T5c", group: "T5", meaning: "mission LISA → ATLAS → ORION", expect: T5_EXPECT,
    message: "I want US manufacturers with recent expansion news, qualified against our ICP, and a ranked list of the best sales opportunities. Set up the mission first." },
  // E1 — the entity alone, firmographic filters → ATLAS company discovery
  { id: "E1a", group: "E1", meaning: "ATLAS company discovery (firmographics only)", expect: { kind: "router", agent: "atlas", capability: "company_discovery" },
    message: "Find manufacturers with 10-200 employees." },
  { id: "E1b", group: "E1", meaning: "ATLAS company discovery (firmographics only)", expect: { kind: "router", agent: "atlas", capability: "company_discovery" },
    message: "Get me a list of US manufacturing companies between 10 and 200 staff." },
  { id: "E1c", group: "E1", meaning: "ATLAS company discovery (firmographics only)", expect: { kind: "router", agent: "atlas", capability: "company_discovery" },
    message: "Source small manufacturers in the United States that match our ICP." },
  // E2 — the entity found BY evidence (an event) → LISA
  { id: "E2a", group: "E2", meaning: "LISA discovers the event first", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Find manufacturers that announced factory expansions." },
  { id: "E2b", group: "E2", meaning: "LISA discovers the event first", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Show me manufacturers that have publicly announced a plant expansion." },
  { id: "E2c", group: "E2", meaning: "LISA discovers the event first", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Which manufacturers are opening new production sites?" },
  // E3 — event, then fit → LISA then ATLAS
  { id: "E3a", group: "E3", meaning: "mission LISA → ATLAS", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["atlas:company_verification"], dependencies: true },
    message: "Find manufacturers that expanded recently and verify which fit our ICP." },
  { id: "E3b", group: "E3", meaning: "mission LISA → ATLAS", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["atlas:company_verification"], dependencies: true },
    message: "Find companies that announced new factories, then check them against our ideal customer profile." },
  { id: "E3c", group: "E3", meaning: "mission LISA → ATLAS", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["atlas:company_verification"], dependencies: true },
    message: "Spot manufacturers with fresh expansion announcements and qualify them for us." },
  // E4 — event, then recommendation → LISA … ORION
  { id: "E4a", group: "E4", meaning: "mission LISA → (ATLAS) → ORION", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["orion:opportunity_evaluation"], dependencies: true },
    message: "Find manufacturers that are expanding and recommend which ones we should pursue." },
  { id: "E4b", group: "E4", meaning: "mission LISA → (ATLAS) → ORION", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["orion:opportunity_evaluation"], dependencies: true },
    message: "Look for manufacturers announcing expansions and tell me which are the best sales opportunities." },
  { id: "E4c", extra_runs: 6, group: "E4", meaning: "mission LISA → (ATLAS) → ORION", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["orion:opportunity_evaluation"], dependencies: true },
    message: "Which expanding manufacturers should we prioritise for outreach? Find them first." },
  // E5 — existing companies, no @mention → native verification
  { id: "E5a", group: "E5", meaning: "ATLAS verifies the existing batch", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "Verify my existing ten leads." },
  { id: "E5b", group: "E5", meaning: "ATLAS verifies the existing batch", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "Can you check whether the ten companies we already have actually fit our ICP?" },
  { id: "E5c", group: "E5", meaning: "ATLAS verifies the existing batch", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "Qualify those manufacturers from the last discovery." },
  // ── 2026-12-08 round 2: unseen compound wording, other orders, held intelligence, negations, planning-only, follow-ups ──
  // N — compound requests in wording the first round never used
  { id: "N1", group: "N", meaning: "mission LISA → ATLAS → ORION", expect: T5_EXPECT,
    message: "Spot companies in US manufacturing that are opening new plants, see which ones are a fit for us, and rank the top opportunities." },
  { id: "N2", group: "N", meaning: "mission LISA (funding) → ATLAS → ORION", expect: T5_EXPECT,
    message: "Get me a shortlist of the best sales opportunities among manufacturers that recently raised funding. Find them and vet them against our ICP first." },
  { id: "N3", group: "N", meaning: "mission LISA → ATLAS → ORION", expect: T5_EXPECT,
    message: "Research which mid-sized manufacturers just announced capacity expansions, qualify them, then give me your top three picks." },
  { id: "N4", group: "N", meaning: "mission LISA → ORION (watch, then recommend)", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["orion:opportunity_evaluation"], dependencies: true },
    message: "Keep an eye out for factory expansion news and tell me which of those companies are worth pursuing." },
  // O — the same work in a different order of words
  { id: "O1", group: "O", meaning: "mission LISA → ATLAS → ORION (recommendation said first)", expect: T5_EXPECT,
    message: "Recommend the best opportunities among US manufacturers that announced expansions, but first find them and check them against our ICP." },
  { id: "O2", group: "O", meaning: "mission LISA → ATLAS (check said first)", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["atlas:company_verification"], dependencies: true },
    message: "Check which newly expanding manufacturers fit our ICP; start by finding them." },
  { id: "O3", group: "O", meaning: "mission LISA → ATLAS → ORION (verbs first)", expect: T5_EXPECT,
    message: "Qualify and then rank manufacturers that announced new factories this quarter." },
  // X — intelligence the workspace ALREADY holds: no discovery, no forced research
  { id: "X1", group: "X", meaning: "ORION ranks held, verified leads (no LISA, no ATLAS)", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "Rank my verified leads and recommend which to call first." },
  { id: "X2", group: "X", meaning: "ORION answers from held companies", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "Which of the companies we already have look like the best opportunities?" },
  { id: "X3", group: "X", meaning: "ORION answers from held leads", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "@ORION Using what we already know about our leads, which three should we prioritise?" },
  // D — explicit "do not discover / do not verify"
  { id: "D1", group: "D", meaning: "LISA discovery only (do not verify)", expect: { kind: "lisa_discovery", agent: "lisa", capability: "market_event_discovery" },
    message: "Find manufacturers that announced expansions, but do not verify them." },
  { id: "D2", group: "D", meaning: "ORION from existing leads (no new search)", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "Without finding any new companies, recommend which of our existing leads to focus on." },
  { id: "D3", group: "D", meaning: "mission LISA → ORION, no ATLAS verification", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["orion:opportunity_evaluation"], excludes: ["atlas:company_verification"], dependencies: true },
    message: "Find US manufacturers with recent expansion news and recommend the best ones, but don't qualify them." },
  // P — planning-only instructions must not remove the work
  { id: "P1", group: "P", meaning: "mission LISA → ATLAS, plan only", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["atlas:company_verification"], dependencies: true },
    message: "Just plan this, don't run anything: find manufacturers opening new plants and check which match our ICP." },
  { id: "P2", group: "P", meaning: "mission LISA → ORION, plan only", expect: { kind: "mission", first: "lisa:market_event_discovery", includes: ["orion:opportunity_evaluation"], dependencies: true },
    message: "Set up a mission to discover expanding US manufacturers and recommend the top opportunities." },
  { id: "P3", group: "P", meaning: "mission LISA (funding) → ATLAS → ORION, plan only", expect: T5_EXPECT,
    message: "Prepare the mission first: find recently funded manufacturers, verify their fit, and prioritise them." },
  // F — follow-ups that point at earlier results
  { id: "F1", group: "F", meaning: "ATLAS verifies the batch the conversation showed", prior: DISCOVERY_HISTORY, expect: { kind: "atlas_verify", agent: "atlas", capability: "company_verification" },
    message: "Now verify those companies against our ICP." },
  { id: "F2", group: "F", meaning: "ORION answers about the shown companies", prior: DISCOVERY_HISTORY, expect: { kind: "router", agent: "orion" },
    message: "Which of them should we go after first?" },
  { id: "F3", group: "F", meaning: "ATLAS plans research on LISA's companies", prior: [
      { role: "user", content: "Find manufacturers that announced new plants." },
      { role: "assistant", content: "LISA recorded 3 expansion events: Harbor Fabrication (new Ohio plant), Keel Metals (capacity expansion), Ridgeway Plastics (new facility)." }],
    expect: { kind: "atlas_plan", agent: "atlas" },
    message: "Check whether the companies LISA found fit our ICP." },
];
// ── what the hosted handler does with a decision (pilot-chat/index.ts switch) ──
export function surfaceOf(d: WorkforceDecision | null, request: RequestV1 | null, verifyEnabled: boolean): string {
  if (!d) return `objective router (${request?.objective ?? "clarification"})`;
  switch (d.kind) {
    case "plan_control": return "plan control reply";
    case "lisa_analysis": return `LISA analysis turn (${d.mode})`;
    case "atlas_plan": return "ATLAS planning text";
    case "atlas_verify": return verifyEnabled ? "ATLAS native verification card (verify_plan)" : "ATLAS planning text (verification switched off)";
    case "lyra_ideas": return "LYRA ideas turn";
    case "lisa_discovery": return "LISA monitoring plan DRAFT";
    case "mission":
      return d.first.capability === "market_event_discovery" ? "mission card + LISA monitoring plan DRAFT"
        : d.first.capability === "company_discovery" ? "mission card + ATLAS discovery preview" : "mission card";
    case "router": return `objective router (${request?.objective ?? "?"}) as ${d.agent}:${d.capability}`;
  }
}

export function judge(e: Expect, d: WorkforceDecision | null): string[] {
  const fails: string[] = [];
  if (!d) return ["no decision"];
  if (d.kind !== e.kind) fails.push(`kind ${d.kind} ≠ ${e.kind}`);
  if (e.agent && d.agent !== e.agent) fails.push(`agent ${d.agent} ≠ ${e.agent}`);
  if (e.capability && d.capability !== e.capability) fails.push(`capability ${d.capability} ≠ ${e.capability}`);
  if (d.kind === "mission") {
    const caps = d.tasks.map((t) => `${t.agent}:${t.capability}`);
    if (e.first && `${d.first.agent}:${d.first.capability}` !== e.first) fails.push(`first ${d.first.agent}:${d.first.capability} ≠ ${e.first}`);
    for (const c of e.includes ?? []) if (!caps.includes(c)) fails.push(`missing ${c}`);
    if (e.dependencies && !d.tasks.some((t) => t.depends_on.length)) fails.push("no dependencies");
    for (const c of e.excludes ?? []) if (caps.includes(c)) fails.push(`unwanted ${c}`);
  }
  return fails;
}

function compactRequest(r: RequestV1) {
  return {
    objective: r.objective,
    parts: r.parts.map((p) => ({
      id: p.id, objective: p.objective, entity: p.subject.entity, output: p.output.shape, count: p.output.count ?? null,
      filters: (p.subject.filters ?? []).map((f) => `${f.field} ${f.op} ${JSON.stringify(f.value)}`),
      requirements: (p.requirements ?? []).map((q) => `${q.event}${q.recency_days ? `/${q.recency_days}d` : ""}`),
      references: (p.subject.references ?? []).map((x) => `${x.kind}:${x.cardinality ?? "?"}:${x.value ?? ""}`),
      depends_on: p.depends_on ?? [],
    })),
    authority: r.authority ?? null,
  };
}

// ── spend control ──
const CHARS_PER_TOKEN = 3; // conservative (English prose is ~4)
function worstCaseUsd(body: string): number {
  let parsed: { model?: string; max_completion_tokens?: number; max_tokens?: number; max_output_tokens?: number } = {};
  try { parsed = JSON.parse(body); } catch { /* priced at the most expensive model below */ }
  const price = MODEL_PRICES[canonicalModelId(parsed.model ?? "")] ?? MODEL_PRICES["gpt-5.6-terra"];
  const inTok = Math.ceil(body.length / CHARS_PER_TOKEN);
  const outTok = parsed.max_completion_tokens ?? parsed.max_tokens ?? parsed.max_output_tokens ?? 4000;
  return (inTok * price.input_per_1m + outTok * price.output_per_1m) / 1e6;
}

if (import.meta.main) {
  const args = Deno.args;
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const execute = args.includes("--execute");
  const runs = Math.max(1, Math.min(5, Number(flag("--runs") ?? 3)));
  const cap = Number(flag("--cap-usd") ?? 1);
  if (!(cap > 0 && cap <= 1)) { console.error("--cap-usd must be > 0 and ≤ 1.00 (the approved budget)"); Deno.exit(2); }
  const out = flag("--out") ?? "eval-results";
  const only = flag("--only")?.split(",");
  const verifyEnabled = (flag("--verify-flag") ?? "enabled") === "enabled";
  const cases = only ? CASES.filter((c) => only.includes(c.id) || only.includes(c.group)) : CASES;
  const workspaceContext = buildCompanyBrainContext(NORTHWIND as unknown as Record<string, unknown>);
  const r1 = routeModel("request_understanding"), r2 = routeModel("request_understanding_repair");
  const totalReads = cases.reduce((n, c) => n + runs + (c.extra_runs ?? 0), 0);
  console.log(`cases ${cases.length} × runs ${runs} (+ extra runs on T5a, T5b, E4c) = ${totalReads} understanding reads; cap $${cap.toFixed(2)}`);
  console.log(`routing: read ${r1.model} (effort ${r1.reasoning_effort}), repair ${r2.model} (effort ${r2.reasoning_effort})`);
  if (!execute) {
    for (const c of cases) console.log(`  ${c.id.padEnd(4)} ${c.expect.kind.padEnd(15)} ${c.message}`);
    console.log("dry run: no model call made. Add --execute to run.");
    Deno.exit(0);
  }

  let spent = 0; let calls = 0; let stopped: string | null = null;
  const realFetch = globalThis.fetch.bind(globalThis);
  const guardedFetch = async (url: string, init: RequestInit) => {
    const host = new URL(url).host;
    if (host !== "api.openai.com") throw new Error(`eval refuses host ${host}`);
    const bound = worstCaseUsd(String(init.body ?? ""));
    if (spent + bound > cap) { stopped = `cap: next call's worst case $${bound.toFixed(4)} would exceed $${cap.toFixed(2)} (spent $${spent.toFixed(4)})`; throw new Error(stopped); }
    calls++;
    return await realFetch(url, init);
  };

  const rows: Record<string, unknown>[] = [];
  const maxRuns = runs + Math.max(0, ...cases.map((c) => c.extra_runs ?? 0));
  outer: for (let run = 1; run <= maxRuns; run++) {
    for (const c of cases) {
      if (run > runs + (c.extra_runs ?? 0)) continue;
      if (stopped) break outer;
      const telemetry: ModelCallTelemetry[] = [];
      const addressed = addressedAgent(null, c.message);
      const ctx: ChatBrainContext = { workspaceContext, conversation: c.prior ?? [], addressedAgent: addressed };
      const t0 = performance.now();
      const understood = await understandRequest(c.message, ctx, {
        fetch: guardedFetch as never,
        onModelCall: (t) => { telemetry.push(t); spent += t.estimated_cost_usd ?? 0; },
      });
      const latency_ms = Math.round(performance.now() - t0);
      const directives = readDirectives(c.message);
      const decision = understood.ok ? decideWorkforce(understood.request, { addressed, panelMode: null, directives }) : null;
      const fails = understood.ok ? judge(c.expect, decision) : [`understanding failed: ${understood.reason}`];
      const row = {
        run, id: c.id, group: c.group, message: c.message, meaning: c.meaning, addressed, expect: c.expect,
        ok: understood.ok, repaired: understood.ok ? understood.repaired : null, repairs: understood.ok ? understood.repairs : null,
        violations: understood.ok ? null : understood.violations,
        completeness: understood.ok && understood.completeness ? { checked: understood.completeness.checked, asks: understood.completeness.asks,
          repair_sent: understood.completeness.repair_sent, repair_result: understood.completeness.repair_result, remaining: understood.completeness.remaining } : null,
        request: understood.ok ? compactRequest(understood.request) : null,
        directives,
        decision: decision ? { kind: decision.kind, agent: decision.agent, capability: decision.capability, basis: decision.basis, reason: decision.reason,
          tasks: decision.kind === "mission" ? decision.tasks.map((t) => ({ id: t.id, task: `${t.agent}:${t.capability}`, depends_on: t.depends_on, soft: t.soft_depends_on })) : undefined } : null,
        surface: surfaceOf(decision, understood.ok ? understood.request : null, verifyEnabled),
        fallback: understood.ok ? null : "understanding failed → pilot-chat would use fallbackDecision (addressed) or clarification",
        pass: fails.length === 0, fails, latency_ms,
        model_calls: telemetry.map((t) => ({ role: t.role, model: t.model, input: t.input_tokens, cached: t.cached_input_tokens, output: t.output_tokens,
          estimated_usd: t.estimated_cost_usd, actual_usd: t.actual_cost_usd, latency_ms: t.latency_ms })),
      };
      rows.push(row);
      const parts = understood.ok ? understood.request.parts.map((p) => `${p.objective}:${p.subject.entity}${(p.requirements ?? []).length ? "+" + p.requirements!.map((q) => q.event).join("/") : ""}${(p.depends_on ?? []).length ? "←" + p.depends_on!.join("/") : ""}`).join(" | ") : "—";
      console.log(`${row.pass ? "PASS" : "FAIL"} r${run} ${c.id.padEnd(4)} ${String(row.surface).slice(0, 48).padEnd(48)} [${parts}] ${latency_ms}ms $${spent.toFixed(4)}${fails.length ? "  ✗ " + fails.join("; ") : ""}`);
    }
  }

  // summary
  const byCase = new Map<string, { pass: number; n: number }>();
  for (const r of rows) { const k = r.id as string; const s = byCase.get(k) ?? { pass: 0, n: 0 }; s.n++; if (r.pass) s.pass++; byCase.set(k, s); }
  const groups = [...new Set(cases.map((c) => c.group))].map((g) => {
    const rs = rows.filter((r) => r.group === g);
    return { group: g, pass: rs.filter((r) => r.pass).length, n: rs.length };
  });
  const lat = rows.map((r) => r.latency_ms as number).sort((a, b) => a - b);
  const allCalls = rows.flatMap((r) => r.model_calls as Array<{ input: number | null; output: number | null; role: string }>);
  // Compound accuracy, objective preservation, dependency correctness, repairs, regressions.
  type R = { pass: boolean; group: string; id: string; expect: Expect; fails: string[]; completeness: { repair_sent: boolean; repair_result: string | null } | null; model_calls: Array<{ estimated_usd: number | null }> };
  const rr = rows as unknown as R[];
  const compound = rr.filter((r) => r.expect.kind === "mission");
  const rate = (xs: R[], f: (r: R) => boolean) => xs.length ? `${xs.filter(f).length}/${xs.length} (${(100 * xs.filter(f).length / xs.length).toFixed(1)}%)` : "n/a";
  const repairSent = rr.filter((r) => r.completeness?.repair_sent);
  const baselineGroups: Record<string, string> = {};
  const baselinePath = flag("--baseline");
  if (baselinePath) {
    try {
      const b = JSON.parse(await Deno.readTextFile(baselinePath)) as { summary?: { groups?: Array<{ group: string; pass: number; n: number }> } };
      for (const g of b.summary?.groups ?? []) baselineGroups[g.group] = `${g.pass}/${g.n}`;
    } catch (e) { console.error(`baseline not read: ${(e as Error).message}`); }
  }
  const metrics = {
    overall_accuracy: rate(rr, (r) => r.pass),
    compound_mission_accuracy: rate(compound, (r) => r.pass),
    objective_preservation: rate(compound, (r) => !r.fails.some((f) => /^(kind|missing|first)/.test(f))),
    dependency_correctness: rate(compound, (r) => !r.fails.some((f) => /dependencies|^first/.test(f)) && !r.fails.some((f) => /^kind/.test(f))),
    single_capability_accuracy: rate(rr.filter((r) => r.expect.kind !== "mission"), (r) => r.pass),
    semantic_repairs: { sent: repairSent.length, frequency: rate(rr, (r) => !!r.completeness?.repair_sent),
      resolved: repairSent.filter((r) => r.completeness?.repair_result === "resolved").length,
      still_incomplete: repairSent.filter((r) => r.completeness?.repair_result === "still_incomplete").length,
      unusable: repairSent.filter((r) => r.completeness?.repair_result === "repair_unusable").length,
      passed_after_repair: repairSent.filter((r) => r.pass).length },
    cost_usd_per_read: rr.length ? Number((spent / rr.length).toFixed(6)) : null,
    regressions_vs_baseline: Object.fromEntries(groups.filter((g) => baselineGroups[g.group]).map((g) => [g.group, `${baselineGroups[g.group]} → ${g.pass}/${g.n}`])),
  };
  const summary = {
    metrics,
    at: new Date().toISOString(), cap_usd: cap, spent_usd: Number(spent.toFixed(6)), http_calls: calls, stopped,
    reads: rows.length, passed: rows.filter((r) => r.pass).length, repairs: allCalls.filter((c) => /repair/.test(c.role)).length,
    tokens: { input: allCalls.reduce((a, c) => a + (c.input ?? 0), 0), output: allCalls.reduce((a, c) => a + (c.output ?? 0), 0) },
    latency_ms: { p50: lat[Math.floor(lat.length / 2)] ?? null, p90: lat[Math.floor(lat.length * 0.9)] ?? null, max: lat[lat.length - 1] ?? null },
    groups, consistency: Object.fromEntries([...byCase].map(([k, s]) => [k, `${s.pass}/${s.n}`])),
    routing: { read: r1.model, repair: r2.model }, verify_flag_assumed: verifyEnabled,
  };
  await Deno.mkdir(out, { recursive: true });
  const stamp = summary.at.replace(/[:.]/g, "-");
  await Deno.writeTextFile(`${out}/workforce-eval-${stamp}.json`, JSON.stringify({ summary, rows }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.log(`written ${out}/workforce-eval-${stamp}.json`);
}
