import { X, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import AgentBadge from '../plan/AgentBadge';
import type { WorkbenchData } from './useWorkbenchData';
import type { LeadResultsPanelMeta } from '@/contexts/ChatWorkspaceContext';
import { workflowTypeFromToolCall, WORKFLOW_LABELS } from './workflowType';

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-white/[0.04] text-[var(--ag-fg-3)] border-white/[0.08]',
  running: 'bg-sky-500/10 text-sky-300 border-sky-500/20',
  queued: 'bg-white/[0.04] text-[var(--ag-fg-3)] border-white/[0.08]',
  complete: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  succeeded: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  failed: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  unavailable: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  awaiting_approval: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
  skipped: 'bg-white/[0.04] text-[var(--ag-fg-3)] border-white/[0.08]',
};

const PROVIDER_LABEL: Record<string, string> = {
  apify: 'Apify',
  firecrawl: 'Firecrawl',
  resend: 'Resend',
  perplexity: 'Perplexity',
  gemini: 'Lovable AI',
  openai: 'Lovable AI',
  google: 'Lovable AI',
  lovable: 'Lovable AI',
};

export default function WorkbenchHeader({
  data, onClose, onRefresh, panel,
}: { data: WorkbenchData; onClose: () => void; onRefresh: () => void; panel?: LeadResultsPanelMeta | null }) {
  const { planTitle, task, agentSlug, agentName, toolCall } = data;
  const taskPayload = (task?.payload ?? {}) as Record<string, any>;
  const rawTaskTitle: string | null = taskPayload.task_title ?? task?.description ?? null;
  const status = task?.status ?? toolCall?.status ?? 'pending';
  const toolLabel = toolCall?.tool_name;
  const provider = toolCall?.provider ? (PROVIDER_LABEL[toolCall.provider.toLowerCase()] ?? toolCall.provider) : null;
  const ts = task?.finished_at ?? task?.started_at ?? toolCall?.completed_at ?? toolCall?.created_at ?? null;
  const apifyTotal = typeof toolCall?.output_json?.total === 'number' ? toolCall.output_json.total : null;
  const workflowLabel = WORKFLOW_LABELS[workflowTypeFromToolCall(toolCall)];
  const runShort = typeof toolCall?.output_json?.run_id === 'string'
    ? String(toolCall.output_json.run_id).slice(-8)
    : null;

  const conciseTitle = panel
    ? `${panel.lead_count ?? 0} ${panel.lead_count === 1 ? 'opportunity' : 'opportunities'} found`
    : (rawTaskTitle || planTitle || 'Workbench');
  const subtitle = panel
    ? (rawTaskTitle || planTitle || null)
    : (rawTaskTitle && planTitle && rawTaskTitle !== planTitle ? `From: ${planTitle}` : null);

  const truncatedRequest = rawTaskTitle && rawTaskTitle.length > 110
    ? rawTaskTitle.slice(0, 107) + '…'
    : rawTaskTitle;
  const showRequestLine = !!panel && !!truncatedRequest;

  return (
    <div className="relative px-4 pt-3 pb-2.5 border-b border-white/[0.06] bg-gradient-to-b from-white/[0.025] via-white/[0.01] to-transparent backdrop-blur-xl shrink-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-[0.18em] text-emerald-300/70 font-medium">
            Workbench
          </div>
          <h2 className="mt-0.5 text-[15px] text-[var(--ag-fg)] font-medium leading-snug truncate" title={conciseTitle}>
            {conciseTitle}
          </h2>
          {subtitle && (
            <div className="mt-0.5 text-[12px] text-[var(--ag-fg-3)] truncate" title={subtitle}>{subtitle}</div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onRefresh}
            disabled={data.loading}
            title="Refresh output"
            aria-label="Refresh output"
            className={cn(
              'h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-white/[0.06] text-[var(--ag-fg-3)] hover:text-[var(--ag-fg)] transition-colors',
              data.loading && 'opacity-60 cursor-not-allowed'
            )}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', data.loading && 'animate-spin')} />
          </button>
          <button
            onClick={onClose}
            aria-label="Close workbench"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md hover:bg-white/[0.06] text-[var(--ag-fg-3)] hover:text-[var(--ag-fg)] transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-1.5 flex-wrap text-[11px]">
        {agentSlug && <AgentBadge slug={agentSlug} />}
        {provider && (
          <span className="text-[10.5px] px-2 h-5 inline-flex items-center rounded-md border border-white/[0.07] bg-white/[0.03] text-[var(--ag-fg-body)]">
            {provider}
          </span>
        )}
        <span className="text-[10.5px] px-2 h-5 inline-flex items-center rounded-md border border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-200">
          {workflowLabel}
        </span>
        <span className={`text-[10.5px] px-2 h-5 inline-flex items-center rounded-md border capitalize ${STATUS_TONE[status] ?? STATUS_TONE.pending}`}>
          {status.replace('_', ' ')}
        </span>
        {apifyTotal !== null && (
          <span className="text-[10.5px] px-2 h-5 inline-flex items-center rounded-md border border-white/[0.07] bg-white/[0.02] text-[var(--ag-fg-body)]">
            {apifyTotal} result{apifyTotal === 1 ? '' : 's'}
          </span>
        )}
        {ts && (
          <span className="text-[10.5px] px-2 h-5 inline-flex items-center rounded-md border border-white/[0.06] bg-white/[0.02] text-[var(--ag-fg-3)]">
            Updated {new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
        {agentSlug === 'penn' && (
          <span className="text-[10px] px-2 h-5 inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-300 uppercase tracking-wider">
            approval required
          </span>
        )}
        {toolLabel && (
          <span className="font-mono text-[10px] px-2 h-5 inline-flex items-center rounded-md border border-white/[0.06] bg-white/[0.02] text-[var(--ag-fg-3)]">
            {toolLabel}
          </span>
        )}
      </div>

      {showRequestLine && (
        <div className="mt-2 text-[11px] text-[var(--ag-fg-3)] truncate" title={rawTaskTitle ?? undefined}>
          <span className="text-[var(--ag-fg-4)]">Request:</span> {truncatedRequest}
        </div>
      )}
    </div>
  );
}
