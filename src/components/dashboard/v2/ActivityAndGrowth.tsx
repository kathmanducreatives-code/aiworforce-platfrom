import { useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import { agentName } from '@/lib/activity/activityFeedModel';
import { formatAgo } from '@/lib/liveIntelligence';
import {
  activityState, signalsByDay, WORKFLOW_STATE_LABEL, WORKFLOW_STATE_TONE,
} from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import { PLAN_READ_CAP, SIGNAL_READ_CAP } from './usePremiumDashboardData';

const TONE_FROM_ACTIVITY: Record<ActivityItem['tone'], string> = { success: 'success', info: 'neutral', attention: 'attention', failed: 'danger' };

/**
 * G. Recent workforce activity — stored rows only (useRecentActivity:
 * activity_feed, signal_events, outreach_drafts, failed tasks). Each line names
 * the agent, what happened, when, and the workflow state in one shared
 * vocabulary: planned, running, awaiting approval, completed, refused, failed.
 */
export function ActivityCard({ items, state, live, onRetry, now }: {
  items: ActivityItem[]; state: 'loading' | 'ready' | 'error'; live: string; onRetry: () => void; now: number;
}) {
  const navigate = useNavigate();
  return (
    <section className="pd-card ag-emerald-glass ag-emerald-glass--elevated pd-span-activity" aria-label="Recent workforce activity">
      <div className="pd-card__head">
        <div className="flex items-center gap-2">
          <h2 className="pd-card-title">Recent activity</h2>
          {state === 'ready' && live === 'live' && <span className="pd-chip" data-tone="success" title="Updates arrive as your team works"><i aria-hidden />Live</span>}
          {state === 'ready' && live === 'offline' && <span className="pd-chip" data-tone="attention" title="Live updates paused — refreshing every minute"><i aria-hidden />Reconnecting</span>}
        </div>
        <button type="button" className="pd-link" onClick={() => navigate('/workflows')}>All workflows <ArrowUpRight size={13} aria-hidden /></button>
      </div>
      {state === 'loading' ? (
        <div className="space-y-4">{[70, 52, 64, 48].map((w, i) => <span key={i} className="pd-skel" style={{ width: `${w}%` }} />)}</div>
      ) : state === 'error' ? (
        <div className="pd-empty pd-body"><b>Activity couldn't load right now</b><button type="button" className="pd-link" onClick={onRetry}>Try again</button></div>
      ) : items.length === 0 ? (
        <div className="pd-empty pd-body"><b>No activity yet</b>When a specialist plans a workflow, records a signal or prepares a draft, it appears here as it happens.</div>
      ) : (
        <ol>
          {items.map((item) => {
            const st = activityState(item.kind);
            const body = (
              <>
                <AgentPortrait agentId={item.agent} size={28} decorative interactive={false} />
                <span className="min-w-0 flex-1">
                  <span className="pd-row__title truncate" title={item.action}>{item.action}</span>
                  {(item.detail || item.outcome) && <span className="pd-row__meta truncate" title={item.detail ?? item.outcome ?? ''}>{[item.detail, item.outcome].filter(Boolean).join(' · ')}</span>}
                </span>
                {st
                  ? <span className="pd-chip shrink-0" data-tone={WORKFLOW_STATE_TONE[st]}><i aria-hidden />{WORKFLOW_STATE_LABEL[st]}</span>
                  : <span className="pd-chip shrink-0" data-tone={TONE_FROM_ACTIVITY[item.tone]}><i aria-hidden />Recorded</span>}
                <time className="pd-meta shrink-0 w-14 text-right" dateTime={item.at}>{formatAgo(item.at, now)}</time>
              </>
            );
            return (
              <li key={item.key}>
                {item.route
                  ? <button type="button" className="pd-row pd-hit" onClick={() => navigate(item.route!)} aria-label={`${agentName(item.agent)}: ${item.action}. Open`}>{body}</button>
                  : <div className="pd-row">{body}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/**
 * H. Growth intelligence, from the canonical Lead Library and Signals reads —
 * no separate analytics store. An empty workspace gets setup guidance, never an
 * empty chart.
 */
export function GrowthCard({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const { funnel, signals, workflows } = data;
  const loading = data.leads.isLoading || data.signalFeed.loading;
  const hasLeads = !!funnel && funnel.discovered > 0;
  const hasSignals = !!signals && signals.total > 0;
  const days = hasSignals ? signalsByDay(data.signalItems, data.now, 14) : [];
  const maxDay = Math.max(1, ...days.map((d) => d.count));
  const outcomes = workflows.completed + workflows.partial + workflows.failed + workflows.refused;

  return (
    <section className="pd-card ag-emerald-glass ag-emerald-glass--elevated pd-span-growth" aria-label="Growth intelligence">
      <div className="pd-card__head">
        <div><h2 className="pd-card-title">Growth intelligence</h2><p className="pd-meta">Lead Library and Signals</p></div>
      </div>
      {loading ? (
        <div className="space-y-3"><span className="pd-skel" style={{ width: '90%' }} /><span className="pd-skel" style={{ width: '70%' }} /><span className="pd-skel" style={{ width: '50%' }} /></div>
      ) : !hasLeads && !hasSignals ? (
        <div className="pd-empty pd-body">
          <b>No growth data yet</b>
          {data.brainReady
            ? 'Ask Atlas to plan an account discovery from your ICP, or open Signals to see what Lisa is watching. The funnel and signal trend appear here once there are records.'
            : 'Finish your Company Brain first — Atlas qualifies accounts and Lisa scores signals against it.'}
          <div className="mt-3 flex gap-2 flex-wrap">
            {!data.brainReady && <button type="button" className="pd-btn ag-emerald-btn-glow" onClick={() => navigate('/onboarding/company-brain')}>Finish Company Brain</button>}
            <button type="button" className="pd-btn ag-emerald-btn-glass" onClick={() => navigate('/leads')}>Open Lead Library</button>
            <button type="button" className="pd-btn ag-emerald-btn-glass" onClick={() => navigate('/signals')}>Open Signals</button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {hasLeads && funnel && (
            <div>
              <h3 className="pd-meta uppercase tracking-[.06em] mb-3">Lead qualification</h3>
              <div className="pd-funnel">
                {([['Discovered', funnel.discovered], ['Qualified', funnel.qualified], ['Buyer verified', funnel.buyerReady], ['Draft ready', funnel.draftReady], ['Contacted', funnel.contacted]] as const).map(([label, n]) => (
                  <button key={label} type="button" className="pd-funnel__row pd-hit text-left rounded-md" onClick={() => navigate('/leads')}>
                    <span>{label}</span>
                    <span className="pd-funnel__bar" aria-hidden><span style={{ width: `${funnel.discovered ? Math.max(n ? 2 : 0, (n / funnel.discovered) * 100) : 0}%` }} /></span>
                    <span className="pd-funnel__n">{n}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {hasSignals && signals && (
            <div>
              <div className="flex items-baseline justify-between mb-3">
                <h3 className="pd-meta uppercase tracking-[.06em]">Buying signals · 14 days</h3>
                <span className="pd-meta">{signals.capped ? `From the latest ${SIGNAL_READ_CAP}` : `${signals.total} recorded`}</span>
              </div>
              <div className="pd-spark" role="img" aria-label={`Signals per day for the last 14 days: ${days.map((d) => d.count).join(', ')}`}>
                {days.map((d) => <span key={d.day} title={`${d.day}: ${d.count}`} data-zero={d.count === 0 || undefined} style={{ height: `${(d.count / maxDay) * 100}%` }} />)}
              </div>
            </div>
          )}
          {outcomes > 0 && (
            <div>
              <h3 className="pd-meta uppercase tracking-[.06em] mb-3">Workflow outcomes · last {Math.min(workflows.sample, PLAN_READ_CAP)}</h3>
              <div className="pd-outcomes">
                {workflows.completed > 0 && <span className="pd-chip" data-tone="success"><i aria-hidden />{workflows.completed} completed</span>}
                {workflows.partial > 0 && <span className="pd-chip" data-tone="success"><i aria-hidden />{workflows.partial} partial</span>}
                {workflows.refused > 0 && <span className="pd-chip" data-tone="neutral"><i aria-hidden />{workflows.refused} refused</span>}
                {workflows.failed > 0 && <span className="pd-chip" data-tone="danger"><i aria-hidden />{workflows.failed} failed</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
