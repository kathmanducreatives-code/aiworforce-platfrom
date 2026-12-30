// The Analytics page's reads. READ-ONLY, and there is nothing else here on purpose: only `select`, through the
// signed-in person's own session (RLS: has_workspace_access) and filtered by workspace as well. No Edge Function is
// called, so opening or refreshing Analytics cannot start a scan, a search or a model call.
//
// Narrow columns: never `*`, never `tasks.result`, never a provider's request input. A failed read THROWS, so the
// page says "could not be read" and never shows a zero for it.

import { supabase } from '@/integrations/supabase/client';
import { withEvidenceRows, type EvidenceRowLike } from '../../../supabase/functions/_shared/signalHandoff';
import { canonicalRows } from '../../../supabase/functions/_shared/lisa/canonical.ts';
import { EVENT_COLUMNS, mergeSignalFeed, type RawSignalEventRow } from '@/lib/signalEventProjection';
import { signalTypeLabel, type RawSignalRow } from '@/lib/signalFeedModel';
import { signalHeadline } from '@/lib/signalDossier';
import { signalView } from '@/lib/signalCardView';
import { lookupPublicAgent } from '@/config/agentRegistry';
import type { PlanLike } from '@/lib/dashboard/premiumDashboardModel';
import type { AnalyticsApproval, AnalyticsCall, AnalyticsCredit, AnalyticsScan, AnalyticsSignal, AnalyticsTask, Read } from './analyticsModel';

/** "Leadership Change" reads as "Leadership change"; acronyms are left alone. */
const sentence = (s: string) => s.replace(/ [A-Z](?=[a-z])/g, (m) => m.toLowerCase());
export const SIGNAL_CAP = 500;
/** The database returns at most this many rows for one read. */
export const ROW_CAP = 1000;

const PUBLIC = new Set<string>(['orion', 'atlas', 'lisa', 'lyra']);
/** Older slugs resolve to the four agents people know; anything else is unattributed, not guessed. */
export const publicAgent = (v: string | null | undefined): string | null => { const id = v ? lookupPublicAgent(v)?.id : null; return id && PUBLIC.has(id) ? id : null; };
const num = (v: unknown): number | null => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const host = (u: string | null | undefined): string | null => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : null; } catch { return null; } };

async function rows<T>(table: string, columns: string, workspaceId: string, order: string, cap: number, narrow: (q: Query) => Query = (q) => q): Promise<Read<T>> {
  const { data, error } = await (narrow(supabase.from(table as never).select(columns).eq('workspace_id', workspaceId) as unknown as Query).order(order, { ascending: false }).limit(cap) as unknown as Promise<{ data: unknown; error: { message: string } | null }>);
  if (error) throw new Error(error.message);
  const list = (data ?? []) as T[];
  return { rows: list, capped: list.length >= cap };
}
interface Query { in(c: string, v: readonly string[]): Query; eq(c: string, v: string): Query; order(c: string, o: { ascending: boolean }): Query; limit(n: number): Query }

/**
 * Signals through the SAME pipeline as the Signals page (one card per real event, the same quality rule), with a
 * deeper read. Evidence that could not be read, or was cut off, leaves `hosts` null: unknown, not "no source".
 */
export async function readSignals(workspaceId: string): Promise<Read<AnalyticsSignal>> {
  const [events, legacy, evidence] = await Promise.all([
    rows<RawSignalEventRow>('signal_events', EVENT_COLUMNS, workspaceId, 'observed_at', SIGNAL_CAP, (q) => q.eq('lifecycle_status', 'active')),
    rows<RawSignalRow>('signals', 'id, workspace_id, signal_type, signal_label, title, description, source_url, source, created_at, raw', workspaceId, 'created_at', SIGNAL_CAP).catch(() => null),
    rows<EvidenceRowLike>('signal_event_evidence', 'signal_event_id, source_url, normalized_value', workspaceId, 'created_at', ROW_CAP).catch(() => null),
  ]);
  const canonical = canonicalRows(withEvidenceRows(events.rows as never, evidence?.rows ?? []) as never[]) as unknown as RawSignalEventRow[];
  const { signals } = mergeSignalFeed(canonical, legacy?.rows ?? []);
  const known = evidence && !evidence.capped;
  const sources = new Map<string, Set<string>>();
  for (const e of evidence?.rows ?? []) { const h = host(e.source_url); if (h && e.signal_event_id) sources.set(e.signal_event_id, (sources.get(e.signal_event_id) ?? new Set()).add(h)); }
  return {
    capped: events.capped || !!legacy?.capped,
    rows: signals.map((s) => {
      const v = signalView(s), own = host(s.source_url);
      return {
        id: s.id, record: s, at: s.created_at, verified: s.show_by_default === true, type: sentence(signalTypeLabel(s.signal_type)), title: signalHeadline(s, v).text, company: v.company ?? null, url: s.source_url,
        hosts: known || s.store === 'signals' ? [...new Set([...(sources.get(s.id) ?? []), ...(own ? [own] : [])])] : null,
      };
    }),
  };
}

export async function readPlans(workspaceId: string): Promise<Read<PlanLike>> {
  return rows<PlanLike>('task_plans', 'id, status, created_at, completed_at, user_instruction, plan_summary', workspaceId, 'created_at', ROW_CAP);
}

type TaskRow = { id: string; agent_slug: string | null; status: string | null; created_at: string | null; started_at: string | null; finished_at: string | null; completed_at: string | null; plan_id: string | null; task_plan_id: string | null };
export async function readTasks(workspaceId: string): Promise<Read<AnalyticsTask>> {
  const r = await rows<TaskRow>('tasks', 'id, agent_slug, status, created_at, started_at, finished_at, completed_at, plan_id, task_plan_id', workspaceId, 'created_at', ROW_CAP);
  return { capped: r.capped, rows: r.rows.map((t) => ({ id: t.id, agent: publicAgent(t.agent_slug), status: t.status, at: t.created_at, startedAt: t.started_at, endedAt: t.finished_at ?? t.completed_at, planId: t.plan_id ?? t.task_plan_id })) };
}

type ApprovalRow = { id: string; agent_id: string | null; agent_slug: string | null; status: string | null; created_at: string | null; resolved_at: string | null; title: string | null; plan_id: string | null; task_plan_id: string | null };
export async function readApprovals(workspaceId: string): Promise<Read<AnalyticsApproval>> {
  const [r, agents] = await Promise.all([
    rows<ApprovalRow>('approvals', 'id, agent_id, agent_slug, status, created_at, resolved_at, title, plan_id, task_plan_id', workspaceId, 'created_at', ROW_CAP),
    supabase.from('agents').select('id, slug').eq('workspace_id', workspaceId).then(({ data }) => new Map(((data ?? []) as { id: string; slug: string | null }[]).map((a) => [a.id, a.slug]))),
  ]);
  return { capped: r.capped, rows: r.rows.map((a) => ({
    // The recorded agent first; older rows only name it at the start of the title (as on Awaiting You).
    id: a.id, agent: publicAgent(a.agent_slug) ?? publicAgent(agents.get(a.agent_id ?? '')) ?? publicAgent(a.title?.split(/[\s:,]/)[0]),
    status: a.status, at: a.created_at, resolvedAt: a.resolved_at, title: a.title, planId: a.plan_id ?? a.task_plan_id,
  })) };
}

type CreditRow = { id: string; kind: string; status: string; actual_credits: number | null; reserved_credits: number | null; created_at: string | null; reason: string | null };
export async function readCredits(workspaceId: string): Promise<Read<AnalyticsCredit> & { balance: number | null; held: number | null }> {
  const [r, b] = await Promise.all([
    rows<CreditRow>('credit_transactions', 'id, kind, status, actual_credits, reserved_credits, created_at, reason', workspaceId, 'created_at', ROW_CAP),
    supabase.from('workspace_credit_balances').select('balance_credits, reserved_credits').eq('workspace_id', workspaceId).maybeSingle(),
  ]);
  const bal = b.data as { balance_credits: number | null; reserved_credits: number | null } | null;
  return {
    capped: r.capped, balance: b.error ? null : num(bal?.balance_credits), held: b.error ? null : num(bal?.reserved_credits),
    rows: r.rows.map((c) => ({ id: c.id, kind: c.kind, status: c.status, actual: num(c.actual_credits), reserved: num(c.reserved_credits), at: c.created_at, reason: c.reason })),
  };
}

type CallRow = { id: string; record_kind: string; provider_id: string; status: string; started_at: string | null; task_id: string | null; actual_cost_usd: unknown; estimated_cost_usd: unknown; accepted_count: number | null };
/** Every paid call the lead and chat pipelines recorded, by kind so model spend is never added to provider spend. */
export async function readCalls(workspaceId: string, kind: AnalyticsCall['kind']): Promise<Read<AnalyticsCall>> {
  const r = await rows<CallRow>('lead_execution_calls', 'id, record_kind, provider_id, status, started_at, task_id, actual_cost_usd, estimated_cost_usd, accepted_count', workspaceId, 'started_at', ROW_CAP, (q) => q.eq('record_kind', kind));
  return { capped: r.capped, rows: r.rows.map((c) => ({ id: c.id, kind, provider: c.provider_id, status: c.status, at: c.started_at, agentTask: c.task_id, actualUsd: num(c.actual_cost_usd), estimatedUsd: num(c.estimated_cost_usd), accepted: num(c.accepted_count) })) };
}

type ScanRow = { run_key: string; status: string; started_at: string | null; credits: number | null; verified: unknown; cost: { provider_usd?: number | null; model_usd?: number | null } | null };
export async function readScans(workspaceId: string): Promise<Read<AnalyticsScan>> {
  const r = await rows<ScanRow>('lisa_scan_runs', 'run_key, status, started_at, credits, verified:counts->verified, cost:counts->cost', workspaceId, 'started_at', ROW_CAP)
    // A project without the scan store has no scans; any other failure stays a failure.
    .catch((e: Error) => { if (/could not find the table|relation .* does not exist/i.test(e.message)) return { rows: [], capped: false }; throw e; });
  return { capped: r.capped, rows: r.rows.map((s) => ({ key: s.run_key, status: s.status, at: s.started_at, credits: num(s.credits) ?? 0, providerUsd: num(s.cost?.provider_usd), modelUsd: num(s.cost?.model_usd), verified: num(s.verified) })) };
}
