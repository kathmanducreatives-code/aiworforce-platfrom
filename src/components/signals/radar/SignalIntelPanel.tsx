// SIGNAL INTELLIGENCE DOSSIER: everything the stored row says about one signal, composed from the pieces in
// ../dossier. Evidence stays apart from LISA's interpretation, and market relevance, event confidence and
// prospect fit stay three separate answers. Nothing is planned, sent or bought by opening it.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import '../dossier/dossier.css';
import type { FeedSignal } from '@/lib/signalFeedModel';
import { isCompetitorSignal, signalView } from '@/lib/signalCardView';
import { prospectView, verificationExplanation } from '@/lib/lisaRealView';
import {
  atlasFromRun, companyFit, dossierBrief, dossierSources, eventConfidence, handoffCheck, marketRelevance, otherFindings, prospectFit, quotedFacts, sourceStandingLine,
} from '@/lib/signalDossier';
import { atlasHandoffOffer } from '@/lib/signalAtlasHandoff';
import { buildSignalContextMetadata, buildTurnIntoCommand, buildTurnIntoMetadata } from '@/lib/signalIdeaActions';
import { sendAgentCommand } from '@/lib/agentCommand';
import { resolveAgent } from '@/lib/agentResolver';
import { toSavedBrainView } from '@/lib/companyBrainView';
import { strategyDiscoveryUiEnabled } from '@/lib/strategyDiscovery';
import { strategyDiscoveryMockMode } from '@/lib/strategyDiscoveryMock';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useSignalAtlasRecord } from '@/hooks/useSignalAtlasRecord';
import { useStrategyDiscovery } from '@/components/discovery/useStrategyDiscovery';
import SignalIntelligenceHeader from '../dossier/SignalIntelligenceHeader';
import IntelligenceMetricStrip from '../dossier/IntelligenceMetricStrip';
import IntelligenceBrief from '../dossier/IntelligenceBrief';
import SignalEvidenceCard from '../dossier/SignalEvidenceCard';
import CompanyFitChecklist from '../dossier/CompanyFitChecklist';
import AgentActionCard from '../dossier/AgentActionCard';
import QualificationPlanPanel from '../dossier/QualificationPlanPanel';
import SignalReviewActions from '../dossier/SignalReviewActions';
import { dateBasisText } from './radarView';
import type { CardReview } from './SignalRow';

interface Props {
  signal: FeedSignal;
  reviewStatus?: string | null;
  onReview?: (status: CardReview) => void | Promise<void>;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onClose?: () => void;
}
type Tab = 'overview' | 'evidence' | 'fit' | 'actions';
const TABS: Array<[Tab, string]> = [['overview', 'Overview'], ['evidence', 'Evidence'], ['fit', 'Company fit'], ['actions', 'Actions']];

export default function SignalIntelPanel({ signal, reviewStatus, onReview, expanded = false, onToggleExpand, onClose }: Props) {
  const { workspaceId } = useWorkspace();
  const { data: brainRow } = useCompanyBrain();
  const qc = useQueryClient();
  const uid = useId();
  const [tab, setTab] = useState<Tab>('overview');
  const [qualifying, setQualifying] = useState(false);
  const [condensed, setCondensed] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const tablist = useRef<HTMLDivElement>(null);

  const v = signalView(signal);
  const canonical = v.store === 'signal_events';
  const brain = useMemo(() => (brainRow?.profile ? toSavedBrainView(brainRow.profile).brain : null), [brainRow]);

  // D1: qualify THIS company with ATLAS from the signal (one company, approval-gated, server-checked).
  // Offered only where ATLAS's plan can run (VITE_STRATEGY_DISCOVERY, or the dev mock).
  const discoveryOn = strategyDiscoveryUiEnabled() || strategyDiscoveryMockMode() !== 'off';
  const prospect = canonical ? prospectView(signal) : null;
  const handoff = !discoveryOn ? null : atlasHandoffOffer({ store: v.store, id: v.id, company: v.company, typeLabel: v.typeLabel, isFixture: v.isFixture, prospectTone: prospect?.tone ?? null });
  const check = useMemo(() => handoffCheck(signal, brain), [signal, brain]);
  // Held here, not in the panel, so going back to the intelligence never loses a plan or a run in progress.
  const flow = useStrategyDiscovery({ messageId: handoff?.messageId ?? '', query: handoff?.query ?? '', requestedCount: 1, signalId: handoff?.signalId ?? null });

  const stored = useSignalAtlasRecord(workspaceId, canonical ? v.id : null);
  const session = useMemo(() => (flow.run ? atlasFromRun(flow.run, v.company) : null), [flow.run, v.company]);
  const atlas = session ?? stored.record;
  useEffect(() => { if (flow.run) void qc.invalidateQueries({ queryKey: ['signal-atlas-record', workspaceId, v.id] }); }, [flow.run, qc, workspaceId, v.id]);

  const sources = dossierSources(signal);
  const brief = dossierBrief(signal, v);
  const fit = prospectFit(signal, atlas);
  const why = verificationExplanation(signal);

  // Esc leaves the qualification first. Window capture runs before the sheet's own Escape handler.
  useEffect(() => {
    if (!qualifying) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const panel = body.current?.closest('[data-dossier-panel]');
      if (e.key !== 'Escape' || (panel && e.target instanceof Node && e.target !== document.body && !panel.contains(e.target))) return;
      e.preventDefault(); e.stopImmediatePropagation(); setQualifying(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [qualifying]);

  // Condensing changes the height, so it needs room to spare and a gap between on and off, or it would flicker.
  const onScroll = () => {
    const el = body.current;
    if (!el) return;
    setCondensed((c) => (c ? el.scrollTop > 4 : el.scrollTop > 56 && el.scrollHeight - el.clientHeight > 260));
  };
  const open = (t: Tab) => {
    setTab(t);
    const el = body.current, bar = tablist.current;
    if (el && bar && el.scrollTop > bar.offsetTop) el.scrollTop = bar.offsetTop;
  };
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([t]) => t === tab);
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault(); open(TABS[to][0]);
    tablist.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[to]?.focus();
  };
  const qualify = () => { setQualifying(true); if (body.current) body.current.scrollTop = 0; };
  const leave = () => { setQualifying(false); if (flow.run) setTab('fit'); if (body.current) body.current.scrollTop = 0; };

  const ask = async (id: string, text: string, o: Parameters<typeof sendAgentCommand>[1]) => { setAsking(id); try { await sendAgentCommand(text, o); } finally { setAsking(null); } };
  const agent = (slug: string) => { const a = resolveAgent(slug); return { agent: a.name.toUpperCase(), role: a.role, avatar: a.image ?? null }; };
  const lisa = agent('lisa');
  const who = v.company ?? 'this company';
  const competitor = isCompetitorSignal(signal);
  const canDraft = v.actions.some((a) => a.kind === 'content_topic');
  const qualifyLabel = flow.run ? 'See the qualification' : flow.state !== 'idle' ? 'Qualification in progress' : atlas ? 'Qualify again' : 'Qualify this company';
  const noQualify = !discoveryOn ? 'ATLAS qualification is switched off in this app.' : v.isFixture ? 'Test fixtures are never sent to ATLAS.'
    : prospect?.tone === 'mismatch' ? 'LISA found a confirmed mismatch with your criteria, so ATLAS would refuse it.' : !v.company ? 'The signal does not identify a company.' : 'ATLAS starts only from signals in the current store.';

  return (
    <div className="sd" data-dossier-panel data-expanded={expanded}>
      <SignalIntelligenceHeader v={v} condensed={condensed || qualifying} expanded={expanded} onToggleExpand={onToggleExpand} onClose={onClose} />

      <div className="sd-body" ref={body} onScroll={onScroll}>
        {qualifying && handoff ? (
          <>
            {!check.ok && <p className="sd-warn sd-warn--top" role="note">The server is likely to refuse this: {check.detail}</p>}
            <QualificationPlanPanel flow={flow} company={who} query={handoff.query} onBack={leave} onWorkbenchOpened={onClose} verdict={session} />
          </>
        ) : (
          <>
            <IntelligenceMetricStrip relevance={marketRelevance(signal, v)} confidence={eventConfidence(signal, v)} fit={fit} fixture={v.isFixture} fitState={session ? 'ready' : stored.status} />
            <div className="sd-tabs" role="tablist" aria-label="Signal intelligence" ref={tablist} onKeyDown={onTabKey}>
              {TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" id={`${uid}-${id}`} aria-controls={`${uid}-panel`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => open(id)}>
                  {label}{id === 'evidence' && sources.length > 0 && <span className="rd-count">{sources.length}</span>}
                </button>
              ))}
            </div>
            <div className="sd-panel" role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${tab}`} key={tab}>
              {tab === 'overview' && (
                <IntelligenceBrief v={v} brief={brief} facts={quotedFacts(signal)} sourceCount={sources.length} agentName={lisa.agent}
                  onQualify={handoff && !competitor && check.ok ? qualify : undefined} qualifyLabel={qualifyLabel} onShowEvidence={() => open('evidence')} onShowActions={() => open('actions')} />
              )}
              {tab === 'evidence' && (
                <div data-testid="signal-sources">
                  <section className="sd-sec" aria-label="Verification basis">
                    <h3>{sourceStandingLine(sources)}</h3>
                    {why && <p data-testid="verification-why">{sources.length > 0 ? why.replace(/^Confirmed by \d+ independent publishers\.\s*/, '') : why}</p>}
                  </section>
                  {([['first_party', 'From the company'], ['independent', 'Independent reporting'], ['other', 'Other sources']] as const).map(([k, title]) => {
                    const rows = sources.filter((s) => s.standing === k);
                    return rows.length > 0 && (
                      <section key={k} className="sd-sec sd-sources" aria-label={title}>
                        <h3>{title} <span className="sd-origin">{rows.length}</span></h3>
                        {rows.map((s) => <SignalEvidenceCard key={s.key} source={s} eventDate={v.eventDate} eventDateBasis={v.eventDate ? dateBasisText(v.eventDateBasis) : null} />)}
                      </section>
                    );
                  })}
                </div>
              )}
              {tab === 'fit' && (
                <>
                  {atlas && <p className="sd-verdict" data-tone={fit.tone} data-testid="atlas-verdict"><b>{fit.label}</b> {fit.detail}{session ? '. From the run you just made.' : '.'}</p>}
                  <CompanyFitChecklist rows={companyFit(signal, brain, atlas)} others={otherFindings(signal, atlas)} brainLoaded={!!brain} />
                  <section className="sd-next" aria-label="Qualification">
                    <div><h3>{atlas ? 'ATLAS has assessed this company' : 'ATLAS has not qualified this company'}</h3><p>{handoff ? 'ATLAS checks one company against these criteria. Nothing is bought until an owner or admin approves the plan.' : noQualify}</p></div>
                    {handoff && <button type="button" className="ag-btn ag-btn-secondary" onClick={qualify}>{qualifyLabel}</button>}
                  </section>
                </>
              )}
              {tab === 'actions' && (
                <>
                  <ul className="sd-actions" data-testid="signal-actions">
                    <AgentActionCard {...agent('atlas')} testId="action-atlas" primary title={`Qualify ${who}`} button={qualifyLabel} onAct={qualify} unavailable={handoff ? null : noQualify}
                      does="Checks the company against your criteria and records a verdict." needs={['Your approval', 'May use provider credits', 'New research']} note={check.ok ? null : `The server is likely to refuse this. ${check.detail}`} />
                    <AgentActionCard {...agent('orion')} testId="action-orion" title={competitor ? 'Review the competitor’s move' : 'Assess strategic relevance'} button="Ask ORION in chat" busy={asking === 'orion'}
                      does="Weighs this signal against your goals, from what is already recorded." needs={['No approval', 'No provider credits', 'No new research']}
                      onAct={() => void ask('orion', `@ORION How strategically relevant is this recorded signal for us: "${v.title}"${v.company ? ` (${v.company})` : ''}?`, { success: 'Sent to ORION — the answer opens in your workforce chat', metadata: buildSignalContextMetadata(signal) })} />
                    <AgentActionCard {...lisa} testId="action-lisa" title="Investigate the evidence" button={`Ask ${lisa.agent} in chat`} busy={asking === 'lisa'}
                      does="Explains the verification, the gaps and what would settle them, from recorded signals." needs={['No approval', 'No provider credits', 'No new research']}
                      onAct={() => void ask('lisa', `Analyse the recorded signal "${v.title}"${v.company ? ` for ${v.company}` : ''}: what is verified, what is missing, and what would confirm it?`, { success: `Sent to ${lisa.agent} — the answer opens in your workforce chat`, action_source: 'signals_lisa', metadata: { department: 'lisa', lisa_mode: 'analyze', ...buildSignalContextMetadata(signal) } })} />
                    {canDraft && (
                      <AgentActionCard {...agent('lyra')} testId="action-lyra" title="Draft a post about this event" button="Ask LYRA for a draft" busy={asking === 'lyra'}
                        does="Writes a draft that cites the source. Nothing is published." needs={['You review the draft', 'No provider credits', 'No new research']}
                        onAct={() => void ask('lyra', buildTurnIntoCommand('post', { title: v.title, sourceUrl: v.sourceUrl }), { success: 'Sent — the draft opens in your workforce chat', action_source: 'signal_feed_action', metadata: buildTurnIntoMetadata('post', signal) })} />
                    )}
                  </ul>
                  {v.actionsHeld.length > 0 && <p className="sd-quiet mt-4">Held back: {v.actionsHeld.join('; ')}.</p>}
                  <p className="sd-quiet mt-2">Stored in the {canonical ? 'canonical signal store' : 'legacy radar table'}.</p>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {onReview && <SignalReviewActions status={reviewStatus ?? null} onReview={onReview} quiet={qualifying} />}
    </div>
  );
}
