// Which agents have a request waiting for a person: pending approvals, attributed by id the way the live agent
// status does it. An approval nobody can be named for lights no agent; Awaiting You still counts it.
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { fetchAgentSlugs, fetchTaskSlugs } from '@/lib/agent3d/liveSources';
import { attributeApprovals } from '@/lib/agent3d/visualState';
import type { DBApproval } from '@/lib/orchestration';

export function useAgentsNeedingYou(workspaceId: string | null, approvals: readonly DBApproval[]): ReadonlySet<string> {
  const waiting = !!workspaceId && approvals.length > 0;
  const agents = useQuery({ queryKey: ['agent-slugs', workspaceId], enabled: waiting, staleTime: 5 * 60_000, queryFn: () => fetchAgentSlugs(workspaceId as string) });
  const taskIds = useMemo(() => [...new Set(approvals.filter((a) => !a.agent_id && a.task_id).map((a) => a.task_id as string))].sort(), [approvals]);
  const tasks = useQuery({ queryKey: ['task-slugs', workspaceId, taskIds], enabled: waiting && taskIds.length > 0, staleTime: 5 * 60_000, queryFn: () => fetchTaskSlugs(taskIds) });
  return useMemo(() => new Set(
    attributeApprovals(approvals, agents.data ?? {}, tasks.data ?? {}).map((a) => (a.agentSlug ? lookupPublicAgent(a.agentSlug)?.id : null)).filter((x): x is NonNullable<typeof x> => !!x),
  ), [approvals, agents.data, tasks.data]);
}
