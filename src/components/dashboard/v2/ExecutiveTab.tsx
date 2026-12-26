import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Loader2 } from 'lucide-react';
import { invokeFunction } from '@/lib/agentoryApi';
import { fullTime, orionAction, type PriorityRecord } from '@/lib/dashboard/priorities';
import {
  BRIEF_FAILURE_TEXT, BriefRequestError, briefSections, CONFIDENCE_LABEL, isThinBrief, requestExecutiveBrief, unreadNote, wordingNote,
  type BriefFailure, type BriefLine, type EvidenceRef, type ExecutiveBrief,
} from '@/lib/orion/executiveBrief';
import { formatAgo } from '@/lib/liveIntelligence';
import AgentMark from './AgentMark';
import ExecutiveRecords from './ExecutiveRecords';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * EXECUTIVE BRIEF. Everything shown is a STORED brief (saved_outputs, type executive_brief). One is made only
 * when the person asks, by the existing `daily-brief` function, behind its own membership check and spending
 * ceiling. An out-of-date, thin or missing brief is said to be that, never shown as "nothing matters".
 */
export default function ExecutiveTab({ data, open, waiting, onPriorities }: { data: PremiumDashboardData; open: boolean; waiting: number | null; onPriorities: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [generating, setGenerating] = useState(false);
  const [failure, setFailure] = useState<BriefFailure | null>(null);
  // Locked at once, not on the next render: two quick clicks must not ask (and possibly pay) twice.
  const asking = useRef(false);
  // A workspace switch never carries the previous workspace's error.
  useEffect(() => { setFailure(null); }, [data.workspaceId]);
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

  const loading = data.briefs.isLoading, unread = data.briefs.isError && !brief;
  return (
    <div className="bi-brief" data-state={loading ? 'loading' : unread ? 'unread' : !brief ? 'empty' : thin ? 'thin' : outdated ? 'outdated' : 'ready'}>
      <div className="bi-brief__by">
        <AgentMark agent="orion" /><span>Orion</span>
        <span className="bi-quiet">
          {loading ? 'Loading' : brief ? <time dateTime={brief.generated_at}>{fullTime(brief.generated_at)}</time> : unread ? 'Not loaded' : generating ? 'Preparing' : 'No brief yet'}
        </span>
        {brief && (generating
          ? <span className="bi-quiet" role="status">Updating. This brief stays until the new one is ready.</span>
          : <span className="bi-quiet" data-tone={outdated ? 'attention' : undefined}>{outdated ? 'Out of date' : 'Current'}, {formatAgo(brief.generated_at, data.now)}</span>)}
        {!loading && !unread && (
          <button type="button" className="bi-btn" onClick={() => void generate()} disabled={generating || !data.workspaceId}>
            {generating && <Loader2 className="bi-spin" aria-hidden />}{generating ? 'Preparing' : 'Brief me'}
          </button>
        )}
      </div>

      {failure && <p className="bi-alert" role="alert" data-tone="danger"><b>{BRIEF_FAILURE_TEXT[failure].title}.</b> {BRIEF_FAILURE_TEXT[failure].body}{brief ? ' Your last brief is below.' : ''}</p>}

      {loading ? <div className="bi-skel" role="status" aria-label="Loading your latest brief"><i style={{ width: '72%' }} /><i style={{ width: '58%' }} /></div>
        : unread ? <p className="bi-takeaway" data-quiet role="alert">Your briefs could not be loaded, so there may be a recent one. <button type="button" className="bi-link" onClick={() => void data.briefs.refetch()}>Try again</button></p>
          : !brief && generating ? <p className="bi-takeaway" data-quiet role="status">Orion is reading your signals, leads, workflows and pending decisions. You can keep working.</p>
            : !brief ? <><p className="bi-takeaway" data-quiet>Orion summarizes what matters across your signals, leads, workflows and pending decisions.</p><p className="bi-quiet">It runs only when you ask, within your workspace spending limit.</p></>
              : thin ? <><p className="bi-takeaway" data-quiet>There is not enough recorded yet to brief on.</p><p className="bi-quiet">Orion found no signals, leads, drafts, decisions or failed work from the last {brief.window_days} days. {unreadNote(brief) ?? 'That means little to read, not that nothing is happening.'}</p></>
                : <>
                  <p className="bi-takeaway" data-clamp={!open || undefined}>{brief.summary}</p>
                  {(unreadNote(brief) || outdated) && <p className="bi-quiet" data-tone="attention">{unreadNote(brief) ?? 'Things may have changed since this was written.'}</p>}
                </>}

      {open && brief && !thin && <BriefDetail brief={brief} waiting={waiting} onPriorities={onPriorities} onNavigate={(r) => navigate(r)} />}
    </div>
  );
}

const records = (ev: readonly EvidenceRef[]): PriorityRecord[] => ev.map((e) => ({ id: `${e.table}:${e.id}`, label: e.title, detail: null, at: e.occurred_at, route: e.route, href: e.source_url ?? null }));

function Lines({ title, items, onNavigate }: { title: string; items: readonly BriefLine[]; onNavigate: (r: string) => void }) {
  if (!items.length) return null;
  return (
    <section className="bi-block"><h3>{title}</h3>
      <ul className="bi-lines">{items.map((l) => <li key={l.id}><b>{l.title}</b>{l.detail && <p>{l.detail}</p>}<ExecutiveRecords about={l.title} records={records(l.evidence)} onOpen={onNavigate} /></li>)}</ul>
    </section>
  );
}

/** The whole stored brief, in its own order. Nothing is re-ranked or added. */
function BriefDetail({ brief, waiting, onPriorities, onNavigate }: { brief: ExecutiveBrief; waiting: number | null; onPriorities: () => void; onNavigate: (r: string) => void }) {
  const s = briefSections(brief);
  // "R-P…" steps are the priorities' own actions, already shown with them.
  const steps = brief.recommended_actions.filter((r) => !r.id.startsWith('R-P'));
  return (
    <div className="bi-detail">
      <div className="bi-cols">
        <div>
          {brief.priorities.length > 0 && (
            <section className="bi-block"><h3>What matters most</h3>
              <ol className="bi-lines">
                {brief.priorities.map((p) => (
                  <li key={p.id}><b>{p.title}</b><p>{p.why}</p>
                    <div className="bi-lines__foot"><button type="button" className="bi-link" onClick={() => onNavigate(p.action.route)} aria-label={`${p.action.label}: ${p.title}`}>{p.action.label}<ArrowRight aria-hidden /></button><ExecutiveRecords about={p.title} records={records(p.evidence)} onOpen={onNavigate} /></div>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <Lines title="Recommended next steps" items={steps.map((r) => ({ id: r.id, title: orionAction(r.action), detail: r.why, evidence: r.evidence }))} onNavigate={onNavigate} />
        </div>
        <div>
          <Lines title="Developments" items={s.developments} onNavigate={onNavigate} />
          <Lines title="Opportunities" items={s.opportunities} onNavigate={onNavigate} />
          <Lines title="Risks and issues" items={s.risks} onNavigate={onNavigate} />
          <Lines title="Waiting on you when this was written" items={s.decisions} onNavigate={onNavigate} />
          {!!waiting && <button type="button" className="bi-link" onClick={onPriorities}>{waiting} {waiting === 1 ? 'decision is' : 'decisions are'} waiting now<ArrowRight aria-hidden /></button>}
        </div>
      </div>
      <footer className="bi-foot">
        <span>{CONFIDENCE_LABEL[brief.confidence.overall]}. {brief.brain.used ? 'Ranked against your Company Brain.' : 'Your Company Brain was not complete enough to rank against.'} {wordingNote(brief)}</span>
        {brief.confidence.notes.filter((n) => !/^Could not read/.test(n)).map((n) => <span key={n}>{n}</span>)}
      </footer>
    </div>
  );
}
