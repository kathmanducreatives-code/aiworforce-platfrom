import AgentPortrait from './AgentPortrait';
import { AgentWorkEffect, type AgentEffectType } from './AgentWorkEffect';
import { dashboardPortrait } from '@/components/dashboard/v2/dashboardPortraits';
import { lookupPublicAgent } from '@/config/agentRegistry';

const effects: Record<string, AgentEffectType> = { orion: 'pipeline', atlas: 'analysis', lisa: 'research', lyra: 'content' };

/** The agent's one canonical portrait (AgentPortrait) with the card's work effect. Never a second set of faces. */
export function AgentCardPortrait({ id, name, src, role, stage = false }: { id: string; name: string; src?: string; role: string; stage?: boolean }) {
  const effect = effects[id] ?? (/content|scrib|writ/i.test(role) ? 'content' : /research|signal/i.test(role) ? 'research' : /outreach|message/i.test(role) ? 'outreach' : /analy|account/i.test(role) ? 'analysis' : 'pipeline');
  if (stage) {
    const known = lookupPublicAgent(id);
    return <div className="team-agent__portrait-stage" aria-hidden="true">
      <AgentWorkEffect type={effect} />
      <img className="team-agent__cutout" src={(known && dashboardPortrait(known.id)) ?? src} alt="" loading="lazy" decoding="async" draggable={false} />
    </div>;
  }
  return <span className="agent-card-portrait">
    <AgentWorkEffect type={effect} />
    <AgentPortrait agentId={id} name={name} src={src} size={72} shape="squircle" interactive={false} decorative />
  </span>;
}
