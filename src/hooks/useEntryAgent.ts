import { useCallback } from 'react';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { agentExperience } from '@/lib/agentExperience/experience';
import { setComposerDraft, useComposerAgent, type ComposerAgentChoice } from '@/lib/chat/composerDraft';

/**
 * Who a request started on the Overview goes to: the specialist chosen there, else the one whose page is still
 * open in the chat (closing the chat keeps it). The heading, the cards and the selector all read this, so none of
 * them can name someone other than the agent that will receive the message.
 */
export function useEntryAgent(): [ComposerAgentChoice, (next: ComposerAgentChoice) => void] {
  const chosen = useComposerAgent();
  const { view, setView } = useChatWorkspace();
  const openPage = view.kind === 'agent' && agentExperience(view.slug) ? view.slug as ComposerAgentChoice : null;
  const choose = useCallback((next: ComposerAgentChoice) => {
    setComposerDraft({ agent: next });
    if (openPage && openPage !== next) setView({ kind: 'empty' });
  }, [openPage, setView]);
  return [chosen !== 'auto' ? chosen : openPage ?? 'auto', choose];
}
