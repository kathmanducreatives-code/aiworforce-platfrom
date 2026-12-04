/* eslint-disable react-refresh/only-export-components -- a page entry, not a hot-reload boundary */
// ORION CARD MATERIAL STUDY (development only; never part of the app build). One agent card, at its real
// dashboard size, built from the REAL AgentCard (layers: ambient light · neutral glass · transparent
// portrait · reflections · text), over the REAL dashboard aurora, with the REAL composer below — for
// approving the material before it is applied to all four agents. Offline: the same stand-ins as the
// dashboard design harness (vite.dashboard-design.config.ts). Nothing is sent anywhere.
//
//   ?portrait=standin   (default) the repo's existing transparent Orion cut-out — a STAND-IN until the
//                        approved soft-3D asset is supplied (src/assets/agents/dashboard/orion.webp wins).
//   ?portrait=registry  the current registry portrait (opaque) — shows why it cannot be glass.
//   ?portrait=both      the two side by side.
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/index.css';
import '@/components/dashboard/v2/premium-dashboard.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import MainLayout from '@/components/MainLayout';
import { PUBLIC_AGENT_LIST } from '@/config/agentRegistry';
import type { AgentVisualState } from '@/lib/agent3d/visualState';
import { attachCardTilt } from '@/lib/dashboard/cardTilt';
import DashboardAurora from '@/components/dashboard/v2/DashboardAurora';
import DashboardComposer from '@/components/dashboard/v2/DashboardComposer';
import { AgentCard } from '@/components/dashboard/v2/WorkforceGrid';
import { agentPrimary } from '@/components/dashboard/v2/agentPrimary';
import { dashboardPortrait } from '@/components/dashboard/v2/dashboardPortraits';
import type { PremiumDashboardData } from '@/components/dashboard/v2/usePremiumDashboardData';
import standIn from '@/assets/agents/cutouts/orion.png';

const orion = PUBLIC_AGENT_LIST.find((a) => a.id === 'orion')!;
const mode = new URLSearchParams(location.search).get('portrait') ?? 'standin';
const approved = dashboardPortrait('orion');
const glassSrc = approved ?? standIn;
const state = { base: 'awaiting', event: null, source: 'approval', reason: '2 decisions waiting' } as unknown as AgentVisualState;
const composerData = {
  brain: { target_customer: { industries: ['Commercial HVAC contractors'], geography: ['Texas'] }, triggers: ['Hiring field technicians'], content_angles: ['First-time fix rates'] },
  approvals: [{}, {}],
  brainReady: true,
} as unknown as PremiumDashboardData;

function Study() {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => (row.current ? attachCardTilt(row.current, '.pd-agent') : undefined), []);
  const cards = mode === 'both' ? ['registry', 'glass'] : [mode === 'registry' ? 'registry' : 'glass'];
  return (
    <div className="pd ag-ws ag-emerald-canvas">
      <DashboardAurora />
      <div className="pd__grid">
        <header className="pd-header">
          <div>
            <h1 className="pd-title">ORION — card material study</h1>
            <p className="pd-meta" style={{ marginTop: 6 }}>
              {mode === 'registry'
                ? 'Current registry portrait (opaque, no alpha): the aurora cannot show through it.'
                : approved
                  ? 'Approved soft-3D portrait (src/assets/agents/dashboard/orion).'
                  : 'Portrait: the repository’s existing transparent Orion cut-out, a STAND-IN until the approved soft-3D asset is supplied.'}
            </p>
          </div>
        </header>
        <section className="pd-workforce" aria-label="ORION card">
          <div className="pd-workforce__grid" ref={row} style={{ justifyContent: 'center', gridTemplateColumns: `repeat(${cards.length}, minmax(0, calc((100% - 48px) / 4)))` }}>
            {cards.map((k) => (
              <AgentCard key={k} agent={orion} state={state} ready cutout={k === 'glass' ? glassSrc : null}
                primary={agentPrimary('orion')} onPrimary={() => undefined} />
            ))}
          </div>
        </section>
        <div id="pd-composer"><DashboardComposer data={composerData} draft={null} /></div>
      </div>
    </div>
  );
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <TooltipProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes><Route path="*" element={<MainLayout><Study /></MainLayout>} /></Routes>
      </MemoryRouter>
    </TooltipProvider>
  </QueryClientProvider>,
);
