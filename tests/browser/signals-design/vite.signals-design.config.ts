// Vite for the SIGNALS DESIGN HARNESS only (development; not the app build). The real app shell,
// background and Signals page render; only data hooks, the Supabase client, auth, the workspace
// and the agent sender are offline stand-ins answered from scenes.ts. Nothing reaches a network.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
const stub = (f: string) => path.resolve(__dirname, 'stubs', f);
export default defineConfig({
  root, plugins: [react()],
  // ATLAS's plan is offered as in the app; its answers come from dossierFixtures.ts, never from a server.
  define: { 'import.meta.env.VITE_STRATEGY_DISCOVERY': JSON.stringify('true') },
  server: { host: '127.0.0.1', port: Number(process.env.SIGNALS_DESIGN_PORT ?? 5196), strictPort: true },
  resolve: {
    alias: [
      { find: /^@\/integrations\/supabase\/client$/, replacement: stub('supabaseClient.ts') },
      { find: /^@\/contexts\/WorkspaceContext$/, replacement: stub('WorkspaceContext.tsx') },
      { find: /^@\/hooks\/useAuth$/, replacement: stub('useAuth.ts') },
      { find: /^@\/hooks\/useSignalFeed$/, replacement: stub('useSignalFeed.ts') },
      { find: /^@\/hooks\/useSignalReviews$/, replacement: stub('useSignalReviews.ts') },
      { find: /^@\/hooks\/useMonitoringPlans$/, replacement: stub('useMonitoringPlans.ts') },
      { find: /^@\/hooks\/useCompanyBrain$/, replacement: stub('useCompanyBrain.ts') },
      { find: /^@\/hooks\/useDepartmentAgentStatus$/, replacement: stub('useDepartmentAgentStatus.ts') },
      { find: /^@\/lib\/agentCommand$/, replacement: stub('agentCommand.ts') },
      { find: /^\.\/WorkspaceGate$/, replacement: stub('Pass.tsx') },
      { find: /^\.\/OnboardingGate$/, replacement: stub('Pass.tsx') },
      { find: /^@\//, replacement: path.resolve(root, 'src') + '/' },
    ],
    dedupe: ['react', 'react-dom'],
  },
});
