// DASHBOARD DESIGN HARNESS (development only; never part of the app build). Mounts the REAL MainLayout
// (sidebar, chat workspace) and the REAL Dashboard (and Analytics: ?path=/analytics) with fictional scene data (scenes.ts), so every state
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
import Analytics from '@/pages/Analytics';

function Redirected() {
  const { pathname } = useLocation();
  return <p style={{ color: '#ecf1ee', padding: 32, fontFamily: 'Geist, sans-serif' }}>The app navigated to <code>{pathname}</code> — the dashboard is not shown for this scene.</p>;
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <TooltipProvider>
      <MemoryRouter initialEntries={[new URLSearchParams(location.search).get('path') ?? '/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<MainLayout><Dashboard /></MainLayout>} />
          <Route path="/analytics" element={<MainLayout><Analytics /></MainLayout>} />
          {/* A gate that navigates away (e.g. OnboardingGate for an incomplete Brain) is shown, not hidden. */}
          <Route path="*" element={<Redirected />} />
        </Routes>
        <Toaster />
      </MemoryRouter>
    </TooltipProvider>
  </QueryClientProvider>,
);
