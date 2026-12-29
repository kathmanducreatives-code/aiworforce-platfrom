import { useQuery } from '@tanstack/react-query';
import { listContentItems } from '@/lib/content/contentItems';

/** Posts and comments, newest first (a read; the Content page owns every change). Shared by the dashboard and the chat. */
export function useContentDrafts(workspaceId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['content-drafts', workspaceId],
    enabled: enabled && !!workspaceId,
    staleTime: 60_000,
    queryFn: async () => {
      const { items, error } = await listContentItems(workspaceId!);
      if (error) throw new Error(error);
      return items;
    },
  });
}
