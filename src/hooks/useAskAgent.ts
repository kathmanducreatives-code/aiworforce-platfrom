import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { getComposerDraft, setComposerDraft, setDraftAbout } from '@/lib/chat/composerDraft';
import type { PreparedAsk } from '@/lib/agentExperience/asks';

/** The last question a page prepared: replacing that one loses nothing the person wrote. */
let prepared: string | null = null;

/**
 * Ask a specialist about what is on screen: opens their page in Workforce Chat with the question written and
 * focused. It never sends. Closing the chat returns to the control that opened it.
 */
export function useAskAgent() {
  const { setView, open, mode } = useChatWorkspace();
  const from = useRef<HTMLElement | null>(null);
  const was = useRef(mode);
  useEffect(() => {
    const before = was.current;
    was.current = mode;
    if (mode !== 'closed' || before === 'closed' || !from.current) return;
    if (from.current.isConnected) from.current.focus({ preventScroll: true });
    from.current = null;
  }, [mode]);

  return useCallback((ask: PreparedAsk) => {
    const mine = getComposerDraft().text;
    from.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setView({ kind: 'agent', slug: ask.agent });
    setComposerDraft({ agent: ask.agent, text: ask.text });
    setDraftAbout(ask.about ? { ...ask.about, agent: ask.agent } : null);
    open();
    if (mine.trim() && mine !== prepared && mine !== ask.text) {
      toast('Your unsent message was replaced', { action: { label: 'Bring it back', onClick: () => { setDraftAbout(null); setComposerDraft({ text: mine }); } } });
    }
    prepared = ask.text;
  }, [setView, open]);
}
