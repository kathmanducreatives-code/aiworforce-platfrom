// The five views of Analytics. Every figure is a count of stored records (lib/analytics/analyticsModel.ts) and opens
// the records behind it. Signals and accounts are never added together or divided by one another.
import { useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import AgentMark from '@/components/dashboard/v2/AgentMark';
import RecentActivity from '@/components/dashboard/v2/RecentActivity';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import type { AnalyticsData, Source } from '@/hooks/useAnalytics';
import {
  accountFunnel, agentWork, approvalState, callUsd, creditsUsed, duration, evidenceKey, evidenceQuality, firstOf, fitCounts, FUNNEL_STAGES, inPeriod, joinSeries, latestRecord, periodCount, RANGES,
  series, share, spendByProvider, stageReached, summarizeApprovals, summarizeCalls, tally, taskOutcome, usd, workflowCounts, WORKFLOW_ORDER,
  type AnalyticsAccount, type AnalyticsCall, type AnalyticsScan, type AnalyticsSignal, type Bucket, type FitState, type Period, type RangeId, type Read, type ReviewState, type Series, type TaskOutcome,
} from '@/lib/analytics/analyticsModel';
import { briefState, planState, WORKFLOW_STATE_LABEL, type PlanLike } from '@/lib/dashboard/premiumDashboardModel';
import { normalizeCompanyBrain } from '@/lib/normalizeCompanyBrain';
import { briefHeadline, briefStories } from '@/lib/orion/briefStories';
import { isThinBrief } from '@/lib/orion/executiveBrief';
import { formatAgo } from '@/lib/liveIntelligence';
import { BarList, bucketLabel, Cohort, Key, Split, Strip, TimeChart, type SeriesName } from './charts';
import { AskFigures, beforeNote, KpiStrip, Lead, Panel, shownCount, type Kpi } from './Panel';
import type { Drill } from './RecordsSheet';
import { accountRecord, agentName, approvalRecord, day, FIT_LABEL, inBucket, planRecord, REVIEW_LABEL, signalRecord, STAGE_LABEL, taskRecord, WORKFLOW_TONE } from './records';

export interface ViewProps { data: AnalyticsData; period: Period; workspaceId: string | null; onDrill: (d: Drill) => void; agent: string; onAgent: (a: string) => void; onRange: (r: RangeId) => void }

const atOf = (r: { at: string | null }) => r.at;
const bySeries = (s: Series, names: SeriesName[], format: (n: number) => string = String) => () => ({
  head: [s.unit === 'day' ? 'Day' : s.unit === 'week' ? 'Week' : 'Month', ...names.map((n) => n.label)],
  rows: s.buckets.map((b) => [bucketLabel(b, s.unit, true), ...b.values.map((v) => (b.coverage === 'none' ? 'Not known' : `${format(v)}${b.coverage === 'partial' ? '+' : ''}`))]),
});
const cutNote = (reads: (Read<unknown> | null)[], what: string) => (reads.some((r) => r?.capped) ? `Counted from the latest ${what}. Time before them is not known and is left blank.` : null);
const count = <T,>(src: Source<Read<T>>, p: Period, at: (r: NoInfer<T>) => string | null | undefined, keep?: (r: NoInfer<T>) => boolean) => (src.data ? periodCount(src.data, p, at, keep) : null);
const viewLink = (view: string, p: Period) => `/analytics?view=${view}${p.id === '30d' ? '' : `&range=${p.id}`}`;
const range = (p: Period) => RANGES.find((r) => r.id === p.id)!;
const periodWord = (p: Period) => (p.id === 'all' ? 'recorded so far' : `in the last ${range(p).label}`);
/** Nothing in this period: when the latest one was, and the shortest period that shows it. `never` when there is none at all. */
function nothingIn<T>(read: Read<T>, p: Period, at: (r: NoInfer<T>) => string | null | undefined, none: string, never: string, onRange: (r: RangeId) => void, keep?: (r: NoInfer<T>) => boolean): ReactNode {
  const last = latestRecord(read, p, at, keep);
  if (!last) return never;
  const wider = RANGES.find((r) => r.id === last.range)!;
  return <><p>{none} {p.id === 'all' ? 'so far' : periodWord(p)}. The latest is from {day(new Date(last.at).toISOString())}.</p>{last.range !== p.id && <button type="button" className="an-inline" onClick={() => onRange(last.range)}>Show {wider.id === 'all' ? 'all time' : `the last ${wider.label}`}</button>}</>;
}

const periodSaid = (p: Period) => (p.id === 'all' ? 'all time' : `the last ${range(p).label}`);

const SIGNAL_NAMES: SeriesName[] = [{ label: 'Verified', tone: 'teal' }, { label: 'Not verified', tone: 'soft' }];
const SIGNAL_HINT = 'Market events Lisa recorded, one per real event, by the day Agentory saw them. A signal is a lead on a market change. It is not a qualified prospect.';
const FUNNEL_HINT = 'One group of accounts: those added in this period. Each step counts only accounts that also passed every step before it, as of today. The outreach order score is not used. Replies, meetings and customers are not recorded in the workspace, so it ends at outreach.';
const NO_SIGNALS = 'Lisa has not recorded any signals yet. A scan runs only when you approve or start one.', NO_ACCOUNTS = 'No accounts in the Lead Library yet. Ask Atlas to find some; the search waits for your approval.';

function useSignals(d: AnalyticsData, p: Period) {
  return useMemo(() => {
    const read = d.signals.data; if (!read) return null;
    const now = read.rows.filter((s) => inPeriod(s.at, p));
    return { read, now, found: periodCount(read, p, atOf), verified: periodCount(read, p, atOf, (s) => s.verified), stacked: series(read, p, atOf, [(s) => s.verified, (s) => !s.verified]) };
  }, [d.signals.data, p]);
}
function useAccounts(d: AnalyticsData, p: Period) {
  return useMemo(() => {
    const read = d.accounts.data; if (!read) return null;
    const now = read.rows.filter((a) => inPeriod(a.at, p));
    return { read, now, found: periodCount(read, p, atOf), qualified: periodCount(read, p, atOf, (a) => a.fit === 'qualified'), fit: fitCounts(now), funnel: accountFunnel(now) };
  }, [d.accounts.data, p]);
}
const drillSignals = (title: string, rows: readonly AnalyticsSignal[], note?: string): Drill => ({ title, note, items: rows.map(signalRecord), all: ['Open Signals', '/signals'] });
const drillAccounts = (title: string, rows: readonly AnalyticsAccount[], note?: string): Drill => ({ title, note, items: rows.map(accountRecord), all: ['Open Lead Library', '/leads'] });

function PipelinePanel({ data, period, onDrill, onRange, lead, link }: Pick<ViewProps, 'data' | 'period' | 'onDrill' | 'onRange'> & { /** Where the page has not already said the figure. */ lead?: boolean; link?: [string, string] }) {
  const navigate = useNavigate();
  const a = useAccounts(data, period);
  const found = a?.funnel.stages[0].n ?? 0, outside = a?.funnel.outside ?? 0;
  return (
    <Panel title="Pipeline" hint={FUNNEL_HINT} span={8} sources={[data.accounts]} what="The Lead Library" link={link}
      empty={a && !found && nothingIn(a.read, period, atOf, 'No accounts were added', NO_ACCOUNTS, onRange)}
      table={() => ({ head: ['Step', 'Accounts', 'Of accounts found', 'Of the step before'], rows: a!.funnel.stages.map((s, i) => [STAGE_LABEL[s.id], s.n, share(s.n, found), i ? share(s.n, a!.funnel.stages[i - 1].n) || '–' : '–']) })}
      foot={outside > 0 && `${outside} more ${outside === 1 ? 'account has' : 'accounts have'} a verified buyer or a message without having passed the steps before it, so ${outside === 1 ? 'it is' : 'they are'} not counted further along.`}>
      {() => <>
        {lead && <div className="an-say"><Lead value={shownCount(a!.qualified)} unit="qualified" note={`of ${shownCount(a!.found)} accounts found`} label="Qualified accounts" onOpen={() => onDrill(drillAccounts('Qualified accounts', a!.now.filter((x) => x.fit === 'qualified')))} /></div>}
        <Cohort label="Accounts at each step" onOpen={(id) => navigate(`/leads?lead=${encodeURIComponent(id)}`)} members={a!.now.map((x) => ({ id: x.id, name: x.name, reached: stageReached(x) + 1 }))} stages={a!.funnel.stages.map((s, i) => ({
          key: s.id, label: STAGE_LABEL[s.id], n: s.n, note: i && s.n ? share(s.n, found) : '',
          onOpen: () => onDrill(drillAccounts(STAGE_LABEL[s.id], a!.now.filter((x) => stageReached(x) >= FUNNEL_STAGES.indexOf(s.id)), `Added ${periodWord(period)}.`)),
        }))} />
      </>}
    </Panel>
  );
}

// ── Overview ─────────────────────────────────────────────────────────────
export function OverviewView({ data, period, onDrill, onRange }: ViewProps) {
  const s = useSignals(data, period), a = useAccounts(data, period), before = range(period).before;
  const done = useMemo(() => count(data.plans, period, (p) => p.created_at, (p) => planState(p, data.now) === 'completed'), [data.plans, period, data.now]);
  const waiting = data.approvals.data?.rows.filter((x) => approvalState(x) === 'waiting') ?? null;
  const oldest = waiting?.map((x) => x.at).filter(Boolean).sort()[0];
  const work: Kpi[] = [
    { label: 'Workflows completed', hint: 'Workflows started in this period that finished in full.', source: data.plans, value: done && shownCount(done), note: done && beforeNote(done, before), onOpen: () => onDrill({ title: 'Completed workflows', items: data.plans.data!.rows.filter((p) => inPeriod(p.created_at, period) && planState(p, data.now) === 'completed').map((p) => planRecord(p, data.now)), all: ['Open Workflows', '/workflows'] }) },
    { label: 'Waiting for you', hint: 'Requests waiting for your decision now, whatever the period.', source: data.approvals, value: waiting && String(waiting.length), tone: waiting?.length ? 'amber' : undefined, note: oldest ? `Oldest from ${formatAgo(oldest, data.now)}` : 'Nothing is waiting', onOpen: () => onDrill({ title: 'Waiting for you', items: waiting!.map(approvalRecord), all: ['Open Awaiting You', '/awaiting-you'] }) },
  ];
  // What Orion is asked about: exactly the figures on this page.
  const figures = [
    { label: 'Signals found', value: s && shownCount(s.found), note: s && beforeNote(s.found, before) }, { label: 'Signals verified', value: s && shownCount(s.verified), note: s && beforeNote(s.verified, before) },
    { label: 'Accounts found', value: a && shownCount(a.found), note: a && beforeNote(a.found, before) }, { label: 'Accounts qualified', value: a && shownCount(a.qualified) }, ...work.map((k) => ({ label: k.label, value: k.value, note: typeof k.note === 'string' ? k.note : null })),
  ];
  return <>
    <Panel title="Market" hint={SIGNAL_HINT} span={8} sources={[data.signals]} what="Signals" link={['Market intelligence', viewLink('market', period)]}
      empty={s && !s.found.n && !s.found.atLeast && nothingIn(s.read, period, atOf, 'No signals were recorded', NO_SIGNALS, onRange)} table={() => bySeries(s!.stacked, SIGNAL_NAMES)()} foot={cutNote([data.signals.data], `${data.signals.data?.rows.length} signals`)}>
      {() => <>
        <div className="an-say">
          <Lead value={shownCount(s!.found)} unit={s!.found.n === 1 ? 'signal found' : 'signals found'} note={beforeNote(s!.found, before)} label="Signals found" onOpen={() => onDrill(drillSignals('Signals found', s!.now))} />
          <Key items={[{ ...SIGNAL_NAMES[0], n: shownCount(s!.verified), onOpen: () => onDrill(drillSignals('Verified signals', s!.now.filter((x) => x.verified))) }, { ...SIGNAL_NAMES[1], n: s!.now.length - s!.verified.n, onOpen: () => onDrill(drillSignals('Signals not verified', s!.now.filter((x) => !x.verified))) }]} />
        </div>
        <TimeChart label="Signals by verification" series={s!.stacked} names={SIGNAL_NAMES} tall height={228} onPick={(b, t) => onDrill(drillSignals(`Signals, ${t}`, s!.now.filter((x) => inBucket(b, x.at))))} />
      </>}
    </Panel>
    <OrionPanel data={data} ask={<AskFigures title="Overview" period={periodSaid(period)} figures={figures} disabled={[data.signals, data.accounts, data.plans, data.approvals].some((x) => x.loading)} />} />
    <PipelinePanel data={data} period={period} onDrill={onDrill} onRange={onRange} lead link={['Sales intelligence', viewLink('sales', period)]} />
    <Panel title="Work" span={4} sources={[]} what="Work" link={['Workforce', viewLink('workforce', period)]}>{() => <KpiStrip stack items={work} label="Work" />}</Panel>
    <BrainPanel />
  </>;
}

/** The stored brief, read only. A new one is asked for on the Overview, where its spending limit is explained. */
function OrionPanel({ data, ask }: { data: AnalyticsData; ask: ReactNode }) {
  const navigate = useNavigate();
  const brief = data.briefs.data?.[0]?.brief ?? null, thin = !!brief && isThinBrief(brief);
  const stories = useMemo(() => (brief && !thin ? briefStories(brief) : []), [brief, thin]);
  const current = briefState(brief?.generated_at, data.now) === 'current';
  return (
    <Panel title="Orion’s reading" span={4} sources={[data.briefs]} what="Orion’s briefs" link={['Open the brief', '/dashboard?open=brief']}
      empty={(!brief || thin) && <div className="an-orion"><AgentPortrait agentId="orion" size={36} decorative interactive={false} /><p>{brief ? 'The latest brief found too little recorded to report on.' : 'No brief yet. Orion writes one when you ask for it on the Overview.'}</p>{ask}</div>}>
      {() => <div className="an-orion">
        <div className="an-orion__by"><AgentPortrait agentId="orion" size={36} decorative interactive={false} /><span data-tone={current ? undefined : 'amber'}>{current ? `Written ${formatAgo(brief!.generated_at, data.now)}` : `Out of date, written ${formatAgo(brief!.generated_at, data.now)}`}</span></div>
        <p className="an-headline">{briefHeadline(brief!, stories).headline}</p>
        <ul className="an-list">{stories.slice(0, 3).map((x) => <li key={x.key}>{x.next ? <button type="button" onClick={() => navigate(x.next!.route)}>{x.company ?? x.headline}<ArrowRight aria-hidden /></button> : <b>{x.company ?? x.headline}</b>}{x.company && <span>{x.headline}</span>}</li>)}</ul>
        {ask}
      </div>}
    </Panel>
  );
}

function BrainPanel() {
  const { data, loading, error, refresh } = useCompanyBrain();
  const b = useMemo(() => (data?.profile ? normalizeCompanyBrain(data.profile as Record<string, unknown>) : null), [data?.profile]);
  const rows: [string, readonly string[]][] = b ? [['Industries', b.target_customer.industries], ['Regions', b.target_customer.geography], ['Buyers', b.buyer_personas], ['Buying signals', b.triggers], ['Competitors', b.competitors]] : [];
  return (
    <Panel title="Who you are looking for" hint="From your Company Brain. Atlas and Lisa work toward this. No numeric targets are stored, so progress toward a goal is not shown." span={12} what="Your Company Brain" link={['Company Brain', '/company-brain']}
      sources={[{ loading: loading && !data, failed: !!error && !data, retry: () => void refresh() }]} empty={!rows.some(([, v]) => v.length) && 'Your Company Brain does not say who you are looking for yet.'}>
      {() => <dl className="an-aims">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd data-none={!v.length || undefined}>{v.length ? <>{v.slice(0, 3).join(', ')}{v.length > 3 && ` and ${v.length - 3} more`}</> : 'Not set'}</dd></div>)}</dl>}
    </Panel>
  );
}

// ── Market intelligence (Lisa) ───────────────────────────────────────────
const REVIEWS: ReviewState[] = ['actioned', 'saved', 'reviewed', 'ignored', 'new'];
export function MarketView({ data, period, onDrill, onRange }: ViewProps) {
  const s = useSignals(data, period), before = range(period).before, note = `Seen ${periodWord(period)}.`;
  const rows = s?.now ?? [];
  const q = s && evidenceQuality(rows), reviews = data.reviews.data;
  const reviewOf = (x: AnalyticsSignal): ReviewState => reviews?.get(x.id) ?? 'new';
  const reviewed = reviews && rows.filter((x) => reviewOf(x) !== 'new').length;
  const types = tally(rows, (x) => x.type, (x) => x.verified), hosts = tally(rows.flatMap((x) => (x.hosts ?? []).map((h) => ({ h, x }))), (r) => r.h, (r) => r.x.verified, 6);
  const none = s && !rows.length && nothingIn(s.read, period, atOf, 'No signals were recorded', NO_SIGNALS, onRange);
  const inTop = (list: typeof types, key: string, k: string) => (key === 'Other' ? !list.some((t) => t.key === k) : k === key);
  return <>
    <KpiStrip period={periodSaid(period)} label="Market intelligence figures" items={[
      { label: 'Signals found', hint: SIGNAL_HINT, source: data.signals, value: s && shownCount(s.found), note: s && beforeNote(s.found, before), onOpen: () => onDrill(drillSignals('Signals found', rows, note)) },
      { label: 'Verified', source: data.signals, value: s && shownCount(s.verified), note: s && (rows.length ? `${share(s.verified.n, rows.length)} of found` : ''), onOpen: () => onDrill(drillSignals('Verified signals', rows.filter((x) => x.verified), note)) },
      { label: 'Not verified', hint: 'Recorded, but without enough evidence yet. They are kept apart from verified signals everywhere.', source: data.signals, value: s && String(rows.length - s.verified.n), note: 'Need more evidence', onOpen: () => onDrill(drillSignals('Signals not verified', rows.filter((x) => !x.verified), note)) },
      { label: 'Several sources', hint: 'Signals backed by two or more different websites.', source: data.signals, value: q && String(q.several), note: q ? `${q.one} with one source` : 'Evidence records could not be read in full', onOpen: () => onDrill(drillSignals('Signals with several sources', rows.filter((x) => evidenceKey(x) === 'several'), note)) },
      { label: 'Reviewed by you', hint: 'Your own reviews. Reviews by others in the workspace are private to them.', source: { loading: data.signals.loading || data.reviews.loading, failed: data.signals.failed || data.reviews.failed }, value: reviewed === null || reviewed === undefined ? null : String(reviewed), note: `of ${rows.length} found`, onOpen: () => onDrill(drillSignals('Reviewed by you', rows.filter((x) => reviewOf(x) !== 'new'), note)) },
    ]} />
    <Panel title="Signals over time" hint={SIGNAL_HINT} span={12} sources={[data.signals]} what="Signals" sub={<Key items={SIGNAL_NAMES} />} empty={none} table={() => bySeries(s!.stacked, SIGNAL_NAMES)()} foot={cutNote([data.signals.data], `${data.signals.data?.rows.length} signals`)}>
      {() => <TimeChart label="Signals by verification" series={s!.stacked} names={SIGNAL_NAMES} height={208} onPick={(b, t) => onDrill(drillSignals(`Signals, ${t}`, rows.filter((x) => inBucket(b, x.at))))} />}
    </Panel>
    <Panel title="What kind of change" span={6} sources={[data.signals]} what="Signals" empty={none} sub={<Key items={SIGNAL_NAMES} />} table={() => ({ head: ['Category', 'Found', 'Verified'], rows: types.map((t) => [t.key, t.n, t.of!]) })}>
      {() => <BarList partLabel="verified" items={types.map((t) => ({ key: t.key, label: t.key, n: t.n, part: t.of, onOpen: () => onDrill(drillSignals(t.key, rows.filter((x) => inTop(types, t.key, x.type)), note)) }))} />}
    </Panel>
    <Panel title="Where the evidence comes from" hint="Websites cited by the signals in this period. A signal with several sources counts once for each." span={6} sources={[data.signals]} what="Signals" empty={none || (!hosts.length && (q === null ? 'The evidence records could not be read in full, so sources are not counted.' : 'No source websites are recorded for these signals.'))} table={() => ({ head: ['Website', 'Signals', 'Verified'], rows: hosts.map((h) => [h.key, h.n, h.of!]) })}
      foot={q === null ? 'The evidence records could not be read in full, so this counts only part of the sources.' : null}>
      {() => <BarList partLabel="verified" items={hosts.map((h) => ({ key: h.key, label: h.key === 'Other' ? 'Other websites' : h.key, n: h.n, part: h.of, onOpen: () => onDrill(drillSignals(h.key === 'Other' ? 'Other websites' : h.key, rows.filter((x) => (x.hosts ?? []).some((k) => inTop(hosts, h.key, k))), note)) }))} />}
    </Panel>
    <Panel title="Evidence quality" hint="How many different websites support each signal." span={6} sources={[data.signals]} what="Signals" empty={none || (!q && 'The evidence records could not be read in full, so sources per signal are not counted.')} table={() => ({ head: ['Evidence', 'Signals'], rows: [['Several sources', q!.several], ['One source', q!.one], ['No source recorded', q!.none]] })}>
      {() => <Split parts={([['several', 'Several sources', 'teal'], ['one', 'One source', 'soft'], ['none', 'No source recorded', 'faint']] as const).map(([key, label, tone]) => ({ key, label, tone, n: q![key], onOpen: () => onDrill(drillSignals(label, rows.filter((x) => evidenceKey(x) === key), note)) }))} />}
    </Panel>
    <Panel title="Your review decisions" hint="What you decided about the signals in this period. Only your own reviews are visible to you." span={6} sources={[data.signals, data.reviews]} what="Your reviews" empty={none} table={() => ({ head: ['Decision', 'Signals'], rows: REVIEWS.map((r) => [REVIEW_LABEL[r], rows.filter((x) => reviewOf(x) === r).length]) })}>
      {() => <BarList items={REVIEWS.map((r) => ({ key: r, label: REVIEW_LABEL[r], tone: r === 'new' ? 'faint' : r === 'ignored' ? 'soft' : 'plain', n: rows.filter((x) => reviewOf(x) === r).length, onOpen: () => onDrill(drillSignals(REVIEW_LABEL[r], rows.filter((x) => reviewOf(x) === r), note)) }))} />}
    </Panel>
  </>;
}

// ── Sales intelligence (Atlas) ───────────────────────────────────────────
const FIT_PARTS: [FitState, 'teal' | 'plain' | 'soft' | 'faint'][] = [['qualified', 'teal'], ['undecided', 'soft'], ['watch', 'plain'], ['rejected', 'faint']];
export function SalesView({ data, period, onDrill, onRange }: ViewProps) {
  const navigate = useNavigate();
  const a = useAccounts(data, period), rows = a?.now ?? [], before = range(period).before, note = `Added ${periodWord(period)}.`;
  const none = a && !rows.length && nothingIn(a.read, period, atOf, 'No accounts were added', NO_ACCOUNTS, onRange);
  const names: SeriesName[] = [{ label: 'Qualified', tone: 'teal' }, { label: 'Not qualified', tone: 'soft' }];
  const added = useMemo(() => a && series(a.read, period, atOf, [(x) => x.fit === 'qualified', (x) => x.fit !== 'qualified']), [a, period]);
  const sources = tally(rows, (x) => x.source ?? 'Source not recorded', (x) => x.fit === 'qualified');
  const by = (f: FitState) => () => onDrill(drillAccounts(FIT_LABEL[f], rows.filter((x) => x.fit === f), note));
  const next = rows.filter((x) => x.fit === 'qualified').sort((x, y) => stageReached(y) - stageReached(x)).slice(0, 5);
  const kpi = (label: string, f: FitState, hint: string, text: ReactNode): Kpi => ({ label, hint, source: data.accounts, value: a && String(a.fit[f]), note: text, onOpen: by(f) });
  return <>
    <KpiStrip period={periodSaid(period)} label="Sales intelligence figures" items={[
      { label: 'Accounts found', source: data.accounts, value: a && shownCount(a.found), note: a && beforeNote(a.found, before), onOpen: () => onDrill(drillAccounts('Accounts found', rows, note)) },
      kpi('Qualified', 'qualified', 'Passed qualification against your rules. The outreach order score is not a measure of fit and is not used.', a && rows.length ? `${share(a.fit.qualified, rows.length)} of found` : ''),
      kpi('Not decided yet', 'undecided', 'Accounts still without a qualification result.', 'Awaiting a result'),
      kpi('Partial match', 'watch', 'Close, but not every requirement is met.', 'Kept to watch'),
      kpi('Rejected', 'rejected', 'Did not pass your rules. Companies rejected during a search, before they reached the Lead Library, are not stored as accounts.', 'Did not fit'),
    ]} />
    <PipelinePanel data={data} period={period} onDrill={onDrill} onRange={onRange} />
    <Panel title="Qualification" span={4} sources={[data.accounts]} what="The Lead Library" empty={none} table={() => ({ head: ['Result', 'Accounts'], rows: FIT_PARTS.map(([f]) => [FIT_LABEL[f], a!.fit[f]]) })} foot={a?.fit.archived ? `${a.fit.archived} archived ${a.fit.archived === 1 ? 'account is' : 'accounts are'} left out.` : null}>
      {() => <Split parts={FIT_PARTS.map(([f, tone]) => ({ key: f, label: FIT_LABEL[f], tone, n: a!.fit[f], onOpen: by(f) }))} />}
    </Panel>
    <Panel title="Accounts added over time" hint="By the day each account entered the Lead Library, split by where it stands today." span={12} sources={[data.accounts]} what="The Lead Library" empty={none} sub={<Key items={names} />} table={() => bySeries(added!, names)()} foot={cutNote([data.accounts.data], `${data.accounts.data?.rows.length} accounts`)}>
      {() => <TimeChart label="Accounts added" series={added!} names={names} height={208} onPick={(b, t) => onDrill(drillAccounts(`Accounts added, ${t}`, rows.filter((x) => inBucket(b, x.at))))} />}
    </Panel>
    <Panel title="How they were found" hint="The strongest recorded reason each account came up." span={6} sources={[data.accounts]} what="The Lead Library" empty={none} sub={<Key items={names} />} table={() => ({ head: ['Source', 'Found', 'Qualified'], rows: sources.map((s) => [s.key, s.n, s.of!]) })}>
      {() => <BarList partLabel="qualified" items={sources.map((s) => ({ key: s.key, label: s.key, n: s.n, part: s.of, onOpen: () => onDrill(drillAccounts(s.key, rows.filter((x) => { const k = x.source ?? 'Source not recorded'; return s.key === 'Other' ? !sources.some((t) => t.key === k) : k === s.key; }), note)) }))} />}
    </Panel>
    <Panel title="Qualified accounts, furthest along first" span={6} sources={[data.accounts]} what="The Lead Library" empty={none || (!next.length && 'None of these accounts has passed qualification yet.')} link={['Lead Library', '/leads']}>
      {() => <ul className="an-list" data-rows>{next.map((x) => <li key={x.id}><button type="button" onClick={() => navigate(`/leads?lead=${encodeURIComponent(x.id)}`)}>{x.name}<ArrowRight aria-hidden /></button><span>{[STAGE_LABEL[FUNNEL_STAGES[stageReached(x)]], x.detail].filter(Boolean).join(' · ')}</span></li>)}</ul>}
    </Panel>
  </>;
}

// ── Workforce performance ────────────────────────────────────────────────
const AGENTS = ['orion', 'atlas', 'lisa', 'lyra'];
const TASK_NAMES: SeriesName[] = [{ label: 'Completed', tone: 'teal' }, { label: 'Partly completed', tone: 'plain' }, { label: 'Failed', tone: 'red' }, { label: 'Everything else', tone: 'faint' }];
const FINISHED: TaskOutcome[] = ['completed', 'partial', 'failed'];
export function WorkforceView({ data, period, workspaceId, onDrill, agent, onAgent, onRange }: ViewProps) {
  const feed = useRecentActivity(workspaceId, 40), before = range(period).before, { now } = data;
  const all = agent === 'all', mine = <T extends { agent: string | null }>(r: T) => all || r.agent === agent;
  const plansById = useMemo(() => new Map((data.plans.data?.rows ?? []).map((p) => [p.id, p.user_instruction])), [data.plans.data]);
  const tasks = useMemo(() => data.tasks.data && { ...data.tasks.data }, [data.tasks.data]);
  const inTasks = (tasks?.rows ?? []).filter((t) => inPeriod(t.at, period)), shown = inTasks.filter(mine);
  const approvals = data.approvals.data?.rows ?? [], decided = approvals.filter((a) => mine(a) && inPeriod(a.at, period)), appr = summarizeApprovals(decided), waiting = approvals.filter((a) => mine(a) && approvalState(a) === 'waiting');
  const work = agentWork(AGENTS, inTasks, approvals, now);
  const c = tasks && periodCount(tasks, period, atOf, mine), of = (o: TaskOutcome) => shown.filter((t) => taskOutcome(t, now) === o);
  const finished = shown.filter((t) => FINISHED.includes(taskOutcome(t, now))).length;
  const overTime = tasks && series(tasks, period, atOf, [(t) => mine(t) && taskOutcome(t, now) === 'completed', (t) => mine(t) && taskOutcome(t, now) === 'partial', (t) => mine(t) && taskOutcome(t, now) === 'failed', (t) => mine(t) && !FINISHED.includes(taskOutcome(t, now))]);
  const drillTasks = (title: string, rows: typeof shown) => onDrill({ title, note: all ? undefined : `${agentName(agent)} only.`, items: rows.map((t) => taskRecord(t, now, plansById.get(t.planId ?? ''))), all: ['Open Workflows', '/workflows'] });
  const plans = (data.plans.data?.rows ?? []).filter((p) => inPeriod(p.created_at, period)), wf = workflowCounts(plans, now);
  const items = feed.items.map((i) => ({ ...i, agent: (lookupPublicAgent(i.agent)?.id ?? i.agent) as typeof i.agent })).filter((i) => (all || i.agent === agent) && inPeriod(i.at, period));
  const none = tasks && !shown.length && nothingIn(tasks, period, atOf, all ? 'No tasks were started' : `${agentName(agent)} started no tasks`, all ? 'No tasks have been recorded yet.' : `No tasks have been recorded for ${agentName(agent)} yet.`, onRange, mine);
  return <>
    <Panel title="By agent" hint="Choose an agent to see only their work in everything below." span={12} sources={[data.tasks, data.approvals]} what="The workforce’s tasks" sub={!all && <button type="button" className="an-link" onClick={() => onAgent('all')}>Show the whole workforce</button>}
      table={() => ({ head: ['Agent', 'Tasks', 'Completed', 'Partly', 'Failed', 'Other', 'Waiting for you'], rows: work.map((w) => [agentName(w.agent), w.tasks, w.outcomes.completed, w.outcomes.partial, w.outcomes.failed, w.tasks - w.outcomes.completed - w.outcomes.partial - w.outcomes.failed, w.waiting]) })}>
      {() => <ul className="an-agents">{work.map((w) => {
        const known = w.agent !== 'unattributed', p = lookupPublicAgent(w.agent), rest = w.tasks - w.outcomes.completed - w.outcomes.partial - w.outcomes.failed;
        const inner = <>
          {known ? <AgentPortrait agentId={w.agent} name={p?.name} size={40} decorative interactive={false} /> : <AgentMark agent={null} />}
          <span className="an-agents__who"><b>{known ? p?.name : 'Not attributed'}</b><span>{known ? p?.title : 'No agent recorded'}</span></span>
          <span className="an-agents__n"><b>{w.tasks}</b><span>{w.tasks === 1 ? 'task' : 'tasks'}</span></span>
          <span className="an-agents__bar">{w.tasks > 0 && <Strip of={Math.max(...work.map((x) => x.tasks))} parts={[{ key: 'c', label: '', n: w.outcomes.completed, tone: 'teal' }, { key: 'p', label: '', n: w.outcomes.partial, tone: 'plain' }, { key: 'f', label: '', n: w.outcomes.failed, tone: 'red' }, { key: 'o', label: '', n: rest, tone: 'faint' }]} />}
            <span>{w.tasks ? [`${w.outcomes.completed} completed`, w.outcomes.partial && `${w.outcomes.partial} partly`, w.outcomes.failed && `${w.outcomes.failed} failed`, rest && `${rest} other`].filter(Boolean).join(', ') : 'No tasks in this period'}</span></span>
          <span className="an-agents__end">{w.waiting > 0 ? <span data-tone="amber">{w.waiting} waiting for you</span> : <span>{w.lastAt ? `Last active ${formatAgo(w.lastAt, now)}` : ''}</span>}</span>
        </>;
        return <li key={w.agent}>{known ? <button type="button" aria-pressed={agent === w.agent} onClick={() => onAgent(agent === w.agent ? 'all' : w.agent)}>{inner}</button> : <div>{inner}</div>}</li>;
      })}</ul>}
    </Panel>
    <KpiStrip period={periodSaid(period)} label="Workforce figures" items={[
      { label: 'Tasks started', hint: 'One step of work by one agent. A workflow usually has several.', source: data.tasks, value: c && shownCount(c), note: c && beforeNote(c, before), onOpen: () => drillTasks('Tasks started', shown) },
      { label: 'Completed', source: data.tasks, value: tasks && String(of('completed').length), note: finished ? `of ${finished} that finished` : 'None finished', onOpen: () => drillTasks('Completed tasks', of('completed')) },
      { label: 'Partly completed', hint: 'Finished, but with less than was asked for.', source: data.tasks, value: tasks && String(of('partial').length), note: finished ? `of ${finished} that finished` : '', onOpen: () => drillTasks('Partly completed tasks', of('partial')) },
      { label: 'Failed', source: data.tasks, value: tasks && String(of('failed').length), note: finished ? `of ${finished} that finished` : '', onOpen: () => drillTasks('Failed tasks', of('failed')) },
      { label: 'Waiting for you', hint: 'Requests waiting for your decision now, whatever the period.', source: data.approvals, value: data.approvals.data && String(waiting.length), tone: waiting.length ? 'amber' : undefined, note: waiting.length ? 'Work is paused' : 'Nothing is waiting', onOpen: () => onDrill({ title: 'Waiting for you', items: waiting.map(approvalRecord), all: ['Open Awaiting You', '/awaiting-you'] }) },
    ]} />
    <Panel title="Task results over time" hint="By the day each task was created. “Everything else” is work in progress, waiting, stopped or skipped." span={8} sources={[data.tasks]} what="Tasks" sub={<Key items={TASK_NAMES} />} empty={none} table={() => bySeries(overTime!, TASK_NAMES)()} foot={cutNote([data.tasks.data], `${data.tasks.data?.rows.length} tasks`)}>
      {() => <TimeChart label="Task results" series={overTime!} names={TASK_NAMES} height={208} onPick={(b, t) => drillTasks(`Tasks, ${t}`, shown.filter((x) => inBucket(b, x.at)))} />}
    </Panel>
    <Panel title="Your decisions" hint="Approval requests made in this period. The time is the middle value, from request to decision." span={4} sources={[data.approvals]} what="Approvals" empty={!decided.length && 'No approvals were requested in this period.'}
      sub={appr.medianHours !== null && `Usually decided in ${duration(appr.medianHours)}`} table={() => ({ head: ['Decision', 'Requests'], rows: [['Approved', appr.approved], ['Rejected', appr.rejected], ['Waiting', appr.waiting], ...(appr.other ? [['Other', appr.other] as [string, number]] : [])] })}>
      {() => <Split parts={([['approved', 'Approved', 'teal'], ['rejected', 'Rejected', 'soft'], ['waiting', 'Waiting', 'amber'], ['other', 'Expired or withdrawn', 'faint']] as const).filter(([k]) => k !== 'other' || appr.other).map(([key, label, tone]) => ({ key, label, tone, n: appr[key], onOpen: () => onDrill({ title: `${label} requests`, items: decided.filter((x) => approvalState(x) === key).map(approvalRecord) }) }))} />}
    </Panel>
    <Panel title="Workflow results" hint="Workflows started in this period, each in one state. They involve several agents, so the agent filter does not change them." span={5} sources={[data.plans]} what="Workflows" empty={!plans.length && 'No workflows were started in this period.'} table={() => ({ head: ['Result', 'Workflows'], rows: WORKFLOW_ORDER.map((s) => [WORKFLOW_STATE_LABEL[s], wf[s]]) })}>
      {() => <BarList items={WORKFLOW_ORDER.filter((s) => wf[s] > 0).map((s) => ({ key: s, label: WORKFLOW_STATE_LABEL[s], n: wf[s], tone: WORKFLOW_TONE[s], onOpen: () => onDrill({ title: `${WORKFLOW_STATE_LABEL[s]} workflows`, items: plans.filter((p: PlanLike) => planState(p, now) === s).map((p) => planRecord(p, now)), all: ['Open Workflows', '/workflows'] }) }))} />}
    </Panel>
    <Panel title="Operational history" hint="The latest recorded events. Workflows holds the full history." span={7} sources={[]} what="Activity" empty={feed.state === 'ready' && !items.length && 'No recent activity for this period.'}>
      {() => <div className="bi an-history"><RecentActivity items={items} state={feed.state} live={feed.live} now={now} onRetry={feed.retry} /></div>}
    </Panel>
  </>;
}

// ── Usage and costs ──────────────────────────────────────────────────────
const scanAt = (s: AnalyticsScan) => s.at;
const PROVIDER_NAME: Record<string, string> = { apify: 'Apify', firecrawl: 'Firecrawl', leadocean: 'LeadOcean', openai: 'OpenAI', gemini: 'Gemini', google: 'Google', anthropic: 'Anthropic', serper: 'Serper' };
const providerName = (id: string) => PROVIDER_NAME[id.toLowerCase()] ?? id.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
export function UsageView({ data, period, onDrill }: ViewProps) {
  const { credits, providerCalls, modelCalls, scans } = data, before = range(period).before;
  const within = <T,>(s: Source<Read<T>>, at: (r: NoInfer<T>) => string | null) => (s.data?.rows ?? []).filter((r) => inPeriod(at(r), period));
  const cr = within(credits, atOf), used = cr.reduce((a, c) => a + creditsUsed(c), 0), prev = count(credits, period, atOf);
  const calls = within(providerCalls, atOf), models = within(modelCalls, atOf), runs = within(scans, scanAt);
  const p = summarizeCalls(calls), m = summarizeCalls(models), rows = spendByProvider(calls);
  const scanUsd = runs.reduce((a, r) => a + (r.providerUsd ?? 0), 0), scanModel = runs.reduce((a, r) => a + (r.modelUsd ?? 0), 0), scanUnpriced = runs.filter((r) => r.providerUsd === null).length, scanVerified = runs.every((r) => r.providerUsd !== null && r.verified !== null) ? runs.reduce((a, r) => a + r.verified!, 0) : null;
  const providerSrc: Kpi['source'] = { loading: providerCalls.loading || scans.loading, failed: providerCalls.failed || scans.failed }, modelSrc: Kpi['source'] = { loading: modelCalls.loading || scans.loading, failed: modelCalls.failed || scans.failed };
  const unpriced = p.unpriced + scanUnpriced, atLeast = [providerCalls, scans].some((s) => s.data?.capped) ? '+' : '';
  const creditNames: SeriesName[] = [{ label: 'Credits used', tone: 'plain' }], usdNames: SeriesName[] = [{ label: 'Data providers', tone: 'plain' }, { label: 'AI models', tone: 'soft' }];
  const creditTime = useMemo(() => credits.data && series(credits.data, period, atOf, [creditsUsed]), [credits.data, period]);
  const spendTime = useMemo(() => {
    const a = providerCalls.data, b = modelCalls.data, s = scans.data; if (!a || !b || !s) return null;
    const first = Math.min(firstOf(a, atOf), firstOf(b, atOf), firstOf(s, scanAt));
    const [pc, mc, sp, sm] = [series(a, period, atOf, [(c) => callUsd(c) ?? 0], first), series(b, period, atOf, [(c) => callUsd(c) ?? 0], first), series(s, period, scanAt, [(r) => r.providerUsd ?? 0], first), series(s, period, scanAt, [(r) => r.modelUsd ?? 0], first)];
    const j = joinSeries([pc, sp, mc, sm]);
    return { ...j, buckets: j.buckets.map((x) => ({ ...x, values: [x.values[0] + x.values[1], x.values[2] + x.values[3]] })) };
  }, [providerCalls.data, modelCalls.data, scans.data, period]);
  const drillCalls = (title: string, list: readonly AnalyticsCall[]) => onDrill({ title, items: list.map((c) => ({ id: c.id, title: providerName(c.provider), state: c.status === 'failed' || c.status === 'timed_out' ? { label: 'Failed', tone: 'red' as const } : { label: c.status === 'reused' ? 'Reused, no new charge' : c.status === 'succeeded' ? 'Succeeded' : 'Started' }, meta: [callUsd(c) === null ? 'Cost not recorded' : `${usd(callUsd(c)!)}${c.actualUsd === null ? ' estimated' : ''}`, c.accepted !== null ? `${c.accepted} accepted` : null, day(c.at)] })) });
  const none = !calls.length && !runs.length;
  return <>
    <KpiStrip period={periodSaid(period)} label="Usage and cost figures" items={[
      { label: 'Credits used', hint: 'Agentory credits charged in this period. Credits held for work in progress and grants are not usage.', source: credits, value: credits.data && `${used.toLocaleString('en-US')}${prev?.atLeast ? '+' : ''}`, note: credits.data && period.previous !== null && prev?.before !== null ? `${credits.data.rows.filter((c) => c.at && !inPeriod(c.at, period) && Date.parse(c.at) >= period.previous!).reduce((a, c) => a + creditsUsed(c), 0).toLocaleString('en-US')} ${before}` : '', onOpen: () => onDrill({ title: 'Credits used', items: cr.filter((c) => creditsUsed(c) > 0).map((c) => ({ id: c.id, title: c.reason || c.kind.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()), meta: [`${creditsUsed(c)} credits`, day(c.at)] })) }) },
      { label: 'Credits left', source: credits, value: credits.data && (credits.data.balance === null ? null : credits.data.balance.toLocaleString('en-US')), note: credits.data?.balance === null || credits.data?.balance === undefined ? 'No balance is recorded' : credits.data.held ? `${credits.data.held} held for work in progress` : 'None held' },
      { label: 'Data provider spend', hint: 'What outside data providers cost, from the call ledger and Lisa’s scans. Where the provider did not state a charge, Agentory’s own price estimate is used.', source: providerSrc, value: none ? '$0' : unpriced === calls.length + runs.length ? null : `${usd(p.usd + scanUsd)}${atLeast}`, note: none ? 'No calls recorded' : unpriced ? `${unpriced} of ${calls.length + runs.length} unpriced` : p.estimatedUsd ? `${usd(p.estimatedUsd)} of it estimated` : 'Every call priced', tone: unpriced ? 'amber' : undefined, onOpen: calls.length ? () => drillCalls('Data provider calls', calls) : undefined },
      { label: 'AI model spend', hint: 'Model calls recorded in the ledger and in Lisa’s scans, mostly priced from token counts. Some steps do not record their model cost yet, so the true figure can be higher.', source: modelSrc, value: `${usd(m.usd + scanModel)}${modelCalls.data?.capped ? '+' : ''}`, note: models.length || runs.length ? `${models.length.toLocaleString('en-US')} recorded ${models.length === 1 ? 'call' : 'calls'}` : 'No calls recorded', onOpen: models.length ? () => drillCalls('AI model calls', models) : undefined },
      { label: 'Provider calls failed', source: providerCalls, value: providerCalls.data && String(p.failed), note: `of ${p.calls} calls`, onOpen: () => drillCalls('Failed provider calls', calls.filter((c) => c.status === 'failed' || c.status === 'timed_out')) },
    ]} />
    <Panel title="Credits over time" span={6} sources={[credits]} what="Credits" empty={!used && 'No credits were used in this period.'} table={() => bySeries(creditTime!, creditNames)()}>
      {() => <TimeChart label="Credits used" series={creditTime!} names={creditNames} height={196} />}
    </Panel>
    <Panel title="Recorded spend over time" hint="US dollars. Calls without a recorded cost are not in the bars." span={6} sources={[providerCalls, modelCalls, scans]} what="Spend" sub={<Key items={usdNames} />} empty={!(p.usd + m.usd + scanUsd + scanModel) && 'No spend was recorded in this period.'} table={() => bySeries(spendTime!, usdNames, usd)()}>
      {() => <TimeChart label="Recorded spend" series={spendTime!} names={usdNames} height={196} whole={false} format={usd} />}
    </Panel>
    <Panel title="By provider" hint="Cost per accepted result divides cost by results, only over calls that recorded both. An accepted result is a record a search kept, not a qualified account or a customer." span={12} sources={[providerCalls, scans]} what="Provider calls" empty={none && 'No provider calls were recorded in this period.'} >
      {() => <div className="an-table-wrap" tabIndex={0} role="region" aria-label="Spend by provider"><table className="an-table" data-wide><thead><tr>{['Provider', 'Calls', 'Failed', 'Recorded cost', 'Basis', 'Accepted results', 'Cost per result'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>
        {rows.map((r) => <tr key={r.provider}><th scope="row"><button type="button" onClick={() => drillCalls(providerName(r.provider), calls.filter((c) => c.provider === r.provider))}>{providerName(r.provider)}</button></th><td>{r.calls}</td><td data-tone={r.failed ? 'red' : undefined}>{r.failed}</td><td>{r.unpriced === r.calls ? 'Not recorded' : usd(r.usd)}</td><td>{r.unpriced === r.calls ? '–' : [r.reportedUsd > 0 && 'reported', r.estimatedUsd > 0 && 'estimated', r.unpriced > 0 && `${r.unpriced} unpriced`].filter(Boolean).join(', ') || 'no charge'}</td><td>{r.measured ? r.results.toLocaleString('en-US') : 'Not recorded'}</td><td>{r.perResult === null ? '–' : usd(r.perResult)}</td></tr>)}
        {runs.length > 0 && <tr><th scope="row"><span>Lisa’s signal scans</span></th><td>{runs.length}</td><td data-tone={runs.some((r) => r.status === 'failed') ? 'red' : undefined}>{runs.filter((r) => r.status === 'failed').length}</td><td>{scanUnpriced === runs.length ? 'Not recorded' : usd(scanUsd)}</td><td>{scanUnpriced ? `${scanUnpriced} unpriced` : 'recorded on the scan'}</td><td>{scanVerified === null ? 'Not recorded' : `${scanVerified} verified signals`}</td><td>{scanVerified ? usd(scanUsd / scanVerified) : '–'}</td></tr>}
      </tbody></table></div>}
    </Panel>
  </>;
}
