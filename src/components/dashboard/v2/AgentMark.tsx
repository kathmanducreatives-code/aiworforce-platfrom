// An agent as a small still face. Decoration: the name always stands next to it in words.
import AgentPortrait from '@/components/agents/AgentPortrait';
import { lookupPublicAgent } from '@/config/agentRegistry';

export default function AgentMark({ agent, size = 22 }: { agent: string | null | undefined; size?: number }) {
  const known = agent ? lookupPublicAgent(agent) : null;
  return known
    ? <AgentPortrait agentId={known.id} size={size} ring={false} decorative interactive={false} />
    : <span className="bi-mark" style={{ width: size, height: size }} aria-hidden>·</span>;
}
