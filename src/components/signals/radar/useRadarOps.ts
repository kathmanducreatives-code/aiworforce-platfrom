// Monitoring and scan-history data for the Signals page, moved out of the former MonitoringPlansPanel so the
// Monitoring and Scan history views can share it. The reads, the decisions and Run once are the
// same calls with the same messages as before: every transition is the database function
// monitoring_plan_decide (role checked there); Run once is lisa-monitor run_plan (role + approval +
// provider checked there). Outcomes are stated exactly: a disabled engine or a missing provider is
// never shown as success.

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { useMonitoringPlans, MonitoringPlanRow, PlanDecision } from '@/hooks/useMonitoringPlans';
import { runOutcomeText, type ProviderStatus } from '@/lib/lisaRealView';

export interface ScanRun { run_key: string; subject_key: string; trigger: string; status: string; counts: Record<string, unknown>; credits: number; error: string | null; started_at: string; finished_at: string | null }

export const RUN_ERRORS: Record<string, string> = {
  lisa_v2_disabled: 'The signal engine (LISA) is not enabled on this project yet. Nothing ran.',
  provider_not_configured: 'No signal provider is configured for this workspace. Nothing ran and nothing was charged.',
  plan_not_approved: 'Approve the plan first. Nothing ran.',
  plan_not_collectable: 'LISA cannot collect these categories yet. Nothing ran.',
  lisa_role_forbidden: 'Only an owner, admin or editor can run a plan.',
  plan_instructions_invalid: 'This plan does not carry your explicit instructions (it was drafted before they were stored, or its scope contradicts them). Nothing ran. Reject it and ask LISA for a new draft.',
  plan_target_invalid: 'This plan targets something your Company Brain excludes (or no identifiable company). Nothing ran. Reject it and ask LISA again.',
  lisa_emergency_stop: 'The emergency stop is on. Nothing ran and nothing was charged.',
  cost_cap: 'This run would exceed the per-run cost cap (or a provider price is unknown). Nothing ran and nothing was charged.',
};

/** A run with no cost record and no credits while this workspace is in fixture mode is a fixture run.
 *  (Provider-mode runs always carry counts.cost; a zero-credit run outside fixture mode is just "0 credits".) */
export function isFixtureRun(r: ScanRun, fixtureMode: boolean): boolean {
  const c = r.counts as { cost?: unknown } | null;
  return fixtureMode && !c?.cost && Number(r.credits ?? 0) === 0;
}

/** Provider availability, caps and the schedule flag (names only; lisa-monitor `status`). */
export function useProviderStatus(workspaceId: string | null) {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  useEffect(() => {
    if (!workspaceId) return;
    let live = true;
    void supabase.functions.invoke('lisa-monitor', { body: { action: 'status', workspace_id: workspaceId } })
      .then(({ data, error }) => { if (live) setStatus(!error && (data as { ok?: boolean } | null)?.ok ? (data as ProviderStatus) : null); })
      .catch(() => { if (live) setStatus(null); });
    return () => { live = false; };
  }, [workspaceId]);
  return status;
}

/** Recent scans, newest first (read-only). */
export function useScanRuns(workspaceId: string | null, limit = 25) {
  const [runs, setRuns] = useState<ScanRun[] | null>(null);
  const load = useCallback(async () => {
    if (!workspaceId) return;
    const { data, error } = await supabase.from('lisa_scan_runs' as never)
      .select('run_key, subject_key, trigger, status, counts, credits, error, started_at, finished_at')
      .eq('workspace_id', workspaceId).order('started_at', { ascending: false }).limit(limit);
    setRuns(error ? null : ((data ?? []) as unknown as ScanRun[]));
  }, [workspaceId, limit]);
  useEffect(() => { void load(); }, [load]);
  return { runs, reload: load };
}

/** Approve / reject / activate / pause / resume / cancel and Run once — unchanged behaviour. */
export function usePlanActions(opts: {
  workspaceId: string | null; monitoring: ReturnType<typeof useMonitoringPlans>; agentName: string;
  /** Called after a successful run so the signal list and plans show what was just stored. */
  onRunComplete?: () => void; reloadRuns: () => Promise<void>;
}) {
  const { workspaceId, monitoring, agentName, onRunComplete, reloadRuns } = opts;
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (plan: MonitoringPlanRow, decision: PlanDecision) => {
    setBusy(`${plan.id}:${decision}`);
    try {
      const r = await monitoring.decide(plan.id, decision);
      const done: Record<string, string> = { activate: 'monitoring activated', resume: 'monitoring resumed', cancel: 'cancelled', pause: 'paused', approve: 'approved', reject: 'rejected' };
      (r.ok ? toast.success : toast.error)(r.ok ? `${plan.title}: ${done[decision] ?? decision}` : r.message);
    } finally { setBusy(null); }
  };

  const runOnce = async (plan: MonitoringPlanRow) => {
    if (!workspaceId) return;
    setBusy(`${plan.id}:run`);
    try {
      const { data, error } = await supabase.functions.invoke('lisa-monitor', {
        body: { action: 'run_plan', workspace_id: workspaceId, plan_id: plan.id, request_id: `ui_${crypto.randomUUID().replace(/-/g, '')}` },
      });
      let body = data as Record<string, unknown> | null;
      if (error) {
        try { body = await (error as { context?: { json(): Promise<Record<string, unknown>> } }).context?.json() ?? null; } catch { body = null; }
      }
      const code = String(body?.error ?? '');
      if (!body?.ok) {
        toast.error('Plan did not run', { description: RUN_ERRORS[code] ?? (code ? `${code}. Nothing ran.` : 'The signal engine could not be reached. Nothing ran.') });
        return;
      }
      const res = (body.result ?? {}) as { status?: string; counts?: Record<string, number> };
      toast.success(`${agentName} ran "${plan.title}"`, {
        description: `${body.mode === 'fixture' ? 'Fixture mode — synthetic test data, not market evidence; 0 credits charged. ' : ''}${runOutcomeText(res.counts)} (status: ${res.status ?? 'unknown'}).`,
      });
      await reloadRuns();
      // The new events are in the canonical store now: refresh the list (it has no realtime feed).
      onRunComplete?.();
    } finally { setBusy(null); }
  };

  return { busy, act, runOnce };
}
