// ATLAS's saved verdict for ONE signal: the lead that names it (atlasLeadFilter), saved by the
// signal → ATLAS hand-off. Read-only, workspace-scoped, under the member's own RLS. A failed read is
// reported as a failure, never as "not assessed".
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { atlasLeadFilter, readAtlasLead, type AtlasRecord } from '@/lib/signalDossier';

export interface SignalAtlasState { record: AtlasRecord | null; status: 'loading' | 'ready' | 'unavailable' }

export function useSignalAtlasRecord(workspaceId: string | null, signalId: string | null): SignalAtlasState {
  const q = useQuery({
    queryKey: ['signal-atlas-record', workspaceId, signalId],
    enabled: !!workspaceId && !!signalId,
    staleTime: 30_000,
    queryFn: async (): Promise<AtlasRecord | null> => {
      const names = atlasLeadFilter(signalId!);
      if (!names) return null;
      const { data, error } = await supabase.from('lead_candidates' as never)
        .select('id, raw, updated_at, created_at').eq('workspace_id', workspaceId!).or(names)
        .order('updated_at', { ascending: false }).limit(5);
      if (error) throw error;
      for (const row of (data ?? []) as unknown as Array<{ raw: unknown; updated_at: string | null; created_at: string | null }>) {
        const r = readAtlasLead(row);
        if (r) return r;
      }
      return null;
    },
  });
  if (!workspaceId || !signalId) return { record: null, status: 'ready' };
  return { record: q.data ?? null, status: q.isError ? 'unavailable' : q.isPending ? 'loading' : 'ready' };
}
