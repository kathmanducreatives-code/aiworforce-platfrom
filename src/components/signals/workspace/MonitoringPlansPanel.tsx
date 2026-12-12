// MonitoringPlansPanel — monitoring plans and scan history on the Signals page (Signals recovery).
// Draft → Approve / Reject → Activate (starts recurring monitoring) → Pause, and "Run once" for an
// approved or active plan. Every transition is the database function monitoring_plan_decide (role
// checked there); Run once is lisa-monitor run_plan (role + approval + provider checked there).
// Outcomes are stated exactly: a disabled engine or a missing provider is never shown as success.

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, CircleSlash, Pause, Play, PlugZap, Radar, RotateCcw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { useMonitoringPlans, MonitoringPlanRow, PlanDecision } from '@/hooks/useMonitoringPlans';
import { categoryLabel, planInstructionLines } from '@/lib/monitoringPlanView';
import { planInstructionProblem } from '../../../../supabase/functions/_shared/monitoringInstructions';
import { planTargetProblem, uniqueTerms } from '../../../../supabase/functions/_shared/monitorTargetGuard';
import { planScheduleLine, providerLine, runOutcomeText, scanCostLine, type ProviderStatus } from '@/lib/lisaRealView';

interface Props {
  workspaceId: string | null;
  monitoring: ReturnType<typeof useMonitoringPlans>;
  accentHex: string;
  agentName: string;
  /** Called after a successful run so the signal list and plans show what was just stored. */
  onRunComplete?: () => void;
}
interface ScanRun { run_key: string; subject_key: string; trigger: string; status: string; counts: Record<string, unknown>; credits: number; error: string | null; started_at: string; finished_at: string | null }

const RUN_ERRORS: Record<string, string> = {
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
const STATUS_TEXT: Record<string, string> = { degraded: 'stopped after failures', cancelled: 'cancelled' };

/** A run with no cost record and no credits while this workspace is in fixture mode is a fixture run.
 *  (Provider-mode runs always carry counts.cost; a zero-credit run outside fixture mode is just "0 credits".) */
function isFixtureRun(r: ScanRun, fixtureMode: boolean): boolean {
  const c = r.counts as { cost?: unknown } | null;
  return fixtureMode && !c?.cost && Number(r.credits ?? 0) === 0;
}

export default function MonitoringPlansPanel({ workspaceId, monitoring, accentHex, agentName, onRunComplete }: Props) {
  const { plans, available, decide } = monitoring;
  const [busy, setBusy] = useState<string | null>(null);
  const [runs, setRuns] = useState<ScanRun[] | null>(null);
  const [status, setStatus] = useState<ProviderStatus | null>(null);

  // Provider availability, caps and the schedule flag (names only; lisa-monitor `status`).
  useEffect(() => {
    if (!workspaceId) return;
    let live = true;
    void supabase.functions.invoke('lisa-monitor', { body: { action: 'status', workspace_id: workspaceId } })
      .then(({ data, error }) => { if (live) setStatus(!error && (data as { ok?: boolean } | null)?.ok ? (data as ProviderStatus) : null); })
      .catch(() => { if (live) setStatus(null); });
    return () => { live = false; };
  }, [workspaceId]);

  const loadRuns = useCallback(async () => {
    if (!workspaceId) return;
    const { data, error } = await supabase.from('lisa_scan_runs' as never)
      .select('run_key, subject_key, trigger, status, counts, credits, error, started_at, finished_at')
      .eq('workspace_id', workspaceId).order('started_at', { ascending: false }).limit(5);
    setRuns(error ? null : ((data ?? []) as unknown as ScanRun[]));
  }, [workspaceId]);
  useEffect(() => { void loadRuns(); }, [loadRuns]);

  const act = async (plan: MonitoringPlanRow, decision: PlanDecision) => {
    setBusy(`${plan.id}:${decision}`);
    try {
      const r = await decide(plan.id, decision);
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
      await loadRuns();
      // The new events are in the canonical store now: refresh the list (it has no realtime feed).
      onRunComplete?.();
    } finally { setBusy(null); }
  };

  if (available === false) {
    return (
      <section className="mb-4 rounded-xl border border-white/[0.06] p-3 text-[12.5px] text-muted-foreground" data-testid="monitoring-plans-unavailable">
        Monitoring plans are not enabled on this project yet, so nothing is being monitored. Ask {agentName} in Watch mode to describe a plan.
      </section>
    );
  }
  if (!plans.length && !(runs && runs.length)) return null;

  return (
    <section className="mb-5 space-y-2" aria-label="Monitoring plans" data-testid="monitoring-plans">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em]" style={{ color: `${accentHex}CC` }}>Monitoring plans</p>
      <p className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground" data-testid="provider-status"><PlugZap className="h-3.5 w-3.5" /> {providerLine(status)}</p>
      {plans.filter((p) => p.status !== 'rejected').map((p) => {
        const usage = p.estimated_usage as { max_credits_per_scan?: number; max_credits_per_week?: number; fixture_mode?: boolean };
        // Fixture mode: older drafts carry it only in their source notes.
        const fixture = usage?.fixture_mode === true || (p.sources ?? []).some((x) => /fixture/i.test(String(x)));
        // The same check the database and lisa-monitor apply: a target that contradicts its own
        // exclusions (or is not a company) is never approved or run.
        // …and the instruction check lisa-monitor run_plan applies before any provider call: a draft
        // saved before explicit instructions were stored with it (or a self-contradicting scope) is
        // never approved or run — it is re-drafted.
        const problem = planTargetProblem(p as unknown as { kind: string; target: Record<string, unknown>; constraints: Record<string, unknown> })
          ?? (p.status === 'draft' || p.status === 'approved' ? planInstructionProblem(p as unknown as { signal_categories: string[]; target: Record<string, unknown> }) : null);
        const instructionLines = planInstructionLines(p as unknown as { target: unknown; constraints: Record<string, unknown> | null });
        const recurring = p.frequency !== 'once';
        // Older plans may hold the same exclusion twice in different case; show each once (no data rewrite).
        const excluded = uniqueTerms(((p.constraints?.respects_exclusions as string[] | undefined) ?? []));
        return (
          <article key={p.id} className="rounded-xl border bg-card/30 p-3" style={{ borderColor: problem ? '#f59e0b55' : `${accentHex}22` }} data-plan-status={p.status} data-plan-problem={problem?.code ?? undefined}>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-[13.5px] font-semibold text-foreground">{p.title}</h4>
              <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-muted-foreground" data-testid="plan-status">{STATUS_TEXT[p.status] ?? p.status}</span>
              <span className="text-[11.5px] text-muted-foreground">{p.kind === 'icp' ? 'ICP-wide' : 'Named company'} · {recurring ? p.frequency : 'one-time scan'}</span>
            </div>
            <p className="mt-1 text-[12px] text-muted-foreground">
              {p.signal_categories.map(categoryLabel).join(', ')}
              {fixture
                ? ' · fixture mode: synthetic test data, 0 credits charged'
                : usage?.max_credits_per_scan != null ? ` · up to ${usage.max_credits_per_scan} credits per scan${recurring ? `, ${usage.max_credits_per_week ?? '?'} per week` : ''}` : ''}
            </p>
            {excluded.length > 0 && <p className="mt-0.5 text-[11.5px] text-muted-foreground">Excludes: {excluded.join(', ')}</p>}
            {instructionLines.length > 0 && (
              <ul className="mt-0.5 space-y-0.5 text-[11.5px] text-muted-foreground" data-testid="plan-instructions">
                {instructionLines.map((line) => <li key={line}>{line}</li>)}
              </ul>
            )}
            {(() => { const line = planScheduleLine(p, status ? !!status.schedule_enabled : null); return line ? <p className="mt-0.5 text-[11.5px] text-muted-foreground" data-testid="plan-schedule">{line}</p> : null; })()}
            {problem && (
              <p className="mt-1.5 rounded-md border border-amber-500/30 bg-amber-500/[0.07] px-2 py-1 text-[12px] text-amber-200" role="alert" data-testid="plan-problem">
                {problem.detail} This plan cannot be approved or run — reject it and ask {agentName} again.
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
              {p.status === 'draft' && <>
                <button disabled={!!busy || !!problem} onClick={() => void act(p, 'approve')} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 hover:bg-white/5 disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5" /> Approve</button>
                <button disabled={!!busy} onClick={() => void act(p, 'reject')} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-muted-foreground hover:bg-white/5 disabled:opacity-50"><CircleSlash className="h-3.5 w-3.5" /> Reject</button>
              </>}
              {/* One-time scan first: it is what a plan is for unless recurring monitoring was asked for. */}
              {(p.status === 'approved' || p.status === 'active') && (
                <button disabled={!!busy || !!problem} onClick={() => void runOnce(p)} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 hover:bg-white/5 disabled:opacity-50" title="Runs this plan one time now. Does not start recurring monitoring."><Play className="h-3.5 w-3.5" /> {busy === `${p.id}:run` ? 'Running…' : 'Run once'}</button>
              )}
              {recurring && (p.status === 'approved' || p.status === 'paused') && (
                <button disabled={!!busy || !!problem} onClick={() => void act(p, 'activate')} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 hover:bg-white/5 disabled:opacity-50" title={`Starts ${p.frequency} monitoring until paused.`}><CalendarClock className="h-3.5 w-3.5" /> Activate {p.frequency} monitoring</button>
              )}
              {(p.status === 'active' || p.status === 'degraded') && (
                <button disabled={!!busy} onClick={() => void act(p, 'pause')} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 hover:bg-white/5 disabled:opacity-50"><Pause className="h-3.5 w-3.5" /> Pause</button>
              )}
              {recurring && (p.status === 'paused' || p.status === 'degraded') && (
                <button disabled={!!busy || !!problem} onClick={() => void act(p, 'resume')} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 hover:bg-white/5 disabled:opacity-50" title="Resumes recurring monitoring; the failure count starts again."><RotateCcw className="h-3.5 w-3.5" /> Resume</button>
              )}
              {p.status !== 'cancelled' && p.status !== 'draft' && (
                <button disabled={!!busy} onClick={() => void act(p, 'cancel')} className="inline-flex h-7 items-center gap-1 rounded-md border border-white/10 px-2 text-muted-foreground hover:bg-white/5 disabled:opacity-50" title="Stops this plan for good. Nothing is deleted."><XCircle className="h-3.5 w-3.5" /> Cancel plan</button>
              )}
            </div>
            {p.status === 'approved' && !recurring && !problem && (
              <p className="mt-1 text-[11.5px] text-muted-foreground">Approved for a one-time scan. Use Run once — recurring monitoring is not needed.</p>
            )}
          </article>
        );
      })}
      {runs && runs.length > 0 && (
        <div className="rounded-xl border border-white/[0.06] p-3" data-testid="scan-history">
          <p className="mb-1 inline-flex items-center gap-1 text-[11.5px] uppercase tracking-wide text-muted-foreground"><Radar className="h-3.5 w-3.5" /> Recent scans</p>
          <ul className="space-y-1 text-[12px] text-foreground/80">
            {runs.map((r) => (
              <li key={r.run_key}>
                {new Date(r.started_at).toLocaleString()} · {r.subject_key.replace(/^market:/, 'ICP ')} · {r.status}
                {typeof r.counts?.stored === 'number' ? ` · ${r.counts.stored} stored` : typeof r.counts?.events === 'number' ? ` · ${r.counts.events} events` : ''}
                {typeof r.counts?.verified === 'number' ? ` · ${r.counts.verified} verified` : ''}
                {typeof r.counts?.duplicate === 'number' && (r.counts.duplicate as number) > 0 ? ` · ${r.counts.duplicate} duplicates merged` : ''}
                <span data-testid="scan-cost"> · {scanCostLine(r.counts, r.credits, isFixtureRun(r, status?.mode === 'fixture'))}</span>{r.error ? ` · ${r.error}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
