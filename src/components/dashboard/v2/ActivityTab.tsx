import { useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { agentName, type ActivityItem } from '@/lib/activity/activityFeedModel';
import { activityState, WORKFLOW_STATE_LABEL, WORKFLOW_STATE_TONE } from '@/lib/dashboard/premiumDashboardModel';
import { formatAgo } from '@/lib/liveIntelligence';
import AgentMark from './AgentMark';

const TONE: Record<ActivityItem['tone'], string> = { success: 'neutral', info: 'neutral', attention: 'attention', failed: 'danger' };
const COMPACT = 3;

/** ACTIVITY: what the workforce recorded, newest first (useRecentActivity). A row opens the record it came from. */
export default function ActivityTab({ items, state, live, now, open, onRetry }: {
  items: ActivityItem[]; state: 'loading' | 'ready' | 'error'; live: string; now: number; open: boolean; onRetry: () => void;
}) {
  const navigate = useNavigate();
  if (state === 'loading') return <div className="bi-skel" role="status" aria-label="Loading activity"><i style={{ width: '54%' }} /><i style={{ width: '46%' }} /><i style={{ width: '60%' }} /></div>;
  if (state === 'error') return <p className="bi-takeaway" data-quiet role="alert">Activity could not be loaded. <button type="button" className="bi-link" onClick={onRetry}>Try again</button></p>;
  if (!items.length) return <p className="bi-takeaway" data-quiet>No activity yet. Workflows, signals and drafts appear here as your team works.</p>;
  return (
    <>
      <ol>
        {items.slice(0, open ? items.length : COMPACT).map((i) => {
          const st = activityState(i.kind), name = agentName(i.agent), detail = [i.detail, i.outcome].filter(Boolean).join(' · ');
          // "Atlas finished a search" already names the agent.
          const named = i.action.includes(name);
          const inner = (
            <>
              <AgentMark agent={i.agent} />
              <span className="bi-row__main" data-inline={!open || undefined}><b>{i.action}</b>{detail && <span>{detail}</span>}</span>
              <span className="bi-row__who">{named ? '' : name}</span>
              <span className="bi-row__status" data-tone={st === 'failed' || st === 'refused' ? 'danger' : st === 'awaiting_approval' ? 'attention' : TONE[i.tone]}>{open && st ? WORKFLOW_STATE_LABEL[st] : ''}</span>
              <span className="bi-row__time"><time dateTime={i.at}>{formatAgo(i.at, now)}</time></span>
              <span className="bi-row__go">{i.route && <>Open<ChevronRight aria-hidden /></>}</span>
            </>
          );
          return <li key={i.key}>{i.route
            ? <button type="button" className="bi-row" data-full={open || undefined} onClick={() => navigate(i.route!)} aria-label={`${name}: ${i.action}. Open`}>{inner}</button>
            : <div className="bi-row" data-full={open || undefined}>{inner}</div>}</li>;
        })}
      </ol>
      {open && (
        <footer className="bi-foot">
          <span>{live === 'offline' ? 'Live updates are paused. This list refreshes every minute.' : `The latest ${items.length} recorded ${items.length === 1 ? 'event' : 'events'}.`}</span>
          <button type="button" className="bi-link" onClick={() => navigate('/workflows')}>All workflows<ArrowRight aria-hidden /></button>
        </footer>
      )}
    </>
  );
}
