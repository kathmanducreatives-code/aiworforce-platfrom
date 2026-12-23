// CHAT DESIGN HARNESS ONLY.
import type { ReactNode } from 'react';
const value = {
  workspaceId: '00000000-0000-4000-8000-0000000000ws', workspaceName: 'Northwind (preview)', workspaces: [],
  loading: false, role: 'owner', selectionReason: 'preview', setWorkspaceId: () => {}, refresh: async () => {},
};
export const WorkspaceProvider = ({ children }: { children: ReactNode }) => <>{children}</>;
export const useWorkspace = () => value as never;
export default value;
