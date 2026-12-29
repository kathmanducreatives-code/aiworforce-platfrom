import { useMemo } from 'react';
import ChatComposerPro from '@/components/chat/workspace/ChatComposerPro';
import { brainSuggestions } from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * The ask box: one row (who, what, send), with suggestions beneath it as a line of words.
 *
 * It IS the premium chat composer (ChatComposerPro) and the entry point into Workforce Chat
 * (`openOnFocus`): a click, tap or keyboard focus, or a suggestion, opens the chat with this draft
 * and specialist in its composer, focused, and nothing sent. Closing the chat returns focus here.
 * `listen={false}`: the chat workspace's composer stays the one listener for app-wide commands,
 * so nothing is submitted twice.
 */
export default function DashboardComposer({ data, draft }: { data: PremiumDashboardData; draft: { text: string; nonce: number } | null }) {
  const suggestions = useMemo(
    () => brainSuggestions(data.brain, { approvals: data.approvals.length, brainReady: data.brainReady }),
    [data.brain, data.approvals.length, data.brainReady],
  );
  return (
    <section className="pd-command ag-chat ag-ws" aria-label="Ask your AI workforce">
      <div className="pd-command__surface">
        <h2 className="sr-only">Ask your AI workforce</h2>
        <ChatComposerPro
          listen={false}
          openOnFocus
          embedded
          draft={draft}
          suggestions={suggestions}
          placeholder="What would you like to accomplish today?"
        />
      </div>
    </section>
  );
}
