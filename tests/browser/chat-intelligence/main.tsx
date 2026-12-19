// INTELLIGENCE CHAT PROTOTYPE (UI-1). Routes by query string:
//   ?view=concept&c=A|B|C&s=A..H[&panel=acct_nw_01|E1]   one composition, one fixture scenario
//   ?view=gallery                                           the component gallery
//   (none)                                                  index of everything
// Every approval, send and follow-up only raises a "prototype" toast. Nothing is sent anywhere.
import { createRoot } from 'react-dom/client';
import { useCallback, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/index.css';
import '@/components/intelligence/intelligence.css';
import './harness.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ChatWorkspaceProvider } from '@/contexts/ChatWorkspaceContext';
import { AmbientBackdrop } from '@/components/layout/AmbientBackdrop';
import Workspace, { type Concept } from './Workspace';
import Gallery from './Gallery';
import { SCENARIOS } from './fixtures';
import type { PanelTarget } from '@/components/intelligence/context';

(window as unknown as { __designSend: () => Promise<unknown> }).__designSend = () =>
  new Promise((r) => setTimeout(() => r({ ok: false, error: 'Prototype — nothing was sent.' }), 900));

const q = new URLSearchParams(location.search);
const view = q.get('view');
const panelParam = q.get('panel');
const initialPanel: PanelTarget | null = panelParam ? (/^E\d+$/.test(panelParam) ? { kind: 'evidence', ref: panelParam } : { kind: 'company', account_id: panelParam, tab: (q.get('tab') as never) ?? 'overview' }) : null;
if (q.get('motion') === 'off') document.documentElement.classList.add('ix-nomotion');

function App() {
  const [toast, setToast] = useState<{ t: string; n: number } | null>(null);
  const onToast = useCallback((t: string) => { setToast({ t, n: Date.now() }); window.setTimeout(() => setToast((x) => (x && Date.now() - x.n > 3400 ? null : x)), 3600); }, []);
  return (
    <>
      <AmbientBackdrop variant="app" />
      {view === 'concept' ? <Workspace concept={(q.get('c') as Concept) ?? 'C'} scenarioId={q.get('s') ?? 'A'} initialPanel={initialPanel} onToast={onToast} />
        : view === 'gallery' ? <Gallery onToast={onToast} />
        : <Index />}
      {toast && <div className="ix-toast" role="status" key={toast.n}>{toast.t}</div>}
    </>
  );
}

function Index() {
  return (
    <div className="gx-index">
      <p className="gx-eyebrow">UI-1 · isolated prototype · Northwind fixture data</p>
      <h1>Agentory Intelligence Chat</h1>
      <p><a href="?view=gallery">Component gallery</a></p>
      {(['A', 'B', 'C'] as const).map((c) => (
        <div key={c} className="gx-index__c">
          <h2>Concept {c} · {c === 'A' ? 'Intelligence Conversation' : c === 'B' ? 'Intelligence Workspace' : 'Adaptive Intelligence (recommended)'}</h2>
          <ul>{SCENARIOS.map((s) => <li key={s.id}><a href={`?view=concept&c=${c}&s=${s.id}`}>{s.id} · {s.title}</a> <span>{s.agent}</span></li>)}</ul>
        </div>
      ))}
    </div>
  );
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <TooltipProvider>
      <MemoryRouter>
        <ChatWorkspaceProvider>
          <App />
        </ChatWorkspaceProvider>
      </MemoryRouter>
    </TooltipProvider>
  </QueryClientProvider>,
);
