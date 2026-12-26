// Signal feed: LISA's brief, one toolbar, then the recorded signals. The filters are the page's own
// state with unchanged meanings (lib/signalCardView.ts); this only lays them out. Dates are the
// recorded event and detection dates — the brief never implies that an older event happened today.

import AgentPortrait from '@/components/agents/AgentPortrait';
import { useMemo, useState } from 'react';
import { Check, ChevronDown, Radar, Search, SlidersHorizontal } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { FeedSignal } from '@/lib/signalFeedModel';
import type { RadarBrief } from '@/lib/radarBrief';
import type { ReviewFilter, SignalCategoryFilter } from '@/lib/signalCardView';
import { signalView } from '@/lib/signalCardView';
import { signalHeadline } from '@/lib/signalDossier';
import { completeBrainQuotes } from '@/lib/editorialText';
import SignalRow, { type CardReview } from './SignalRow';
import { fmtDate } from './radarView';

export type PrimaryTab = 'today' | 'hiring' | 'competitors' | 'other';

const PRIMARY: { id: PrimaryTab; label: string }[] = [
  // 'today' keeps its id and meaning (every recorded signal); it is labelled "All" so an older event
  // is never presented as today's.
  { id: 'today', label: 'All' }, { id: 'hiring', label: 'Hiring' }, { id: 'competitors', label: 'Competitors' }, { id: 'other', label: 'Other' },
];
const CATEGORY_OPTIONS: { id: SignalCategoryFilter; label: string }[] = [
  { id: 'all', label: 'All categories' }, { id: 'hiring', label: 'Hiring' }, { id: 'expansion', label: 'Expansion' }, { id: 'funding', label: 'Funding' },
  { id: 'launch', label: 'Product launches' }, { id: 'competitor', label: 'Competitor moves' }, { id: 'linkedin', label: 'LinkedIn activity' },
  { id: 'comments', label: 'Comments' }, { id: 'workflows', label: 'Workflow trends' }, { id: 'people', label: 'Decision-makers' },
];
const REVIEW_OPTIONS: { id: ReviewFilter; label: string }[] = [
  { id: 'all', label: 'All (hide ignored)' }, { id: 'unreviewed', label: 'Not reviewed' }, { id: 'reviewed', label: 'Reviewed' }, { id: 'saved', label: 'Saved' }, { id: 'ignored', label: 'Ignored' },
];

interface Props {
  agentName: string; agentAvatar: string;
  signals: FeedSignal[]; filtered: FeedSignal[]; loading: boolean; error: string | null;
  brief: RadarBrief; activeMonitoring: number | null; fixtureCount: number;
  tab: PrimaryTab; onTab: (t: PrimaryTab) => void;
  query: string; onQuery: (q: string) => void;
  category: SignalCategoryFilter; onCategory: (c: SignalCategoryFilter) => void;
  review: ReviewFilter; onReview: (r: ReviewFilter) => void;
  showUnverified: boolean; onShowUnverified: (v: boolean) => void;
  onReset: () => void;
  reviewStatusOf: (id: string) => string | null;
  onSetReview: (id: string, s: CardReview) => Promise<void>;
  selectedId: string | null; onOpen: (id: string) => void;
  scanning: boolean; onRunScan: () => void;
  situations?: React.ReactNode;
  /** The Company Brain's own texts, to show a goal LISA quoted cut short in its full wording. */
  savedBrain?: readonly string[];
  /** The inbox beside an open report: same signals, filters and state, one narrow column. */
  compact?: boolean;
}

function Menu<T extends string>({ label, value, options, onChange, active }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; active: boolean }) {
  const current = options.find((o) => o.id === value)?.label ?? label;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="rd-chipbtn" data-active={active || undefined} aria-label={`${label}: ${current}`}>
          <span className="rd-muted">{label}</span>{active ? <span>{current}</span> : null}<ChevronDown />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="rd w-auto border-0 bg-transparent p-0 shadow-none">
        <div className="rd-menu" role="menu" aria-label={label}>
          {options.map((o) => (
            <button key={o.id} role="menuitemradio" aria-checked={o.id === value} onClick={() => onChange(o.id)}>
              {o.label}{o.id === value && <Check className="h-3.5 w-3.5" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function SignalFeedView(p: Props) {
  const real = useMemo(() => p.signals.filter((s) => !signalView(s).isFixture), [p.signals]);
  const unverified = real.filter((s) => !s.show_by_default).length;
  const latest = useMemo(() => {
    let event: string | null = null, detected: string | null = null;
    for (const s of real) {
      const v = signalView(s);
      if (v.eventDate && (!event || v.eventDate > event)) event = v.eventDate;
      if (v.detectedAt && (!detected || v.detectedAt > detected)) detected = v.detectedAt;
    }
    return { event, detected };
  }, [real]);
  const top = useMemo(() => {
    if (!p.brief.topAction) return null;
    const s = real.find((x) => x.title === p.brief.topAction!.title || signalView(x).title === p.brief.topAction!.title);
    if (!s) return null;
    const v = signalView(s);
    return { ...v, headline: signalHeadline(s, v).short };
  }, [real, p.brief.topAction]);
  const monitoringLine = p.activeMonitoring && p.activeMonitoring > 0
    ? `${p.agentName} is monitoring ${p.activeMonitoring} active ${p.activeMonitoring === 1 ? 'plan' : 'plans'}.`
    : 'Monitoring is not active — results appear when an approved plan is run once, or a recurring plan is activated.';
  const filtersActive = p.tab !== 'today' || p.category !== 'all' || p.review !== 'all' || p.showUnverified || p.query.trim() !== '';

  const activeCount = [p.tab !== 'today', p.category !== 'all', p.review !== 'all', p.showUnverified].filter(Boolean).length;
  const [showFilters, setShowFilters] = useState(activeCount > 0);

  // Lisa's brief — editorial, from recorded signals only
  const brief = (
      <section className="rd-surface rd-brief rd-section" aria-label={`${p.agentName}'s brief`} data-testid="lisa-brief">
        <div>
          <p className="rd-brief__by"><AgentPortrait agentId="lisa" name={p.agentName} size={22} decorative interactive={false} />{p.agentName}’s brief{p.loading || (p.error && real.length === 0) ? '' : ` · from ${real.length} recorded ${real.length === 1 ? 'signal' : 'signals'}`}</p>
          {p.loading ? (<>
            <h2 className="rd-brief__lead">Reading recorded signals…</h2>
            <p className="rd-brief__body">{p.agentName}’s brief appears once the feed has loaded.</p>
          </>) : p.error && real.length === 0 ? (<>
            <h2 className="rd-brief__lead">Signals could not be loaded</h2>
            <p className="rd-brief__body">This is a loading problem, not an empty radar. Recorded signals are unchanged.</p>
          </>) : p.brief.isEmpty ? (<>
            <h2 className="rd-brief__lead">No verified signals recorded yet</h2>
            <p className="rd-brief__body">{p.agentName} has no verified signals recorded for your ICP yet. Run a radar scan, or ask {p.agentName} which signals to watch.</p>
          </>) : (<>
            <h2 className="rd-brief__lead">
              {p.brief.strongestType
                ? `${p.brief.strongestType.count} ${p.brief.strongestType.label.toLowerCase()} ${p.brief.strongestType.count === 1 ? 'signal leads' : 'signals lead'} your recorded feed`
                : `${p.brief.usefulCount} verified ${p.brief.usefulCount === 1 ? 'signal' : 'signals'} recorded`}
            </h2>
            {p.brief.topAction && (
              <p className="rd-brief__body">
                <span className="text-[var(--ag-fg-3)]">Highest-scored: </span><span className="text-[var(--ag-fg)]">{p.brief.topAction.company ?? top?.company ?? 'Top opportunity'}</span>
                {top ? <> — {top.headline}{top.eventDate ? ` (event ${fmtDate(top.eventDate)})` : ''}.</> : '.'}{' '}
                {completeBrainQuotes(top?.recommendedAction ?? p.brief.topAction.action ?? '', p.savedBrain ?? [])}
              </p>
            )}
          </>)}
        </div>
        {!p.loading && <ul className="rd-brief__facts">
          {!(p.error && real.length === 0) && <li><span className="rd-dot rd-dot--pos" /><span><b className="font-medium text-[var(--ag-fg)]">{p.brief.usefulCount}</b> verified{unverified > 0 ? <> · {unverified} unverified {p.showUnverified ? 'shown' : 'hidden'}</> : null}</span></li>}
          {(latest.event || latest.detected) && <li><span className="rd-dot" /><span>Latest event {fmtDate(latest.event) ?? 'date unknown'} · last detected {fmtDate(latest.detected) ?? '—'}</span></li>}
          <li data-testid="monitoring-status"><span className={`rd-dot${p.activeMonitoring ? ' rd-dot--pos' : ''}`} /><span>{monitoringLine}</span></li>
          {p.fixtureCount > 0 && <li data-testid="brief-fixture-note"><span className="rd-dot" /><span>{p.fixtureCount} test fixture{p.fixtureCount === 1 ? ' is' : 's are'} listed — synthetic data, not market evidence, so not part of this brief.</span></li>}
          {p.brief.missingSources.length > 0 && <li><span className="rd-dot rd-dot--attn" /><span className="text-[rgb(226_190_128)]">Missing sources: {p.brief.missingSources.join(', ')}</span></li>}
        </ul>}
      </section>
  );

  return (
    <div data-testid="signal-feed" data-compact={p.compact || undefined}>
      {!p.compact && brief}

      {/* One toolbar */}
      <div className="rd-toolbar" role="search">
        <label className="rd-search">
          <Search />
          <span className="sr-only">Search signals</span>
          <input className="rd-input" value={p.query} onChange={(e) => p.onQuery(e.target.value)} placeholder="Search companies, events, sources…" aria-label="Search signals" />
        </label>
        {p.compact && (
          <button type="button" className="rd-chipbtn" aria-expanded={showFilters} data-active={activeCount > 0 || undefined} onClick={() => setShowFilters((x) => !x)}>
            <SlidersHorizontal aria-hidden />Filters{activeCount > 0 ? ` (${activeCount})` : ''}
          </button>
        )}
        {(!p.compact || showFilters) && <>
        <div className="rd-seg" role="group" aria-label="Signal type">
          {PRIMARY.map((t) => <button key={t.id} type="button" aria-pressed={p.tab === t.id} onClick={() => p.onTab(t.id)}>{t.label}</button>)}
        </div>
        <Menu label="Category" value={p.category} options={CATEGORY_OPTIONS} onChange={p.onCategory} active={p.category !== 'all'} />
        <Menu label="Review" value={p.review} options={REVIEW_OPTIONS} onChange={p.onReview} active={p.review !== 'all'} />
        <button type="button" className="rd-chipbtn" aria-pressed={p.showUnverified} data-active={p.showUnverified || undefined} onClick={() => p.onShowUnverified(!p.showUnverified)}>
          {p.showUnverified ? <Check /> : null}Include unverified
        </button>
        </>}
        {filtersActive && <button type="button" className="rd-reset" onClick={p.onReset}>Reset</button>}
      </div>

      {p.compact ? (
        <details className="rd-digest"><summary>{p.agentName}’s brief</summary>{brief}{p.situations}</details>
      ) : p.situations}

      <div className="rd-results" aria-live="polite">
        <span>{p.loading ? 'Loading signals…' : p.error && p.signals.length === 0 ? 'Feed unavailable' : `${p.filtered.length} ${p.filtered.length === 1 ? 'signal' : 'signals'}${filtersActive ? ' match these filters' : ''}`}</span>
      </div>

      {p.error && <div className="rd-notice rd-notice--neg mb-3" role="alert">{p.error} Nothing was changed. Try reloading the page.</div>}

      {p.loading ? (
        <div className="grid gap-2" aria-hidden>{[0, 1, 2].map((i) => <div key={i} className="rd-skel" />)}</div>
      ) : p.error && p.signals.length === 0 ? null : p.filtered.length === 0 ? (
        <div className="rd-surface rd-empty">
          {p.signals.length === 0 ? (<>
            <h3>No signals recorded yet</h3>
            <p>No verified signals yet — run a scan to populate the radar, or approve a monitoring plan and run it once.</p>
            <button className="ag-btn ag-btn-secondary inline-flex h-9 items-center gap-1.5 px-3.5 text-[13px]" onClick={p.onRunScan} disabled={p.scanning}><Radar className="h-4 w-4" />{p.scanning ? 'Scanning…' : 'Run radar scan'}</button>
          </>) : (<>
            <h3>No signals match these filters</h3>
            <p>{unverified > 0 && !p.showUnverified ? `${unverified} unverified ${unverified === 1 ? 'signal is' : 'signals are'} hidden. ` : ''}Try another type or category, or reset the filters.</p>
            <button className="ag-btn ag-btn-secondary h-9 px-3.5 text-[13px]" onClick={p.onReset}>Reset filters</button>
          </>)}
        </div>
      ) : (
        <ul className={p.compact ? 'rd-list' : 'rd-surface rd-list'} aria-label="Recorded signals">
          {p.filtered.map((s) => (
            <li key={s.id}>
              <SignalRow signal={s} compact={p.compact} savedBrain={p.savedBrain} reviewStatus={p.reviewStatusOf(s.id)} selected={p.selectedId === s.id}
                onOpen={() => p.onOpen(s.id)} onReview={(st) => p.onSetReview(s.id, st)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
