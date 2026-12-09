// Reads a mission's facts from each agent's OWN records (see mission.ts). Read-only, workspace-scoped,
// and total: a table this project does not have yet reads as "unknown", never as an error.
import type { WorkforceIntelligence } from "../workforceIntelligence.ts";
import { EMPTY_FACTS, type MissionFacts, type ProviderState, type WorkforceMission } from "./mission.ts";

/** The read-only PostgREST calls this module makes; the caller's Supabase client provides them. */
interface Query extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns: string): Query;
  eq(column: string, value: string): Query;
  gte(column: string, value: string): Query;
  like(column: string, pattern: string): Query;
  in(column: string, values: readonly string[]): Query;
  order(column: string, opts: { ascending: boolean }): Query;
  limit(n: number): Query;
}
type Db = { from(table: string): Query };
const USEFUL = new Set(["corroborated", "self_reported", "provider_structured"]);

/** The rows as the select names them (T), or null when the read failed or the table is missing. */
async function safe<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T | null> {
  try { const r = await p; return r.error ? null : r.data as T | null; } catch { return null; }
}

export async function loadMissionFacts(db: Db, mission: WorkforceMission, intel: WorkforceIntelligence | null,
  prior: { orion_evaluated_at?: string | null; orion_recommendations?: number | null } = {}): Promise<MissionFacts> {
  const ws = mission.workspace_id;
  const f: MissionFacts = { ...EMPTY_FACTS, signals: [], leads: [] };

  const plans = await safe<Array<{ id: string; status: string; title: string | null; estimated_usage: Record<string, unknown> | null }>>(
    db.from("monitoring_plans").select("id, status, title, estimated_usage, created_at")
      .eq("workspace_id", ws).eq("source_ref", `conversation:${mission.conversation_id}`)
      .gte("created_at", mission.created_at).order("created_at", { ascending: true }).limit(1));
  const plan = plans?.[0] ?? null;
  if (plan) {
    const credits = Number(plan.estimated_usage?.max_credits_per_scan ?? NaN);
    // Firecrawl's worst documented rate, as the plan's own estimate uses it.
    f.monitoringPlan = { id: plan.id, status: plan.status, title: plan.title, estimated_usd: Number.isFinite(credits) ? Math.round(credits * 0.005 * 100) / 100 : null };
    const runs = await safe<Array<{ status: string; credits: number; model_usd: number; provider_calls: number; started_at: string }>>(
      db.from("lisa_scan_runs").select("status, credits, model_usd, provider_calls, started_at")
        .eq("workspace_id", ws).like("run_key", `plan:${plan.id}:%`).order("started_at", { ascending: false }).limit(1));
    if (runs?.[0]) f.scan = { status: runs[0].status, credits: Number(runs[0].credits ?? 0), model_usd: Number(runs[0].model_usd ?? 0), provider_calls: Number(runs[0].provider_calls ?? 0) };
  }

  // Signals recorded since the mission began (LISA's output), with their recorded authority.
  const since = Date.parse(mission.created_at);
  const fresh = (intel?.signals ?? []).filter((s) => !s.is_fixture && Date.parse(s.detected_at ?? "") >= since);
  const ids = fresh.map((s) => s.id);
  const accounts = ids.length
    ? await safe<Array<{ id: string; account_id: string | null }>>(db.from("signal_events").select("id, account_id").eq("workspace_id", ws).in("id", ids))
    : [];
  const acc = new Map((accounts ?? []).map((r) => [r.id, r.account_id]));
  f.signals = fresh.map((s) => ({ id: s.id, company: s.company, account_id: acc.get(s.id) ?? null, level: s.verification.level, useful: USEFUL.has(s.verification.level) }));

  // ATLAS: a discovery started after the mission, and leads for the resolved accounts.
  const leads = await safe<Array<{ id: string; account_id: string | null; plan_id: string | null; created_at: string; verdict: string | null }>>(
    db.from("lead_candidates").select("id, account_id, plan_id, created_at, verdict:raw->agentory_pipeline->company_verification->>verdict")
      .eq("workspace_id", ws).eq("lead_type", "lead_pipeline").gte("created_at", mission.created_at).limit(100));
  const discovered = leads ?? [];
  if (discovered.length) f.atlasDiscovery = { plan_id: String(discovered[0].plan_id ?? ""), leads: discovered.length };
  const resolved = [...new Set(f.signals.map((s) => s.account_id).filter((x): x is string => !!x))];
  const known = resolved.length
    ? await safe<Array<{ id: string; account_id: string | null; verdict: string | null }>>(
      db.from("lead_candidates").select("id, account_id, verdict:raw->agentory_pipeline->company_verification->>verdict").eq("workspace_id", ws).in("account_id", resolved).limit(100))
    : [];
  const seen = new Set<string>();
  for (const l of [...discovered, ...(known ?? [])]) {
    if (seen.has(l.id)) continue; seen.add(l.id);
    f.leads.push({ id: l.id, account_id: l.account_id, name: null, verdict: l.verdict ?? null });
  }

  // Apify: the connection's STATUS only. The key is never read here.
  const conn = await safe<Array<{ status: string }>>(db.from("workspace_provider_connections").select("status").eq("workspace_id", ws).eq("provider", "apify").limit(1));
  const apify: ProviderState = conn === null ? "unknown" : conn[0]?.status === "connected" ? "available" : "not_connected";
  f.apify = apify;

  if (ids.length) {
    const drafts = await safe<Array<{ id: string }>>(db.from("content_item").select("id").eq("workspace_id", ws).in("source_signal_id", ids).limit(50));
    f.lyraDrafts = drafts?.length ?? 0;
  }
  if (prior.orion_evaluated_at) f.orion = { evaluated_at: prior.orion_evaluated_at, recommendations: Number(prior.orion_recommendations ?? 0) };
  return f;
}
