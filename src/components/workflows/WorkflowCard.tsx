import { ArrowRight, Clock, } from 'lucide-react';
import { uniqueAgents } from '@/data/agentProfiles';
import { cn } from '@/lib/utils';
import AgentAvatar from './AgentAvatar';
import WorkflowThumbnail from './WorkflowThumbnail';
import { OUTPUT_LABEL } from '@/lib/workflows/visualMeta';
import type { WorkflowDefinition, WorkflowStatus } from '@/lib/workflows/registry';

interface Props {
  workflow: WorkflowDefinition;
  status: WorkflowStatus;
  lastRunAt?: number | null;
  onSelect: () => void;
}

function StatusChip({ status }: { status: WorkflowStatus }) {
  if (status === 'ready') {
    return (
      <span className="inline-flex items-center gap-2 text-[12.5px] text-[var(--ag-fg-2)]">
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--ag-primary)]" /> Ready
      </span>
    );
  }
  if (status === 'setup_needed') {
    return (
      <span className="inline-flex items-center gap-2 text-[12.5px] text-[#dcb878]">
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--ag-attention)]" /> Setup needed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-[12.5px] text-[var(--ag-fg-3)]">
      <span className="w-1.5 h-1.5 rounded-full bg-[#6b7079]" /> Coming soon
    </span>
  );
}

function timeAgo(ts: number): string {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function WorkflowCard({ workflow, status, lastRunAt, onSelect }: Props) {
  const disabled = status === 'coming_soon';
  const cta = status === 'setup_needed' ? 'Configure provider' : status === 'coming_soon' ? 'Coming soon' : 'Run workflow';
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        'group text-left relative flex flex-col rounded-card border bg-white/[0.025] overflow-hidden transition-all duration-200',
        'border-white/[0.08] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]',
        !disabled && 'hover:border-white/20 hover:bg-white/[0.04] hover:-translate-y-0.5 ',
        disabled && 'opacity-60 cursor-not-allowed',
      )}
    >
      <WorkflowThumbnail workflow={workflow} />

      <div className="flex flex-col gap-3 p-5 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          {workflow.recommended && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--ag-fg-2)]">
              Recommended
            </span>
          )}
          <StatusChip status={status} />
        </div>

        <div>
          <h3 className="text-[17.5px] font-semibold text-foreground leading-snug tracking-tight">{workflow.title}</h3>
          <p className="text-[14px] text-neutral-300/90 mt-1.5 line-clamp-2 leading-relaxed">{workflow.description}</p>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center -space-x-2">
            {uniqueAgents(workflow.agents).map((a) => (
              <AgentAvatar key={a} agentId={a} size={24} className="ring-2 ring-[var(--ag-elevated)]" />
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-[12px] font-mono text-neutral-400">
            <span>{OUTPUT_LABEL[workflow.outputType] || workflow.outputType}</span>
            <span className="text-neutral-700">·</span>
            <span>{workflow.estimatedCredits}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          {lastRunAt ? (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ag-fg-3)]">
              <Clock className="w-3 h-3" /> Last run {timeAgo(lastRunAt)}
            </span>
          ) : <span />}
          <span
            className={cn(
              'inline-flex items-center gap-1 text-[12.5px] font-medium transition-all',
              status === 'ready' && 'text-emerald-300 group-hover:gap-2',
              status === 'setup_needed' && 'text-amber-300',
              status === 'coming_soon' && 'text-[var(--ag-fg-3)]',
            )}
          >
            {cta}
            {!disabled && <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />}
          </span>
        </div>
      </div>
    </button>
  );
}
