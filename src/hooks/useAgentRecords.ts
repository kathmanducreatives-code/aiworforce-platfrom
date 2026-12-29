import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useApprovals } from '@/hooks/useApprovals';
import { useContentDrafts } from '@/hooks/useContentDrafts';
import { useSignalFeed } from '@/hooks/useSignalFeed';
import { useLeadLibrary } from '@/hooks/leadLibrary/useLeadLibrary';
import { countByKey, deriveLeadDecisionState } from '@/lib/leadLibrary/leadDecisionState';
import { fetchBriefHistory } from '@/lib/orion/executiveBrief';
import { briefRecord, draftRecord, signalRecord, type AgentRecords } from '@/lib/agentExperience/records';

const SIGNAL_CAP = 100;

/**
 * The records one specialist's page draws on. Reads only, and only what that specialist's suggestions use: the
 * others stay `null` (not known), which the page treats as "do not mention it".
 */
export function useAgentRecords(agentId: string): AgentRecords {
  const { workspaceId } = useWorkspace();
  const orion = agentId === 'orion', lisa = agentId === 'lisa', lyra = agentId === 'lyra';
  const leads = useLeadLibrary();
  const { approvals, loading: approvalsLoading, error: approvalsError } = useApprovals(orion ? workspaceId : null);
  const { data: briefs } = useQuery({
    queryKey: ['orion-briefs', workspaceId], enabled: orion && !!workspaceId, staleTime: 60_000,
    queryFn: () => fetchBriefHistory(supabase as never, workspaceId!),
  });
  const { signals, loading: signalsLoading, error: signalsError } = useSignalFeed(lisa ? workspaceId : null, SIGNAL_CAP);
  const drafts = useContentDrafts(workspaceId, lyra);

  return useMemo(() => {
    const now = Date.now();
    const states = leads.data?.map(deriveLeadDecisionState);
    return {
      found: states ? countByKey(states, 'all') : null,
      qualified: states ? countByKey(states, 'qualified') : null,
      buyerReady: states ? countByKey(states, 'buyer_ready') : null,
      approvals: !orion || approvalsLoading || approvalsError ? null : approvals.length,
      brief: orion ? briefRecord(briefs?.[0]?.brief, now) : null,
      signals: signalRecord(!lisa || signalsLoading || signalsError ? null : signals.map((s) => ({ created_at: s.created_at, verified: s.show_by_default, title: s.title })), now, SIGNAL_CAP),
      drafts: lyra ? draftRecord(drafts.data) : null,
    };
  }, [leads.data, orion, lisa, lyra, approvals.length, approvalsLoading, approvalsError, briefs, signals, signalsLoading, signalsError, drafts.data]);
}
