// Monitoring: plans grouped by their stored status, one compact row each; selecting a row opens its
// full detail (PlanDetailPanel), where every approval and run control lives. Drafts are reviewed
// there — exclusions, limits and estimated cost are on screen before Approve. Nothing is merged,
// deleted or approved automatically; plans with the same title are only said to share it.

import { ChevronRight, PlugZap } from 'lucide-react';
import type { MonitoringPlanRow } from '@/hooks/useMonitoringPlans';
import { categoryLabel } from '@/lib/monitoringPlanView';
import { providerLine, type ProviderStatus } from '@/lib/lisaRealView';
import { planTargetProblem } from '../../../../supabase/functions/_shared/monitorTargetGuard';
import { planInstructionProblem } from '../../../../supabase/functions/_shared/monitoringInstructions';
import { PLAN_GROUPS, fmtDate, fmtDateTime, frequencyText, planCostText, planStatus, sameTitleCounts, toneClass } from './radarView';

interface Props {
  plans: MonitoringPlanRow[];
  available: boolean | null;
  status: ProviderStatus | null;
  agentName: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAskLisa: () => void;
}

export default function MonitoringView({ plans, available, status, agentName, selectedId, onSelect, onAskLisa }: Props) {
  if (available === false) {
    return (
      <div className="rd-surface rd-empty rd-section" data-testid="monitoring-plans-unavailable">
        <h3>Monitoring is not enabled on this project</h3>
        <p>Monitoring plans are not enabled on this project yet, so nothing is being monitored. Ask {agentName} in Watch mode to describe a plan.</p>
      </div>
    );
  }
  const visible = plans.filter((p) => p.status !== 'rejected');
  const dupes = sameTitleCounts(visible);
  const active = visible.filter((p) => p.status === 'active').length;

  return (
    <div className="rd-section" data-testid="monitoring-plans">
      <div className="rd-notice" data-testid="provider-status">
        <PlugZap />
        <div>
          <span className="text-[var(--ag-fg)]">{active > 0 ? `${agentName} is monitoring ${active} active ${active === 1 ? 'plan' : 'plans'}.` : 'No plan is actively monitoring.'}</span>{' '}
          {providerLine(status)}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rd-surface rd-empty mt-4">
          <h3>No monitoring plans yet</h3>
          <p>Ask {agentName} in Watch mode to draft one from your Company Brain. Nothing runs until an owner, admin or editor approves it.</p>
          <button className="ag-btn ag-btn-secondary h-9 px-3.5 text-[13px]" onClick={onAskLisa}>Ask {agentName} to draft a plan</button>
        </div>
      ) : PLAN_GROUPS.map((g) => {
        const rows = visible.filter((p) => g.statuses.includes(p.status));
        if (!rows.length) return null;
        return (
          <section key={g.id} aria-label={g.title}>
            <h3 className="rd-group-title"><span className={`rd-dot rd-dot--${toneClass(g.tone)}`} />{g.title}<span className="rd-count">{rows.length}</span></h3>
            <div className="rd-surface rd-table-wrap">
              <table className="rd-table rd-table--fixed">
                <thead><tr>
                  <th>Plan</th><th className="rd-col-md" style={{ width: '14%' }}>Frequency</th><th className="rd-num" style={{ width: '17%' }}>Est. cost</th><th className="rd-col-lg" style={{ width: '16%' }}>Last run</th><th style={{ width: '16%' }}><span className="sr-only">Status</span></th>
                </tr></thead>
                <tbody>
                  {rows.map((p) => {
                    const problem = planTargetProblem(p as unknown as { kind: string; target: Record<string, unknown>; constraints: Record<string, unknown> })
                      ?? (p.status === 'draft' || p.status === 'approved' ? planInstructionProblem(p as unknown as { signal_categories: string[]; target: Record<string, unknown> }) : null);
                    const st = planStatus(p.status);
                    return (
                      <tr key={p.id} data-clickable="true" data-selected={selectedId === p.id || undefined} data-plan-status={p.status} data-plan-problem={problem?.code ?? undefined}
                        onClick={() => onSelect(p.id)}>
                        <td>
                          <button type="button" className="rd-strong text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/50 rounded-sm"
                            onClick={(e) => { e.stopPropagation(); onSelect(p.id); }} aria-label={`Open plan: ${p.title}`}>{p.title}</button>
                          <span className="rd-sub">
                            {p.kind === 'icp' ? 'ICP-wide' : 'Named company'} · {p.signal_categories.map(categoryLabel).join(', ')} · drafted {fmtDate(p.created_at)}
                            {dupes[p.title] > 1 && <> · same title as {dupes[p.title] - 1} other {dupes[p.title] === 2 ? 'plan' : 'plans'}</>}
                          </span>
                          {problem && <span className="rd-sub rd-sub--attn" data-testid="plan-problem">Cannot be approved: {problem.detail}</span>}
                          {p.status === 'degraded' && p.last_error && <span className="rd-sub rd-sub--neg">Last error: {p.last_error.replace(/_/g, ' ')}{p.consecutive_failures ? ` · ${p.consecutive_failures} failures in a row` : ''}</span>}
                        </td>
                        <td className="rd-col-md whitespace-nowrap">{frequencyText(p.frequency)}</td>
                        <td className="rd-num">{planCostText(p) ?? '—'}</td>
                        <td className="rd-col-lg whitespace-nowrap">{p.last_run_at ? fmtDateTime(p.last_run_at) : <span className="rd-muted">Never</span>}</td>
                        <td className="whitespace-nowrap text-right">
                          {p.status === 'draft'
                            ? <span className="rd-link" aria-hidden>Review <ChevronRight /></span>
                            : <span className={`rd-status rd-status--${toneClass(st.tone)} mr-1 whitespace-normal`} data-testid="plan-status"><span className={`rd-dot rd-dot--${toneClass(st.tone)}`} />{st.label}<ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ag-fg-3)]" /></span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
