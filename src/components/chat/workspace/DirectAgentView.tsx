import { lookupPublicAgent } from '@/config/agentRegistry';
import { agentExperience } from '@/lib/agentExperience/experience';
import AgentWelcome from './AgentWelcome';

/** A specialist's own page. Older slugs ("pilot", "scout") open the specialist they became. */
export default function DirectAgentView({ slug }: { slug: string }) {
  const id = lookupPublicAgent(slug)?.id;
  const experience = agentExperience(id);
  if (id && experience) return <AgentWelcome key={id} slug={id} experience={experience} />;
  // an agent created for this workspace: it has no page of its own yet, and is never shown as one of the four
  return <div className="flex-1 flex items-center justify-center px-6 text-center text-sm text-[var(--ag-fg-3)]">Write your request below to begin.</div>;
}
