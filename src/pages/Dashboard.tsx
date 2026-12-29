import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import { publishWorkforcePulse } from '@/lib/workforcePulse';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import { setComposerDraft } from '@/lib/chat/composerDraft';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { usePremiumDashboardData } from '@/components/dashboard/v2/usePremiumDashboardData';
import DashboardHeader from '@/components/dashboard/v2/DashboardHeader';
import DashboardComposer from '@/components/dashboard/v2/DashboardComposer';
import TeamStrip from '@/components/dashboard/v2/TeamStrip';
import BusinessIntelligence from '@/components/dashboard/v2/BusinessIntelligence';
import OnboardingStrip from '@/components/dashboard/v2/OnboardingStrip';
import { usePriorities } from '@/hooks/usePriorities';
import '@/components/dashboard/v2/premium-dashboard.css';
import '@/components/dashboard/v2/desk.css';

/** Hidden compatibility ids display as their department (registry PUBLIC_ALIASES). */
const DISPLAY_AGENT: Partial<Record<ActivityItem['agent'], ActivityItem['agent']>> = { pilot: 'orion', mira: 'lyra' };

/**
 * THE OVERVIEW, a daily desk: ask, see the team, then what needs you.
 *
 *   header (setup as a button, while any is left) · the ask box · the team in one row · priorities | brief and counts
 *
 * Every section reads the workspace's own records through the hooks the rest of
 * the app uses; nothing is sample data, nothing here starts work on its own.
 */
const Dashboard = () => {
  const data = usePremiumDashboardData();
  const { workspaceId } = data;
  const priorities = usePriorities(data);
  const activityFeed = useRecentActivity(workspaceId, 20);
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
  const [showFirstRun] = useState<boolean>(Boolean((location.state as { firstRun?: boolean } | null)?.firstRun));
  useEffect(() => {
    if (showFirstRun && location.state) navigate(location.pathname, { replace: true, state: null });
  }, [showFirstRun, location, navigate]);

  return (
    <div className="pd pd--desk ag-ws ag-emerald-canvas">
      <div className="pd__grid" data-tour="dashboard-main">
        <DashboardHeader priorities={priorities}><OnboardingStrip data={data} justFinished={showFirstRun} /></DashboardHeader>

        <div id="pd-composer"><DashboardComposer data={data} draft={draft} /></div>

        <TeamStrip data={data} />

        <BusinessIntelligence
          data={data} priorities={priorities} activity={activity} activityState={activityFeed.state} live={activityFeed.live}
          onRetryActivity={activityFeed.retry} onPlan={plan} onAskOrion={askOrion}
        />
      </div>
    </div>
  );
};

export default Dashboard;
