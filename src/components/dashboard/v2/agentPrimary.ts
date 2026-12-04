import type { PublicAgentId } from '@/config/agentRegistry';

export interface Primary { label: string; route?: string; chat?: boolean }

/** Each agent's one primary action on its card. */
export function agentPrimary(id: PublicAgentId): Primary {
  switch (id) {
    case 'orion': return { label: 'Ask Orion', chat: true };
    case 'atlas': return { label: 'Lead Library', route: '/leads' };
    case 'lisa': return { label: 'Signals', route: '/signals' };
    case 'lyra': return { label: 'Content', route: '/content' };
    default: return { label: 'Open', route: '/agents' };
  }
}
