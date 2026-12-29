import { cn } from '@/lib/utils';
import { useRelativeTime } from '@/hooks/useRelativeTime';
import { useAgents } from '@/hooks/useAgents';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { profileById } from '@/lib/agentDeptIndex';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Loader2, ThumbsUp, ThumbsDown } from 'lucide-react';
import { useState } from 'react';
import OutputRenderer from '../output/OutputRenderer';
import AmbientShimmer from '../effects/AmbientShimmer';
import type { ChatMessage } from '@/lib/chatMessageStream';
import { toast } from 'sonner';
import { AgentStatusChip } from '@/components/agents/AgentStatusChip';
import { WORK_WORD } from '@/lib/agentExperience/work';
import { lookupPublicAgent } from '@/config/agentRegistry';
import AgentPortrait from '@/components/agents/AgentPortrait';

interface Props {
  msg: Extract<ChatMessage, { kind: 'agent' }>;
}

export default function AgentBubble({ msg }: Props) {
  const { workspaceId } = useWorkspace();
  const { agents } = useAgents(workspaceId);
  const profile = profileById(agents, msg.agentId);
  const role = lookupPublicAgent(msg.task.agent_slug)?.title;
  const initial = (profile?.name ?? '?').charAt(0);
  const rel = useRelativeTime(msg.ts);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);

  /** neither running nor finished: the row's own state, said plainly */
  const resting = msg.state !== 'working' && msg.state !== 'done' && msg.state !== 'failed';
  const took = msg.task.started_at && msg.task.finished_at ? Math.round((Date.parse(msg.task.finished_at) - Date.parse(msg.task.started_at)) / 1000) : null;

  return (
    <div className="flex items-start gap-3">
      <div className="relative">
        <div className={cn(
          'h-9 w-9 rounded-full flex items-center justify-center text-sm font-semibold bg-card border border-border/60',
          msg.state === 'working' && 'motion-safe:animate-pulse',
        )}>
          {profile?.image ? (
            <AgentPortrait agentId={profile.id} name={profile.name} src={profile.image} ring={false} decorative interactive={false} />
          ) : initial}
        </div>
      </div>

      <div className="min-w-0 flex-1 max-w-[78%]">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-[13px] font-medium text-[var(--ag-fg)]">{profile?.name ?? 'Agent'}</span>
          {role && <span className="text-[12px] text-muted-foreground">{role}</span>}
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <div className={cn(
              'relative overflow-hidden rounded-2xl rounded-bl-sm bg-card/80 border border-border/60 px-4 py-3 text-sm text-foreground/95 leading-relaxed',
              `shadow-[0_0_0_1px_hsl(var(--border)/0.4),0_8px_24px_-12px_hsl(var(--background)/0.8)]`,
            )}>
              <AmbientShimmer active={msg.state === 'working'} tone="bg-[var(--ag-info)]" />

              {resting && (
                <div className="space-y-1">
                  <AgentStatusChip status={{ ...WORK_WORD[msg.state], reason: WORK_WORD[msg.state].label }} />
                  {msg.task.description && <p className="text-[13px] text-muted-foreground">{msg.task.description}</p>}
                </div>
              )}

              {msg.state === 'working' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--ag-info)]" />
                    <span className="text-xs text-foreground/90">{msg.task.description}</span>
                  </div>
                  {/* UI-2: no progress bar. The old bar animated 0→90% over 12s whatever the task was doing —
                      progress nobody measured. The spinner and the task's own description are the truth. */}
                </div>
              )}

              {msg.state === 'done' && (
                <div className="space-y-3">
                  {msg.task.description && <p className="text-[13px] text-muted-foreground">{msg.task.description}</p>}
                  {msg.task.output != null && <OutputRenderer output={msg.task.output} />}
                  <div className="flex items-center justify-between pt-2 border-t border-border/40">
                    <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
                      {msg.task.output?.usage?.total_tokens != null && (
                        <span>{msg.task.output.usage.total_tokens} tokens</span>
                      )}
                      {took != null && took >= 0 && <span>Took {took < 90 ? `${took} s` : `${Math.round(took / 60)} min`}</span>}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setFeedback(feedback === 'up' ? null : 'up')}
                        className={cn('p-1 rounded hover:bg-foreground/5 transition-colors',
                          feedback === 'up' ? 'text-primary' : 'text-muted-foreground')}
                        type="button" aria-label="Helpful"
                      ><ThumbsUp className="h-3 w-3" /></button>
                      <button
                        onClick={() => setFeedback(feedback === 'down' ? null : 'down')}
                        className={cn('p-1 rounded hover:bg-foreground/5 transition-colors',
                          feedback === 'down' ? 'text-destructive' : 'text-muted-foreground')}
                        type="button" aria-label="Not helpful"
                      ><ThumbsDown className="h-3 w-3" /></button>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(typeof msg.task.output === 'string'
                            ? msg.task.output
                            : JSON.stringify(msg.task.output, null, 2));
                          toast.success('Output copied');
                        }}
                        className="ml-1 inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-primary px-2 py-0.5 rounded border border-border/60"
                        type="button"
                      >Use this</button>
                    </div>
                  </div>
                </div>
              )}

              {msg.state === 'failed' && (
                <div className="space-y-1"><p className="text-sm text-destructive">This step failed.</p>{msg.task.description && <p className="text-[13px] text-muted-foreground">{msg.task.description}</p>}</div>
              )}
            </div>
          </TooltipTrigger>
          <TooltipContent side="top">{new Date(msg.ts).toLocaleString()}</TooltipContent>
        </Tooltip>
        <div className="text-[12px] text-[var(--ag-fg-3)] mt-1">{rel}</div>
      </div>
    </div>
  );
}
