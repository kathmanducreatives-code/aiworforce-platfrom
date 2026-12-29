import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { X, PanelLeft, MessageSquare, FlaskConical, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { useIsMobile } from '@/hooks/use-mobile';
import ConversationsSidebar from './ConversationsSidebar';
import ConversationView from './ConversationView';
import ChannelView from './ChannelView';
import DirectAgentView from './DirectAgentView';
import EmptyState from './EmptyState';
import ChatView from './ChatView';
import ChatComposerPro from './ChatComposerPro';
import ChatErrorBoundary from './ChatErrorBoundary';
import WorkbenchPanel from './workbench/WorkbenchPanel';
import AgentPresenceBar from './agents/AgentPresenceBar';
import AgentAvatar from './agents/AgentAvatar';
import FirstMessagePending from './FirstMessagePending';
import { ChatAgentStatusProvider } from './chatAgentStatus';
import { PUBLIC_AGENT_LIST } from '@/config/agentRegistry';
import { useComposerAgent } from '@/lib/chat/composerDraft';

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import ResizableWorkspaceSplit from './ResizableWorkspaceSplit';
import { ChatPaneWidthProvider } from './ChatPaneWidthContext';
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { useConversationActions } from '@/hooks/useConversationActions';
import { resolveAgent } from '@/lib/agentResolver';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { takeHandoffOrigin } from '@/lib/chat/composerDraft';

const NARROW_SPLIT_THRESHOLD = 1000;
/** Below this width an open side panel folds the docked history (concept C). */
const HISTORY_FOLD_WIDTH = 1440;

export default function ChatWorkspace() {
  const { mode, view, close, setView, pending, workbenchOpen, workbenchClosing, selectedOutput, historyOpen, openHistory, closeHistory, toggleHistory, setHistoryDocked, closeWorkbench } = useChatWorkspace();
  const isMobile = useIsMobile();
  const reduceMotion = useReducedMotion();
  const { workspaceId, workspaces } = useWorkspace();
  const workspaceName = workspaces?.find((w) => w.workspace_id === workspaceId)?.name ?? null;
  // Desktop: the history is a column in the layout. Mobile: a drawer over the chat.
  const docked = !isMobile;
  useEffect(() => { setHistoryDocked(docked); }, [docked, setHistoryDocked]);
  // The entrance grows out of the composer that opened it (lib/chat/composerDraft.ts), else from below.
  const originRef = useRef('50% 100%');
  const wasClosedRef = useRef(true);
  if (mode !== 'closed' && wasClosedRef.current) {
    const o = takeHandoffOrigin();
    originRef.current = o ? `${Math.round(o.x)}px ${Math.round(o.y)}px` : '50% 100%';
  }
  wasClosedRef.current = mode === 'closed';
  const [viewportW, setViewportW] = useState<number>(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const isDesktopWide = !isMobile && viewportW >= NARROW_SPLIT_THRESHOLD;
  const wbVisible = workbenchOpen || workbenchClosing;
  const canSplit = isDesktopWide;
  const isTabbed = wbVisible && !isMobile && viewportW < NARROW_SPLIT_THRESHOLD;
  const [tabbedView, setTabbedView] = useState<'chat' | 'workbench'>('workbench');
  useEffect(() => { if (isTabbed) setTabbedView('workbench'); }, [isTabbed, workbenchOpen]);
  // Concept C: on a laptop (< 1440px) an open side panel folds the docked history away so the conversation
  // keeps its reading width. The history's open state is untouched — closing the panel brings it back —
  // and asking for the history while it is folded shows it anyway.
  const [historyOverride, setHistoryOverride] = useState(false);
  useEffect(() => { if (!wbVisible) setHistoryOverride(false); }, [wbVisible]);
  const historyFolded = docked && wbVisible && viewportW < HISTORY_FOLD_WIDTH && !historyOverride;
  const showDockedHistory = docked && historyOpen && !historyFolded;
  const onHistoryButton = () => {
    if (!docked) { openHistory(); return; }
    if (historyFolded) { setHistoryOverride(true); if (!historyOpen) openHistory(); return; }
    toggleHistory();
  };

  // Open history once when workspace first opens, and on desktop only.
  const openedOnceRef = useRef(false);
  useEffect(() => {
    if (mode !== 'closed' && !openedOnceRef.current && !isMobile) {
      openedOnceRef.current = true;
      openHistory();
    }
    if (mode === 'closed') openedOnceRef.current = false;
  }, [mode, isMobile, openHistory]);

  // Restore the last-active conversation when the workspace opens on an empty view.
  const restoredOnceRef = useRef(false);
  useEffect(() => {
    if (mode === 'closed') { restoredOnceRef.current = false; return; }
    if (restoredOnceRef.current) return;
    if (view.kind !== 'empty') { restoredOnceRef.current = true; return; }
    // Opened to show a Workbench that belongs to no chat: restoring the last chat would hide it.
    if (workbenchOpen && selectedOutput) { restoredOnceRef.current = true; return; }
    let cancelled = false;
    (async () => {
      try {
        const { getLastConversationId } = await import('@/hooks/useUserConversations');
        const { supabase } = await import('@/integrations/supabase/client');
        const lastId = getLastConversationId();
        if (!lastId) { restoredOnceRef.current = true; return; }
        const { data } = await supabase.from('conversations' as any).select('id, agent_slug').eq('id', lastId).maybeSingle();
        if (cancelled) return;
        const row = data as unknown as { id: string; agent_slug: string } | null;
        if (row) setView({ kind: 'chat', conversationId: row.id, agentSlug: row.agent_slug ?? 'pilot' });
      } finally {
        restoredOnceRef.current = true;
      }
    })();
    return () => { cancelled = true; };
  }, [mode, view.kind, setView, workbenchOpen, selectedOutput]);

  // Persist active conversation id so we can restore on reload.
  useEffect(() => {
    if (view.kind === 'chat' && view.conversationId) {
      import('@/hooks/useUserConversations').then((m) => m.setLastConversationId(view.conversationId));
    }
  }, [view]);

  // Cmd/Ctrl+B toggles history
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b' && mode !== 'closed') {
        e.preventDefault();
        toggleHistory();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, toggleHistory]);

  // `inert` (React 18 has no prop for it): set before paint, so a closing chat never keeps focus or clicks.
  const exitGuardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = exitGuardRef.current;
    if (!el) return;
    if (mode === 'closed') el.setAttribute('inert', ''); else el.removeAttribute('inert');
  }, [mode]);

  return (
    <TooltipProvider delayDuration={300}>
      {/* Once the chat is closed, its exiting overlay must not take a click or focus meant for the page under
          it: the exit animation (180ms, or stalled while the tab is hidden) keeps it mounted. `pointer-events`
          and `inert` on a stable wrapper apply at once, with no animation frame. */}
      <div ref={exitGuardRef} style={{ display: 'contents' }} className={mode === 'closed' ? 'pointer-events-none' : undefined}>
      <AnimatePresence>
        {mode !== 'closed' && (
          <motion.div
            key="chat-workspace"
            // The composer expands into the workspace: opacity + a short rise + a 2% scale from where it was,
            // 240ms in / 180ms out. Reduced motion: a plain 120ms fade. Transform only, so typing never waits.
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: reduceMotion ? 0.12 : 0.24, ease: [0.2, 0.8, 0.2, 1] }}
            className="ag-chat ag-chat-shell fixed inset-0 z-40 flex flex-col"
            data-history={showDockedHistory ? 'docked' : undefined}
            style={{ height: '100dvh', transformOrigin: originRef.current }}
            role="dialog"
            aria-modal="true"
            aria-label="AI Workforce Chat"
          >
            <ChatAgentStatusProvider>
            {/* Header: history, who this is (Workforce Chat · the workspace), the team; Workbench, new chat, close. */}
            <header className="ag-chat-header">
              <div className="flex items-center gap-2 min-w-0">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={onHistoryButton}
                      className="ag-icon-btn"
                      aria-label={showDockedHistory ? 'Hide conversations' : 'Show conversations'}
                      aria-expanded={docked ? showDockedHistory : historyOpen}
                      aria-controls="ag-chat-history"
                    >
                      <PanelLeft className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{docked ? 'Conversations (⌘B)' : 'Conversations'}</TooltipContent>
                </Tooltip>
                <div className="ag-chat-header__id min-w-0">
                  <span className="ag-chat-header__title">Workforce Chat</span>
                  {workspaceName && <span className="ag-chat-header__ws truncate">{workspaceName}</span>}
                </div>
                <div className="hidden md:flex pl-3 ml-1 border-l border-[var(--ag-line)]">
                  <AgentPresenceBar
                    activeSlug={view.kind === 'chat' ? view.agentSlug : view.kind === 'agent' ? view.slug : null}
                  />
                </div>

              </div>
              <div className="flex items-center gap-1">
                <WorkbenchToggleButton />
                <NewChatButton />

                <button
                  onClick={close}
                  className="ag-icon-btn"
                  title="Close (Esc)"
                  aria-label="Close chat (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Desktop: conversations as a collapsible column that shares the layout, never a dimmed overlay. */}
            <AnimatePresence initial={false}>
              {showDockedHistory && (
                <motion.aside
                  key="history"
                  id="ag-chat-history"
                  aria-label="Conversations"
                  className="ag-chat-sidebar ag-smoked"
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 300, opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                >
                  <div className="w-[300px] h-full flex flex-col">
                    <ConversationsSidebar wide />
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
            <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {/* Body: resizable split (desktop wide), tabbed (desktop narrow), else chat fills */}
            {canSplit ? (
              <ResizableWorkspaceSplit
                workbenchOpen={workbenchOpen}
                workbenchClosing={workbenchClosing}
                chat={<ChatPane isMobile={isMobile} view={view} pending={pending} />}
                workbench={
                  wbVisible ? (
                    <ChatErrorBoundary>
                      <WorkbenchPanel />
                    </ChatErrorBoundary>
                  ) : null
                }
              />
            ) : isTabbed ? (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <div className="ag-chat-tabs" role="tablist" aria-label="Chat or Workbench">
                  <button
                    type="button" role="tab" aria-selected={tabbedView === 'chat'}
                    onClick={() => setTabbedView('chat')}
                    className="ag-chat-tab"
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Chat
                  </button>
                  <button
                    type="button" role="tab" aria-selected={tabbedView === 'workbench'}
                    onClick={() => setTabbedView('workbench')}
                    className="ag-chat-tab"
                  >
                    <FlaskConical className="h-3.5 w-3.5" aria-hidden /> Workbench
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden relative">
                  <div className={cn('absolute inset-0 flex flex-col', tabbedView === 'chat' ? '' : 'hidden')}>
                    <ChatPaneWidthProvider width={viewportW}>
                      <ChatPane isMobile={isMobile} view={view} pending={pending} />
                    </ChatPaneWidthProvider>
                  </div>
                  <div className={cn('absolute inset-0 flex flex-col bg-[var(--ag-graphite)]', tabbedView === 'workbench' ? '' : 'hidden')}>
                    <ChatErrorBoundary>
                      <WorkbenchPanel />
                    </ChatErrorBoundary>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex min-h-0 overflow-hidden">
                <div className="flex flex-col min-w-0 min-h-0 overflow-hidden relative flex-1">
                  <ChatPane isMobile={isMobile} view={view} pending={pending} />
                </div>
              </div>
            )}

            </div>
            </div>

            {/* Workbench (mobile fullscreen overlay) */}
            {workbenchOpen && isMobile && (
              <div className="absolute inset-0 z-50 bg-[var(--ag-graphite)]">
                <ChatErrorBoundary>
                  <WorkbenchPanel />
                </ChatErrorBoundary>
              </div>
            )}

            {/* Conversation history drawer */}
            <Sheet open={!docked && historyOpen} onOpenChange={(o) => (o ? openHistory() : closeHistory())}>
              <SheetContent side="left" overlayClassName="ag-chat-drawer-overlay" className="ag-chat ag-chat-drawer ag-smoked--sheet p-0 w-[300px] sm:max-w-[320px]">
                {/* The drawer is a dialog: it needs a name for screen readers. The
                    visible list already says what it is, so the title is sr-only. */}
                <SheetTitle className="sr-only">Conversations</SheetTitle>
                <SheetDescription className="sr-only">Your chats and channels. Press Escape to close.</SheetDescription>
                <div className="h-full flex flex-col">
                  <ConversationsSidebar wide />
                </div>
              </SheetContent>
            </Sheet>
            </ChatAgentStatusProvider>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </TooltipProvider>
  );
}

function NewChatButton() {
  const { createConversation } = useConversationActions();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={() => void createConversation('pilot')}
          className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-white/[0.05] text-muted-foreground hover:text-foreground transition-colors"
          aria-label="New chat"
          title="New chat (⌘N)"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">New chat</TooltipContent>
    </Tooltip>
  );
}

function WorkbenchToggleButton() {
  const { workbenchOpen, openWorkbench, closeWorkbench, selectedOutput, view } = useChatWorkspace();
  const disabled = !selectedOutput && view.kind !== 'conversation' && view.kind !== 'chat';
  const onClick = () => {
    if (workbenchOpen) { closeWorkbench(); return; }
    if (selectedOutput) { openWorkbench(selectedOutput); return; }
    if (view.kind === 'conversation') openWorkbench({ planId: view.planId });
  };
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={onClick}
          disabled={disabled}
          className={cn(
            'h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] transition-colors',
            workbenchOpen
              ? 'bg-white/[0.06] text-[var(--ag-fg)] shadow-[inset_0_0_0_1px_var(--ag-hairline-strong)]'
              : 'text-[var(--ag-fg-2)] hover:text-[var(--ag-fg)] hover:bg-white/[0.04]',
            disabled ? 'opacity-40 cursor-not-allowed' : '',
          )}
          aria-pressed={workbenchOpen}
          aria-label={workbenchOpen ? 'Hide Workbench' : 'Open Workbench'}
        >
          <FlaskConical className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Workbench</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{workbenchOpen ? 'Hide Workbench' : 'Open Workbench'}</TooltipContent>
    </Tooltip>
  );
}

/** Phones: the header has no room for the team, so it is a strip of its own. */
function MobileNav() {
  const { view, setView } = useChatWorkspace();
  const active = view.kind === 'agent' ? resolveAgent(view.slug).id : view.kind === 'chat' ? resolveAgent(view.agentSlug).id : null;
  const pill = 'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] whitespace-nowrap transition-colors';
  const tone = (on: boolean) => (on ? 'border-white/20 bg-white/[0.06] text-[var(--ag-text)]' : 'border-[var(--ag-border)] text-[var(--ag-text-2)]');
  return (
    <nav aria-label="Your team" className="flex items-center gap-1.5 px-3 py-2 border-b border-[var(--ag-border)]/70 overflow-x-auto shrink-0">
      <button type="button" aria-current={view.kind === 'empty' || undefined} onClick={() => setView({ kind: 'empty' })} className={cn(pill, tone(view.kind === 'empty'))}>Home</button>
      {PUBLIC_AGENT_LIST.map((a) => (
        <button key={a.id} type="button" aria-current={active === a.id || undefined} onClick={() => setView({ kind: 'agent', slug: a.id })} className={cn(pill, 'pl-1', tone(active === a.id))}>
          <AgentAvatar slug={a.id} size="xs" ring={false} />{a.name}
        </button>
      ))}
    </nav>
  );
}

function ChatPane({
  isMobile,
  view,
  pending,
}: {
  isMobile: boolean;
  view: ReturnType<typeof useChatWorkspace>['view'];
  pending: ReturnType<typeof useChatWorkspace>['pending'];
}) {
  const chosen = useComposerAgent();
  // A first message, sent from the welcome or a specialist's page: shown at once, before its conversation exists.
  const first = pending?.awaiting && pending.conversationId === null && (view.kind === 'empty' || view.kind === 'agent') ? pending.text : null;
  return (
    <>
      {isMobile && <MobileNav />}
      <div className="ag-chat-thread-pane flex-1 flex flex-col min-h-0 overflow-hidden">
        <ChatErrorBoundary>
          {first && <FirstMessagePending text={first} agentSlug={view.kind === 'agent' ? view.slug : chosen === 'auto' ? 'pilot' : chosen} />}
          {view.kind === 'empty' && !first && <EmptyState />}
          {view.kind === 'conversation' && <ConversationView planId={view.planId} />}
          {view.kind === 'channel' && <ChannelView dept={view.dept} />}
          {view.kind === 'agent' && !first && <DirectAgentView key={view.slug} slug={view.slug} />}
          {view.kind === 'chat' && view.conversationId && (
            <ChatView
              conversationId={view.conversationId}
              agentSlug={view.agentSlug}
              pendingUserText={pending?.conversationId === view.conversationId ? pending.text : null}
              awaitingReply={pending?.conversationId === view.conversationId && pending.awaiting}
            />
          )}
        </ChatErrorBoundary>
      </div>
      {/* The composer sits BELOW the scrolling thread (never over it), aligned to the reading width. */}
      <div
        className="ag-chat-composer-dock px-3 sm:px-6 pt-1 pb-3 shrink-0"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
      >
        <div className="ag-thread">
          <ChatErrorBoundary>
            <ChatComposerPro
              restrictDepartment={view.kind === 'channel' ? view.dept : undefined}
              autoFocus
            />
          </ChatErrorBoundary>
        </div>
      </div>
    </>
  );
}
