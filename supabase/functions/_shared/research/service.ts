// SHARED RESEARCH FOR THE SERVER: what is known already (free), what a person would approve, and the approved run.
//
//   stored   reads the evidence store only. Nothing can be sent: no source is allowed and the limit is zero
//   plan     says what would be asked and the most it can cost, with a hash of exactly that
//   spending, resolve   dollars of this month, and charges only an owner or admin can settle
//   run      needs the hash of the same question. A changed Brain, limit or switch makes it a different question
//
// Everything is off until the switches in config.ts are set. Callers check the person's role before they come here.

import type { CreditDb } from "../creditAuthorization.ts";
import { readAlexandriaConfig } from "../discoveryProviders/alexandria/config.ts";
import { USD_PER_CREDIT } from "../discoveryProviders/alexandria/catalogue.ts";
import type { PurchaseLedger } from "../discoveryProviders/alexandria/ledger.ts";
import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { triggerPriorities } from "../brainStrategy/businessModel.ts";
import { strategyOf } from "../companyBrainAgentViews.ts";
import type { AgentSignal, StoredSignalRow } from "../lisa/weekly.ts";
import type { StoredSource } from "../lisa/reads.ts";
import type { Observation } from "../lisa/types.ts";
import { addressesIn, type Ask_, atlasRequest, eventOf, lisaRequest, lyraRequest, marketSources, observationsOf, researchNote, type ResearchNote, seatOf, withFindings } from "./agents.ts";
import { fitDetail } from "./brain.ts";
import { type EnvReader, purposeOf, readResearchConfig, switchedOff } from "./config.ts";
import type { Supplied } from "../contentIntel/inputs.ts";
import { approvalHash, type Missing, type ResearchRequest, type ResearchResult } from "./contract.ts";
import { type EvidenceStore, hostedEvidence } from "./evidence.ts";
import { type Gateway, gateway } from "./gateway.ts";
import { dollarPurchases, type Meter, spendingMeter } from "./purchases.ts";
import { research } from "./run.ts";
import { type Io, SOURCES } from "./sources.ts";
import type { Judge } from "./standing.ts";

export type ResearchAsk = { agent: "lisa" | "atlas" | "orion"; signal: AgentSignal; row: StoredSignalRow; sources: readonly StoredSource[] } | { agent: "lyra"; terms: string[]; geo: string | null };
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
export interface ServiceDeps { env: EnvReader; db: Db; brain: SharedBrainContext | null; now: Date; clock?: () => number; fetch?: (url: string, init: RequestInit) => Promise<Response>; store?: EvidenceStore; meter?: Meter; purchases?: PurchaseLedger; log?: (line: Record<string, unknown>) => void }
export interface Spending { month: string; limit_usd: number; counted_usd: number; unclear: { id: string; source: string; agent: string; held_usd: number; why: string | null; at: string }[] }
export interface Plan { question: { agent: string; objective: string; about: string; facts: string[] }; known: ResearchNote | null; missing: Missing[]; first_requests: { source: string; at_most_usd: number }[]; sources: string[]; at_most_usd: number; results_for: "our_testing" | "customer"; approval: string }

/** Dollars limit the cost. Steps only end a run that goes on for too long: most of them are page reads at a fifth of a cent. */
export const DEFAULT_USD = 0.05, SECONDS = 60, STEPS = 12;

/** What matters to this customer: the signal's own event, by LISA's relevance rule, and the triggers the Brain names. */
export function judgeFor(s: AgentSignal | null, r: ResearchResult, b: SharedBrainContext | null): Judge {
  const own = s ? eventOf(s, r) : null, named = b ? triggerPriorities(strategyOf(b).understanding) : [], trigger: Judge["trigger"] = (e) => named.find((t) => t.type === e.category)?.because[0] ?? null;
  return { trigger, relevant: (e) => own && e.id === own.id && s && s.relevance.band !== "excluded" && s.relevance.reasons.length ? s.relevance.reasons[0] : trigger(e) };
}

export function researchService(d: ServiceDeps) {
  const config = readResearchConfig(d.env), store = d.store ?? hostedEvidence(d.db), send = d.fetch ?? ((u: string, i: RequestInit) => fetch(u, i));
  const fit = (i: Parameters<typeof fitDetail>[1]) => fitDetail(d.brain, i, d.now).fit, held = (a: ResearchAsk): Observation[] => a.agent === "lyra" ? [] : observationsOf(a.row, a.sources);
  const build = (workspace_id: string, a: ResearchAsk, usd: number, allowed?: string[], again = false): ResearchRequest => ({ ...question(workspace_id, a, usd, allowed), ...(again ? { again: true } : {}) });
  const question = (workspace_id: string, a: ResearchAsk, usd: number, allowed?: string[]): ResearchRequest => {
    const c: Ask_ = { workspace_id, brain: d.brain, now: d.now, limits: { usd, seconds: SECONDS, steps: STEPS }, allowed: allowed ?? SOURCES.filter((s) => config.sources.has(s.id.toLowerCase()) && s.validated && s.agents.includes(a.agent)).map((s) => s.id) };
    if (a.agent === "lyra") return lyraRequest(a.terms, c, a.geo);
    const place = seatOf(a.signal.company.name, observationsOf(a.row, a.sources));
    if (a.agent === "atlas") return atlasRequest({ id: a.signal.id, name: a.signal.company.name, place }, c);
    const lisa = lisaRequest(a.signal, observationsOf(a.row, a.sources), c);
    return a.agent === "lisa" ? lisa : { ...lisa, agent: "orion", objective: "corroborate_event", request_id: `orion:corroborate_event:${a.signal.id}`, need: ["website", "site_proof", "corroboration"] };
  };
  const io = (approvedBy: string): Io => {
    const fire = d.env("SHARED_RESEARCH_FIRECRAWL_API_KEY")?.trim(), apify = d.env("SHARED_RESEARCH_APIFY_API_TOKEN")?.trim(), alexandria = readAlexandriaConfig(d.env);
    return { ...(fire ? { firecrawl: { key: fire, fetch: send } } : {}), ...(apify ? { apify: { token: apify, fetch: send } } : {}), ...(alexandria.enabled ? { alexandria: { config: alexandria, ledger: d.purchases ?? dollarPurchases(d.db, config.maxUsdPerMonth), fetch: send, approvedBy } } : {}) } as Io;
  };
  const real = (by: string) => gateway({ config, io: io(by), meter: d.meter ?? spendingMeter(d.db as CreditDb, config.maxUsdPerMonth), log: (l) => (d.log ?? ((x) => console.log(JSON.stringify(x))))(l) });
  const go = (r: ResearchRequest, g: Gateway, a: ResearchAsk) => research(r, { config, gateway: g, store, now: d.now, clock: d.clock ?? (() => Date.now()), fit, observations: held(a), claims: addressesIn(held(a)) });
  const note = (a: ResearchAsk, r: ResearchResult): ResearchNote | null => a.agent === "lyra" ? null : researchNote(r, judgeFor(a.signal, r, d.brain), d.brain, d.now);
  const cap = (usd: number | null) => Math.min(usd ?? DEFAULT_USD, config.maxUsdPerRun);

  return {
    off: (workspace: string) => switchedOff(config, workspace),
    /** Null: nothing is stored about this company, so the signal stays exactly as it was. */
    async stored(workspace: string, a: ResearchAsk & { signal: AgentSignal }): Promise<{ signal: AgentSignal; note: ResearchNote } | null> {
      if (switchedOff(config, workspace)) return null;
      const r = await go(build(workspace, a, 0, []), real("nobody"), a); // no source is allowed, so nothing can be sent
      return r.evidence.length ? { signal: withFindings(a.signal, r), note: note(a, r)! } : null;
    },
    /** `again`: a person wants questions that were asked before, and left something open, to be bought once more. */
    async plan(workspace: string, a: ResearchAsk, usd: number | null, again = false): Promise<Plan> {
      const r = build(workspace, a, cap(usd), undefined, again), g = real("nobody"), asked: Plan["first_requests"] = [];
      // The real checks, and then nothing is sent. What is asked later depends on the answers, so only the limit is a promise.
      const dry: Gateway = { refuses: g.refuses, call: (x, ask) => { asked.push({ source: x.id, at_most_usd: ask.usd }); return Promise.resolve({ outcome: "refused", usd: 0, found: {}, detail: "plan_only" }); } };
      const out = await go(r, dry, a);
      return { question: { agent: r.agent, objective: r.objective, about: r.subject.kind === "company" ? r.subject.name : r.subject.terms.join(", "), facts: r.need }, known: out.evidence.length ? note(a, out) : null, missing: out.missing, first_requests: asked, sources: r.allowed, at_most_usd: asked.length ? r.limits.usd : 0, results_for: purposeOf(config, workspace), approval: await approvalHash(r) };
    },
    async run(workspace: string, a: ResearchAsk, usd: number | null, approval: string, approvedBy: string, again = false): Promise<{ ok: false; error: "approval_does_not_match" } | { ok: true; result: ResearchResult; note: ResearchNote | null; /** News at a company that is no customer, as material for LYRA's desk. */ market_sources: Supplied[] }> {
      const r = build(workspace, a, cap(usd), undefined, again);
      if (approval !== await approvalHash(r)) return { ok: false, error: "approval_does_not_match" };
      const result = await go(r, real(approvedBy), a);
      return { ok: true, result, note: note(a, result), market_sources: a.agent === "lyra" ? [] : marketSources(result, judgeFor(a.signal, result, d.brain)) };
    },
    /** This month in dollars, the limit that applies, and every charge that waits for a person. */
    async spending(workspace: string): Promise<Spending> {
      const { data, error } = await d.db.rpc("research_spending", { p_workspace: workspace, p_month_usd: config.maxUsdPerMonth, p_usd_per_credit: USD_PER_CREDIT.free_topup });
      if (error) throw new Error("research spending could not be read"); return data as Spending;
    },
    /** A person read the provider's bill. Only then is an unclear charge settled, and its question free to be asked again. */
    async resolve(workspace: string, id: string, usd: number, actor: string, note: string): Promise<boolean> {
      const { data, error } = await d.db.rpc("research_purchase_resolve", { p_workspace: workspace, p_id: id, p_usd: usd, p_actor: actor, p_note: note });
      if (error) throw new Error("the charge could not be settled"); return data === true;
    },
    dispute: (workspace: string, id: string, actor: string, reason: string) => store.dispute(workspace, id, actor, reason, d.now),
  };
}
