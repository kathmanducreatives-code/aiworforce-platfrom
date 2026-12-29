import { subscribeChatDraft } from '@/lib/chatDraft';
import { setComposerDraft, setHandoffOrigin, useComposerDraft, type ComposerAgentChoice, setDraftAbout, useDraftAbout } from '@/lib/chat/composerDraft';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, Hash, Loader2, Slash, X, AtSign, ChevronDown, Check } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { AGENT_PROFILES, type AgentProfile, type AgentDept } from '@/data/agentProfiles';
import { useAgents } from '@/hooks/useAgents';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useChatWorkspace, CHANNEL_DEFAULT_AGENT } from '@/contexts/ChatWorkspaceContext';
import { pilotChat } from '@/lib/pilotChat';
import { resolveAgent } from '@/lib/agentResolver';
import { subscribeChatCommand } from '@/lib/chatCommandBus';
import { agentExperience } from '@/lib/agentExperience/experience';
import { useEntryAgent } from '@/hooks/useEntryAgent';
import { toast } from 'sonner';

const DEPTS: { id: AgentDept; label: string; description: string }[] = [
  { id: 'talent', label: 'talent', description: 'Sourcing & screening' },
  { id: 'growth', label: 'growth', description: 'Outreach & leads' },
  { id: 'intelligence', label: 'intelligence', description: 'Market & competitor signals' },
  { id: 'content', label: 'content', description: 'Posts & narratives' },
];

const COMMANDS = [
  { id: 'plan', label: '/plan', desc: 'Show the current active plan' },
  { id: 'agents', label: '/agents', desc: 'List your AI workforce' },
  { id: 'history', label: '/history', desc: 'Show completed conversations' },
  { id: 'brain', label: '/brain', desc: 'Open Company Brain' },
  { id: 'clear', label: '/clear', desc: 'Clear current view' },
];

const AGENT_HEX: Record<string, string> = {
  scout: '#3B82F6',
  aria: '#8B5CF6',
  penn: '#39c4a9',
  hawk: '#14B8A6',
  scribe: '#A855F7',
};

function InitialCircle({ slug, name, size = 20 }: { slug: string; name: string; size?: number }) {
  const hex = AGENT_HEX[slug] ?? '#7D8590';
  return (
    <div
      className="rounded-full flex items-center justify-center shrink-0"
      style={{
        width: size,
        height: size,
        backgroundColor: `${hex}26`,
        color: hex,
        fontSize: size <= 20 ? 10 : 11,
        fontWeight: 600,
        lineHeight: 1,
      }}
      aria-hidden
    >
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

/** A suggestion fills the composer with its own words, or with a longer request it stands for. */
type Suggestion = string | { label: string; text: string };
const labelOf = (s: Suggestion) => (typeof s === 'string' ? s : s.label);
const textOf = (s: Suggestion) => (typeof s === 'string' ? s : s.text);

interface Props {
  restrictDepartment?: AgentDept;
  placeholder?: string;
  autoFocus?: boolean;
  /**
   * An ENTRY POINT into Workforce Chat (the dashboard's composer, the bar on other pages): an intentional
   * focus — click, tap or keyboard — opens the chat, whose composer continues with this draft and agent.
   * Hover never opens it. Closing the chat returns focus here without reopening it.
   */
  openOnFocus?: boolean;
  /**
   * Take part in the app-wide command delivery (`chat:send`, `chat:prefill`, the
   * buffered command bus, prepared drafts). Exactly ONE composer may — the chat
   * workspace's. A second, page-embedded composer (the dashboard's) passes false,
   * or every page/card command would be submitted twice and the bus handler would
   * move to whichever composer mounted last.
   */
  listen?: boolean;
  /** Suggestions written from the Company Brain, shown by an embedded composer. In the chat the page offers them. */
  suggestions?: readonly Suggestion[];
  /** Page-embedded form: suggestions sit under the composer as chips, always visible while it is empty. */
  embedded?: boolean;
  /** Pre-fill THIS composer (not the app-wide draft bus). A new nonce re-applies the same text. */
  draft?: { text: string; nonce: number } | null;
}

export default function ChatComposerPro({ restrictDepartment, placeholder, autoFocus, openOnFocus, listen = true, suggestions = [], embedded = false, draft }: Props) {
  const navigate = useNavigate();
  const { workspaceId } = useWorkspace();
  const { agents } = useAgents(workspaceId);
  const { open, mode, view, setView, setPending, setComposerFocused } = useChatWorkspace();

  // The draft is SHARED between an entry composer and the workspace composer (lib/chat/composerDraft.ts),
  // so text and the chosen specialist survive opening and closing the chat. Other composers keep their own.
  const shareDraft = listen || !!openOnFocus;
  const shared = useComposerDraft();
  const [localValue, setLocalValue] = useState('');
  const value = shareDraft ? shared.text : localValue;
  const setValue = useCallback((v: string) => { if (shareDraft) setComposerDraft({ text: v }); else setLocalValue(v); }, [shareDraft]);
  const [popup, setPopup] = useState<null | 'mention' | 'channel' | 'command'>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [focused, setFocused] = useState(false);
  // The specialist the person CHOSE in the selector. 'auto' leaves routing to the server, exactly as
  // before; a choice is sent as the existing explicit `agent` (the same field an @mention sends).
  const [localAgent, setLocalAgent] = useState<ComposerAgentChoice>('auto');
  const chosenAgent = shareDraft ? shared.agent : localAgent;
  const setChosenAgent = useCallback((a: ComposerAgentChoice) => { if (shareDraft) setComposerDraft({ agent: a }); else setLocalAgent(a); }, [shareDraft]);
  // On the Overview the recipient is one answer for the heading, the cards and this selector (useEntryAgent).
  const [entryAgent, chooseEntryAgent] = useEntryAgent();
  // The record a page's prepared question is about: only on the page of the agent it was prepared for.
  const draftAbout = useDraftAbout();
  const about = shareDraft && view.kind === 'agent' && view.slug === draftAbout?.agent ? draftAbout : null;
  const taRef = useRef<HTMLTextAreaElement>(null);
  // The workspace's composer keeps the canonical id; any other composer on screen (the dashboard's) gets
  // its own, so the label, the hint and focus never resolve to the wrong one.
  const uid = useId();
  const inputId = listen ? 'chat-composer-input' : `chat-composer-input-${uid.replace(/:/g, '')}`;
  const hintId = `${inputId}-hint`;
  const surfaceRef = useRef<HTMLDivElement>(null);
  // Entry point: set while the chat it opened is showing; a focus WE restore on close must not reopen it.
  const handedOffRef = useRef(false);
  const restoringFocusRef = useRef(false);
  const composingRef = useRef(false); // IME composition guard
  const autosizeRafRef = useRef<number | null>(null);

  const mentionCandidates = useMemo(
    () =>
      AGENT_PROFILES
        .filter((a) => !restrictDepartment || a.department === restrictDepartment)
        .filter((a) => a.name.toLowerCase().startsWith(query.toLowerCase())),
    [query, restrictDepartment],
  );

  const channelCandidates = useMemo(() => DEPTS.filter((d) => d.id.startsWith(query.toLowerCase())), [query]);
  const commandCandidates = useMemo(() => COMMANDS.filter((c) => c.id.startsWith(query.toLowerCase())), [query]);

  // Auto-resize — coalesced via rAF so fast typing/paste doesn't thrash layout.
  useLayoutEffect(() => {
    if (autosizeRafRef.current != null) cancelAnimationFrame(autosizeRafRef.current);
    autosizeRafRef.current = requestAnimationFrame(() => {
      const el = taRef.current;
      if (!el) return;
      const prev = el.style.height;
      el.style.height = 'auto';
      const next = Math.min(el.scrollHeight, 240) + 'px';
      if (prev !== next) el.style.height = next;
    });
    return () => {
      if (autosizeRafRef.current != null) cancelAnimationFrame(autosizeRafRef.current);
    };
  }, [value]);

  useEffect(() => {
    if (!autoFocus) return;
    const el = taRef.current;
    if (!el) return;
    if (mode === 'closed') return;
    // Continue a handed-off draft: focus at once (no waiting for the entrance animation), caret at the end.
    // Keyed on `mode` too: reopening while the close animation still runs reverses that same element instead of
    // remounting it, so a mount-only effect would leave focus on the dashboard.
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [autoFocus, mode]);

  /** Entry point → Workforce Chat. Records where it started, so the chat can grow out of this composer. */
  const handOff = useCallback(() => {
    const r = surfaceRef.current?.getBoundingClientRect();
    setHandoffOrigin(r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
    handedOffRef.current = true;
    // A specialist was chosen: continue on its own page, unless its conversation is already the one open.
    if (agentExperience(chosenAgent) && !(view.kind === 'chat' && resolveAgent(view.agentSlug).id === chosenAgent)) {
      setView({ kind: 'agent', slug: chosenAgent });
    }
    open();
  }, [open, chosenAgent, view, setView]);

  useEffect(() => {
    if (!draft) return;
    if (shareDraft) setDraftAbout(null);
    setValue(draft.text);
    // An entry composer hands a prepared request to the chat (prefilled, focused, not sent).
    if (openOnFocus) { handOff(); return; }
    requestAnimationFrame(() => {
      const el = taRef.current;
      el?.focus();
      el?.setSelectionRange(draft.text.length, draft.text.length);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- re-apply only for a new draft (its nonce)
  }, [draft]);

  // The chat closed: hand keyboard focus back to the entry composer, caret at the end, without reopening.
  const prevModeRef = useRef(mode);
  useEffect(() => {
    const was = prevModeRef.current;
    prevModeRef.current = mode;
    if (!openOnFocus || was === 'closed' || mode !== 'closed' || !handedOffRef.current) return;
    handedOffRef.current = false;
    const el = taRef.current;
    if (!el) return;
    restoringFocusRef.current = true;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
    restoringFocusRef.current = false;
  }, [mode, openOnFocus]);

  // Stable ref to the latest submit() so window listeners never go stale
  // (and StrictMode double-mount can't drop/duplicate dispatched sends).
  const submitRef = useRef<(text: string, opts?: Parameters<typeof submit>[1]) => void>(() => {});

  // External prefill (from EmptyState rows)
  useEffect(() => {
    if (!listen) return;
    const onPrefill = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (typeof detail !== 'string') return;
      setDraftAbout(null); // other words: not about that record any more
      setValue(detail);
      requestAnimationFrame(() => {
        const el = taRef.current;
        el?.focus();
        el?.setSelectionRange(detail.length, detail.length);
      });
    };
    const onSend = (e: Event) => {
      const raw = (e as CustomEvent).detail;
      // Back-compat: plain string detail still works (treated as freeform).
      const detail = typeof raw === 'string'
        ? { text: raw, conversation_id: null as string | null }
        : (raw && typeof raw === 'object' && typeof (raw as { text?: unknown }).text === 'string'
            ? (raw as { text: string; conversation_id?: string | null; action_source?: string; metadata?: Record<string, unknown> })
            : null);
      if (!detail || !detail.text.trim()) return;
      submitRef.current(detail.text, {
        conversationIdOverride: detail.conversation_id ?? null,
        actionSource: detail.action_source ?? null,
        metadata: detail.metadata,
      });
    };
    const unsubscribeDraft = subscribeChatDraft((text) => onPrefill(new CustomEvent('chat:prefill', { detail: text })));
    window.addEventListener('chat:prefill', onPrefill);
    window.addEventListener('chat:send', onSend);
    // Buffered command bus (Signals/Content card actions). Delivery is deferred
    // to the next frame so submitRef is assigned even when this fires during the
    // same mount that flushes buffered commands.
    const unsubscribe = subscribeChatCommand((cmd) => {
      requestAnimationFrame(() => {
        submitRef.current(cmd.text, {
          conversationIdOverride: cmd.conversation_id ?? null,
          actionSource: cmd.action_source ?? null,
          metadata: cmd.metadata,
          pageEntry: cmd.entry === 'page',
        });
      });
    });
    return () => {
      unsubscribeDraft();
      window.removeEventListener('chat:prefill', onPrefill);
      window.removeEventListener('chat:send', onSend);
      unsubscribe();
    };
  }, [listen]);

  const detectPopup = (text: string, caret: number) => {
    const upTo = text.slice(0, caret);
    const m = upTo.match(/(?:^|\s)([@#/])(\w*)$/);
    if (m) {
      setPopup(m[1] === '@' ? 'mention' : m[1] === '#' ? 'channel' : 'command');
      setQuery(m[2] ?? '');
      setActiveIdx(0);
    } else {
      setPopup(null); setQuery('');
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const v = e.target.value;
    setValue(v);
    // Typing into an entry composer that already had focus (returned to it when the chat closed) is intent too.
    if (openOnFocus && mode === 'closed') handOff();
    // Only run popup detection when a trigger char is at/near the caret or
    // a popup is already open. Avoids per-keystroke state churn on plain text.
    const caret = e.target.selectionStart ?? v.length;
    const prevChar = caret > 0 ? v[caret - 1] : '';
    if (popup || prevChar === '@' || prevChar === '#' || prevChar === '/') {
      detectPopup(v, caret);
    }
  };

  const replaceTrigger = (_trigger: '@' | '#' | '/', insert: string) => {
    const el = taRef.current;
    const caret = el?.selectionStart ?? value.length;
    const upTo = value.slice(0, caret);
    const after = value.slice(caret);
    const replaced = upTo.replace(/(?:^|\s)([@#/])(\w*)$/, (m) => {
      const lead = m.startsWith(' ') ? ' ' : '';
      return `${lead}${insert} `;
    });
    const next = replaced + after;
    setValue(next);
    setPopup(null);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = replaced.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const runCommand = (cmdId: string) => {
    setPopup(null); setValue('');
    if (cmdId === 'brain') { navigate('/company-brain'); return; }
    if (cmdId === 'agents') { setView({ kind: 'channel', dept: 'talent' }); return; }
    if (cmdId === 'history') return;
    if (cmdId === 'clear') { setView({ kind: 'empty' }); return; }
    if (cmdId === 'plan') return;
  };

  const submit = async (
    override?: string,
    given?: {
      conversationIdOverride?: string | null;
      actionSource?: string | null;
      metadata?: Record<string, unknown>;
      /** Sent from a page, not from a card in a conversation — see `ChatCommandPayload.entry`. */
      pageEntry?: boolean;
    },
  ) => {
    const text = (override ?? value).trim();
    if (!text || submitting) return;
    // A page's prepared question, sent by the person: the same request the page itself would have made.
    const attached = override ? null : about;
    const opts: typeof given = attached ? { actionSource: attached.actionSource, metadata: attached.metadata, pageEntry: true } : given;

    // A PAGE ENTRY POINT IS NOT A CARD. It still carries its `action_source` and
    // metadata to Pilot, but it has no originating conversation to lose, so it
    // starts a fresh one instead of being refused.
    const isCardAction = !!opts?.actionSource && !opts?.pageEntry;

    // Resolve target agent slug
    const mentionMatch = text.match(/@(\w+)/);
    let mentioned: AgentProfile | undefined;
    if (mentionMatch) {
      const name = mentionMatch[1].toLowerCase();
      mentioned = AGENT_PROFILES.find((a) => a.name.toLowerCase() === name);
    }
    let agentSlug: string;
    // A command from a department's own panel addresses that department's agent (the Signals
    // panel → LISA), not the composer's fallback.
    const department = typeof opts?.metadata?.department === 'string' ? (opts.metadata.department as string) : null;
    if (mentioned) agentSlug = mentioned.id;
    else if (department) agentSlug = department;
    else if (view.kind === 'chat') agentSlug = view.agentSlug;
    else if (view.kind === 'agent') agentSlug = view.slug;
    else if (view.kind === 'channel') agentSlug = CHANNEL_DEFAULT_AGENT[view.dept];
    else agentSlug = 'scout';
    // Sent to pilot-chat only when the user CHOSE the agent; an ordinary thread is routed by the
    // server (it used to be computed here and never sent, so ATLAS/LYRA requests reached ORION).
    // On a specialist's own page the page says who it goes to (the selector is not shown there).
    const chosen = chosenAgent !== 'auto' && view.kind !== 'agent' ? chosenAgent : null;
    const addressedAgent = mentioned ? mentioned.id : department ? department : chosen ? chosen : view.kind === 'agent' ? view.slug : undefined;
    if (!mentioned && !department && chosen) agentSlug = chosen;

    // Card actions MUST carry their origin conversation_id. Never fall back to
    // the active view (which may have changed) and never silently create a
    // new conversation.
    const explicitOverride = opts?.conversationIdOverride ?? null;
    const conversationId = isCardAction || opts?.pageEntry
      // A page entry never borrows whichever thread happens to be open: its
      // back-references ("this signal", "that post") must not resolve there.
      ? explicitOverride
      : (explicitOverride ?? (view.kind === 'chat' ? view.conversationId : null));

    if (isCardAction && !conversationId) {
      toast.error('Action lost its chat context. Please retry from the original conversation.');
      return;
    }

    if (!workspaceId) {
      toast.error('No workspace selected');
      return;
    }

    open();
    setSubmitting(true);
    // Clear composer FIRST so the user can keep typing the next message
    // immediately, then stash optimistic pending state.
    if (!override) setValue('');
    // A first message has no conversation yet (`null`): the page it was sent from shows it until there is one.
    if (conversationId || attached || (!isCardAction && !opts?.pageEntry)) setPending({ conversationId, text, awaiting: true });
    try {
      const result = await pilotChat({
        message: text,
        workspace_id: workspaceId,
        conversation_id: conversationId,
        metadata: opts?.metadata,
        action_source: opts?.actionSource ?? undefined,
        ...(opts?.pageEntry ? { entry: 'page' as const } : {}),
        ...(addressedAgent ? { agent: addressedAgent } : {}),
      });
      const newConvId = result?.conversation_id;
      // The composer names whoever ANSWERED (LISA, ORION…), not the agent it guessed before sending.
      const repliedAs = typeof result?.message?.agent_slug === 'string' && result.message.agent_slug ? result.message.agent_slug : null;
      if (!isCardAction && !conversationId && typeof newConvId === 'string' && newConvId) {
        setView({ kind: 'chat', conversationId: newConvId, agentSlug: repliedAs ?? agentSlug });
      } else if (repliedAs && view.kind === 'chat' && view.conversationId === newConvId && view.agentSlug !== repliedAs) {
        setView({ kind: 'chat', conversationId: newConvId, agentSlug: repliedAs });
      }
      setPending(null);
    } catch (e) {
      setPending(null);
      // Restore the user's text so they don't lose it on failure.
      if (!override) { setValue(text); if (attached) setDraftAbout(attached); }
      toast.error('Could not send message', { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  // Keep submitRef pointing at the latest closure so window listeners
  // dispatched via chat:send always use current state.
  useEffect(() => {
    submitRef.current = (text, opts) => { void submit(text, opts); };
  });

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // IME composition guard — never act on Enter while user is composing
    // (kana, pinyin, hangul, etc.). `e.nativeEvent.isComposing` covers most
    // browsers; the ref catches the rest.
    const composing = composingRef.current || (e.nativeEvent as KeyboardEvent['nativeEvent'] & { isComposing?: boolean }).isComposing;
    if (composing) return;

    if (popup) {
      const list =
        popup === 'mention' ? mentionCandidates :
        popup === 'channel' ? channelCandidates :
        commandCandidates;
      if (list.length > 0) {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => (i + 1) % list.length); return; }
        if (e.key === 'ArrowUp')   { e.preventDefault(); setActiveIdx((i) => (i - 1 + list.length) % list.length); return; }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          if (popup === 'mention') replaceTrigger('@', `@${(list[activeIdx] as AgentProfile).name}`);
          else if (popup === 'channel') {
            replaceTrigger('#', '');
            setView({ kind: 'channel', dept: (list[activeIdx] as typeof DEPTS[number]).id });
            open();
          } else {
            replaceTrigger('/', '');
            runCommand((list[activeIdx] as typeof COMMANDS[number]).id);
          }
          return;
        }
      }
      // Handled here: the workspace's Escape must not also close the chat.
      if (e.key === 'Escape') { e.preventDefault(); setPopup(null); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const contextLabel =
    view.kind === 'channel' ? `# ${view.dept}` :
    view.kind === 'agent' && !(openOnFocus && entryAgent !== 'auto') ? `@ ${AGENT_PROFILES.find(p => p.id === view.slug)?.name ?? view.slug}` :
    null;

  const hasText = value.trim().length > 0;
  // WHO THIS GOES TO — a label, not a selector: the conversation's agent inside
  // a chat, the team otherwise. Routing is untouched (`submit` still decides).
  const askedFor = view.kind === 'agent' ? agentExperience(view.slug)?.placeholder
    : view.kind === 'channel' ? `Message #${view.dept}…`
    : view.kind === 'chat' && (chosenAgent !== 'auto' || view.agentSlug !== 'pilot') ? `Message ${resolveAgent(chosenAgent === 'auto' ? view.agentSlug : chosenAgent).name}…`
    : undefined;
  const recipientLabel = view.kind === 'chat' ? resolveAgent(view.agentSlug).name : 'Team';

  return (
    <div className="relative w-full">
      {/* Popups */}
      {popup === 'mention' && mentionCandidates.length > 0 && (
        <Popup>
          {mentionCandidates.map((a, i) => {
            const dbA = agents.find((db) => db.slug === a.id);
            const running = dbA?.status === 'running';
            return (
              <PopupRow
                key={a.id}
                active={i === activeIdx}
                onPick={() => replaceTrigger('@', `@${a.name}`)}
                onHover={() => setActiveIdx(i)}
              >
                <InitialCircle slug={a.id} name={a.name} size={20} />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-[var(--ag-fg)]">{a.name}</div>
                  <div className="text-[12px] text-[var(--ag-fg-3)] truncate">{a.role}</div>
                </div>
                {running && <span className="h-1.5 w-1.5 rounded-full bg-[#39c4a9]" />}
              </PopupRow>
            );
          })}
        </Popup>
      )}
      {popup === 'channel' && channelCandidates.length > 0 && (
        <Popup>
          {channelCandidates.map((d, i) => (
            <PopupRow key={d.id} active={i === activeIdx}
              onPick={() => { replaceTrigger('#', ''); setView({ kind: 'channel', dept: d.id }); open(); }}
              onHover={() => setActiveIdx(i)}>
              <Hash className="h-3.5 w-3.5 text-[var(--ag-fg-3)]" />
              <div className="flex-1 min-w-0">
                <div className="text-[13px] text-[var(--ag-fg)]">#{d.label}</div>
                <div className="text-[12px] text-[var(--ag-fg-3)] truncate">{d.description}</div>
              </div>
            </PopupRow>
          ))}
        </Popup>
      )}
      {popup === 'command' && commandCandidates.length > 0 && (
        <Popup>
          {commandCandidates.map((c, i) => (
            <PopupRow key={c.id} active={i === activeIdx}
              onPick={() => { replaceTrigger('/', ''); runCommand(c.id); }}
              onHover={() => setActiveIdx(i)}>
              <Slash className="h-3.5 w-3.5 text-[var(--ag-fg-3)]" />
              <div className="flex-1 min-w-0">
                <div className="text-[13px] text-[var(--ag-fg)] font-mono">{c.label}</div>
                <div className="text-[12px] text-[var(--ag-fg-3)] truncate">{c.desc}</div>
              </div>
            </PopupRow>
          ))}
        </Popup>
      )}

      {/* One shared material (agentory-chat.css `.ag-composer`): neutral translucent glass, thin edge, emerald focus. */}
      <div ref={surfaceRef} className={cn('ag-composer', embedded && 'ag-composer--embedded')} data-testid="chat-composer">
        {contextLabel && (
          <div className="flex items-center gap-1 px-4 pt-3 text-[12.5px] text-[var(--ag-text-2,#9298A3)]">
            <span className="inline-flex shrink-0 items-center gap-1 h-6 px-2 rounded-md bg-white/[0.05]">
              <span>{contextLabel}</span>
              <button
                onClick={() => setView({ kind: 'empty' })}
                className="ml-0.5 text-[var(--ag-text-3,#6B717C)] hover:text-[var(--ag-text,#ECEDEF)]"
                aria-label="Clear context"
                type="button"
              ><X className="h-3 w-3" /></button>
            </span>
            {about && (
              <span className="inline-flex min-w-0 items-center gap-1 h-6 px-2 rounded-md bg-white/[0.05]" data-testid="composer-about">
                <span className="truncate">About: {about.label}</span>
                <button type="button" onClick={() => setDraftAbout(null)} aria-label="Send without this record" title="Send without this record"
                  className="ml-0.5 shrink-0 text-[var(--ag-text-3,#6B717C)] hover:text-[var(--ag-text,#ECEDEF)]"><X className="h-3 w-3" /></button>
              </span>
            )}
          </div>
        )}

        <label htmlFor={inputId} className="sr-only">Message {recipientLabel}</label>
        <textarea
          id={inputId}
          ref={taRef}
          rows={1}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onClick={() => { if (openOnFocus && mode === 'closed') handOff(); }}
          onCompositionStart={() => { composingRef.current = true; }}
          onCompositionEnd={() => { composingRef.current = false; }}
          onFocus={() => {
            if (openOnFocus && mode === 'closed' && !restoringFocusRef.current) handOff();
            setComposerFocused(true);
            setFocused(true);
          }}
          onBlur={() => {
            setComposerFocused(false);
            setFocused(false);
          }}
          placeholder={placeholder ?? askedFor ?? 'Ask your AI workforce anything…'}
          aria-describedby={hintId}
          className="block w-full resize-none bg-transparent outline-none text-[15.5px] leading-[1.6] text-[var(--ag-text,#ECEDEF)] placeholder:text-[var(--ag-text-3,#6B717C)] max-h-[240px] min-h-[26px] px-4 pt-3.5 pb-1"
        />

        <div className="flex items-center gap-2 px-2.5 pb-2.5 pt-1">
          {!contextLabel && <AgentSelector
            value={openOnFocus ? entryAgent : chosenAgent}
            onChange={openOnFocus ? chooseEntryAgent : setChosenAgent}
            replyingAs={view.kind === 'chat' ? view.agentSlug : null}
            // in the chat, keep writing; on the dashboard, focusing the input would open the chat, so leave focus be
            onPicked={openOnFocus ? undefined : () => { const el = taRef.current; if (!el) return; el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); }}
          />}
          <span id={hintId} className={cn('ml-auto hidden sm:inline text-[12px] text-[var(--ag-text-3,#6B717C)] transition-opacity', focused || hasText ? 'opacity-100' : 'opacity-0')}>
            <span className="text-[var(--ag-text-2,#9298A3)]">Enter</span> to send · <span className="text-[var(--ag-text-2,#9298A3)]">Shift</span>+<span className="text-[var(--ag-text-2,#9298A3)]">Enter</span> new line
          </span>
          <button
            type="button"
            onClick={() => { void submit(); }}
            disabled={!hasText || submitting}
            className={cn(
              'h-8 w-8 shrink-0 rounded-full flex items-center justify-center transition-colors sm:ml-0 ml-auto',
              hasText && !submitting
                ? 'bg-[var(--ag-accent,#75C8B1)] text-[var(--ag-accent-ink,#090A0C)] hover:brightness-110'
                : 'bg-white/[0.06] text-[var(--ag-text-3,#6B717C)] cursor-not-allowed',
            )}
            aria-label={submitting ? 'Sending' : 'Send message'}
            data-testid="composer-send"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowUp className="h-4 w-4" aria-hidden />}
          </button>
        </div>
      </div>

      {embedded && !value && suggestions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" aria-label="Suggested requests">
          {suggestions.map((s) => (
            <button
              key={labelOf(s)}
              type="button"
              onClick={() => {
                const text = textOf(s);
                if (shareDraft) setDraftAbout(null);
                setValue(text);
                // An entry composer opens the chat with the suggestion in place, focused, not sent.
                if (openOnFocus) { handOff(); return; }
                requestAnimationFrame(() => { const el = taRef.current; el?.focus(); el?.setSelectionRange(text.length, text.length); });
              }}
              className="ag-suggestion h-8 max-w-full truncate rounded-full border border-[var(--ag-border,#2B2E35)] px-3 text-[12.5px] text-[var(--ag-text-2,#9298A3)] transition-colors hover:border-[var(--ag-border-strong,#3A3E47)] hover:text-[var(--ag-text,#ECEDEF)]"
            >
              {labelOf(s)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const SELECTABLE: Array<{ id: 'orion' | 'atlas' | 'lisa' | 'lyra' }> = [{ id: 'orion' }, { id: 'atlas' }, { id: 'lisa' }, { id: 'lyra' }];

/** Auto (server routing) or one specialist — sent as the existing explicit `agent`. */
function AgentSelector({ value, onChange, replyingAs, onPicked }: {
  value: ComposerAgentChoice;
  onChange: (v: ComposerAgentChoice) => void;
  replyingAs: string | null;
  /** After a choice (not an Escape), hand focus back to the text being written. */
  onPicked?: () => void;
}) {
  const current = value === 'auto' ? null : resolveAgent(value);
  const pickedRef = useRef(false);
  const pick = (v: ComposerAgentChoice) => { pickedRef.current = true; onChange(v); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="ag-agent-selector inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--ag-border,#2B2E35)] px-2.5 text-[12.5px] text-[var(--ag-text-2,#9298A3)] hover:text-[var(--ag-text,#ECEDEF)] hover:bg-white/[0.04] transition-colors"
          aria-label={`Send to: ${current ? current.name : 'Auto'}`}
          data-testid="agent-selector"
        >
          <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: current?.accentHex ?? 'var(--ag-text-3,#6B717C)' }} />
          <span className="font-medium text-[var(--ag-text,#ECEDEF)]">{current ? current.name : 'Auto'}</span>
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start" side="top" sideOffset={8}
        onCloseAutoFocus={(e) => { if (pickedRef.current && onPicked) { e.preventDefault(); onPicked(); } pickedRef.current = false; }}
        className="ag-chat w-64 rounded-xl border-[var(--ag-border,#2B2E35)] bg-[var(--ag-surface,#15171B)] p-1">
        <DropdownMenuLabel className="px-2 py-1.5 text-[11.5px] font-normal text-[var(--ag-text-3,#6B717C)]">Send to</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => pick('auto')} className="gap-2.5 rounded-lg px-2 py-2">
          <span aria-hidden className="h-2 w-2 rounded-full bg-[var(--ag-text-3,#6B717C)]" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-[var(--ag-text,#ECEDEF)]">Auto</div>
            <div className="text-[12px] text-[var(--ag-text-2,#9298A3)]">{replyingAs ? `Continues with ${resolveAgent(replyingAs).name}, routed by request` : 'The right specialist for each request'}</div>
          </div>
          {value === 'auto' && <Check className="h-3.5 w-3.5 text-[var(--ag-accent,#75C8B1)]" aria-hidden />}
        </DropdownMenuItem>
        <DropdownMenuSeparator className="bg-[var(--ag-border,#2B2E35)]" />
        {SELECTABLE.map(({ id }) => {
          const a = resolveAgent(id);
          return (
            <DropdownMenuItem key={id} onSelect={() => pick(id)} className="gap-2.5 rounded-lg px-2 py-2">
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: a.accentHex }} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] text-[var(--ag-text,#ECEDEF)]">{a.name}</div>
                <div className="truncate text-[12px] text-[var(--ag-text-2,#9298A3)]">{a.role}</div>
              </div>
              {value === id && <Check className="h-3.5 w-3.5 text-[var(--ag-accent,#75C8B1)]" aria-hidden />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Popup({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute bottom-full left-0 right-0 mb-2 z-50">
      <div className="rounded-xl bg-[var(--ag-surface,#15171B)] border border-[var(--ag-border,#2B2E35)] shadow-[0_12px_32px_-12px_rgba(0,0,0,0.6)] overflow-hidden">
        <ul className="max-h-72 overflow-auto py-1">{children}</ul>
      </div>
    </div>
  );
}

function PopupRow({ active, onPick, onHover, children }: {
  active: boolean; onPick: () => void; onHover: () => void; children: React.ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        onMouseDown={(e) => { e.preventDefault(); onPick(); }}
        onMouseEnter={onHover}
        className={cn(
          'w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors',
          active ? 'bg-white/[0.04]' : 'hover:bg-white/[0.04]',
        )}
      >
        {children}
      </button>
    </li>
  );
}
