import type { CSSProperties } from 'react';
import { markDots, type AgentMark as Mark } from '@/lib/agentExperience/experience';
import { cn } from '@/lib/utils';
import './agent-mark.css';

const pct = (share: number) => `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;

/**
 * The specialist's own small mark, drawn from real records only (see AgentMark in agentExperience). The same fact is
 * always in words beside it. --i / --row: where a part sits, so it lights as the agent's gaze reaches it.
 */
export function AgentMark({ mark, className }: { mark: Mark; className?: string }) {
  return <span className={cn('ag-mark', className)} data-kind={mark.kind} aria-hidden>{parts(mark)}</span>;
}

function parts(mark: Mark) {
  const at = (i: number, row = 0, more: Record<string, string> = {}) => ({ '--i': i, '--row': row, ...more }) as CSSProperties;
  switch (mark.kind) {
    case 'field': return markDots(mark).map((lit, i) => <i key={i} data-lit={lit || undefined} style={at(i % 6, Math.floor(i / 6))} />);
    case 'ranks': return mark.ranks.map((r, i) => <i key={i} data-lit={(mark.lit && i === 0) || undefined} style={at(0, i, { width: pct(r) })} />);
    case 'days': {
      const most = Math.max(1, ...mark.days.map((d) => d.count));
      return mark.days.map((d, i) => (
        <i key={i} data-known={d.known || undefined} style={at(i, 0, { height: d.count ? pct(Math.max(0.12, d.count / most)) : '2px' })}>
          {d.verified > 0 && <b data-lit style={{ height: pct(d.verified / d.count) }} />}
        </i>
      ));
    }
    case 'lines': return mark.lines.slice(0, 5).map((l, i) => <i key={i} style={at(0, i, { width: pct(Math.max(0.2, l)) })} />);
  }
}
