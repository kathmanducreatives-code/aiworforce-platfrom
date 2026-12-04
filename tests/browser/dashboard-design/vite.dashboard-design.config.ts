// Vite for the DASHBOARD DESIGN HARNESS only (development; not the app build). The real layout and
// dashboard render; only data hooks, auth, the workspace and the Supabase client are offline stand-ins.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
const stub = (f: string) => path.resolve(__dirname, 'stubs', f);
const chatStub = (f: string) => path.resolve(__dirname, '../chat-design/stubs', f);
const hooks = stub('hooks.ts');
export default defineConfig({
  root, plugins: [react()],
  // its own dependency cache, so it can run beside the app's dev server without the two rewriting one another's bundles
  cacheDir: path.resolve(root, 'node_modules/.vite-dashboard-design'),
  server: { host: '127.0.0.1', port: Number(process.env.DASHBOARD_DESIGN_PORT ?? 5189), strictPort: true },
  resolve: {
    alias: [
      // ?portraits=standin: the repo's transparent cut-outs on all four cards (stubs/dashboardPortraits.ts)
      { find: /^(\.|@\/components\/dashboard\/v2)\/dashboardPortraits$/, replacement: stub('dashboardPortraits.ts') },
      { find: /^@\/integrations\/supabase\/client$/, replacement: chatStub('supabaseClient.ts') },
      { find: /^@\/lib\/pilotChat$/, replacement: chatStub('pilotChat.ts') },
      { find: /^@\/hooks\/useChatConversation$/, replacement: chatStub('useChatConversation.ts') },
      { find: /^@\/contexts\/WorkspaceContext$/, replacement: stub('WorkspaceContext.tsx') },
      { find: /^@\/hooks\/useAuth$/, replacement: stub('useAuth.ts') },
      { find: /^@\/lib\/orion\/executiveBrief$/, replacement: stub('executiveBrief.ts') },
      { find: /^@\/lib\/leadLibrary\/leadDecisionState$/, replacement: stub('leadDecisionState.ts') },
      { find: /^@\/hooks\/(useCompanyBrain|useSignalFeed|useApprovals|usePlans|useAgentVisualStates|useRecentActivity)$/, replacement: hooks },
      { find: /^@\/hooks\/leadLibrary\/useLeadLibrary$/, replacement: hooks },
      { find: /^@\//, replacement: path.resolve(root, 'src') + '/' },
    ],
    dedupe: ['react', 'react-dom'],
  },
});
