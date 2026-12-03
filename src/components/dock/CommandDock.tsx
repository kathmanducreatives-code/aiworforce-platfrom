import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowUp, ChevronUp, Loader2, Plus, MessageSquare, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AGENT_PROFILES, type AgentProfile } from '@/data/agentProfiles';
import { useChatWorkspace, CHANNEL_DEFAULT_AGENT } from '@/contexts/ChatWorkspaceContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { pilotChat } from '@/lib/pilotChat';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { openAgentBuilder } from '@/hooks/useAgentBuilder';
import { useIsMobile } from '@/hooks/use-mobile';
import { toast } from 'sonner';
import AgentAvatar from '@/components/chat/workspace/agents/AgentAvatar';
import { useApprovals } from '@/hooks/useApprovals';
import { dockChips, useWorkforcePulse, type DockChip } from '@/lib/workforcePulse';

// One fixed prompt. The dashboard already has one rotating line (the greeting)
// and a rotating Live Intelligence bar; a third moving text is noise.
const PLACEHOLDER = 'Ask your workforce anything...';


interface CommandDockProps {
  sidebarCollapsed?: boolean;
}

export default function CommandDock({ sidebarCollapsed = false }: CommandDockProps) {
  const { mode, open, view, setView, setPending } = useChatWorkspace();
  const { workspaceId } = useWorkspace();
  const isMobile = useIsMobile();
  const location = useLocation();
  const navigate = useNavigate();
  // Three chips from what is actually happening: waiting decisions, fresh
  // signals (published by the dashboard), then the page's own context.
  const { count: approvalCount } = useApprovals(workspaceId);
  const pulse = useWorkforcePulse(workspaceId);
  const chips = useMemo(
    () => dockChips({ approvals: approvalCount, signals24h: pulse?.signals24h ?? 0, pathname: location.pathname }),
    [approvalCount, pulse?.signals24h, location.pathname],
  );

  // Department pages own their own agent rail; collapse the global composer
  // into a small "Open workforce chat" pill so it never overlaps the page.
  const DEPT_PATHS = ['/signals', '/content'];
  const isDeptPage = DEPT_PATHS.some((p) => location.pathname.startsWith(p));
  const [deptCollapsed, setDeptCollapsed] = useState<boolean>(isDeptPage);
  useEffect(() => {
    setDeptCollapsed(isDeptPage);
  }, [isDeptPage, location.pathname]);

  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Hide when ChatWorkspace drawer/fullscreen is open — that surface owns input.
  const hidden = mode !== 'closed';

  // Auto-resize textarea — max 4 lines
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = 4 * 22; // ~22px line-height
    el.style.height = Math.min(el.scrollHeight, max) + 'px';
  }, [value]);

  // Cmd/Ctrl + \ toggles expand → opens ChatWorkspace drawer.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key === '\\') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const visibleAgents = useMemo(() => AGENT_PROFILES.slice(0, 5), []);

  const submit = async () => {
    const text = value.trim();
    if (!text || submitting) return;

    const mentionMatch = text.match(/@(\w+)/);
    let mentioned: AgentProfile | undefined;
    if (mentionMatch) {
      const name = mentionMatch[1].toLowerCase();
      mentioned = AGENT_PROFILES.find((a) => a.name.toLowerCase() === name);
    }
    let agentSlug: string;
    if (mentioned) agentSlug = mentioned.id;
    else if (view.kind === 'chat') agentSlug = view.agentSlug;
    else if (view.kind === 'agent') agentSlug = view.slug;
    else if (view.kind === 'channel') agentSlug = CHANNEL_DEFAULT_AGENT[view.dept];
    else agentSlug = 'scout';

    const conversationId = view.kind === 'chat' ? view.conversationId : null;
    const channel = view.kind === 'channel' ? view.dept : null;

    if (!workspaceId) {
      toast.error('No workspace selected');
      return;
    }

    open();
    setSubmitting(true);
    if (conversationId) setPending({ conversationId, text, awaiting: true });
    setValue('');
    try {
      const result = await pilotChat({ message: text, workspace_id: workspaceId, conversation_id: conversationId });
      if (!conversationId) setView({ kind: 'chat', conversationId: result.conversation_id, agentSlug });
      setPending(null);
    } catch (e) {
      setPending(null);
      toast.error('Could not send message', { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleChipClick = (chip: DockChip) => {
    if (chip.route) { navigate(chip.route); return; }
    const text = chip.prompt ?? chip.label;
    setValue(text);
    requestAnimationFrame(() => {
      const el = taRef.current;
      el?.focus();
      el?.setSelectionRange(text.length, text.length);
    });
  };

  const handleFocus = () => setFocused(true);
  const handleBlur = () => setFocused(false);

  const hasText = value.trim().length > 0;

  // The dashboard embeds the composer in its own layout (no floating bar over its content).
  if (hidden || location.pathname === '/dashboard') return null;

  // Department page: collapsed pill instead of the full centered dock.
  if (deptCollapsed) {
    return (
      <div
        className={cn(
          'fixed z-40 pointer-events-none transition-[left] [transition-duration:240ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]',
          // Signals recovery: bottom-LEFT of the content, never over the department rail's own composer
          // (the rail is the right 360–380px; the pill used to sit exactly on its Send button).
          isMobile ? 'left-0 right-0 flex justify-center' : sidebarCollapsed ? 'left-[68px] right-4 flex justify-start pl-4' : 'left-[240px] right-4 flex justify-start pl-4',
        )}
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)' }}
        data-testid="dept-chat-pill"
      >
        <button
          onClick={() => setDeptCollapsed(false)}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#0A0A0A]/85 px-4 py-2.5 text-[12.5px] font-medium text-neutral-300 shadow-2xl backdrop-blur-xl transition-colors hover:text-foreground"
        >
          <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
          Open workforce chat
        </button>
      </div>
    );
  }

  return (
    <>
      {/* Focus dim — full viewport, between page and dock */}
      <AnimatePresence>
        {focused && (
          <motion.div
            key="dock-dim"
            initial={{ opacity: 0 }}
            animate={{ opacity: isMobile ? 0.3 : 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed inset-0 bg-[#000000]/60 backdrop-blur-[2px] pointer-events-none z-30"
          />
        )}
      </AnimatePresence>

      {/* The dock — floating, centered within main content area, bottom */}
      <div
        data-tour="command-dock"
        className={cn(
          "fixed z-40 flex justify-center px-4 pointer-events-none transition-[left] [transition-duration:240ms] [transition-timing-function:cubic-bezier(0.32,0.72,0,1)]",
          isMobile ? "left-0 right-0" : sidebarCollapsed ? "left-[68px] right-0" : "left-[260px] right-0",
          // On a department page the expanded dock stops short of the agent rail (360px / 380px at xl).
          isDeptPage && !isMobile && "lg:right-[380px] xl:right-[400px]"
        )}
        style={{
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)',
        }}
      >
        <div className={cn('w-full max-w-4xl pointer-events-auto relative', !isMobile && 'ml-4')}>
          {/* Ambient emerald glow */}
          <motion.div
            aria-hidden
            initial={false}
            animate={{ opacity: focused ? 0.15 : 0.05 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="absolute -inset-2.5 rounded-2xl bg-emerald-500/10 blur-xl pointer-events-none"
          />

          <div className={cn('glass-surface relative rounded-2xl border border-white/[0.08] bg-[#0A0A0A]/85 backdrop-blur-xl shadow-2xl', isMobile ? 'p-3' : 'p-5')}>
            {/* Suggestion chips — desktop only, hidden when focused/typing */}
            {!isMobile && (
              <div className="relative mb-3 h-7 empty:hidden">
                <AnimatePresence>
                  {!focused && !hasText && (
                    <motion.div
                      key="chips"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -2 }}
                      transition={{ duration: 0.2, ease: 'easeOut' }}
                      className="flex gap-2 overflow-x-auto flex-nowrap scrollbar-none px-0.5 justify-center"
                    >
                      {chips.map((c) => (
                        <motion.button
                          key={c.label}
                          type="button"
                          onClick={() => handleChipClick(c)}
                          whileHover={{ scale: 1.015 }}
                          transition={{ duration: 0.15, ease: 'easeOut' }}
                          className={cn(
                            'glass shrink-0 rounded-full px-3 py-1 text-mono-label hover:text-foreground border bg-white/[0.01] hover:bg-white/[0.03] transition-all',
                            // A chip that opens something waiting on you reads as the action.
                            c.route ? 'text-emerald-200/85 border-emerald-400/[0.14] hover:border-emerald-400/30' : 'text-neutral-400 border-white/[0.04] hover:border-white/[0.08]',
                          )}
                        >
                          {c.label}
                        </motion.button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Composer row */}
            <div className="flex items-end gap-3">
              <div className="flex-1 min-w-0 relative">
                <textarea
                  ref={taRef}
                  rows={1}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={onKeyDown}
                  onFocus={handleFocus}
                  onBlur={handleBlur}
                  placeholder=""
                  className={cn(
                    'w-full resize-none bg-transparent outline-none text-foreground placeholder:text-neutral-600 py-1 font-sans',
                    isMobile ? 'text-[14px] leading-[20px] min-h-[36px]' : 'text-[15px] leading-[24px] min-h-[32px]',
                  )}
                  style={{ maxHeight: 88 }}
                />
                {!value && (
                  <div className={cn(
                    'pointer-events-none absolute inset-0 py-1 text-neutral-500 font-sans',
                    isMobile ? 'text-[14px] leading-[20px]' : 'text-[15px] leading-[24px]',
                  )}>
                    {PLACEHOLDER}
                  </div>
                )}
              </div>

              {/* Right cluster: agents + chevron + send */}
              <div className="flex items-center gap-2 shrink-0">
                <TooltipProvider delayDuration={200}>
                  {!isMobile ? (
                    <div className="flex items-center gap-1.5 mr-1">
                      {visibleAgents.map((a) => (
                        <Tooltip key={a.id}>
                          <TooltipTrigger asChild>
                            <button type="button" className="rounded-full">
                              <AgentAvatar slug={a.id} size="sm" ring />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="text-xs bg-[#0A0A0A] border-white/[0.04] text-neutral-300">{a.name} — active</TooltipContent>
                        </Tooltip>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 mr-1">
                      {visibleAgents.slice(0, 3).map((a) => (
                        <AgentAvatar key={a.id} slug={a.id} size="xs" ring />
                      ))}
                      <span className="text-mono-label text-neutral-500">+2</span>
                    </div>
                  )}
                </TooltipProvider>

                {!isMobile && (
                  <button
                    type="button"
                    aria-label="Add agent"
                    onClick={() => openAgentBuilder()}
                    className="h-6 w-6 rounded-full border border-white/[0.06] text-neutral-500 hover:text-neutral-300 hover:bg-white/[0.02] flex items-center justify-center transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Enter hint OR send button */}
                <AnimatePresence initial={false} mode="wait">
                  {hasText ? (
                    <motion.button
                      key="send"
                      type="button"
                      onClick={submit}
                      disabled={submitting}
                      aria-label="Send"
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={{ duration: 0.15, ease: 'easeOut' }}
                      className="h-7 w-7 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 hover:border-emerald-500/40 hover:text-emerald-300 flex items-center justify-center transition-all duration-200 shadow-sm"
                    >
                      {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
                    </motion.button>
                  ) : !isMobile ? (
                    <motion.span
                      key="hint"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.15 }}
                      className="text-mono-label text-neutral-500 px-1 select-none"
                    >
                      Enter ↵
                    </motion.span>
                  ) : null}
                </AnimatePresence>

                {/* Chevron-up: expand into full ChatWorkspace */}
                <button
                  type="button"
                  aria-label="Expand conversation (Cmd+\\)"
                  onClick={() => open()}
                  className="h-7 w-7 rounded-full border border-white/[0.06] text-neutral-500 hover:text-neutral-300 hover:bg-white/[0.02] flex items-center justify-center transition-colors"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
