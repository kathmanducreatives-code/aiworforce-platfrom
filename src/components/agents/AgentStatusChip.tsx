import { Check } from 'lucide-react';
import type { AgentStatus } from '@/lib/agent3d/agentStatus';
import { cn } from '@/lib/utils';

/**
 * The one way an agent's status is drawn: a compact pill with a coloured dot (a check when completed).
 * Colour lives on the dot and the text only — never a bright filled background. Working pulses gently
 * (off under reduced motion). Styles: `.ag-status` in styles/agentory-foundation.css.
 */
export function AgentStatusChip({ status, className }: { status: AgentStatus; className?: string }) {
  return (
    <span className={cn('ag-status', className)} data-tone={status.tone} title={status.reason}>
      {status.tone === 'done' ? <Check className="ag-status__check" size={11} strokeWidth={2.5} aria-hidden /> : <i aria-hidden />}
      {status.label}
      {status.reason !== status.label && <span className="sr-only">: {status.reason}</span>}
    </span>
  );
}
