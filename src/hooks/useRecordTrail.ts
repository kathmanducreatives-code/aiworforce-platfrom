import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useContentDrafts } from '@/hooks/useContentDrafts';
import { fetchBriefHistory } from '@/lib/orion/executiveBrief';

/** ORION's stored briefs, shared with the dashboard's own read of them (same key, same query). */
export function useBriefHistory(enabled = true) {
  const { workspaceId } = useWorkspace();
  return useQuery({
    queryKey: ['orion-briefs', workspaceId], enabled: enabled && !!workspaceId, staleTime: 60_000,
    queryFn: () => fetchBriefHistory(supabase as never, workspaceId!),
  });
}

/** What the other specialists did with a record: the briefs and drafts that may name it. Reads only. */
export function useTrailRecords(want: { drafts: boolean }) {
  const { workspaceId } = useWorkspace();
  const briefs = useBriefHistory(), drafts = useContentDrafts(workspaceId, want.drafts);
  return { briefs: briefs.data ?? null, drafts: drafts.data ?? null, failed: briefs.isError || (want.drafts && drafts.isError) };
}

/** The signal a company was handed over from: its title and when LISA stored it. null when it cannot be read. */
export function useSourceSignal(signalId: string | null) {
  const { workspaceId } = useWorkspace();
  const q = useQuery({
    queryKey: ['trail-signal', workspaceId, signalId], enabled: !!workspaceId && !!signalId, staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('signal_events' as never).select('id, normalized_value, created_at')
        .eq('workspace_id', workspaceId!).eq('id', signalId!).maybeSingle();
      if (error) throw error;
      const row = data as unknown as { normalized_value: Record<string, unknown> | null; created_at: string | null } | null;
      const title = row?.normalized_value?.title;
      return row ? { title: typeof title === 'string' ? title : null, at: row.created_at } : null;
    },
  });
  return signalId ? { id: signalId, title: q.data?.title ?? null, at: q.data?.at ?? null } : null;
}
