import { useMemo } from 'react';
import ChatComposerPro from '@/components/chat/workspace/ChatComposerPro';
import { brainSuggestions } from '@/lib/dashboard/premiumDashboardModel';
import { agentExperience } from '@/lib/agentExperience/experience';
import { useComposerAgent } from '@/lib/chat/composerDraft';
import { lookupPublicAgent } from '@/config/agentRegistry';
import AgentPortrait from '@/components/agents/AgentPortrait';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * B. The command surface: one titanium-glass panel with a quiet identity line ("Agentory · Company
 * Brain connected") above the prompt; suggestions sit beneath it as a line of words.
 *
 * It IS the premium chat composer (ChatComposerPro) and the entry point into Workforce Chat
 * (`openOnFocus`): a click, tap or keyboard focus, or a suggestion, opens the chat with this draft
 * and specialist in its composer, focused, and nothing sent. Closing the chat returns focus here.
 * `listen={false}`: the chat workspace's composer stays the one listener for app-wide commands,
 * so nothing is submitted twice.
 *
 * With a specialist chosen (its card, or the composer's own selector) the line above, the placeholder and the
 * suggestions are that specialist's; the request goes to them.
 */
export default function DashboardComposer({ data, draft }: { data: PremiumDashboardData; draft: { text: string; nonce: number } | null }) {
  const chosen = useComposerAgent();
  const experience = agentExperience(chosen);
  const agent = experience ? lookupPublicAgent(chosen) : null;
  const found = data.funnel?.discovered ?? null, qualified = data.funnel?.qualified ?? null;
  const suggestions = useMemo(
    () => experience
      ? experience.starters(data.brain, { found, qualified }).slice(0, 3).map((s) => ({ label: s.title, text: s.prompt }))
      : brainSuggestions(data.brain, { approvals: data.approvals.length, brainReady: data.brainReady }),
    [experience, found, qualified, data.brain, data.approvals.length, data.brainReady],
  );
  const brain = data.brainLoading ? 'Reading Company Brain…' : data.brainReady ? 'Company Brain connected' : 'Company Brain incomplete';
  return (
    <section className="pd-command ag-chat ag-ws" aria-label="Ask your AI workforce">
      <div className="pd-command__surface">
        <h2 className="sr-only">Ask your AI workforce</h2>
        <p className="pd-command__id">
          {agent
            ? <span className="pd-command__agent" key={agent.id}><AgentPortrait agentId={agent.id} name={agent.name} size={22} ring={false} decorative interactive={false} /><span className="pd-command__brand">{agent.name}</span><span className="pd-command__role">{agent.title}</span></span>
            : <span className="pd-command__brand">Agentory</span>}
          <span className="pd-command__dot" data-ready={data.brainReady ? 'yes' : 'no'} aria-hidden />
          <span className="pd-command__brain">{brain}</span>
        </p>
        <ChatComposerPro
          listen={false}
          openOnFocus
          embedded
          draft={draft}
          suggestions={suggestions}
          placeholder={experience?.placeholder ?? 'What would you like to accomplish today?'}
        />
      </div>
    </section>
  );
}
