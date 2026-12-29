import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, ExternalLink, Loader2 } from 'lucide-react';
import { invokeFunction } from '@/lib/agentoryApi';
import { fullTime, orionAction, shortDate } from '@/lib/dashboard/priorities';
import { briefHeadline, briefStories, type BriefStory, type SignalFacts } from '@/lib/orion/briefStories';
import {
  BRIEF_FAILURE_TEXT, BriefRequestError, CONFIDENCE_LABEL, isThinBrief, requestExecutiveBrief, unreadNote, wordingNote,
  type BriefFailure, type EvidenceRef, type ExecutiveBrief,
} from '@/lib/orion/executiveBrief';
import { signalView } from '@/lib/signalCardView';
import { dossierBrief, signalHeadline } from '@/lib/signalDossier';
import { formatAgo } from '@/lib/liveIntelligence';
import AskAgent from '@/components/agents/AskAgent';
import { askStory } from '@/lib/agentExperience/asks';
import AgentMark from './AgentMark';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * ORION'S PERSPECTIVE. Everything shown is a STORED brief (saved_outputs, type executive_brief). One is made only
 * when the person asks, by the existing `daily-brief` function, behind its own membership check and spending
 * ceiling. An out-of-date, thin or missing brief is said to be that, never shown as "nothing matters".
 */
export default function OrionBriefing({ data, open, onToggle, ask }: { data: PremiumDashboardData; open: boolean; onToggle: (open: boolean) => void; ask?: ReactNode }) {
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

  const stories = useMemo(() => {
    if (!brief) return [];
    const byId = new Map(data.signalItems.map((s) => [s.id, s]));
    return briefStories(brief, (id): SignalFacts | null => {
      const s = byId.get(id); if (!s) return null;
      const v = signalView(s), d = dossierBrief(s, v), h = signalHeadline(s, v);
      return { headline: h.text, short: h.short, happened: d.happened, whyItMatters: d.whyItMatters, whyNow: d.whyNow, verified: s.show_by_default === true };
    });
  }, [brief, data.signalItems]);
  const words = useMemo(() => (brief ? briefHeadline(brief, stories) : null), [brief, stories]);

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
  const explore = !!brief && !thin;
  return (
    <section className="bi-brief" aria-labelledby="bi-orion" data-state={loading ? 'loading' : unread ? 'unread' : !brief ? 'empty' : thin ? 'thin' : outdated ? 'outdated' : 'ready'}>
      <div className="bi-brief__by">
        <AgentMark agent="orion" /><h3 id="bi-orion">Orion’s perspective</h3>
        {brief && <span className="bi-quiet"><time dateTime={brief.generated_at}>{fullTime(brief.generated_at)}</time></span>}
        {brief && (generating
          ? <span className="bi-quiet" role="status">Updating. This brief stays until the new one is ready.</span>
          : outdated ? <span className="bi-fresh" data-tone="attention">Out of date</span> : <span className="bi-fresh" data-tone="positive">Current, {formatAgo(brief.generated_at, data.now)}</span>)}
        {!loading && !unread && (
          <button type="button" className="bi-text-btn" onClick={() => void generate()} disabled={generating || !data.workspaceId}>
            {generating && <Loader2 className="bi-spin" aria-hidden />}{generating ? 'Preparing' : brief ? 'Update brief' : 'Brief me'}
          </button>
        )}
      </div>

      {failure && <p className="bi-alert" role="alert" data-tone="danger"><b>{BRIEF_FAILURE_TEXT[failure].title}.</b> {BRIEF_FAILURE_TEXT[failure].body}{brief ? ' Your last brief is below.' : ''}</p>}

      {loading ? <div className="bi-skel" role="status" aria-label="Loading your latest brief"><i style={{ width: '46%', height: 16 }} /><i style={{ width: '72%' }} /></div>
        : unread ? <Words title="Your briefs could not be loaded." body="There may be a recent one."><button type="button" className="bi-link" onClick={() => void data.briefs.refetch()}>Try again</button></Words>
          : !brief && generating ? <Words title="Orion is preparing your brief." body="Reading your signals, leads, workflows and pending decisions. You can keep working." />
            : !brief ? <Words title="No brief yet." body="Orion can summarize what matters across your signals, leads, workflows and pending decisions. It runs only when you ask, within your workspace spending limit." />
              : thin ? <Words title="There is not enough recorded yet to brief on." body={`Orion found no signals, leads, drafts, decisions or failed work from the last ${brief.window_days} days. ${unreadNote(brief) ?? 'That means little to read, not that nothing is happening.'}`} />
                : <Words title={words!.headline} body={words!.body} note={unreadNote(brief) ?? (outdated ? 'Written before your latest records. Check the evidence before acting on it.' : null)} />}

      <div className="bi-brief__acts">
        {explore && <button type="button" className="bi-link bi-explore" aria-expanded={open} aria-controls="bi-stories" onClick={() => onToggle(!open)}>{open ? 'Close the brief' : 'Explore the brief'}<ChevronDown aria-hidden /></button>}
        {ask}
      </div>
      {explore && open && <Stories brief={brief} stories={stories} onNavigate={(r) => navigate(r)} />}
    </section>
  );
}

function Words({ title, body, note, children }: { title: string; body: string; note?: string | null; children?: React.ReactNode }) {
  return <div className="bi-words"><p className="bi-headline">{title}</p>{body && <p className="bi-body">{body}</p>}{note && <p className="bi-quiet" data-tone="attention">{note}</p>}{children}</div>;
}

/** The whole stored brief, one entry per company or item, in Orion's order. */
function Stories({ brief, stories, onNavigate }: { brief: ExecutiveBrief; stories: BriefStory[]; onNavigate: (r: string) => void }) {
  const main = stories.filter((s) => s.lead), also = stories.filter((s) => !s.lead);
  return (
    <div id="bi-stories" className="bi-detail">
      {main.length > 0 && <ol className="bi-stories">{main.map((s) => <Story key={s.key} story={s} briefDate={shortDate(brief.generated_at)} onNavigate={onNavigate} />)}</ol>}
      {also.length > 0 && (
        <section className="bi-block bi-also"><h4>Also recorded</h4>
          <ul className="bi-records">{also.map((s) => <li key={s.key}><b>{s.company ? `${s.company}: ` : ''}{s.headline}</b><Evidence story={s} onNavigate={onNavigate} /></li>)}</ul>
        </section>
      )}
      <p className="bi-quiet bi-about">{CONFIDENCE_LABEL[brief.confidence.overall]}. {brief.brain.used ? 'Ranked against your Company Brain.' : 'Your Company Brain was not complete enough to rank against.'} {wordingNote(brief)} {brief.confidence.notes.filter((n) => !/^Could not read/.test(n)).join(' ')}</p>
    </div>
  );
}

function Story({ story: s, briefDate, onNavigate }: { story: BriefStory; briefDate: string | null; onNavigate: (r: string) => void }) {
  const date = shortDate(s.at);
  return (
    <li className="bi-story">
      <h4>{s.company ?? s.headline}</h4>
      <dl>
        {(s.company || s.happened) && <div><dt>What happened</dt><dd>{s.company && <b>{s.headline}</b>}{s.happened && <span>{s.happened}</span>}</dd></div>}
        <div><dt>Why it matters</dt><dd>{s.why ?? 'No reason is recorded in this brief.'}</dd></div>
        <div><dt>Why now</dt><dd>{s.whyNow ?? (date ? `Latest record ${date}. No other timing reason is recorded.` : 'No timing is recorded.')}</dd></div>
        <div><dt>Evidence</dt><dd><Evidence story={s} onNavigate={onNavigate} /></dd></div>
        {s.next && <div><dt>Next step</dt><dd><button type="button" className="bi-link" onClick={() => onNavigate(s.next!.route)} aria-label={`${orionAction(s.next.label)}${s.company && !s.next.label.includes(s.company) ? `: ${s.company}` : ''}`}>{orionAction(s.next.label)}<ArrowRight aria-hidden /></button></dd></div>}
      </dl>
      <AskAgent agent="orion" face={false} label="Ask Orion to explain this" ask={() => askStory(s, briefDate)} />
    </li>
  );
}

const KIND: Record<EvidenceRef['kind'], string> = { signal: 'Signal', lead: 'Account', content: 'Draft', approval: 'Approval', plan: 'Workflow', task: 'Workflow step', brain: 'Company Brain' };
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'Source'; } };
function Evidence({ story: s, onNavigate }: { story: BriefStory; onNavigate: (r: string) => void }) {
  return (
    <p className="bi-evidence">
      {s.verified !== null && <span data-tone={s.verified ? 'positive' : undefined}>{s.verified ? 'Verified' : 'Not verified'}</span>}
      {s.evidence.map((e) => (
        <span key={`${e.table}:${e.id}`}>
          <button type="button" onClick={() => onNavigate(e.route)} aria-label={`Open the ${KIND[e.kind].toLowerCase()} record: ${e.title}`}>{KIND[e.kind]} record</button>
          {e.source_url && <a href={e.source_url} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Source page at ${host(e.source_url)}, opens in a new tab`}>{host(e.source_url)}<ExternalLink aria-hidden /></a>}
          {shortDate(e.occurred_at) && <span>{shortDate(e.occurred_at)}</span>}
        </span>
      ))}
    </p>
  );
}
