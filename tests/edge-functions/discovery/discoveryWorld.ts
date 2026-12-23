// The D1 offline world: the real lead-pipeline handler over the async ledgered Apify path, a fake
// Apify (virtual clock) and SYNTHETIC companies. Shared by the D1 and D2 offline acceptance suites.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleStrategyRequest, parseStrategyRequest, type StrategyDeps } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { contractModeDeps } from "../../../supabase/functions/_shared/leadPipeline/contractModeDeps.ts";
import type { ContractGenerate } from "../../../supabase/functions/_shared/missionContract/gptInterpreter.ts";
import type { CanonicalSignalRow } from "../../../supabase/functions/_shared/signalHandoff.ts";
import type { StrategyPlan } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { apifyHttpTransport, memoryRunLedger } from "../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";
import { ACTOR_BUILDS } from "../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts";
import { fakeApify, type FakeApifyOptions } from "../../../scripts/dev/atlas-sim/fakeApifyAsync.ts";
import { deps as baseDeps, WS } from "../_shared/leadPipeline/mrleFixtures.ts";
import { RECORD_PRICING, type CompanyRecord } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
export { WS };

export type Row = Record<string, unknown>;
export const NOW = () => new Date("2026-12-23T12:00:00Z");
export const BUILDS = Object.fromEntries(Object.values(ACTOR_BUILDS).map((b) => [b.actorId, b.build]));
export const RECORD_ACTOR = "harvestapi/linkedin-company";

/** A synthetic Brain with Northwind's TEST rules: REQUIRED 10–200 employees; industries and US rank. */
export const PROFILE = {
  schema_version: 2,
  company: { name: "Synthetic Northwind", description: "Scheduling software for field-service teams" },
  target_customer: { industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10–200" } },
  buyer_personas: [], qualification_rules: { required_evidence: [], reject_if: [], manual_review_if: [] },
};
export function brainDb(profile: unknown) {
  const t: Record<string, Row[]> = {
    company_brain: [{ workspace_id: WS, profile, updated_at: "2026-12-01T00:00:00Z", onboarding_completed: true }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
  };
  return { from(table: string) {
    let rows = [...(t[table] ?? [])];
    const q = {
      select: () => q, order: () => q,
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res, rej),
    };
    return q;
  } };
}

// The hosted AmericanMaid signal row shape (fbe1521b, plasticsnews.com, read and grounded by LISA).
export const AM_ID = "fbe1521b-0cad-496e-991d-b818f0a6b474";
export const AM_URL = "https://plasticsnews.com/processors/injection-molding/pn-americanmaid-plastics-fort-scott-kansas-plant";
const fact = (field: string, value: string | number) => ({ field, value, excerpt: `…${value}…`, source_url: AM_URL });
export function americanMaidRow(): CanonicalSignalRow {
  return {
    id: AM_ID, workspace_id: WS, signal_type: "geographic_expansion", signal_category: "expansion",
    origin: "lisa", subject_type: "company", subject_key: "americanmaid-plastics-inc", account_id: null,
    occurred_at: "2026-11-10T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-19T07:33:39Z",
    verification_status: "unverified", confidence: "low", provider: "firecrawl", source_url: AM_URL, lifecycle_status: "active", dedupe_key: "k",
    normalized_value: { lisa: {
      company: { name: "AmericanMaid Plastics Inc.", domain: null }, category: "expansion",
      title: "AmericanMaid housewares expands production to the Midwest",
      description: "AmericanMaid Plastics is adding a Fort Scott, Kan., injection and blow molding plant.",
      event_date: "2026-11-10", date_basis: "source_reported", verification: { level: "single_source" },
      assessment: { prospect_status: "unqualified", icp_fit: { status: "pending", mismatches: [], gaps: ["employee count unknown"] } },
      facts: { read_at: "2026-12-19T07:33:05.754Z", source_url: AM_URL, source_class: "independent_reporting",
        facts: [fact("company_name", "AmericanMaid Plastics Inc."), fact("industry", "plastic housewares processing"),
          fact("event_type", "new_manufacturing_facility"), fact("facility_region", "Kansas"), fact("publication_date", "2026-11-10")] },
    } },
  } as unknown as CanonicalSignalRow;
}
// The live 2b reading; the hand-off path must never ask the model.
export const BAD_READING = {
  understanding: { roles: [], role_match: "any", places: [], industries: [], signals: [], signal_logic: "all", ambiguities: [],
    unsupported: [{ span: "AmericanMaid Plastics Inc.", why: "x" }, { span: "as a customer", why: "x" }] },
  signal_windows: [], deliverable: { entity: "company", count: null, count_span: null, person_roles: [] },
  company_size: null, funding_stages: [], forbid_broadening: [],
};

/**
 * The world: the lookup (`searches`) returns `lookup` records; a record read (`companies`) returns
 * the records whose page matches. Apify behaviour (refusals, drops, 5xx) comes from `apify`.
 */
export function world(o: { lookup?: CompanyRecord[]; records?: CompanyRecord[]; apify?: FakeApifyOptions } = {}) {
  const api = fakeApify({ builds: BUILDS, ...o.apify, plan: (actorId, input) => {
    if (actorId !== RECORD_ACTOR) return { durationS: 5, items: [] };
    if (Array.isArray(input.searches)) return { durationS: 12, items: o.lookup ?? [], pricing: { ...RECORD_PRICING } };
    const want = new Set((input.companies as string[]).map((u) => u.replace(/\/+$/, "").toLowerCase()));
    const pool = o.records ?? o.lookup ?? [];
    const seen = new Set<string>();
    const items = pool.filter((r) => { const k = r.linkedinUrl.toLowerCase(); if (!want.has(k) || seen.has(k)) return false; seen.add(k); return true; });
    return { durationS: 10, items, pricing: { ...RECORD_PRICING } };
  } });
  const base = memoryLedger();
  const runLedger = memoryRunLedger(base);
  const x = baseDeps({ ground: false });
  const modelCalls: string[] = [];
  const generate: ContractGenerate = (q) => { modelCalls.push(q); return Promise.resolve({ ok: true as const, value: BAD_READING, model: "recorded" }); };
  const syncCalls: string[] = [];
  const d: StrategyDeps = {
    ...x.d, now: NOW,
    ...contractModeDeps(brainDb(PROFILE), generate, { now: NOW }),
    loadSignal: (ws: string, id: string) => Promise.resolve(ws === WS && id === AM_ID ? americanMaidRow() : null) as never,
    // Production's shape (lead-pipeline/index.ts): the async ledgered path is used; the sync
    // invoker must never be reached.
    apifyFor: (key: string, ws: string) => {
      if (key !== "ws-apify-key" || ws !== WS) throw new Error("another workspace's key");
      return { apify: (a: string) => { syncCalls.push(a); return Promise.reject(new Error("sync invoker must not be used")); },
        apifyRuns: { transport: apifyHttpTransport({ token: key, fetch: api.fetch as never }), ledger: runLedger, deadlineMs: 120_000, now: api.now, sleep: api.sleep } } as never;
    },
  } as unknown as StrategyDeps;
  return { d, api, base, written: x.written, modelCalls, syncCalls };
}
export type W = ReturnType<typeof world>;

export const QUERY = "Qualify AmericanMaid Plastics Inc. as a customer";
export const req = (b: Record<string, unknown>) => parseStrategyRequest({ workspace_id: WS, walk_id: "d1-offline", query: QUERY, requested_count: 1,
  signal_id: AM_ID, max_apify_usd: 0.25, max_leadocean_records: 5, ...b })!;
export async function plan(w: W) {
  const r = await handleStrategyRequest(req({ action: "strategy_plan" }), w.d);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 500));
  const b = r.body as { plan: StrategyPlan; approval_token: unknown };
  return { plan: b.plan, token: b.approval_token };
}
export type RunBody = {
  status?: string; code?: string; error?: string;
  spend: { apifyUsd: number; leadoceanRecords: number };
  steps: { capability: string; status: string; reason: string | null; spend?: { apifyUsd: number } }[];
  queue?: { company: { name: string; domain: string | null; linkedinUrl: string | null }; statuses: { qualification: string } }[];
  review?: { company: { name: string }; statuses: { qualification: string } }[];
  outcome?: { status: string; summary: string; spend: { apifyUsd: number; basis: string } };
};
export async function approveAndRun(w: W, p: { plan: StrategyPlan; token: unknown }) {
  const r = await handleStrategyRequest(req({ action: "strategy_run", approval: { plan_hash: p.plan.planHash, apify_usd: p.plan.estimate.apifyUsd, leadocean_records: 0, token: p.token } }), w.d);
  return { status: r.status, body: r.body as RunBody };
}
export const ledgerRows = (w: W) => [...w.base.entries.values()] as unknown as { key: string; state: string; reserved: number; actual: number | null; workspaceId: string }[];
export const leads = (b: RunBody) => [...(b.queue ?? []), ...(b.review ?? [])];

