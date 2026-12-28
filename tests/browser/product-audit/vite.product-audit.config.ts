// PRODUCT DESIGN AUDIT HARNESS (development only; not the app build). Runs the REAL index.html, App,
// router, gates and pages. Only the Supabase client is replaced, by an offline one answering from
// fixtures.ts, plus the signal feed (stored shapes already modelled by the signals harness).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
const root = path.resolve(__dirname, '../../..');
const here = (f: string) => path.resolve(__dirname, f);
export default defineConfig({
  root, plugins: [react()],
  cacheDir: process.env.AUDIT_CACHE ?? undefined,
  define: {
    'import.meta.env.VITE_STRATEGY_DISCOVERY': JSON.stringify('true'),
    'import.meta.env.VITE_PROVIDER_DISCOVERY': JSON.stringify('true'),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://offline.invalid'),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('offline'),
  },
  server: { host: '127.0.0.1', port: Number(process.env.AUDIT_PORT ?? 5210), strictPort: true, fs: { strict: false } },
  resolve: {
    alias: [
      { find: /^@\/integrations\/supabase\/client$/, replacement: here('client.ts') },
      { find: /^@\/hooks\/useSignalFeed$/, replacement: here('useSignalFeed.ts') },
      { find: /^@\//, replacement: path.resolve(root, 'src') + '/' },
    ],
    dedupe: ['react', 'react-dom'],
  },
});
