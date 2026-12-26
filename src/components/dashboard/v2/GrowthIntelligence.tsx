import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import { agentName } from '@/lib/activity/activityFeedModel';
import { formatAgo } from '@/lib/liveIntelligence';
import {
  activityState, signalDays, WORKFLOW_STATE_LABEL, WORKFLOW_STATE_TONE, type SignalDay,
} from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import { PLAN_READ_CAP, SIGNAL_READ_CAP } from './usePremiumDashboardData';

const TONE_FROM_ACTIVITY: Record<ActivityItem['tone'], string> = { success: 'success', info: 'neutral', attention: 'attention', failed: 'danger' };
const TIMELINE_LIMIT = 6;
const CHART_DAYS = 14;

/**
 * GROWTH INTELLIGENCE — one surface for what the workforce is producing.
 *
 *   left:  lead qualification (Lead Library decision states) · buying signals per day (Signals) ·
 *          workflow outcomes (task_plans + approvals)
 *   right: the recent activity timeline (useRecentActivity)
 *
 * Every number is a count of stored workspace records from the same reads the
 * rest of the app makes. A source that could not be read says so; it is never
 * drawn as zero. Nothing here starts work.
 */
export default function GrowthIntelligence({ data, activity, activityState: feedState, live, onRetry }: {
  data: PremiumDashboardData;
  activity: ActivityItem[];
  activityState: 'loading' | 'ready' | 'error';
  live: string;
  onRetry: () => void;
}) {
  return (
    <section className="pd-sec pd-gi" aria-labelledby="pd-gi-title">
      <header className="pd-sec__head">
        <div>
          <h2 id="pd-gi-title" className="pd-sec__title">Growth Intelligence</h2>
          <p className="pd-meta">What your workforce is producing — from the Lead Library, Signals and Workflows.</p>
        </div>
      </header>
      {/* ~60/40: the two measured blocks on the left; what happened (and how workflows ended) on the right,
          so a short activity list does not leave half the section empty. */}
      <div className="pd-gi__body">
        <div className="pd-gi__col pd-gi__col--metrics">
          <LeadQualification data={data} />
          <SignalChart data={data} />
        </div>
        <div className="pd-gi__col pd-gi__col--activity">
          <ActivityTimeline items={activity} state={feedState} live={live} onRetry={onRetry} now={data.now} />
          <WorkflowOutcomes data={data} />
        </div>
      </div>
    </section>
  );
}

function BlockHead({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <div className="pd-gi__blockhead">
      <h3 className="pd-gi__label">{title}</h3>
      {aside && <span className="pd-meta">{aside}</span>}
    </div>
  );
}

/* ── Lead qualification ─────────────────────────────────────────────────── */

function LeadQualification({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const { funnel, leads } = data;
  const rows = funnel
    ? ([['Discovered', funnel.discovered], ['Qualified', funnel.qualified], ['Buyer verified', funnel.buyerReady], ['Draft ready', funnel.draftReady], ['Contacted', funnel.contacted]] as const)
    : [];
  const total = funnel?.discovered ?? 0;

  return (
    <div className="pd-gi__block" data-block="leads">
      <BlockHead
        title="Lead qualification"
        aside={<button type="button" className="pd-link" onClick={() => navigate('/leads')}>Lead Library <ArrowUpRight size={12} aria-hidden /></button>}
      />
      {leads.isLoading ? (
        <div className="space-y-2.5" aria-label="Loading lead qualification">{[92, 64, 48, 40, 30].map((w, i) => <span key={i} className="pd-skel" style={{ width: `${w}%`, height: 10 }} />)}</div>
      ) : leads.isError || !funnel ? (
        <p className="pd-gi__note">The Lead Library could not be read right now, so no counts are shown.</p>
      ) : (
        <>
          <ul className="pd-gi__bars" aria-label={`Lead qualification, share of ${total} account${total === 1 ? '' : 's'} in the Lead Library`}>
            {rows.map(([label, n]) => {
              const pct = total ? (n / total) * 100 : 0;
              return (
                <li key={label} className="pd-gi__bar" aria-label={`${label}: ${n} of ${total}`}>
                  <span className="pd-gi__bar-label">{label}</span>
                  <span className="pd-gi__bar-track" aria-hidden><span style={{ width: `${n ? Math.max(1.5, pct) : 0}%` }} /></span>
                  <span className="pd-gi__bar-n pd-num" data-zero={n === 0 || undefined}>{n}</span>
                </li>
              );
            })}
          </ul>
          <p className="pd-gi__note">
            {total === 0
              ? 'No accounts in the Lead Library yet. Ask Atlas to plan a discovery from your ICP.'
              : `Each bar is the share of the ${total} account${total === 1 ? '' : 's'} in the Lead Library currently at that stage — current states, not a cumulative funnel.`}
          </p>
        </>
      )}
    </div>
  );
}

/* ── Buying signals ─────────────────────────────────────────────────────── */

const dayLabel = (start: number, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Date(start).toLocaleDateString([], opts);

function SignalChart({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const { signals } = data;
  const days = useMemo(
    () => (signals ? signalDays(data.signalItems.map((s) => ({ created_at: s.created_at, verified: s.show_by_default })), data.now, CHART_DAYS, signals.capped) : []),
    [signals, data.signalItems, data.now],
  );
  const [active, setActive] = useState<number | null>(null);
  const known = days.filter((d) => d.coverage !== 'none');
  const inWindow = known.reduce((a, d) => a + d.count, 0);
  const verifiedInWindow = known.reduce((a, d) => a + d.verified, 0);
  const partialWindow = days.some((d) => d.coverage !== 'full');
  const max = Math.max(1, ...known.map((d) => d.count));
  const anyVerifiedData = data.signalItems.some((s) => s.show_by_default === true);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    setActive((cur) => {
      const c = cur ?? CHART_DAYS - 1;
      if (e.key === 'Home') return 0;
      if (e.key === 'End') return CHART_DAYS - 1;
      return Math.min(CHART_DAYS - 1, Math.max(0, c + (e.key === 'ArrowRight' ? 1 : -1)));
    });
  };

  const summary = days
    .filter((d) => d.coverage !== 'none' && d.count > 0)
    .map((d) => `${dayLabel(d.start)}: ${d.count}${d.coverage === 'partial' ? ' or more' : ''}`)
    .join('; ');

  return (
    <div className="pd-gi__block" data-block="signals">
      <BlockHead
        title={`Buying signals · ${CHART_DAYS} days`}
        aside={<button type="button" className="pd-link" onClick={() => navigate('/signals')}>Signals <ArrowUpRight size={12} aria-hidden /></button>}
      />
      {data.signalFeed.loading ? (
        <span className="pd-skel block" style={{ width: '100%', height: 84 }} aria-label="Loading signals" />
      ) : !signals ? (
        <p className="pd-gi__note">Signals could not be read right now, so no chart is drawn.</p>
      ) : signals.total === 0 ? (
        // Nothing recorded ever: a sentence, not an empty chart.
        <p className="pd-gi__note">Lisa has not recorded any buying signals yet.</p>
      ) : inWindow === 0 && !partialWindow ? (
        <p className="pd-gi__note">No signals recorded in the last {CHART_DAYS} days · {signals.total}{signals.capped ? '+' : ''} recorded before that.</p>
      ) : (
        <>
          <div className="pd-gi__stat">
            <span className="pd-gi__stat-n pd-num">{inWindow}{partialWindow ? '+' : ''}</span>
            <span className="pd-meta">
              recorded in {CHART_DAYS} days
              {anyVerifiedData && <> · <span className="pd-gi__key pd-gi__key--verified" aria-hidden />{verifiedInWindow} verified</>}
              {' · '}{signals.total}{signals.capped ? '+' : ''} recorded in all
            </span>
          </div>
          <div
            className="pd-gi__chart"
            role="img"
            tabIndex={0}
            aria-label={`Buying signals per day, last ${CHART_DAYS} days. ${summary || 'No signals on the days covered.'}${partialWindow ? ` Only the latest ${SIGNAL_READ_CAP} signals were read; earlier days are not known.` : ''}`}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            onMouseLeave={() => setActive(null)}
          >
            {days.map((d, i) => (
              <ChartDay key={d.start} day={d} max={max} active={active === i} onEnter={() => setActive(i)} align={i < 3 ? 'start' : i > CHART_DAYS - 4 ? 'end' : 'center'} />
            ))}
          </div>
          <div className="pd-gi__axis" aria-hidden>
            <span>{days[0] && dayLabel(days[0].start)}</span>
            <span>{days[7] && dayLabel(days[7].start)}</span>
            <span>Today</span>
          </div>
          {partialWindow && <p className="pd-gi__note">From the latest {SIGNAL_READ_CAP} signals; days before them are not known and are left blank.</p>}
        </>
      )}
    </div>
  );
}

function ChartDay({ day, max, active, onEnter, align }: { day: SignalDay; max: number; active: boolean; onEnter: () => void; align: 'start' | 'center' | 'end' }) {
  const h = day.coverage === 'none' ? 0 : (day.count / max) * 100;
  const vh = day.count ? (day.verified / day.count) * h : 0;
  const date = dayLabel(day.start, { weekday: 'short', month: 'short', day: 'numeric' });
  const text = day.coverage === 'none'
    ? 'Not known — before the signals read'
    : `${day.count}${day.coverage === 'partial' ? '+' : ''} signal${day.count === 1 ? '' : 's'}${day.count ? ` · ${day.verified} verified` : ''}`;
  return (
    <span className="pd-gi__day" data-coverage={day.coverage} data-active={active || undefined} onMouseEnter={onEnter}>
      {/* A day with no recorded signals gets no bar — only the baseline tick. An unknown day gets nothing. */}
      {day.coverage !== 'none' && day.count > 0 && (
        <span className="pd-gi__col-bar" style={{ height: `${h}%` }}>
          <span className="pd-gi__col-bar-v" style={{ height: `${h ? (vh / h) * 100 : 0}%` }} />
        </span>
      )}
      {day.coverage !== 'none' && day.count === 0 && <span className="pd-gi__tick" />}
      {active && (
        <span className="pd-gi__tip" data-align={align} role="tooltip">
          <b>{date}</b>
          <span>{text}</span>
        </span>
      )}
    </span>
  );
}

/* ── Workflow outcomes ──────────────────────────────────────────────────── */

function WorkflowOutcomes({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const w = data.workflows;
  const approvals = data.approvals.length;
  const items: { label: string; n: number; tone: string; route: string }[] = [];
  if (w.sample > 0) {
    items.push({ label: 'completed', n: w.completed + w.partial, tone: 'success', route: '/workflows' });
    items.push({ label: 'active', n: w.active, tone: 'info', route: '/workflows' });
    if (w.stalled) items.push({ label: 'stalled', n: w.stalled, tone: 'attention', route: '/workflows' });
    if (w.failed) items.push({ label: 'failed', n: w.failed, tone: 'danger', route: '/workflows' });
    if (w.refused) items.push({ label: 'blocked', n: w.refused, tone: 'neutral', route: '/workflows' });
  }
  if (approvals) items.push({ label: `awaiting approval`, n: approvals, tone: 'attention', route: '/awaiting-you' });

  return (
    <div className="pd-gi__block" data-block="workflows">
      <BlockHead title="Workflow outcomes" aside={w.sample > 1 ? `Last ${Math.min(w.sample, PLAN_READ_CAP)} workflows` : w.sample === 1 ? 'Your one workflow' : undefined} />
      {data.plansLoading ? (
        <span className="pd-skel" style={{ width: '70%', height: 12 }} aria-label="Loading workflows" />
      ) : data.plansError && items.length === 0 ? (
        <p className="pd-gi__note" role="alert">Workflows did not load. Reload the page to try again.</p>
      ) : items.length === 0 ? (
        <p className="pd-gi__note">No workflows yet. Plans you approve appear here as they run and finish.</p>
      ) : (
        <ul className="pd-gi__outcomes">
          {items.map((it) => (
            <li key={it.label}>
              <button type="button" className="pd-gi__outcome" data-tone={it.tone} onClick={() => navigate(it.route)} aria-label={`${it.n} ${it.label}. Open`}>
                <i aria-hidden /><b className="pd-num">{it.n}</b> {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── Recent activity timeline ───────────────────────────────────────────── */

function ActivityTimeline({ items, state, live, onRetry, now }: {
  items: ActivityItem[]; state: 'loading' | 'ready' | 'error'; live: string; onRetry: () => void; now: number;
}) {
  const navigate = useNavigate();
  const shown = items.slice(0, TIMELINE_LIMIT);
  return (
    <div className="pd-gi__block pd-gi__timeline-block" data-block="activity">
      <BlockHead
        title="Recent activity"
        aside={
          <span className="inline-flex items-center gap-3">
            {state === 'ready' && live === 'live' && <span className="pd-gi__live" title="Updates arrive as your team works"><i aria-hidden />Live</span>}
            {state === 'ready' && live === 'offline' && <span className="pd-gi__live" data-tone="attention" title="Live updates paused — refreshing every minute"><i aria-hidden />Reconnecting</span>}
            <button type="button" className="pd-link" onClick={() => navigate('/workflows')}>All workflows <ArrowUpRight size={12} aria-hidden /></button>
          </span>
        }
      />
      {state === 'loading' ? (
        <div className="space-y-4" aria-label="Loading activity">{[70, 52, 64, 48].map((w, i) => <span key={i} className="pd-skel" style={{ width: `${w}%` }} />)}</div>
      ) : state === 'error' ? (
        <p className="pd-gi__note">Activity couldn't load right now. <button type="button" className="pd-link inline" onClick={onRetry}>Try again</button></p>
      ) : shown.length === 0 ? (
        <p className="pd-gi__note">No activity yet. When a specialist plans a workflow, records a signal or prepares a draft, it appears here.</p>
      ) : (
        <ol className="pd-gi__timeline">
          {shown.map((item) => {
            const st = activityState(item.kind);
            const body = (
              <>
                <span className="pd-gi__node"><AgentPortrait agentId={item.agent} size={24} decorative interactive={false} /></span>
                <span className="pd-gi__event">
                  <span className="pd-gi__event-top">
                    <span className="pd-gi__event-title" title={item.action}>{item.action}</span>
                    <time className="pd-gi__event-time" dateTime={item.at}>{formatAgo(item.at, now)}</time>
                  </span>
                  {(item.detail || item.outcome) && (
                    <span className="pd-gi__event-detail" title={[item.detail, item.outcome].filter(Boolean).join(' · ')}>{[item.detail, item.outcome].filter(Boolean).join(' · ')}</span>
                  )}
                  <span className="pd-gi__event-state" data-tone={st ? WORKFLOW_STATE_TONE[st] : TONE_FROM_ACTIVITY[item.tone]}>
                    <i aria-hidden />{st ? WORKFLOW_STATE_LABEL[st] : 'Recorded'}
                  </span>
                </span>
              </>
            );
            return (
              <li key={item.key} className="pd-gi__item">
                {item.route
                  ? <button type="button" className="pd-gi__row" onClick={() => navigate(item.route!)} aria-label={`${agentName(item.agent)}: ${item.action}. Open`}>{body}</button>
                  : <div className="pd-gi__row">{body}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
