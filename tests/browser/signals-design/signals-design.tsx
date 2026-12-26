// SIGNALS DESIGN HARNESS (development only; never part of the app build). Mounts the REAL MainLayout
// (sidebar, AmbientBackdrop) and the Signals page with the fictional data in scenes.ts. `?scene=` picks
// the data condition; `?view=` and `?open=` open a view or panel for screenshots.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/index.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import MainLayout from '@/components/MainLayout';
import Signals from '@/pages/Signals';
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function App() {
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/signals${window.location.search}`]}>
        <TooltipProvider>
          <div className="fixed top-2 right-6 z-[200] rounded-full border border-amber-300/30 bg-[#1c1810] px-3 py-0.5 text-[11px] text-amber-100" style={{ position: 'fixed', top: 13, right: 'auto', left: 248, zIndex: 200 }} data-testid="design-banner">
            Design preview — fictional data, offline
          </div>
          <Routes>
            <Route path="*" element={<MainLayout><Signals /></MainLayout>} />
          </Routes>
          <Toaster />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
