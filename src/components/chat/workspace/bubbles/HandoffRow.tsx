import { useAgents } from '@/hooks/useAgents';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { profileById } from '@/lib/agentDeptIndex';
import { cn } from '@/lib/utils';
import { deptRing, deptText } from '@/data/agentProfiles';
import ParticleTrail from '../effects/ParticleTrail';
import AgentPortrait from '@/components/agents/AgentPortrait';

interface Props {
  fromAgentId: string | null;
  toAgentId: string | null;
}

export default function HandoffRow({ fromAgentId, toAgentId }: Props) {
  const { workspaceId } = useWorkspace();
  const { agents } = useAgents(workspaceId);
  const from = profileById(agents, fromAgentId);
  const to = profileById(agents, toAgentId);

  const Avatar = ({ p }: { p: ReturnType<typeof profileById> }) => (
    <div className={cn(
      'h-7 w-7 rounded-full ring-2 overflow-hidden bg-card border border-border/60',
      p ? deptRing[p.department] : 'ring-border',
    )}>
      {p?.image ? <AgentPortrait agentId={p.id} name={p.name} src={p.image} ring={false} decorative interactive={false} /> : null}
    </div>
  );

  return (
    <div className="flex items-center justify-center gap-2 py-2">
      <Avatar p={from} />
      <ParticleTrail count={4} />
      <Avatar p={to} />
      <span className="ml-2 text-[12px] text-muted-foreground">
        <span className={from ? deptText[from.department] : ''}>{from?.name ?? '?'}</span>
        {' handed off to '}
        <span className={to ? deptText[to.department] : ''}>{to?.name ?? '?'}</span>
      </span>
    </div>
  );
}
