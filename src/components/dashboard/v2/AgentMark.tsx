// An agent as a quiet letter. "L" is Lisa or Lyra, so the name always stands next to it.
import { lookupPublicAgent } from '@/config/agentRegistry';

export default function AgentMark({ agent }: { agent: string | null | undefined }) {
  const name = agent ? lookupPublicAgent(agent)?.name : null;
  return <span className="bi-mark" aria-hidden>{name ? name[0] : '·'}</span>;
}
