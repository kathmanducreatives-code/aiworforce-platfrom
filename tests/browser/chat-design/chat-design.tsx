// CHAT DESIGN HARNESS (development only; never part of the app build). Mounts the REAL ChatWorkspace,
// ChatView, ChatComposerPro, mission card and Signals card with fictional scene data, so the chat UI
// can be screenshotted before and after the redesign without a backend. Only data hooks, the
// Supabase client and the chat sender are replaced (vite.chat-design.config.ts aliases).
import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/index.css';
import { ChatWorkspaceProvider, useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import ChatWorkspace from '@/components/chat/workspace/ChatWorkspace';
import '@/components/signals/radar/radar.css';
import SignalRow from '@/components/signals/radar/SignalRow';
import SignalIntelPanel from '@/components/signals/radar/SignalIntelPanel';
import { normalizeSignalEventRow } from '@/lib/signalEventProjection';
import { SCENE, CONVERSATION_ID } from './scenes';

function Open() {
  const { open, setView, setPending, closeHistory } = useChatWorkspace();
  useEffect(() => {
    open();
    if (SCENE.id !== 'empty') setView({ kind: 'chat', conversationId: CONVERSATION_ID, agentSlug: SCENE.agent ?? 'orion' });
    else setView({ kind: 'chat', conversationId: CONVERSATION_ID, agentSlug: 'orion' });
    if (SCENE.awaiting) setPending({ conversationId: CONVERSATION_ID, text: SCENE.messages[SCENE.messages.length - 1]?.content ?? '', awaiting: true } as never);
    const id = setTimeout(() => closeHistory(), 50);
    return () => clearTimeout(id);
  }, [open, setView, setPending, closeHistory]);
  useEffect(() => {
    if (!SCENE.draft) return;
    const id = setTimeout(() => {
      const ta = document.querySelector('textarea') as HTMLTextAreaElement | null;
      if (!ta) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(ta, SCENE.draft); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus();
    }, 300);
    return () => clearTimeout(id);
  }, []);
  return null;
}

const signalRow = normalizeSignalEventRow({
  id: 'sig-preview-1', workspace_id: 'ws', signal_type: 'geographic_expansion', signal_category: 'growth', origin: 'lisa_monitor',
  subject_type: 'company', subject_key: 'kestrel-fab.example', occurred_at: '2026-11-03T00:00:00Z', occurred_at_basis: 'source_reported',
  observed_at: '2026-11-04T09:00:00Z', verification_status: 'provider_verified', confidence: 'high', provider: 'firecrawl',
  source_url: 'https://kestrel-fab.example/news/dayton', legacy_signal_id: null, lifecycle_status: 'active',
  normalized_value: { lisa: { company: { name: 'Kestrel Fabrication' }, title: 'opens a second manufacturing plant in Dayton, Ohio', event_date: '2026-11-03',
    verification: { level: 'corroborated', independent_sources: 2 },
    relevance: { band: 'high', score: 82, reasons: ['Matches your target industry: Manufacturing (+30)', 'In your target geography: United States (+20)', 'Recent: 17 days old (+12)'], recommended_action: 'Ask ATLAS to research operations leadership at the Dayton site.' },
    evidence: [
      { url: 'https://kestrel-fab.example/news/dayton', domain: 'kestrel-fab.example', source_type: 'company_site', excerpt: 'Kestrel Fabrication opens its new manufacturing plant in Dayton, Ohio.' },
      { url: 'https://daytondaily.example/kestrel', domain: 'daytondaily.example', source_type: 'news', excerpt: 'Local officials said the site adds 150 jobs.' },
      { url: 'https://trade-weekly.example/kestrel', domain: 'trade-weekly.example', source_type: 'news', excerpt: 'A second production line shortens lead times.' },
      { url: 'https://wire-copy.example/kestrel', domain: 'wire-copy.example', source_type: 'syndicated', excerpt: 'Reprint of the release.' },
    ] } },
} as never);

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
function App() {
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TooltipProvider>
          <ChatWorkspaceProvider>
            <Open />
            <div className="min-h-screen bg-background text-foreground">
              <div className="fixed left-1/2 top-2 z-[100] -translate-x-1/2 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-0.5 text-[11px] text-amber-100" data-testid="design-banner">
                Design preview — fictional data, offline
              </div>
              {SCENE.signals ? (
                <div className="rd relative z-[60] mx-auto grid max-w-3xl gap-4 p-6 pt-12" data-testid="signal-scene">
                  <ul className="rd-surface rd-list"><li><SignalRow signal={signalRow} onOpen={() => {}} /></li></ul>
                  <div className="rd-surface rd-panel"><SignalIntelPanel signal={signalRow} /></div>
                </div>
              ) : <ChatWorkspace />}
            </div>
            <Toaster />
          </ChatWorkspaceProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
