import { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { AgentDept } from '@/data/agentProfiles';
import { setChatOpener } from '@/lib/chatCommandBus';
import type { RunDiagnosticsSource } from '@/lib/qualifiedLead/diagnostics';
import { conversationBucket, openSelectionTarget } from '@/lib/workbench/workbenchSession';

export type ChatViewKind =
  | { kind: 'empty' }
  | { kind: 'conversation'; planId: string }
  | { kind: 'channel'; dept: AgentDept }
  | { kind: 'agent'; slug: string }
  | { kind: 'chat'; conversationId: string; agentSlug: string };

export type ChatMode = 'closed' | 'drawer' | 'fullscreen';

export const CHANNEL_DEFAULT_AGENT: Record<AgentDept, string> = {
  talent: 'scout',
  growth: 'penn',
  intelligence: 'hawk',
  content: 'scribe',
  operations: 'scout',
};

interface PendingState {
  /** null: the first message of a conversation the server has not created yet */
  conversationId: string | null;
  text: string;
  awaiting: boolean;
}

export interface LeadRecommendedAction {
  action: string;
  label: string;
  reason: string;
  estimated_credits?: number;
}

export interface LeadResultsPanelMeta {
  kind: 'lead_results';
  title: string;
  subtitle: string;
  source_type: string;
  lead_count: number;
  enrichable_count: number;
  lead_candidate_ids: string[];
  plan_id: string;
  actions: string[];
  // Extended (optional / additive) — union of main's spreadsheet metadata and
  // the branch's account/contact model. Older `lead_results` panels omit these.
  view?: 'spreadsheet' | 'cards';
  account_count?: number;
  contact_count?: number;
  locked_columns?: string[];
  available_actions?: string[];
  recommended_next_action?: LeadRecommendedAction;
  // Branch account/contact fields emitted by run-agent's ui_panel.
  can_draft?: boolean;
  contact_status?: 'needs_contact' | 'contact_found';
  recommended_persona?: { personas: string[]; primary: string; reason: string };
  next_action?: { action: string; label: string; reason: string };
  // AI Source Planner — Workbench Insights (search-strategy summary, not raw JSON).
  insights?: {
    source?: string | null;
    planner?: string | null;
    primary_query?: string | null;
    role_aliases?: string[];
    attempts?: string[];
    raw_reviewed?: number | null;
    accepted?: number | null;
    rejected?: number | null;
    duplicates?: number | null;
    main_reject_reasons?: string[];
  } | null;
  // Humanized outcome + next-action pills (complete/partial/failed).
  outcome?: { status: 'complete' | 'partial' | 'failed'; line: string; quality_lines: string[] } | null;
  next_actions?: string[];
  source_brief?: string | null;
  // Qualified-lead run context (query, family, titles, quota, planner, terminal
  // status). Identical for every row; threaded into the CSV export so a
  // disappointing run can be explained from the file alone.
  qualified_lead_run?: RunDiagnosticsSource | null;
}

export interface WorkbenchSelection {
  planId: string;
  taskId?: string | null;
  agentSlug?: string | null;
  toolCallId?: string | null;
  panel?: LeadResultsPanelMeta | null;
  conversationId?: string | null;
}

interface Ctx {
  mode: ChatMode;
  view: ChatViewKind;
  height: number;
  pending: PendingState | null;
  workbenchOpen: boolean;
  workbenchClosing: boolean;
  workbenchWidth: number;
  /**
   * The Workbench for the conversation the user is CURRENTLY looking at.
   *
   * Null when this conversation has never opened one — never the previous
   * chat's selection, which is what it used to be.
   */
  selectedOutput: WorkbenchSelection | null;
  /** The conversation that owns the Workbench. Null outside a chat view. */
  activeConversationId: string | null;
  historyOpen: boolean;
  open: () => void;
  close: () => void;
  toggleFullscreen: () => void;
  setHeight: (h: number) => void;
  setView: (v: ChatViewKind) => void;
  setPending: (p: PendingState | null) => void;
  openWorkbench: (sel: WorkbenchSelection) => void;
  closeWorkbench: () => void;
  setWorkbenchWidth: (w: number) => void;
  openHistory: () => void;
  closeHistory: () => void;
  toggleHistory: () => void;
  /**
   * True while the history is a column in the layout (desktop) rather than a drawer over the chat
   * (mobile). A docked sidebar is not a layer: Escape then closes the chat, not the sidebar.
   */
  setHistoryDocked: (docked: boolean) => void;
  composerFocused: boolean;
  setComposerFocused: (v: boolean) => void;
}

const ChatWorkspaceContext = createContext<Ctx | null>(null);

export const ChatWorkspaceProvider = ({ children }: { children: ReactNode }) => {
  const [mode, setMode] = useState<ChatMode>('closed');
  const [view, setView] = useState<ChatViewKind>({ kind: 'empty' });
  const [height, setHeight] = useState<number>(70);
  const [pending, setPending] = useState<PendingState | null>(null);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [workbenchClosing, setWorkbenchClosing] = useState(false);
  const [workbenchWidth, setWorkbenchWidth] = useState(520);
  // ONE SELECTION PER CONVERSATION, not one for the whole app.
  //
  // The single `selectedOutput` this replaced survived every chat switch, so a
  // new conversation rendered the previous one's plan_id and showed its leads.
  // Keying by conversation both clears the new chat and restores the old one on
  // the way back, with no second mechanism to keep in sync.
  const [selectionByConversation, setSelectionByConversation] =
    useState<Record<string, WorkbenchSelection>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  // Read by the Escape handler, which is registered once.
  const historyOpenRef = useRef(historyOpen);
  historyOpenRef.current = historyOpen;
  const historyDockedRef = useRef(false);
  const setHistoryDocked = useCallback((docked: boolean) => { historyDockedRef.current = docked; }, []);
  const [composerFocused, setComposerFocusedState] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // NOTE: do NOT auto-close history on focus. That coupling caused layout
  // jumps the moment the user clicked into the composer. History collapse is
  // now an explicit user action (or first-keystroke handled by the composer).
  const setComposerFocused = useCallback((v: boolean) => {
    setComposerFocusedState(v);
  }, []);

  // The chat view is the authority on which conversation is on screen; the
  // Workbench does not get its own, separately-updated copy that could disagree.
  const activeConversationId = view.kind === 'chat' ? view.conversationId : null;

  const selectedOutput = useMemo(
    () => selectionByConversation[conversationBucket(null, activeConversationId)] ?? null,
    [selectionByConversation, activeConversationId],
  );

  const openWorkbench = useCallback((sel: WorkbenchSelection) => {
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    setWorkbenchClosing(false);
    // The selection's OWN conversation wins. A card opened from history
    // belongs to the chat it came from, not to whatever is on screen.
    const target = openSelectionTarget({ chatClosed: mode === 'closed', selectionConversationId: sel.conversationId, activeConversationId });
    setSelectionByConversation((prev) => ({ ...prev, [target.bucket]: sel }));
    if (target.leaveChat) setView({ kind: 'empty' });
    setWorkbenchOpen(true);
    // The Workbench is drawn inside the workspace: from another page (Signals) that must open too.
    setMode((m) => (m === 'closed' ? 'fullscreen' : m));
  }, [activeConversationId, mode]);
  const closeWorkbench = useCallback(() => {
    setWorkbenchClosing(true);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setWorkbenchOpen(false);
      setWorkbenchClosing(false);
      closeTimerRef.current = null;
    }, 300);
  }, []);
  const openHistory = useCallback(() => setHistoryOpen(true), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);
  const toggleHistory = useCallback(() => setHistoryOpen((v) => !v), []);

  const open = useCallback(() => setMode((m) => (m === 'closed' ? 'fullscreen' : m)), []);
  const close = useCallback(() => setMode('closed'), []);

  // Let the chat command bus open/mount the workspace when a card action fires
  // while the chat is closed (otherwise the command would be buffered forever).
  useEffect(() => {
    setChatOpener(open);
    return () => setChatOpener(null);
  }, [open]);
  const toggleFullscreen = useCallback(() => {
    setMode((m) => (m === 'closed' ? 'fullscreen' : 'closed'));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      // Cmd/Ctrl+J toggles the chat. Cmd/Ctrl+K belongs to the command palette (the top bar promises it).
      if (meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setMode((m) => (m === 'closed' ? 'fullscreen' : 'closed'));
      } else if (meta && e.key === '\\') {
        // Cmd/Ctrl+\ only opens (the old dock's shortcut, kept when the dock became the top-bar launcher).
        e.preventDefault();
        setMode((m) => (m === 'closed' ? 'fullscreen' : m));
      } else if (e.key === 'Escape') {
        // ESCAPE CLOSES THE TOPMOST THING, NOT EVERYTHING. Escape closing the
        // workspace is the dock's shortcut and stays. But it used to close the
        // workspace on the same keypress that closed a menu, a dialog, the
        // history drawer or the composer's popup — Escape in "Rename" lost the
        // whole chat. A layer that handles Escape marks the event
        // (`preventDefault`: Radix menus, dialogs and the history sheet do,
        // and so do the workspace's own popups); this closes the workspace only
        // when nothing above it took the key.
        if (e.defaultPrevented) return;
        // Layers that listen on window/document after this one run later in
        // the same dispatch; decide once the event has finished dispatching.
        setTimeout(() => {
          if (e.defaultPrevented) return;
          if (historyOpenRef.current && !historyDockedRef.current) { setHistoryOpen(false); return; }
          setMode((m) => (m === 'closed' ? m : 'closed'));
        }, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <ChatWorkspaceContext.Provider
      value={{ mode, view, height, pending, workbenchOpen, workbenchClosing, workbenchWidth, selectedOutput, activeConversationId, historyOpen, open, close, toggleFullscreen, setHeight, setView, setPending, openWorkbench, closeWorkbench, setWorkbenchWidth, openHistory, closeHistory, toggleHistory, setHistoryDocked, composerFocused, setComposerFocused }}
    >
      {children}
    </ChatWorkspaceContext.Provider>
  );
};

export function useChatWorkspace() {
  const ctx = useContext(ChatWorkspaceContext);
  if (!ctx) throw new Error('useChatWorkspace must be used inside ChatWorkspaceProvider');
  return ctx;
}

/** The same context, or null outside a ChatWorkspaceProvider (e.g. a dev preview). */
export function useOptionalChatWorkspace() {
  return useContext(ChatWorkspaceContext);
}
