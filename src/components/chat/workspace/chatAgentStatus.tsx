import { createContext, useContext, type ReactNode } from 'react';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useAgentVisualStates } from '@/hooks/useAgentVisualStates';
import { agentStatusOf, type AgentStatus } from '@/lib/agent3d/agentStatus';
import type { VisualAgentKey } from '@/lib/agent3d/visualState';

type Waiting = readonly { id: string; title: string }[];
const NONE: Waiting = [];
const Waits = createContext<(id: string) => Waiting>(() => NONE);
const Status = createContext<(id: string) => AgentStatus | null>(() => null);

/**
 * Each specialist's live status inside the chat: one read shared by the header, the welcome and the composer
 * area, from the same records as the dashboard's cards (tasks, approvals, plans, the reply being written).
 */
export function ChatAgentStatusProvider({ children }: { children: ReactNode }) {
  const { workspaceId } = useWorkspace();
  const { states, ready, failed, waiting } = useAgentVisualStates(workspaceId);
  return (
    <Status.Provider value={(id) => agentStatusOf(states[id as VisualAgentKey], failed ? 'failed' : ready ? 'ok' : 'loading')}>
      <Waits.Provider value={(id) => waiting[id as VisualAgentKey] ?? NONE}>{children}</Waits.Provider>
    </Status.Provider>
  );
}

/** null while the first read is in flight. */
export function useChatAgentStatus() { return useContext(Status); }
/** The requests a specialist is waiting on, longest wait first. */
export function useChatAgentWaiting() { return useContext(Waits); }
