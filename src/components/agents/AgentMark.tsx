import { markDots, type AgentMark as Mark } from '@/lib/agentExperience/experience';
import { cn } from '@/lib/utils';
import './agent-mark.css';

/**
 * The specialist's own small mark: a field of dots, one per record (or per equal share of them), with the ones
 * that count lit. It draws real records only, and the same fact is always in words beside it.
 */
export function AgentMark({ mark, className }: { mark: Mark; className?: string }) {
  return (
    <span className={cn('ag-mark', className)} aria-hidden>
      {/* --i: where the dot is along the row, so lighting follows the agent's gaze across the field */}
      {markDots(mark).map((lit, i) => <i key={i} data-lit={lit || undefined} style={{ '--i': i % 6, '--row': Math.floor(i / 6) } as React.CSSProperties} />)}
    </span>
  );
}
