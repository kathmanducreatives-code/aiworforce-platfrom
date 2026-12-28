// The first workflow recommended from the Company Brain, and the one way to start it: a page entry into the
// workforce chat, which shows its own costed Start card. Nothing here approves or pays for anything.
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AGENT_BY_ID } from '@/data/agentProfiles';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useProductTour } from '@/hooks/useProductTour';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { sendAgentCommand } from '@/lib/agentCommand';
import { workflowBrainValues } from '@/lib/workflows/brainTargetingDefaults';
import { workflowLaunchCommand } from '@/lib/workflows/launch';
import { recommendFirstMove } from '@/lib/workflows/recommend';
import { recordRun, summarizeInputs } from '@/lib/workflows/recentRuns';
import { WORKFLOWS } from '@/lib/workflows/registry';

function getDefaultWorkflowValues(workflowId: string, profile: unknown) {
  const p = (profile ?? {}) as { company?: { website_url?: string }; competitors?: { known?: string[] } };
  const company = p.company ?? {};
  const competitors = p.competitors ?? {};

  switch (workflowId) {
    case 'find_hiring_signal_accounts':
      return { role: 'GTM', count: 5, strictness: 'flexible', ...workflowBrainValues(workflowId, profile as never) };
    case 'find_icp_accounts':
      return { count: 5, ...workflowBrainValues(workflowId, profile as never) };
    case 'draft_outreach':
      return {
        source: 'workbench',
        channel: 'email',
        tone: 'founder-led',
        goal: 'start conversation',
      };
    case 'linkedin_post_from_signals':
      return {
        topic: '',
        style: 'tactical insight',
        length: 'short',
      };
    case 'website_audit':
      return {
        url: company.website_url || 'https://example.com',
        type: 'conversion',
        depth: 'quick',
      };
    case 'research_company':
      return {
        domain: company.website_url || 'example.com',
        focus: 'positioning',
      };
    case 'competitor_snapshot':
      return {
        domain: competitors.known?.[0] || 'competitor.com',
      };
    case 'daily_workforce_briefing':
      return {
        range: 'today',
      };
    default:
      return {};
  }
}

export function useFirstWorkflow() {
  const { data } = useCompanyBrain();
  const { workspaceId } = useWorkspace();
  const { state, dismissFirstRunHelper, loading } = useProductTour();
  const [running, setRunning] = useState(false);
  const firstMove = useMemo(() => recommendFirstMove(data?.profile), [data?.profile]);
  const values = useMemo(() => (firstMove?.workflowId ? getDefaultWorkflowValues(firstMove.workflowId, data?.profile) : {}), [firstMove, data?.profile]);
  const inputsSummary = useMemo(() => summarizeInputs(values) || '—', [values]);

  const run = async () => {
    if (!workspaceId) {
      toast.error('No workspace selected');
      return;
    }
    const wf = WORKFLOWS.find((w) => w.id === firstMove.workflowId);
    if (!wf) {
      toast.error('Recommended workflow not found');
      return;
    }
    setRunning(true);
    const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    // A PAGE ENTRY: starts its own conversation (a new workspace has none) and opens the chat on
    // it. Not an approval — discovery shows its costed Start card first (lib/workflows/launch.ts).
    const cmd = workflowLaunchCommand(wf, values, 'first_run_helper', runId);
    recordRun({
      id: runId,
      workflowId: wf.id,
      workflowTitle: wf.title,
      category: wf.category,
      agents: wf.agents,
      inputSummary: inputsSummary,
      status: 'running',
      createdAt: Date.now(),
    });
    try {
      const ok = await sendAgentCommand(cmd.text, {
        success: `${wf.title} sent to ${AGENT_BY_ID[wf.primaryAgent]?.name || 'Orion'} — review and start it in the chat`,
        action_source: cmd.action_source,
        metadata: cmd.metadata,
      });
      if (ok) dismissFirstRunHelper();
    } finally {
      setRunning(false);
    }
  };

  const askOrion = () => {
    window.dispatchEvent(new CustomEvent('chat:prefill', { detail: { text: `Orion, help me get started with my ${firstMove.workflowName} workflow.` } }));
  };

  /** Offered only once the Company Brain is ready, and until it is run or skipped. */
  const offered = !loading && !!data?.onboarding_completed && !state.first_run_helper_dismissed;
  const team = [...new Set(firstMove.agentTeam.map((a) => AGENT_BY_ID[a]?.name || a))].join(', then ');
  return { firstMove, inputsSummary, team, running, run, askOrion, offered, skip: dismissFirstRunHelper };
}
