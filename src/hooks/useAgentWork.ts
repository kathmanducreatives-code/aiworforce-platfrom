import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { LEGACY_SLUG_TO_VISUAL, type VisualAgentKey } from '@/lib/agent3d/visualState';
import { latestWork, type WorkItem, type WorkRow } from '@/lib/agentExperience/work';

// scalar columns only: `tasks.result` can weigh hundreds of kilobytes (see liveSources.ts)
const COLUMNS = 'id,plan_id,agent_slug,description,status,started_at,finished_at,completed_at,updated_at,created_at';

/**
 * One specialist's latest recorded work. A read, repeated when its live status changes (`tone`), never on a
 * timer of its own. undefined while loading; null when it could not be read.
 */
export function useAgentWork(workspaceId: string | null, agent: string, tone: string | null): WorkItem[] | null | undefined {
  const slugs = [agent, ...Object.keys(LEGACY_SLUG_TO_VISUAL).filter((s) => LEGACY_SLUG_TO_VISUAL[s] === agent)];
  const q = useQuery({
    queryKey: ['agent-work', workspaceId, agent, tone], enabled: !!workspaceId, staleTime: 30_000, placeholderData: (prev, last) => (last?.queryKey[1] === workspaceId && last?.queryKey[2] === agent ? prev : undefined),
    queryFn: async () => {
      const { data, error } = await supabase.from('tasks').select(COLUMNS).eq('workspace_id', workspaceId!).in('agent_slug', slugs)
        .order('updated_at', { ascending: false }).limit(12);
      if (error) throw error;
      return latestWork((data ?? []) as unknown as WorkRow[], agent as VisualAgentKey, Date.now());
    },
  });
  return q.isError ? null : q.data;
}
