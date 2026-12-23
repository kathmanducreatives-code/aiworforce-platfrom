// The BROAD discovery offline world: the real lead-pipeline handler (contract mode, signed plan,
// approval), the async ledgered Apify path and the real HTTP transport, against a fake Apify that
// answers company search and company records from a SYNTHETIC universe (broadDiscovery.ts).
//
// Company-first discovery is OFF in production and on Brain TEST (LEAD_PIPELINE_COMPANY_SEARCH is
// not set, checked 2026-12-23); it is switched on HERE, in the test deps only.
import { handleStrategyRequest, parseStrategyRequest, readPipelineFlags, type StrategyDeps } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { contractModeDeps } from "../../../supabase/functions/_shared/leadPipeline/contractModeDeps.ts";
import type { ContractGenerate } from "../../../supabase/functions/_shared/missionContract/gptInterpreter.ts";
import type { StrategyPlan } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { apifyHttpTransport, memoryRunLedger } from "../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";
import { fakeApify, type FakeApifyOptions } from "../../../scripts/dev/atlas-sim/fakeApifyAsync.ts";
import { deps as baseDeps, WS } from "../_shared/leadPipeline/mrleFixtures.ts";
import { RECORD_PRICING } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import { SEARCH_PRICING, searchDataset, type SyntheticCompany } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { BUILDS, brainDb, NOW, PROFILE, type RunBody } from "./discoveryWorld.ts";
export { WS };

export const SEARCH_ACTOR = "harvestapi/linkedin-company-search";
export const RECORD_ACTOR = "harvestapi/linkedin-company";

export const BROAD_QUERY = "Find 100 US-based B2B manufacturing and distribution companies with 10–200 employees. Exclude consumer retail, recruitment agencies and cryptocurrency businesses.";

/**
 * A RECORDED-SHAPE reading of BROAD_QUERY (no model call is made: `generate` returns this).
 * It is what a correct interpreter should produce; the contract compiler, not this file, decides
 * what becomes a requirement.
 */
export const BROAD_READING = {
  understanding: {
    roles: [], role_match: "any",
    places: [{ span: "US-based", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }],
    industries: [
      { span: "manufacturing", industry: "manufacturing", necessity: "required" },
      { span: "distribution", industry: "industrial distribution", necessity: "required" },
      { span: "B2B", industry: "B2B", necessity: "required" },
      { span: "consumer retail", industry: "consumer retail", necessity: "excluded" },
      { span: "recruitment agencies", industry: "staffing and recruiting", necessity: "excluded" },
      { span: "cryptocurrency businesses", industry: "cryptocurrency", necessity: "excluded" },
    ],
    signals: [], signal_logic: "all", ambiguities: [], unsupported: [],
  },
  signal_windows: [], deliverable: { entity: "company", count: 100, count_span: "100", person_roles: [] },
  company_size: { min: 10, max: 200, necessity: "required", span: "10–200 employees" }, funding_stages: [], forbid_broadening: [],
};

export interface BroadOptions {
  universe: readonly SyntheticCompany[];
  /** Search dataset paging (overlap, empty page). */
  paging?: { pageSize?: number; overlap?: number; emptyPageAt?: number | null };
  /** Pages whose record the actor omits (partial provider response). */
  recordMissing?: (slug: string) => boolean;
  apify?: FakeApifyOptions;
  reading?: unknown;
  companySearch?: boolean;
  deadlineMs?: number;
}

export function broadWorld(o: BroadOptions) {
  const bySlug = new Map(o.universe.filter((c) => c.record).map((c) => [c.slug.toLowerCase(), c.record!]));
  const api = fakeApify({ ...o.apify, builds: BUILDS, plan: (actorId, input, n) => {
    const custom = o.apify?.plan?.(actorId, input, n);
    if (custom) return custom;
    if (actorId === SEARCH_ACTOR) {
      return { durationS: 20, items: searchDataset(o.universe, Number(input.maxItems ?? 0), o.paging), pricing: { ...SEARCH_PRICING } };
    }
    if (actorId === RECORD_ACTOR) {
      const pages = ((input.companies as string[] | undefined) ?? []).map((u) => u.replace(/\/+$/, "").split("/").pop()!.toLowerCase());
      const seen = new Set<string>();
      const items = pages.filter((p) => !seen.has(p) && seen.add(p) && !o.recordMissing?.(p)).map((p) => bySlug.get(p)).filter(Boolean);
      return { durationS: 15, items, pricing: { ...RECORD_PRICING } };
    }
    return { durationS: 5, items: [] };
  } });
  // Every request the real HTTP transport makes, by endpoint kind (the fake answers them all).
  const requests: { method: string; kind: "start" | "status" | "dataset" | "abort" | "other"; actor: string | null }[] = [];
  const countingFetch = (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url);
    const method = (init?.method ?? "GET").toUpperCase();
    const kind = /\/v2\/acts\/[^/]+\/runs/.test(u) ? "start" : /\/abort/.test(u) ? "abort" : /\/datasets\//.test(u) ? "dataset" : /\/actor-runs\//.test(u) ? "status" : "other";
    const m = u.match(/\/v2\/acts\/([^/]+)\/runs/);
    requests.push({ method, kind, actor: m ? decodeURIComponent(m[1]).replace("~", "/") : null });
    return api.fetch(url as never, init as never);
  };
  const base = memoryLedger();
  const runLedger = memoryRunLedger(base);
  const x = baseDeps({ ground: false });
  const modelCalls: string[] = [];
  const generate: ContractGenerate = (q) => { modelCalls.push(q); return Promise.resolve({ ok: true as const, value: (o.reading ?? BROAD_READING) as never, model: "recorded-fixture" }); };
  const flags = { ...x.d.flags, companySearch: o.companySearch ?? true };
  const syncCalls: string[] = [];
  const d = {
    ...x.d, now: NOW, flags,
    ...contractModeDeps(brainDb(PROFILE), generate, { now: NOW }),
    loadSignal: () => Promise.resolve(null),
    apifyFor: (key: string, ws: string) => {
      if (key !== "ws-apify-key" || ws !== WS) throw new Error("another workspace's key");
      return { apify: (a: string) => { syncCalls.push(a); return Promise.reject(new Error("sync invoker must not be used")); },
        apifyRuns: { transport: apifyHttpTransport({ token: key, fetch: countingFetch as never }), ledger: runLedger, deadlineMs: o.deadlineMs ?? 600_000, now: api.now, sleep: api.sleep } } as never;
    },
  } as unknown as StrategyDeps;
  return { d, api, base, runLedger, written: x.written, modelCalls, syncCalls, requests, transport: apifyHttpTransport({ token: "ws-apify-key", fetch: countingFetch as never }) };
}
export type BW = ReturnType<typeof broadWorld>;
void readPipelineFlags;

export const broadReq = (b: Record<string, unknown>) => parseStrategyRequest({ workspace_id: WS, walk_id: "atlas-broad-offline", query: BROAD_QUERY,
  requested_count: 100, max_apify_usd: 1.0, max_leadocean_records: 0, ...b })!;

export async function broadPlan(w: BW, b: Record<string, unknown> = {}) {
  const r = await handleStrategyRequest(broadReq({ action: "strategy_plan", ...b }), w.d);
  return { status: r.status, body: r.body as { plan?: StrategyPlan; approval_token?: unknown; code?: string; error?: string; interpretation?: unknown } };
}
export async function broadRun(w: BW, p: { plan: StrategyPlan; token: unknown }, b: Record<string, unknown> = {}) {
  const r = await handleStrategyRequest(broadReq({ action: "strategy_run", approval: { plan_hash: p.plan.planHash, apify_usd: p.plan.estimate.apifyUsd, leadocean_records: 0, token: p.token }, ...b }), w.d);
  return { status: r.status, body: r.body as RunBody & Record<string, unknown> };
}
