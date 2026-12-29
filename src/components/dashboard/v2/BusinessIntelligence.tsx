import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { Cohort, Key, Strip, TimeChart, type Part, type SeriesName } from '@/components/analytics/charts';
import { usePriorities } from '@/hooks/usePriorities';
import { analyticsAccount } from '@/lib/analytics/accounts';
import { accountFunnel, stageReached, type FunnelStage, type Series } from '@/lib/analytics/analyticsModel';
import { shortDate } from '@/lib/dashboard/priorities';
import { signalDays } from '@/lib/dashboard/premiumDashboardModel';
import { formatAgo } from '@/lib/liveIntelligence';
import OrionBriefing from './OrionBriefing';
import PrioritiesList, { type PriorityFilter } from './PrioritiesList';
import { SIGNAL_READ_CAP, type PremiumDashboardData } from './usePremiumDashboardData';
import '@/components/signals/radar/radar.css';
import '@/components/signals/dossier/dossier.css';
import '@/components/analytics/analytics.css';
import './intelligence.css';

type Open = 'decisions' | 'brief';
const OPENS: readonly Open[] = ['decisions', 'brief'];
const CHART_DAYS = 14;
const SIGNAL_NAMES: SeriesName[] = [{ label: 'Verified', tone: 'teal' }, { label: 'Not verified', tone: 'soft' }];
const STEP: Record<FunnelStage, string> = { found: 'Found', qualified: 'Qualified', buyer: 'Buyer verified', drafted: 'Message drafted', sent: 'Outreach sent' };

/**
 * BUSINESS INTELLIGENCE: a snapshot of the market, the accounts and the work, then Orion's latest brief. Each part
 * opens its view in Analytics; decisions open here, because they are answered here. What is open lives in the
 * address. A source that could not be read says so and is never a zero.
 */
export default function BusinessIntelligence({ data, onPlan, onAskOrion }: { data: PremiumDashboardData; onPlan: (prompt: string) => void; onAskOrion: () => void }) {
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
    const back = open === 'brief' ? '.bi-explore' : "[data-part='decisions'] button";
    go(null);
    root.current?.querySelector<HTMLElement>(back)?.focus({ preventScroll: true });
  };
  // Escape closes what is open here; a panel or menu above the page keeps its own Escape.
  const onKeys = (e: KeyboardEvent<HTMLElement>) => { if (e.key === 'Escape' && open && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) close(); };

  const { signals: s, workflows: w, signalItems, now, leads } = data;
  const plus = s?.capped ? '+' : '';
  const waiting = priorities.waiting;
  const oldest = data.approvals.map((a) => a.created_at).filter((x): x is string => !!x).sort()[0];
  const days = useMemo<Series | null>(() => s && {
    unit: 'day',
    buckets: signalDays(signalItems.map((x) => ({ created_at: x.created_at, verified: x.show_by_default })), now, CHART_DAYS, s.capped).map((d, i, all) => ({ start: d.start, end: all[i + 1]?.start ?? now + 1, values: [d.verified, d.count - d.verified], total: d.count, coverage: d.coverage })),
  }, [s, signalItems, now]);
  const accounts = useMemo(() => leads.data?.map(analyticsAccount) ?? null, [leads.data]);
  const funnel = useMemo(() => (accounts ? accountFunnel(accounts) : null), [accounts]);
  const found = funnel?.stages[0].n ?? 0, qualified = funnel?.stages[1].n ?? 0;
  const latest = signalItems.reduce<string | null>((m, x) => (x.created_at && (!m || x.created_at > m) ? x.created_at : m), null);
  const steps = funnel?.stages.filter((x) => x.id !== 'sent' || x.n > 0) ?? [];
  const states: Part[] = [
    { key: 'running', label: 'running', n: w.running, tone: 'teal' }, { key: 'planned', label: 'planned', n: w.planned, tone: 'plain' }, { key: 'awaiting', label: 'to approve', n: w.awaiting, tone: 'amber' }, { key: 'stalled', label: 'stalled', n: w.stalled, tone: 'faint' },
  ];

  return (
    <section id="pd-intel" className="bi" ref={root} aria-labelledby="bi-title" data-open={open ?? undefined} data-testid="business-intelligence" onKeyDown={onKeys}>
      <header className="bi-top"><h2 id="bi-title">Business intelligence</h2><button type="button" className="bi-link" onClick={() => navigate('/analytics')}>View analytics<ArrowRight aria-hidden /></button></header>
      <div ref={body}>
        <div className="bi-snap">
          <Figure id="signals" label="Market signals" aside={days && s!.total > 0 ? `Chart shows ${CHART_DAYS} days` : undefined} onOpen={() => navigate('/analytics?view=market')} loading={data.signalFeed.loading} value={s && `${s.total}${plus}`}
            status={s && (s.total ? <Key items={[{ ...SIGNAL_NAMES[0], label: 'verified', n: `${s.verified}${plus}` }, { ...SIGNAL_NAMES[1], label: 'not verified', n: s.total - s.verified }]} /> : 'None recorded yet')}>
            {days && s!.total > 0 && (days.buckets.some((b) => b.total > 0) ? <TimeChart compact label={`Market signals, last ${CHART_DAYS} days`} series={days} names={SIGNAL_NAMES} height={92} />
              : <p className="bi-quiet">None in the last {CHART_DAYS} days{latest && `. The latest is from ${shortDate(latest)}`}.</p>)}
            {s?.capped && <p className="bi-quiet">From the latest {SIGNAL_READ_CAP} signals; days before them are not known.</p>}
          </Figure>

          <Figure id="accounts" label="Accounts qualified" onOpen={() => navigate('/analytics?view=sales&range=all')} loading={leads.isLoading} value={funnel && String(qualified)} status={funnel && (found ? `of ${found} accounts found` : 'No accounts yet')}>
            {found > 0 && <Cohort compact label="Accounts that passed each step and every step before it" members={accounts!.map((x) => ({ id: x.id, name: x.name, reached: stageReached(x) + 1 }))} stages={steps.map((x) => ({ key: x.id, label: STEP[x.id], n: x.n }))} />}
          </Figure>

          <div className="bi-snap__pair">
            <Figure id="workflows" label="Active workflows" onOpen={() => navigate('/analytics?view=workforce')} loading={data.plansLoading && !data.plans.length} value={data.plansError ? null : String(w.active)}
              status={!w.active && (w.stalled ? `None moving, ${w.stalled} stalled` : 'Nothing running')} tone={!w.active && w.stalled ? 'attention' : undefined}>
              {w.active + w.stalled > 0 && <Strip parts={states}><Key items={states.filter((x) => x.n > 0)} /></Strip>}
            </Figure>
            <Figure id="decisions" label="Awaiting decisions" expanded={open === 'decisions'} onOpen={() => (open === 'decisions' ? close() : go('decisions'))} loading={waiting === null && !data.approvalsError} value={waiting === null ? null : String(waiting)}
              status={waiting ? (oldest ? `Oldest from ${formatAgo(oldest, now)}` : 'Work is paused') : 'Nothing is waiting'} tone={waiting ? 'attention' : undefined} />
          </div>
        </div>

        {open === 'decisions' && (
          <div id="bi-metric-detail" className="bi-detail bi-metric-detail" role="region" aria-label="Decisions and priorities">
            <header><h3>Decisions and priorities</h3><button type="button" className="bi-link" onClick={() => navigate('/awaiting-you')}>Open Awaiting You<ArrowRight aria-hidden /></button><button type="button" className="bi-icon" aria-label="Close decisions and priorities" onClick={close}><X aria-hidden /></button></header>
            <PrioritiesList data={data} state={priorities} filter={filter} onFilter={setFilter} onPlan={onPlan} />
          </div>
        )}

        <OrionBriefing data={data} open={open === 'brief'} onToggle={(o) => (o ? go('brief') : close())}
          ask={<button type="button" className="bi-link" onClick={onAskOrion} disabled={!data.workspaceId} title="Opens the chat with a prepared question. Nothing is sent until you press Send.">Ask Orion about these numbers</button>} />
      </div>

      <BrainStatus data={data} onOpen={() => navigate('/company-brain')} />
    </section>
  );
}

/** One figure and its picture. The label opens what is behind it; the chart keeps its own keyboard and tooltip. */
function Figure({ id, label, aside, value, status, tone, loading, expanded, onOpen, children }: {
  id: string; label: string; aside?: string; /** null: could not be read, which is not zero. */ value: string | null; status?: ReactNode; tone?: 'attention'; loading: boolean; /** Set when it opens in place. */ expanded?: boolean; onOpen: () => void; children?: ReactNode;
}) {
  const unread = !loading && value === null;
  return (
    <div className="bi-part" data-part={id}>
      <button type="button" className="bi-part__open" onClick={onOpen} aria-expanded={expanded} aria-controls={expanded === undefined ? undefined : 'bi-metric-detail'}>
        <span className="bi-metric__label">{label}<ArrowRight aria-hidden />{aside && <small>{aside}</small>}</span>
        <span className="bi-part__line">{loading ? <><i className="bi-skelbar" /><span className="sr-only">Loading</span></> : unread ? <span className="bi-metric__none">Unavailable</span> : <span className="bi-metric__n">{value}</span>}
          <span className="bi-metric__status" data-tone={unread ? 'attention' : tone}>{loading ? '' : unread ? 'Could not be read' : status}</span></span>
      </button>
      {!loading && !unread && children && <div className="bi-part__pic">{children}</div>}
    </div>
  );
}

/** Only when these figures rest on an incomplete or unread Company Brain; the page's header says when it is well. */
function BrainStatus({ data, onOpen }: { data: PremiumDashboardData; onOpen: () => void }) {
  const gaps = data.brain?.missing_fields.length ?? 0;
  const text = data.brainLoading ? null : data.brainFailed ? 'Company Brain could not be read' : !data.brainReady ? 'Company Brain incomplete' : gaps ? `Company Brain has ${gaps} ${gaps === 1 ? 'gap' : 'gaps'}` : null;
  return text && <footer className="bi-status"><button type="button" className="bi-brain" onClick={onOpen}>{text}<ArrowRight aria-hidden /></button></footer>;
}
