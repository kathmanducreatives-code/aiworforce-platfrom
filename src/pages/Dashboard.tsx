import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronDown, Sparkles, X } from 'lucide-react';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import { publishWorkforcePulse } from '@/lib/workforcePulse';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import CompanyBrainStrip from '@/components/workforce/CompanyBrainStrip';
import FirstRunHelper from '@/components/dashboard/FirstRunHelper';
import DashboardChecklist from '@/components/dashboard/DashboardChecklist';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { setComposerDraft } from '@/lib/chat/composerDraft';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { usePremiumDashboardData } from '@/components/dashboard/v2/usePremiumDashboardData';
import DashboardHeader from '@/components/dashboard/v2/DashboardHeader';
import DashboardComposer from '@/components/dashboard/v2/DashboardComposer';
import OrionExecutiveCard from '@/components/dashboard/v2/OrionExecutiveCard';
import DashboardAttention from '@/components/dashboard/v2/DashboardAttention';
import WorkforceGrid from '@/components/dashboard/v2/WorkforceGrid';
import GrowthIntelligence from '@/components/dashboard/v2/GrowthIntelligence';
import '@/components/dashboard/v2/premium-dashboard.css';

/** Hidden compatibility ids display as their department (registry PUBLIC_ALIASES). */
const DISPLAY_AGENT: Partial<Record<ActivityItem['agent'], ActivityItem['agent']>> = { pilot: 'orion', mira: 'lyra' };

/**
 * THE DASHBOARD — a business-intelligence command center.
 *
 *   First viewport: A header · F the four agents (large portraits) · B the workforce composer
 *   Below the fold: D ORION (what matters) · E what needs you (compact) ·
 *                   Growth Intelligence (what is happening: leads · signals · workflows | activity) · Ask Orion
 *
 * Every section reads the workspace's own records through the hooks the rest of
 * the app uses; nothing is sample data, nothing here starts work on its own.
 */
const Dashboard = () => {
  const data = usePremiumDashboardData();
  const { workspaceId } = data;
  const activityFeed = useRecentActivity(workspaceId, 8);
  const activity = useMemo(
    () => activityFeed.items.map((i) => (DISPLAY_AGENT[i.agent] ? { ...i, agent: DISPLAY_AGENT[i.agent]! } : i)),
    [activityFeed.items],
  );

  // Share the live signal count the command bar reacts to on other pages (workforcePulse.ts).
  const signals24h = data.signals?.last24h ?? 0;
  useEffect(() => {
    if (workspaceId && !data.signalFeed.loading) publishWorkforcePulse({ workspaceId, signals24h });
  }, [workspaceId, data.signalFeed.loading, signals24h]);

  const [draft, setDraft] = useState<{ text: string; nonce: number } | null>(null);
  const plan = (text: string) => {
    setDraft((d) => ({ text, nonce: (d?.nonce ?? 0) + 1 }));
    document.getElementById('pd-composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const [briefSignal, setBriefSignal] = useState(0);
  const chat = useChatWorkspace();

  // Ask Orion: the SAME hand-off the composer uses — Workforce Chat opens with Orion chosen and a question
  // that carries the numbers on screen, prefilled and focused. Nothing is sent until the person sends it.
  const askOrion = () => {
    const f = data.funnel;
    const facts = [
      f ? `${f.discovered} accounts in the Lead Library, ${f.qualified} qualified, ${f.contacted} contacted` : null,
      data.signals ? `${data.signals.total}${data.signals.capped ? '+' : ''} buying signals recorded (${data.signals.verified} verified)` : null,
      data.workflows.sample ? `${data.workflows.active} active and ${data.workflows.completed} completed workflows` : null,
      data.approvals.length ? `${data.approvals.length} approvals waiting` : null,
    ].filter(Boolean).join('; ');
    const text = `Looking at my growth intelligence${facts ? ` (${facts})` : ''}: what matters most right now, and what should I do next?`;
    // A fresh Orion view (as the Orion card's own "Ask Orion" opens), never whichever thread was open last.
    chat.setView({ kind: 'agent', slug: 'orion' });
    setComposerDraft({ agent: 'orion' });
    setDraft((d) => ({ text, nonce: (d?.nonce ?? 0) + 1 }));
  };

  const location = useLocation();
  const navigate = useNavigate();
  const [showFirstRun, setShowFirstRun] = useState<boolean>(Boolean((location.state as { firstRun?: boolean } | null)?.firstRun));
  useEffect(() => {
    if (showFirstRun && location.state) navigate(location.pathname, { replace: true, state: null });
  }, [showFirstRun, location, navigate]);

  return (
    <div className="pd ag-ws ag-emerald-canvas">
      {/* One shared light: a flowing emerald ribbon behind the hero; it fades out before the sections below. */}
      <div className="pd__grid" data-tour="dashboard-main">
        {/* ── First viewport: who works for you, and the one place to ask them ── */}
        <DashboardHeader data={data} />

        <WorkforceGrid data={data} />

        <div id="pd-composer"><DashboardComposer data={data} draft={draft} /></div>

        {/* a quiet cue that the business intelligence continues below */}
        <button type="button" className="pd-scroll-cue" onClick={() => document.getElementById('pd-intel')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}>
          Business intelligence <ChevronDown size={14} aria-hidden />
        </button>

        {(showFirstRun || (!data.brainLoading && !data.brainReady)) && (
          <div>
            {showFirstRun && (
              <div className="pd-card ag-emerald-glass ag-emerald-glass--elevated flex items-start gap-3 mb-4" role="status">
                <Sparkles className="h-4 w-4 mt-0.5 shrink-0 text-[var(--ag-accent)]" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="pd-card-title">Welcome to your AI workforce.</div>
                  <div className="pd-body mt-0.5">Your Company Brain is ready. Orion will walk you through how Agentory works — skip anytime.</div>
                </div>
                <button type="button" onClick={() => setShowFirstRun(false)} aria-label="Dismiss" className="pd-link"><X className="h-4 w-4" /></button>
              </div>
            )}
            <CompanyBrainStrip visible={!data.brainLoading && !data.brainReady} />
          </div>
        )}

        {/* ── Below the fold: business intelligence, an editorial page — open headings and hairlines, no stacked cards.
             Priority order: what ORION says → what needs you → what is happening. ── */}
        <div id="pd-intel" className="pd-intel">
          <OrionExecutiveCard data={data} generateSignal={briefSignal} />
        </div>

        <section className="pd-sec" aria-labelledby="pd-attn-title">
          <header className="pd-sec__head"><h2 id="pd-attn-title" className="pd-sec__title">Attention &amp; recommended actions</h2></header>
          <DashboardAttention data={data} onPlan={plan} onGenerateBrief={() => setBriefSignal((n) => n + 1)} />
        </section>

        {/* Onboarding helpers keep their own visibility rules (each renders nothing once done or dismissed). */}
        <div className="pd-helpers empty:hidden"><FirstRunHelper /><DashboardChecklist /></div>

        <GrowthIntelligence data={data} activity={activity} activityState={activityFeed.state} live={activityFeed.live} onRetry={activityFeed.retry} />

        <div className="pd-ask">
          <button type="button" className="pd-ask__btn" onClick={askOrion} disabled={!workspaceId}>
            <AgentPortrait agentId="orion" size={20} decorative interactive={false} />
            <span>Ask Orion about these numbers</span>
            <ArrowRight size={14} aria-hidden />
          </button>
          <span className="pd-meta">Opens Workforce Chat with a prepared question — nothing is sent until you press Send.</span>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
