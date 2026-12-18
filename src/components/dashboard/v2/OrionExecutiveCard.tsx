import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { BriefBody } from '@/components/dashboard/OrionBriefView';
import { invokeFunction } from '@/lib/agentoryApi';
import { CONFIDENCE_LABEL, requestExecutiveBrief, type BriefEntry } from '@/lib/orion/executiveBrief';
import { formatAgo } from '@/lib/liveIntelligence';
import '@/components/dashboard/orion-brief.css';
import type { PremiumDashboardData } from './usePremiumDashboardData';

interface Line { id: string; title: string; detail: string | null; route: string | null }
const fromEntry = (e: BriefEntry): Line => ({ id: e.id, title: e.title, detail: e.detail, route: e.evidence[0]?.route ?? null });

/**
 * D. ORION — executive intelligence, compact. Everything shown is a STORED
 * brief (saved_outputs, type executive_brief). Its timestamp and freshness are
 * always stated, and a brief older than the current window is labelled as
 * out of date and collapsed — never presented as today's intelligence.
 * "New brief" asks the existing `daily-brief` function, exactly as before.
 */
export default function OrionExecutiveCard({ data, generateSignal }: { data: PremiumDashboardData; generateSignal: number }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A workspace switch never carries the previous workspace's expanded brief or error.
  useEffect(() => { setExpanded(false); setError(null); }, [data.workspaceId]);
  const latest = data.latestBrief;
  const brief = latest?.brief ?? null;
  const outdated = data.brief === 'outdated';

  const generate = async () => {
    if (!data.workspaceId || generating) return;
    setGenerating(true); setError(null);
    try {
      await requestExecutiveBrief((name, body) => invokeFunction(name, body), data.workspaceId);
      await qc.invalidateQueries({ queryKey: ['orion-briefs', data.workspaceId] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Orion could not build the brief');
    } finally {
      setGenerating(false);
    }
  };
  // A "Refresh the executive brief" recommendation asks this card to generate (once per click).
  const generateRef = useRef(generate);
  generateRef.current = generate;
  useEffect(() => { if (generateSignal > 0) void generateRef.current(); }, [generateSignal]);

  const developments = brief ? brief.market_changes.map(fromEntry) : [];
  const opportunities = brief ? brief.opportunities.map(fromEntry) : [];
  const risks: Line[] = brief
    ? [
        ...brief.priorities.filter((p) => p.category === 'risk' || p.category === 'decision')
          .map((p) => ({ id: p.id, title: p.title, detail: p.why, route: p.action.route })),
        ...brief.pending_decisions.map(fromEntry),
      ]
    : [];
  const actions: Line[] = brief ? brief.recommended_actions.map((r) => ({ id: r.id, title: r.action, detail: r.why, route: r.route })) : [];
  const stamp = brief ? new Date(brief.generated_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;

  const briefButton = (primary: boolean) => (
    <button type="button" className={`pd-btn ${primary ? 'ag-emerald-btn-glow' : 'ag-emerald-btn-glass'}`} onClick={() => void generate()} disabled={generating || !data.workspaceId}>
      {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
      {generating ? 'Briefing…' : brief ? 'New brief' : 'Brief me'}
    </button>
  );

  // No brief yet: the heading and one quiet line, not an empty panel. "Brief me" is the same request as before.
  if (!brief && !data.briefs.isLoading && !data.briefs.isError) {
    return (
      <section id="orion-brief" className="pd-sec pd-exec" aria-labelledby="pd-exec-title" data-compact="true">
        <header className="pd-sec__head">
          <div className="min-w-0">
            <h2 id="pd-exec-title" className="pd-sec__title">Executive intelligence</h2>
            <p className="pd-exec__id">
              <span className="pd-orion__avatar"><AgentPortrait agentId="orion" size={20} decorative interactive={false} /></span>
              <span>Orion</span><span className="pd-exec__sep" aria-hidden>·</span>
              <span className="pd-meta">No brief yet — Orion reads your signals, leads, drafts and Company Brain, then names what matters most.</span>
            </p>
          </div>
          {briefButton(false)}
        </header>
        {error && <p className="pd-body text-[#eda198]" role="alert">{error}</p>}
      </section>
    );
  }

  return (
    <section id="orion-brief" className="pd-sec pd-exec" aria-labelledby="pd-exec-title">
      <header className="pd-sec__head">
        <div className="min-w-0">
          <h2 id="pd-exec-title" className="pd-sec__title">Executive intelligence</h2>
          <p className="pd-exec__id">
            <span className="pd-orion__avatar"><AgentPortrait agentId="orion" size={20} decorative interactive={false} /></span>
            <span>Orion</span>
            {brief && (
              <>
                <span className="pd-exec__sep" aria-hidden>·</span>
                <time dateTime={brief.generated_at}>{stamp}</time>
                <span className="pd-exec__sep" aria-hidden>·</span>
                <span className="pd-inline" data-tone={outdated ? 'attention' : 'success'}><i aria-hidden />{outdated ? `Out of date · ${formatAgo(brief.generated_at, data.now) ?? ''}` : `Current · ${formatAgo(brief.generated_at, data.now) ?? ''}`}</span>
                <span className="pd-exec__sep" aria-hidden>·</span>
                <span className="pd-inline" data-tone={brief.brain.used ? 'success' : 'attention'}><i aria-hidden />{brief.brain.used ? `Aligned to ${brief.brain.company ?? 'Company Brain'}` : 'Company Brain not used'}</span>
                <span className="pd-exec__sep" aria-hidden>·</span>
                <span>{CONFIDENCE_LABEL[brief.confidence.overall]}</span>
              </>
            )}
          </p>
        </div>
        {briefButton(!brief || outdated)}
      </header>

      {error && <p className="pd-body text-[#eda198] mb-3" role="alert">{error}</p>}

      {data.briefs.isLoading ? (
        <div className="space-y-2" aria-label="Loading brief"><span className="pd-skel" style={{ width: '70%' }} /><span className="pd-skel" style={{ width: '45%' }} /></div>
      ) : data.briefs.isError ? (
        <p className="pd-body">Past briefs could not be loaded right now.</p>
      ) : !brief ? (
        <div className="pd-empty pd-body">
          <b>No executive brief yet</b>
          Orion reads your signals, leads, drafts, approvals and Company Brain, then names what matters most — with the records behind each.
        </div>
      ) : outdated && !expanded ? (
        <div className="pd-orion__outdated pd-body">
          The latest brief is from {stamp}. It is not shown as current intelligence. Ask for a new brief, or{' '}
          <button type="button" className="pd-link inline" onClick={() => setExpanded(true)}>read it as a historical brief</button>.
        </div>
      ) : (
        <>
          <p className="pd-orion__summary">{outdated && <span className="pd-inline mr-2" data-tone="attention"><i aria-hidden />Historical</span>}{brief.summary}</p>
          {!expanded ? (
            <div className="pd-orion__cols">
              <Column title="Developments" lines={developments} empty="No new market developments." onOpen={navigate} />
              <Column title="Opportunities" lines={opportunities} empty="No new qualified opportunities." onOpen={navigate} />
              <Column title="Risks & decisions" lines={risks} empty="Nothing waiting on you." onOpen={navigate} />
              <Column title="Next actions" lines={actions} empty="No recommended actions." onOpen={navigate} />
            </div>
          ) : (
            <div className="orion-brief" style={{ background: 'transparent', border: 0, padding: 0 }}>
              <BriefBody brief={brief} onNavigate={(r) => navigate(r)} />
            </div>
          )}
          <div className="mt-4 flex justify-start">
            <button type="button" className="pd-link" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
              {expanded ? 'Show summary' : 'Read full brief'}
              <ChevronDown size={14} aria-hidden style={{ transform: expanded ? 'rotate(180deg)' : undefined }} />
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function Column({ title, lines, empty, onOpen }: { title: string; lines: Line[]; empty: string; onOpen: (r: string) => void }) {
  return (
    <div className="pd-orion__col">
      <h3>{title}</h3>
      {lines.length === 0 ? <p className="pd-meta">{empty}</p> : (
        <ul>
          {lines.slice(0, 2).map((l) => (
            <li key={l.id}>
              {l.route ? (
                <button type="button" className="pd-row pd-hit" onClick={() => onOpen(l.route!)}>
                  <span className="min-w-0 flex-1"><span className="pd-row__title line-clamp-2">{l.title}</span>{l.detail && <span className="pd-row__meta line-clamp-2">{l.detail}</span>}</span>
                  <ArrowRight size={13} className="mt-1 shrink-0 text-[var(--ag-ws-text-3)]" aria-hidden />
                </button>
              ) : (
                <div className="pd-row"><span className="min-w-0 flex-1"><span className="pd-row__title line-clamp-2">{l.title}</span>{l.detail && <span className="pd-row__meta line-clamp-2">{l.detail}</span>}</span></div>
              )}
            </li>
          ))}
          {lines.length > 2 && <li className="pd-meta pt-1">+{lines.length - 2} more in the full brief</li>}
        </ul>
      )}
    </div>
  );
}
