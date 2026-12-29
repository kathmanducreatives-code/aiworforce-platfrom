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
  atlasFromRun, companyFit, dossierSources, eventConfidence, handoffCheck, marketRelevance, otherFindings, prospectFit, quotedFacts, signalHeadline, signalReport, sourceStandingLine, sourceTypeLine,
} from '@/lib/signalDossier';
import { brainTexts } from '@/lib/editorialText';
import { atlasHandoffOffer } from '@/lib/signalAtlasHandoff';
import { buildTurnIntoCommand, buildTurnIntoMetadata } from '@/lib/signalIdeaActions';
import WorkTrail from '@/components/agents/WorkTrail';
import { useTrailRecords } from '@/hooks/useRecordTrail';
import { signalTrail } from '@/lib/agentExperience/trail';
import AskAgent from '@/components/agents/AskAgent';
import { useAskAgent } from '@/hooks/useAskAgent';
import { askSignalLisa, askSignalLyra, askSignalOrion } from '@/lib/agentExperience/asks';
import { resolveAgent } from '@/lib/agentResolver';
import { toSavedBrainView } from '@/lib/companyBrainView';
import { strategyDiscoveryUiEnabled } from '@/lib/strategyDiscovery';
import { strategyDiscoveryMockMode } from '@/lib/strategyDiscoveryMock';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useSignalAtlasRecord } from '@/hooks/useSignalAtlasRecord';
import { useStrategyDiscovery } from '@/components/discovery/useStrategyDiscovery';
import ReportBar, { type ReportNav } from '../dossier/ReportBar';
import ReportSection from '../dossier/ReportSection';
import SignalIntelligenceHeader from '../dossier/SignalIntelligenceHeader';
import IntelligenceMetricStrip from '../dossier/IntelligenceMetricStrip';
import IntelligenceBrief from '../dossier/IntelligenceBrief';
import SignalEvidenceCard from '../dossier/SignalEvidenceCard';
import CompanyFitChecklist from '../dossier/CompanyFitChecklist';
import AgentActionCard from '../dossier/AgentActionCard';
import QualificationPlanPanel from '../dossier/QualificationPlanPanel';
import SignalReviewActions from '../dossier/SignalReviewActions';
import type { CardReview } from './SignalRow';

interface Props {
  signal: FeedSignal;
  reviewStatus?: string | null;
  onReview?: (status: CardReview) => void | Promise<void>;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onClose?: () => void;
  nav?: ReportNav;
  /** The list this was opened from, when both share one panel. */
  back?: { label: string; onBack: () => void };
  /** The open tab is the page's, so moving through signals keeps comparing the same thing. */
  tab: ReportTab;
  onTab: (t: ReportTab) => void;
  /** False while another signal is on screen and this one is kept for its plan or run. */
  active?: boolean;
  /** A plan or run exists here that would be lost if this were unmounted. */
  onHold?: (id: string, hold: boolean) => void;
  /** False on a phone while a plan or run is open: the chat would replace it. */
  canAsk?: boolean;
}
export type ReportTab = 'overview' | 'evidence' | 'fit' | 'actions';
const TABS: Array<[ReportTab, string]> = [['overview', 'Overview'], ['evidence', 'Evidence'], ['fit', 'Company fit'], ['actions', 'Actions']];

export default function SignalIntelPanel({ signal, reviewStatus, onReview, expanded = false, onToggleExpand, onClose, nav, back, tab, onTab, active = true, onHold, canAsk = true }: Props) {
  const { workspaceId } = useWorkspace();
  const { data: brainRow } = useCompanyBrain();
  const qc = useQueryClient();
  const uid = useId();
  const [qualifying, setQualifying] = useState(false);
  const [past, setPast] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const tablist = useRef<HTMLDivElement>(null);
  const tabsTop = useRef<HTMLDivElement>(null);

  const v = useMemo(() => signalView(signal), [signal]);
  const headline = useMemo(() => signalHeadline(signal, v), [signal, v]);
  const savedBrain = useMemo(() => brainTexts(brainRow?.profile), [brainRow]);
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

  const passed = useTrailRecords({ drafts: true });
  const trail = canonical ? signalTrail({ signal: { id: v.id, detectedAt: signal.created_at, company: v.company, standing: null }, atlas, briefs: passed.briefs, drafts: passed.drafts }) : [];

  const sources = dossierSources(signal);
  const report = useMemo(() => signalReport(signal, savedBrain, v, headline), [signal, savedBrain, v, headline]);
  const facts = quotedFacts(signal);
  const fit = prospectFit(signal, atlas);
  const why = verificationExplanation(signal);

  const holding = flow.state !== 'idle' || !!flow.plan || !!flow.run;
  useEffect(() => { onHold?.(signal.id, holding); }, [onHold, signal.id, holding]);

  // Esc leaves the qualification first. Window capture runs before the sheet's own Escape handler.
  useEffect(() => {
    if (!qualifying || !active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const panel = body.current?.closest('[data-testid=radar-panel]');
      if (e.key !== 'Escape' || (panel && e.target instanceof Node && e.target !== document.body && !panel.contains(e.target))) return;
      e.preventDefault(); e.stopImmediatePropagation(); setQualifying(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [qualifying, active]);

  // The bar names the signal once its headline has scrolled away. Nothing changes height.
  const onScroll = () => {
    const el = body.current, h = el?.querySelector('.sd-title');
    if (el && h) setPast(h.getBoundingClientRect().bottom < el.getBoundingClientRect().top + 4);
  };
  // A new tab starts at its beginning, under the tabs. The marker is measured because the tabs themselves are sticky.
  const open = (t: ReportTab) => {
    onTab(t);
    const el = body.current, top = tabsTop.current?.offsetTop ?? 0;
    if (el && el.scrollTop > top) el.scrollTop = top;
  };
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([t]) => t === tab);
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault(); open(TABS[to][0]);
    tablist.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[to]?.focus();
  };
  const qualify = () => { setQualifying(true); if (body.current) body.current.scrollTop = 0; };
  const leave = () => { setQualifying(false); if (flow.run) onTab('fit'); if (body.current) body.current.scrollTop = 0; };

  // Each opens the chat with the question written; the person sends it. The signal's id goes with it.
  const ask = useAskAgent();
  const noAsk = canAsk ? null : 'Finish or close the open plan first: the chat would replace it on this screen.';
  const asked = { id: signal.id, title: v.title, company: v.company };
  const agent = (slug: string) => { const a = resolveAgent(slug); return { agent: a.name.toUpperCase(), role: a.role, avatar: a.image ?? null }; };
  const lisa = agent('lisa');
  const who = v.company ?? 'this company';
  const competitor = isCompetitorSignal(signal);
  const canDraft = v.actions.some((a) => a.kind === 'content_topic');
  const qualifyLabel = flow.run ? 'See the qualification' : flow.state !== 'idle' ? 'Qualification in progress' : atlas ? 'Qualify again' : 'Qualify this company';
  const noQualify = !discoveryOn ? 'ATLAS qualification is switched off in this app.' : v.isFixture ? 'Test fixtures are never sent to ATLAS.'
    : prospect?.tone === 'mismatch' ? 'LISA found a confirmed mismatch with your criteria, so ATLAS would refuse it.' : !v.company ? 'The signal does not identify a company.' : 'ATLAS starts only from signals in the current store.';

  return (
    <div className="sd" data-dossier-panel data-expanded={expanded} hidden={!active}>
      <ReportBar nav={nav} back={back?.label} onBack={back?.onBack} company={v.company} headline={v.company ? headline.short : headline.text} showTitle={past || qualifying} expanded={expanded} onToggleExpand={onToggleExpand} onClose={onClose}
        ask={canAsk && !qualifying && <AskAgent agent="lisa" ask={() => askSignalLisa(asked)} />} />

      <div className="sd-body" ref={body} onScroll={onScroll}>
        {qualifying && handoff ? (
          <>
            {!check.ok && <p className="sd-warn sd-warn--top" role="note">The server is likely to refuse this: {check.detail}</p>}
            <QualificationPlanPanel flow={flow} company={who} query={handoff.query} onBack={leave} onWorkbenchOpened={onClose} verdict={session} />
          </>
        ) : (
          <>
            <SignalIntelligenceHeader v={v} headline={headline} sourceType={sourceTypeLine(sources)} />
            <IntelligenceMetricStrip relevance={marketRelevance(signal, v)} confidence={eventConfidence(signal, v)} fit={fit} fixture={v.isFixture} fitState={session ? 'ready' : stored.status} />
            <div ref={tabsTop} aria-hidden />
            <div className="sd-tabs" role="tablist" aria-label="Signal intelligence" ref={tablist} onKeyDown={onTabKey}>
              {TABS.map(([id, label]) => (
                <button key={id} type="button" role="tab" id={`${uid}-${id}`} aria-controls={`${uid}-panel`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => open(id)}>
                  {label}{id === 'evidence' && sources.length > 0 && <span className="rd-count">{sources.length}</span>}
                </button>
              ))}
            </div>
            <div className="sd-panel" role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${tab}`} key={tab}>
              {tab === 'overview' && (
                <IntelligenceBrief v={v} report={report} sourceCount={sources.length} hasPassage={sources.some((s) => !!s.excerpt?.trim())} agentName={lisa.agent}
                  onQualify={handoff && !competitor && check.ok ? qualify : undefined} qualifyLabel={qualifyLabel} onShowEvidence={() => open('evidence')} onShowActions={() => open('actions')} />
              )}
              {tab === 'overview' && (trail.length > 1 || (canonical && passed.failed)) && (
                <ReportSection title="Who has worked on this" by="From recorded steps">
                  <WorkTrail steps={trail} label="Who has worked on this signal" />
                  {passed.failed && <p className="sd-quiet">Some records could not be read, so a brief or a draft may be missing here.</p>}
                </ReportSection>
              )}
              {tab === 'evidence' && (
                <div data-testid="signal-sources">
                  <ReportSection title="Verification">
                    <p className="sd-standing">{sourceStandingLine(sources)}</p>
                    {why && <p data-testid="verification-why">{sources.length > 0 ? why.replace(/^Confirmed by \d+ independent publishers\.\s*/, '') : why}</p>}
                    {sources.length > 0 && !sources.some((x) => x.title || x.publishedAt) && <p className="sd-quiet">Article titles and publication dates were not stored with {sources.length === 1 ? 'this source' : 'these sources'}.</p>}
                  </ReportSection>
                  {([['first_party', 'First-party announcement', 'The company about itself'], ['independent', 'Independent evidence', 'Publishers with no tie to it'], ['other', 'Other sources', 'Not counted as confirmation']] as const).map(([k, title, by]) => {
                    const rows = sources.filter((s) => s.standing === k);
                    return rows.length > 0 && <ReportSection key={k} title={title} by={by}>{rows.map((s) => <SignalEvidenceCard key={s.key} source={s} />)}</ReportSection>;
                  })}
                  {facts.length > 0 && (
                    <ReportSection title="Quoted facts" by="Read word for word by LISA">
                      <dl className="sd-rows">{facts.map((f) => <div key={f.field}><dt>{f.label}</dt><dd>{f.value}<q>{f.excerpt}</q></dd></div>)}</dl>
                    </ReportSection>
                  )}
                </div>
              )}
              {tab === 'fit' && (
                <>
                  {atlas && <p className="sd-verdict" data-tone={fit.tone} data-testid="atlas-verdict"><b>{fit.label}</b> {fit.detail}{session ? '. From the run you just made.' : '.'}</p>}
                  <CompanyFitChecklist rows={companyFit(signal, brain, atlas)} others={otherFindings(signal, atlas)} brainLoaded={!!brain} />
                  <ReportSection title="Next step" kind="action" label="Qualification">
                    <p>{atlas ? 'ATLAS has assessed this company.' : 'ATLAS has not qualified this company.'} {handoff ? 'It checks one company against these criteria. Nothing is bought until an owner or admin approves the plan.' : noQualify}</p>
                    {handoff && <button type="button" className="ag-btn ag-btn-secondary" onClick={qualify}>{qualifyLabel}</button>}
                  </ReportSection>
                </>
              )}
              {tab === 'actions' && (
                <>
                  <ul className="sd-actions" data-testid="signal-actions">
                    <AgentActionCard {...agent('atlas')} testId="action-atlas" primary title={`Qualify ${who}`} button={qualifyLabel} onAct={qualify} unavailable={handoff ? null : noQualify}
                      does="Checks the company against your criteria and records a verdict." needs={['Your approval', 'May use provider credits', 'New research']} note={check.ok ? null : `The server is likely to refuse this. ${check.detail}`} />
                    <AgentActionCard {...agent('orion')} unavailable={noAsk} testId="action-orion" title={competitor ? 'Review the competitor’s move' : 'Assess strategic relevance'} button="Ask ORION in chat"
                      does="Weighs this signal against your goals, from what is already recorded." needs={['No approval', 'No provider credits', 'No new research']}
                      onAct={() => ask(askSignalOrion(asked))} />
                    <AgentActionCard {...lisa} unavailable={noAsk} testId="action-lisa" title="Investigate the evidence" button={`Ask ${lisa.agent} in chat`}
                      does="Explains the verification, the gaps and what would settle them, from recorded signals." needs={['No approval', 'No provider credits', 'No new research']}
                      onAct={() => ask(askSignalLisa(asked))} />
                    {canDraft && (
                      <AgentActionCard {...agent('lyra')} unavailable={noAsk} testId="action-lyra" title="Draft a post about this event" button="Ask LYRA for a draft"
                        does="Writes a draft that cites the source. Nothing is published." needs={['You review the draft', 'No provider credits', 'No new research']}
                        onAct={() => ask(askSignalLyra(asked, buildTurnIntoCommand('post', { title: v.title, sourceUrl: v.sourceUrl }), buildTurnIntoMetadata('post', signal)))} />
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
