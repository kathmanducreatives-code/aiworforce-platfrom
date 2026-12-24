// SCALABLE DISCOVERY WORLD (P4, offline, $0, synthetic): one broadWorld reused across many plans,
// with a company search that HONOURS its slice filters, a memory walk store and a workspace that
// remembers what earlier plans saved (so cross-plan deduplication is real).
//
// ⚠ The slice behaviour of the fake search is an ASSUMPTION about the live actor: that one
// industry id and one size band narrow the result set. Every company is assigned to exactly one
// (industry id, size band) cell, spread evenly. Live filters are noisier; that is not tested here.
import type { StrategyPlan } from "../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { handleStrategyRequest } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { memoryWalkStore } from "../../../supabase/functions/_shared/leadPipeline/discoveryWalk.ts";
import type { ExistingRecord } from "../../../supabase/functions/_shared/leadPipeline/exclusions.ts";
import { SEARCH_PRICING, type SyntheticCompany } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { broadReq, broadWorld, RECORD_ACTOR, SEARCH_ACTOR, WS } from "./broadWorld.ts";

type Body = Record<string, unknown>;
export interface ScaleOptions { universe: readonly SyntheticCompany[]; walkId?: string; existing?: () => ExistingRecord[] }

export function scaleWorld(o: ScaleOptions) {
  let cells: { ids: string[]; bands: string[] } | null = null;
  const cellOf = (c: SyntheticCompany, idx: number) => {
    const { ids, bands } = cells!;
    return { id: ids[idx % ids.length], band: bands[Math.floor(idx / ids.length) % bands.length] };
  };
  const searches: { industryIds: string[]; companySize: string[]; maxItems: number; rows: number }[] = [];
  const recordBuys = new Map<string, number>();
  const walks = memoryWalkStore();
  let cancelDuringSearch = false;
  const w = broadWorld({
    universe: o.universe,
    apify: {
      plan: (actorId: string, input: Record<string, unknown>) => {
        if (actorId === SEARCH_ACTOR) {
          const ids = new Set((input.industryIds as string[] | undefined) ?? []), bands = new Set((input.companySize as string[] | undefined) ?? []);
          const max = Number(input.maxItems ?? 0);
          const items = o.universe.map((c, i) => ({ c, cell: cellOf(c, i) }))
            .filter(({ cell }) => (!ids.size || ids.has(cell.id)) && (!bands.size || bands.has(cell.band))).slice(0, max).map(({ c }) => c.row);
          searches.push({ industryIds: [...ids], companySize: [...bands], maxItems: max, rows: items.length });
          if (cancelDuringSearch) { const s = walks.rows.get(`${WS}:${o.walkId ?? "atlas-scale"}`); if (s) walks.rows.set(`${WS}:${s.walk_id}`, { ...s, cancelled: { at: "2026-12-23T12:00:00Z", by: "owner" } }); }
          return { durationS: 20, items, pricing: { ...SEARCH_PRICING } };
        }
        if (actorId === RECORD_ACTOR) for (const u of (input.companies as string[] | undefined) ?? []) {
          const slug = u.replace(/\/+$/, "").split("/").pop()!.toLowerCase();
          recordBuys.set(slug, (recordBuys.get(slug) ?? 0) + 1);
        }
        return null as never;
      },
    } as never,
  });
  let plans = 0;
  const planIds: string[] = [];
  const d = w.d as unknown as Body;
  d.walks = { ...walks, save: (ws: string, s: unknown) => { walks.save(ws, s as never); return Promise.resolve(); } };
  d.recordRunPlan = () => { const id = `plan-${String(++plans).padStart(3, "0")}`; planIds.push(id); return Promise.resolve(id); };
  // The workspace remembers every account an earlier plan saved (plus anything the test adds).
  d.loadExisting = () => Promise.resolve([
    ...(w.written as unknown as { account: { domain: string | null; linkedin_url: string | null } }[]).map((x, i) => ({
      leadId: `saved-${i}`, kind: "account" as const, companyDomain: x.account.domain, companyLinkedinUrl: x.account.linkedin_url, providerCompanyIds: [] })),
    ...(o.existing?.() ?? []),
  ]);
  const walkId = o.walkId ?? "atlas-scale";
  const req = (b: Body) => broadReq({ walk_id: walkId, allow_review_only: true, ...b });
  const plan = async (b: Body = {}) => {
    const r = await handleStrategyRequest(req({ action: "strategy_plan", ...b }), w.d);
    const body = r.body as Body & { plan?: StrategyPlan; approval_token?: unknown };
    if (!cells && body.plan?.steps?.[0]?.input) {
      const inp = body.plan.steps[0].input as { industryIds?: string[]; companySize?: string[] };
      cells = { ids: [...(inp.industryIds ?? [])].sort(), bands: [...(inp.companySize ?? [])].sort() };
    }
    return { status: r.status, body };
  };
  const run = async (p: { body: Body & { plan?: StrategyPlan; approval_token?: unknown } }, b: Body = {}) => {
    const pl = p.body.plan!;
    const r = await handleStrategyRequest(req({ action: "strategy_run", approval: { plan_hash: pl.planHash, apify_usd: pl.estimate.apifyUsd, leadocean_records: 0, token: p.body.approval_token }, ...b }), w.d);
    return { status: r.status, body: r.body as Body };
  };
  const cancel = async () => {
    const r = await handleStrategyRequest(req({ action: "strategy_cancel" }), w.d);
    return { status: r.status, body: r.body as Body };
  };
  return { w, walks, searches, recordBuys, planIds, plan, run, cancel, armCancelDuringSearch: () => { cancelDuringSearch = true; }, cellsUsed: () => cells };
}

/** Plan → approve → run until the walk says complete (or a guard of `max` plans). */
export async function walkToEnd(s: ReturnType<typeof scaleWorld>, max = 50) {
  const runs: Body[] = [];
  for (let i = 0; i < max; i++) {
    const p = await s.plan();
    if (p.body.status === "complete") return { runs, complete: p.body };
    if (p.status !== 200 || p.body.status !== "ready") throw new Error(`plan ${i}: ${p.status} ${JSON.stringify(p.body).slice(0, 300)}`);
    const r = await s.run(p);
    if (r.status !== 200) throw new Error(`run ${i}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
    runs.push({ ...r.body, planned: p.body });
  }
  throw new Error(`the walk did not finish within ${max} plans`);
}
