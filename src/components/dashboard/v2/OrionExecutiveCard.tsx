import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2, RefreshCw, Sparkle } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { invokeFunction } from '@/lib/agentoryApi';
import {
  BRIEF_FAILURE_TEXT, BriefRequestError, briefSections, CONFIDENCE_LABEL, isThinBrief, requestExecutiveBrief, unreadNote,
  type BriefFailure, type BriefLine,
} from '@/lib/orion/executiveBrief';
import { formatAgo } from '@/lib/liveIntelligence';
import BriefInspector, { type BriefFocus } from './BriefInspector';
import { fullTime } from '@/lib/dashboard/priorities';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import '@/components/signals/radar/radar.css';
import '@/components/signals/dossier/dossier.css';
import './executive.css';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * EXECUTIVE INTELLIGENCE. Everything shown is a STORED brief (saved_outputs, type executive_brief) or a count
 * the page already reads. A brief is made only when the person asks for one, by the existing `daily-brief`
 * function, behind its own membership check and spending ceiling. An out-of-date brief is labelled and
 * folded; a missing or thin one is said to be that, never shown as "nothing matters".
 */
export default function OrionExecutiveCard({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [focus, setFocus] = useState<BriefFocus | null>(null);
  const [generating, setGenerating] = useState(false);
  const [failure, setFailure] = useState<BriefFailure | null>(null);
  // Locked at once, not on the next render: two quick clicks must not ask (and possibly pay) twice.
  const asking = useRef(false);
  // A workspace switch never carries the previous workspace's open brief or error.
  useEffect(() => { setFocus(null); setFailure(null); }, [data.workspaceId]);
  const brief = data.latestBrief?.brief ?? null;
  const outdated = data.brief === 'outdated';
  const thin = !!brief && isThinBrief(brief);

  const generate = async () => {
    if (!data.workspaceId || asking.current) return;
    asking.current = true; setGenerating(true); setFailure(null);
    try {
      await requestExecutiveBrief((name, body) => invokeFunction(name, body), data.workspaceId);
      await qc.invalidateQueries({ queryKey: ['orion-briefs', data.workspaceId] });
    } catch (e) {
      setFailure(e instanceof BriefRequestError ? e.kind : 'failed');
    } finally { asking.current = false; setGenerating(false); }
  };

  const state = data.briefs.isLoading ? 'loading' : data.briefs.isError && !brief ? 'unread' : generating && !brief ? 'generating' : !brief ? 'empty' : thin ? 'thin' : outdated ? 'outdated' : 'ready';
  const button = (label: string, primary: boolean) => (
    <button type="button" className={`ag-btn ${primary ? 'ag-btn-primary' : 'ag-btn-secondary'} ex-btn`} onClick={() => void generate()} disabled={generating || !data.workspaceId}>
      {generating ? <Loader2 className="ex-spin" aria-hidden /> : brief ? <RefreshCw aria-hidden /> : <Sparkle aria-hidden />}
      {generating ? 'Generating…' : label}
    </button>
  );
  const alert = failure && (
    <div className="ex-alert" role="alert"><b>{BRIEF_FAILURE_TEXT[failure].title}</b><span>{BRIEF_FAILURE_TEXT[failure].body}{brief ? ' Your last brief is still below.' : ''}</span></div>
  );

  // What Orion would read, in the page's own counts. A source that could not be read says so; it is never 0.
  const sources: { label: string; about: string; value: string | null; loading: boolean }[] = [
    { label: 'Market signals', about: 'What is changing at companies you follow', loading: data.signalFeed.loading, value: data.signals && `${count(data.signals.total, 'signal', 'signals').replace(/^(\d+)/, data.signals.capped ? '$1+' : '$1')}` },
    { label: 'Opportunities', about: 'Companies that fit your profile', loading: data.leads.isLoading, value: data.funnel && `${data.funnel.qualified} qualified` },
    { label: 'Workflows', about: 'Work in progress and work that stopped', loading: data.plansLoading, value: data.plansError ? null : `${data.workflows.active} active` },
    { label: 'Pending decisions', about: 'Requests that need your approval', loading: data.approvalsLoading, value: data.approvalsError ? null : `${data.approvals.length} waiting` },
  ];

  let body: ReactNode;
  if (state === 'loading') {
    body = <div className="ex-empty" role="status" aria-label="Loading your latest brief"><div className="ex-skel"><i style={{ width: '58%' }} /><i style={{ width: '86%' }} /><i style={{ width: '72%' }} /></div><div className="ex-skel"><i /><i /><i /><i /></div></div>;
  } else if (state === 'unread') {
    body = <div className="ex-note" role="alert"><b>Your briefs could not be loaded</b><span>There may be a recent one. <button type="button" className="ex-link" onClick={() => void data.briefs.refetch()}>Try again</button></span></div>;
  } else if (state === 'generating') {
    body = (
      <div className="ex-empty" role="status">
        <div className="ex-empty__text"><h3>Orion is preparing your brief</h3><p>Reading your signals, companies, workflows and pending decisions, then ranking what matters. You can keep working; the brief appears here.</p></div>
        <div className="ex-skel" aria-hidden><i style={{ width: '90%' }} /><i style={{ width: '64%' }} /><i style={{ width: '80%' }} /><i style={{ width: '52%' }} /></div>
      </div>
    );
  } else if (state === 'empty') {
    body = (
      <div className="ex-empty">
        <div className="ex-empty__text">
          <h3>Clarity on what matters next.</h3>
          <p>Orion reads what your team has recorded, ranks it against your Company Brain, and names up to three priorities with the records behind each.</p>
          {button('Generate executive brief', true)}
          <p className="ex-fine">Runs only when you ask. It may use one AI call, within your workspace spending limit.</p>
        </div>
        <dl className="ex-sources" aria-label="What Orion reads">
          {sources.map((s) => (
            <div key={s.label}><dt>{s.label}<small>{s.about}</small></dt><dd>{s.loading ? <i className="pd-skel" style={{ width: 48 }} aria-label="Loading" /> : s.value ?? <span className="ex-unread">Could not be read</span>}</dd></div>
          ))}
        </dl>
      </div>
    );
  } else if (brief && state === 'thin') {
    body = (
      <div className="ex-note">
        <b>Not enough recorded to brief on</b>
        <span>Orion found no signals, companies, drafts, decisions or failed work from the last {brief.window_days} days. That means there is little to read yet, not that nothing is happening.</span>
        {unreadNote(brief) && <span data-tone="attention">{unreadNote(brief)}</span>}
      </div>
    );
  } else if (brief) {
    const s = briefSections(brief);
    const groups: { key: BriefFocus; label: string; items: BriefLine[] }[] = [
      { key: 'developments', label: 'Developments', items: s.developments }, { key: 'opportunities', label: 'Opportunities', items: s.opportunities },
      { key: 'risks', label: 'Risks and issues', items: s.risks }, { key: 'decisions', label: 'Decisions', items: s.decisions },
    ];
    const unread = unreadNote(brief);
    body = (
      <>
        {outdated && <p className="ex-stale">This brief is from {fullTime(brief.generated_at)}. Things may have changed since, so it is not today's picture.</p>}
        {unread && <p className="ex-stale">{unread}</p>}
        <div className="ex-brief" data-folded={outdated || undefined}>
          <div className="ex-brief__main">
            <p className="ex-lead">{brief.summary}</p>
            {!outdated && brief.priorities.length > 0 && (
              <ol className="ex-top" aria-label="What matters most">
                {brief.priorities.map((p) => (
                  <li key={p.id}>
                    <span className="ex-top__n" aria-hidden>{p.rank}</span>
                    <div>
                      <h3>{p.title}</h3><p>{p.why}</p>
                      <button type="button" className="ex-link" onClick={() => navigate(p.action.route)} aria-label={`${p.action.label}: ${p.title}`}>{p.action.label}<ArrowRight aria-hidden /></button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {!outdated && (
            <ul className="ex-index" aria-label="In the full brief">
              {groups.filter((g) => g.items.length > 0).map((g) => (
                <li key={g.key}>
                  <button type="button" onClick={() => setFocus(g.key)}>
                    <span className="ex-index__h">{g.label}<em>{g.items.length}</em></span>
                    {g.items.slice(0, 2).map((i) => <span key={i.id} className="ex-index__t">{i.title}</span>)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="ex-foot">
          <button type="button" className="ex-link" onClick={() => setFocus('top')}>{outdated ? 'Read the earlier brief' : 'Read the full brief'}<ArrowRight aria-hidden /></button>
          <span>{count(brief.sources.length, 'source record', 'source records')}</span><span>{CONFIDENCE_LABEL[brief.confidence.overall]}</span>
        </footer>
      </>
    );
  }

  return (
    <section id="orion-brief" className="pd-sec ex" aria-labelledby="pd-exec-title" data-state={state}>
      <header className="ex-head">
        <div className="min-w-0">
          <h2 id="pd-exec-title" className="pd-sec__title">Executive Intelligence</h2>
          <p className="ex-by">
            <AgentPortrait agentId="orion" size={20} decorative interactive={false} />
            <span>Orion</span>
            {brief ? (
              <span className="ex-by__meta"><time dateTime={brief.generated_at}>{fullTime(brief.generated_at)}</time>{generating ? <span role="status">Refreshing. This brief stays until the new one is ready.</span> : <span data-tone={outdated ? 'attention' : undefined}>{outdated ? 'Out of date' : 'Current'}, {formatAgo(brief.generated_at, data.now)}</span>}</span>
            ) : <span className="ex-by__meta">{state === 'empty' ? 'No brief generated yet' : state === 'generating' ? 'Generating' : ''}</span>}
          </p>
        </div>
        {brief && button('Refresh brief', outdated || thin)}
      </header>
      {alert}
      <div className="ex-surface">{body}</div>
      <BriefInspector brief={brief} focus={focus} outdated={outdated} onClose={() => setFocus(null)} onNavigate={(r) => navigate(r)} />
    </section>
  );
}
