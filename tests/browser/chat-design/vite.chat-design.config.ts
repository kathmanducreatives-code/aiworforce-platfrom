// Vite for the CHAT DESIGN HARNESS only (development; not the app build). The real chat components
// render; only data hooks, the Supabase client, auth and the chat sender are offline stand-ins.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
const stub = (f: string) => path.resolve(__dirname, 'stubs', f);
export default defineConfig({
  root, plugins: [react()],
  define: {
    'import.meta.env.VITE_STRATEGY_DISCOVERY': JSON.stringify('true'),
    'import.meta.env.VITE_STRATEGY_DISCOVERY_MOCK': JSON.stringify('true'),
  },
  server: { host: '127.0.0.1', port: Number(process.env.CHAT_DESIGN_PORT ?? 5188), strictPort: true },
  resolve: {
    alias: [
      { find: /^@\/integrations\/supabase\/client$/, replacement: stub('supabaseClient.ts') },
      { find: /^@\/contexts\/WorkspaceContext$/, replacement: stub('WorkspaceContext.tsx') },
      { find: /^@\/hooks\/useAuth$/, replacement: stub('useAuth.ts') },
      { find: /^@\/hooks\/useChatConversation$/, replacement: stub('useChatConversation.ts') },
      { find: /^@\/lib\/pilotChat$/, replacement: stub('pilotChat.ts') },
      { find: /^@\//, replacement: path.resolve(root, 'src') + '/' },
    ],
    dedupe: ['react', 'react-dom'],
  },
});
