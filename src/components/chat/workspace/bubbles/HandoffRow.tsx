import { ArrowRight } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { lookupPublicAgent } from '@/config/agentRegistry';

/** One recorded hand-over between two steps of a plan. Shown only when the server stored it (work.ts). */
export default function HandoffRow({ fromSlug, toSlug }: { fromSlug: string | null; toSlug: string | null }) {
  const from = lookupPublicAgent(fromSlug), to = lookupPublicAgent(toSlug);
  if (!from || !to) return null;
  return (
    <div className="flex items-center gap-2 py-1 text-[13px] text-[var(--ag-fg-3)]">
      <AgentPortrait agentId={from.id} size={20} decorative interactive={false} />
      <ArrowRight className="h-3 w-3" aria-hidden />
      <AgentPortrait agentId={to.id} size={20} decorative interactive={false} />
      <span className="ml-1"><span className="text-[var(--ag-fg)]">{from.name}</span> handed the work to <span className="text-[var(--ag-fg)]">{to.name}</span></span>
    </div>
  );
}
