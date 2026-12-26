// One priority in full, beside the Overview. Each section appears only when a record supports it. Decisions go
// through the existing protected paths: approvals by useApprovalDecision (approve-and-continue), monitoring
// plans by the Signals page's own plan panel (monitoring_plan_decide). Nothing here runs or buys anything.
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, ChevronUp, Loader2, X } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import DossierPanel from '@/components/signals/dossier/DossierPanel';
import ReportSection from '@/components/signals/dossier/ReportSection';
import PlanDetailPanel from '@/components/signals/radar/PlanDetailPanel';
import { usePlanActions, useProviderStatus } from '@/components/signals/radar/useRadarOps';
import { lookupPublicAgent } from '@/config/agentRegistry';
import type { useMonitoringPlans } from '@/hooks/useMonitoringPlans';
import type { useApprovalDecision } from '@/hooks/useApprovalDecision';
import { fetchActivityForPlan, fetchPlan, fetchTasksForPlan, type DBApproval, type DBTask } from '@/lib/orchestration';
import { CONFIDENCE_LABEL } from '@/lib/orion/executiveBrief';
import { CATEGORY_LABEL, fullTime, type PriorityItem } from '@/lib/dashboard/priorities';
import ExecutiveRecords from './ExecutiveRecords';

const STEP: Record<string, string> = { pending: 'Not started', running: 'Running', ready: 'Paused', awaiting_approval: 'Awaiting approval', complete: 'Done', completed: 'Done', done: 'Done', partial: 'Partly done', failed: 'Failed', skipped: 'Skipped', blocked: 'Refused' };
const noop = async () => {};

interface Props {
  item: PriorityItem | null; position: number; total: number; onMove: (by: 1 | -1) => void; onClose: () => void; onReturnFocus: () => void;
  approval: DBApproval | null; decision: ReturnType<typeof useApprovalDecision>;
  monitoring: ReturnType<typeof useMonitoringPlans>; workspaceId: string | null;
  onNavigate: (route: string) => void; onPrompt: (text: string) => void;
}

export default function PriorityInspector(p: Props) {
  const { item, position, total, onMove, onClose } = p;
  return (
    <DossierPanel open={!!item} onClose={onClose} onReturnFocus={p.onReturnFocus} title={item?.title ?? 'Priority'} description="Why this needs you, the records behind it, and what happens next" testId="priority-inspector" narrow={item?.kind !== 'monitoring'}>
      {item && (
        <div className="sd ex-sheet">
          <div className="sd-bar">
            <div className="sd-bar__nav">
              <button type="button" className="rd-close" onClick={() => onMove(-1)} disabled={position <= 0} aria-label="Previous priority"><ChevronUp /></button>
              <button type="button" className="rd-close" onClick={() => onMove(1)} disabled={position >= total - 1} aria-label="Next priority"><ChevronDown /></button>
              <span className="sd-bar__n">{position + 1} of {total}</span>
            </div>
            <span className="sd-bar__title" />
            <div className="sd-bar__end"><button type="button" className="rd-close" onClick={onClose} aria-label="Close priority"><X /></button></div>
          </div>
          {item.kind === 'monitoring' ? <Monitoring key={item.key} {...p} item={item} /> : <Detail key={item.key} {...p} item={item} />}
        </div>
      )}
    </DossierPanel>
  );
}

/** The Signals page's plan panel as it is: stored cost, limits, exclusions, and its own controls. */
function Monitoring({ item, monitoring, workspaceId, onClose, onNavigate }: Props & { item: PriorityItem }) {
  const status = useProviderStatus(workspaceId);
  const ops = usePlanActions({ workspaceId, monitoring, agentName: 'Lisa', reloadRuns: noop });
  const plan = monitoring.plans.find((x) => x.id === item.refId);
  if (!plan) return <div className="sd-body"><p className="sd-quiet ex-pad">This plan is no longer waiting for a decision.</p></div>;
  return <div className="rd-panel ex-plan"><PlanDetailPanel plan={plan} status={status} agentName="Lisa" busy={ops.busy} onDecide={(x, d) => void ops.act(x, d)} onRunOnce={() => { onClose(); onNavigate('/signals?view=monitoring'); }} /></div>;
}

function Detail({ item, approval, decision, onClose, onNavigate, onPrompt }: Props & { item: PriorityItem }) {
  // Reads only, and only once the person opens the item.
  const plan = useQuery({
    queryKey: ['priority-plan', item.planId], enabled: !!item.planId, staleTime: 30_000,
    queryFn: async () => { const id = item.planId as string; const [row, tasks, activity] = await Promise.all([fetchPlan(id), fetchTasksForPlan(id), fetchActivityForPlan(id)]); return { row, tasks, activity }; },
  });
  const agent = item.agent ? lookupPublicAgent(item.agent) : null;
  const tasks = plan.data?.tasks ?? [];
  const failed = tasks.filter((t) => t.status === 'failed' || t.status === 'blocked') as (DBTask & { error_message?: string | null })[];
  const activity = [...(plan.data?.activity ?? [])].reverse().slice(0, 6);
  const words = approval?.description?.trim();
  const go = (r: string) => { onClose(); onNavigate(r); };
  return (
    <>
      <div className="sd-body">
        <header className="sd-head">
          <p className="ex-by">{agent && <AgentPortrait agentId={agent.id} name={agent.name} size={22} decorative interactive={false} />}{agent && <span>{agent.name}</span>}<span className="ex-by__meta">{CATEGORY_LABEL[item.category]}</span></p>
          <h2 className="sd-title" data-long={item.title.length > 60 || undefined}>{item.title}</h2>
          <dl className="sd-dates">
            <div data-tone={item.status.tone}><dt>{item.category === 'recommended' ? 'Source' : 'Status'}</dt><dd>{item.status.label}</dd></div>
            {fullTime(item.at) && <div><dt>{item.atLabel ?? 'Recorded'}</dt><dd>{fullTime(item.at)}</dd></div>}
            {item.confidence && <div><dt>Evidence</dt><dd>{CONFIDENCE_LABEL[item.confidence]}</dd></div>}
          </dl>
        </header>

        {item.kind === 'approval' && words && words !== item.title && <ReportSection title="The request" by="As recorded"><p className="ex-pre">{words}</p></ReportSection>}
        {item.why && <ReportSection title="Why it matters">{item.why !== words && <p>{item.why}</p>}{item.whyNow && <p>{item.whyNow}</p>}</ReportSection>}
        {failed.length > 0 && (
          <ReportSection title="What went wrong" by="As recorded">
            {failed.map((t) => <p key={t.id}><b>{t.description}</b><br />{t.error_message?.replace(/_/g, ' ') ?? 'No reason was recorded for this step.'}</p>)}
          </ReportSection>
        )}
        {item.records.length > 0 && <ReportSection title="Supporting records"><ExecutiveRecords about={item.title} records={item.records} more={item.moreRecords} onOpen={go} /></ReportSection>}

        {item.planId && (
          <ReportSection title="Workflow" by="Where this came from">
            {plan.isLoading ? <p className="sd-quiet" role="status">Loading the workflow…</p> : !plan.data?.row && !tasks.length ? <p className="sd-quiet">The workflow could not be read. Open it to try again.</p> : (
              <>
                {plan.data?.row?.user_instruction && <p>{plan.data.row.user_instruction}</p>}
                {plan.data?.row?.plan_summary && <p className="sd-quiet">{plan.data.row.plan_summary}</p>}
                {tasks.length > 0 && <ol className="ex-steps">{tasks.map((t) => <li key={t.id} data-status={t.status}><span>{t.description}</span><em>{STEP[t.status] ?? t.status.replace(/_/g, ' ')}</em></li>)}</ol>}
              </>
            )}
            <button type="button" className="ex-link" onClick={() => go(`/plans/${item.planId}`)}>Open workflow<ArrowRight aria-hidden /></button>
          </ReportSection>
        )}

        {item.kind === 'approval' && (
          <ReportSection title="Limits">
            <p>{item.spend ?? 'No spending limit is stored with this request. If an amount appears in its text, it is part of the wording, not a recorded limit.'}</p>
            <p className="sd-quiet">Your workspace spending limits and provider permissions still apply after you approve.</p>
          </ReportSection>
        )}
        {item.next && <ReportSection title="Next step"><p>{item.next}</p></ReportSection>}
        {activity.length > 0 && (
          <ReportSection title="Activity"><ul className="ex-steps">{activity.map((a) => <li key={a.id}><span>{a.title}</span><em>{fullTime(a.created_at)}</em></li>)}</ul></ReportSection>
        )}
      </div>

      <footer className="sd-review ex-actions">
        {decision.error && <p role="alert" className="ex-actions__error">{decision.error}</p>}
        {item.kind === 'approval' && item.refId ? (
          <>
            <button type="button" className="ag-btn ag-btn-primary" disabled={!!decision.busy} onClick={() => void decision.decide(item.refId!, 'approve')}>{decision.busy === 'approve' && <Loader2 className="ex-spin" aria-hidden />}Approve</button>
            <button type="button" className="ag-btn ag-btn-secondary" disabled={!!decision.busy} onClick={() => void decision.decide(item.refId!, 'reject')}>{decision.busy === 'reject' && <Loader2 className="ex-spin" aria-hidden />}Reject</button>
            <button type="button" className="ag-btn sd-ignore" onClick={() => go('/awaiting-you')}>Open Awaiting You</button>
          </>
        ) : (
          <button type="button" className="ag-btn ag-btn-primary" onClick={() => { if (item.action.prompt) { onClose(); onPrompt(item.action.prompt); } else if (item.action.route) go(item.action.route); }}>{item.action.label}<ArrowRight aria-hidden /></button>
        )}
      </footer>
    </>
  );
}
