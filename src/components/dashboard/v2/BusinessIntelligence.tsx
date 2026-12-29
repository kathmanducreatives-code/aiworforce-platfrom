import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import type { PrioritiesState } from '@/hooks/usePriorities';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import { formatAgo } from '@/lib/liveIntelligence';
import { AccountsDetail, SignalsDetail, WorkflowOutcomes } from './MetricDetails';
import OrionBriefing from './OrionBriefing';
import PrioritiesList, { type PriorityFilter } from './PrioritiesList';
import RecentActivity from './RecentActivity';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import '@/components/signals/radar/radar.css';
import '@/components/signals/dossier/dossier.css';
import './intelligence.css';

type Metric = 'signals' | 'accounts' | 'workflows' | 'decisions';
type Open = Metric | 'brief';
const OPENS: readonly Open[] = ['signals', 'accounts', 'workflows', 'decisions', 'brief'];
type Tone = 'positive' | 'attention' | 'plain' | 'faint';
interface Figure { id: Metric; label: string; value: string | null; loading: boolean; status: string; tone?: 'attention'; marks: { n: number; tone: Tone }[] }

const more = (n: number) => (n > 0 ? n : 0);

/**
 * THE DESK: what needs you on the left; Orion's latest brief and four counts of stored records on the right. A
 * figure opens its records where the priorities were, so nothing below it moves; what is open lives in the
 * address, so coming back from a record returns to it. A count that could not be read says so and is never a zero.
 */
export default function BusinessIntelligence({ data, priorities, activity, activityState, live, onRetryActivity, onPlan, onAskOrion }: {
  data: PremiumDashboardData; priorities: PrioritiesState; activity: ActivityItem[]; activityState: 'loading' | 'ready' | 'error'; live: string;
  onRetryActivity: () => void; onPlan: (prompt: string) => void; onAskOrion: () => void;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const open = OPENS.find((o) => o === params.get('open')) ?? null;
  const [filter, setFilter] = useState<PriorityFilter>('all');

  const root = useRef<HTMLElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const go = useCallback((next: Open | null) => {
    setParams((p) => { const q = new URLSearchParams(p); if (next) q.set('open', next); else q.delete('open'); return q; }, { replace: true, preventScrollReset: true });
  }, [setParams]);
  // On a narrow screen the figures sit under the list they open into: bring what was opened into view.
  const shown = useRef(open);
  useEffect(() => {
    const was = shown.current; shown.current = open;
    if (!open || open === 'brief' || open === was || !main.current) return;
    if (main.current.getBoundingClientRect().top < 0) main.current.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [open]);

  const close = () => {
    const back = open === 'brief' ? '.bi-explore' : `[data-metric='${open}']`;
    go(null);
    root.current?.querySelector<HTMLElement>(back)?.focus({ preventScroll: true });
  };
  // Escape closes what is open here; a panel or menu above the page keeps its own Escape.
  const onKeys = (e: KeyboardEvent<HTMLElement>) => { if (e.key === 'Escape' && open && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) close(); };

  const { signals: s, funnel: f, workflows: w } = data;
  const plus = s?.capped ? '+' : '';
  const waiting = priorities.waiting;
  const oldest = data.approvals.map((a) => a.created_at).filter((x): x is string => !!x).sort()[0];
  const working = [w.running && `${w.running} running`, w.awaiting && `${w.awaiting} to approve`, w.planned && `${w.planned} planned`].filter(Boolean).join(', ');
  const figures: Figure[] = [
    { id: 'signals', label: 'Market signals', value: s && `${s.total}${plus}`, loading: data.signalFeed.loading, status: !s ? '' : !s.total ? 'None recorded yet' : `${s.verified}${plus} verified${s.last24h ? `, ${s.last24h} new today` : ''}`, marks: s ? [{ n: s.verified, tone: 'positive' }, { n: more(s.total - s.verified), tone: 'faint' }] : [] },
    { id: 'accounts', label: 'Qualified accounts', value: f && String(f.qualified), loading: data.leads.isLoading, status: !f ? '' : !f.discovered ? 'No accounts yet' : `of ${f.discovered} accounts`, marks: f ? [{ n: f.qualified, tone: 'plain' }, { n: more(f.discovered - f.qualified), tone: 'faint' }] : [] },
    { id: 'workflows', label: 'Active workflows', value: data.plansError ? null : String(w.active), loading: data.plansLoading && !data.plans.length, status: working || (w.stalled ? `None moving, ${w.stalled} stalled` : 'Nothing running'), tone: !working && w.stalled ? 'attention' : undefined, marks: [{ n: w.running, tone: 'positive' }, { n: w.awaiting, tone: 'attention' }, { n: w.planned, tone: 'plain' }] },
    { id: 'decisions', label: 'Awaiting decisions', value: waiting === null ? null : String(waiting), loading: waiting === null && !data.approvalsError, status: waiting ? (oldest ? `Oldest from ${formatAgo(oldest, data.now)}` : 'Work is paused') : 'Nothing is waiting', tone: waiting ? 'attention' : undefined, marks: [{ n: waiting ?? 0, tone: 'attention' }] },
  ];

  const askOrion = <button type="button" className="bi-link" onClick={onAskOrion} disabled={!data.workspaceId}>Ask Orion about these numbers</button>;
  const details: Record<Exclude<Metric, 'decisions'>, { title: string; link: [string, string]; body: () => ReactNode }> = {
    signals: { title: 'Market signals', link: ['Open Signals', '/signals'], body: () => <SignalsDetail data={data} /> },
    accounts: { title: 'Qualified accounts', link: ['Open Lead Library', '/leads'], body: () => <AccountsDetail data={data} /> },
    workflows: { title: 'Workflows', link: ['Open Workflows', '/workflows'], body: () => <><WorkflowOutcomes data={data} /><section className="bi-block"><h3>Recent activity</h3><RecentActivity items={activity} state={activityState} live={live} now={data.now} onRetry={onRetryActivity} /></section></> },
  };
  const detail = open && open !== 'brief' && open !== 'decisions' ? details[open] : null;
  // "Awaiting decisions" is the priority list, narrowed to them.
  const only = open === 'decisions' ? 'decision' : filter;
  const narrow = (next: PriorityFilter) => { if (open === 'decisions') go(null); setFilter(next); };
  const count = priorities.list.items.length;

  return (
    <section id="pd-intel" className="desk" ref={root} aria-label="Priorities and business intelligence" data-open={open ?? undefined} data-testid="business-intelligence" onKeyDown={onKeys}>
      <div className="desk__main" ref={main} id="desk-main">
        {detail ? (
          <div className="bi bi-detail bi-metric-detail" key={open} role="region" aria-label={detail.title}>
            <header><h2>{detail.title}</h2><button type="button" className="bi-link" onClick={() => navigate(detail.link[1])}>{detail.link[0]}<ArrowRight aria-hidden /></button><button type="button" className="bi-icon" aria-label={`Close ${detail.title.toLowerCase()}`} onClick={close}><X aria-hidden /></button></header>
            {detail.body()}
            <p className="bi-ask">{askOrion}<span className="bi-quiet">Opens the chat with a prepared question. Nothing is sent until you press Send.</span></p>
          </div>
        ) : (
          <div className="bi desk-prio">
            <header><h2>Your priorities{!priorities.loading && count > 0 && <em>{count}</em>}</h2><button type="button" className="bi-link" onClick={() => navigate('/awaiting-you')}>Awaiting You<ArrowRight aria-hidden /></button></header>
            <PrioritiesList data={data} state={priorities} filter={only} onFilter={narrow} onPlan={onPlan} />
          </div>
        )}
      </div>

      <div className="desk__side">
        <div className="bi"><OrionBriefing data={data} open={open === 'brief'} onToggle={(o) => (o ? go('brief') : close())} /></div>
        <div className="bi bi-metrics" role="group" aria-label="Business intelligence">
          {figures.map((m) => {
            const unread = !m.loading && m.value === null;
            return (
              <button key={m.id} type="button" className="bi-metric" data-metric={m.id} aria-expanded={open === m.id} aria-controls="desk-main" onClick={() => (open === m.id ? go(null) : go(m.id))}>
                <span className="bi-metric__label">{m.label}</span>
                {m.loading ? <><i className="bi-skelbar" /><span className="sr-only">Loading</span></>
                  : unread ? <span className="bi-metric__none">Unavailable</span>
                    : <span className="bi-metric__n">{m.value}</span>}
                <span className="bi-metric__status" data-tone={unread ? 'attention' : m.tone}>{m.loading ? '' : unread ? 'Could not be read' : m.status}</span>
                <Marks segments={m.loading || unread ? [] : m.marks} />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

const MARKS_MAX = 40;
/** One mark per record, so the picture is the count itself. Past 40 it becomes one bar in the same proportions. */
function Marks({ segments }: { segments: { n: number; tone: Tone }[] }) {
  const total = segments.reduce((a, x) => a + x.n, 0);
  if (!total) return <span className="bi-marks" aria-hidden />;
  return total > MARKS_MAX
    ? <span className="bi-marks" data-bar aria-hidden>{segments.filter((x) => x.n).map((x) => <i key={x.tone} data-mark={x.tone} style={{ flex: x.n }} />)}</span>
    : <span className="bi-marks" aria-hidden>{segments.flatMap((x) => Array.from({ length: x.n }, (_, i) => <i key={`${x.tone}${i}`} data-mark={x.tone} />))}</span>;
}
