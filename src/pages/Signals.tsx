// Signals · Market Intelligence (Midnight Emerald redesign).
// Three views — Signal feed (default), Monitoring, Scan history — with one contextual panel at a time
// (signal intelligence, plan detail, or LISA). The same hooks, filters, review writes, monitoring
// decisions, Run once and radar scan as before the redesign; only the presentation changed.

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, MessageSquare, Radar, Settings2 } from 'lucide-react';
import { toast } from 'sonner';
import '@/components/signals/radar/radar.css';
import EditRadarDrawer from '@/components/signals/EditRadarDrawer';
import SituationStrip from '@/components/signals/SituationStrip';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useSignalFeed } from '@/hooks/useSignalFeed';
import { useSignalReviews } from '@/hooks/useSignalReviews';
import { useMonitoringPlans } from '@/hooks/useMonitoringPlans';
import { useDepartmentAgentStatus } from '@/hooks/useDepartmentAgentStatus';
import { deriveRadarBrief, type BriefSignal } from '@/lib/radarBrief';
import { isFixtureFeedSignal, matchesCategory, matchesReview, signalCounters, signalTab, type ReviewFilter, type SignalCategoryFilter } from '@/lib/signalCardView';
import { radarScanOutcome } from '@/lib/radarScanOutcome';
import { brainTexts } from '@/lib/editorialText';
import { resolveAgent } from '@/lib/agentResolver';
import type { FeedSignal } from '@/lib/signalFeedModel';
import SignalFeedView, { type PrimaryTab } from '@/components/signals/radar/SignalFeedView';
import SignalIntelPanel, { type ReportTab } from '@/components/signals/radar/SignalIntelPanel';
import MonitoringView from '@/components/signals/radar/MonitoringView';
import PlanDetailPanel from '@/components/signals/radar/PlanDetailPanel';
import ScanHistoryView from '@/components/signals/radar/ScanHistoryView';
import LisaPanel from '@/components/signals/radar/LisaPanel';
import DockPanel, { DESK_MIN_WIDTH, useDockable } from '@/components/signals/radar/DockPanel';
import DossierPanel from '@/components/signals/dossier/DossierPanel';
import IntelligenceDesk from '@/components/signals/dossier/IntelligenceDesk';
import { usePlanActions, useProviderStatus, useScanRuns } from '@/components/signals/radar/useRadarOps';
import type { CardReview } from '@/components/signals/radar/SignalRow';

type View = 'feed' | 'monitoring' | 'history';
type Panel = { kind: 'signal'; id: string } | { kind: 'plan'; id: string } | { kind: 'lisa' } | null;

// One classifier for tabs, counters and filters (lib/signalCardView.ts), so they cannot disagree.
function matchesPrimary(s: FeedSignal, tab: PrimaryTab): boolean {
  return tab === 'today' || signalTab(s) === tab;
}

export default function Signals() {
  const { workspaceId } = useWorkspace();
  const { data: brainData, refresh: refreshBrain } = useCompanyBrain();
  const { signals, clusters, relevance, loading, error, runRadarScan, scanning, refresh: refreshFeed } = useSignalFeed(workspaceId);
  const { reviewsBySignal, setReview } = useSignalReviews(workspaceId);
  const monitoring = useMonitoringPlans(workspaceId);
  const lisaStatus = useDepartmentAgentStatus(workspaceId, 'lisa');
  const providerStatus = useProviderStatus(workspaceId);
  const { runs, reload: reloadRuns } = useScanRuns(workspaceId);
  // The canonical Signals agent is LISA (agentRegistry / departments.ts). Legacy 'scout' is ATLAS.
  const lisa = resolveAgent('lisa');
  const planOps = usePlanActions({
    workspaceId, monitoring, agentName: lisa.name, reloadRuns,
    onRunComplete: () => { void refreshFeed(); void monitoring.refresh(); },
  });

  const [params, setParams] = useSearchParams();
  const view = ((['feed', 'monitoring', 'history'] as const).find((v) => v === params.get('view')) ?? 'feed') as View;
  const [panel, setPanel] = useState<Panel>(null);
  const setView = (v: View) => { const n = new URLSearchParams(params); if (v === 'feed') n.delete('view'); else n.set('view', v); setParams(n, { replace: true }); setPanel((p) => (p?.kind === 'lisa' ? p : null)); };

  const [tab, setTab] = useState<PrimaryTab>('today');
  const [category, setCategory] = useState<SignalCategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [showUnverified, setShowUnverified] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [editRadarOpen, setEditRadarOpen] = useState(false);
  const docked = useDockable();
  const wide = useDockable(DESK_MIN_WIDTH);
  const [expanded, setExpanded] = useState(false);
  const [reportTab, setReportTab] = useState<ReportTab>('overview');
  // Signals whose qualification has a plan or a run stay mounted while others are read.
  const [held, setHeld] = useState<string[]>([]);
  const hold = useCallback((id: string, on: boolean) => setHeld((h) => (h.includes(id) === on ? h : on ? [...h, id] : h.filter((x) => x !== id))), []);
  // The desk replaces the feed on screen. Closing it returns to the same place in the feed, on the same row.
  const root = useRef<HTMLDivElement>(null);
  const place = useRef(0);
  const refocus = useRef<{ id: string } | { step: 'Next' | 'Previous' } | null>(null);
  const scroller = () => {
    let el: Element | null = root.current;
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    return el ?? document.scrollingElement!;
  };
  const closePanel = useCallback(() => setPanel(null), []);
  const openSignal = (id: string) => { if (panel?.kind !== 'signal') place.current = scroller().scrollTop; setPanel({ kind: 'signal', id }); };
  const closeSignal = () => {
    if (panel?.kind === 'signal') refocus.current = { id: panel.id };
    setExpanded(false); setReportTab('overview'); setHeld([]); setPanel(null);
  };
  const deskOpen = wide && panel?.kind === 'signal' && signals.some((s) => s.id === panel.id);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (deskOpen !== wasOpen.current) { wasOpen.current = deskOpen; scroller().scrollTo({ top: deskOpen ? 0 : place.current, behavior: 'instant' }); }
    const f = refocus.current; refocus.current = null;
    if (!f) return;
    const at = 'id' in f ? `[data-signal-id="${CSS.escape(f.id)}"] .rd-link` : `.sd:not([hidden]) [aria-label="${f.step} signal"]`;
    const el = root.current?.querySelector<HTMLElement>(at) ?? (('step' in f) ? document.querySelector<HTMLElement>(at) : null);
    el?.focus({ preventScroll: true });
  }, [deskOpen, panel]);

  const savedBrain = useMemo(() => brainTexts(brainData?.profile), [brainData]);
  const metrics = useMemo(() => {
    const c = signalCounters(signals, (id) => reviewsBySignal[id]?.status ?? null);
    return [
      { label: 'Verified signals', value: c.verified },
      { label: 'Hiring', value: c.hiring },
      { label: 'Competitor', value: c.competitor },
      { label: 'Reviewed', value: c.reviewed },
    ];
  }, [signals, reviewsBySignal]);

  const brief = useMemo(() => {
    // Synthetic fixtures are never a priority in the brief: they are not market evidence.
    const briefSignals: BriefSignal[] = signals.filter((s) => !isFixtureFeedSignal(s)).map((s) => ({
      signal_type: s.signal_type, title: s.title, score: s.fit_score ?? 0, verified: s.show_by_default,
      recommended_action: s.next_action ?? s.reason ?? null, company: s.account_name ?? null,
    }));
    return deriveRadarBrief(briefSignals, []);
  }, [signals]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return signals.filter((s) => {
      if (!showUnverified && !s.show_by_default) return false;
      if (!matchesPrimary(s, tab)) return false;
      if (!matchesCategory(s, category)) return false;
      if (q) {
        const raw = (s.raw ?? {}) as Record<string, unknown>;
        const l = (raw.lisa ?? {}) as { company?: { name?: string } };
        const hay = `${s.title} ${s.description ?? ''} ${s.account_name ?? ''} ${l.company?.name ?? ''} ${raw.subject_key ?? ''} ${s.source_url ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (!matchesReview(reviewsBySignal[s.id]?.status ?? null, reviewFilter)) return false;
      return true;
    });
  }, [signals, tab, category, query, showUnverified, reviewsBySignal, reviewFilter]);

  const resetFilters = () => { setTab('today'); setCategory('all'); setQuery(''); setShowUnverified(false); setReviewFilter('all'); };

  const onSetReview = async (id: string, st: CardReview) => {
    try { await setReview(id, st); toast.success(st === 'ignored' ? 'Signal ignored' : st === 'saved' ? 'Signal saved' : 'Marked reviewed'); }
    catch (e) { toast.error('Review not saved', { description: e instanceof Error ? e.message : 'Nothing was changed.' }); }
  };

  // An honest result: "nothing ran" when no source is configured — never "added 0".
  const handleRunScan = async () => {
    try {
      const res = await runRadarScan({ mode: 'default' });
      const out = radarScanOutcome(res, lisa.name);
      if (out.kind === 'nothing_ran') toast.warning('Scan did not run', { description: out.message });
      else if (out.kind === 'added') toast.success(out.message);
      else toast.message(out.message);
    } catch (e) {
      toast.error('Radar scan failed', { description: e instanceof Error ? e.message : 'Nothing was saved. Try again.' });
    }
  };

  const awaiting = monitoring.plans.filter((p) => p.status === 'draft').length;
  const planCount = monitoring.plans.filter((p) => p.status !== 'rejected').length;
  const panelSignal = panel?.kind === 'signal' ? signals.find((s) => s.id === panel.id) ?? null : null;
  const panelPlan = panel?.kind === 'plan' ? monitoring.plans.find((p) => p.id === panel.id) ?? null : null;
  const panelOpen = !!(panelPlan || panel?.kind === 'lisa');
  const panelLabel = panel?.kind === 'lisa' ? `${lisa.name} chat` : 'Monitoring plan';

  const at = panelSignal ? filtered.findIndex((s) => s.id === panelSignal.id) : -1;
  const step = (to: number, dir: 'Next' | 'Previous') => (filtered[to] && filtered[to].id !== panelSignal?.id ? () => { refocus.current = { step: dir }; openSignal(filtered[to].id); } : undefined);
  const nav = { position: at < 0 ? null : at + 1, total: filtered.length, onPrev: at > 0 ? step(at - 1, 'Previous') : undefined, onNext: step(at + 1, 'Next') };
  const reports = panelSignal ? signals.filter((s) => s.id === panelSignal.id || held.includes(s.id)) : [];
  const report = reports.map((s) => (
    <SignalIntelPanel key={s.id} signal={s} active={s.id === panelSignal?.id} reviewStatus={reviewsBySignal[s.id]?.status ?? null} onReview={(st) => onSetReview(s.id, st)}
      nav={nav} tab={reportTab} onTab={setReportTab} onHold={hold} expanded={wide && expanded} onToggleExpand={wide ? () => setExpanded((x) => !x) : undefined} onClose={closeSignal} />
  ));

  const actions = (
    <div className="rd-head__actions">
      <button className="ag-btn ag-btn-secondary" aria-pressed={panel?.kind === 'lisa'} onClick={() => { if (panelSignal) closeSignal(); setPanel(panel?.kind === 'lisa' ? null : { kind: 'lisa' }); }}>
        <MessageSquare className="h-3.5 w-3.5" /> Ask {lisa.name}
      </button>
      <button className="ag-btn ag-btn-secondary" onClick={() => setEditRadarOpen(true)}><Settings2 className="h-3.5 w-3.5" /> Edit radar</button>
      <button className="ag-btn ag-btn-primary" onClick={() => void handleRunScan()} disabled={scanning}>
        {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}{scanning ? 'Scanning…' : 'Run radar scan'}
      </button>
    </div>
  );
  const views = (
    <div className="rd-views" role="tablist" aria-label="Signals views">
      <button role="tab" className="rd-view" aria-selected={view === 'feed'} onClick={() => setView('feed')}>Signal feed{!loading && !(error && signals.length === 0) && <span className="rd-count">{filtered.length}</span>}</button>
      <button role="tab" className="rd-view" aria-selected={view === 'monitoring'} onClick={() => setView('monitoring')}>
        Monitoring{awaiting > 0 ? <span className="rd-count rd-count--attn" title={`${awaiting} awaiting approval`}>{awaiting} to review</span> : planCount > 0 ? <span className="rd-count">{planCount}</span> : null}
      </button>
      <button role="tab" className="rd-view" aria-selected={view === 'history'} onClick={() => setView('history')}>Scan history{runs && runs.length > 0 ? <span className="rd-count">{runs.length}</span> : null}</button>
    </div>
  );
  const feed = (
    <SignalFeedView compact={deskOpen} savedBrain={savedBrain}
      agentName={lisa.name} agentAvatar={lisa.image ?? ''}
      signals={signals} filtered={filtered} loading={loading} error={error ?? null}
      brief={brief} activeMonitoring={monitoring.available ? monitoring.activeCount : null} fixtureCount={signals.filter(isFixtureFeedSignal).length}
      tab={tab} onTab={setTab} query={query} onQuery={setQuery} category={category} onCategory={setCategory}
      review={reviewFilter} onReview={setReviewFilter} showUnverified={showUnverified} onShowUnverified={setShowUnverified}
      onReset={resetFilters} reviewStatusOf={(id) => reviewsBySignal[id]?.status ?? null} onSetReview={onSetReview}
      selectedId={panel?.kind === 'signal' ? panel.id : null} onOpen={openSignal}
      scanning={scanning} onRunScan={() => void handleRunScan()}
      situations={<SituationStrip clusters={clusters} relevance={relevance} onFocus={(c) => setQuery(c.subject_key ?? '')} />}
    />
  );

  return (
    <div ref={root} className="rd flex items-start">
      {deskOpen && panelSignal ? (
        <IntelligenceDesk selectedId={panelSignal.id} expanded={expanded} onExpanded={setExpanded} onClose={closeSignal}
          bar={<><h1>Market Intelligence</h1>{views}{actions}</>} inbox={feed}>
          {report}
        </IntelligenceDesk>
      ) : (
      <div className="min-w-0 flex-1"><div className="rd-page">
        <header className="rd-head">
          <div className="min-w-0">
            <h1 className="rd-head__title">Market Intelligence</h1>
            <p className="rd-head__sub">
              <span>Discover what is changing across your target market.</span>
              <span className="rd-sep rd-hide-sm" aria-hidden />
              <span className="rd-agent" title={`${lisa.name} · ${lisa.role}`}>
                {lisa.image ? <img src={lisa.image} alt="" /> : null}
                Company Brain Radar · {lisa.name}{lisaStatus ? <> · {lisaStatus}</> : null}
              </span>
            </p>
          </div>
          {actions}
        </header>

        <ul className="rd-metrics" aria-label="Signal metrics">
          {metrics.map((m) => <li key={m.label} className="rd-metric"><span className="rd-metric__v">{loading || (error && signals.length === 0) ? '—' : m.value}</span><span className="rd-metric__l">{m.label}</span></li>)}
        </ul>

        {views}

        <div role="tabpanel">
            {view === 'feed' && feed}
            {view === 'monitoring' && (
              <MonitoringView plans={monitoring.plans} available={monitoring.available} status={providerStatus} agentName={lisa.name}
                selectedId={panel?.kind === 'plan' ? panel.id : null} onSelect={(id) => setPanel({ kind: 'plan', id })} onAskLisa={() => setPanel({ kind: 'lisa' })} />
            )}
            {view === 'history' && <ScanHistoryView runs={runs} fixtureMode={providerStatus?.mode === 'fixture'} />}
        </div>
      </div></div>
      )}

      {!wide && <DossierPanel open={!!panelSignal} onClose={closeSignal}>{report}</DossierPanel>}

      <DockPanel open={panelOpen} onClose={closePanel} label={panelLabel} docked={docked} width={panel?.kind === 'lisa' ? 400 : 480} testId="radar-panel">
        {panelPlan && <PlanDetailPanel key={panelPlan.id} plan={panelPlan} status={providerStatus} agentName={lisa.name} busy={planOps.busy} onDecide={(p, d) => void planOps.act(p, d)} onRunOnce={(p) => void planOps.runOnce(p)} />}
        {panel?.kind === 'lisa' && <LisaPanel agentName={lisa.name} agentRole={lisa.role} agentAvatar={lisa.image ?? ''} agentStatus={lisaStatus} />}
      </DockPanel>

      <EditRadarDrawer
        open={editRadarOpen}
        onOpenChange={setEditRadarOpen}
        workspaceId={workspaceId}
        brainProfile={(brainData?.profile as Parameters<typeof EditRadarDrawer>[0]["brainProfile"]) ?? null}
        brainUpdatedAt={brainData?.updated_at ?? null}
        onSaved={() => { void refreshBrain(); toast.success('Radar preferences saved'); }}
      />
    </div>
  );
}
