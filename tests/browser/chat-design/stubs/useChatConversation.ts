// CHAT DESIGN HARNESS ONLY — the conversation's rows come from the scene fixture.
import { SCENE } from '../scenes';
export function useChatConversation(_id: string | null) {
  return { messages: SCENE.messages, state: SCENE.loadState ?? (SCENE.messages.length ? 'ready' : 'empty'), error: null, retry: () => {}, reconcile: () => {} } as never;
}
export default useChatConversation;
