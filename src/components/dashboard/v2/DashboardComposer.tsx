import { useMemo } from 'react';
import ChatComposerPro from '@/components/chat/workspace/ChatComposerPro';
import { brainSuggestions } from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * B. The workforce command surface, in the page — not floating over it.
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
    <section className="pd-card pd-composer ag-chat ag-ws ag-emerald-glass ag-emerald-glass--composer" aria-label="Ask your AI workforce">
      <div className="pd-composer__label">
        <h2 className="pd-card-title">Ask your AI workforce</h2>
        <span className="pd-meta hidden sm:inline">Routed to the right specialist automatically, or choose one. Plans wait for your approval.</span>
      </div>
      <ChatComposerPro
        listen={false}
        openOnFocus
        embedded
        draft={draft}
        suggestions={suggestions}
        placeholder="Ask Orion, Atlas, Lisa or Lyra — e.g. find accounts, check signals, draft a post…"
      />
    </section>
  );
}
