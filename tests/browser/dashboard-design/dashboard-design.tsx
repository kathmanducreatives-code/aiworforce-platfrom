// DASHBOARD DESIGN HARNESS (development only; never part of the app build). Mounts the REAL MainLayout
// (sidebar, chat workspace) and the REAL Dashboard with fictional scene data (scenes.ts), so every state
// can be screenshotted without a backend or a sign-in. Only data hooks, auth, the workspace and the
// Supabase client are replaced (vite.dashboard-design.config.ts aliases). Nothing is sent anywhere.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/index.css';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import MainLayout from '@/components/MainLayout';
import Dashboard from '@/pages/Dashboard';

// ?proto=platinum: the Obsidian Platinum prototype (src/styles/proto-obsidian-platinum.css)
const proto = new URLSearchParams(window.location.search).get('proto');
if (proto && proto !== 'off') document.documentElement.setAttribute('data-ag-proto', proto);

function Redirected() {
  const { pathname } = useLocation();
  return <p style={{ color: '#ecf1ee', padding: 32, fontFamily: 'Geist, sans-serif' }}>The app navigated to <code>{pathname}</code> — the dashboard is not shown for this scene.</p>;
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <TooltipProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<MainLayout><Dashboard /></MainLayout>} />
          {/* A gate that navigates away (e.g. OnboardingGate for an incomplete Brain) is shown, not hidden. */}
          <Route path="*" element={<Redirected />} />
        </Routes>
        <Toaster />
      </MemoryRouter>
    </TooltipProvider>
  </QueryClientProvider>,
);
