import { useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { signalDays, type SignalDay } from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import { PLAN_READ_CAP, SIGNAL_READ_CAP } from './usePremiumDashboardData';

const CHART_DAYS = 14;

/**
 * PERFORMANCE: counts of stored records, from the reads the Lead Library, Signals and Workflows make. Each
 * figure says what it counts. The lead stages are current states that can overlap, so they are never drawn or
 * described as a funnel. A source that could not be read says so; it is never a zero.
 */
export default function PerformanceTab({ data, waiting, open, onAskOrion }: { data: PremiumDashboardData; waiting: number | null; open: boolean; onAskOrion: () => void }) {
  const { funnel: f, signals: s } = data;
  const leads = data.leads.isLoading;
  const plus = s?.capped ? '+' : '';
  const figures: { label: string; value: string | null; about: string; loading: boolean }[] = [
    { label: 'Discovered accounts', value: f && String(f.discovered), about: 'in the Lead Library now', loading: leads },
    { label: 'Qualified accounts', value: f && String(f.qualified), about: 'passed qualification', loading: leads },
    { label: 'Verified buyers', value: f && String(f.buyerReady), about: 'among qualified accounts', loading: leads },
    { label: 'Market signals', value: s && `${s.total}${plus}`, about: s ? `recorded to date, ${s.verified}${plus} verified` : 'recorded to date', loading: data.signalFeed.loading },
  ];
  return (
    <>
      <dl className="bi-figures">
        {figures.map((x) => (
          <div key={x.label}><dt>{x.label}</dt><dd>{x.loading ? <i className="bi-skelbar" aria-label="Loading" /> : x.value ?? <span className="bi-unread">Could not be read</span>}</dd><dd className="bi-quiet">{x.about}</dd></div>
        ))}
      </dl>
      {open && (
        <div className="bi-detail">
          <div className="bi-cols">
            <LeadStates data={data} />
            <SignalChart data={data} />
          </div>
          <WorkflowOutcomes data={data} waiting={waiting} />
          <footer className="bi-foot"><span>Opens Workforce Chat with a prepared question. Nothing is sent until you press Send.</span><button type="button" className="bi-link" onClick={onAskOrion} disabled={!data.workspaceId}>Ask Orion about these numbers<ArrowRight aria-hidden /></button></footer>
        </div>
      )}
    </>
  );
}

function Head({ title, link, onOpen }: { title: string; link?: string; onOpen?: () => void }) {
  return <h3>{title}{link && <button type="button" className="bi-link" onClick={onOpen}>{link}<ArrowRight aria-hidden /></button>}</h3>;
}

function LeadStates({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const { funnel, leads } = data;
  const total = funnel?.discovered ?? 0;
  const rows = funnel ? ([['Qualified', funnel.qualified], ['Buyer verified', funnel.buyerReady], ['Draft ready', funnel.draftReady], ['Contacted', funnel.contacted]] as const) : [];
  return (
    <section className="bi-block" data-block="leads">
      <Head title="Lead qualification" link="Lead Library" onOpen={() => navigate('/leads')} />
      {leads.isLoading ? <div className="bi-skel" aria-label="Loading lead qualification"><i style={{ width: '80%' }} /><i style={{ width: '60%' }} /></div>
        : leads.isError || !funnel ? <p className="bi-quiet">The Lead Library could not be read, so no counts are shown.</p>
          : total === 0 ? <p className="bi-quiet">No accounts in the Lead Library yet.</p>
            : (
              <>
                <ul className="bi-bars">
                  {rows.map(([label, n]) => <li key={label}><span>{label}</span><i aria-hidden><i style={{ width: `${(n / total) * 100}%` }} /></i><b>{n}<small> of {total}</small></b></li>)}
                </ul>
                <p className="bi-quiet">Where accounts stand now. One account can count in more than one line, so this is not a funnel.</p>
              </>
            )}
    </section>
  );
}

/* ── Market signals ─────────────────────────────────────────────────────── */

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
    <div className="bi-block" data-block="signals">
      <Head title={`Market signals, last ${CHART_DAYS} days`} link="Signals" onOpen={() => navigate('/signals')} />
      {data.signalFeed.loading ? (
        <span className="pd-skel block" style={{ width: '100%', height: 84 }} aria-label="Loading signals" />
      ) : !signals ? (
        <p className="bi-quiet">Signals could not be read right now, so no chart is drawn.</p>
      ) : signals.total === 0 ? (
        // Nothing recorded ever: a sentence, not an empty chart.
        <p className="bi-quiet">Lisa has not recorded any market signals yet.</p>
      ) : inWindow === 0 && !partialWindow ? (
        <p className="bi-quiet">No signals recorded in the last {CHART_DAYS} days · {signals.total}{signals.capped ? '+' : ''} recorded before that.</p>
      ) : (
        <>
          <div className="pd-gi__stat">
            <span className="pd-gi__stat-n pd-num">{inWindow}{partialWindow ? '+' : ''}</span>
            <span className="bi-quiet">
              recorded in {CHART_DAYS} days
              {anyVerifiedData && <> · <span className="pd-gi__key pd-gi__key--verified" aria-hidden />{verifiedInWindow} verified</>}
              {' · '}{signals.total}{signals.capped ? '+' : ''} recorded in all
            </span>
          </div>
          <div
            className="pd-gi__chart"
            role="img"
            tabIndex={0}
            aria-label={`Market signals per day, last ${CHART_DAYS} days. ${summary || 'No signals on the days covered.'}${partialWindow ? ` Only the latest ${SIGNAL_READ_CAP} signals were read; earlier days are not known.` : ''}`}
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
          {partialWindow && <p className="bi-quiet">From the latest {SIGNAL_READ_CAP} signals; days before them are not known and are left blank.</p>}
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

function WorkflowOutcomes({ data, waiting }: { data: PremiumDashboardData; waiting: number | null }) {
  const navigate = useNavigate();
  const w = data.workflows;
  // Each workflow is in exactly one of these. Approvals are requests, not workflows, so they are named apart.
  const items: [string, number, string?][] = [
    ['completed', w.completed], ['partly completed', w.partial], ['running', w.running], ['planned', w.planned], ['waiting for approval', w.awaiting], ['stalled', w.stalled, 'attention'], ['blocked', w.refused], ['failed', w.failed, 'danger'],
  ];
  const shown = items.filter(([, n]) => n > 0);
  return (
    <section className="bi-block bi-outcomes" data-block="workflows">
      <Head title={w.sample > 1 ? `Workflow outcomes, latest ${Math.min(w.sample, PLAN_READ_CAP)}` : 'Workflow outcomes'} link="Workflows" onOpen={() => navigate('/workflows')} />
      {data.plansLoading ? <div className="bi-skel" aria-label="Loading workflows"><i style={{ width: '50%' }} /></div>
        : data.plansError ? <p className="bi-quiet">Workflows could not be read, so no outcomes are shown.</p>
          : !shown.length ? <p className="bi-quiet">No workflows yet.</p>
            : <ul>{shown.map(([label, n, tone]) => <li key={label} data-tone={tone}><b>{n}</b> {label}</li>)}</ul>}
      {!!waiting && <button type="button" className="bi-link" onClick={() => navigate('/awaiting-you')}>{waiting} {waiting === 1 ? 'approval request' : 'approval requests'} waiting<ArrowRight aria-hidden /></button>}
    </section>
  );
}
