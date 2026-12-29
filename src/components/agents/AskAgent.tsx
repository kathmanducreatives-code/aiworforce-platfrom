import AgentPortrait from './AgentPortrait';
import { PUBLIC_AGENTS } from '@/config/agentRegistry';
import { useAskAgent } from '@/hooks/useAskAgent';
import type { PreparedAsk } from '@/lib/agentExperience/asks';
import type { SpecialistId } from '@/lib/agentExperience/experience';
import { cn } from '@/lib/utils';
import './ask-agent.css';

/**
 * "Ask Atlas", about the record it sits beside. `ask` is read on click, so it says what is on screen then.
 *   with a face: the one ask of a page or an open record    face={false}: a further ask inside its text
 */
export default function AskAgent({ agent, ask, label, face = true, className, disabled }: {
  agent: SpecialistId; ask: () => PreparedAsk; label?: string; face?: boolean; className?: string; disabled?: boolean;
}) {
  const go = useAskAgent();
  return (
    <button type="button" className={cn(face ? 'ag-ask' : 'ag-ask-link', className)} data-testid={`ask-${agent}`} disabled={disabled} onClick={() => go(ask())}
      title="Opens the chat with a prepared question. Nothing is sent until you press Send.">
      {face && <AgentPortrait agentId={agent} size={20} decorative interactive={false} />}{label ?? `Ask ${PUBLIC_AGENTS[agent].name}`}
    </button>
  );
}
