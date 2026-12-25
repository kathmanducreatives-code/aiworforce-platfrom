// A monitoring plan in full. What matters before approving — estimated cost, limits, exclusions and
// scope restrictions — comes first and is never hidden. The controls and their conditions are the
// same as before: Approve / Reject a draft; Run once for an approved or active plan; Activate,
// Pause, Resume for recurring plans; Cancel. A plan whose target contradicts its own exclusions
// cannot be approved or run.

import { CalendarClock, CheckCircle2, CircleSlash, Pause, Play, RotateCcw, XCircle } from 'lucide-react';
import type { MonitoringPlanRow, PlanDecision } from '@/hooks/useMonitoringPlans';
import { categoryLabel, planInstructionLines } from '@/lib/monitoringPlanView';
import { planInstructionProblem } from '../../../../supabase/functions/_shared/monitoringInstructions';
import { planScheduleLine, providerLine, type ProviderStatus } from '@/lib/lisaRealView';
import { planTargetProblem, uniqueTerms } from '../../../../supabase/functions/_shared/monitorTargetGuard';
import { fmtDate, fmtDateTime, frequencyText, planIsFixture, planScope, planStatus, planUsage, toneClass, usd } from './radarView';

interface Props {
  plan: MonitoringPlanRow;
  status: ProviderStatus | null;
  agentName: string;
  busy: string | null;
  onDecide: (plan: MonitoringPlanRow, d: PlanDecision) => void;
  onRunOnce: (plan: MonitoringPlanRow) => void;
}

const list = (xs: string[]) => (xs.length ? xs.join(', ') : '—');

export default function PlanDetailPanel({ plan: p, status, agentName, busy, onDecide, onRunOnce }: Props) {
  const u = planUsage(p);
  const fixture = planIsFixture(p);
  // The same checks the database and lisa-monitor run_plan apply before any provider call: a target that
  // contradicts its exclusions, or a draft saved without (or against) the user's explicit instructions.
  const problem = planTargetProblem(p as unknown as { kind: string; target: Record<string, unknown>; constraints: Record<string, unknown> })
    ?? (p.status === 'draft' || p.status === 'approved' ? planInstructionProblem(p as unknown as { signal_categories: string[]; target: Record<string, unknown> }) : null);
  const instructionLines = planInstructionLines(p as unknown as { target: unknown; constraints: Record<string, unknown> | null });
  const recurring = p.frequency !== 'once';
  const excluded = uniqueTerms(((p.constraints?.respects_exclusions as string[] | undefined) ?? []));
  const evidence = (p.constraints?.evidence_requirements as string[] | undefined) ?? [];
  const execution = p.constraints?.execution as string | undefined;
  // Stored plans carry the requested window and facility scope in target.scope (pilot-chat inserts
  // `target: { ...target, scope }`; there is no scope column). A top-level `scope` is read as a fallback.
  type PlanScopeFields = { window_days?: number | null; facility_types?: string[] | null };
  const scope = ((p.target as { scope?: PlanScopeFields } | null)?.scope) ?? (p as unknown as { scope?: PlanScopeFields }).scope;
  const target = planScope(p);
  const st = planStatus(p.status);
  const schedule = planScheduleLine(p, status ? !!status.schedule_enabled : null);
  const dis = !!busy;

  return (
    <>
      <header className="rd-panel__head pr-12" data-testid="plan-detail">
        <div className="min-w-0">
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--ag-fg-3)]">
            <span className={`rd-status rd-status--${toneClass(st.tone)}`} data-testid="plan-status"><span className={`rd-dot rd-dot--${toneClass(st.tone)}`} />{st.label}</span>
            <span>{p.kind === 'icp' ? 'ICP-wide' : 'Named company'}</span>
            <span>· {frequencyText(p.frequency)}</span>
          </p>
          <h2 className="mt-2">{p.title}</h2>
          <p className="mt-1 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">Drafted {fmtDate(p.created_at)} by {agentName}</p>
        </div>
      </header>

      <div className="rd-panel__body">
        {problem && (
          <div className="rd-notice rd-notice--attn mt-4" role="alert" data-testid="plan-problem">
            <span>{problem.detail} This plan cannot be approved or run — reject it and ask {agentName} again.</span>
          </div>
        )}

        <section className="rd-critical" aria-label="Before you approve">
          <h3>Cost, limits and exclusions</h3>
          <dl className="rd-kv">
            <div><dt>Estimated cost</dt><dd>{fixture ? '0 credits — fixture mode, synthetic data' : u.max_credits_per_scan != null ? `Up to ${u.max_credits_per_scan} credits per scan${recurring ? `, ${u.max_credits_per_week ?? '?'} per week` : ''}` : 'Not stated'}</dd></div>
            <div><dt>Search limit</dt><dd>{u.max_searches_per_scan != null ? `${u.max_searches_per_scan} searches per scan` : '—'}</dd></div>
            <div><dt>Source reads</dt><dd>{u.max_source_reads_per_scan != null ? `${u.max_source_reads_per_scan} pages per scan` : '—'}</dd></div>
            <div><dt>Provider / model spend cap</dt><dd>{u.max_provider_usd_per_scan != null ? usd(u.max_provider_usd_per_scan) : '—'} / {u.max_model_usd_per_scan != null ? usd(u.max_model_usd_per_scan) : '—'} per scan</dd></div>
            <div><dt>Excludes</dt><dd>{list(excluded)}</dd></div>
            <div><dt>Facility restrictions</dt><dd>{scope?.facility_types?.length ? scope.facility_types.join(', ') : 'None'}</dd></div>
            {scope?.window_days != null && <div><dt>Event window</dt><dd>Last {scope.window_days} days</dd></div>}
            <div><dt>Evidence required</dt><dd>{list(evidence.map((e) => e.replace(/_/g, ' ')))}</dd></div>
            {instructionLines.length > 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <dt>Your instructions (stored with the plan; LISA runs only within them)</dt>
                <dd><ul className="m-0 list-none space-y-0.5 p-0" data-testid="plan-instructions">
                  {instructionLines.map((line) => <li key={line}>{line}</li>)}
                </ul></dd>
              </div>
            )}
          </dl>
        </section>

        <section className="rd-psec" aria-label="Scope">
          <h3>Scope</h3>
          <dl className="rd-kv">
            {p.kind === 'icp' ? (<>
              <div><dt>Industries</dt><dd>{list(target.industries)}</dd></div>
              <div><dt>Geography</dt><dd>{list(target.locations)}</dd></div>
              <div><dt>Company size</dt><dd>{target.size ?? '—'}</dd></div>
            </>) : (<>
              <div><dt>Company</dt><dd>{target.label}</dd></div>
              <div><dt>Identifier</dt><dd>{target.identifier ?? '—'}</dd></div>
            </>)}
            <div><dt>Signal categories</dt><dd>{p.signal_categories.map(categoryLabel).join(', ')}</dd></div>
            <div><dt>Sources</dt><dd>{list((p.sources ?? []).map((s) => String(s).replace(/_/g, ' ')))}</dd></div>
          </dl>
        </section>

        <section className="rd-psec" aria-label="Execution">
          <h3>Execution</h3>
          <dl className="rd-kv">
            <div><dt>Frequency</dt><dd>{frequencyText(p.frequency)}</dd></div>
            <div><dt>Last run</dt><dd>{fmtDateTime(p.last_run_at) ?? 'Never'}</dd></div>
            {p.next_run_at && <div><dt>Next run</dt><dd>{fmtDateTime(p.next_run_at)}</dd></div>}
            {!!p.consecutive_failures && <div><dt>Failures in a row</dt><dd>{p.consecutive_failures}{p.last_error ? ` · ${p.last_error.replace(/_/g, ' ')}` : ''}</dd></div>}
          </dl>
          {schedule && <p className="mt-3" data-testid="plan-schedule">{schedule}</p>}
          {execution && <p className="mt-2">{execution}</p>}
          <p className="mt-2 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]">{providerLine(status)}</p>
          {p.status === 'approved' && !recurring && !problem && (
            <p className="mt-2">Approved for a one-time scan. Use Run once — recurring monitoring is not needed.</p>
          )}
        </section>
      </div>

      {p.status !== 'cancelled' && p.status !== 'rejected' && (
        <footer className="rd-panel__foot">
          {p.status === 'draft' && <>
            <button disabled={dis || !!problem} onClick={() => onDecide(p, 'approve')} className="ag-btn ag-btn-primary"><CheckCircle2 className="h-3.5 w-3.5" /> {busy === `${p.id}:approve` ? 'Approving…' : 'Approve plan'}</button>
            <button disabled={dis} onClick={() => onDecide(p, 'reject')} className="ag-btn ag-btn-secondary"><CircleSlash className="h-3.5 w-3.5" /> Reject</button>
          </>}
          {/* One-time scan first: it is what a plan is for unless recurring monitoring was asked for. */}
          {(p.status === 'approved' || p.status === 'active') && (
            <button disabled={dis || !!problem} onClick={() => onRunOnce(p)} className={`ag-btn ${p.status === 'approved' ? 'ag-btn-primary' : 'ag-btn-secondary'}`} title="Runs this plan one time now. Does not start recurring monitoring."><Play className="h-3.5 w-3.5" /> {busy === `${p.id}:run` ? 'Running…' : 'Run once'}</button>
          )}
          {recurring && (p.status === 'approved' || p.status === 'paused') && (
            <button disabled={dis || !!problem} onClick={() => onDecide(p, 'activate')} className="ag-btn ag-btn-secondary" title={`Starts ${p.frequency} monitoring until paused.`}><CalendarClock className="h-3.5 w-3.5" /> Activate {p.frequency} monitoring</button>
          )}
          {(p.status === 'active' || p.status === 'degraded') && (
            <button disabled={dis} onClick={() => onDecide(p, 'pause')} className="ag-btn ag-btn-secondary"><Pause className="h-3.5 w-3.5" /> Pause</button>
          )}
          {recurring && (p.status === 'paused' || p.status === 'degraded') && (
            <button disabled={dis || !!problem} onClick={() => onDecide(p, 'resume')} className="ag-btn ag-btn-secondary" title="Resumes recurring monitoring; the failure count starts again."><RotateCcw className="h-3.5 w-3.5" /> Resume</button>
          )}
          {p.status !== 'draft' && (
            <button disabled={dis} onClick={() => onDecide(p, 'cancel')} className="ag-btn ag-btn-secondary ml-auto text-[var(--ag-fg-3)]" title="Stops this plan for good. Nothing is deleted."><XCircle className="h-3.5 w-3.5" /> Cancel plan</button>
          )}
        </footer>
      )}
    </>
  );
}
