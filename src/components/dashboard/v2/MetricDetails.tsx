import { useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { signalHeadline } from '@/lib/signalDossier';
import { signalView } from '@/lib/signalCardView';
import { shortDate } from '@/lib/dashboard/priorities';
import { safeSourceUrl } from '@/lib/orion/executiveBrief';
import { signalDays, type SignalDay } from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import { PLAN_READ_CAP, SIGNAL_READ_CAP } from './usePremiumDashboardData';

const CHART_DAYS = 14;

/** What is behind each figure: the stored records themselves, from the reads the Lead Library, Signals and Workflows make. */

/** Signals by day, then the newest ones with their sources. */
export function SignalsDetail({ data }: { data: PremiumDashboardData }) {
  const latest = [...data.signalItems].sort((a, b) => ((a.created_at ?? '') < (b.created_at ?? '') ? 1 : -1)).slice(0, 5);
  return (
    <div className="bi-cols">
      <SignalChart data={data} />
      <section className="bi-block">
        <Head title="Latest recorded" />
        {data.signalFeed.loading ? <div className="bi-skel" aria-label="Loading signals"><i style={{ width: '80%' }} /><i style={{ width: '64%' }} /></div>
          : !data.signals ? <p className="bi-quiet">Signals could not be read, so none are listed.</p>
            : !latest.length ? <p className="bi-quiet">Nothing recorded yet. A scan runs only when you approve or start one.</p>
              : (
                <ul className="bi-records">
                  {latest.map((s) => {
                    const v = signalView(s), h = signalHeadline(s, v);
                    return (
                      <li key={s.id}>
                        <b>{v.company && !h.text.includes(v.company) ? `${v.company}: ${h.text}` : h.text}</b>
                        <p><span data-tone={s.show_by_default ? 'positive' : undefined}>{s.show_by_default ? 'Verified' : 'Not verified'}</span>{shortDate(s.created_at) && <span>Recorded {shortDate(s.created_at)}</span>}{safeSourceUrl(s.source_url) && <a href={safeSourceUrl(s.source_url)!} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Source for ${h.text}, opens in a new tab`}>Source<ExternalLink aria-hidden /></a>}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
      </section>
    </div>
  );
}

/** Company fit on one side, contact on the other: a qualified company is not a reachable one. */
export function AccountsDetail({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const { funnel: f, leads } = data;
  if (leads.isLoading) return <div className="bi-skel" role="status" aria-label="Loading accounts"><i style={{ width: '60%' }} /><i style={{ width: '48%' }} /></div>;
  if (leads.isError || !f) return <p className="bi-quiet">The Lead Library could not be read, so no counts are shown.</p>;
  if (!f.discovered) return <p className="bi-quiet">No accounts in the Lead Library yet.</p>;
  const fit = (data.accounts ?? []).filter((a) => a.qualified);
  const bar = (label: string, n: number, of: number) => <li key={label}><span>{label}</span><i aria-hidden><i style={{ width: `${of ? (n / of) * 100 : 0}%` }} /></i><b>{n}<small> of {of}</small></b></li>;
  return (
    <div className="bi-cols">
      <div>
        <section className="bi-block"><Head title="Company fit" /><ul className="bi-bars">{bar('Qualified', f.qualified, f.discovered)}</ul></section>
        <section className="bi-block"><Head title="Contact and outreach" /><ul className="bi-bars">{bar('Buyer verified', f.buyerReady, f.qualified)}{bar('Draft ready', f.draftReady, f.qualified)}{bar('Contacted', f.contacted, f.qualified)}</ul>
          <p className="bi-quiet">Among qualified accounts, as they stand now. These are separate facts, not steps of a funnel.</p></section>
      </div>
      <section className="bi-block">
        <Head title="Qualified accounts" />
        {!fit.length ? <p className="bi-quiet">None of the {f.discovered} accounts has passed qualification yet.</p> : (
          <ul className="bi-records">
            {fit.slice(0, 5).map((a) => (
              <li key={a.id}><button type="button" onClick={() => navigate(`/leads?lead=${encodeURIComponent(a.id)}`)}><b>{a.name}</b><ArrowRight aria-hidden /></button><p>{a.detail && <span>{a.detail}</span>}<span data-tone={a.buyerVerified ? 'positive' : undefined}>{a.buyerVerified ? 'Buyer verified' : 'No verified buyer'}</span></p></li>
            ))}
            {fit.length > 5 && <li className="bi-quiet">and {fit.length - 5} more in the Lead Library</li>}
          </ul>
        )}
      </section>
    </div>
  );
}

function Head({ title }: { title: string }) {
  return <h3>{title}</h3>;
}

/* ── Signals by day ── */
const dayLabel = (start: number, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Date(start).toLocaleDateString([], opts);

function SignalChart({ data }: { data: PremiumDashboardData }) {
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
      <Head title={`Market signals, last ${CHART_DAYS} days`} />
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

export function WorkflowOutcomes({ data }: { data: PremiumDashboardData }) {
  const w = data.workflows;
  // Each workflow is in exactly one of these. Approvals are requests, not workflows, so they are named apart.
  const items: [string, number, string?][] = [
    ['completed', w.completed], ['partly completed', w.partial], ['running', w.running], ['planned', w.planned], ['waiting for approval', w.awaiting], ['stalled', w.stalled, 'attention'], ['blocked', w.refused], ['failed', w.failed, 'danger'],
  ];
  const shown = items.filter(([, n]) => n > 0);
  return (
    <section className="bi-block bi-outcomes" data-block="workflows">
      <Head title={w.sample > 1 ? `Workflow outcomes, latest ${Math.min(w.sample, PLAN_READ_CAP)}` : 'Workflow outcomes'} />
      {data.plansLoading ? <div className="bi-skel" aria-label="Loading workflows"><i style={{ width: '50%' }} /></div>
        : data.plansError ? <p className="bi-quiet">Workflows could not be read, so no outcomes are shown.</p>
          : !shown.length ? <p className="bi-quiet">No workflows yet.</p>
            : <ul>{shown.map(([label, n, tone]) => <li key={label} data-tone={tone}><b>{n}</b> {label}</li>)}</ul>}
    </section>
  );
}
