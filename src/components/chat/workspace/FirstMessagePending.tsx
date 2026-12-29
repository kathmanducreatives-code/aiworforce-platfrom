import AgentTypingIndicator from './AgentTypingIndicator';
import { USER_BUBBLE } from './bubbles/messageStyles';

/**
 * The first message of a new conversation, while the server has not answered yet. The page it was sent from gives
 * way to it at once; if sending fails the page comes back with the text still in the composer.
 */
export default function FirstMessagePending({ text, agentSlug }: { text: string; agentSlug: string }) {
  return (
    <div className="ag-chat-scroll flex-1 overflow-y-auto" data-testid="first-message-pending">
      <div className="ag-thread px-4 sm:px-6 pt-8 pb-10" role="log" aria-label="Conversation" aria-live="polite">
        <div className="flex justify-end"><div className={`${USER_BUBBLE} opacity-70`} aria-label="Sending">{text}</div></div>
        <div className="mt-8"><AgentTypingIndicator slug={agentSlug} /></div>
      </div>
    </div>
  );
}
