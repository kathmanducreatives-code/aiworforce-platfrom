// Vite for the INTELLIGENCE CHAT PROTOTYPE only (UI-1; development, never the app build). Renders the new
// src/components/intelligence/* with Northwind fixture data. The Supabase client, auth, workspace and the
// chat sender are the chat-design harness's offline stand-ins, so nothing can reach a backend or provider.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
const stub = (f: string) => path.resolve(__dirname, '../chat-design/stubs', f);
export default defineConfig({
  root, plugins: [react()],
  cacheDir: path.resolve(root, 'node_modules/.vite-chat-intelligence'),
  // scan only this harness for dependencies (other harness pages alias modules differently)
  optimizeDeps: { entries: ['tests/browser/chat-intelligence/chat-intelligence.html'] },
  server: { host: '127.0.0.1', port: Number(process.env.CHAT_INTEL_PORT ?? 5193), strictPort: true },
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
