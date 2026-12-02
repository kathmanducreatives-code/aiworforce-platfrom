import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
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

import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import ResizableWorkspaceSplit from './ResizableWorkspaceSplit';
import { ChatPaneWidthProvider } from './ChatPaneWidthContext';
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { useConversationActions } from '@/hooks/useConversationActions';
import { resolveAgent } from '@/lib/agentResolver';

const NARROW_SPLIT_THRESHOLD = 1000;

export default function ChatWorkspace() {
  const { mode, view, close, setView, pending, workbenchOpen, workbenchClosing, historyOpen, openHistory, closeHistory, toggleHistory, closeWorkbench } = useChatWorkspace();
  const isMobile = useIsMobile();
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
  }, [mode, view.kind, setView]);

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

  return (
    <TooltipProvider delayDuration={300}>
      <AnimatePresence>
        {mode !== 'closed' && (
          <motion.div
            key="chat-workspace"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            className={cn(
              'ag-chat fixed inset-0 z-40',
              'bg-background',
              'flex flex-col',
            )}
            style={{ height: '100dvh' }}
            role="dialog"
            aria-modal="true"
            aria-label="AI Workforce Chat"
          >
            {/* Top bar */}
            <div className="flex items-center justify-between px-3 h-12 border-b border-[var(--ag-border)]/70 bg-[var(--ag-bg)] shrink-0">
              <div className="flex items-center gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={openHistory}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-white/[0.05] text-muted-foreground hover:text-foreground transition-colors"
                      aria-label="Conversation history"
                    >
                      <PanelLeft className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">Conversation history</TooltipContent>
                </Tooltip>
                <div className="flex items-center gap-2 text-[14px] font-medium tracking-[-0.005em] text-foreground pl-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
                  ScreeningPilot · AI Workforce
                </div>
                <div className="hidden md:flex pl-3 ml-1 border-l border-white/[0.06]">
                  <AgentPresenceBar
                    activeSlug={view.kind === 'chat' ? view.agentSlug : view.kind === 'agent' ? view.slug : 'pilot'}
                    working={view.kind === 'chat' && !!pending?.awaiting && pending.conversationId === view.conversationId}
                  />
                </div>

              </div>
              <div className="flex items-center gap-1">
                <WorkbenchToggleButton />
                <NewChatButton />

                <button
                  onClick={close}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-white/[0.05] text-muted-foreground hover:text-foreground transition-colors"
                  title="Close (Esc)"
                  aria-label="Close chat (Esc)"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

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
                <div className="flex items-center gap-1 px-3 h-9 border-b border-white/[0.06] bg-[#0a0d12]/60 shrink-0">
                  <button
                    onClick={() => setTabbedView('chat')}
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[12px] px-3 h-7 rounded-md transition-colors',
                      tabbedView === 'chat' ? 'bg-emerald-500/10 text-emerald-200 border border-emerald-500/30' : 'text-[#7D8590] hover:text-[#C9D1D9]',
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Chat
                  </button>
                  <button
                    onClick={() => setTabbedView('workbench')}
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[12px] px-3 h-7 rounded-md transition-colors',
                      tabbedView === 'workbench' ? 'bg-emerald-500/10 text-emerald-200 border border-emerald-500/30' : 'text-[#7D8590] hover:text-[#C9D1D9]',
                    )}
                  >
                    <FlaskConical className="h-3.5 w-3.5" /> Workbench
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden relative">
                  <div className={cn('absolute inset-0 flex flex-col', tabbedView === 'chat' ? '' : 'hidden')}>
                    <ChatPaneWidthProvider width={viewportW}>
                      <ChatPane isMobile={isMobile} view={view} pending={pending} />
                    </ChatPaneWidthProvider>
                  </div>
                  <div className={cn('absolute inset-0 flex flex-col bg-[#0a0d12]', tabbedView === 'workbench' ? '' : 'hidden')}>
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

            {/* Workbench (mobile fullscreen overlay) */}
            {workbenchOpen && isMobile && (
              <div className="absolute inset-0 z-50 bg-[#0a0d12]">
                <ChatErrorBoundary>
                  <WorkbenchPanel />
                </ChatErrorBoundary>
              </div>
            )}

            {/* Conversation history drawer */}
            <Sheet open={historyOpen} onOpenChange={(o) => (o ? openHistory() : closeHistory())}>
              <SheetContent side="left" className="p-0 w-[300px] sm:max-w-[320px] bg-background border-r border-white/[0.06]">
                {/* The drawer is a dialog: it needs a name for screen readers. The
                    visible list already says what it is, so the title is sr-only. */}
                <SheetTitle className="sr-only">Conversations</SheetTitle>
                <SheetDescription className="sr-only">Your chats and channels. Press Escape to close.</SheetDescription>
                <div className="h-full flex flex-col">
                  <ConversationsSidebar wide />
                </div>
              </SheetContent>
            </Sheet>
          </motion.div>
        )}
      </AnimatePresence>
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
            'h-7 px-2 inline-flex items-center gap-1.5 rounded text-[12px] transition-colors',
            workbenchOpen
              ? 'bg-emerald-500/10 text-emerald-200 border border-emerald-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5',
            disabled ? 'opacity-40 cursor-not-allowed' : '',
          )}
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

function MobileNav() {

  const { setView } = useChatWorkspace();
  const tabs: { id: string; label: string; onClick: () => void }[] = [
    { id: 'home', label: 'Home', onClick: () => setView({ kind: 'empty' }) },
    { id: 'channels', label: '#talent', onClick: () => setView({ kind: 'channel', dept: 'talent' }) },
    { id: 'team', label: `@${resolveAgent('aria').name}`, onClick: () => setView({ kind: 'agent', slug: 'aria' }) },
  ];
  return (
    <div className="flex items-center gap-1.5 px-3 py-2 border-b border-[var(--ag-border)]/70 overflow-x-auto shrink-0">
      {tabs.map((t) => (
        <button key={t.id} onClick={t.onClick}
          className="text-[12.5px] px-3 py-1.5 rounded-full border border-[var(--ag-border)] hover:bg-white/[0.05] text-[var(--ag-text-2)] hover:text-[var(--ag-text)] whitespace-nowrap transition-colors">
          {t.label}
        </button>
      ))}
    </div>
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
  return (
    <>
      {isMobile && <MobileNav />}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <ChatErrorBoundary>
          {view.kind === 'empty' && <EmptyState />}
          {view.kind === 'conversation' && <ConversationView planId={view.planId} />}
          {view.kind === 'channel' && <ChannelView dept={view.dept} />}
          {view.kind === 'agent' && <DirectAgentView slug={view.slug} />}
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
        className="px-3 sm:px-6 pt-1 pb-3 bg-background shrink-0"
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
