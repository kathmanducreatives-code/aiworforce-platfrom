// DASHBOARD DESIGN HARNESS ONLY.
import type { ReactNode } from 'react';
const value = {
  workspaceId: '00000000-0000-4000-8000-0000000000ws', loading: false, error: null, retry: () => {},
  principal: { userId: 'preview-user', sessionId: 'preview-session' }, selectionReason: 'preview', selectWorkspace: () => {},
  workspaces: [{ workspace_id: '00000000-0000-4000-8000-0000000000ws', name: 'Northwind (preview)', role: 'owner', joined_at: null, owned: true, onboarding_completed: true }],
};
export const WorkspaceProvider = ({ children }: { children: ReactNode }) => <>{children}</>;
export const useWorkspace = () => value as never;
export default value;
