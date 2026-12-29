import { createContext, useContext, type ReactNode } from 'react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useAgentVisualStates } from '@/hooks/useAgentVisualStates';
import { agentStatusOf, type AgentStatus } from '@/lib/agent3d/agentStatus';
import type { VisualAgentKey } from '@/lib/agent3d/visualState';

const Status = createContext<(id: string) => AgentStatus | null>(() => null);

/**
 * Each specialist's live status inside the chat: one read shared by the header, the welcome and the composer
 * area, from the same records as the dashboard's cards (tasks, approvals, plans, the reply being written).
 */
export function ChatAgentStatusProvider({ children }: { children: ReactNode }) {
  const { workspaceId } = useWorkspace();
  const { states, ready, failed } = useAgentVisualStates(workspaceId);
  return (
    <Status.Provider value={(id) => agentStatusOf(states[id as VisualAgentKey], failed ? 'failed' : ready ? 'ok' : 'loading')}>
      {children}
    </Status.Provider>
  );
}

/** null while the first read is in flight. */
export function useChatAgentStatus() { return useContext(Status); }
