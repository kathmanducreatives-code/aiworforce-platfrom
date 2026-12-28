import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { usePriorities } from '@/hooks/usePriorities';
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
 * BUSINESS INTELLIGENCE: four counts of stored records, Orion's latest brief, and what is waiting. Compact by
 * default. One thing opens at a time, in place; what is open lives in the address, so coming back from a record
 * returns to it. A count that could not be read says so and is never a zero.
 */
export default function BusinessIntelligence({ data, activity, activityState, live, onRetryActivity, onPlan, onAskOrion }: {
  data: PremiumDashboardData; activity: ActivityItem[]; activityState: 'loading' | 'ready' | 'error'; live: string;
  onRetryActivity: () => void; onPlan: (prompt: string) => void; onAskOrion: () => void;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const open = OPENS.find((o) => o === params.get('open')) ?? null;
  const priorities = usePriorities(data);
  const [filter, setFilter] = useState<PriorityFilter>('all');

  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  const go = useCallback((next: Open | null) => {
    from.current = body.current?.offsetHeight ?? null;
    setParams((p) => { const q = new URLSearchParams(p); if (next) q.set('open', next); else q.delete('open'); return q; }, { replace: true, preventScrollReset: true });
  }, [setParams]);

  // One quiet height change; the content under it is already in place, so nothing jumps.
  useLayoutEffect(() => {
    const el = body.current, start = from.current; from.current = null;
    if (!el || start === null) return;
    const end = el.offsetHeight;
    if (!open && root.current && root.current.getBoundingClientRect().top < parseFloat(getComputedStyle(root.current).scrollMarginTop)) root.current.scrollIntoView({ block: 'start' });
    if (Math.abs(end - start) < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ height: `${start}px`, overflow: 'hidden' }, { height: `${end}px`, overflow: 'hidden' }], { duration: 260, easing: 'cubic-bezier(.2, 0, 0, 1)' });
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
  const details: Record<Metric, { title: string; link: [string, string]; body: () => ReactNode; ask?: boolean }> = {
    signals: { title: 'Market signals', link: ['Open Signals', '/signals'], ask: true, body: () => <SignalsDetail data={data} /> },
    accounts: { title: 'Qualified accounts', link: ['Open Lead Library', '/leads'], ask: true, body: () => <AccountsDetail data={data} /> },
    workflows: { title: 'Workflows', link: ['Open Workflows', '/workflows'], ask: true, body: () => <><WorkflowOutcomes data={data} /><section className="bi-block"><h3>Recent activity</h3><RecentActivity items={activity} state={activityState} live={live} now={data.now} onRetry={onRetryActivity} /></section></> },
    decisions: { title: 'Decisions and priorities', link: ['Open Awaiting You', '/awaiting-you'], body: () => <PrioritiesList data={data} state={priorities} filter={filter} onFilter={setFilter} onPlan={onPlan} /> },
  };
  const detail = open && open !== 'brief' ? details[open] : null;

  return (
    <section id="pd-intel" className="bi" ref={root} aria-labelledby="bi-title" data-open={open ?? undefined} data-testid="business-intelligence" onKeyDown={onKeys}>
      <h2 id="bi-title">Business intelligence</h2>
      <div ref={body}>
        <div className="bi-metrics">
          {figures.map((m) => {
            const unread = !m.loading && m.value === null;
            return (
              <button key={m.id} type="button" className="bi-metric" data-metric={m.id} aria-expanded={open === m.id} aria-controls="bi-metric-detail" onClick={() => (open === m.id ? go(null) : go(m.id))}>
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

        {detail && (
          <div id="bi-metric-detail" className="bi-detail bi-metric-detail" key={open} role="region" aria-label={detail.title}>
            <header><h3>{detail.title}</h3><button type="button" className="bi-link" onClick={() => navigate(detail.link[1])}>{detail.link[0]}<ArrowRight aria-hidden /></button><button type="button" className="bi-icon" aria-label={`Close ${detail.title.toLowerCase()}`} onClick={close}><X aria-hidden /></button></header>
            {detail.body()}
            {detail.ask && <p className="bi-ask">{askOrion}<span className="bi-quiet">Opens the chat with a prepared question. Nothing is sent until you press Send.</span></p>}
          </div>
        )}

        <OrionBriefing data={data} open={open === 'brief'} onToggle={(o) => (o ? go('brief') : close())} />
      </div>

      <footer className="bi-status">
        <BrainStatus data={data} onOpen={() => navigate('/company-brain')} />
        {waiting === null ? <span className="bi-quiet">{data.approvalsError ? 'Decisions could not be read' : ''}</span>
          : !waiting ? <span className="bi-quiet">No decisions waiting</span>
            : <button type="button" className="bi-link" onClick={() => navigate('/awaiting-you')}><span data-tone="attention">{waiting} {waiting === 1 ? 'decision' : 'decisions'} waiting</span>Review<ArrowRight aria-hidden /></button>}
      </footer>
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

function BrainStatus({ data, onOpen }: { data: PremiumDashboardData; onOpen: () => void }) {
  const gaps = data.brain?.missing_fields.length ?? 0;
  const [tone, text] = data.brainLoading ? [undefined, 'Reading Company Brain'] : data.brainFailed ? ['attention', 'Company Brain could not be read']
    : !data.brainReady ? ['attention', 'Company Brain incomplete'] : gaps ? ['attention', `Company Brain connected, ${gaps} ${gaps === 1 ? 'gap' : 'gaps'}`] : ['positive', 'Company Brain connected'];
  return <button type="button" className="bi-brain" data-dot={tone} onClick={onOpen}>{text}</button>;
}
